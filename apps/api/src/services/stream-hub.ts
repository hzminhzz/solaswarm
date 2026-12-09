import { isAddress } from "@solana/kit";
import type {
  ApiEpistemicVerdict,
  LeaderboardWalletRow,
  StreamPriceTick,
  SwarmFormationRow,
  TapeTradeRow,
} from "../domain/contracts.ts";
import type { MegafilterPool, OnchainTradeRow } from "./coingecko.ts";

export const COINGECKO_WS_UPSTREAM_HTTP_URL = "https://stream.coingecko.com/v1";
export const STREAM_IDLE_CLOSE_MS = 60_000;
export const MAX_STREAM_CLIENTS = 100;
export const MAX_TRACKED_POOLS = 12;
export const MAX_TRACKED_TOKENS = 24;
export const MAX_RECENT_LIVE_TRADES = 50;
export const MAX_DEDUPE_TRADE_KEYS = 300;
export const MIN_PUBLIC_STREAM_TRADE_USD = 50;
export const MIN_PINNED_STREAM_TRADE_USD = 15;
export const LIVE_INGEST_FLUSH_MS = 3_000;
export const WATCHLIST_REFRESH_INTERVAL_MS = 60_000;

export const CG_CHANNEL_ONCHAIN_TRADE = "OnchainTrade";
export const CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE = "OnchainSimpleTokenPrice";

export interface StreamTrackedPoolMeta {
  readonly poolAddress: string;
  readonly tokenMint: string;
  readonly tokenSymbol: string;
  readonly tokenName: string | null;
  readonly dexId: string | null;
  readonly reserveInUsd: number;
  readonly baseTokenPriceUsd: number | null;
  readonly pinnedByClient?: boolean;
}

export interface ParsedCoinGeckoG2Trade {
  readonly kind: "g2_trade";
  readonly network: string;
  readonly poolAddress: string;
  readonly txHash: string;
  readonly txFromAddress: string;
  readonly blockNumber: number | null;
  readonly side: "buy" | "sell";
  readonly tokenAmount: number | null;
  readonly quoteTokenAmount: number | null;
  readonly volumeInUsd: number;
  readonly priceUsd: number | null;
  readonly tsMs: number;
}

export interface ParsedCoinGeckoG1Price {
  readonly kind: "g1_price";
  readonly network: string;
  readonly tokenMint: string;
  readonly priceUsd: number;
  readonly priceChangePct24h: number | null;
  readonly marketCapUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly reserveInUsd: number | null;
  readonly poolAddress: string | null;
  readonly tsMs: number;
}

export interface ParsedCoinGeckoControlFrame {
  readonly kind: "welcome" | "ping" | "confirm_subscription" | "disconnect" | "status" | "ignored";
  readonly channel?: string;
  readonly code?: number;
  readonly message?: string;
}

export type ParsedCoinGeckoWsFrame =
  | ParsedCoinGeckoG2Trade
  | ParsedCoinGeckoG1Price
  | ParsedCoinGeckoControlFrame;

export interface StreamSwarmUpdatePayload {
  readonly formationKey: string;
  readonly tokenMint: string;
  readonly symbol: string;
  readonly phase: SwarmFormationRow["phase"];
  readonly direction: SwarmFormationRow["direction"];
  readonly independentClusters: number;
  readonly requiredClusters: number;
  readonly currentPriceUsd: number | null;
  readonly updatedAt: string;
}

export type StreamServerMessage =
  | {
      readonly type: "hello";
      readonly connectedAt: string;
      readonly upstreamState: "connecting" | "connected" | "reconnecting" | "unavailable";
      readonly trackedPoolsCount: number;
      readonly trackedTokensCount: number;
      readonly recentTrades: ReadonlyArray<TapeTradeRow>;
      readonly latestPrices: ReadonlyArray<StreamPriceTick>;
    }
  | {
      readonly type: "status";
      readonly upstreamState: "connecting" | "connected" | "reconnecting" | "unavailable";
      readonly trackedPoolsCount: number;
      readonly trackedTokensCount: number;
      readonly connectedClients: number;
    }
  | {
      readonly type: "trade";
      readonly data: TapeTradeRow;
    }
  | {
      readonly type: "price";
      readonly data: StreamPriceTick;
    }
  | {
      readonly type: "swarm_update";
      readonly data: StreamSwarmUpdatePayload;
    }
  | {
      readonly type: "crucible_open";
      readonly data: {
        readonly count: number;
        readonly tokenMint: string;
        readonly symbol: string;
        readonly ts: number;
      };
    }
  | {
      readonly type: "pong";
      readonly ts: number;
    };

