import {
  maxAnomalousBps,
  maxTradesPerDay,
  minAvgHoldSec,
  minDecidedTokens,
  minProfitFactorBps,
  minRealizedPnlCents,
  minTradesPerDay,
} from "@solaswarm/swarm-machine";
import type {
  OnchainTradeRow,
  OnchainTradesPage,
  WalletBalancesResult,
  WalletPnlResult,
} from "../services/coingecko.ts";
import type { FirstFunderResult } from "../services/solana-rpc.ts";

export type WalletTier = "A" | "B" | "C" | "D" | "F";

export type WalletLeakArchetype =
  | "clean_edge"
  | "negative_skew_high_wr"
  | "mev_or_anomalous_flow"
  | "market_maker_or_arb_bot"
  | "off_dex_inventory_taint"
  | "bagholding_drag"
  | "insufficient_sample"
  | "negative_realized_pnl"
  | "weak_profit_factor";

export interface WalletBehaviorClassification {
  readonly isMarketMakerOrArb: boolean;
  readonly botSignals: ReadonlyArray<string>;
  readonly avgHoldSec: number;
  readonly tradesPerDay: number;
  readonly offDexTaintPct: number;
}

export interface SmartWalletScore {
  readonly walletAddress: string;
  readonly decidedTokens: number;
  readonly winningTokens: number;
  readonly losingTokens: number;
  readonly winRate: number;
  readonly wilsonLowerBound: number;
  readonly realizedPnlUsd: number;
  readonly realizedPnlCents: number;
  readonly unrealizedPnlUsd: number;
  readonly grossProfitUsd: number;
  readonly grossLossUsd: number;
  readonly missingTailLossUsd: number;
  readonly profitFactor: number;
  readonly profitFactorBps: number;
  readonly sampledTrades: number;
  readonly anomalousTrades: number;
  readonly anomalousBps: number;
  readonly isMarketMakerOrArb: boolean;
  readonly botSignals: ReadonlyArray<string>;
  readonly avgHoldSec: number;
  readonly tradesPerDay: number;
  readonly offDexTaintPct: number;
  readonly portfolioValueUsd: number | null;
  readonly proven: boolean;
  readonly rejectionReasons: ReadonlyArray<string>;
  readonly skillScore: number;
  readonly tier: WalletTier;
  readonly leakArchetype: WalletLeakArchetype;
}

export interface WalletClusterAssignment {
  readonly walletAddress: string;
  readonly funderAddress: string | null;
  readonly funderClusterId: string;
  readonly sharedCexFunder: boolean;
  readonly sybilDuplicateCluster: boolean;
  readonly clusterSize: number;
  readonly historyTruncated: boolean;
}

export interface SybilClusterSummary {
  readonly assignments: ReadonlyArray<WalletClusterAssignment>;
  readonly independentClusterCount: number;
  readonly sybilFlaggedCount: number;
}

export interface SybilClusterOptions {
  readonly sharedCounterparties?: ReadonlyMap<string, ReadonlySet<string>>;
  readonly arrivalSnapshots?: ReadonlyMap<
    string,
    { readonly ts: number; readonly volumeUsd: number }
  >;
}

export const BASE_AND_ROUTING_MINTS: ReadonlySet<string> = new Set([
  "So11111111111111111111111111111111111111112", // SOL/WSOL
  "11111111111111111111111111111111", // native SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
  "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", // EURC
  "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", // USDY
  "AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj", // syrupUSDC
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // jupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", // INF
  "kySo1nETpsZE2NWe5vj2C64mPSciH1SppmHb4XieQ7B", // kySOL
  "WFRGSWjaz8tbAxsJitmbfRuFV2mSNwy7BMWcCwaA28U", // wfragSOL
  "BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85", // BNSOL
  "he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A", // hSOL
  "Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ", // dSOL
  "vSoLxydx6akxyMD9XEcPvGYNGq6Nn66oqVb3UkGkei7", // vSOL
  "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj", // stSOL
  "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4", // JLP
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", // cbBTC
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // WBTC
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // WETH
]);

