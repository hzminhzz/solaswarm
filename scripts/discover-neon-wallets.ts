import { isAddress } from "@solana/kit";
import { Effect, Exit, Layer } from "effect";
import { AppConfig } from "../apps/api/src/config.ts";
import {
  clusterWalletsByFunder,
  isBaseOrRoutingAsset,
  isDenylistedEntityLabel,
  isKnownCexLabel,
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

const DEFAULT_POOLS = 80;
const DEFAULT_PAGES = 8;
const DEFAULT_LIMIT = 2000;
const DEFAULT_CONCURRENCY = 4;
const FLUSH_THRESHOLD = 50;
const UPSERT_BATCH_SIZE = 25;
const CG_PACE_MS = 140;
const RPC_PACE_MS = 80;

const CURATED_BLUECHIP_MINTS: ReadonlyArray<{
  readonly mint: string;
  readonly symbol: string;
}> = [
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP" },
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK" },
  { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", symbol: "WIF" },
  { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", symbol: "RAY" },
  { mint: "2zMMhcVQEXDtdE4vsFS7S7D5oUodfJHE8vd1gnBouauv", symbol: "PENGU" },
  { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", symbol: "FARTCOIN" },
  { mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", symbol: "ORCA" },
  { mint: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7", symbol: "DRIFT" },
  { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", symbol: "PYTH" },
  { mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", symbol: "JTO" },
  { mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", symbol: "KMNO" },
  { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", symbol: "POPCAT" },
  { mint: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn", symbol: "PUMP" },
  { mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5", symbol: "MEW" },
  { mint: "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82", symbol: "BOME" },
  { mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", symbol: "TRUMP" },
];

interface CliOptions {
  readonly pools: number;
  readonly pages: number;
  readonly limit: number;
  readonly concurrency: number;
  readonly dryRun: boolean;
  readonly help: boolean;
}

interface HarvestedCandidate {
  readonly address: string;
  label: string | null;
  sourceTokenSymbol: string | null;
  readonly poolsSeen: Set<string>;
  fromLive24hTape: boolean;
  fromTopTraders: boolean;
  maxLiveBuyUsd: number;
  reportedRealizedPnlUsd: number;
  minTotalSwaps: number;
}

interface CompactFunderRecord {
  readonly walletAddress: string;
  readonly label: string | null;
  readonly funder: FirstFunderResult | null;
}

function parseCliArgs(argv: ReadonlyArray<string>): CliOptions {
  let pools = DEFAULT_POOLS;
  let pages = DEFAULT_PAGES;
  let limit = DEFAULT_LIMIT;
  let concurrency = DEFAULT_CONCURRENCY;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--pools" && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        pools = Math.min(150, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg.startsWith("--pools=")) {
      const parsed = Number.parseInt(arg.slice("--pools=".length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        pools = Math.min(150, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg === "--pages" && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        pages = Math.min(15, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg.startsWith("--pages=")) {
      const parsed = Number.parseInt(arg.slice("--pages=".length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        pages = Math.min(15, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg === "--limit" && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = Math.min(3000, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg.startsWith("--limit=")) {
      const parsed = Number.parseInt(arg.slice("--limit=".length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = Math.min(3000, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg === "--concurrency" && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        concurrency = Math.min(6, Math.max(1, Math.trunc(parsed)));
      }
    } else if (arg.startsWith("--concurrency=")) {
      const parsed = Number.parseInt(arg.slice("--concurrency=".length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        concurrency = Math.min(6, Math.max(1, Math.trunc(parsed)));
      }
    }
  }

  return { pools, pages, limit, concurrency, dryRun, help };
}

function printUsage(): void {
  console.log(
    [
      "Usage: node scripts/discover-neon-wallets.ts [options]",
      "",
      "Harvests unseen active Solana swing traders from liquid hot pools (24h tape + top 100 traders),",
      "audits them concurrently under strict Phase-B epistemic gates + paid-RPC MTM + 2-hop funder clustering,",
      "and streams ALL audited verdicts into Neon wallets in 25-row chunks (zero survivorship bias).",
      "",
      "Options:",
      `  --pools <N>        Active non-base Solana pools to harvest (default: ${DEFAULT_POOLS}, max: 150)`,
      `  --pages <N>        Megafilter pages per sort (default: ${DEFAULT_PAGES}, max: 15)`,
      `  --limit <N>        Max unseen candidates to score & persist (default: ${DEFAULT_LIMIT}, max: 3000)`,
      `  --concurrency <N>  Concurrent worker count (default: ${DEFAULT_CONCURRENCY}, max: 6)`,
      "  --dry-run          Harvest & rank candidates without scoring or writing to Neon",
      "  --help, -h         Show this help text",
    ].join("\n"),
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeGlobalPacer(minIntervalMs: number): () => Promise<void> {
  let nextSlotMs = 0;
  return async () => {
    const now = Date.now();
    const waitMs = Math.max(0, nextSlotMs - now);
    nextSlotMs = Math.max(now, nextSlotMs) + minIntervalMs;
    if (waitMs > 0) {
      await sleepMs(waitMs);
    }
  };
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

function asString(raw: unknown, fallback = ""): string {
  return typeof raw === "string" ? raw : fallback;
}

function maskWallet(addr: string): string {
  if (addr.length <= 10) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function formatCounts(counts: ReadonlyMap<string, number>): string {
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) return "(none)";
  return entries.map(([k, v]) => `${k}=${v}`).join(" | ");
}

async function loadNeonContext(sql: NeonSqlClient): Promise<{
  readonly existingAddrs: Set<string>;
  readonly basePrices: Map<string, number>;
  readonly neonHotPools: ReadonlyArray<MegafilterPool>;
  readonly existingFunders: ReadonlyArray<{
    readonly walletAddress: string;
    readonly label: string | null;
    readonly funderAddress: string | null;
    readonly rootFunderAddress: string | null;
  }>;
}> {
  const existingAddrs = new Set<string>();
  const existingFunders: Array<{
    readonly walletAddress: string;
    readonly label: string | null;
    readonly funderAddress: string | null;
    readonly rootFunderAddress: string | null;
  }> = [];

  const walletRows = await sql.query(
    `SELECT wallet_address, payload_json
     FROM wallets
     WHERE origin = 'live'`,
  );
  for (const row of walletRows) {
    const addr = asString(row.wallet_address);
    if (!addr) continue;
    existingAddrs.add(addr);
    const payload = parseJsonObject<Partial<LeaderboardWalletRow>>(row.payload_json);
    if (payload?.funderAddress || payload?.rootFunderAddress) {
      existingFunders.push({
        walletAddress: addr,
        label: payload.label ?? null,
        funderAddress: payload.funderAddress ?? null,
        rootFunderAddress: payload.rootFunderAddress ?? null,
      });
    }
  }

  const basePrices = new Map<string, number>();
  let neonHotPools: MegafilterPool[] = [];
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
          neonHotPools = [...pools];
          for (const pool of pools) {
            if (
              typeof pool?.baseTokenMint === "string" &&
              typeof pool?.baseTokenPriceUsd === "number" &&
              Number.isFinite(pool.baseTokenPriceUsd) &&
              pool.baseTokenPriceUsd > 0
            ) {
              basePrices.set(pool.baseTokenMint, pool.baseTokenPriceUsd);
            }
          }
        }
      } else if (key === "rwa_refresh") {
        const rwaMeta = parseJsonObject<{
          readonly assets?: ReadonlyArray<{
            readonly mint?: string;
            readonly priceUsd?: number | null;
          }>;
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
              basePrices.set(asset.mint, asset.priceUsd);
            }
          }
        }
        if (rwaMeta?.prices && typeof rwaMeta.prices === "object") {
          for (const [mint, price] of Object.entries(rwaMeta.prices)) {
            if (typeof price === "number" && Number.isFinite(price) && price > 0) {
              basePrices.set(mint, price);
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal: continue with fresh megafilter + wallet-derived prices.
  }

  return { existingAddrs, basePrices, neonHotPools, existingFunders };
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

function buildLeaderboardRow(
  candidate: HarvestedCandidate,
  score: SmartWalletScore,
  funder: FirstFunderResult | null,
  funderClusterId: string,
  scoredAtIso: string,
): LeaderboardWalletRow {
  return {
    walletAddress: score.walletAddress,
    label: candidate.label,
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
    funderAddress: funder?.funderAddress ?? null,
    rootFunderAddress: funder?.rootFunderAddress ?? null,
    funderClusterId,
    sourceTokenSymbol: candidate.sourceTokenSymbol,
    origin: "live",
    scoredAt: scoredAtIso,
  };
}

function makeWalletUpsertQuery(row: LeaderboardWalletRow, nowIso: string) {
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
      updated_at = EXCLUDED.updated_at
    WHERE wallets.origin = 'seed' OR EXCLUDED.origin = 'live'`,
    params: [
      row.walletAddress,
      row.proven,
      row.tier,
      Math.trunc(row.skillScore),
      row.realizedPnlUsd,
      row.epistemicVerdict,
      Math.trunc(row.ledgerCoverageBps),
      Math.trunc(row.top1ConcentrationBps),
      Math.trunc(row.recentClosedLots14d),
      row.heldBagDrawdownBps !== null ? Math.trunc(row.heldBagDrawdownBps) : null,
      JSON.stringify(row),
      nowIso,
      nowIso,
    ],
  };
}

async function flushWalletBatch(
  sql: NeonSqlClient,
  rows: ReadonlyArray<LeaderboardWalletRow>,
  nowIso: string,
): Promise<void> {
  if (rows.length === 0) return;
  const queries = rows.map((row) => makeWalletUpsertQuery(row, nowIso));
  for (let start = 0; start < queries.length; start += UPSERT_BATCH_SIZE) {
    const chunk = queries.slice(start, start + UPSERT_BATCH_SIZE);
    await sql.transaction(chunk);
  }
}

function normalizeRejectionKey(reason: string): string {
  const idx = reason.indexOf("(");
  return idx > 0 ? reason.slice(0, idx).trim() : reason.trim();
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
        `[discover-neon-wallets] dry-run offline mode: NEON_DATABASE_URL not set (pools=${opts.pools}, pages=${opts.pages}, limit=${opts.limit}, concurrency=${opts.concurrency}). 0 pools queried, 0 writes.`,
      );
      return;
    }
    throw new Error("NEON_DATABASE_URL environment variable is required for live discovery.");
  }

  const cgKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
  if (cgKey.length === 0) {
    if (opts.dryRun) {
      console.log(
        `[discover-neon-wallets] dry-run offline mode: COINGECKO_API_KEY not set (pools=${opts.pools}, pages=${opts.pages}, limit=${opts.limit}, concurrency=${opts.concurrency}).`,
      );
      return;
    }
    throw new Error("COINGECKO_API_KEY environment variable is required for live discovery.");
  }

  const sql = makeNeonHttpSqlClient(neonUrl);
  const { existingAddrs, basePrices, neonHotPools, existingFunders } = await loadNeonContext(sql);

  const LiveLayer = Layer.mergeAll(
    AppConfig.layer,
    CoinGeckoClient.layer.pipe(Layer.provide(AppConfig.layer)),
    SolanaRpcClient.layer.pipe(Layer.provide(AppConfig.layer)),
  );

  const paceCg = makeGlobalPacer(CG_PACE_MS);
  const paceRpc = makeGlobalPacer(RPC_PACE_MS);
  const startMs = Date.now();

  // Phase 1: Harvest diversified non-base Solana pools and unseen swing-trader candidates
  const harvestResult = await Effect.runPromise(
    Effect.gen(function* () {
      const cg = yield* CoinGeckoClient;

      const livePools: MegafilterPool[] = [];
      const sorts = [
        "h24_tx_count_desc",
        "h24_volume_usd_desc",
        "h24_price_change_percentage_desc",
      ] as const;

      for (const sort of sorts) {
        for (let page = 1; page <= opts.pages; page++) {
          yield* Effect.promise(() => paceCg());
          const megaExit = yield* Effect.exit(
            cg.getMegafilterPools({
              checks: "good_gt_score",
              reserveInUsdMin: 50_000,
              h24VolumeUsdMin: 100_000,
              sort,
              page,
              maxRetries: 1,
            }),
          );
          if (Exit.isSuccess(megaExit) && megaExit.value.length > 0) {
            livePools.push(...megaExit.value);
          } else {
            break;
          }
        }
      }

      const curatedPoolStubs: MegafilterPool[] = CURATED_BLUECHIP_MINTS.map((b) => ({
        id: `curated:${b.mint}`,
        poolAddress: b.mint,
        name: b.symbol,
        dexId: null,
        baseTokenMint: b.mint,
        baseTokenSymbol: b.symbol,
        baseTokenName: b.symbol,
        baseTokenDecimals: null,
        quoteTokenMint: null,
        baseTokenPriceUsd: basePrices.get(b.mint) ?? null,
        reserveInUsd: 0,
        volume24hUsd: 0,
        fdvUsd: null,
        marketCapUsd: null,
        poolCreatedAt: null,
        buys24h: null,
        sells24h: null,
        buyers24h: null,
        sellers24h: null,
      }));

      // Deduplicate by BOTH baseTokenMint AND normalized uppercase symbol (eliminates duplicate-symbol clones like UBF)
      const mergedPools: MegafilterPool[] = [];
      const seenMints = new Set<string>();
      const seenSymbols = new Set<string>();
      for (const pool of [...curatedPoolStubs, ...livePools, ...neonHotPools]) {
        const mint = pool.baseTokenMint;
        if (!mint || !isAddress(mint) || seenMints.has(mint)) continue;
        if (isBaseOrRoutingAsset(mint, pool.baseTokenSymbol)) continue;
        const normSym = pool.baseTokenSymbol?.trim().toUpperCase() ?? "";
        if (normSym.length > 0 && seenSymbols.has(normSym)) continue;
        if (
          typeof pool.baseTokenPriceUsd === "number" &&
          Number.isFinite(pool.baseTokenPriceUsd) &&
          pool.baseTokenPriceUsd > 0
        ) {
          basePrices.set(mint, pool.baseTokenPriceUsd);
        }
        seenMints.add(mint);
        if (normSym.length > 0) seenSymbols.add(normSym);
        mergedPools.push(pool);
        if (mergedPools.length >= opts.pools) break;
      }

      const candidatesByAddr = new Map<string, HarvestedCandidate>();
      const harvestTarget = Math.max(opts.limit * 2, 3000);

      const getOrCreateCandidate = (
        address: string,
        symbol: string | null,
      ): HarvestedCandidate => {
        let entry = candidatesByAddr.get(address);
        if (!entry) {
          entry = {
            address,
            label: null,
            sourceTokenSymbol: symbol,
            poolsSeen: new Set<string>(),
            fromLive24hTape: false,
            fromTopTraders: false,
            maxLiveBuyUsd: 0,
            reportedRealizedPnlUsd: 0,
            minTotalSwaps: Number.POSITIVE_INFINITY,
          };
          candidatesByAddr.set(address, entry);
        } else if (!entry.sourceTokenSymbol && symbol) {
          entry.sourceTokenSymbol = symbol;
        }
        return entry;
      };

      let nextPoolIdx = 0;
      let poolsScanned = 0;

      const harvestWorker = Effect.gen(function* () {
        while (true) {
          if (candidatesByAddr.size >= harvestTarget) return;
          const myIdx = nextPoolIdx;
          if (myIdx >= mergedPools.length) return;
          nextPoolIdx += 1;
          poolsScanned += 1;

          const pool = mergedPools[myIdx]!;
          const mint = pool.baseTokenMint;
          const symbol = pool.baseTokenSymbol ?? mint.slice(0, 6);

          // 1a. Top 100 profitable traders per token (lowered single-token PnL floor to $500 for diversified swing winners)
          yield* Effect.promise(() => paceCg());
          const topExit = yield* Effect.exit(
            cg.getTokenTopTraders(mint, {
              sort: "realized_pnl_usd_desc",
              traders: 100,
              includeAddressLabel: true,
              maxRetries: 1,
            }),
          );
          if (Exit.isSuccess(topExit)) {
            for (const tr of topExit.value) {
              const addr = tr.address;
              if (!addr || !isAddress(addr)) continue;
              if (existingAddrs.has(addr) || KNOWN_SOLANA_CEX_ADDRESSES.has(addr)) continue;
              const lbl = tr.label ?? tr.name;
              if (
                isKnownCexLabel(lbl) ||
                isDenylistedEntityLabel(lbl) ||
                isKnownCexLabel(tr.name) ||
                isDenylistedEntityLabel(tr.name)
              ) {
                continue;
              }
              const totalSwaps = tr.totalBuyCount + tr.totalSellCount;
              if (tr.totalBuyCount < 1 || totalSwaps > 600) continue;
              if (tr.totalBuyTokenAmount <= 0) continue;
              if (tr.totalSellTokenAmount > 1.35 * tr.totalBuyTokenAmount) continue;
              if (!Number.isFinite(tr.realizedPnlUsd) || tr.realizedPnlUsd < 500) continue;

              const entry = getOrCreateCandidate(addr, symbol);
              entry.poolsSeen.add(mint);
              entry.fromTopTraders = true;
              if (!entry.label && lbl) entry.label = lbl;
              if (tr.realizedPnlUsd > entry.reportedRealizedPnlUsd) {
                entry.reportedRealizedPnlUsd = tr.realizedPnlUsd;
              }
              if (totalSwaps < entry.minTotalSwaps) {
                entry.minTotalSwaps = totalSwaps;
              }
            }
          }

          if (candidatesByAddr.size >= harvestTarget) return;

          // 1b. Live 24h non-anomalous swap buyers ($500..$250k, 1..4 fills = active human sizing)
          yield* Effect.promise(() => paceCg());
          const tradesExit = yield* Effect.exit(
            cg.getTokenTrades(mint, {
              tradingPeriod: "1d",
              perPage: 100,
              tradeVolumeInUsdGreaterThan: 500,
              includeAnomalous: false,
              maxRetries: 1,
            }),
          );
          if (Exit.isSuccess(tradesExit)) {
            const appearanceCount = new Map<string, number>();
            const maxBuyByWallet = new Map<string, number>();
            for (const t of tradesExit.value.trades) {
              const addr = t.txFromAddress;
              if (!addr || !isAddress(addr)) continue;
              appearanceCount.set(addr, (appearanceCount.get(addr) ?? 0) + 1);
              if (
                t.kind === "buy" &&
                !t.isAnomalous &&
                Number.isFinite(t.volumeInUsd) &&
                t.volumeInUsd >= 500 &&
                t.volumeInUsd <= 250_000
              ) {
                const prevMax = maxBuyByWallet.get(addr) ?? 0;
                if (t.volumeInUsd > prevMax) maxBuyByWallet.set(addr, t.volumeInUsd);
              }
            }
            for (const [addr, maxBuy] of maxBuyByWallet.entries()) {
              if (existingAddrs.has(addr) || KNOWN_SOLANA_CEX_ADDRESSES.has(addr)) continue;
              const count = appearanceCount.get(addr) ?? 0;
              if (count < 1 || count > 4) continue;
              const entry = getOrCreateCandidate(addr, symbol);
              entry.poolsSeen.add(mint);
              entry.fromLive24hTape = true;
              if (maxBuy > entry.maxLiveBuyUsd) entry.maxLiveBuyUsd = maxBuy;
            }
          }
        }
      });

      yield* Effect.all(
        Array.from({ length: opts.concurrency }, () => harvestWorker),
        { concurrency: opts.concurrency },
      );

      // Rank for diversified active swing traders (sweet spot for Phase-B currency + concentration)
      const ranked = [...candidatesByAddr.values()]
        .sort((a, b) => {
          const bothA = a.fromLive24hTape && a.fromTopTraders ? 1 : 0;
          const bothB = b.fromLive24hTape && b.fromTopTraders ? 1 : 0;
          if (bothB !== bothA) return bothB - bothA;
          if (b.poolsSeen.size !== a.poolsSeen.size) return b.poolsSeen.size - a.poolsSeen.size;
          const liveA = a.fromLive24hTape ? 1 : 0;
          const liveB = b.fromLive24hTape ? 1 : 0;
          if (liveB !== liveA) return liveB - liveA;
          const swingA = a.minTotalSwaps <= 250 ? 1 : 0;
          const swingB = b.minTotalSwaps <= 250 ? 1 : 0;
          if (swingB !== swingA) return swingB - swingA;
          if (b.reportedRealizedPnlUsd !== a.reportedRealizedPnlUsd) {
            return b.reportedRealizedPnlUsd - a.reportedRealizedPnlUsd;
          }
          if (b.maxLiveBuyUsd !== a.maxLiveBuyUsd) return b.maxLiveBuyUsd - a.maxLiveBuyUsd;
          return a.address.localeCompare(b.address);
        })
        .slice(0, opts.limit);

      return {
        pools: mergedPools,
        poolsScanned,
        totalHarvested: candidatesByAddr.size,
        selected: ranked,
      };
    }).pipe(Effect.provide(LiveLayer)),
  );

  const bothCount = harvestResult.selected.filter(
    (c) => c.fromLive24hTape && c.fromTopTraders,
  ).length;
  const multiPoolCount = harvestResult.selected.filter((c) => c.poolsSeen.size >= 2).length;
  const tapeCount = harvestResult.selected.filter((c) => c.fromLive24hTape).length;
  const harvestSec = Math.round((Date.now() - startMs) / 1000);

  console.log(
    `[discover-neon-wallets] mode=${opts.dryRun ? "dry-run" : "live"} poolsScanned=${harvestResult.poolsScanned}/${harvestResult.pools.length} existingLive=${existingAddrs.size} harvestedUnseen=${harvestResult.totalHarvested} selected=${harvestResult.selected.length} (both=${bothCount}, multiPool=${multiPoolCount}, from24hTape=${tapeCount}) harvestSec=${harvestSec}s`,
  );

  if (opts.dryRun || harvestResult.selected.length === 0) {
    for (const c of harvestResult.selected.slice(0, 15)) {
      console.log(
        `  - ${maskWallet(c.address)} | pools=${c.poolsSeen.size} | tape=${c.fromLive24hTape} | top=${c.fromTopTraders} | swaps=${Number.isFinite(c.minTotalSwaps) ? c.minTotalSwaps : "n/a"} | maxBuy=$${round2(c.maxLiveBuyUsd)} | repPnl=$${round2(c.reportedRealizedPnlUsd)}`,
      );
    }
    return;
  }

  // Phase 2: Streaming concurrent Phase-B audit with durable 50-wallet Neon checkpoints
  const nowSec = Math.floor(Date.now() / 1000);
  const nowIso = new Date(nowSec * 1000).toISOString();

  let rpcMtmAttempted = 0;
  let rpcMtmSucceeded = 0;
  let rpcFunderAttempted = 0;
  let rpcFunderSucceeded = 0;
  let cgSkipped = 0;
  let completed = 0;
  let persistedTotal = 0;

  const verdictCounts = new Map<ApiEpistemicVerdict, number>();
  const rejectionCounts = new Map<string, number>();
  const activeVerifiedRows: LeaderboardWalletRow[] = [];
  const activePartialSample: Array<{
    readonly walletAddress: string;
    readonly realizedPnlUsd: number;
    readonly ledgerCoverageBps: number;
    readonly recentClosedLots14d: number;
    readonly g2CurrencyStatus: string;
    readonly heldBagMtmStatus: string;
  }> = [];
  let activePartialCount = 0;
  const compactFunders: CompactFunderRecord[] = [];
  const pendingFlush: LeaderboardWalletRow[] = [];
  let flushChain: Promise<void> = Promise.resolve();

  const enqueueFlush = (force: boolean): Promise<void> => {
    if (!force && pendingFlush.length < FLUSH_THRESHOLD) {
      return Promise.resolve();
    }
    const batch = pendingFlush.splice(0, pendingFlush.length);
    if (batch.length === 0) return Promise.resolve();
    flushChain = flushChain.then(async () => {
      await flushWalletBatch(sql, batch, nowIso);
      persistedTotal += batch.length;
    });
    return flushChain;
  };

  let nextCandidateIdx = 0;
  const totalSelected = harvestResult.selected.length;

  await Effect.runPromise(
    Effect.gen(function* () {
      const cg = yield* CoinGeckoClient;
      const rpc = yield* SolanaRpcClient;

      const auditWorker = Effect.gen(function* () {
        while (true) {
          const myIdx = nextCandidateIdx;
          if (myIdx >= totalSelected) return;
          nextCandidateIdx += 1;
          const candidate = harvestResult.selected[myIdx]!;

          yield* Effect.promise(() => paceCg());
          const pnlExit = yield* Effect.exit(
            cg.getWalletPnl(candidate.address, { perPage: 300, bucket: "global", maxRetries: 1 }),
          );
          if (Exit.isFailure(pnlExit)) {
            cgSkipped += 1;
            completed += 1;
            continue;
          }

          yield* Effect.promise(() => paceCg());
          const tradesExit = yield* Effect.exit(
            cg.getWalletTrades(candidate.address, {
              includeAnomalous: true,
              perPage: 100,
              bucket: "global",
              maxRetries: 1,
            }),
          );
          if (Exit.isFailure(tradesExit)) {
            cgSkipped += 1;
            completed += 1;
            continue;
          }

          const tokenPricesByMint = deriveTokenPricesForWallet(
            basePrices,
            pnlExit.value,
            tradesExit.value,
          );

          // Stage 1: Preliminary Phase-B score (0 RPC calls)
          let score = scoreSmartWallet(
            pnlExit.value,
            tradesExit.value,
            undefined,
            candidate.label,
            { tokenPricesByMint, nowSec },
          );

          // Stage 2: Paid-RPC MTM (skipping BOT_OR_ARB & FAIL to prevent market-maker OOM)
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
            yield* Effect.promise(() => paceRpc());
            const heldExit = yield* Effect.exit(
              rpc.getWalletTokenAccounts(candidate.address, { maxAttempts: 2 }),
            );
            if (Exit.isSuccess(heldExit)) {
              rpcMtmSucceeded += 1;
              const rpcHeldBalances: ReadonlyArray<WalletTokenAccountRow> = heldExit.value;
              score = scoreSmartWallet(
                pnlExit.value,
                tradesExit.value,
                undefined,
                candidate.label,
                { rpcHeldBalances, tokenPricesByMint, nowSec },
              );
            }
          }

          // Stage 3: Paid-RPC 2-hop funder & dynamic hub tracing for ACTIVE_VERIFIED and active-14d PARTIAL_OFF_DEX
          let funder: FirstFunderResult | null = null;
          const needsFunder =
            score.epistemicVerdict === "ACTIVE_VERIFIED" ||
            (score.epistemicVerdict === "PARTIAL_OFF_DEX" && score.recentClosedLots14d >= 1);

          if (needsFunder) {
            rpcFunderAttempted += 1;
            yield* Effect.promise(() => paceRpc());
            const funderExit = yield* Effect.exit(
              rpc.findFirstSolFunder(candidate.address, {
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

          const row = buildLeaderboardRow(
            candidate,
            score,
            funder,
            `wallet:${candidate.address}`,
            nowIso,
          );

          verdictCounts.set(
            row.epistemicVerdict,
            (verdictCounts.get(row.epistemicVerdict) ?? 0) + 1,
          );
          if (row.epistemicVerdict === "ACTIVE_VERIFIED") {
            activeVerifiedRows.push(row);
            console.log(
              `  [ACTIVE_VERIFIED #${activeVerifiedRows.length}] ${row.walletAddress} | tier=${row.tier} | pnl=$${row.realizedPnlUsd} | pf=${row.profitFactor ?? "null"} | wr=${row.winRate} | cov=${row.ledgerCoverageBps}bps | top1=${row.top1ConcentrationBps}bps | lots14d=${row.recentClosedLots14d} | dd=${row.heldBagDrawdownBps ?? "null"}bps`,
            );
          } else {
            for (const reason of row.rejectionReasons) {
              const key = normalizeRejectionKey(reason);
              rejectionCounts.set(key, (rejectionCounts.get(key) ?? 0) + 1);
            }
            if (row.epistemicVerdict === "PARTIAL_OFF_DEX" && row.recentClosedLots14d >= 1) {
              activePartialCount += 1;
              if (activePartialSample.length < 20) {
                activePartialSample.push({
                  walletAddress: row.walletAddress,
                  realizedPnlUsd: row.realizedPnlUsd,
                  ledgerCoverageBps: row.ledgerCoverageBps,
                  recentClosedLots14d: row.recentClosedLots14d,
                  g2CurrencyStatus: row.g2CurrencyStatus,
                  heldBagMtmStatus: row.heldBagMtmStatus,
                });
              }
            }
          }

          if (funder !== null && (funder.funderAddress !== null || funder.rootFunderAddress !== null)) {
            compactFunders.push({
              walletAddress: candidate.address,
              label: candidate.label,
              funder,
            });
          }

          pendingFlush.push(row);
          completed += 1;

          if (pendingFlush.length >= FLUSH_THRESHOLD) {
            yield* Effect.promise(() => enqueueFlush(false));
          }

          if (completed % 50 === 0 || completed === totalSelected) {
            const heapMb = Math.round(process.memoryUsage().heapUsed / (1024 * 1024));
            const elapsedSec = Math.round((Date.now() - startMs) / 1000);
            console.log(
              `  [progress ${completed}/${totalSelected}] persisted=${persistedTotal} verified=${activeVerifiedRows.length} partial14d=${activePartialCount} cgSkip=${cgSkipped} rpcMtm=${rpcMtmSucceeded}/${rpcMtmAttempted} heap=${heapMb}MB elapsed=${elapsedSec}s`,
            );
          }
        }
      });

      yield* Effect.all(
        Array.from({ length: opts.concurrency }, () => auditWorker),
        { concurrency: opts.concurrency },
      );
    }).pipe(Effect.provide(LiveLayer)),
  );

  // Flush final partial batch
  await enqueueFlush(true);
  await flushChain;

  // Phase 3: Global funder clustering pass across existing Neon funders + newly discovered funders
  const newFunderAddrs = new Set(compactFunders.map((f) => f.walletAddress));
  const funderInputs: FirstFunderResult[] = [];
  const knownLabels = new Map<string, string | null>();

  for (const existing of existingFunders) {
    if (newFunderAddrs.has(existing.walletAddress)) continue;
    knownLabels.set(existing.walletAddress, existing.label);
    funderInputs.push({
      walletAddress: existing.walletAddress,
      funderAddress: existing.funderAddress,
      rootFunderAddress: existing.rootFunderAddress,
      hopChain: existing.funderAddress ? [existing.funderAddress] : [],
      fundingSignature: null,
      fundingBlockTime: null,
      fundingLamports: null,
      historyTruncated: false,
      signaturesScanned: 0,
      method: existing.funderAddress ? "system_instruction" : "none",
    });
  }
  for (const rec of compactFunders) {
    knownLabels.set(rec.walletAddress, rec.label);
    if (rec.funder !== null) {
      funderInputs.push(rec.funder);
    }
  }

  const clusterSummary = clusterWalletsByFunder(funderInputs, knownLabels);
  const clusterUpdates: Array<{ readonly walletAddress: string; readonly clusterId: string }> = [];
  for (const assignment of clusterSummary.assignments) {
    if (!newFunderAddrs.has(assignment.walletAddress)) continue;
    if (assignment.funderClusterId !== `wallet:${assignment.walletAddress}`) {
      clusterUpdates.push({
        walletAddress: assignment.walletAddress,
        clusterId: assignment.funderClusterId,
      });
    }
  }

  if (clusterUpdates.length > 0) {
    const updateQueries = clusterUpdates.map((u) => ({
      query: `UPDATE wallets
              SET payload_json = jsonb_set(payload_json, '{funderClusterId}', to_jsonb($2::text), true),
                  updated_at = $3
              WHERE wallet_address = $1`,
      params: [u.walletAddress, u.clusterId, nowIso],
    }));
    for (let start = 0; start < updateQueries.length; start += UPSERT_BATCH_SIZE) {
      await sql.transaction(updateQueries.slice(start, start + UPSERT_BATCH_SIZE));
    }
  }

  const clusterByAddr = new Map(
    clusterSummary.assignments.map((a) => [a.walletAddress, a.funderClusterId]),
  );

  const totalSec = Math.round((Date.now() - startMs) / 1000);
  const scoredTotal = completed - cgSkipped;

  console.log("");
  console.log("=== Aggressive Live Discovery Summary (Strict Phase-B Gates, Unbiased Funnel) ===");
  console.log(`Elapsed   : ${totalSec}s`);
  console.log(`Scored    : ${scoredTotal}/${totalSelected} unseen wallets (CG skipped: ${cgSkipped}, persisted: ${persistedTotal})`);
  console.log(`RPC MTM   : ${rpcMtmSucceeded}/${rpcMtmAttempted} succeeded`);
  console.log(`RPC Funder: ${rpcFunderSucceeded}/${rpcFunderAttempted} succeeded (cluster updates: ${clusterUpdates.length})`);
  console.log(`Verdicts  : ${formatCounts(verdictCounts)}`);
  console.log(`Clusters  : ${clusterSummary.independentClusterCount} independent, ${clusterSummary.sybilFlaggedCount} sybil-flagged (funder-traced cohort)`);
  console.log(`Top gates : ${formatCounts(rejectionCounts)}`);

  if (activeVerifiedRows.length > 0) {
    console.log(`\nNEW ACTIVE_VERIFIED wallets (${activeVerifiedRows.length}):`);
    for (const w of activeVerifiedRows) {
      const cid = clusterByAddr.get(w.walletAddress) ?? w.funderClusterId;
      console.log(
        `  + ${w.walletAddress} | tier=${w.tier} | pnl=$${w.realizedPnlUsd} | pf=${w.profitFactor ?? "null"} | wr=${w.winRate} | cov=${w.ledgerCoverageBps}bps | top1=${w.top1ConcentrationBps}bps | lots14d=${w.recentClosedLots14d} | dd=${w.heldBagDrawdownBps ?? "null"}bps | cluster=${cid}`,
      );
    }
  }
  if (activePartialSample.length > 0) {
    console.log(`\nNEW active-14d PARTIAL_OFF_DEX control wallets (${activePartialCount} total; sample ${activePartialSample.length}):`);
    for (const w of activePartialSample.slice(0, 10)) {
      console.log(
        `  ~ ${maskWallet(w.walletAddress)} | pnl=$${w.realizedPnlUsd} | cov=${w.ledgerCoverageBps}bps | lots14d=${w.recentClosedLots14d} | g2=${w.g2CurrencyStatus} | mtm=${w.heldBagMtmStatus}`,
      );
    }
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[discover-neon-wallets] ERROR: ${msg}`);
  process.exitCode = 1;
});
