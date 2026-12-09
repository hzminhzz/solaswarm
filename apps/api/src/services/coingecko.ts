import { isAddress } from "@solana/kit";
import { Cache, Context, Data, Duration, Effect, Exit, Layer, Redacted, Ref, Semaphore } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AppConfig } from "../config.ts";

export const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
export const SOL_NATIVE_MINT = "So11111111111111111111111111111111111111112";
export const COINGECKO_NATIVE_SOL_ADDRESS = "11111111111111111111111111111111";
export const CANONICAL_SOL_USDC_ORCA_POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
export const MAX_SOLANA_TOP_TRADERS = 50;
export const MAX_SOLANA_TOP_HOLDERS = 40;
export const MAX_WALLET_PNL_PER_PAGE = 300;
export const MAX_TOKENS_MULTI_BATCH = 30;
export const MAX_WALLET_TRADES_WINDOW_SEC = 30 * 24 * 60 * 60;

export type CoinGeckoCreditBucket = "global" | "diagnose";

export interface CoinGeckoCreditGateShape {
  readonly consume: (
    credits: number,
    bucket: CoinGeckoCreditBucket,
  ) => Effect.Effect<void, CoinGeckoRateLimitError>;
}

export class CoinGeckoCreditGate extends Context.Service<
  CoinGeckoCreditGate,
  CoinGeckoCreditGateShape
>()("@solaswarm/api/CoinGeckoCreditGate") {
  static readonly noopLayer: Layer.Layer<CoinGeckoCreditGate> = Layer.succeed(
    CoinGeckoCreditGate,
    CoinGeckoCreditGate.of({
      consume: () => Effect.void,
    }),
  );
}

export class CoinGeckoConfigError extends Data.TaggedError("CoinGeckoConfigError")<{
  readonly message: string;
}> {}

export class CoinGeckoValidationError extends Data.TaggedError("CoinGeckoValidationError")<{
  readonly field: string;
  readonly message: string;
}> {}

export class CoinGeckoRateLimitError extends Data.TaggedError("CoinGeckoRateLimitError")<{
  readonly endpoint: string;
  readonly status: number;
  readonly attempts: number;
  readonly message: string;
}> {}

