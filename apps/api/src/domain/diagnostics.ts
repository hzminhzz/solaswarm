import type {
  OnchainTradeRow,
  OnchainTradesPage,
  WalletBalancesResult,
  WalletPnlResult,
  WalletTokenPnlStat,
} from "../services/coingecko.ts";
import type {
  AssetClass,
  DiagnosticResponse,
  LeaderboardWalletRow,
  ProvenanceMeta,
} from "./contracts.ts";
import { CURATED_RWA_ALL_MINTS, CURATED_RWA_BY_MINT } from "./rwa-catalog.ts";
import { computeMatchedTokenLot, type WalletLeakArchetype } from "./scoring.ts";

export interface BuildWalletDiagnosticParams {
  readonly walletAddress: string;
  readonly cached: boolean;
  readonly diagnosedAt?: string;
  readonly scoreRow: LeaderboardWalletRow;
  readonly pnl: WalletPnlResult;
  readonly tradesPage: OnchainTradesPage;
  readonly balances?: WalletBalancesResult;
  readonly provenCohort: ReadonlyArray<LeaderboardWalletRow>;
  readonly provenance: ProvenanceMeta;
}

const KNOWN_STABLE_MINTS = new Set<string>([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "EjmyN6qEC1Tf1JxiG1ae7UTJhUxSwk1TCWNWqxWV4J6o", // DAI
]);

const KNOWN_STABLE_SYMBOLS = new Set<string>([
  "USDC",
  "USDT",
  "PYUSD",
  "USDS",
  "USDG",
  "DAI",
  "FDUSD",
  "TUSD",
  "UXD",
]);

function classifyTokenAssetClass(mint: string, symbol: string | null): AssetClass {
  if (CURATED_RWA_ALL_MINTS.has(mint)) return "rwa";
  if (KNOWN_STABLE_MINTS.has(mint)) return "stable";
  const upper = symbol?.trim().toUpperCase() ?? "";
  if (upper.length > 0 && KNOWN_STABLE_SYMBOLS.has(upper)) return "stable";
  return "crypto";
}

function archetypeDisplayLabel(archetype: WalletLeakArchetype): string {
  switch (archetype) {
    case "clean_edge":
      return "Proven Alpha Edge";
    case "negative_skew_high_wr":
      return "High-WR Negative-Skew Leak";
    case "mev_or_anomalous_flow":
      return "MEV / Anomalous Flow";
    case "market_maker_or_arb_bot":
      return "Market Maker / Arb Bot";
    case "off_dex_inventory_taint":
      return "Off-DEX Inventory Taint";
    case "bagholding_drag":
      return "Bagholding Drawdown Drag";
    case "insufficient_sample":
      return "Small Track Record";
    case "negative_realized_pnl":
      return "Net Realized Loss";
    case "below_pnl_floor":
      return "Below Realized PnL Floor";
    case "weak_profit_factor":
      return "Thin Profit Factor";
  }
}

function resolveVerdict(row: LeaderboardWalletRow): DiagnosticResponse["verdict"] {
  if (row.epistemicVerdict === "ACTIVE_VERIFIED" || row.proven) return "PROVEN_EDGE";
  if (row.epistemicVerdict === "PARTIAL_OFF_DEX") {
    return "DEVELOPING";
  }
  if (
    row.epistemicVerdict === "BOT_OR_ARB" ||
    row.isMarketMakerOrArb ||
    row.leakArchetype === "market_maker_or_arb_bot" ||
    row.leakArchetype === "mev_or_anomalous_flow"
  ) {
    return "BOT_OR_MM_FILTERED";
  }
  if (row.leakArchetype === "negative_skew_high_wr") {
    return "NEGATIVE_SKEW_LEAK";
  }
  if (row.leakArchetype === "insufficient_sample") {
    return "SMALL_SAMPLE";
  }
  return "DEVELOPING";
}

function formatUsdCompact(value: number): string {
  const sign = value < 0 ? "-" : value > 0 ? "+" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

function formatHoldDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "Unmeasured";
  if (seconds <= 0) return "<1m";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86_400) return `${(seconds / 3600).toFixed(1)}h`;
  return `${(seconds / 86_400).toFixed(1)}d`;
}

function computeMedian(values: ReadonlyArray<number | null | undefined>): number {
  const clean = values
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (clean.length === 0) return 0;
  const mid = Math.floor(clean.length / 2);
  if (clean.length % 2 === 1) return clean[mid]!;
  return (clean[mid - 1]! + clean[mid]!) / 2;
}

function parseTimestampMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric > 1e12 ? numeric : numeric * 1000;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function tradePrimaryMint(trade: OnchainTradeRow): string | null {
  if (trade.kind === "buy") return trade.toTokenAddress ?? trade.fromTokenAddress;
  if (trade.kind === "sell") return trade.fromTokenAddress ?? trade.toTokenAddress;
  return trade.toTokenAddress ?? trade.fromTokenAddress;
}

const KNOWN_SYMBOLS_BY_MINT: ReadonlyMap<string, string> = new Map([
  ["So11111111111111111111111111111111111111112", "SOL"],
  ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "USDC"],
  ["Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USDT"],
  ["2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "PYUSD"],
  ["USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", "USDS"],
  ["2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", "USDG"],
  ["EjmyN6qEC1Tf1JxiG1ae7UTJhUxSwk1TCWNWqxWV4J6o", "DAI"],
]);

function round2(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

export function orderDecidedTokens(
  decidedTokens: ReadonlyArray<WalletTokenPnlStat>,
  trades: ReadonlyArray<OnchainTradeRow>,
): ReadonlyArray<WalletTokenPnlStat> {
  const latestTsByMint = new Map<string, number>();
  for (const trade of trades) {
    const mint = tradePrimaryMint(trade);
    const ts = parseTimestampMs(trade.blockTimestamp);
    if (mint && ts !== null) {
      const prev = latestTsByMint.get(mint);
      if (prev === undefined || ts > prev) {
        latestTsByMint.set(mint, ts);
      }
    }
  }

  return [...decidedTokens].sort((a, b) => {
    const tsA = latestTsByMint.get(a.address);
    const tsB = latestTsByMint.get(b.address);
    if (tsA !== undefined && tsB !== undefined && tsA !== tsB) return tsA - tsB;
    // Unmatched older tokens (no recent trade timestamp) precede recent timestamped tokens
    if (tsA === undefined && tsB !== undefined) return -1;
    if (tsA !== undefined && tsB === undefined) return 1;
    const volA = a.totalBuyUsd + a.totalSellUsd;
    const volB = b.totalBuyUsd + b.totalSellUsd;
    if (volA !== volB) return volB - volA;
    return a.address.localeCompare(b.address);
  });
}

function buildExpectancy(
  decidedTokens: ReadonlyArray<WalletTokenPnlStat>,
): DiagnosticResponse["expectancy"] {
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let winningTokens = 0;
  let losingTokens = 0;

  for (const token of decidedTokens) {
    if (token.realizedPnlUsd > 0) {
      winningTokens += 1;
      grossProfitUsd += token.realizedPnlUsd;
    } else if (token.realizedPnlUsd < 0) {
      losingTokens += 1;
      grossLossUsd += Math.abs(token.realizedPnlUsd);
    }
  }

  const avgWinUsd = winningTokens > 0 ? round2(grossProfitUsd / winningTokens) : 0;
  const avgLossUsd = losingTokens > 0 ? round2(grossLossUsd / losingTokens) : 0;
  const expectancyUsd =
    decidedTokens.length > 0
      ? round2((grossProfitUsd - grossLossUsd) / decidedTokens.length)
      : 0;
  const payoffRatio = avgLossUsd > 0 ? round2(avgWinUsd / avgLossUsd) : null;

  return {
    avgWinUsd,
    avgLossUsd,
    expectancyUsd,
    payoffRatio,
  };
}

function buildStreaks(
  orderedDecidedTokens: ReadonlyArray<WalletTokenPnlStat>,
): DiagnosticResponse["streaks"] {
  let bestWinStreak = 0;
  let worstLossStreak = 0;
  let currentStreak = 0;

  for (const token of orderedDecidedTokens) {
    if (token.realizedPnlUsd > 0) {
      currentStreak = currentStreak > 0 ? currentStreak + 1 : 1;
      if (currentStreak > bestWinStreak) bestWinStreak = currentStreak;
    } else if (token.realizedPnlUsd < 0) {
      currentStreak = currentStreak < 0 ? currentStreak - 1 : -1;
      if (-currentStreak > worstLossStreak) worstLossStreak = -currentStreak;
    }
  }

  return {
    bestWinStreak,
    worstLossStreak,
    currentStreak,
  };
}

const SIZE_BUCKETS: ReadonlyArray<"<$1K" | "$1K-$10K" | "$10K-$50K" | ">$50K"> = [
  "<$1K",
  "$1K-$10K",
  "$10K-$50K",
  ">$50K",
];

function sizeBucketForBuyUsd(
  totalBuyUsd: number,
): "<$1K" | "$1K-$10K" | "$10K-$50K" | ">$50K" {
  if (totalBuyUsd < 1_000) return "<$1K";
  if (totalBuyUsd < 10_000) return "$1K-$10K";
  if (totalBuyUsd < 50_000) return "$10K-$50K";
  return ">$50K";
}

function buildWinRateBySize(
  decidedTokens: ReadonlyArray<WalletTokenPnlStat>,
): DiagnosticResponse["winRateBySize"] {
  const accum = new Map<
    "<$1K" | "$1K-$10K" | "$10K-$50K" | ">$50K",
    { decided: number; wins: number; realizedPnlUsd: number }
  >(SIZE_BUCKETS.map((bucket) => [bucket, { decided: 0, wins: 0, realizedPnlUsd: 0 }]));

  for (const token of decidedTokens) {
    const bucket = sizeBucketForBuyUsd(token.totalBuyUsd);
    const entry = accum.get(bucket)!;
    entry.decided += 1;
    if (token.realizedPnlUsd > 0) entry.wins += 1;
    entry.realizedPnlUsd += token.realizedPnlUsd;
  }

  return SIZE_BUCKETS.map((bucket) => {
    const entry = accum.get(bucket)!;
    return {
      bucket,
      decided: entry.decided,
      wins: entry.wins,
      winRate: entry.decided > 0 ? Math.round((entry.wins / entry.decided) * 1000) / 1000 : 0,
      realizedPnlUsd: round2(entry.realizedPnlUsd),
    };
  });
}

function buildEquityCurve(
  orderedDecidedTokens: ReadonlyArray<WalletTokenPnlStat>,
): DiagnosticResponse["equityCurve"] {
  if (orderedDecidedTokens.length === 0) {
    return [];
  }

  const ordered = orderedDecidedTokens;

  const maxPoints = 50;
  const chunkSize = Math.max(1, Math.ceil(ordered.length / maxPoints));
  const points: Array<{
    readonly label: string;
    readonly cumulativePnlUsd: number;
    readonly drawdownUsd: number;
  }> = [];

  let cumulative = 0;
  let peak = 0;

  for (let i = 0; i < ordered.length; i += chunkSize) {
    const slice = ordered.slice(i, i + chunkSize);
    for (const token of slice) {
      cumulative += token.realizedPnlUsd;
    }
    if (cumulative > peak) {
      peak = cumulative;
    }
    const drawdown = Math.min(0, cumulative - peak);
    const last = slice[slice.length - 1]!;
    const label =
      slice.length === 1
        ? (last.symbol ?? last.address.slice(0, 6))
        : `${last.symbol ?? last.address.slice(0, 6)} (+${slice.length - 1})`;
    points.push({
      label,
      cumulativePnlUsd: Math.round(cumulative * 100) / 100,
      drawdownUsd: Math.round(drawdown * 100) / 100,
    });
  }

  return points;
}

function buildActivityHeatmap(
  trades: ReadonlyArray<OnchainTradeRow>,
): DiagnosticResponse["activityHeatmap"] {
  const counts = new Array<number>(7 * 24).fill(0);
  for (const trade of trades) {
    const ts = parseTimestampMs(trade.blockTimestamp);
    if (ts === null) continue;
    const date = new Date(ts);
    const day = date.getUTCDay();
    const hour = date.getUTCHours();
    counts[day * 24 + hour] = (counts[day * 24 + hour] ?? 0) + 1;
  }

  const cells: Array<{
    readonly dayOfWeek: number;
    readonly hourUtc: number;
    readonly count: number;
  }> = [];
  for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
    for (let hourUtc = 0; hourUtc < 24; hourUtc++) {
      cells.push({
        dayOfWeek,
        hourUtc,
        count: counts[dayOfWeek * 24 + hourUtc] ?? 0,
      });
    }
  }
  return cells;
}