const BASE_AND_ROUTING_SYMBOLS: ReadonlySet<string> = new Set([
  "SOL",
  "WSOL",
  "USDC",
  "USDT",
  "USDG",
  "PYUSD",
  "USDS",
  "USD1",
  "EURC",
  "USDY",
  "SYRUPUSDC",
  "JITOSOL",
  "MSOL",
  "BSOL",
  "JUPSOL",
  "INF",
  "KYSOL",
  "WFRAGSOL",
  "BNSOL",
  "HSOL",
  "DSOL",
  "VSOL",
  "STSOL",
  "JLP",
  "CBBTC",
  "WBTC",
  "WETH",
]);

export function isBaseOrRoutingAsset(
  mint: string | null | undefined,
  symbol?: string | null,
): boolean {
  const trimmedMint = mint?.trim() ?? "";
  if (trimmedMint.length > 0) {
    return BASE_AND_ROUTING_MINTS.has(trimmedMint);
  }
  const normalizedSymbol = symbol?.trim().toUpperCase();
  return (
    normalizedSymbol !== undefined &&
    normalizedSymbol.length > 0 &&
    BASE_AND_ROUTING_SYMBOLS.has(normalizedSymbol)
  );
}

export const KNOWN_SOLANA_CEX_ADDRESSES: ReadonlySet<string> = new Set([
  // Binance
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", // Binance 2
  "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", // Binance 3
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S", // Binance Hot
  // Coinbase
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", // Coinbase 1
  "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm", // Coinbase 2
  "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE", // Coinbase Prime
  // OKX
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD",
  // Bybit
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2",
  // Kraken
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5",
  // KuCoin
  "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6",
  // Gate.io
  "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
  // MEXC
  "ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ",
  // Bitget
  "A77HErqtfN1hLLpvZ9pCtu66FEtM8BveoaKbbMoZ4RiR",
]);

const KNOWN_CEX_KEYWORDS = [
  "binance",
  "coinbase",
  "okx",
  "kraken",
  "bybit",
  "kucoin",
  "gate.io",
  "gateio",
  "mexc",
  "bitget",
  "robinhood",
  "upbit",
  "crypto.com",
  "htx",
  "huobi",
  "gemini",
  "bitstamp",
];

const ENTITY_DENYLIST_SUBSTRINGS = [
  "wintermute",
  "jump trading",
  "jump crypto",
  "alameda",
  "jito",
  "market maker",
  "market_maker",
  "marketmaker",
  "raydium",
  "orca",
  "meteora",
  "jupiter",
  "pump.fun",
  "pumpfun",
  "treasury",
  "vault",
  "pool",
  "amm",
];

const ENTITY_DENYLIST_WORD_REGEX = /\b(jump|mev|arb|arbitrage|bot|mm|sandwich|sniper)\b/i;

function wilsonLowerBound95(wins: number, total: number): number {
  if (total <= 0) return 0;
  const z = 1.96;
  const p = wins / total;
  const denom = 1 + (z * z) / total;
  const center = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return Math.max(0, (center - margin) / denom);
}

export function isKnownCexLabel(label: string | null | undefined): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  return KNOWN_CEX_KEYWORDS.some((kw) => lower.includes(kw));
}

export function isDenylistedEntityLabel(label: string | null | undefined): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  if (isKnownCexLabel(lower)) return true;
  if (ENTITY_DENYLIST_SUBSTRINGS.some((kw) => lower.includes(kw))) return true;
  return ENTITY_DENYLIST_WORD_REGEX.test(lower);
}

