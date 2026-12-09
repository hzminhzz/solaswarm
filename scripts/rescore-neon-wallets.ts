import { Effect, Exit, Layer } from "effect";
import { AppConfig } from "../apps/api/src/config.ts";
import {
  clusterWalletsByFunder,
  KNOWN_SOLANA_CEX_ADDRESSES,
  scoreSmartWallet,
  type ApiEpistemicVerdict,
  type LeaderboardWalletRow,
  type SmartWalletScore,
} from "../apps/api/src/domain/index.ts";
import { makeNeonHttpSqlClient, type NeonSqlClient } from "../apps/api/src/neon-sql.ts";
import {
  CoinGeckoClient,
  type MegafilterPool,
  type OnchainTradesPage,
  type WalletPnlResult,
} from "../apps/api/src/services/coingecko.ts";
import {
  SolanaRpcClient,
  type FirstFunderResult,
  type WalletTokenAccountRow,
} from "../apps/api/src/services/solana-rpc.ts";
import { ensureDevCoinGeckoEnv } from "./load-dev-env.ts";

const DEFAULT_EPOCH_ISO = "2026-12-09T02:15:00Z";
const DEFAULT_LIMIT = 35;
const UPSERT_BATCH_SIZE = 25;
const RPC_PACE_MS = 100;

interface CliOptions {
  readonly dryRun: boolean;
  readonly provenOnly: boolean;
  readonly limit: number;
  readonly epochIso: string;
  readonly help: boolean;
}

interface CandidateRow {
  readonly walletAddress: string;
  readonly proven: boolean;
  readonly epistemicVerdictBefore: string;
  readonly realizedPnlUsd: number;
  readonly payload: Partial<LeaderboardWalletRow> | null;
  readonly discoveredAt: string;
  readonly updatedAt: string;
}