export type StreamClientCommand =
  | { readonly type: "ping" }
  | { readonly type: "subscribe"; readonly mint?: string; readonly poolAddress?: string };

function asFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim().length > 0) {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asNonEmptyString(val: unknown): string | null {
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
}

function normalizeEpochMs(raw: unknown): number {
  const num = asFiniteNumber(raw);
  if (num === null || num <= 0) return Date.now();
  return num >= 1e12 ? Math.trunc(num) : Math.trunc(num * 1000);
}

export function buildCoinGeckoSubscribeFrame(channel: string): string {
  return JSON.stringify({
    command: "subscribe",
    identifier: JSON.stringify({ channel }),
  });
}

export function buildCoinGeckoSetPoolsFrame(poolAddresses: ReadonlyArray<string>): string {
  const unique = [...new Set(poolAddresses.filter((p) => isAddress(p)))].slice(
    0,
    MAX_TRACKED_POOLS,
  );
  return JSON.stringify({
    command: "message",
    identifier: JSON.stringify({ channel: CG_CHANNEL_ONCHAIN_TRADE }),
    data: JSON.stringify({
      "network_id:pool_addresses": unique.map((pa) => `solana:${pa}`),
      action: "set_pools",
    }),
  });
}

export function buildCoinGeckoSetTokensFrame(tokenMints: ReadonlyArray<string>): string {
  const unique = [...new Set(tokenMints.filter((m) => isAddress(m)))].slice(
    0,
    MAX_TRACKED_TOKENS,
  );
  return JSON.stringify({
    command: "message",
    identifier: JSON.stringify({ channel: CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE }),
    data: JSON.stringify({
      "network_id:token_addresses": unique.map((ta) => `solana:${ta}`),
      action: "set_tokens",
    }),
  });
}

export function parseCoinGeckoWsFrame(rawText: string): ParsedCoinGeckoWsFrame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { kind: "ignored" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { kind: "ignored" };
  }
  const obj = parsed as Record<string, unknown>;

  const msgType = asNonEmptyString(obj.type);
  if (msgType === "welcome") {
    return { kind: "welcome" };
  }
  if (msgType === "ping") {
    return { kind: "ping" };
  }
  if (msgType === "disconnect") {
    return { kind: "disconnect", message: asNonEmptyString(obj.reason) ?? undefined };
  }
  if (msgType === "confirm_subscription") {
    let channel: string | undefined;
    const rawId = asNonEmptyString(obj.identifier);
    if (rawId) {
      try {
        const idObj = JSON.parse(rawId) as Record<string, unknown>;
        channel = asNonEmptyString(idObj.channel) ?? undefined;
      } catch {
        // Ignore malformed identifier JSON
      }
    }
    return { kind: "confirm_subscription", ...(channel ? { channel } : {}) };
  }

  // Handle wrapped ActionCable `message` envelope if present, or flat CoinGecko frame
  const payload =
    obj.message && typeof obj.message === "object" && !Array.isArray(obj.message)
      ? (obj.message as Record<string, unknown>)
      : obj;

  const channelCode = asNonEmptyString(payload.c);
  if (channelCode === "G2") {
    const network = asNonEmptyString(payload.n)?.toLowerCase() ?? "";
    const poolAddress = asNonEmptyString(payload.pa);
    const txHash = asNonEmptyString(payload.tx);
    const txFromAddress = asNonEmptyString(payload.txf);
    const rawSide = asNonEmptyString(payload.ty)?.toLowerCase();
    const volumeInUsd = asFiniteNumber(payload.vo);
    if (
      network !== "solana" ||
      !poolAddress ||
      !isAddress(poolAddress) ||
      !txHash ||
      !txFromAddress ||
      !isAddress(txFromAddress) ||
      (rawSide !== "b" && rawSide !== "s") ||
      volumeInUsd === null ||
      volumeInUsd <= 0
    ) {
      return { kind: "ignored" };
    }
    const priceUsd = asFiniteNumber(payload.pu);
    return {
      kind: "g2_trade",
      network,
      poolAddress,
      txHash,
      txFromAddress,
      blockNumber: asFiniteNumber(payload.bn),
      side: rawSide === "b" ? "buy" : "sell",
      tokenAmount: asFiniteNumber(payload.to),
      quoteTokenAmount: asFiniteNumber(payload.toq),
      volumeInUsd,
      priceUsd: priceUsd !== null && priceUsd > 0 ? priceUsd : null,
      tsMs: normalizeEpochMs(payload.t),
    };
  }

  if (channelCode === "G1") {
    const network = asNonEmptyString(payload.n)?.toLowerCase() ?? "";
    const tokenMint = asNonEmptyString(payload.ta);
    const priceUsd = asFiniteNumber(payload.p);
    if (
      network !== "solana" ||
      !tokenMint ||
      !isAddress(tokenMint) ||
      priceUsd === null ||
      priceUsd <= 0
    ) {
      return { kind: "ignored" };
    }
    const reserve = asFiniteNumber(payload.r) ?? asFiniteNumber(payload.tr);
    return {
      kind: "g1_price",
      network,
      tokenMint,
      priceUsd,
      priceChangePct24h: asFiniteNumber(payload.pp),
      marketCapUsd: asFiniteNumber(payload.m),
      volume24hUsd: asFiniteNumber(payload.v),
      reserveInUsd: reserve,
      poolAddress: asNonEmptyString(payload.pa),
      tsMs: normalizeEpochMs(payload.t),
    };
  }

  const code = asFiniteNumber(obj.code);
  if (code !== null) {
    return {
      kind: "status",
      code: Math.trunc(code),
      message: asNonEmptyString(obj.message) ?? undefined,
    };
  }

  return { kind: "ignored" };
}

