import {
  maxAnomalousBps,
  maxHeldBagDrawdownBps,
  maxTop1ConcentrationBps,
  maxTradesPerDay,
  minAvgHoldSec,
  minDecidedTokens,
  minLedgerCoverageBps,
  minProfitFactorBps,
  minRealizedPnlCents,
  minRecentClosedLots14d,
  minTradesPerDay,
  type EpistemicVerdict,
} from "@solaswarm/swarm-machine";
import type {
  OnchainTradeRow,
  OnchainTradesPage,
  WalletBalancesResult,
  WalletPnlResult,
  WalletTokenPnlStat,
} from "../services/coingecko.ts";
import type { FirstFunderResult, WalletTokenAccountRow } from "../services/solana-rpc.ts";
import type {
  ApiEpistemicVerdict,
  G2CurrencyStatus,
  HeldBagMtmStatus,
} from "./contracts.ts";

export type WalletTier = "A" | "B" | "C" | "D" | "F";

export function toMachineEpistemicVerdict(verdict: ApiEpistemicVerdict): EpistemicVerdict {
  switch (verdict) {
    case "ACTIVE_VERIFIED":
      return "ActiveVerified";
    case "PARTIAL_OFF_DEX":
      return "PartialOffDex";
    case "UNMEASURED":
      return "Unmeasured";
    case "BOT_OR_ARB":
      return "BotOrArb";
    case "FAIL":
      return "Fail";
  }
}

export interface ScoreSmartWalletOptions {
  readonly rpcHeldBalances?:
    | ReadonlyArray<WalletTokenAccountRow>
    | ReadonlyMap<string, number>
    | null;
  readonly tokenPricesByMint?: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
  readonly nowSec?: number;
}

export interface MatchedTokenLot {
  readonly token: WalletTokenPnlStat;
  readonly matchedQty: number;
  readonly matchedBuyUsd: number;
  readonly matchedSellUsd: number;
  readonly matchedPnlUsd: number;
  readonly isBaseOrRouting: boolean;
  readonly isDust: boolean;
  readonly isFlat: boolean;
  readonly isDecided: boolean;
}

export const DUST_LOT_MIN_BUY_USD = 50;
const FLAT_PNL_EPSILON_USD = 1e-6;

export function computeMatchedTokenLot(token: WalletTokenPnlStat): MatchedTokenLot {
  const isBaseOrRouting = isBaseOrRoutingAsset(token.address, token.symbol);
  if (
    isBaseOrRouting ||
    token.totalBuyTokenAmount <= 0 ||
    token.totalSellTokenAmount <= 0 ||
    !Number.isFinite(token.totalBuyTokenAmount) ||
    !Number.isFinite(token.totalSellTokenAmount)
  ) {
    return {
      token,
      matchedQty: 0,
      matchedBuyUsd: 0,
      matchedSellUsd: 0,
      matchedPnlUsd: 0,
      isBaseOrRouting,
      isDust: false,
      isFlat: true,
      isDecided: false,
    };
  }

  const matchedQty = Math.min(token.totalBuyTokenAmount, token.totalSellTokenAmount);
  const matchedBuyUsd = (matchedQty / token.totalBuyTokenAmount) * token.totalBuyUsd;
  const matchedSellUsd = (matchedQty / token.totalSellTokenAmount) * token.totalSellUsd;
  const matchedPnlUsd = matchedSellUsd - matchedBuyUsd;
  const isDust = !Number.isFinite(matchedBuyUsd) || matchedBuyUsd < DUST_LOT_MIN_BUY_USD;
  const isFlat = !Number.isFinite(matchedPnlUsd) || Math.abs(matchedPnlUsd) < FLAT_PNL_EPSILON_USD;

  return {
    token,
    matchedQty,
    matchedBuyUsd: Number.isFinite(matchedBuyUsd) ? matchedBuyUsd : 0,
    matchedSellUsd: Number.isFinite(matchedSellUsd) ? matchedSellUsd : 0,
    matchedPnlUsd: Number.isFinite(matchedPnlUsd) ? matchedPnlUsd : 0,
    isBaseOrRouting: false,
    isDust,
    isFlat,
    isDecided: !isDust && !isFlat,
  };
}