function parseCliArgs(argv: ReadonlyArray<string>): CliOptions {
  let dryRun = false;
  let provenOnly = false;
  let limit = DEFAULT_LIMIT;
  let epochIso = DEFAULT_EPOCH_ISO;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--proven-only") {
      provenOnly = true;
    } else if (arg === "--limit" && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = Math.min(500, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg.startsWith("--limit=")) {
      const parsed = Number.parseInt(arg.slice("--limit=".length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = Math.min(500, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg === "--epoch" && i + 1 < argv.length) {
      const val = argv[++i]!.trim();
      if (val.length > 0) epochIso = val;
    } else if (arg.startsWith("--epoch=")) {
      const val = arg.slice("--epoch=".length).trim();
      if (val.length > 0) epochIso = val;
    }
  }

  return { dryRun, provenOnly, limit, epochIso, help };
}

function printUsage(): void {
  console.log(
    [
      "Usage: node scripts/rescore-neon-wallets.ts [options]",
      "",
      "Re-audits pre-epoch live Neon wallets under Phase-B epistemic gates,",
      "RPC held-bag mark-to-market, and 2-hop funder/dynamic-hub clustering.",
      "",
      "Options:",
      "  --dry-run        Inspect candidates without calling CoinGecko/RPC or writing to Neon",
      "  --proven-only    Target only live rows with proven = TRUE",
      `  --limit <N>      Max wallets to process (default: ${DEFAULT_LIMIT}, max: 500)`,
      `  --epoch <ISO>    Heuristic epoch cutoff (default: ${DEFAULT_EPOCH_ISO})`,
      "  --help, -h       Show this help text",
    ].join("\n"),
  );
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parseJsonObject<T>(raw: unknown): T | null {
  if (raw !== null && typeof raw === "object") {
    return raw as T;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function asNumber(raw: unknown, fallback = 0): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim().length > 0) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function asString(raw: unknown, fallback = ""): string {
  return typeof raw === "string" ? raw : fallback;
}

function maskWallet(addr: string): string {
  if (addr.length <= 10) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function queryCandidates(
  sql: NeonSqlClient,
  opts: CliOptions,
): Promise<ReadonlyArray<CandidateRow>> {
  const rows = opts.provenOnly
    ? await sql.query(
        `SELECT wallet_address, proven, epistemic_verdict, realized_pnl_usd, payload_json, discovered_at, updated_at
         FROM wallets
         WHERE origin = 'live' AND proven = TRUE
         ORDER BY realized_pnl_usd DESC, wallet_address ASC
         LIMIT $1`,
        [opts.limit],
      )
    : await sql.query(
        `SELECT wallet_address, proven, epistemic_verdict, realized_pnl_usd, payload_json, discovered_at, updated_at
         FROM wallets
         WHERE origin = 'live'
           AND (
             proven = TRUE
             OR (payload_json->>'heldBagMtmStatus' = 'UNMEASURED')
             OR (payload_json->>'epistemicVerdict' IS NULL)
             OR COALESCE(payload_json->>'scoredAt', updated_at) < $1
           )
         ORDER BY
           (CASE WHEN recent_closed_lots_14d >= 1 AND payload_json->>'heldBagMtmStatus' = 'UNMEASURED' THEN 0 ELSE 1 END) ASC,
           proven DESC,
           realized_pnl_usd DESC,
           wallet_address ASC
         LIMIT $2`,
        [opts.epochIso, opts.limit],
      );

  return rows.map((r) => {
    const payload = parseJsonObject<Partial<LeaderboardWalletRow>>(r.payload_json);
    const beforeVerdict =
      typeof payload?.epistemicVerdict === "string" && payload.epistemicVerdict.length > 0
        ? payload.epistemicVerdict
        : typeof r.epistemic_verdict === "string" && r.epistemic_verdict.length > 0
          ? r.epistemic_verdict
          : "LEGACY_NULL";
    return {
      walletAddress: asString(r.wallet_address),
      proven: Boolean(r.proven),
      epistemicVerdictBefore: beforeVerdict,
      realizedPnlUsd: asNumber(r.realized_pnl_usd, 0),
      payload,
      discoveredAt: asString(r.discovered_at, new Date().toISOString()),
      updatedAt: asString(r.updated_at, new Date().toISOString()),
    };
  });
}

async function loadExistingPricesFromNeon(sql: NeonSqlClient): Promise<Map<string, number>> {
  const prices = new Map<string, number>();
  try {
    const metaRows = await sql.query(
      `SELECT meta_key, value_json
       FROM coordinator_meta
       WHERE meta_key IN ('hot_pools', 'rwa_refresh')`,
    );
    for (const row of metaRows) {
      const key = asString(row.meta_key);
      if (key === "hot_pools") {
        const pools = parseJsonObject<ReadonlyArray<MegafilterPool>>(row.value_json);
        if (Array.isArray(pools)) {
          for (const pool of pools) {
            if (
              typeof pool?.baseTokenMint === "string" &&
              typeof pool?.baseTokenPriceUsd === "number" &&
              Number.isFinite(pool.baseTokenPriceUsd) &&
              pool.baseTokenPriceUsd > 0
            ) {
              prices.set(pool.baseTokenMint, pool.baseTokenPriceUsd);
            }
          }
        }
      } else if (key === "rwa_refresh") {
        const rwaMeta = parseJsonObject<{
          readonly assets?: ReadonlyArray<{ readonly mint?: string; readonly priceUsd?: number | null }>;
          readonly prices?: Readonly<Record<string, number>>;
        }>(row.value_json);
        if (rwaMeta?.assets && Array.isArray(rwaMeta.assets)) {
          for (const asset of rwaMeta.assets) {
            if (
              typeof asset?.mint === "string" &&
              typeof asset?.priceUsd === "number" &&
              Number.isFinite(asset.priceUsd) &&
              asset.priceUsd > 0
            ) {
              prices.set(asset.mint, asset.priceUsd);
            }
          }
        }
        if (rwaMeta?.prices && typeof rwaMeta.prices === "object") {
          for (const [mint, price] of Object.entries(rwaMeta.prices)) {
            if (typeof price === "number" && Number.isFinite(price) && price > 0) {
              prices.set(mint, price);
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal: proceed with PnL + trade-derived prices.
  }
  return prices;
}

function deriveTokenPricesForWallet(
  basePrices: ReadonlyMap<string, number>,
  pnl: WalletPnlResult,
  tradesPage: OnchainTradesPage,
): Map<string, number> {
  const prices = new Map<string, number>(basePrices);
  for (const stat of pnl.tokenStats) {
    if (prices.has(stat.address)) continue;
    const candidatePrice = stat.averageSellPriceUsd ?? stat.averageBuyPriceUsd;
    if (candidatePrice !== null && Number.isFinite(candidatePrice) && candidatePrice > 0) {
      prices.set(stat.address, candidatePrice);
    }
  }
  for (const trade of tradesPage.trades) {
    if (trade.isAnomalous) continue;
    if (
      trade.toTokenAddress &&
      trade.priceToInUsd !== null &&
      Number.isFinite(trade.priceToInUsd) &&
      trade.priceToInUsd > 0 &&
      !prices.has(trade.toTokenAddress)
    ) {
      prices.set(trade.toTokenAddress, trade.priceToInUsd);
    }
    if (
      trade.fromTokenAddress &&
      trade.priceFromInUsd !== null &&
      Number.isFinite(trade.priceFromInUsd) &&
      trade.priceFromInUsd > 0 &&
      !prices.has(trade.fromTokenAddress)
    ) {
      prices.set(trade.fromTokenAddress, trade.priceFromInUsd);
    }
  }
  return prices;
}

function buildUpdatedLeaderboardRow(
  candidate: CandidateRow,
  score: SmartWalletScore,
  funder: FirstFunderResult | null,
  funderClusterId: string,
  scoredAtIso: string,
): LeaderboardWalletRow {
  const prev = candidate.payload;
  return {
    walletAddress: score.walletAddress,
    label: prev?.label ?? null,
    tier: score.tier,
    skillScore: score.skillScore,
    proven: score.proven,
    epistemicVerdict: score.epistemicVerdict,
    ledgerCoverageBps: score.ledgerCoverageBps,
    top1ConcentrationBps: score.top1ConcentrationBps,
    recentClosedLots14d: score.recentClosedLots14d,
    g2CurrencyPass: score.g2CurrencyPass,
    g2CurrencyStatus: score.g2CurrencyStatus,
    heldBagDrawdownBps: score.heldBagDrawdownBps,
    heldBagMtmStatus: score.heldBagMtmStatus,
    verifiedHeldUnrealizedPnlUsd: score.verifiedHeldUnrealizedPnlUsd,
    unpricedHeldCostUsd: score.unpricedHeldCostUsd,
    measuredHoldSec: score.measuredHoldSec,
    decidedTokens: score.decidedTokens,
    winningTokens: score.winningTokens,
    losingTokens: score.losingTokens,
    winRate: round2(score.winRate * 100) / 100,
    wilsonLowerBound: round2(score.wilsonLowerBound * 100) / 100,
    realizedPnlUsd: round2(score.realizedPnlUsd),
    unrealizedPnlUsd: round2(score.unrealizedPnlUsd),
    profitFactor: score.profitFactor !== null ? round2(score.profitFactor) : null,
    anomalousBps: score.anomalousBps,
    avgHoldSec: score.avgHoldSec,
    tradesPerDay: score.tradesPerDay,
    offDexTaintPct: round2(score.offDexTaintPct * 100) / 100,
    missingTailLossUsd: round2(score.missingTailLossUsd),
    portfolioValueUsd: score.portfolioValueUsd !== null ? round2(score.portfolioValueUsd) : null,
    isMarketMakerOrArb: score.isMarketMakerOrArb,
    botSignals: score.botSignals,
    rejectionReasons: score.rejectionReasons,
    leakArchetype: score.leakArchetype,
    funderAddress: funder?.funderAddress ?? prev?.funderAddress ?? null,
    rootFunderAddress: funder?.rootFunderAddress ?? prev?.rootFunderAddress ?? null,
    funderClusterId,
    sourceTokenSymbol: prev?.sourceTokenSymbol ?? null,
    origin: "live",
    scoredAt: scoredAtIso,
  };
}

function formatVerdictDistribution(counts: ReadonlyMap<string, number>): string {
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) return "(none)";
  return entries.map(([verdict, count]) => `${verdict}=${count}`).join(" | ");
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  ensureDevCoinGeckoEnv();
  const neonUrl = process.env.NEON_DATABASE_URL?.trim() ?? "";

  if (neonUrl.length === 0) {
    if (opts.dryRun) {
      console.log(
        `[rescore-neon-wallets] dry-run offline mode: NEON_DATABASE_URL not set (epoch=${opts.epochIso}, limit=${opts.limit}, provenOnly=${opts.provenOnly}). 0 candidates queried, 0 writes.`,
      );
      return;
    }
    throw new Error("NEON_DATABASE_URL environment variable is required for live rescoring.");
  }

  const sql = makeNeonHttpSqlClient(neonUrl);
  const candidates = await queryCandidates(sql, opts);

  const beforeCounts = new Map<string, number>();
  let beforeProvenCount = 0;
  for (const c of candidates) {
    beforeCounts.set(c.epistemicVerdictBefore, (beforeCounts.get(c.epistemicVerdictBefore) ?? 0) + 1);
    if (c.proven) beforeProvenCount += 1;
  }

  console.log(
    `[rescore-neon-wallets] mode=${opts.dryRun ? "dry-run" : "live"} candidates=${candidates.length} (proven=${beforeProvenCount}) epoch=${opts.epochIso} limit=${opts.limit} provenOnly=${opts.provenOnly}`,
  );
  console.log(`  Before verdicts: ${formatVerdictDistribution(beforeCounts)}`);

  if (opts.dryRun) {
    for (const c of candidates.slice(0, 20)) {
      console.log(
        `  - ${maskWallet(c.walletAddress)} | proven=${c.proven} | verdict=${c.epistemicVerdictBefore} | pnl=$${round2(c.realizedPnlUsd)}`,
      );
    }
    if (candidates.length > 20) {
      console.log(`  ... and ${candidates.length - 20} more candidate(s)`);
    }
    return;
  }

  if (candidates.length === 0) {
    console.log("[rescore-neon-wallets] No pre-epoch live wallets to rescore.");
    return;
  }

  const cgKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
  if (cgKey.length === 0) {
    throw new Error("COINGECKO_API_KEY environment variable is required for live rescoring.");
  }

  const basePrices = await loadExistingPricesFromNeon(sql);
  const nowSec = Math.floor(Date.now() / 1000);
  const nowIso = new Date(nowSec * 1000).toISOString();

  const LiveLayer = Layer.mergeAll(
    AppConfig.layer,
    CoinGeckoClient.layer.pipe(Layer.provide(AppConfig.layer)),
    SolanaRpcClient.layer.pipe(Layer.provide(AppConfig.layer)),
  );

  interface RescoredItem {
    readonly candidate: CandidateRow;
    readonly score: SmartWalletScore;
    readonly funder: FirstFunderResult | null;
  }

  let rpcMtmAttempted = 0;
  let rpcMtmSucceeded = 0;
  let rpcFunderAttempted = 0;
  let rpcFunderSucceeded = 0;
  let cgSkipped = 0;

  const rescored: RescoredItem[] = await Effect.runPromise(
    Effect.gen(function* () {
      const cg = yield* CoinGeckoClient;
      const rpc = yield* SolanaRpcClient;
      const items: RescoredItem[] = [];

      let idx = 0;
      for (const candidate of candidates) {
        idx += 1;
        const pnlExit = yield* Effect.exit(
          cg.getWalletPnl(candidate.walletAddress, { perPage: 300, bucket: "global" }),
        );
        if (Exit.isFailure(pnlExit)) {
          cgSkipped += 1;
          console.log(
            `  [${idx}/${candidates.length}] [skip] ${maskWallet(candidate.walletAddress)} — getWalletPnl failed`,
          );
          continue;
        }
        const tradesExit = yield* Effect.exit(
          cg.getWalletTrades(candidate.walletAddress, {
            includeAnomalous: true,
            perPage: 100,
            bucket: "global",
          }),
        );
        if (Exit.isFailure(tradesExit)) {
          cgSkipped += 1;
          console.log(
            `  [${idx}/${candidates.length}] [skip] ${maskWallet(candidate.walletAddress)} — getWalletTrades failed`,
          );
          continue;
        }

        const tokenPricesByMint = deriveTokenPricesForWallet(
          basePrices,
          pnlExit.value,
          tradesExit.value,
        );
        const label = candidate.payload?.label ?? null;

        // Stage 1: Preliminary Phase-B score (0 RPC calls)
        let score = scoreSmartWallet(pnlExit.value, tradesExit.value, undefined, label, {
          tokenPricesByMint,
          nowSec,
        });

        let didRpc = false;
        const needsRpcMtm =
          score.heldBagMtmStatus === "UNMEASURED" &&
          !score.isMarketMakerOrArb &&
          score.epistemicVerdict !== "BOT_OR_ARB" &&
          score.epistemicVerdict !== "FAIL" &&
          (score.epistemicVerdict === "UNMEASURED" ||
            score.epistemicVerdict === "PARTIAL_OFF_DEX") &&
          score.decidedTokens >= 15 &&
          score.recentClosedLots14d >= 1;

        if (needsRpcMtm) {
          rpcMtmAttempted += 1;
          didRpc = true;
          const heldExit = yield* Effect.exit(
            rpc.getWalletTokenAccounts(candidate.walletAddress, { maxAttempts: 2 }),
          );
          if (Exit.isSuccess(heldExit)) {
            rpcMtmSucceeded += 1;
            const rpcHeldBalances: ReadonlyArray<WalletTokenAccountRow> = heldExit.value;
            score = scoreSmartWallet(pnlExit.value, tradesExit.value, undefined, label, {
              rpcHeldBalances,
              tokenPricesByMint,
              nowSec,
            });
          }
        }

        let funder: FirstFunderResult | null = null;
        const needsFunderLookup =
          score.epistemicVerdict === "ACTIVE_VERIFIED" ||
          (score.epistemicVerdict === "PARTIAL_OFF_DEX" && score.recentClosedLots14d >= 1);

        if (needsFunderLookup) {
          rpcFunderAttempted += 1;
          didRpc = true;
          const funderExit = yield* Effect.exit(
            rpc.findFirstSolFunder(candidate.walletAddress, {
              maxPages: 1,
              pageLimit: 500,
              maxTxInspect: 5,
              maxDepth: 2,
              maxAttempts: 2,
              cexAddresses: KNOWN_SOLANA_CEX_ADDRESSES,
            }),
          );
          if (Exit.isSuccess(funderExit)) {
            rpcFunderSucceeded += 1;
            funder = funderExit.value;
          }
        }

        if (
          score.epistemicVerdict === "ACTIVE_VERIFIED" ||
          idx <= 15 ||
          idx % 20 === 0 ||
          idx === candidates.length
        ) {
          const heapMb = Math.round(process.memoryUsage().heapUsed / (1024 * 1024));
          console.log(
            `  [${idx}/${candidates.length}] ${maskWallet(candidate.walletAddress)} -> ${score.epistemicVerdict} (proven=${score.proven}, cov=${score.ledgerCoverageBps}bps, lots14d=${score.recentClosedLots14d}, g2=${score.g2CurrencyStatus}, mtm=${score.heldBagMtmStatus}, dd=${score.heldBagDrawdownBps ?? "null"}bps, heap=${heapMb}MB)`,
          );
        }

        items.push({ candidate, score, funder });

        if (didRpc) {
          yield* Effect.promise(() => sleepMs(RPC_PACE_MS));
        }
      }
      return items;
    }).pipe(Effect.provide(LiveLayer)),
  );

  if (rescored.length === 0) {
    console.log("[rescore-neon-wallets] 0 wallets succeeded; nothing written to Neon.");
    return;
  }

  // Include existing Neon wallets with known funders for global cluster consistency
  const rescoredAddrs = new Set(rescored.map((item) => item.candidate.walletAddress));
  const existingFunderRows = await sql.query(
    `SELECT wallet_address, payload_json
     FROM wallets
     WHERE origin = 'live'
       AND (payload_json->>'funderAddress' IS NOT NULL OR payload_json->>'rootFunderAddress' IS NOT NULL)`,
  );

  const funderInputs: FirstFunderResult[] = [];
  const knownLabels = new Map<string, string | null>();

  for (const row of existingFunderRows) {
    const addr = asString(row.wallet_address);
    if (!addr || rescoredAddrs.has(addr)) continue;
    const payload = parseJsonObject<Partial<LeaderboardWalletRow>>(row.payload_json);
    knownLabels.set(addr, payload?.label ?? null);
    funderInputs.push({
      walletAddress: addr,
      funderAddress: payload?.funderAddress ?? null,
      rootFunderAddress: payload?.rootFunderAddress ?? null,
      hopChain: payload?.funderAddress ? [payload.funderAddress] : [],
      fundingSignature: null,
      fundingBlockTime: null,
      fundingLamports: null,
      historyTruncated: false,
      signaturesScanned: 0,
      method: payload?.funderAddress ? "system_instruction" : "none",
    });
  }

  for (const item of rescored) {
    knownLabels.set(item.candidate.walletAddress, item.candidate.payload?.label ?? null);
    funderInputs.push(
      item.funder ?? {
        walletAddress: item.candidate.walletAddress,
        funderAddress: item.candidate.payload?.funderAddress ?? null,
        rootFunderAddress: item.candidate.payload?.rootFunderAddress ?? null,
        hopChain: item.candidate.payload?.funderAddress
          ? [item.candidate.payload.funderAddress]
          : [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: false,
        signaturesScanned: 0,
        method: item.candidate.payload?.funderAddress ? "system_instruction" : "none",
      },
    );
  }
  const clusterSummary = clusterWalletsByFunder(funderInputs, knownLabels);
  const clusterByWallet = new Map(
    clusterSummary.assignments.map((a) => [a.walletAddress, a.funderClusterId]),
  );

  const afterCounts = new Map<ApiEpistemicVerdict, number>();
  let afterProvenCount = 0;
  const activeVerifiedList: LeaderboardWalletRow[] = [];
  const activePartialList: LeaderboardWalletRow[] = [];

  const queries = rescored.map((item) => {
    const clusterId =
      clusterByWallet.get(item.candidate.walletAddress) ??
      `wallet:${item.candidate.walletAddress}`;
    const updatedRow = buildUpdatedLeaderboardRow(
      item.candidate,
      item.score,
      item.funder,
      clusterId,
      nowIso,
    );
    afterCounts.set(
      updatedRow.epistemicVerdict,
      (afterCounts.get(updatedRow.epistemicVerdict) ?? 0) + 1,
    );
    if (updatedRow.proven) {
      afterProvenCount += 1;
      activeVerifiedList.push(updatedRow);
    } else if (
      updatedRow.epistemicVerdict === "PARTIAL_OFF_DEX" &&
      updatedRow.recentClosedLots14d >= 1
    ) {
      activePartialList.push(updatedRow);
    }

    return {
      query: `INSERT INTO wallets (
        wallet_address,
        origin,
        proven,
        tier,
        skill_score,
        realized_pnl_usd,
        epistemic_verdict,
        ledger_coverage_bps,
        top1_concentration_bps,
        recent_closed_lots_14d,
        held_bag_drawdown_bps,
        payload_json,
        discovered_at,
        updated_at
      ) VALUES ($1, 'live', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13)
      ON CONFLICT (wallet_address) DO UPDATE SET
        origin = 'live',
        proven = EXCLUDED.proven,
        tier = EXCLUDED.tier,
        skill_score = EXCLUDED.skill_score,
        realized_pnl_usd = EXCLUDED.realized_pnl_usd,
        epistemic_verdict = EXCLUDED.epistemic_verdict,
        ledger_coverage_bps = EXCLUDED.ledger_coverage_bps,
        top1_concentration_bps = EXCLUDED.top1_concentration_bps,
        recent_closed_lots_14d = EXCLUDED.recent_closed_lots_14d,
        held_bag_drawdown_bps = EXCLUDED.held_bag_drawdown_bps,
        payload_json = EXCLUDED.payload_json,
        updated_at = EXCLUDED.updated_at`,
      params: [
        updatedRow.walletAddress,
        updatedRow.proven,
        updatedRow.tier,
        Math.trunc(updatedRow.skillScore),
        updatedRow.realizedPnlUsd,
        updatedRow.epistemicVerdict,
        Math.trunc(updatedRow.ledgerCoverageBps),
        Math.trunc(updatedRow.top1ConcentrationBps),
        Math.trunc(updatedRow.recentClosedLots14d),
        updatedRow.heldBagDrawdownBps !== null ? Math.trunc(updatedRow.heldBagDrawdownBps) : null,
        JSON.stringify(updatedRow),
        item.candidate.discoveredAt,
        nowIso,
      ],
    };
  });

  for (let start = 0; start < queries.length; start += UPSERT_BATCH_SIZE) {
    const chunk = queries.slice(start, start + UPSERT_BATCH_SIZE);
    await sql.transaction(chunk);
  }

  console.log("");
  console.log("=== Neon Wallet Rescore Summary ===");
  console.log(`Processed : ${rescored.length}/${candidates.length} wallets (CG skipped: ${cgSkipped})`);
  console.log(`RPC MTM   : ${rpcMtmSucceeded}/${rpcMtmAttempted} succeeded`);
  console.log(`RPC Funder: ${rpcFunderSucceeded}/${rpcFunderAttempted} succeeded`);
  console.log(`Proven    : ${beforeProvenCount} -> ${afterProvenCount}`);
  console.log(`Clusters  : ${clusterSummary.independentClusterCount} independent, ${clusterSummary.sybilFlaggedCount} sybil-flagged`);
  console.log(`Before    : ${formatVerdictDistribution(beforeCounts)}`);
  console.log(`After     : ${formatVerdictDistribution(afterCounts)}`);
  if (activeVerifiedList.length > 0) {
    console.log("ACTIVE_VERIFIED wallets:");
    for (const w of activeVerifiedList) {
      console.log(
        `  + ${w.walletAddress} | tier=${w.tier} | pnl=$${w.realizedPnlUsd} | pf=${w.profitFactor ?? "null"} | cov=${w.ledgerCoverageBps}bps | top1=${w.top1ConcentrationBps}bps | lots14d=${w.recentClosedLots14d} | dd=${w.heldBagDrawdownBps ?? "null"}bps | cluster=${w.funderClusterId}`,
      );
    }
  }
  if (activePartialList.length > 0) {
    console.log(`Active-14d PARTIAL_OFF_DEX control wallets (${activePartialList.length}):`);
    for (const w of activePartialList.slice(0, 15)) {
      console.log(
        `  ~ ${maskWallet(w.walletAddress)} | pnl=$${w.realizedPnlUsd} | cov=${w.ledgerCoverageBps}bps | lots14d=${w.recentClosedLots14d} | g2=${w.g2CurrencyStatus} | mtm=${w.heldBagMtmStatus}`,
      );
    }
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[rescore-neon-wallets] ERROR: ${msg}`);
  process.exitCode = 1;
});