export function parseStreamClientCommand(rawText: string): StreamClientCommand | null {
  if (rawText.length === 0 || rawText.length > 2048) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.type === "ping") {
    return { type: "ping" };
  }
  if (obj.type === "subscribe") {
    const rawMint = asNonEmptyString(obj.mint);
    const rawPool = asNonEmptyString(obj.poolAddress ?? obj.pool);
    const mint = rawMint && isAddress(rawMint) ? rawMint : undefined;
    const poolAddress = rawPool && isAddress(rawPool) ? rawPool : undefined;
    if (!mint && !poolAddress) return null;
    return {
      type: "subscribe",
      ...(mint ? { mint } : {}),
      ...(poolAddress ? { poolAddress } : {}),
    };
  }
  return null;
}

export function g2TradeToTapeRow(
  frame: ParsedCoinGeckoG2Trade,
  poolMeta: StreamTrackedPoolMeta,
  wallet: Pick<LeaderboardWalletRow, "tier" | "proven" | "epistemicVerdict"> | undefined,
): TapeTradeRow {
  const rawVerdict: ApiEpistemicVerdict | null = wallet?.epistemicVerdict ?? null;
  const verdict: ApiEpistemicVerdict | null =
    rawVerdict === "ACTIVE_VERIFIED" && wallet?.proven !== true ? "UNMEASURED" : rawVerdict;
  const isProven = verdict === "ACTIVE_VERIFIED" && wallet?.proven === true;
  return {
    id: `ws:${frame.txHash}:${frame.poolAddress}:${frame.side}`,
    txHash: frame.txHash,
    blockTimestamp: new Date(frame.tsMs).toISOString(),
    tokenMint: poolMeta.tokenMint,
    tokenSymbol: poolMeta.tokenSymbol,
    poolAddress: frame.poolAddress,
    poolDex: poolMeta.dexId,
    walletAddress: frame.txFromAddress,
    walletTier: wallet?.tier ?? null,
    walletProven: isProven,
    walletEpistemicVerdict: verdict,
    kind: frame.side,
    volumeInUsd: Math.round(frame.volumeInUsd * 100) / 100,
    priceUsd: frame.priceUsd ?? poolMeta.baseTokenPriceUsd,
    isAnomalous: false,
  };
}