export type WalletLeakArchetype =
  | "clean_edge"
  | "negative_skew_high_wr"
  | "mev_or_anomalous_flow"
  | "market_maker_or_arb_bot"
  | "off_dex_inventory_taint"
  | "bagholding_drag"
  | "insufficient_sample"
  | "negative_realized_pnl"
  | "below_pnl_floor"
  | "weak_profit_factor";

export interface WalletBehaviorClassification {
  readonly isMarketMakerOrArb: boolean;
  readonly botSignals: ReadonlyArray<string>;
  readonly avgHoldSec: number | null;
  readonly measuredHoldSec: number | null;
  readonly tradesPerDay: number | null;
  readonly offDexTaintPct: number;
  readonly ledgerCoverageBps: number;
}

export interface SmartWalletScore {
  readonly walletAddress: string;
  readonly epistemicVerdict: ApiEpistemicVerdict;
  readonly ledgerCoverageBps: number;
  readonly top1ConcentrationBps: number;
  readonly recentClosedLots14d: number;
  readonly g2CurrencyPass: boolean;
  readonly g2CurrencyStatus: G2CurrencyStatus;
  readonly heldBagDrawdownBps: number | null;
  readonly heldBagMtmStatus: HeldBagMtmStatus;
  readonly verifiedHeldUnrealizedPnlUsd: number | null;
  readonly unpricedHeldCostUsd: number;
  readonly measuredHoldSec: number | null;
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
  readonly profitFactor: number | null;
  readonly profitFactorBps: number;
  readonly sampledTrades: number;
  readonly anomalousTrades: number;
  readonly anomalousBps: number;
  readonly isMarketMakerOrArb: boolean;
  readonly botSignals: ReadonlyArray<string>;
  readonly avgHoldSec: number | null;
  readonly tradesPerDay: number | null;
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
  "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu", // Bybit Hot Wallet
  // Jupiter Gasless Relayer
  "gasTzr94Pmp4Gf8vknQnqxeYxdgwFjbgdJa4msYRpnB",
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

function computeLedgerCoverageBps(pnl: WalletPnlResult): number {
  let matchedPositiveProfit = 0;
  let totalPositiveNonBaseProfit = 0;

  for (const token of pnl.tokenStats) {
    if (isBaseOrRoutingAsset(token.address, token.symbol)) continue;

    if (token.totalBuyTokenAmount > 0 && token.totalSellTokenAmount > 0) {
      const lot = computeMatchedTokenLot(token);
      if (lot.isDecided) {
        if (lot.matchedPnlUsd > 0) {
          matchedPositiveProfit += lot.matchedPnlUsd;
        }
        const tokenPositive = Math.max(0, token.realizedPnlUsd, lot.matchedPnlUsd);
        totalPositiveNonBaseProfit += tokenPositive;
      } else if (token.realizedPnlUsd >= DUST_LOT_MIN_BUY_USD) {
        // Decoy dust OR flat on-DEX buy paired with large off-DEX sell cannot hide coverage deficit
        totalPositiveNonBaseProfit += token.realizedPnlUsd;
      }
    } else if (token.totalSellTokenAmount > 0 && token.realizedPnlUsd > 0 && token.totalSellUsd >= DUST_LOT_MIN_BUY_USD) {
      totalPositiveNonBaseProfit += token.realizedPnlUsd;
    }
  }

  if (totalPositiveNonBaseProfit <= 0) {
    return 10_000;
  }
  return Math.min(
    10_000,
    Math.max(0, Math.round((matchedPositiveProfit / totalPositiveNonBaseProfit) * 10_000)),
  );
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
  }

  const ledgerCoverageBps = computeLedgerCoverageBps(pnl);
  const offDexTaintPct = Math.round(((10_000 - ledgerCoverageBps) / 10_000) * 10_000) / 10_000;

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
    Array<{
      readonly tsSec: number | null;
      readonly blockNumber: number | null;
      readonly isAnomalous: boolean;
    }>
  >();
  const holdDeltasSec: number[] = [];
  let matchedPairCount = 0;
  let rapidFlipCount = 0;