export class CoinGeckoRequestError extends Data.TaggedError("CoinGeckoRequestError")<{
  readonly endpoint: string;
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type CoinGeckoError =
  | CoinGeckoConfigError
  | CoinGeckoValidationError
  | CoinGeckoRateLimitError
  | CoinGeckoRequestError;

export interface MegafilterPoolsOptions {
  readonly checks?: string;
  readonly reserveInUsdMin?: number;
  readonly h24VolumeUsdMin?: number;
  readonly sort?: string;
  readonly include?: string;
  readonly page?: number;
  readonly maxRetries?: number;
}

export interface SearchPoolsOptions {
  readonly network?: string;
  readonly include?: string;
  readonly page?: number;
  readonly maxRetries?: number;
}

export interface MegafilterPool {
  readonly id: string;
  readonly poolAddress: string;
  readonly name: string;
  readonly dexId: string | null;
  readonly baseTokenMint: string;
  readonly baseTokenSymbol: string | null;
  readonly baseTokenName: string | null;
  readonly baseTokenDecimals: number | null;
  readonly quoteTokenMint: string | null;
  readonly baseTokenPriceUsd: number | null;
  readonly reserveInUsd: number;
  readonly volume24hUsd: number;
  readonly fdvUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly poolCreatedAt: string | null;
  readonly buys24h: number | null;
  readonly sells24h: number | null;
  readonly buyers24h: number | null;
  readonly sellers24h: number | null;
}

export interface TokenTopTradersOptions {
  readonly traders?: number;
  readonly sort?:
    | "realized_pnl_usd_desc"
    | "unrealized_pnl_usd_desc"
    | "total_buy_usd_desc"
    | "total_sell_usd_desc"
    | "token_balance_desc";
  readonly includeAddressLabel?: boolean;
  readonly maxRetries?: number;
}

export interface TokenTopTrader {
  readonly address: string;
  readonly name: string | null;
  readonly label: string | null;
  readonly type: string | null;
  readonly realizedPnlUsd: number;
  readonly unrealizedPnlUsd: number;
  readonly tokenBalance: number;
  readonly averageBuyPriceUsd: number | null;
  readonly averageSellPriceUsd: number | null;
  readonly totalBuyCount: number;
  readonly totalSellCount: number;
  readonly totalBuyTokenAmount: number;
  readonly totalSellTokenAmount: number;
  readonly totalBuyUsd: number;
  readonly totalSellUsd: number;
  readonly explorerUrl: string | null;
}

export interface WalletPnlOptions {
  readonly sort?:
    | "realized_pnl_usd_desc"
    | "unrealized_pnl_usd_desc"
    | "total_buy_usd_desc"
    | "total_sell_usd_desc";
  readonly page?: number;
  readonly perPage?: number;
  readonly bucket?: CoinGeckoCreditBucket;
  readonly maxRetries?: number;
}

export interface WalletTokenPnlStat {
  readonly network: string;
  readonly address: string;
  readonly name: string | null;
  readonly symbol: string | null;
  readonly decimals: number | null;
  readonly realizedPnlUsd: number;
  readonly unrealizedPnlUsd: number;
  readonly averageBuyPriceUsd: number | null;
  readonly averageSellPriceUsd: number | null;
  readonly totalBuyCount: number;
  readonly totalSellCount: number;
  readonly totalBuyTokenAmount: number;
  readonly totalSellTokenAmount: number;
  readonly totalBuyUsd: number;
  readonly totalSellUsd: number;
}

export interface WalletPnlResult {
  readonly walletAddress: string;
  readonly totalRealizedPnlUsd: number;
  readonly totalUnrealizedPnlUsd: number;
  readonly totalTokens: number;
  readonly tokenStats: ReadonlyArray<WalletTokenPnlStat>;
}

export interface WalletTradesOptions {
  readonly token?: string;
  readonly from?: string;
  readonly to?: string;
  readonly includeAnomalous?: boolean;
  readonly cursor?: string;
  readonly perPage?: number;
  readonly bucket?: CoinGeckoCreditBucket;
  readonly maxRetries?: number;
}

export interface OnchainTradeRow {
  readonly id: string;
  readonly poolAddress: string | null;
  readonly poolDex: string | null;
  readonly blockNumber: number | null;
  readonly blockTimestamp: string | null;
  readonly txHash: string;
  readonly txFromAddress: string;
  readonly kind: "buy" | "sell" | "unknown";
  readonly fromTokenAddress: string | null;
  readonly toTokenAddress: string | null;
  readonly fromTokenAmount: number | null;
  readonly toTokenAmount: number | null;
  readonly priceFromInUsd: number | null;
  readonly priceToInUsd: number | null;
  readonly volumeInUsd: number;
  readonly isAnomalous: boolean;
}

export interface OnchainTradesPage {
  readonly trades: ReadonlyArray<OnchainTradeRow>;
  readonly nextCursor: string | null;
}

export interface WalletBalancesOptions {
  readonly sort?: "value_usd_desc" | "value_usd_asc";
  readonly tokenType?: "native" | "non_native";
  readonly valueUsdMin?: number;
  readonly reserveInUsdMin?: number;
  readonly page?: number;
  readonly perPage?: number;
  readonly bucket?: CoinGeckoCreditBucket;
}

export interface WalletBalanceRow {
  readonly rawAddress: string;
  readonly mint: string;
  readonly tokenType: string;
  readonly isNative: boolean;
  readonly symbol: string;
  readonly name: string | null;
  readonly decimals: number | null;
  readonly balanceRaw: string | null;
  readonly balanceUi: number;
  readonly priceUsd: number | null;
  readonly valueUsd: number | null;
  readonly h24PriceChangePercentage: number | null;
  readonly totalReserveInUsd: number | null;
}

export interface WalletBalancesResult {
  readonly walletAddress: string;
  readonly totalValueUsd: number | null;
  readonly totalHoldings: number;
  readonly balances: ReadonlyArray<WalletBalanceRow>;
}

export interface TokenTradesOptions {
  readonly tradeVolumeInUsdGreaterThan?: number;
  readonly tradingPeriod?: "1d" | "7d" | "30d";
  readonly includeAnomalous?: boolean;
  readonly cursor?: string;
  readonly perPage?: number;
  readonly maxRetries?: number;
}

export interface TokenTopHoldersOptions {
  readonly holders?: number;
  readonly includePnlDetails?: boolean;
  readonly maxRetries?: number;
}

export interface TokenTopHolder {
  readonly rank: number;
  readonly address: string;
  readonly label: string | null;
  readonly amount: number;
  readonly percentage: number | null;
  readonly valueUsd: number | null;
  readonly averageBuyPriceUsd: number | null;
  readonly totalBuyCount: number | null;
  readonly totalSellCount: number | null;
  readonly realizedPnlUsd: number | null;
  readonly realizedPnlPercentage: number | null;
  readonly unrealizedPnlUsd: number | null;
  readonly unrealizedPnlPercentage: number | null;
  readonly explorerUrl: string | null;
}

export interface TokenTopHoldersResult {
  readonly tokenAddress: string;
  readonly lastUpdatedAt: string | null;
  readonly holders: ReadonlyArray<TokenTopHolder>;
}

export interface OnchainTokenMultiRow {
  readonly address: string;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly decimals: number | null;
  readonly priceUsd: number | null;
  readonly fdvUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly totalReserveInUsd: number | null;
  readonly gtScore: number | null;
  readonly imageUrl: string | null;
  readonly coingeckoCoinId: string | null;
  readonly topPoolAddress?: string | null;
}

export interface OnchainTokenInfo {
  readonly address: string;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly decimals: number | null;
  readonly imageUrl: string | null;
  readonly coingeckoCoinId: string | null;
  readonly gtScore: number | null;
  readonly gtScoreDetails: Readonly<Record<string, number>> | null;
  readonly websites: ReadonlyArray<string>;
  readonly socials: Readonly<Record<string, string>>;
  readonly description: string | null;
}

export type OhlcvTimeframe = "minute" | "hour" | "day";

export interface PoolOhlcvOptions {
  readonly aggregate?: number;
  readonly limit?: number;
  readonly maxRetries?: number;
}

export interface OhlcvCandle {
  readonly ts: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
}

export interface WalletTransfersOptions {
  readonly perPage?: number;
  readonly bucket?: CoinGeckoCreditBucket;
}

export interface WalletTransferRow {
  readonly txHash: string;
  readonly blockTimestamp: string | null;
  readonly fromAddress: string | null;
  readonly toAddress: string | null;
  readonly tokenAddress: string | null;
  readonly tokenSymbol: string | null;
  readonly amount: number;
  readonly valueUsd: number | null;
  readonly direction: "in" | "out" | "unknown";
}

export interface WalletTransfersPage {
  readonly transfers: ReadonlyArray<WalletTransferRow>;
  readonly nextCursor: string | null;
}

export interface CoinsMarketsOptions {
  readonly category?: string;
  readonly ids?: ReadonlyArray<string>;
  readonly perPage?: number;
  readonly maxRetries?: number;
}

export interface CoinMarketRow {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly image: string | null;
  readonly currentPriceUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly totalVolumeUsd: number | null;
  readonly priceChangePct24h: number | null;
  readonly high24h: number | null;
  readonly low24h: number | null;
}

export interface CoinGeckoClientShape {
  readonly getMegafilterPools: (
    opts?: MegafilterPoolsOptions,
  ) => Effect.Effect<ReadonlyArray<MegafilterPool>, CoinGeckoError>;
  readonly getTokenTopTraders: (
    tokenAddress: string,
    opts?: TokenTopTradersOptions,
  ) => Effect.Effect<ReadonlyArray<TokenTopTrader>, CoinGeckoError>;
  readonly getWalletPnl: (
    walletAddress: string,
    opts?: WalletPnlOptions,
  ) => Effect.Effect<WalletPnlResult, CoinGeckoError>;
  readonly getWalletTrades: (
    walletAddress: string,
    opts?: WalletTradesOptions,
  ) => Effect.Effect<OnchainTradesPage, CoinGeckoError>;
  readonly getWalletBalances: (
    walletAddress: string,
    opts?: WalletBalancesOptions,
  ) => Effect.Effect<WalletBalancesResult, CoinGeckoError>;
  readonly getTokenTrades: (
    tokenAddress: string,
    opts?: TokenTradesOptions,
  ) => Effect.Effect<OnchainTradesPage, CoinGeckoError>;
  readonly getTokenTopHolders: (
    tokenAddress: string,
    opts?: TokenTopHoldersOptions,
  ) => Effect.Effect<TokenTopHoldersResult, CoinGeckoError>;
  readonly getTokensMulti: (
    mints: ReadonlyArray<string>,
    opts?: { readonly maxRetries?: number },
  ) => Effect.Effect<ReadonlyArray<OnchainTokenMultiRow>, CoinGeckoError>;
  readonly getTokenInfo: (
    tokenAddress: string,
  ) => Effect.Effect<OnchainTokenInfo, CoinGeckoError>;
  readonly getPoolOhlcv: (
    poolAddress: string,
    timeframe: OhlcvTimeframe,
    opts?: PoolOhlcvOptions,
  ) => Effect.Effect<ReadonlyArray<OhlcvCandle>, CoinGeckoError>;
  readonly getWalletTransfers: (
    walletAddress: string,
    opts?: WalletTransfersOptions,
  ) => Effect.Effect<WalletTransfersPage, CoinGeckoError>;
  readonly getCoinsMarkets: (
    opts?: CoinsMarketsOptions,
  ) => Effect.Effect<ReadonlyArray<CoinMarketRow>, CoinGeckoError>;
  readonly searchPools?: (
    query: string,
    opts?: SearchPoolsOptions,
  ) => Effect.Effect<ReadonlyArray<MegafilterPool>, CoinGeckoError>;
}

const MAX_RETRIES = 3;
const MIN_SPACING_MS = 250;

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function stripSolanaPrefix(id: string | null): string {
  if (!id) return "";
  return id.startsWith("solana_") ? id.slice("solana_".length) : id;
}

function resolveCoinGeckoApiKey(
  configuredKey: Redacted.Redacted<string> | undefined,
): Redacted.Redacted<string> | undefined {
  if (configuredKey !== undefined) {
    const trimmed = Redacted.value(configuredKey).trim();
    if (trimmed.length > 0) {
      return Redacted.make(trimmed);
    }
  }
  return undefined;
}

function validateSolanaAddressParam(
  value: string,
  field: string,
): Effect.Effect<string, CoinGeckoValidationError> {
  const trimmed = value.trim();
  if (!isAddress(trimmed)) {
    return Effect.fail(
      new CoinGeckoValidationError({
        field,
        message: `Invalid Solana base58 address for ${field}`,
      }),
    );
  }
  return Effect.succeed(trimmed);
}

function parseTimestampSec(raw: string): number | null {
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric > 1e12 ? Math.floor(numeric / 1000) : Math.floor(numeric);
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export function parseMegafilterPools(payload: unknown): ReadonlyArray<MegafilterPool> {
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const root = payload as Record<string, unknown>;
  const dataList = Array.isArray(root.data) ? root.data : [];
  const includedList = Array.isArray(root.included) ? root.included : [];

  const includedTokens = new Map<
    string,
    {
      readonly address: string;
      readonly symbol: string | null;
      readonly name: string | null;
      readonly decimals: number | null;
    }
  >();

  for (const item of includedList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = asNonEmptyString(obj.id);
    const attrs =
      obj.attributes && typeof obj.attributes === "object"
        ? (obj.attributes as Record<string, unknown>)
        : null;
    if (!id || !attrs) continue;
    const addr = asNonEmptyString(attrs.address) ?? stripSolanaPrefix(id);
    includedTokens.set(id, {
      address: addr,
      symbol: asNonEmptyString(attrs.symbol),
      name: asNonEmptyString(attrs.name),
      decimals: asFiniteNumber(attrs.decimals),
    });
  }

  const pools: MegafilterPool[] = [];
  for (const item of dataList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = asNonEmptyString(obj.id) ?? "";
    const attrs =
      obj.attributes && typeof obj.attributes === "object"
        ? (obj.attributes as Record<string, unknown>)
        : {};
    const rels =
      obj.relationships && typeof obj.relationships === "object"
        ? (obj.relationships as Record<string, unknown>)
        : {};

    const relId = (key: string): string | null => {
      const node = rels[key];
      if (!node || typeof node !== "object") return null;
      const data = (node as Record<string, unknown>).data;
      if (!data || typeof data !== "object") return null;
      const rec = data as Record<string, unknown>;
      return asNonEmptyString(rec.id ?? rec.identifier);
    };

    const baseRelId = relId("base_token");
    const quoteRelId = relId("quote_token");
    const dexId = relId("dex");
    const baseMeta = baseRelId ? includedTokens.get(baseRelId) : undefined;
    const quoteMeta = quoteRelId ? includedTokens.get(quoteRelId) : undefined;
    const baseTokenMint = baseMeta?.address ?? stripSolanaPrefix(baseRelId);
    const poolAddress = asNonEmptyString(attrs.address) ?? stripSolanaPrefix(id);
    if (!baseTokenMint || !poolAddress) continue;

    const volumeUsd =
      attrs.volume_usd && typeof attrs.volume_usd === "object"
        ? (attrs.volume_usd as Record<string, unknown>)
        : {};
    const txns =
      attrs.transactions && typeof attrs.transactions === "object"
        ? (attrs.transactions as Record<string, unknown>)
        : {};
    const txns24 =
      txns.h24 && typeof txns.h24 === "object" ? (txns.h24 as Record<string, unknown>) : {};

    pools.push({
      id,
      poolAddress,
      name: asNonEmptyString(attrs.name) ?? poolAddress,
      dexId,
      baseTokenMint,
      baseTokenSymbol: baseMeta?.symbol ?? null,
      baseTokenName: baseMeta?.name ?? null,
      baseTokenDecimals: baseMeta?.decimals ?? null,
      quoteTokenMint: quoteMeta?.address ?? (quoteRelId ? stripSolanaPrefix(quoteRelId) : null),
      baseTokenPriceUsd: asFiniteNumber(attrs.base_token_price_usd ?? attrs.token_price_usd),
      reserveInUsd: asFiniteNumber(attrs.reserve_in_usd) ?? 0,
      volume24hUsd: asFiniteNumber(volumeUsd.h24) ?? 0,
      fdvUsd: asFiniteNumber(attrs.fdv_usd),
      marketCapUsd: asFiniteNumber(attrs.market_cap_usd),
      poolCreatedAt: asNonEmptyString(attrs.pool_created_at),
      buys24h: asFiniteNumber(txns24.buys),
      sells24h: asFiniteNumber(txns24.sells),
      buyers24h: asFiniteNumber(txns24.buyers),
      sellers24h: asFiniteNumber(txns24.sellers),
    });
  }

  return pools;
}

export function parseTokenTopTraders(payload: unknown): ReadonlyArray<TokenTopTrader> {
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const attrs =
    data.attributes && typeof data.attributes === "object"
      ? (data.attributes as Record<string, unknown>)
      : {};
  const rawTraders = Array.isArray(attrs.traders) ? attrs.traders : [];

  const traders: TokenTopTrader[] = [];
  for (const row of rawTraders) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const addr = asNonEmptyString(obj.address);
    if (!addr) continue;

    traders.push({
      address: addr,
      name: asNonEmptyString(obj.name),
      label: asNonEmptyString(obj.label),
      type: asNonEmptyString(obj.type),
      realizedPnlUsd: asFiniteNumber(obj.realized_pnl_usd) ?? 0,
      unrealizedPnlUsd: asFiniteNumber(obj.unrealized_pnl_usd) ?? 0,
      tokenBalance: asFiniteNumber(obj.token_balance) ?? 0,
      averageBuyPriceUsd: asFiniteNumber(obj.average_buy_price_usd),
      averageSellPriceUsd: asFiniteNumber(obj.average_sell_price_usd),
      totalBuyCount: Math.trunc(asFiniteNumber(obj.total_buy_count) ?? 0),
      totalSellCount: Math.trunc(asFiniteNumber(obj.total_sell_count) ?? 0),
      totalBuyTokenAmount: asFiniteNumber(obj.total_buy_token_amount) ?? 0,
      totalSellTokenAmount: asFiniteNumber(obj.total_sell_token_amount) ?? 0,
      totalBuyUsd: asFiniteNumber(obj.total_buy_usd) ?? 0,
      totalSellUsd: asFiniteNumber(obj.total_sell_usd) ?? 0,
      explorerUrl: asNonEmptyString(obj.explorer_url),
    });
  }

  return traders;
}

export function parseWalletPnl(walletAddress: string, payload: unknown): WalletPnlResult {
  const empty: WalletPnlResult = {
    walletAddress,
    totalRealizedPnlUsd: 0,
    totalUnrealizedPnlUsd: 0,
    totalTokens: 0,
    tokenStats: [],
  };
  if (!payload || typeof payload !== "object") {
    return empty;
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const attrs =
    data.attributes && typeof data.attributes === "object"
      ? (data.attributes as Record<string, unknown>)
      : {};
  const rawStats = Array.isArray(attrs.token_stats) ? attrs.token_stats : [];

  const tokenStats: WalletTokenPnlStat[] = [];
  for (const row of rawStats) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const addr = asNonEmptyString(obj.address);
    if (!addr) continue;

    tokenStats.push({
      network: asNonEmptyString(obj.network) ?? "solana",
      address: addr,
      name: asNonEmptyString(obj.name),
      symbol: asNonEmptyString(obj.symbol),
      decimals: asFiniteNumber(obj.decimals),
      realizedPnlUsd: asFiniteNumber(obj.realized_pnl_usd) ?? 0,
      unrealizedPnlUsd: asFiniteNumber(obj.unrealized_pnl_usd) ?? 0,
      averageBuyPriceUsd: asFiniteNumber(obj.average_buy_price_usd),
      averageSellPriceUsd: asFiniteNumber(obj.average_sell_price_usd),
      totalBuyCount: Math.trunc(asFiniteNumber(obj.total_buy_count) ?? 0),
      totalSellCount: Math.trunc(asFiniteNumber(obj.total_sell_count) ?? 0),
      totalBuyTokenAmount: asFiniteNumber(obj.total_buy_token_amount) ?? 0,
      totalSellTokenAmount: asFiniteNumber(obj.total_sell_token_amount) ?? 0,
      totalBuyUsd: asFiniteNumber(obj.total_buy_usd) ?? 0,
      totalSellUsd: asFiniteNumber(obj.total_sell_usd) ?? 0,
    });
  }

  return {
    walletAddress: asNonEmptyString(attrs.wallet_address) ?? walletAddress,
    totalRealizedPnlUsd: asFiniteNumber(attrs.total_realized_pnl_usd) ?? 0,
    totalUnrealizedPnlUsd: asFiniteNumber(attrs.total_unrealized_pnl_usd) ?? 0,
    totalTokens: Math.trunc(asFiniteNumber(attrs.total_tokens) ?? tokenStats.length),
    tokenStats,
  };
}

function parseTradesPayload(payload: unknown): OnchainTradesPage {
  if (!payload || typeof payload !== "object") {
    return { trades: [], nextCursor: null };
  }
  const root = payload as Record<string, unknown>;
  const dataList = Array.isArray(root.data) ? root.data : [];
  const meta =
    root.meta && typeof root.meta === "object" ? (root.meta as Record<string, unknown>) : {};
  const nextCursor = asNonEmptyString(meta.next_cursor);

  const trades: OnchainTradeRow[] = [];
  for (const item of dataList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const attrs =
      obj.attributes && typeof obj.attributes === "object"
        ? (obj.attributes as Record<string, unknown>)
        : obj;
    const txHash = asNonEmptyString(attrs.tx_hash);
    const txFromAddress = asNonEmptyString(attrs.tx_from_address);
    if (!txHash || !txFromAddress) continue;

    const rawKind = asNonEmptyString(attrs.kind)?.toLowerCase();
    const kind: "buy" | "sell" | "unknown" =
      rawKind === "buy" ? "buy" : rawKind === "sell" ? "sell" : "unknown";

    trades.push({
      id: asNonEmptyString(obj.id) ?? txHash,
      poolAddress: asNonEmptyString(attrs.pool_address),
      poolDex: asNonEmptyString(attrs.pool_dex),
      blockNumber: asFiniteNumber(attrs.block_number),
      blockTimestamp: asNonEmptyString(attrs.block_timestamp),
      txHash,
      txFromAddress,
      kind,
      fromTokenAddress: asNonEmptyString(attrs.from_token_address),
      toTokenAddress: asNonEmptyString(attrs.to_token_address),
      fromTokenAmount: asFiniteNumber(attrs.from_token_amount),
      toTokenAmount: asFiniteNumber(attrs.to_token_amount),
      priceFromInUsd: asFiniteNumber(attrs.price_from_in_usd),
      priceToInUsd: asFiniteNumber(attrs.price_to_in_usd),
      volumeInUsd: asFiniteNumber(attrs.volume_in_usd) ?? 0,
      isAnomalous: attrs.is_anomalous === true,
    });
  }

  return { trades, nextCursor };
}

export function parseWalletTrades(payload: unknown): OnchainTradesPage {
  return parseTradesPayload(payload);
}

export function parseTokenTrades(payload: unknown): OnchainTradesPage {
  return parseTradesPayload(payload);
}

export function parseWalletBalances(walletAddress: string, payload: unknown): WalletBalancesResult {
  const empty: WalletBalancesResult = {
    walletAddress,
    totalValueUsd: null,
    totalHoldings: 0,
    balances: [],
  };
  if (!payload || typeof payload !== "object") {
    return empty;
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const attrs =
    data.attributes && typeof data.attributes === "object"
      ? (data.attributes as Record<string, unknown>)
      : {};
  const rawList = Array.isArray(attrs.balances) ? attrs.balances : [];

  const balances: WalletBalanceRow[] = [];
  for (const row of rawList) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const rawAddress = asNonEmptyString(obj.address) ?? "";
    const tokenType = asNonEmptyString(obj.token_type) ?? "non_native";
    const isNative =
      tokenType === "native" ||
      rawAddress === COINGECKO_NATIVE_SOL_ADDRESS ||
      rawAddress === SOL_NATIVE_MINT;
    const mint = isNative ? SOL_NATIVE_MINT : rawAddress;
    const balanceUi = asFiniteNumber(obj.balance) ?? 0;
    if (!mint || balanceUi <= 0) continue;

    const rawPriceUsd = asFiniteNumber(obj.price_usd);
    const rawValueUsd = asFiniteNumber(obj.value_usd);
    const priceUsd =
      rawPriceUsd !== null && rawPriceUsd > 0
        ? rawPriceUsd
        : rawValueUsd !== null && rawValueUsd > 0 && balanceUi > 0
          ? rawValueUsd / balanceUi
          : null;
    const valueUsd =
      rawValueUsd !== null && rawValueUsd > 0
        ? rawValueUsd
        : priceUsd !== null && priceUsd > 0
          ? balanceUi * priceUsd
          : null;

    balances.push({
      rawAddress: rawAddress || COINGECKO_NATIVE_SOL_ADDRESS,
      mint,
      tokenType,
      isNative,
      symbol: asNonEmptyString(obj.symbol) ?? (isNative ? "SOL" : mint.slice(0, 6)),
      name: asNonEmptyString(obj.name),
      decimals: asFiniteNumber(obj.decimals),
      balanceRaw: asNonEmptyString(obj.balance_raw),
      balanceUi,
      priceUsd,
      valueUsd,
      h24PriceChangePercentage: asFiniteNumber(obj.h24_price_change_percentage),
      totalReserveInUsd: asFiniteNumber(obj.total_reserve_in_usd),
    });
  }

  return {
    walletAddress: asNonEmptyString(attrs.wallet_address) ?? walletAddress,
    totalValueUsd: asFiniteNumber(attrs.total_value_usd),
    totalHoldings: Math.trunc(asFiniteNumber(attrs.total_holdings) ?? balances.length),
    balances,
  };
}

export function parseTokenTopHolders(
  tokenAddress: string,
  payload: unknown,
): TokenTopHoldersResult {
  if (!payload || typeof payload !== "object") {
    return { tokenAddress, lastUpdatedAt: null, holders: [] };
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const attrs =
    data.attributes && typeof data.attributes === "object"
      ? (data.attributes as Record<string, unknown>)
      : {};
  const rawHolders = Array.isArray(attrs.holders) ? attrs.holders : [];

  const holders: TokenTopHolder[] = [];
  for (const row of rawHolders) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const addr = asNonEmptyString(obj.address);
    if (!addr) continue;

    holders.push({
      rank: Math.trunc(asFiniteNumber(obj.rank) ?? holders.length + 1),
      address: addr,
      label: asNonEmptyString(obj.label),
      amount: asFiniteNumber(obj.amount) ?? 0,
      percentage: asFiniteNumber(obj.percentage),
      valueUsd: asFiniteNumber(obj.value),
      averageBuyPriceUsd: asFiniteNumber(obj.average_buy_price_usd),
      totalBuyCount: asFiniteNumber(obj.total_buy_count),
      totalSellCount: asFiniteNumber(obj.total_sell_count),
      realizedPnlUsd: asFiniteNumber(obj.realized_pnl_usd),
      realizedPnlPercentage: asFiniteNumber(obj.realized_pnl_percentage),
      unrealizedPnlUsd: asFiniteNumber(obj.unrealized_pnl_usd),
      unrealizedPnlPercentage: asFiniteNumber(obj.unrealized_pnl_percentage),
      explorerUrl: asNonEmptyString(obj.explorer_url),
    });
  }

  return {
    tokenAddress,
    lastUpdatedAt: asNonEmptyString(attrs.last_updated_at),
    holders,
  };
}

export function parseTokensMulti(payload: unknown): ReadonlyArray<OnchainTokenMultiRow> {
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const root = payload as Record<string, unknown>;
  const dataList = Array.isArray(root.data) ? root.data : [];

  const rows: OnchainTokenMultiRow[] = [];
  for (const item of dataList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = asNonEmptyString(obj.id);
    const attrs =
      obj.attributes && typeof obj.attributes === "object"
        ? (obj.attributes as Record<string, unknown>)
        : {};
    const address = asNonEmptyString(attrs.address) ?? stripSolanaPrefix(id);
    if (!address) continue;

    const volumeUsd =
      attrs.volume_usd && typeof attrs.volume_usd === "object"
        ? (attrs.volume_usd as Record<string, unknown>)
        : {};

    const relationships =
      obj.relationships && typeof obj.relationships === "object"
        ? (obj.relationships as Record<string, unknown>)
        : {};
    const topPoolsRel =
      relationships.top_pools && typeof relationships.top_pools === "object"
        ? (relationships.top_pools as Record<string, unknown>)
        : {};
    const topPoolsData = Array.isArray(topPoolsRel.data) ? topPoolsRel.data : [];
    const firstPoolItem =
      topPoolsData[0] && typeof topPoolsData[0] === "object"
        ? (topPoolsData[0] as Record<string, unknown>)
        : null;
    const topPoolAddress = stripSolanaPrefix(asNonEmptyString(firstPoolItem?.id));

    rows.push({
      address,
      symbol: asNonEmptyString(attrs.symbol),
      name: asNonEmptyString(attrs.name),
      decimals: asFiniteNumber(attrs.decimals),
      priceUsd: asFiniteNumber(attrs.price_usd),
      fdvUsd: asFiniteNumber(attrs.fdv_usd),
      marketCapUsd: asFiniteNumber(attrs.market_cap_usd),
      volume24hUsd: asFiniteNumber(volumeUsd.h24 ?? attrs.volume_24h_usd),
      totalReserveInUsd: asFiniteNumber(attrs.total_reserve_in_usd),
      gtScore: asFiniteNumber(attrs.gt_score),
      imageUrl: asNonEmptyString(attrs.image_url),
      coingeckoCoinId: asNonEmptyString(attrs.coingecko_coin_id),
      topPoolAddress,
    });
  }

  return rows;
}

export function parseTokenInfo(tokenAddress: string, payload: unknown): OnchainTokenInfo {
  const empty: OnchainTokenInfo = {
    address: tokenAddress,
    symbol: null,
    name: null,
    decimals: null,
    imageUrl: null,
    coingeckoCoinId: null,
    gtScore: null,
    gtScoreDetails: null,
    websites: [],
    socials: {},
    description: null,
  };
  if (!payload || typeof payload !== "object") {
    return empty;
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const attrs =
    data.attributes && typeof data.attributes === "object"
      ? (data.attributes as Record<string, unknown>)
      : {};

  let gtScoreDetails: Record<string, number> | null = null;
  if (attrs.gt_score_details && typeof attrs.gt_score_details === "object") {
    const detailsObj: Record<string, number> = {};
    for (const [k, v] of Object.entries(attrs.gt_score_details as Record<string, unknown>)) {
      const n = asFiniteNumber(v);
      if (n !== null) {
        detailsObj[k] = n;
      }
    }
    if (Object.keys(detailsObj).length > 0) {
      gtScoreDetails = detailsObj;
    }
  }

  const websites = Array.isArray(attrs.websites)
    ? attrs.websites
        .map((w) => asNonEmptyString(w))
        .filter((w): w is string => w !== null)
    : [];

  const socials: Record<string, string> = {};
  const twitter = asNonEmptyString(attrs.twitter_handle);
  if (twitter) socials.twitter = twitter;
  const telegram = asNonEmptyString(attrs.telegram_handle);
  if (telegram) socials.telegram = telegram;
  const discord = asNonEmptyString(attrs.discord_url);
  if (discord) socials.discord = discord;
  if (attrs.socials && typeof attrs.socials === "object" && !Array.isArray(attrs.socials)) {
    for (const [k, v] of Object.entries(attrs.socials as Record<string, unknown>)) {
      const str = asNonEmptyString(v);
      if (str && !(k in socials)) {
        socials[k] = str;
      }
    }
  }

  return {
    address: asNonEmptyString(attrs.address) ?? tokenAddress,
    symbol: asNonEmptyString(attrs.symbol),
    name: asNonEmptyString(attrs.name),
    decimals: asFiniteNumber(attrs.decimals),
    imageUrl: asNonEmptyString(attrs.image_url),
    coingeckoCoinId: asNonEmptyString(attrs.coingecko_coin_id),
    gtScore: asFiniteNumber(attrs.gt_score),
    gtScoreDetails,
    websites,
    socials,
    description: asNonEmptyString(attrs.description),
  };
}

export function parsePoolOhlcv(payload: unknown): ReadonlyArray<OhlcvCandle> {
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const attrs =
    data.attributes && typeof data.attributes === "object"
      ? (data.attributes as Record<string, unknown>)
      : {};
  const rawList = Array.isArray(attrs.ohlcv_list) ? attrs.ohlcv_list : [];

  const candles: OhlcvCandle[] = [];
  for (const row of rawList) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const ts = asFiniteNumber(row[0]);
    const open = asFiniteNumber(row[1]);
    const high = asFiniteNumber(row[2]);
    const low = asFiniteNumber(row[3]);
    const close = asFiniteNumber(row[4]);
    const volume = asFiniteNumber(row[5]);
    if (
      ts === null ||
      open === null ||
      high === null ||
      low === null ||
      close === null ||
      volume === null
    ) {
      continue;
    }
    candles.push({
      ts: Math.trunc(ts),
      open,
      high,
      low,
      close,
      volume,
    });
  }

  candles.sort((a, b) => a.ts - b.ts);
  return candles;
}

export function parseWalletTransfers(
  payload: unknown,
  walletAddress?: string,
): WalletTransfersPage {
  if (!payload || typeof payload !== "object") {
    return { transfers: [], nextCursor: null };
  }
  const root = payload as Record<string, unknown>;
  const meta =
    root.meta && typeof root.meta === "object" ? (root.meta as Record<string, unknown>) : {};
  let nextCursor = asNonEmptyString(meta.next_cursor);

  let rawList: unknown[] = [];
  if (Array.isArray(root.data)) {
    rawList = root.data;
  } else if (root.data && typeof root.data === "object") {
    const dataObj = root.data as Record<string, unknown>;
    const attrs =
      dataObj.attributes && typeof dataObj.attributes === "object"
        ? (dataObj.attributes as Record<string, unknown>)
        : {};
    if (Array.isArray(attrs.transfers)) {
      rawList = attrs.transfers;
    }
    if (!nextCursor) {
      nextCursor = asNonEmptyString(attrs.next_cursor);
    }
  }

  const normalizedWallet = walletAddress?.trim() ?? null;
  const transfers: WalletTransferRow[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const attrs =
      obj.attributes && typeof obj.attributes === "object"
        ? (obj.attributes as Record<string, unknown>)
        : obj;
    const txHash =
      asNonEmptyString(attrs.tx_hash) ??
      asNonEmptyString(attrs.transaction_hash) ??
      asNonEmptyString(obj.id);
    if (!txHash) continue;

    const fromAddress =
      asNonEmptyString(attrs.from_address) ?? asNonEmptyString(attrs.from);
    const toAddress =
      asNonEmptyString(attrs.to_address) ?? asNonEmptyString(attrs.to);

    const rawDir = asNonEmptyString(attrs.direction)?.toLowerCase();
    let direction: "in" | "out" | "unknown";
    if (rawDir === "in" || rawDir === "receive" || rawDir === "received") {
      direction = "in";
    } else if (rawDir === "out" || rawDir === "send" || rawDir === "sent") {
      direction = "out";
    } else if (normalizedWallet !== null) {
      if (toAddress === normalizedWallet && fromAddress !== normalizedWallet) {
        direction = "in";
      } else if (fromAddress === normalizedWallet && toAddress !== normalizedWallet) {
        direction = "out";
      } else {
        direction = "unknown";
      }
    } else {
      direction = "unknown";
    }

    transfers.push({
      txHash,
      blockTimestamp:
        asNonEmptyString(attrs.block_timestamp) ?? asNonEmptyString(attrs.timestamp),
      fromAddress,
      toAddress,
      tokenAddress:
        asNonEmptyString(attrs.token_address) ?? asNonEmptyString(attrs.address),
      tokenSymbol:
        asNonEmptyString(attrs.token_symbol) ?? asNonEmptyString(attrs.symbol),
      amount:
        asFiniteNumber(attrs.amount) ?? asFiniteNumber(attrs.token_amount) ?? 0,
      valueUsd:
        asFiniteNumber(attrs.value_usd) ?? asFiniteNumber(attrs.usd_value),
      direction,
    });
  }

  return { transfers, nextCursor };
}

export function parseCoinsMarkets(payload: unknown): ReadonlyArray<CoinMarketRow> {
  if (!Array.isArray(payload)) {
    return [];
  }
  const rows: CoinMarketRow[] = [];
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = asNonEmptyString(obj.id);
    const symbol = asNonEmptyString(obj.symbol);
    const name = asNonEmptyString(obj.name);
    if (!id || !symbol || !name) continue;

    rows.push({
      id,
      symbol,
      name,
      image: asNonEmptyString(obj.image),
      currentPriceUsd: asFiniteNumber(obj.current_price),
      marketCapUsd: asFiniteNumber(obj.market_cap),
      totalVolumeUsd: asFiniteNumber(obj.total_volume),
      priceChangePct24h: asFiniteNumber(obj.price_change_percentage_24h),
      high24h: asFiniteNumber(obj.high_24h),
      low24h: asFiniteNumber(obj.low_24h),
    });
  }
  return rows;
}