export function g2TradeToOnchainTradeRow(
  frame: ParsedCoinGeckoG2Trade,
  poolMeta: StreamTrackedPoolMeta,
): OnchainTradeRow {
  return {
    id: `ws:${frame.txHash}:${frame.poolAddress}:${frame.side}`,
    poolAddress: frame.poolAddress,
    poolDex: poolMeta.dexId,
    blockNumber: frame.blockNumber,
    blockTimestamp: new Date(frame.tsMs).toISOString(),
    txHash: frame.txHash,
    txFromAddress: frame.txFromAddress,
    kind: frame.side,
    fromTokenAddress: frame.side === "sell" ? poolMeta.tokenMint : null,
    toTokenAddress: frame.side === "buy" ? poolMeta.tokenMint : null,
    fromTokenAmount: frame.side === "sell" ? frame.tokenAmount : frame.quoteTokenAmount,
    toTokenAmount: frame.side === "buy" ? frame.tokenAmount : frame.quoteTokenAmount,
    priceFromInUsd: frame.side === "sell" ? frame.priceUsd : null,
    priceToInUsd: frame.side === "buy" ? frame.priceUsd : null,
    volumeInUsd: frame.volumeInUsd,
    isAnomalous: false,
  };
}

export function trackedPoolToMegafilterPool(meta: StreamTrackedPoolMeta): MegafilterPool {
  return {
    id: `ws:${meta.poolAddress}`,
    poolAddress: meta.poolAddress,
    name: meta.tokenName ?? meta.tokenSymbol,
    dexId: meta.dexId,
    baseTokenMint: meta.tokenMint,
    baseTokenSymbol: meta.tokenSymbol,
    baseTokenName: meta.tokenName,
    baseTokenDecimals: null,
    quoteTokenMint: null,
    baseTokenPriceUsd: meta.baseTokenPriceUsd,
    reserveInUsd: meta.reserveInUsd,
    volume24hUsd: 0,
    fdvUsd: null,
    marketCapUsd: null,
    poolCreatedAt: null,
    buys24h: null,
    sells24h: null,
    buyers24h: null,
    sellers24h: null,
  };
}

export const DO_NEON_WATCHLIST_SQL =
  "SELECT wallet_address, origin, proven, epistemic_verdict, payload_json FROM wallets WHERE origin = 'live' AND ((epistemic_verdict = 'ACTIVE_VERIFIED' AND proven = TRUE) OR epistemic_verdict = 'PARTIAL_OFF_DEX') ORDER BY CASE WHEN epistemic_verdict = 'ACTIVE_VERIFIED' THEN 0 ELSE 1 END ASC, updated_at DESC LIMIT 250";

export function isWatchlistCrucibleOrSwarmVerdict(
  verdict: ApiEpistemicVerdict | null | undefined,
): verdict is "ACTIVE_VERIFIED" | "PARTIAL_OFF_DEX" {
  return verdict === "ACTIVE_VERIFIED" || verdict === "PARTIAL_OFF_DEX";
}

export function isEligibleWatchlistWallet(
  wallet: Pick<LeaderboardWalletRow, "epistemicVerdict" | "proven"> | undefined,
): wallet is Pick<LeaderboardWalletRow, "epistemicVerdict" | "proven"> {
  if (!wallet) return false;
  if (wallet.epistemicVerdict === "ACTIVE_VERIFIED") {
    return wallet.proven === true;
  }
  return wallet.epistemicVerdict === "PARTIAL_OFF_DEX";
}