function parseTradeTimestampSec(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric > 1e12 ? Math.floor(numeric / 1000) : Math.floor(numeric);
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function tradedTokenKey(trade: OnchainTradeRow): string | null {
  if (trade.kind === "buy") {
    return trade.toTokenAddress ?? trade.poolAddress;
  }
  if (trade.kind === "sell") {
    return trade.fromTokenAddress ?? trade.poolAddress;
  }
  return null;
}

export function classifyWalletBehavior(
  pnl: WalletPnlResult,
  tradesPage: OnchainTradesPage,
  walletLabel?: string | null,
): WalletBehaviorClassification {
  const botSignals: string[] = [];

  // Stage 1: Metadata & PnL structural checks
  if (isDenylistedEntityLabel(walletLabel)) {
    botSignals.push("entity_denylist_label");
  }

  const decided = pnl.tokenStats.filter(
    (token) => token.totalBuyCount > 0 && token.totalSellCount > 0,
  );
  const decidedTokens = decided.length;

  let nonBaseGrossProfitUsd = 0;
  let taintedProfitUsd = 0;
  let hasHyperTurnoverToken = false;
  let totalSwapCount = 0;
  let totalVolumeUsd = 0;

  for (const token of pnl.tokenStats) {
    const swaps = Math.max(0, token.totalBuyCount) + Math.max(0, token.totalSellCount);
    totalSwapCount += swaps;
    totalVolumeUsd += Math.max(0, token.totalBuyUsd) + Math.max(0, token.totalSellUsd);

    if (swaps > 5000) {
      hasHyperTurnoverToken = true;
    }

    if (!isBaseOrRoutingAsset(token.address, token.symbol) && token.realizedPnlUsd > 0) {
      nonBaseGrossProfitUsd += token.realizedPnlUsd;
      const isOffDexTainted =
        token.totalSellTokenAmount > 1.05 * token.totalBuyTokenAmount ||
        (token.totalBuyUsd === 0 && token.totalSellUsd > 1000);
      if (isOffDexTainted) {
        taintedProfitUsd += token.realizedPnlUsd;
      }
    }
  }

  const offDexTaintPct =
    nonBaseGrossProfitUsd > 0 ? Math.min(1, taintedProfitUsd / nonBaseGrossProfitUsd) : 0;

  if (offDexTaintPct > 0.35) {
    botSignals.push("off_dex_inventory_taint");
  }

  const netMargin = Math.abs(pnl.totalRealizedPnlUsd) / Math.max(1, totalVolumeUsd);
  if (hasHyperTurnoverToken || (totalSwapCount > 2000 && netMargin < 0.002)) {
    botSignals.push("thin_spread_market_maker");
  }

  // Stage 2: Trade execution tape analysis
  const trades = tradesPage.trades;
  const sampledTrades = trades.length;

  const byTxToken = new Map<string, { hasBuy: boolean; hasSell: boolean; count: number }>();
  for (const trade of trades) {
    const tokenKey = tradedTokenKey(trade);
    if (tokenKey === null || isBaseOrRoutingAsset(tokenKey, null)) {
      continue;
    }
    const compositeKey = `${trade.txHash}|${tokenKey}`;
    const existing = byTxToken.get(compositeKey) ?? {
      hasBuy: false,
      hasSell: false,
      count: 0,
    };
    if (trade.kind === "buy") existing.hasBuy = true;
    if (trade.kind === "sell") existing.hasSell = true;
    existing.count += 1;
    byTxToken.set(compositeKey, existing);
  }

  let atomicTradeCount = 0;
  for (const entry of byTxToken.values()) {
    if (entry.hasBuy && entry.hasSell) {
      atomicTradeCount += entry.count;
    }
  }
  const atomicArbDetected = sampledTrades > 0 && atomicTradeCount / sampledTrades > 0.05;
  if (atomicArbDetected) {
    botSignals.push("atomic_arb_bot");
  }

  const normalizedTrades = trades.map((trade, index) => ({
    trade,
    index,
    tsSec: parseTradeTimestampSec(trade.blockTimestamp),
    tokenKey: tradedTokenKey(trade),
  }));

  normalizedTrades.sort((a, b) => {
    const tsA = a.tsSec ?? 0;
    const tsB = b.tsSec ?? 0;
    if (tsA !== tsB) return tsA - tsB;
    const blkA = a.trade.blockNumber ?? 0;
    const blkB = b.trade.blockNumber ?? 0;
    if (blkA !== blkB) return blkA - blkB;
    return a.index - b.index;
  });

  const openBuysByToken = new Map<
    string,
    Array<{ readonly tsSec: number | null; readonly blockNumber: number | null }>
  >();
  const holdDeltasSec: number[] = [];
  let matchedPairCount = 0;
  let rapidFlipCount = 0;

  for (const entry of normalizedTrades) {
    const key = entry.tokenKey;
    if (!key || isBaseOrRoutingAsset(key, null)) continue;
    if (entry.trade.kind === "buy") {
      const queue = openBuysByToken.get(key) ?? [];
      queue.push({ tsSec: entry.tsSec, blockNumber: entry.trade.blockNumber });
      openBuysByToken.set(key, queue);
    } else if (entry.trade.kind === "sell") {
      const queue = openBuysByToken.get(key);
      if (queue && queue.length > 0) {
        const buy = queue.shift()!;
        matchedPairCount += 1;
        const deltaSec =
          buy.tsSec !== null && entry.tsSec !== null
            ? Math.max(0, entry.tsSec - buy.tsSec)
            : null;
        const sameBlock =
          buy.blockNumber !== null &&
          entry.trade.blockNumber !== null &&
          buy.blockNumber === entry.trade.blockNumber;
        if ((deltaSec !== null && deltaSec <= 5) || sameBlock) {
          rapidFlipCount += 1;
        }
        if (deltaSec !== null) {
          holdDeltasSec.push(deltaSec);
        } else if (sameBlock) {
          holdDeltasSec.push(0);
        }
      }
    }
  }

  const sameBlockFlipperDetected =
    rapidFlipCount > 0 &&
    ((rapidFlipCount * 2) / Math.max(1, sampledTrades) > 0.1 ||
      (matchedPairCount >= 3 && rapidFlipCount / matchedPairCount > 0.1));
  if (sameBlockFlipperDetected) {
    botSignals.push("same_block_flipper");
  }

  let avgHoldSec: number;
  if (holdDeltasSec.length > 0) {
    const sorted = [...holdDeltasSec].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    avgHoldSec =
      sorted.length % 2 === 1
        ? Math.round(sorted[mid]!)
        : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
  } else if (atomicArbDetected || sameBlockFlipperDetected) {
    avgHoldSec = 0;
  } else if (decidedTokens >= minDecidedTokens) {
    avgHoldSec = 1800;
  } else {
    avgHoldSec = 0;
  }

  let minTs = Number.POSITIVE_INFINITY;
  let maxTs = Number.NEGATIVE_INFINITY;
  let validTsCount = 0;
  for (const entry of normalizedTrades) {
    if (entry.tsSec !== null) {
      validTsCount += 1;
      if (entry.tsSec < minTs) minTs = entry.tsSec;
      if (entry.tsSec > maxTs) maxTs = entry.tsSec;
    }
  }

  let tradesPerDay = 0;
  if (sampledTrades > 0) {
    const spanDays =
      validTsCount >= 2 ? Math.max(1, (maxTs - minTs) / 86_400) : 1;
    tradesPerDay = Math.max(1, Math.round(sampledTrades / spanDays));
  } else if (decidedTokens > 0) {
    tradesPerDay = 1;
  }

  if (tradesPerDay > maxTradesPerDay) {
    botSignals.push("hft_velocity");
  }

  const isMarketMakerOrArb = botSignals.length > 0;

  return {
    isMarketMakerOrArb,
    botSignals,
    avgHoldSec,
    tradesPerDay,
    offDexTaintPct,
  };
}

export function scoreSmartWallet(
  pnl: WalletPnlResult,
  tradesPage: OnchainTradesPage,
  balances?: WalletBalancesResult,
  walletLabel?: string | null,
): SmartWalletScore {
  const decided = pnl.tokenStats.filter(
    (token) => token.totalBuyCount > 0 && token.totalSellCount > 0,
  );
  const decidedTokens = decided.length;

  let winningTokens = 0;
  let losingTokens = 0;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;

  for (const token of decided) {
    if (token.realizedPnlUsd > 0) {
      winningTokens += 1;
      grossProfitUsd += token.realizedPnlUsd;
    } else if (token.realizedPnlUsd < 0) {
      losingTokens += 1;
      grossLossUsd += -token.realizedPnlUsd;
    }
  }

  const winRate = decidedTokens > 0 ? winningTokens / decidedTokens : 0;
  const wilsonLowerBound = wilsonLowerBound95(winningTokens, decidedTokens);

  const realizedPnlUsd = pnl.totalRealizedPnlUsd;
  const realizedPnlCents = Math.round(realizedPnlUsd * 100);
  const unrealizedPnlUsd = pnl.totalUnrealizedPnlUsd;

  // Algebraic tail-loss correction when token_stats is truncated below totalTokens
  const isTruncated = pnl.totalTokens > pnl.tokenStats.length;
  const observedNet = grossProfitUsd - grossLossUsd;
  const missingTailLossUsd = isTruncated
    ? Math.max(0, observedNet - realizedPnlUsd)
    : 0;
  const effectiveGrossLossUsd = grossLossUsd + missingTailLossUsd;

  const profitFactor =
    effectiveGrossLossUsd > 0
      ? grossProfitUsd / effectiveGrossLossUsd
      : grossProfitUsd > 0
        ? isTruncated
          ? 2.0
          : 99.99
        : 0;
  const profitFactorBps = Math.min(999_900, Math.max(0, Math.round(profitFactor * 10_000)));

  const sampledTrades = tradesPage.trades.length;
  const anomalousTrades = tradesPage.trades.filter((t) => t.isAnomalous).length;
  const anomalousBps =
    sampledTrades > 0 ? Math.round((anomalousTrades / sampledTrades) * 10_000) : 0;

  const behavior = classifyWalletBehavior(pnl, tradesPage, walletLabel);

  const rejectionReasons: string[] = [];
  if (decidedTokens < minDecidedTokens) {
    rejectionReasons.push(`decided_tokens(${decidedTokens}) < ${minDecidedTokens}`);
  }
  if (realizedPnlCents < minRealizedPnlCents) {
    rejectionReasons.push(
      `realized_pnl_usd(${realizedPnlUsd.toFixed(2)}) < ${(minRealizedPnlCents / 100).toFixed(2)}`,
    );
  }
  if (profitFactorBps < minProfitFactorBps) {
    rejectionReasons.push(`profit_factor(${profitFactor.toFixed(2)}) < 1.25`);
  }
  if (anomalousBps > maxAnomalousBps) {
    rejectionReasons.push(`anomalous_ratio_bps(${anomalousBps}) > ${maxAnomalousBps}`);
  }
  if (behavior.isMarketMakerOrArb) {
    rejectionReasons.push(`market_maker_or_arb(${behavior.botSignals.join(",")})`);
  }
  if (behavior.avgHoldSec < minAvgHoldSec) {
    rejectionReasons.push(`avg_hold_sec(${behavior.avgHoldSec}) < ${minAvgHoldSec}`);
  }
  if (behavior.tradesPerDay < minTradesPerDay || behavior.tradesPerDay > maxTradesPerDay) {
    rejectionReasons.push(
      `trades_per_day(${behavior.tradesPerDay}) outside ${minTradesPerDay}..${maxTradesPerDay}`,
    );
  }

  const proven = rejectionReasons.length === 0;

  const sampleWeight = decidedTokens / (decidedTokens + 15);
  const pfBoost = Math.min(350, Math.log1p(Math.min(profitFactor, 20)) * 120);
  const pnlBoost =
    realizedPnlUsd > 0
      ? Math.min(300, Math.log1p(realizedPnlUsd / 1000) * 45)
      : -Math.min(350, Math.log1p(Math.abs(realizedPnlUsd) / 1000) * 55);
  const wrComponent = (wilsonLowerBound - 0.45) * 450;
  const anomalousPenalty = (anomalousBps / 100) * 18;

  let rawScore = Math.round(
    1450 + sampleWeight * (wrComponent + pfBoost) + pnlBoost - anomalousPenalty,
  );
  if (realizedPnlCents <= 0 || behavior.isMarketMakerOrArb) {
    rawScore = Math.min(rawScore, 1499);
  }
  const skillScore = Math.min(2200, Math.max(1000, rawScore));

  const tier: WalletTier =
    proven && skillScore >= 1800
      ? "A"
      : proven && skillScore >= 1600
        ? "B"
        : skillScore >= 1450
          ? "C"
          : skillScore >= 1300
            ? "D"
            : "F";

  let leakArchetype: WalletLeakArchetype;
  if (proven) {
    leakArchetype = "clean_edge";
  } else if (behavior.botSignals.includes("off_dex_inventory_taint")) {
    leakArchetype = "off_dex_inventory_taint";
  } else if (
    behavior.isMarketMakerOrArb ||
    (decidedTokens >= minDecidedTokens && behavior.avgHoldSec < minAvgHoldSec) ||
    behavior.tradesPerDay > maxTradesPerDay
  ) {
    leakArchetype = "market_maker_or_arb_bot";
  } else if (anomalousBps > maxAnomalousBps) {
    leakArchetype = "mev_or_anomalous_flow";
  } else if (winRate >= 0.6 && realizedPnlCents <= 0) {
    leakArchetype = "negative_skew_high_wr";
  } else if (unrealizedPnlUsd < -0.5 * Math.max(1000, Math.abs(realizedPnlUsd))) {
    leakArchetype = "bagholding_drag";
  } else if (decidedTokens < minDecidedTokens) {
    leakArchetype = "insufficient_sample";
  } else if (realizedPnlCents < minRealizedPnlCents) {
    leakArchetype = "negative_realized_pnl";
  } else {
    leakArchetype = "weak_profit_factor";
  }

  return {
    walletAddress: pnl.walletAddress,
    decidedTokens,
    winningTokens,
    losingTokens,
    winRate,
    wilsonLowerBound,
    realizedPnlUsd,
    realizedPnlCents,
    unrealizedPnlUsd,
    grossProfitUsd,
    grossLossUsd,
    missingTailLossUsd,
    profitFactor,
    profitFactorBps,
    sampledTrades,
    anomalousTrades,
    anomalousBps,
    isMarketMakerOrArb: behavior.isMarketMakerOrArb,
    botSignals: behavior.botSignals,
    avgHoldSec: behavior.avgHoldSec,
    tradesPerDay: behavior.tradesPerDay,
    offDexTaintPct: behavior.offDexTaintPct,
    portfolioValueUsd: balances?.totalValueUsd ?? null,
    proven,
    rejectionReasons,
    skillScore,
    tier,
    leakArchetype,
  };
}

export function clusterWalletsByFunder(
  funderResults: ReadonlyArray<FirstFunderResult>,
  knownLabels: ReadonlyMap<string, string | null> = new Map(),
  opts: SybilClusterOptions = {},
): SybilClusterSummary {
  const n = funderResults.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  const find = (i: number): number => {
    let curr = i;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]!]!;
      curr = parent[curr]!;
    }
    return curr;
  };

  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra;
      else parent[ra] = rb;
    }
  };

  const isCexEntity = (addr: string | null | undefined): boolean => {
    if (!addr) return false;
    if (KNOWN_SOLANA_CEX_ADDRESSES.has(addr)) return true;
    return isKnownCexLabel(knownLabels.get(addr));
  };

  const baseInfo = funderResults.map((entry) => {
    const effectiveFunder = entry.rootFunderAddress ?? entry.funderAddress;
    if (!effectiveFunder || entry.historyTruncated) {
      return {
        effectiveFunder: null as string | null,
        sharedCexFunder: false,
      };
    }
    if (isCexEntity(effectiveFunder) || isCexEntity(entry.funderAddress)) {
      return {
        effectiveFunder: null as string | null,
        sharedCexFunder: true,
      };
    }
    return {
      effectiveFunder,
      sharedCexFunder: false,
    };
  });

  // 1. Union wallets sharing a non-CEX effective (root or hop-1) funder
  const firstByFunder = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const ef = baseInfo[i]!.effectiveFunder;
    if (!ef) continue;
    const prev = firstByFunder.get(ef);
    if (prev !== undefined) {
      union(prev, i);
    } else {
      firstByFunder.set(ef, i);
    }
  }

  // 2. Union mature/other wallets sharing a non-CEX private SPL transfer counterparty
  const sharedCpByPair = new Map<string, string>();
  if (opts.sharedCounterparties && opts.sharedCounterparties.size > 0) {
    const walletsByCounterparty = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const walletAddr = funderResults[i]!.walletAddress;
      const cps = opts.sharedCounterparties.get(walletAddr);
      if (!cps) continue;
      for (const cp of cps) {
        if (!cp || cp === walletAddr || isCexEntity(cp)) continue;
        const list = walletsByCounterparty.get(cp) ?? [];
        list.push(i);
        walletsByCounterparty.set(cp, list);
      }
    }
    for (const [cp, indices] of walletsByCounterparty.entries()) {
      if (indices.length < 2) continue;
      const first = indices[0]!;
      for (let k = 1; k < indices.length; k++) {
        const other = indices[k]!;
        union(first, other);
        sharedCpByPair.set(`${Math.min(first, other)}:${Math.max(first, other)}`, cp);
      }
    }
  }

  // 3. Union wallets exhibiting tight co-arrival (<= 15s & within 5% volume)
  if (opts.arrivalSnapshots && opts.arrivalSnapshots.size > 0) {
    for (let i = 0; i < n; i++) {
      const snapI = opts.arrivalSnapshots.get(funderResults[i]!.walletAddress);
      if (!snapI || snapI.volumeUsd <= 0) continue;
      for (let j = i + 1; j < n; j++) {
        const snapJ = opts.arrivalSnapshots.get(funderResults[j]!.walletAddress);
        if (!snapJ || snapJ.volumeUsd <= 0) continue;
        const timeDelta = Math.abs(snapI.ts - snapJ.ts);
        const maxVol = Math.max(snapI.volumeUsd, snapJ.volumeUsd);
        const volRelDiff = Math.abs(snapI.volumeUsd - snapJ.volumeUsd) / maxVol;
        if (timeDelta <= 15 && volRelDiff <= 0.05) {
          union(i, j);
        }
      }
    }
  }

  // Resolve cluster IDs per connected component
  const componentMembers = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const members = componentMembers.get(root) ?? [];
    members.push(i);
    componentMembers.set(root, members);
  }

  const clusterIdByRoot = new Map<number, string>();
  for (const [root, members] of componentMembers.entries()) {
    if (members.length === 1) {
      const idx = members[0]!;
      const ef = baseInfo[idx]!.effectiveFunder;
      clusterIdByRoot.set(
        root,
        ef ? `funder:${ef}` : `wallet:${funderResults[idx]!.walletAddress}`,
      );
      continue;
    }

    let chosenId: string | null = null;
    for (const idx of members) {
      const ef = baseInfo[idx]!.effectiveFunder;
      if (ef) {
        chosenId = `funder:${ef}`;
        break;
      }
    }
    if (!chosenId) {
      for (let a = 0; a < members.length && !chosenId; a++) {
        for (let b = a + 1; b < members.length && !chosenId; b++) {
          const mA = members[a]!;
          const mB = members[b]!;
          const cp = sharedCpByPair.get(`${Math.min(mA, mB)}:${Math.max(mA, mB)}`);
          if (cp) {
            chosenId = `counterparty:${cp}`;
          }
        }
      }
    }
    if (!chosenId) {
      chosenId = `coarrival:${funderResults[members[0]!]!.walletAddress}`;
    }
    clusterIdByRoot.set(root, chosenId);
  }

  const counts = new Map<string, number>();
  const resolved = funderResults.map((entry, idx) => {
    const clusterId = clusterIdByRoot.get(find(idx)) ?? `wallet:${entry.walletAddress}`;
    counts.set(clusterId, (counts.get(clusterId) ?? 0) + 1);
    return {
      entry,
      clusterId,
      sharedCexFunder: baseInfo[idx]!.sharedCexFunder,
    };
  });

  const seenClusterIds = new Set<string>();
  let sybilFlaggedCount = 0;

  const assignments: WalletClusterAssignment[] = resolved.map((item) => {
    const isDuplicate = seenClusterIds.has(item.clusterId);
    if (isDuplicate) {
      sybilFlaggedCount += 1;
    } else {
      seenClusterIds.add(item.clusterId);
    }
    return {
      walletAddress: item.entry.walletAddress,
      funderAddress: item.entry.rootFunderAddress ?? item.entry.funderAddress,
      funderClusterId: item.clusterId,
      sharedCexFunder: item.sharedCexFunder,
      sybilDuplicateCluster: isDuplicate,
      clusterSize: counts.get(item.clusterId) ?? 1,
      historyTruncated: item.entry.historyTruncated,
    };
  });

  return {
    assignments,
    independentClusterCount: seenClusterIds.size,
    sybilFlaggedCount,
  };
}