function buildInsight(
  row: LeaderboardWalletRow,
  verdict: DiagnosticResponse["verdict"],
): DiagnosticResponse["insight"] {
  const wrPct = `${(row.winRate * 100).toFixed(1)}%`;
  const wilsonPct = `${(row.wilsonLowerBound * 100).toFixed(1)}%`;
  const pfLabel = row.profitFactor !== null ? `${row.profitFactor.toFixed(2)}x` : "Unmeasured";
  const pnlLabel = formatUsdCompact(row.realizedPnlUsd);
  const coveragePct = `${(row.ledgerCoverageBps / 100).toFixed(1)}%`;
  const concentrationPct = `${(row.top1ConcentrationBps / 100).toFixed(1)}%`;
  const cadenceLabel = row.tradesPerDay !== null ? `~${row.tradesPerDay} swaps/day` : "Unmeasured cadence";

  let headline: string;
  if (row.epistemicVerdict === "PARTIAL_OFF_DEX") {
    headline = `Partial Off-DEX Ledger (${coveragePct} matched coverage): ${pnlLabel} matched realized PnL across ${row.decidedTokens} non-base tokens — tracked separately in PIT Crucible, never labeled as bot.`;
  } else if (row.epistemicVerdict === "UNMEASURED") {
    headline = `Unmeasured Epistemic State (${pnlLabel} matched PnL, ${pfLabel} PF, ${wrPct} WR) — required hold, cadence, G2 currency, or RPC held-bag MTM measurements are incomplete.`;
  } else {
    switch (verdict) {
      case "PROVEN_EDGE":
        headline = `Active Verified Tier ${row.tier} smart wallet (${pnlLabel} matched PnL, ${pfLabel} PF, ${wrPct} WR across ${row.decidedTokens} decided tokens).`;
        break;
      case "NEGATIVE_SKEW_LEAK":
        headline = `Classic high-win-rate negative-skew trap: ${wrPct} win rate masks ${pnlLabel} net realized PnL due to oversized tail losses.`;
        break;
      case "BOT_OR_MM_FILTERED":
        headline = `Filtered from copyable alpha: automated/anomalous execution detected (${row.botSignals.join(", ") || `${row.anomalousBps} bps anomalous`}).`;
        break;
      case "SMALL_SAMPLE":
        headline = `Insufficient decided token sample (${row.decidedTokens} tokens; minimum 15 required) to confirm statistically durable edge.`;
        break;
      case "DEVELOPING":
        headline = `Unproven edge profile (${pnlLabel} matched PnL, ${pfLabel} PF, ${wrPct} WR) — fails one or more formal epistemic promotion gates.`;
        break;
    }
  }

  const mtmSummary =
    row.heldBagMtmStatus === "VERIFIED"
      ? `RPC held-bag MTM: verified (${row.heldBagDrawdownBps !== null ? `${(row.heldBagDrawdownBps / 100).toFixed(1)}% drawdown` : "0% drawdown"}, ${formatUsdCompact(row.verifiedHeldUnrealizedPnlUsd ?? 0)} live unrealized${row.unpricedHeldCostUsd > 0 ? `, ${formatUsdCompact(row.unpricedHeldCostUsd)} unpriced cost` : ""}).`
      : "RPC held-bag MTM: UNMEASURED (on-chain token balances not verified).";

  const subInsights: string[] = [
    `Epistemic verdict: ${row.epistemicVerdict} · Ledger coverage ${coveragePct} · Top-1 concentration ${concentrationPct} · 14d closed lots: ${row.recentClosedLots14d} · G2 currency: ${row.g2CurrencyStatus}.`,
    `Track record: ${row.winningTokens} wins / ${row.losingTokens} losses across ${row.decidedTokens} matched non-base tokens (95% Wilson lower bound ${wilsonPct}).`,
    `Execution cadence: ${formatHoldDuration(row.avgHoldSec)} measured hold, ${cadenceLabel}, ${(row.anomalousBps / 100).toFixed(2)}% anomalous flow.`,
    mtmSummary,
  ];

  if (row.missingTailLossUsd > 0) {
    subInsights.push(
      `Algebraic tail-loss correction applied: ${formatUsdCompact(-row.missingTailLossUsd)} of untruncated token losses folded into Profit Factor.`,
    );
  }
  if (row.ledgerCoverageBps < 6500) {
    subInsights.push(
      `Partial off-DEX coverage: ${coveragePct} of positive non-base profit matched to on-DEX buys (excluded from bot bucket; tracked in PIT Crucible).`,
    );
  }
  if (row.rejectionReasons.length > 0) {
    subInsights.push(`Failed epistemic gates: ${row.rejectionReasons.slice(0, 3).join("; ")}.`);
  }

  const chips: Array<{ readonly label: string; readonly tone: "good" | "warn" | "bad" | "neutral" }> = [
    {
      label: row.epistemicVerdict,
      tone:
        row.epistemicVerdict === "ACTIVE_VERIFIED"
          ? "good"
          : row.epistemicVerdict === "PARTIAL_OFF_DEX" || row.epistemicVerdict === "UNMEASURED"
            ? "warn"
            : "bad",
    },
    {
      label: `Coverage ${coveragePct}`,
      tone: row.ledgerCoverageBps >= 6500 ? "good" : "warn",
    },
    {
      label: `Top-1 ${concentrationPct}`,
      tone: row.top1ConcentrationBps <= 3500 ? "good" : "bad",
    },
    {
      label: `14d Lots ${row.recentClosedLots14d} · G2 ${row.g2CurrencyStatus}`,
      tone:
        row.g2CurrencyStatus === "PASS"
          ? "good"
          : row.g2CurrencyStatus === "UNMEASURED"
            ? "warn"
            : "bad",
    },
    {
      label:
        row.heldBagMtmStatus === "VERIFIED"
          ? `MTM DD ${((row.heldBagDrawdownBps ?? 0) / 100).toFixed(1)}%`
          : "MTM Unmeasured",
      tone:
        row.heldBagMtmStatus === "UNMEASURED"
          ? "warn"
          : (row.heldBagDrawdownBps ?? 0) <= 5000
            ? "good"
            : "bad",
    },
    {
      label: `PF ${pfLabel}`,
      tone:
        row.profitFactor === null
          ? "warn"
          : row.profitFactor >= 1.5
            ? "good"
            : row.profitFactor >= 1.25
              ? "neutral"
              : "bad",
    },
    {
      label: `Hold ${formatHoldDuration(row.avgHoldSec)}`,
      tone: row.avgHoldSec === null ? "warn" : row.avgHoldSec >= 300 ? "good" : "bad",
    },
  ];

  if (row.anomalousBps > 0) {
    chips.push({
      label: `Anomalous ${(row.anomalousBps / 100).toFixed(1)}%`,
      tone: row.anomalousBps <= 1000 ? "neutral" : "bad",
    });
  }
  if (row.botSignals.length > 0) {
    chips.push({
      label: `Bot Signals (${row.botSignals.length})`,
      tone: "bad",
    });
  }

  return { headline, subInsights, chips };
}