function parseWatchlistPayload(raw: unknown): LeaderboardWalletRow | null {
  if (raw !== null && raw !== undefined && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as LeaderboardWalletRow;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as LeaderboardWalletRow;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function parseSqlBoolean(raw: unknown): boolean | null {
  if (raw === true || raw === "true" || raw === "t" || raw === 1 || raw === "1") return true;
  if (raw === false || raw === "false" || raw === "f" || raw === 0 || raw === "0") return false;
  return null;
}

export function parseNeonWatchlistRows(
  rows: ReadonlyArray<Record<string, unknown>>,
): Map<string, LeaderboardWalletRow> {
  const out = new Map<string, LeaderboardWalletRow>();
  for (const raw of rows) {
    const w = parseWatchlistPayload(raw.payload_json);
    const addr =
      typeof raw.wallet_address === "string" && raw.wallet_address.trim().length > 0
        ? raw.wallet_address.trim()
        : typeof w?.walletAddress === "string"
          ? w.walletAddress.trim()
          : "";
    if (!w || addr.length === 0) continue;

    const sqlOrigin = asNonEmptyString(raw.origin);
    const effectiveOrigin = sqlOrigin ?? w.origin ?? "seed";
    if (effectiveOrigin !== "live") continue;

    const sqlVerdict = asNonEmptyString(raw.epistemic_verdict);
    const verdict =
      sqlVerdict === "ACTIVE_VERIFIED" ||
      sqlVerdict === "PARTIAL_OFF_DEX" ||
      sqlVerdict === "UNMEASURED" ||
      sqlVerdict === "BOT_OR_ARB" ||
      sqlVerdict === "FAIL"
        ? sqlVerdict
        : w.epistemicVerdict;
    const sqlProven = parseSqlBoolean(raw.proven);
    const proven = sqlProven !== null ? sqlProven : w.proven === true;

    if (verdict === "ACTIVE_VERIFIED") {
      if (!proven) continue;
    } else if (verdict !== "PARTIAL_OFF_DEX") {
      continue;
    }

    out.set(addr, {
      ...w,
      walletAddress: addr,
      origin: "live",
      proven: verdict === "ACTIVE_VERIFIED",
      epistemicVerdict: verdict,
    });
  }
  return out;
}

export function filterDoFallbackWatchlistWallets(
  proven: ReadonlyArray<LeaderboardWalletRow>,
  rejected: ReadonlyArray<LeaderboardWalletRow>,
  liveCountHint: number,
): Map<string, LeaderboardWalletRow> {
  const out = new Map<string, LeaderboardWalletRow>();
  const allLbWallets = [...proven, ...rejected];
  const hasLiveLbWallets =
    liveCountHint > 0 || allLbWallets.some((w) => w.origin === "live");
  for (const w of allLbWallets) {
    if (hasLiveLbWallets && w.origin !== "live") continue;
    if (!isEligibleWatchlistWallet(w)) continue;
    out.set(w.walletAddress, w);
  }
  return out;
}

export function shouldBroadcastG2Trade(
  frame: ParsedCoinGeckoG2Trade,
  poolMeta: StreamTrackedPoolMeta,
  wallet: Pick<LeaderboardWalletRow, "epistemicVerdict" | "proven"> | undefined,
): boolean {
  if (isEligibleWatchlistWallet(wallet)) {
    return frame.volumeInUsd >= 10;
  }
  if (poolMeta.pinnedByClient) {
    return frame.volumeInUsd >= MIN_PINNED_STREAM_TRADE_USD;
  }
  return frame.volumeInUsd >= MIN_PUBLIC_STREAM_TRADE_USD;
}

export function isOriginAllowedForStream(
  originHeader: string | null,
  allowedOrigins: ReadonlyArray<string>,
): boolean {
  // Non-browser WebSocket clients (CLI, server agents) omit Origin header.
  if (!originHeader || originHeader.trim().length === 0) {
    return true;
  }
  const normalized = originHeader.trim();
  return allowedOrigins.includes(normalized);
}