  for (const entry of normalizedTrades) {
    const key = entry.tokenKey;
    if (!key || isBaseOrRoutingAsset(key, null)) continue;
    if (entry.trade.kind === "buy") {
      const queue = openBuysByToken.get(key) ?? [];
      queue.push({
        tsSec: entry.tsSec,
        blockNumber: entry.trade.blockNumber,
        isAnomalous: entry.trade.isAnomalous,
      });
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
        if (!buy.isAnomalous && !entry.trade.isAnomalous) {
          if (deltaSec !== null) {
            holdDeltasSec.push(deltaSec);
          } else if (sameBlock) {
            holdDeltasSec.push(0);
          }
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

  let avgHoldSec: number | null;
  if (holdDeltasSec.length > 0) {
    const sorted = [...holdDeltasSec].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    avgHoldSec =
      sorted.length % 2 === 1
        ? Math.round(sorted[mid]!)
        : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
  } else {
    avgHoldSec = null;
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

  let tradesPerDay: number | null = null;
  if (sampledTrades > 0) {
    const spanDays = validTsCount >= 2 ? Math.max(1, (maxTs - minTs) / 86_400) : 1;
    tradesPerDay = Math.max(1, Math.round(sampledTrades / spanDays));
  }

  if (tradesPerDay !== null && tradesPerDay > maxTradesPerDay) {
    botSignals.push("hft_velocity");
  }

  const isMarketMakerOrArb = botSignals.length > 0;

  return {
    isMarketMakerOrArb,
    botSignals,
    avgHoldSec,
    measuredHoldSec: avgHoldSec,
    tradesPerDay,
    offDexTaintPct,
    ledgerCoverageBps,
  };
}

function evaluateRecentLotsAndG2Currency(
  pnl: WalletPnlResult,
  tradesPage: OnchainTradesPage,
  lifetimeRoi: number,
  nowSec: number,
): {
  readonly recentClosedLots14d: number;
  readonly g2CurrencyStatus: G2CurrencyStatus;
  readonly g2CurrencyPass: boolean;
} {
  const trades = tradesPage.trades;
  if (trades.length === 0) {
    return {
      recentClosedLots14d: 0,
      g2CurrencyStatus: "UNMEASURED",
      g2CurrencyPass: false,
    };
  }

  const normalized = trades.map((trade, index) => ({
    trade,
    index,
    tsSec: parseTradeTimestampSec(trade.blockTimestamp),
    tokenKey: tradedTokenKey(trade),
  }));

  normalized.sort((a, b) => {
    const tsA = a.tsSec ?? 0;
    const tsB = b.tsSec ?? 0;
    if (tsA !== tsB) return tsA - tsB;
    const blkA = a.trade.blockNumber ?? 0;
    const blkB = b.trade.blockNumber ?? 0;
    if (blkA !== blkB) return blkA - blkB;
    return a.index - b.index;
  });

  let minTs = Number.POSITIVE_INFINITY;
  let maxTs = Number.NEGATIVE_INFINITY;
  let validTsCount = 0;
  const inWindowBuyQtyByToken = new Map<string, number>();

  for (const entry of normalized) {
    if (entry.tsSec !== null) {
      validTsCount += 1;
      if (entry.tsSec < minTs) minTs = entry.tsSec;
      if (entry.tsSec > maxTs) maxTs = entry.tsSec;
    }
    if (entry.trade.isAnomalous) continue;
    const key = entry.tokenKey;
    if (!key || isBaseOrRoutingAsset(key, null)) continue;
    if (entry.trade.kind === "buy") {
      const qty =
        entry.trade.toTokenAmount !== null &&
        Number.isFinite(entry.trade.toTokenAmount) &&
        entry.trade.toTokenAmount > 0
          ? entry.trade.toTokenAmount
          : entry.trade.priceToInUsd !== null &&
              entry.trade.priceToInUsd > 0 &&
              entry.trade.volumeInUsd > 0
            ? entry.trade.volumeInUsd / entry.trade.priceToInUsd
            : 0;
      if (qty > 0) {
        inWindowBuyQtyByToken.set(key, (inWindowBuyQtyByToken.get(key) ?? 0) + qty);
      }
    }
  }

  const spanSec = validTsCount >= 2 ? Math.max(0, maxTs - minTs) : 0;

  // Prepare carry-in DEX cost basis ONLY when pnl.tokenStats has totalBuyTokenAmount > 0
  const carryInByToken = new Map<string, { remainingQty: number; readonly avgBuyPriceUsd: number }>();
  for (const stat of pnl.tokenStats) {
    if (isBaseOrRoutingAsset(stat.address, stat.symbol)) continue;
    if (
      stat.totalBuyTokenAmount > 0 &&
      stat.totalBuyUsd > 0 &&
      Number.isFinite(stat.totalBuyTokenAmount) &&
      Number.isFinite(stat.totalBuyUsd)
    ) {
      const inWindowBought = inWindowBuyQtyByToken.get(stat.address) ?? 0;
      const carryQty = Math.max(0, stat.totalBuyTokenAmount - inWindowBought);
      if (carryQty > 0) {
        carryInByToken.set(stat.address, {
          remainingQty: carryQty,
          avgBuyPriceUsd: stat.totalBuyUsd / stat.totalBuyTokenAmount,
        });
      }
    }
  }

  const fifoLotsByToken = new Map<string, Array<{ qty: number; readonly costPerUnit: number }>>();
  let recentClosedLots14d = 0;
  let pnl7d = 0;
  let cost7d = 0;
  let pnl30d = 0;

  const cutoff7d = nowSec - 7 * 86_400;
  const cutoff14d = nowSec - 14 * 86_400;
  const cutoff30d = nowSec - 30 * 86_400;
  const maxFutureTs = nowSec + 300;

  for (const entry of normalized) {
    if (entry.trade.isAnomalous) continue;
    const key = entry.tokenKey;
    if (!key || isBaseOrRoutingAsset(key, null)) continue;

    if (entry.trade.kind === "buy") {
      const qty =
        entry.trade.toTokenAmount !== null &&
        Number.isFinite(entry.trade.toTokenAmount) &&
        entry.trade.toTokenAmount > 0
          ? entry.trade.toTokenAmount
          : entry.trade.priceToInUsd !== null &&
              entry.trade.priceToInUsd > 0 &&
              entry.trade.volumeInUsd > 0
            ? entry.trade.volumeInUsd / entry.trade.priceToInUsd
            : 0;
      const buyUsd =
        Number.isFinite(entry.trade.volumeInUsd) && entry.trade.volumeInUsd > 0
          ? entry.trade.volumeInUsd
          : qty > 0 && entry.trade.priceToInUsd !== null && entry.trade.priceToInUsd > 0
            ? qty * entry.trade.priceToInUsd
            : 0;
      if (qty > 0 && buyUsd > 0) {
        const queue = fifoLotsByToken.get(key) ?? [];
        queue.push({ qty, costPerUnit: buyUsd / qty });
        fifoLotsByToken.set(key, queue);
      }
    } else if (entry.trade.kind === "sell") {
      const sellQty =
        entry.trade.fromTokenAmount !== null &&
        Number.isFinite(entry.trade.fromTokenAmount) &&
        entry.trade.fromTokenAmount > 0
          ? entry.trade.fromTokenAmount
          : entry.trade.priceFromInUsd !== null &&
              entry.trade.priceFromInUsd > 0 &&
              entry.trade.volumeInUsd > 0
            ? entry.trade.volumeInUsd / entry.trade.priceFromInUsd
            : 0;
      const sellUsd =
        Number.isFinite(entry.trade.volumeInUsd) && entry.trade.volumeInUsd > 0
          ? entry.trade.volumeInUsd
          : sellQty > 0 && entry.trade.priceFromInUsd !== null && entry.trade.priceFromInUsd > 0
            ? sellQty * entry.trade.priceFromInUsd
            : 0;
      if (sellQty <= 0 || sellUsd <= 0) continue;

      const sellPricePerUnit = sellUsd / sellQty;
      let remainingSellQty = sellQty;
      let matchedCostUsd = 0;
      let matchedProceedsUsd = 0;

      // 1. Match in-window FIFO buys first
      const queue = fifoLotsByToken.get(key);
      while (remainingSellQty > 1e-12 && queue && queue.length > 0) {
        const lot = queue[0]!;
        const take = Math.min(remainingSellQty, lot.qty);
        matchedCostUsd += take * lot.costPerUnit;
        matchedProceedsUsd += take * sellPricePerUnit;
        lot.qty -= take;
        remainingSellQty -= take;
        if (lot.qty <= 1e-12) {
          queue.shift();
        }
      }

      // 2. Credit carry-in DEX cost basis from pnl.tokenStats (ONLY when totalBuyTokenAmount > 0)
      if (remainingSellQty > 1e-12) {
        const carry = carryInByToken.get(key);
        if (carry && carry.remainingQty > 1e-12 && carry.avgBuyPriceUsd > 0) {
          const take = Math.min(remainingSellQty, carry.remainingQty);
          matchedCostUsd += take * carry.avgBuyPriceUsd;
          matchedProceedsUsd += take * sellPricePerUnit;
          carry.remainingQty -= take;
          remainingSellQty -= take;
        }
      }

      if (matchedCostUsd >= DUST_LOT_MIN_BUY_USD && entry.tsSec !== null && entry.tsSec <= maxFutureTs) {
        const lotPnlUsd = matchedProceedsUsd - matchedCostUsd;
        if (entry.tsSec >= cutoff14d) {
          recentClosedLots14d += 1;
        }
        if (entry.tsSec >= cutoff7d) {
          pnl7d += lotPnlUsd;
          cost7d += matchedCostUsd;
        }
        if (entry.tsSec >= cutoff30d) {
          pnl30d += lotPnlUsd;
        }
      }
    }
  }

  if (trades.length >= 100 && spanSec < 7 * 86_400) {
    return {
      recentClosedLots14d,
      g2CurrencyStatus: "UNMEASURED",
      g2CurrencyPass: false,
    };
  }

  const roi7d = cost7d > 0 ? pnl7d / cost7d : 0;
  const g2Failed =
    (roi7d <= -0.1 && lifetimeRoi > 0.1) ||
    (pnl7d <= 0 && pnl30d <= 0) ||
    recentClosedLots14d < minRecentClosedLots14d;

  return {
    recentClosedLots14d,
    g2CurrencyStatus: g2Failed ? "FAIL" : "PASS",
    g2CurrencyPass: !g2Failed,
  };
}

function evaluateRpcHeldBagMtm(
  pnl: WalletPnlResult,
  matchedRealizedPnlUsd: number,
  balances: WalletBalancesResult | undefined,
  options: ScoreSmartWalletOptions | undefined,
): {
  readonly heldBagMtmStatus: HeldBagMtmStatus;
  readonly heldBagDrawdownBps: number | null;
  readonly verifiedHeldUnrealizedPnlUsd: number | null;
  readonly unpricedHeldCostUsd: number;
} {
  const rpcHeld = options?.rpcHeldBalances;
  if (rpcHeld === undefined || rpcHeld === null) {
    return {
      heldBagMtmStatus: "UNMEASURED",
      heldBagDrawdownBps: null,
      verifiedHeldUnrealizedPnlUsd: null,
      unpricedHeldCostUsd: 0,
    };
  }

  const rpcQtyByMint = new Map<string, number>();
  if (Array.isArray(rpcHeld)) {
    for (const acct of rpcHeld as ReadonlyArray<WalletTokenAccountRow>) {
      if (Number.isFinite(acct.uiAmount) && acct.uiAmount > 0) {
        rpcQtyByMint.set(acct.mint, (rpcQtyByMint.get(acct.mint) ?? 0) + acct.uiAmount);
      }
    }
  } else {
    for (const [mint, qty] of (rpcHeld as ReadonlyMap<string, number>).entries()) {
      if (Number.isFinite(qty) && qty > 0) {
        rpcQtyByMint.set(mint, qty);
      }
    }
  }

  const priceByMint = new Map<string, number>();
  for (const b of balances?.balances ?? []) {
    if (b.priceUsd !== null && Number.isFinite(b.priceUsd) && b.priceUsd > 0) {
      priceByMint.set(b.mint, b.priceUsd);
    }
  }
  const extraPrices = options?.tokenPricesByMint;
  if (extraPrices !== undefined) {
    if (extraPrices instanceof Map) {
      for (const [mint, price] of extraPrices.entries()) {
        if (Number.isFinite(price) && price > 0) {
          priceByMint.set(mint, price);
        }
      }
    } else {
      for (const [mint, price] of Object.entries(extraPrices)) {
        if (typeof price === "number" && Number.isFinite(price) && price > 0) {
          priceByMint.set(mint, price);
        }
      }
    }
  }

  let totalVerifiedHeldUnrealizedUsd = 0;
  let unpricedHeldCostUsd = 0;

  for (const token of pnl.tokenStats) {
    if (isBaseOrRoutingAsset(token.address, token.symbol)) continue;
    if (token.totalBuyTokenAmount <= 0 || !Number.isFinite(token.totalBuyTokenAmount)) continue;

    const remainingDexQty = Math.max(0, token.totalBuyTokenAmount - token.totalSellTokenAmount);
    if (remainingDexQty <= 0) continue;

    const rpcHeldQty = rpcQtyByMint.get(token.address) ?? 0;
    const verifiedHeldQty = Math.min(rpcHeldQty, remainingDexQty);
    if (verifiedHeldQty <= 0) continue;

    const heldCostUsd = (verifiedHeldQty / token.totalBuyTokenAmount) * token.totalBuyUsd;
    if (!Number.isFinite(heldCostUsd) || heldCostUsd <= 0) continue;

    const priceUsd = priceByMint.get(token.address) ?? null;
    if (priceUsd !== null) {
      totalVerifiedHeldUnrealizedUsd += verifiedHeldQty * priceUsd - heldCostUsd;
    } else if (heldCostUsd >= 100) {
      unpricedHeldCostUsd += heldCostUsd;
      totalVerifiedHeldUnrealizedUsd += -heldCostUsd;
    }
  }

  const drawdownUsd = Math.max(0, -totalVerifiedHeldUnrealizedUsd);
  const heldBagDrawdownBps =
    matchedRealizedPnlUsd > 0
      ? Math.min(10_000, Math.round((drawdownUsd / matchedRealizedPnlUsd) * 10_000))
      : totalVerifiedHeldUnrealizedUsd < 0
        ? 10_000
        : 0;

  return {
    heldBagMtmStatus: "VERIFIED",
    heldBagDrawdownBps,
    verifiedHeldUnrealizedPnlUsd: Math.round(totalVerifiedHeldUnrealizedUsd * 100) / 100,
    unpricedHeldCostUsd: Math.round(unpricedHeldCostUsd * 100) / 100,
  };
}

export function scoreSmartWallet(
  pnl: WalletPnlResult,
  tradesPage: OnchainTradesPage,
  balances?: WalletBalancesResult,
  walletLabel?: string | null,
  options?: ScoreSmartWalletOptions,
): SmartWalletScore {
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);

  let decidedTokens = 0;
  let winningTokens = 0;
  let losingTokens = 0;
  let matchedGrossProfitUsd = 0;
  let matchedGrossLossUsd = 0;
  let rawMatchedRealizedPnlUsd = 0;
  let matchedTotalBuyUsd = 0;
  let maxSingleTokenMatchedProfitUsd = 0;
  let observedAllNet = 0;

  for (const token of pnl.tokenStats) {
    observedAllNet += token.realizedPnlUsd;
    const lot = computeMatchedTokenLot(token);
    if (!lot.isDecided) continue;

    decidedTokens += 1;
    rawMatchedRealizedPnlUsd += lot.matchedPnlUsd;
    matchedTotalBuyUsd += lot.matchedBuyUsd;

    if (lot.matchedPnlUsd > 0) {
      winningTokens += 1;
      matchedGrossProfitUsd += lot.matchedPnlUsd;
      if (lot.matchedPnlUsd > maxSingleTokenMatchedProfitUsd) {
        maxSingleTokenMatchedProfitUsd = lot.matchedPnlUsd;
      }
    } else if (lot.matchedPnlUsd < 0) {
      losingTokens += 1;
      matchedGrossLossUsd += -lot.matchedPnlUsd;
    }
  }

  const winRate = decidedTokens > 0 ? winningTokens / decidedTokens : 0;
  const wilsonLowerBound = wilsonLowerBound95(winningTokens, decidedTokens);

  // Algebraic tail-loss correction when token_stats is truncated below totalTokens
  const isTruncated = pnl.totalTokens > pnl.tokenStats.length;
  const missingTailLossUsd = isTruncated
    ? Math.max(0, observedAllNet - pnl.totalRealizedPnlUsd)
    : 0;

  const matchedRealizedPnlUsd = rawMatchedRealizedPnlUsd - missingTailLossUsd;
  const realizedPnlUsd = Math.round(matchedRealizedPnlUsd * 100) / 100;
  const realizedPnlCents = Math.round(matchedRealizedPnlUsd * 100);
  const unrealizedPnlUsd = pnl.totalUnrealizedPnlUsd;

  const effectiveGrossLossUsd = matchedGrossLossUsd + missingTailLossUsd;

  let profitFactor: number | null;
  if (effectiveGrossLossUsd > 0) {
    profitFactor = matchedGrossProfitUsd / effectiveGrossLossUsd;
  } else if (isTruncated) {
    profitFactor = null;
  } else if (matchedGrossProfitUsd > 0) {
    profitFactor = 99.99;
  } else {
    profitFactor = 0;
  }
  const profitFactorBps =
    profitFactor !== null
      ? Math.min(999_900, Math.max(0, Math.round(profitFactor * 10_000)))
      : 0;

  const top1ConcentrationBps =
    matchedGrossProfitUsd > 0
      ? Math.min(10_000, Math.round((maxSingleTokenMatchedProfitUsd / matchedGrossProfitUsd) * 10_000))
      : 0;

  const sampledTrades = tradesPage.trades.length;
  const anomalousTrades = tradesPage.trades.filter((t) => t.isAnomalous).length;
  const anomalousBps =
    sampledTrades > 0 ? Math.round((anomalousTrades / sampledTrades) * 10_000) : 0;

  const behavior = classifyWalletBehavior(pnl, tradesPage, walletLabel);
  const ledgerCoverageBps = behavior.ledgerCoverageBps;

  const lifetimeRoi = matchedTotalBuyUsd > 0 ? matchedRealizedPnlUsd / matchedTotalBuyUsd : 0;
  const g2 = evaluateRecentLotsAndG2Currency(pnl, tradesPage, lifetimeRoi, nowSec);
  const mtm = evaluateRpcHeldBagMtm(pnl, matchedRealizedPnlUsd, balances, options);

  const rejectionReasons: string[] = [];
  if (behavior.isMarketMakerOrArb) {
    rejectionReasons.push(`market_maker_or_arb(${behavior.botSignals.join(",")})`);
  }
  if (ledgerCoverageBps < minLedgerCoverageBps) {
    rejectionReasons.push(`ledger_coverage_bps(${ledgerCoverageBps}) < ${minLedgerCoverageBps}`);
  }
  if (behavior.avgHoldSec === null) {
    rejectionReasons.push("avg_hold_sec(unmeasured)");
  }
  if (behavior.tradesPerDay === null) {
    rejectionReasons.push("trades_per_day(unmeasured)");
  }
  if (profitFactor === null) {
    rejectionReasons.push("profit_factor(unmeasured_truncated)");
  }
  if (g2.g2CurrencyStatus === "UNMEASURED") {
    rejectionReasons.push("g2_currency(unmeasured)");
  }
  if (mtm.heldBagMtmStatus === "UNMEASURED") {
    rejectionReasons.push("held_bag_mtm(unmeasured)");
  }
  if (decidedTokens < minDecidedTokens) {
    rejectionReasons.push(`decided_tokens(${decidedTokens}) < ${minDecidedTokens}`);
  }
  if (realizedPnlCents < minRealizedPnlCents) {
    rejectionReasons.push(
      `realized_pnl_usd(${realizedPnlUsd.toFixed(2)}) < ${(minRealizedPnlCents / 100).toFixed(2)}`,
    );
  }
  if (profitFactor !== null && profitFactorBps < minProfitFactorBps) {
    rejectionReasons.push(`profit_factor(${profitFactor.toFixed(2)}) < 1.25`);
  }
  if (top1ConcentrationBps > maxTop1ConcentrationBps) {
    rejectionReasons.push(
      `top1_concentration_bps(${top1ConcentrationBps}) > ${maxTop1ConcentrationBps}`,
    );
  }
  if (g2.recentClosedLots14d < minRecentClosedLots14d) {
    rejectionReasons.push(
      `recent_closed_lots_14d(${g2.recentClosedLots14d}) < ${minRecentClosedLots14d}`,
    );
  }
  if (g2.g2CurrencyStatus === "FAIL") {
    rejectionReasons.push("g2_currency(failed)");
  }
  if (mtm.heldBagDrawdownBps !== null && mtm.heldBagDrawdownBps > maxHeldBagDrawdownBps) {
    rejectionReasons.push(
      `held_bag_drawdown_bps(${mtm.heldBagDrawdownBps}) > ${maxHeldBagDrawdownBps}`,
    );
  }
  if (behavior.avgHoldSec !== null && behavior.avgHoldSec < minAvgHoldSec) {
    rejectionReasons.push(`avg_hold_sec(${behavior.avgHoldSec}) < ${minAvgHoldSec}`);
  }
  if (anomalousBps > maxAnomalousBps) {
    rejectionReasons.push(`anomalous_ratio_bps(${anomalousBps}) > ${maxAnomalousBps}`);
  }
  if (
    behavior.tradesPerDay !== null &&
    (behavior.tradesPerDay < minTradesPerDay || behavior.tradesPerDay > maxTradesPerDay)
  ) {
    rejectionReasons.push(
      `trades_per_day(${behavior.tradesPerDay}) outside ${minTradesPerDay}..${maxTradesPerDay}`,
    );
  }

  // Strict Fail-Closed Epistemic Verdict Order
  let epistemicVerdict: ApiEpistemicVerdict;
  if (behavior.isMarketMakerOrArb) {
    epistemicVerdict = "BOT_OR_ARB";
  } else if (ledgerCoverageBps < minLedgerCoverageBps) {
    epistemicVerdict = "PARTIAL_OFF_DEX";
  } else if (
    behavior.avgHoldSec === null ||
    behavior.tradesPerDay === null ||
    profitFactor === null ||
    g2.g2CurrencyStatus === "UNMEASURED" ||
    mtm.heldBagMtmStatus === "UNMEASURED" ||
    decidedTokens < minDecidedTokens
  ) {
    epistemicVerdict = "UNMEASURED";
  } else if (
    realizedPnlCents < minRealizedPnlCents ||
    profitFactorBps < minProfitFactorBps ||
    top1ConcentrationBps > maxTop1ConcentrationBps ||
    g2.recentClosedLots14d < minRecentClosedLots14d ||
    !g2.g2CurrencyPass ||
    (mtm.heldBagDrawdownBps ?? 10_000) > maxHeldBagDrawdownBps ||
    behavior.avgHoldSec < minAvgHoldSec ||
    anomalousBps > maxAnomalousBps ||
    behavior.tradesPerDay < minTradesPerDay ||
    behavior.tradesPerDay > maxTradesPerDay
  ) {
    epistemicVerdict = "FAIL";
  } else {
    epistemicVerdict = "ACTIVE_VERIFIED";
  }

  const proven = epistemicVerdict === "ACTIVE_VERIFIED";

  const sampleWeight = decidedTokens / (decidedTokens + 15);
  const pfBoost =
    profitFactor !== null ? Math.min(350, Math.log1p(Math.min(profitFactor, 20)) * 120) : 0;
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
  } else if (epistemicVerdict === "BOT_OR_ARB") {
    leakArchetype = "market_maker_or_arb_bot";
  } else if (epistemicVerdict === "PARTIAL_OFF_DEX") {
    leakArchetype = "off_dex_inventory_taint";
  } else if (anomalousBps > maxAnomalousBps) {
    leakArchetype = "mev_or_anomalous_flow";
  } else if (decidedTokens < minDecidedTokens) {
    leakArchetype = "insufficient_sample";
  } else if (winRate >= 0.6 && realizedPnlCents <= 0) {
    leakArchetype = "negative_skew_high_wr";
  } else if (mtm.heldBagDrawdownBps !== null && mtm.heldBagDrawdownBps > maxHeldBagDrawdownBps) {
    leakArchetype = "bagholding_drag";
  } else if (realizedPnlCents < 0) {
    leakArchetype = "negative_realized_pnl";
  } else if (realizedPnlCents < minRealizedPnlCents) {
    leakArchetype = "below_pnl_floor";
  } else {
    leakArchetype = "weak_profit_factor";
  }

  return {
    walletAddress: pnl.walletAddress,
    epistemicVerdict,
    ledgerCoverageBps,
    top1ConcentrationBps,
    recentClosedLots14d: g2.recentClosedLots14d,
    g2CurrencyPass: g2.g2CurrencyPass,
    g2CurrencyStatus: g2.g2CurrencyStatus,
    heldBagDrawdownBps: mtm.heldBagDrawdownBps,
    heldBagMtmStatus: mtm.heldBagMtmStatus,
    verifiedHeldUnrealizedPnlUsd: mtm.verifiedHeldUnrealizedPnlUsd,
    unpricedHeldCostUsd: mtm.unpricedHeldCostUsd,
    measuredHoldSec: behavior.measuredHoldSec,
    decidedTokens,
    winningTokens,
    losingTokens,
    winRate,
    wilsonLowerBound,
    realizedPnlUsd,
    realizedPnlCents,
    unrealizedPnlUsd,
    grossProfitUsd: matchedGrossProfitUsd,
    grossLossUsd: matchedGrossLossUsd,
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
    if (
      entry.isDynamicHub === true ||
      isCexEntity(effectiveFunder) ||
      isCexEntity(entry.funderAddress)
    ) {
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