export function buildWalletDiagnostic(
  params: BuildWalletDiagnosticParams,
): DiagnosticResponse {
  const { scoreRow, pnl, tradesPage, balances, provenCohort, provenance } = params;
  const diagnosedAt = params.diagnosedAt ?? new Date().toISOString();
  const verdict = resolveVerdict(scoreRow);
  const archetypeLabel = archetypeDisplayLabel(scoreRow.leakArchetype);
  const insight = buildInsight(scoreRow, verdict);

  const decidedTokens = pnl.tokenStats
    .map((t) => computeMatchedTokenLot(t))
    .filter((lot) => lot.isDecided)
    .map((lot) => ({
      ...lot.token,
      realizedPnlUsd: lot.matchedPnlUsd,
      totalBuyUsd: lot.matchedBuyUsd,
      totalSellUsd: lot.matchedSellUsd,
    }));

  const orderedDecided = orderDecidedTokens(decidedTokens, tradesPage.trades);
  const expectancy = buildExpectancy(decidedTokens);
  const streaks = buildStreaks(orderedDecided);
  const winRateBySize = buildWinRateBySize(decidedTokens);
  const equityCurve = buildEquityCurve(orderedDecided);

  const symbolByMint = new Map<string, string>(KNOWN_SYMBOLS_BY_MINT);
  for (const [mint, def] of CURATED_RWA_BY_MINT.entries()) {
    symbolByMint.set(mint, def.symbol);
  }
  for (const b of balances?.balances ?? []) {
    if (b.symbol && b.symbol.trim().length > 0) {
      symbolByMint.set(b.mint, b.symbol.trim());
    }
  }
  for (const t of pnl.tokenStats) {
    if (t.symbol && t.symbol.trim().length > 0) {
      symbolByMint.set(t.address, t.symbol.trim());
    }
  }

  const perTokenSkill = [...pnl.tokenStats]
    .filter((t) => t.totalBuyCount + t.totalSellCount > 0)
    .sort(
      (a, b) =>
        Math.abs(b.realizedPnlUsd) +
        Math.abs(b.unrealizedPnlUsd) -
        (Math.abs(a.realizedPnlUsd) + Math.abs(a.unrealizedPnlUsd)),
    )
    .slice(0, 20)
    .map((token) => {
      const status: "WIN" | "LOSS" | "OPEN" | "FLAT" =
        token.totalSellCount === 0
          ? "OPEN"
          : token.realizedPnlUsd > 0
            ? "WIN"
            : token.realizedPnlUsd < 0
              ? "LOSS"
              : "FLAT";
      return {
        mint: token.address,
        symbol: token.symbol ?? token.address.slice(0, 6),
        assetClass: classifyTokenAssetClass(token.address, token.symbol),
        buys: token.totalBuyCount,
        sells: token.totalSellCount,
        realizedPnlUsd: Math.round(token.realizedPnlUsd * 100) / 100,
        unrealizedPnlUsd: Math.round(token.unrealizedPnlUsd * 100) / 100,
        volumeUsd: Math.round((token.totalBuyUsd + token.totalSellUsd) * 100) / 100,
        win: token.realizedPnlUsd > 0,
        status,
      };
    });

  const recent = [...tradesPage.trades]
    .sort((a, b) => {
      const tsA = parseTimestampMs(a.blockTimestamp) ?? 0;
      const tsB = parseTimestampMs(b.blockTimestamp) ?? 0;
      return tsB - tsA;
    })
    .slice(0, 30)
    .map((trade) => {
      const tokenMint = tradePrimaryMint(trade);
      return {
        txHash: trade.txHash,
        blockTimestamp: trade.blockTimestamp,
        kind: trade.kind,
        tokenMint,
        tokenSymbol: tokenMint ? (symbolByMint.get(tokenMint) ?? null) : null,
        poolDex: trade.poolDex,
        volumeInUsd: Math.round(trade.volumeInUsd * 100) / 100,
        isAnomalous: trade.isAnomalous,
      };
    });

  const biggestWins = [...decidedTokens]
    .filter((t) => t.realizedPnlUsd > 0)
    .sort((a, b) => b.realizedPnlUsd - a.realizedPnlUsd)
    .slice(0, 10)
    .map((t) => ({
      mint: t.address,
      symbol: t.symbol ?? t.address.slice(0, 6),
      realizedPnlUsd: Math.round(t.realizedPnlUsd * 100) / 100,
      volumeUsd: Math.round((t.totalBuyUsd + t.totalSellUsd) * 100) / 100,
    }));

  const biggestLosses = [...decidedTokens]
    .filter((t) => t.realizedPnlUsd < 0)
    .sort((a, b) => a.realizedPnlUsd - b.realizedPnlUsd)
    .slice(0, 10)
    .map((t) => ({
      mint: t.address,
      symbol: t.symbol ?? t.address.slice(0, 6),
      realizedPnlUsd: Math.round(t.realizedPnlUsd * 100) / 100,
      volumeUsd: Math.round((t.totalBuyUsd + t.totalSellUsd) * 100) / 100,
    }));

  const activityHeatmap = buildActivityHeatmap(tradesPage.trades);

  const peerComparison = {
    cohortMedianWinRate: computeMedian(provenCohort.map((w) => w.winRate)),
    cohortMedianProfitFactor: computeMedian(provenCohort.map((w) => w.profitFactor)),
    cohortMedianRealizedPnlUsd: computeMedian(provenCohort.map((w) => w.realizedPnlUsd)),
    cohortMedianHoldSec: Math.round(computeMedian(provenCohort.map((w) => w.avgHoldSec))),
    cohortSize: provenCohort.length,
  };

  const holdings = [...(balances?.balances ?? [])]
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
    .slice(0, 20)
    .map((b) => ({
      mint: b.mint,
      symbol: b.symbol,
      balanceUi: b.balanceUi,
      valueUsd: b.valueUsd,
      h24PriceChangePercentage: b.h24PriceChangePercentage,
    }));

  return {
    walletAddress: params.walletAddress,
    cached: params.cached,
    diagnosedAt,
    verdict,
    archetypeLabel,
    score: scoreRow,
    insight,
    expectancy,
    streaks,
    winRateBySize,
    equityCurve,
    perTokenSkill,
    tradeHistory: {
      recent,
      biggestWins,
      biggestLosses,
    },
    activityHeatmap,
    peerComparison,
    holdings,
    provenance,
  };
}