export class CoinGeckoClient extends Context.Service<CoinGeckoClient, CoinGeckoClientShape>()(
  "@solaswarm/api/CoinGeckoClient",
) {
  static readonly layerFromHttpClient: Layer.Layer<
    CoinGeckoClient,
    never,
    AppConfig | HttpClient.HttpClient
  > = Layer.effect(
    CoinGeckoClient,
    Effect.gen(function* () {
      const cfg = yield* AppConfig;
      const httpClient = yield* HttpClient.HttpClient;
      const creditGateOpt = yield* Effect.serviceOption(CoinGeckoCreditGate);
      const creditGate: CoinGeckoCreditGateShape =
        creditGateOpt._tag === "Some"
          ? creditGateOpt.value
          : { consume: () => Effect.void };
      const resolvedKey = resolveCoinGeckoApiKey(cfg.coingeckoApiKey);
      const semaphore = yield* Semaphore.make(4);
      const nextAllowedAtRef = yield* Ref.make(0);
      const pendingBucketByKey = new Map<string, CoinGeckoCreditBucket>();
      const pendingMaxRetriesByKey = new Map<string, number>();

      const getJson = <T>(
        endpointPath: string,
        bucket: CoinGeckoCreditBucket = "global",
        maxRetries?: number,
      ): Effect.Effect<T, CoinGeckoError> =>
        Effect.gen(function* () {
          if (resolvedKey === undefined) {
            return yield* Effect.fail(
              new CoinGeckoConfigError({
                message: "CoinGecko Pro API key is not configured",
              }),
            );
          }

          yield* creditGate.consume(1, bucket);

          const url = `${COINGECKO_PRO_BASE_URL}${endpointPath}`;
          const apiKeyValue = Redacted.value(resolvedKey);
          const effectiveMaxRetries =
            maxRetries === undefined
              ? MAX_RETRIES
              : Math.min(MAX_RETRIES, Math.max(0, Math.trunc(maxRetries)));

          for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
            const response = yield* semaphore.withPermits(1)(
              Effect.gen(function* () {
                const now = Date.now();
                const waitMs = yield* Ref.modify(nextAllowedAtRef, (nextAllowedAt) => {
                  const delay = Math.max(0, nextAllowedAt - now);
                  const scheduled = Math.max(now, nextAllowedAt) + MIN_SPACING_MS;
                  return [delay, scheduled] as const;
                });
                if (waitMs > 0) {
                  yield* Effect.sleep(Duration.millis(waitMs));
                }

                const req = HttpClientRequest.get(url).pipe(
                  HttpClientRequest.acceptJson,
                  HttpClientRequest.setHeader("x-cg-pro-api-key", apiKeyValue),
                );

                const res = yield* httpClient.execute(req).pipe(
                  Effect.mapError(
                    (cause) =>
                      new CoinGeckoRequestError({
                        endpoint: endpointPath,
                        message: `CoinGecko HTTP transport failure on ${endpointPath}`,
                        cause,
                      }),
                  ),
                );

                const text = yield* res.text.pipe(
                  Effect.mapError(
                    (cause) =>
                      new CoinGeckoRequestError({
                        endpoint: endpointPath,
                        status: res.status,
                        message: `Failed to read CoinGecko response body on ${endpointPath}`,
                        cause,
                      }),
                  ),
                );

                return {
                  status: res.status,
                  retryAfter: res.headers["retry-after"],
                  text,
                };
              }),
            );

            if (response.status === 429 || response.status >= 500) {
              if (attempt >= effectiveMaxRetries) {
                if (response.status === 429) {
                  return yield* Effect.fail(
                    new CoinGeckoRateLimitError({
                      endpoint: endpointPath,
                      status: 429,
                      attempts: attempt + 1,
                      message: `CoinGecko rate-limited (HTTP 429) after ${attempt + 1} attempts`,
                    }),
                  );
                }
                return yield* Effect.fail(
                  new CoinGeckoRequestError({
                    endpoint: endpointPath,
                    status: response.status,
                    message: `CoinGecko upstream error (HTTP ${response.status}) on ${endpointPath}`,
                  }),
                );
              }
              const retryAfterSec =
                response.retryAfter !== undefined ? Number(response.retryAfter) : 0;
              const backoffMs = Math.max(
                Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 0,
                Math.min(12_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250),
              );
              yield* Effect.sleep(Duration.millis(backoffMs));
              continue;
            }

            if (response.status < 200 || response.status >= 300) {
              return yield* Effect.fail(
                new CoinGeckoRequestError({
                  endpoint: endpointPath,
                  status: response.status,
                  message: `CoinGecko HTTP ${response.status} on ${endpointPath}: ${response.text.slice(0, 240)}`,
                }),
              );
            }

            return yield* Effect.try({
              try: () => JSON.parse(response.text) as T,
              catch: (cause) =>
                new CoinGeckoRequestError({
                  endpoint: endpointPath,
                  status: response.status,
                  message: `Invalid JSON from CoinGecko on ${endpointPath}`,
                  cause,
                }),
            });
          }

          return yield* Effect.fail(
            new CoinGeckoRequestError({
              endpoint: endpointPath,
              message: `CoinGecko exhausted retries on ${endpointPath}`,
            }),
          );
        });

      const megafilterCache = yield* Cache.makeWith(
        (endpoint: string) => {
          const maxRetries = pendingMaxRetriesByKey.get(endpoint);
          pendingMaxRetriesByKey.delete(endpoint);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map(parseMegafilterPools),
          );
        },
        {
          capacity: 32,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const topTradersCache = yield* Cache.makeWith(
        (endpoint: string) => {
          const maxRetries = pendingMaxRetriesByKey.get(endpoint);
          pendingMaxRetriesByKey.delete(endpoint);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map(parseTokenTopTraders),
          );
        },
        {
          capacity: 128,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const walletPnlCache = yield* Cache.makeWith(
        (key: string) => {
          const idx = key.indexOf("|");
          const walletAddress = key.slice(0, idx);
          const endpoint = key.slice(idx + 1);
          const bucket = pendingBucketByKey.get(key) ?? "global";
          pendingBucketByKey.delete(key);
          const maxRetries = pendingMaxRetriesByKey.get(key);
          pendingMaxRetriesByKey.delete(key);
          return getJson<unknown>(endpoint, bucket, maxRetries).pipe(
            Effect.map((payload) => parseWalletPnl(walletAddress, payload)),
          );
        },
        {
          capacity: 256,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const walletBalancesCache = yield* Cache.makeWith(
        (key: string) => {
          const idx = key.indexOf("|");
          const walletAddress = key.slice(0, idx);
          const endpoint = key.slice(idx + 1);
          const bucket = pendingBucketByKey.get(key) ?? "global";
          pendingBucketByKey.delete(key);
          return getJson<unknown>(endpoint, bucket).pipe(
            Effect.map((payload) => parseWalletBalances(walletAddress, payload)),
          );
        },
        {
          capacity: 256,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(10)),
        },
      );

      const topHoldersCache = yield* Cache.makeWith(
        (key: string) => {
          const idx = key.indexOf("|");
          const tokenAddress = key.slice(0, idx);
          const endpoint = key.slice(idx + 1);
          const maxRetries = pendingMaxRetriesByKey.get(key);
          pendingMaxRetriesByKey.delete(key);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map((payload) => parseTokenTopHolders(tokenAddress, payload)),
          );
        },
        {
          capacity: 128,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const tokensMultiCache = yield* Cache.makeWith(
        (endpoint: string) => {
          const maxRetries = pendingMaxRetriesByKey.get(endpoint);
          pendingMaxRetriesByKey.delete(endpoint);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map(parseTokensMulti),
          );
        },
        {
          capacity: 128,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const tokenInfoCache = yield* Cache.makeWith(
        (key: string) => {
          const idx = key.indexOf("|");
          const tokenAddress = key.slice(0, idx);
          const endpoint = key.slice(idx + 1);
          return getJson<unknown>(endpoint).pipe(
            Effect.map((payload) => parseTokenInfo(tokenAddress, payload)),
          );
        },
        {
          capacity: 256,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(300)),
        },
      );

      const poolOhlcvCache = yield* Cache.makeWith(
        (endpoint: string) => {
          const maxRetries = pendingMaxRetriesByKey.get(endpoint);
          pendingMaxRetriesByKey.delete(endpoint);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map(parsePoolOhlcv),
          );
        },
        {
          capacity: 128,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const coinsMarketsCache = yield* Cache.makeWith(
        (endpoint: string) => {
          const maxRetries = pendingMaxRetriesByKey.get(endpoint);
          pendingMaxRetriesByKey.delete(endpoint);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map(parseCoinsMarkets),
          );
        },
        {
          capacity: 64,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const searchPoolsCache = yield* Cache.makeWith(
        (endpoint: string) => {
          const maxRetries = pendingMaxRetriesByKey.get(endpoint);
          pendingMaxRetriesByKey.delete(endpoint);
          return getJson<unknown>(endpoint, "global", maxRetries).pipe(
            Effect.map(parseMegafilterPools),
          );
        },
        {
          capacity: 128,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const getMegafilterPools: CoinGeckoClientShape["getMegafilterPools"] = (opts = {}) =>
        Effect.gen(function* () {
          const params = new URLSearchParams();
          params.set("networks", "solana");
          params.set("checks", opts.checks ?? "good_gt_score");
          if (opts.reserveInUsdMin !== undefined) {
            params.set("reserve_in_usd_min", String(opts.reserveInUsdMin));
          }
          if (opts.h24VolumeUsdMin !== undefined) {
            params.set("h24_volume_usd_min", String(opts.h24VolumeUsdMin));
          }
          params.set("sort", opts.sort ?? "h24_volume_usd_desc");
          params.set("include", opts.include ?? "base_token,quote_token,dex");
          params.set("page", String(Math.max(1, Math.trunc(opts.page ?? 1))));
          const cacheKey = `/onchain/pools/megafilter?${params.toString()}`;
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(cacheKey, opts.maxRetries);
            return yield* Cache.get(megafilterCache, cacheKey).pipe(
              Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(cacheKey))),
            );
          }
          return yield* Cache.get(megafilterCache, cacheKey);
        });

      const getTokenTopTraders: CoinGeckoClientShape["getTokenTopTraders"] = (
        tokenAddress,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const validToken = yield* validateSolanaAddressParam(tokenAddress, "tokenAddress");
          const tradersCount = Math.min(
            MAX_SOLANA_TOP_TRADERS,
            Math.max(1, Math.trunc(opts.traders ?? MAX_SOLANA_TOP_TRADERS)),
          );
          const params = new URLSearchParams();
          params.set("traders", String(tradersCount));
          params.set("sort", opts.sort ?? "realized_pnl_usd_desc");
          if (opts.includeAddressLabel ?? true) {
            params.set("include_address_label", "true");
          }
          const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(validToken)}/top_traders?${params.toString()}`;
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(endpoint, opts.maxRetries);
            return yield* Cache.get(topTradersCache, endpoint).pipe(
              Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(endpoint))),
            );
          }
          return yield* Cache.get(topTradersCache, endpoint);
        });

      const getWalletPnl: CoinGeckoClientShape["getWalletPnl"] = (walletAddress, opts = {}) =>
        Effect.gen(function* () {
          const validWallet = yield* validateSolanaAddressParam(walletAddress, "walletAddress");
          const params = new URLSearchParams();
          params.set("networks", "solana");
          params.set("sort", opts.sort ?? "realized_pnl_usd_desc");
          if (opts.page !== undefined) {
            params.set("page", String(Math.max(1, Math.trunc(opts.page))));
          }
          params.set(
            "per_page",
            String(Math.min(MAX_WALLET_PNL_PER_PAGE, Math.max(1, Math.trunc(opts.perPage ?? MAX_WALLET_PNL_PER_PAGE)))),
          );
          const endpoint = `/onchain/wallets/${encodeURIComponent(validWallet)}/pnl?${params.toString()}`;
          const cacheKey = `${validWallet}|${endpoint}`;
          const bucket = opts.bucket ?? "global";
          pendingBucketByKey.set(cacheKey, bucket);
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(cacheKey, opts.maxRetries);
          }
          return yield* Cache.get(walletPnlCache, cacheKey).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                pendingBucketByKey.delete(cacheKey);
                if (opts.maxRetries !== undefined) {
                  pendingMaxRetriesByKey.delete(cacheKey);
                }
              }),
            ),
          );
        });

      const getWalletTrades: CoinGeckoClientShape["getWalletTrades"] = (
        walletAddress,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const validWallet = yield* validateSolanaAddressParam(walletAddress, "walletAddress");
          if ((opts.from !== undefined) !== (opts.to !== undefined)) {
            return yield* Effect.fail(
              new CoinGeckoValidationError({
                field: "from/to",
                message: "Wallet trades from and to parameters must be supplied as a pair",
              }),
            );
          }
          let normalizedFromSec: number | null = null;
          let normalizedToSec: number | null = null;
          if (opts.from !== undefined && opts.to !== undefined) {
            const fromSec = parseTimestampSec(opts.from);
            const toSec = parseTimestampSec(opts.to);
            if (fromSec === null || toSec === null || toSec < fromSec) {
              return yield* Effect.fail(
                new CoinGeckoValidationError({
                  field: "from/to",
                  message: "Wallet trades from/to timestamps must form a valid ascending range",
                }),
              );
            }
            if (toSec - fromSec > MAX_WALLET_TRADES_WINDOW_SEC) {
              return yield* Effect.fail(
                new CoinGeckoValidationError({
                  field: "from/to",
                  message: "Wallet trades time window cannot exceed 30 days",
                }),
              );
            }
            normalizedFromSec = fromSec;
            normalizedToSec = toSec;
          }

          const params = new URLSearchParams();
          if (opts.token !== undefined) {
            const validToken = yield* validateSolanaAddressParam(opts.token, "token");
            params.set("token", validToken);
          }
          if (normalizedFromSec !== null && normalizedToSec !== null) {
            params.set("from", String(normalizedFromSec));
            params.set("to", String(normalizedToSec));
          }
          if (opts.includeAnomalous !== undefined) {
            params.set("include_anomalous", opts.includeAnomalous ? "true" : "false");
          }
          if (opts.cursor !== undefined && opts.cursor.trim().length > 0) {
            params.set("cursor", opts.cursor.trim());
          }
          if (opts.perPage !== undefined) {
            params.set("per_page", String(Math.min(100, Math.max(1, Math.trunc(opts.perPage)))));
          }
          const qs = params.toString();
          const endpoint = `/onchain/networks/solana/wallets/${encodeURIComponent(validWallet)}/trades${qs ? `?${qs}` : ""}`;
          return yield* getJson<unknown>(endpoint, opts.bucket ?? "global", opts.maxRetries).pipe(
            Effect.map(parseWalletTrades),
          );
        });

      const getWalletBalances: CoinGeckoClientShape["getWalletBalances"] = (
        walletAddress,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const validWallet = yield* validateSolanaAddressParam(walletAddress, "walletAddress");
          const params = new URLSearchParams();
          params.set("networks", "solana");
          if (opts.sort !== undefined) {
            params.set("sort", opts.sort);
          }
          if (opts.tokenType !== undefined) {
            params.set("token_type", opts.tokenType);
          }
          if (opts.valueUsdMin !== undefined) {
            params.set("value_usd_min", String(opts.valueUsdMin));
          }
          if (opts.reserveInUsdMin !== undefined) {
            params.set("reserve_in_usd_min", String(opts.reserveInUsdMin));
          }
          if (opts.page !== undefined) {
            params.set("page", String(Math.max(1, Math.trunc(opts.page))));
          }
          params.set("per_page", String(Math.min(100, Math.max(1, Math.trunc(opts.perPage ?? 100)))));
          const endpoint = `/onchain/wallets/${encodeURIComponent(validWallet)}/balances?${params.toString()}`;
          const cacheKey = `${validWallet}|${endpoint}`;
          const bucket = opts.bucket ?? "global";
          pendingBucketByKey.set(cacheKey, bucket);
          return yield* Cache.get(walletBalancesCache, cacheKey).pipe(
            Effect.ensuring(Effect.sync(() => pendingBucketByKey.delete(cacheKey))),
          );
        });

      const getTokenTrades: CoinGeckoClientShape["getTokenTrades"] = (tokenAddress, opts = {}) =>
        Effect.gen(function* () {
          const validToken = yield* validateSolanaAddressParam(tokenAddress, "tokenAddress");
          const params = new URLSearchParams();
          if (opts.tradeVolumeInUsdGreaterThan !== undefined) {
            params.set(
              "trade_volume_in_usd_greater_than",
              String(Math.max(0, opts.tradeVolumeInUsdGreaterThan)),
            );
          }
          if (opts.tradingPeriod !== undefined) {
            params.set("trading_period", opts.tradingPeriod);
          }
          if (opts.includeAnomalous !== undefined) {
            params.set("include_anomalous", opts.includeAnomalous ? "true" : "false");
          }
          if (opts.cursor !== undefined && opts.cursor.trim().length > 0) {
            params.set("cursor", opts.cursor.trim());
          }
          if (opts.perPage !== undefined) {
            params.set("per_page", String(Math.min(100, Math.max(1, Math.trunc(opts.perPage)))));
          }
          const qs = params.toString();
          const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(validToken)}/trades${qs ? `?${qs}` : ""}`;
          return yield* getJson<unknown>(endpoint, "global", opts.maxRetries).pipe(
            Effect.map(parseTokenTrades),
          );
        });

      const getTokenTopHolders: CoinGeckoClientShape["getTokenTopHolders"] = (
        tokenAddress,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const validToken = yield* validateSolanaAddressParam(tokenAddress, "tokenAddress");
          const holdersCount = Math.min(
            MAX_SOLANA_TOP_HOLDERS,
            Math.max(1, Math.trunc(opts.holders ?? MAX_SOLANA_TOP_HOLDERS)),
          );
          const params = new URLSearchParams();
          params.set("holders", String(holdersCount));
          params.set("include_pnl_details", opts.includePnlDetails === false ? "false" : "true");
          const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(validToken)}/top_holders?${params.toString()}`;
          const cacheKey = `${validToken}|${endpoint}`;
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(cacheKey, opts.maxRetries);
            return yield* Cache.get(topHoldersCache, cacheKey).pipe(
              Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(cacheKey))),
            );
          }
          return yield* Cache.get(topHoldersCache, cacheKey);
        });

      const getTokensMulti: CoinGeckoClientShape["getTokensMulti"] = (mints, opts = {}) =>
        Effect.gen(function* () {
          if (mints.length === 0) {
            return [];
          }
          const uniqueValid: string[] = [];
          const seen = new Set<string>();
          for (const mint of mints) {
            const valid = yield* validateSolanaAddressParam(mint, "mints");
            if (!seen.has(valid)) {
              seen.add(valid);
              uniqueValid.push(valid);
            }
          }

          const results: OnchainTokenMultiRow[] = [];
          for (let i = 0; i < uniqueValid.length; i += MAX_TOKENS_MULTI_BATCH) {
            const chunk = uniqueValid.slice(i, i + MAX_TOKENS_MULTI_BATCH);
            const encodedAddrs = chunk.map((addr) => encodeURIComponent(addr)).join(",");
            const endpoint = `/onchain/networks/solana/tokens/multi/${encodedAddrs}`;
            const batch =
              opts.maxRetries !== undefined
                ? yield* Effect.suspend(() => {
                    pendingMaxRetriesByKey.set(endpoint, opts.maxRetries!);
                    return Cache.get(tokensMultiCache, endpoint).pipe(
                      Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(endpoint))),
                    );
                  })
                : yield* Cache.get(tokensMultiCache, endpoint);
            results.push(...batch);
          }
          return results;
        });

      const getTokenInfo: CoinGeckoClientShape["getTokenInfo"] = (tokenAddress) =>
        Effect.gen(function* () {
          const validToken = yield* validateSolanaAddressParam(tokenAddress, "tokenAddress");
          const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(validToken)}/info`;
          return yield* Cache.get(tokenInfoCache, `${validToken}|${endpoint}`);
        });

      const getPoolOhlcv: CoinGeckoClientShape["getPoolOhlcv"] = (
        poolAddress,
        timeframe,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const validPool = yield* validateSolanaAddressParam(poolAddress, "poolAddress");
          if (timeframe !== "minute" && timeframe !== "hour" && timeframe !== "day") {
            return yield* Effect.fail(
              new CoinGeckoValidationError({
                field: "timeframe",
                message: `Invalid OHLCV timeframe: ${String(timeframe)}`,
              }),
            );
          }
          const params = new URLSearchParams();
          if (opts.aggregate !== undefined) {
            params.set("aggregate", String(Math.max(1, Math.trunc(opts.aggregate))));
          }
          if (opts.limit !== undefined) {
            params.set("limit", String(Math.min(1000, Math.max(1, Math.trunc(opts.limit)))));
          }
          const qs = params.toString();
          const endpoint = `/onchain/networks/solana/pools/${encodeURIComponent(validPool)}/ohlcv/${encodeURIComponent(timeframe)}${qs ? `?${qs}` : ""}`;
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(endpoint, opts.maxRetries);
            return yield* Cache.get(poolOhlcvCache, endpoint).pipe(
              Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(endpoint))),
            );
          }
          return yield* Cache.get(poolOhlcvCache, endpoint);
        });

      const getWalletTransfers: CoinGeckoClientShape["getWalletTransfers"] = (
        walletAddress,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const validWallet = yield* validateSolanaAddressParam(walletAddress, "walletAddress");
          const params = new URLSearchParams();
          params.set("networks", "solana");
          params.set("per_page", String(Math.min(100, Math.max(1, Math.trunc(opts.perPage ?? 50)))));
          const endpoint = `/onchain/wallets/${encodeURIComponent(validWallet)}/transfers?${params.toString()}`;
          return yield* getJson<unknown>(endpoint, opts.bucket ?? "global").pipe(
            Effect.map((payload) => parseWalletTransfers(payload, validWallet)),
          );
        });

      const getCoinsMarkets: CoinGeckoClientShape["getCoinsMarkets"] = (opts = {}) =>
        Effect.gen(function* () {
          const params = new URLSearchParams();
          params.set("vs_currency", "usd");
          if (opts.category !== undefined && opts.category.trim().length > 0) {
            params.set("category", opts.category.trim());
          }
          if (opts.ids !== undefined && opts.ids.length > 0) {
            const cleanIds = opts.ids.map((id) => id.trim()).filter((id) => id.length > 0);
            if (cleanIds.length > 0) {
              params.set("ids", cleanIds.join(","));
            }
          }
          params.set("per_page", String(Math.min(250, Math.max(1, Math.trunc(opts.perPage ?? 100)))));
          const endpoint = `/coins/markets?${params.toString()}`;
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(endpoint, opts.maxRetries);
            return yield* Cache.get(coinsMarketsCache, endpoint).pipe(
              Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(endpoint))),
            );
          }
          return yield* Cache.get(coinsMarketsCache, endpoint);
        });

      const searchPools: NonNullable<CoinGeckoClientShape["searchPools"]> = (query, opts = {}) =>
        Effect.gen(function* () {
          const cleaned = query.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
          if (cleaned.length === 0 || cleaned.length > 64) {
            return yield* Effect.fail(
              new CoinGeckoValidationError({
                field: "query",
                message: "Search query must be 1..64 characters",
              }),
            );
          }
          const params = new URLSearchParams();
          params.set("query", cleaned);
          params.set("network", opts.network ?? "solana");
          params.set("include", opts.include ?? "base_token,quote_token,dex");
          params.set("page", String(Math.max(1, Math.trunc(opts.page ?? 1))));
          const endpoint = `/onchain/search/pools?${params.toString()}`;
          if (opts.maxRetries !== undefined) {
            pendingMaxRetriesByKey.set(endpoint, opts.maxRetries);
            return yield* Cache.get(searchPoolsCache, endpoint).pipe(
              Effect.ensuring(Effect.sync(() => pendingMaxRetriesByKey.delete(endpoint))),
            );
          }
          return yield* Cache.get(searchPoolsCache, endpoint);
        });

      return CoinGeckoClient.of({
        getMegafilterPools,
        getTokenTopTraders,
        getWalletPnl,
        getWalletTrades,
        getWalletBalances,
        getTokenTrades,
        getTokenTopHolders,
        getTokensMulti,
        getTokenInfo,
        getPoolOhlcv,
        getWalletTransfers,
        getCoinsMarkets,
        searchPools,
      });
    }),
  );

  static readonly layer: Layer.Layer<CoinGeckoClient, never, AppConfig> =
    CoinGeckoClient.layerFromHttpClient.pipe(Layer.provide(FetchHttpClient.layer));
}
