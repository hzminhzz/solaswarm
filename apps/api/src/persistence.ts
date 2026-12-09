import type {
  CopyGuardExecState,
  HorizonStatus,
  SwarmDirection,
  SwarmFormation,
  SwarmPhase,
} from "@solaswarm/swarm-machine";
import { Context, Data, Effect, Layer, Ref } from "effect";
import { AppConfig } from "./config.ts";
import seedSnapshotJson from "./data/solaswarm-seed.json" with { type: "json" };
import type {
  ApiEpistemicVerdict,
  CopyGuardVerdict,
  DataOrigin,
  LeaderboardWalletRow,
  PitCrucibleObservationRow,
  ProofWallRow,
} from "./domain/contracts.ts";
import type { NeonSqlClient, NeonSqlQuery } from "./neon-sql.ts";
import {
  CoinGeckoCreditGate,
  CoinGeckoRateLimitError,
  type CoinGeckoCreditBucket,
} from "./services/coingecko.ts";
import type { FirstFunderResult } from "./services/solana-rpc.ts";

export class PersistenceConstraintError extends Data.TaggedError("PersistenceConstraintError")<{
  readonly operation: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class CreditBudgetExceededError extends Data.TaggedError("CreditBudgetExceededError")<{
  readonly bucket: CoinGeckoCreditBucket;
  readonly used: number;
  readonly limit: number;
  readonly dayUtc: string;
  readonly message: string;
}> {}

export interface SqliteCursorLike {
  toArray(): Array<Record<string, unknown>>;
}

export interface SqliteStorageLike {
  exec(query: string, ...bindings: unknown[]): SqliteCursorLike;
}

export interface PersistedFormationRow {
  readonly formationKey: string;
  readonly tokenMint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly poolAddress: string;
  readonly dexId: string | null;
  readonly state: SwarmFormation;
  readonly seenWalletHashes: ReadonlyArray<number>;
  readonly seenClusterHashes: ReadonlyArray<number>;
  readonly walletAddresses: ReadonlyArray<string>;
  readonly currentPriceUsd: number | null;
  readonly copyGuardVerdict: CopyGuardVerdict;
  readonly updatedAt: string;
}

export interface CreditUsageSummary {
  readonly dayUtc: string;
  readonly globalUsed: number;
  readonly diagnoseUsed: number;
}

export interface CreditLimits {
  readonly globalLimit: number;
  readonly diagnoseLimit: number;
}

export interface KvSnapshotRecord<T> {
  readonly value: T;
  readonly fetchedAt: number;
  readonly expiresAt: number;
}

export interface PersistedWalletRecord {
  readonly wallet: LeaderboardWalletRow;
  readonly origin: DataOrigin;
  readonly discoveredAt: string;
  readonly updatedAt: string;
}

export const NEON_BOOTSTRAP_WALLET_LIMIT = 400;
export const NEON_BOOTSTRAP_FUNDER_LIMIT = 100;
export const COPYGUARD_EXEC_META_KEY = "copyguard_exec_state";

export const DEFAULT_SEED_WALLET_ADDRESSES: ReadonlyArray<string> = (() => {
  const raw = (
    seedSnapshotJson as { readonly wallets?: ReadonlyArray<{ readonly walletAddress?: unknown }> }
  ).wallets;
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const entry of raw) {
    if (typeof entry?.walletAddress === "string") {
      const trimmed = entry.walletAddress.trim();
      if (trimmed.length > 0) unique.add(trimmed);
    }
  }
  return [...unique];
})();

export interface WalletAggregateStats {
  readonly total: number;
  readonly liveTotal: number;
  readonly liveProven: number;
  readonly seedTotal: number;
  readonly seedProven: number;
  readonly provenTotal: number;
  readonly provenTierA: number;
  readonly provenTierB: number;
  readonly botsRejected: number;
  readonly insufficientSampleRejected: number;
  readonly negativePnlRejected: number;
  readonly byVerdict: Readonly<Record<ApiEpistemicVerdict, number>>;
  readonly hydratedCapped: boolean;
  readonly checkedBootstrapAddresses?: ReadonlyArray<string>;
}

export interface CopyGuardExecTransitionInput {
  readonly nextState: CopyGuardExecState;
  readonly auditDelta: number;
  readonly refusalDelta: number;
  readonly simDelta: number;
  readonly updatedAt?: string;
}

function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function normalizeVerdictForStats(raw: unknown, proven: boolean): ApiEpistemicVerdict {
  if (
    raw === "ACTIVE_VERIFIED" ||
    raw === "PARTIAL_OFF_DEX" ||
    raw === "UNMEASURED" ||
    raw === "BOT_OR_ARB" ||
    raw === "FAIL"
  ) {
    return raw === "ACTIVE_VERIFIED" && !proven ? "UNMEASURED" : raw;
  }
  return proven ? "ACTIVE_VERIFIED" : "UNMEASURED";
}

function isBotClassification(
  verdict: ApiEpistemicVerdict,
  isMarketMakerOrArb: boolean,
  leakArchetype: string,
): boolean {
  if (verdict === "ACTIVE_VERIFIED" || verdict === "PARTIAL_OFF_DEX") {
    return false;
  }
  return (
    verdict === "BOT_OR_ARB" ||
    isMarketMakerOrArb ||
    leakArchetype === "market_maker_or_arb_bot" ||
    leakArchetype === "mev_or_anomalous_flow"
  );
}

function makeEmptyWalletAggregateStats(hydratedCapped: boolean): WalletAggregateStats {
  return {
    total: 0,
    liveTotal: 0,
    liveProven: 0,
    seedTotal: 0,
    seedProven: 0,
    provenTotal: 0,
    provenTierA: 0,
    provenTierB: 0,
    botsRejected: 0,
    insufficientSampleRejected: 0,
    negativePnlRejected: 0,
    byVerdict: {
      ACTIVE_VERIFIED: 0,
      PARTIAL_OFF_DEX: 0,
      UNMEASURED: 0,
      BOT_OR_ARB: 0,
      FAIL: 0,
    },
    hydratedCapped,
  };
}

function applyStatsBucketDelta(
  stats: WalletAggregateStats,
  bucket: {
    readonly origin: DataOrigin;
    readonly verdict: ApiEpistemicVerdict;
    readonly proven: boolean;
    readonly tier: string;
    readonly isMarketMakerOrArb: boolean;
    readonly leakArchetype: string;
  },
  delta: number,
): WalletAggregateStats {
  const isProven = bucket.verdict === "ACTIVE_VERIFIED" && bucket.proven;
  const isBot =
    !isProven &&
    isBotClassification(bucket.verdict, bucket.isMarketMakerOrArb, bucket.leakArchetype);
  const isInsuff =
    !isProven &&
    !isBot &&
    (bucket.verdict === "PARTIAL_OFF_DEX" ||
      bucket.verdict === "UNMEASURED" ||
      bucket.leakArchetype === "insufficient_sample");
  const isNeg = !isProven && !isBot && !isInsuff;
  const clamp = (n: number) => Math.max(0, n);
  return {
    total: clamp(stats.total + delta),
    liveTotal: clamp(stats.liveTotal + (bucket.origin === "live" ? delta : 0)),
    liveProven: clamp(stats.liveProven + (bucket.origin === "live" && isProven ? delta : 0)),
    seedTotal: clamp(stats.seedTotal + (bucket.origin === "seed" ? delta : 0)),
    seedProven: clamp(stats.seedProven + (bucket.origin === "seed" && isProven ? delta : 0)),
    provenTotal: clamp(stats.provenTotal + (isProven ? delta : 0)),
    provenTierA: clamp(stats.provenTierA + (isProven && bucket.tier === "A" ? delta : 0)),
    provenTierB: clamp(stats.provenTierB + (isProven && bucket.tier === "B" ? delta : 0)),
    botsRejected: clamp(stats.botsRejected + (isBot ? delta : 0)),
    insufficientSampleRejected: clamp(stats.insufficientSampleRejected + (isInsuff ? delta : 0)),
    negativePnlRejected: clamp(stats.negativePnlRejected + (isNeg ? delta : 0)),
    byVerdict: {
      ...stats.byVerdict,
      [bucket.verdict]: clamp(stats.byVerdict[bucket.verdict] + delta),
    },
    hydratedCapped: stats.hydratedCapped,
    ...(stats.checkedBootstrapAddresses !== undefined
      ? { checkedBootstrapAddresses: stats.checkedBootstrapAddresses }
      : {}),
  };
}

function recordToStatsBucket(record: PersistedWalletRecord) {
  const w = record.wallet;
  const verdict = normalizeVerdictForStats(w.epistemicVerdict, Boolean(w.proven));
  const proven = verdict === "ACTIVE_VERIFIED" && Boolean(w.proven);
  return {
    origin: record.origin,
    verdict,
    proven,
    tier: w.tier ?? "C",
    isMarketMakerOrArb: Boolean(w.isMarketMakerOrArb),
    leakArchetype: w.leakArchetype ?? "",
  };
}

function computeWalletStatsFromRecords(
  records: Iterable<PersistedWalletRecord>,
  hydratedCapped: boolean,
): WalletAggregateStats {
  let acc = makeEmptyWalletAggregateStats(hydratedCapped);
  for (const record of records) {
    acc = applyStatsBucketDelta(acc, recordToStatsBucket(record), 1);
  }
  return acc;
}

function matchWalletRecordQuery(record: PersistedWalletRecord, qLower: string): boolean {
  const w = record.wallet;
  if (w.walletAddress.toLowerCase().includes(qLower)) return true;
  if (typeof w.label === "string" && w.label.toLowerCase().includes(qLower)) return true;
  if (
    typeof w.sourceTokenSymbol === "string" &&
    w.sourceTokenSymbol.toLowerCase().includes(qLower)
  ) {
    return true;
  }
  return false;
}

function sortWalletSearchMatches(
  records: ReadonlyArray<PersistedWalletRecord>,
  exactQuery: string,
  limit: number,
): ReadonlyArray<PersistedWalletRecord> {
  return [...records]
    .sort((a, b) => {
      const exactA = a.wallet.walletAddress === exactQuery ? 1 : 0;
      const exactB = b.wallet.walletAddress === exactQuery ? 1 : 0;
      if (exactB !== exactA) return exactB - exactA;
      const provA = a.wallet.proven ? 1 : 0;
      const provB = b.wallet.proven ? 1 : 0;
      if (provB !== provA) return provB - provA;
      if (b.wallet.skillScore !== a.wallet.skillScore) {
        return b.wallet.skillScore - a.wallet.skillScore;
      }
      if (b.wallet.realizedPnlUsd !== a.wallet.realizedPnlUsd) {
        return b.wallet.realizedPnlUsd - a.wallet.realizedPnlUsd;
      }
      return a.wallet.walletAddress.localeCompare(b.wallet.walletAddress);
    })
    .slice(0, limit);
}

function mergeMonotonicCopyGuardExecState(
  prev: Partial<CopyGuardExecState> | null | undefined,
  input: CopyGuardExecTransitionInput,
): CopyGuardExecState {
  const prevAudit =
    typeof prev?.auditCount === "number" && Number.isFinite(prev.auditCount) && prev.auditCount >= 0
      ? Math.trunc(prev.auditCount)
      : 0;
  const prevRefusal =
    typeof prev?.blockedRefusalCount === "number" &&
    Number.isFinite(prev.blockedRefusalCount) &&
    prev.blockedRefusalCount >= 0
      ? Math.trunc(prev.blockedRefusalCount)
      : 0;
  const prevSim =
    typeof prev?.simExecutionCount === "number" &&
    Number.isFinite(prev.simExecutionCount) &&
    prev.simExecutionCount >= 0
      ? Math.trunc(prev.simExecutionCount)
      : 0;

  return {
    verdict: input.nextState.verdict,
    sellBlocked: input.nextState.sellBlocked,
    lastSide: input.nextState.lastSide,
    lastSettlement: input.nextState.lastSettlement,
    platformFeeBps: input.nextState.platformFeeBps,
    feeAccountMatched: input.nextState.feeAccountMatched,
    canExecute: input.nextState.canExecute,
    txBuilt: input.nextState.txBuilt,
    auditCount: Math.max(
      prevAudit + Math.max(0, Math.trunc(input.auditDelta)),
      input.nextState.auditCount,
    ),
    b2bAuditCoingeckoCredits: 0,
    blockedRefusalCount: Math.max(
      prevRefusal + Math.max(0, Math.trunc(input.refusalDelta)),
      input.nextState.blockedRefusalCount,
    ),
    simExecutionCount: Math.max(
      prevSim + Math.max(0, Math.trunc(input.simDelta)),
      input.nextState.simExecutionCount,
    ),
  };
}

function parseNeonWalletRow(raw: Record<string, unknown>): PersistedWalletRecord | null {
  const parsedWallet = parseJsonObjectColumn<LeaderboardWalletRow>(raw.payload_json);
  if (!parsedWallet) return null;
  const address = asString(raw.wallet_address) || parsedWallet.walletAddress;
  if (!address) return null;
  const origin: DataOrigin = asString(raw.origin, "seed") === "live" ? "live" : "seed";
  return {
    wallet: { ...parsedWallet, walletAddress: address, origin },
    origin,
    discoveredAt: asString(raw.discovered_at),
    updatedAt: asString(raw.updated_at),
  };
}

export type TokenFlowBucket = "proven" | "bot";

export interface PersistedPitCrucibleRow extends PitCrucibleObservationRow {
  readonly h15mExitUsdcRaw: number | null;
  readonly h4hExitUsdcRaw: number | null;
  readonly h24hExitUsdcRaw: number | null;
  readonly clock: number;
}

export interface PitCrucibleTamperPatch {
  readonly t0RtImpactBps?: number;
  readonly t0RecordedAt?: number;
  readonly t0EntryOutRaw?: string;
  readonly h15mStatus?: HorizonStatus;
  readonly h15mTs?: number | null;
  readonly h15mExitUsdcRaw?: number | null;
  readonly h15mNetReturnBps?: number | null;
  readonly h4hStatus?: HorizonStatus;
  readonly h4hTs?: number | null;
  readonly h4hExitUsdcRaw?: number | null;
  readonly h4hNetReturnBps?: number | null;
  readonly h24hStatus?: HorizonStatus;
  readonly h24hTs?: number | null;
  readonly h24hExitUsdcRaw?: number | null;
  readonly h24hNetReturnBps?: number | null;
  readonly phase?: "Open" | "Complete";
  readonly clock?: number;
}

export interface PersistedTokenFlowRow {
  readonly flowId: string;
  readonly walletAddress: string;
  readonly tokenMint: string;
  readonly tokenSymbol: string;
  readonly kind: "buy" | "sell";
  readonly volumeUsd: number;
  readonly blockTs: number;
  readonly origin: DataOrigin;
  readonly recordedAt: string;
  readonly bucket?: TokenFlowBucket;
}

const MAX_PROVEN_TOKEN_FLOWS = 2500;
const MAX_BOT_TOKEN_FLOWS = 1000;
const DEFAULT_LIST_TOKEN_FLOWS_LIMIT = MAX_PROVEN_TOKEN_FLOWS + MAX_BOT_TOKEN_FLOWS;

function compareTokenFlowDesc(a: PersistedTokenFlowRow, b: PersistedTokenFlowRow): number {
  return b.blockTs - a.blockTs || (a.flowId < b.flowId ? 1 : a.flowId > b.flowId ? -1 : 0);
}

function upsertAndPruneFlowMap(
  prev: ReadonlyMap<string, PersistedTokenFlowRow>,
  rows: ReadonlyArray<PersistedTokenFlowRow>,
  bucket: TokenFlowBucket,
  limit: number,
): Map<string, PersistedTokenFlowRow> {
  const next = new Map(prev);
  for (const row of rows) {
    const existing = next.get(row.flowId);
    if (existing && existing.origin === "live" && row.origin === "seed") {
      continue;
    }
    next.set(row.flowId, {
      ...row,
      volumeUsd: Number.isFinite(row.volumeUsd) ? row.volumeUsd : 0,
      blockTs: Math.trunc(row.blockTs),
      bucket,
    });
  }
  if (next.size <= limit) {
    return next;
  }
  const sorted = [...next.values()].sort(compareTokenFlowDesc);
  const pruned = new Map<string, PersistedTokenFlowRow>();
  for (const item of sorted.slice(0, limit)) {
    pruned.set(item.flowId, item);
  }
  return pruned;
}

function mergeTokenFlowBuckets(
  provenRows: ReadonlyArray<PersistedTokenFlowRow>,
  botRows: ReadonlyArray<PersistedTokenFlowRow>,
  limit: number,
): ReadonlyArray<PersistedTokenFlowRow> {
  const merged = new Map<string, PersistedTokenFlowRow>();
  for (const row of provenRows) {
    merged.set(row.flowId, row.bucket === "proven" ? row : { ...row, bucket: "proven" });
  }
  for (const row of botRows) {
    if (!merged.has(row.flowId)) {
      merged.set(row.flowId, row.bucket === "bot" ? row : { ...row, bucket: "bot" });
    }
  }
  return [...merged.values()].sort(compareTokenFlowDesc).slice(0, limit);
}

function mapSqlTokenFlowRow(
  raw: Record<string, unknown>,
  bucket: TokenFlowBucket,
): PersistedTokenFlowRow {
  return {
    flowId: asString(raw.flow_id),
    walletAddress: asString(raw.wallet_address),
    tokenMint: asString(raw.token_mint),
    tokenSymbol: asString(raw.token_symbol),
    kind: asString(raw.kind, "buy") === "sell" ? "sell" : "buy",
    volumeUsd: asNumber(raw.volume_usd, 0),
    blockTs: Math.trunc(asNumber(raw.block_ts, 0)),
    origin: asString(raw.origin, "seed") === "live" ? "live" : "seed",
    recordedAt: asString(raw.recorded_at),
    bucket,
  };
}

export interface SwarmPersistenceShape {
  readonly listProofWall: () => Effect.Effect<ReadonlyArray<ProofWallRow>>;
  readonly insertProofWallEntry: (
    entry: Omit<ProofWallRow, "id" | "origin"> & { readonly origin?: DataOrigin },
  ) => Effect.Effect<ProofWallRow, PersistenceConstraintError>;
  readonly resolveProofWallEntry: (
    formationKey: string,
    update: {
      readonly phase: "Exhausted" | "Invalidated";
      readonly outcomeReturnBps: number;
      readonly resolvedAt: number;
    },
  ) => Effect.Effect<ProofWallRow, PersistenceConstraintError>;
  readonly attemptDeleteProofWallEntry: (
    formationKey: string,
  ) => Effect.Effect<void, PersistenceConstraintError>;
  readonly attemptTamperProofWallEntry: (
    formationKey: string,
    newEntryPriceMicroUsd: number,
  ) => Effect.Effect<void, PersistenceConstraintError>;
  readonly attemptTamperProofWallId: (
    formationKey: string,
    newId: number,
  ) => Effect.Effect<void, PersistenceConstraintError>;
  readonly saveFormation: (row: PersistedFormationRow) => Effect.Effect<void>;
  readonly listFormations: () => Effect.Effect<ReadonlyArray<PersistedFormationRow>>;
  readonly getKv: <T>(
    key: string,
    nowMs?: number,
  ) => Effect.Effect<KvSnapshotRecord<T> | null>;
  readonly setKv: (
    key: string,
    value: unknown,
    ttlMs: number,
    nowMs?: number,
  ) => Effect.Effect<void>;
  readonly getFunderCache: (walletAddress: string) => Effect.Effect<FirstFunderResult | null>;
  readonly setFunderCache: (result: FirstFunderResult) => Effect.Effect<void>;
  readonly consumeCredits: (
    credits: number,
    bucket: CoinGeckoCreditBucket,
    limits: CreditLimits,
    dayUtc?: string,
  ) => Effect.Effect<CreditUsageSummary, CreditBudgetExceededError>;
  readonly getCreditUsage: (dayUtc?: string) => Effect.Effect<CreditUsageSummary>;
  readonly upsertWallets: (rows: ReadonlyArray<PersistedWalletRecord>) => Effect.Effect<void>;
  readonly listWallets: () => Effect.Effect<ReadonlyArray<PersistedWalletRecord>>;
  readonly getWalletStats?: () => Effect.Effect<WalletAggregateStats | null>;
  readonly getWalletByAddress?: (
    walletAddress: string,
  ) => Effect.Effect<PersistedWalletRecord | null>;
  readonly getWalletsByAddresses?: (
    addresses: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyMap<string, PersistedWalletRecord>>;
  readonly searchWallets?: (
    query: string,
    limit?: number,
  ) => Effect.Effect<ReadonlyArray<PersistedWalletRecord>>;
  readonly getMeta: <T>(key: string) => Effect.Effect<T | null>;
  readonly setMeta: (key: string, value: unknown, updatedAt?: string) => Effect.Effect<void>;
  readonly refreshMeta?: <T>(key: string) => Effect.Effect<T | null>;
  readonly persistCopyGuardExecTransition?: (
    input: CopyGuardExecTransitionInput,
  ) => Effect.Effect<CopyGuardExecState>;
  readonly recordTokenFlows: (
    rows: ReadonlyArray<PersistedTokenFlowRow>,
    maxRows?: number,
  ) => Effect.Effect<void>;
  readonly listTokenFlows: (opts?: {
    readonly sinceTs?: number;
    readonly limit?: number;
  }) => Effect.Effect<ReadonlyArray<PersistedTokenFlowRow>>;
  readonly listPitCrucibleObservations: () => Effect.Effect<ReadonlyArray<PersistedPitCrucibleRow>>;
  readonly insertPitCrucibleObservation: (
    row: PersistedPitCrucibleRow,
  ) => Effect.Effect<PersistedPitCrucibleRow, PersistenceConstraintError>;
  readonly updatePitCrucibleObservation: (
    row: PersistedPitCrucibleRow,
  ) => Effect.Effect<PersistedPitCrucibleRow, PersistenceConstraintError>;
  readonly attemptDeletePitCrucibleObservation: (
    observationId: string,
  ) => Effect.Effect<void, PersistenceConstraintError>;
  readonly attemptTamperPitCrucibleObservation: (
    observationId: string,
    patch: PitCrucibleTamperPatch,
  ) => Effect.Effect<void, PersistenceConstraintError>;
}

function currentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function asNumber(value: unknown, fallback: number = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asString(value: unknown, fallback: string = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function deriveProofWallOrigin(formationKey: string): DataOrigin {
  return formationKey.startsWith("seed:") ? "seed" : "live";
}

function mapSqlProofWallRow(raw: Record<string, unknown>): ProofWallRow {
  const formationKey = asString(raw.formation_key);
  return {
    id: Math.trunc(asNumber(raw.id, 0)),
    formationKey,
    origin: deriveProofWallOrigin(formationKey),
    tokenMint: asString(raw.token_mint),
    symbol: asString(raw.symbol),
    direction: asString(raw.direction, "Accumulation") as SwarmDirection,
    entryPriceMicroUsd: Math.trunc(asNumber(raw.entry_price_micro_usd, 0)),
    currentPriceUsd: asNullableNumber(raw.current_price_usd),
    confirmedAt: Math.trunc(asNumber(raw.confirmed_at, 0)),
    signalHash: Math.trunc(asNumber(raw.signal_hash, 0)),
    independentClusters: Math.trunc(asNumber(raw.independent_clusters, 0)),
    poolReserveUsd: asNumber(raw.pool_reserve_usd, 0),
    roundTripImpactBps: Math.trunc(asNumber(raw.round_trip_impact_bps, 0)),
    phase: asString(raw.phase, "Confirmed") as SwarmPhase,
    outcomeRecorded: asNumber(raw.outcome_recorded, 0) !== 0,
    outcomeReturnBps: Math.trunc(asNumber(raw.outcome_return_bps, 0)),
    unrealizedReturnBps: asNullableNumber(raw.unrealized_return_bps),
    resolvedAt: asNullableNumber(raw.resolved_at),
  };
}

function mapSqlPitCrucibleRow(raw: Record<string, unknown>): PersistedPitCrucibleRow {
  const verdictRaw = asString(raw.epistemic_verdict, "ACTIVE_VERIFIED");
  const epistemicVerdict: "ACTIVE_VERIFIED" | "PARTIAL_OFF_DEX" =
    verdictRaw === "PARTIAL_OFF_DEX" ? "PARTIAL_OFF_DEX" : "ACTIVE_VERIFIED";
  const phase: "Open" | "Complete" = asString(raw.phase, "Open") === "Complete" ? "Complete" : "Open";
  const parseHorizon = (val: unknown): HorizonStatus => {
    const s = asString(val, "HPending");
    if (s === "HQuoted" || s === "HUnroutable" || s === "HMissed") return s;
    return "HPending";
  };
  const h15mStatus = parseHorizon(raw.h15m_status);
  const h4hStatus = parseHorizon(raw.h4h_status);
  const h24hStatus = parseHorizon(raw.h24h_status);

  return {
    observationId: asString(raw.observation_id),
    walletAddress: asString(raw.wallet_address),
    epistemicVerdict,
    tokenMint: asString(raw.token_mint),
    tokenSymbol: asString(raw.token_symbol),
    signalTs: Math.trunc(asNumber(raw.signal_ts, 0)),
    t0RecordedAt: Math.trunc(asNumber(raw.t0_recorded_at, 0)),
    t0EntryOutRaw: asString(raw.t0_entry_out_raw),
    t0RtImpactBps: Math.trunc(asNumber(raw.t0_rt_impact_bps, 0)),
    phase,
    h15mStatus,
    h15mTs: asNullableNumber(raw.h15m_ts),
    h15mExitUsdcRaw: asNullableNumber(raw.h15m_exit_usdc_raw),
    h15mNetReturnBps: asNullableNumber(raw.h15m_net_return_bps),
    h4hStatus,
    h4hTs: asNullableNumber(raw.h4h_ts),
    h4hExitUsdcRaw: asNullableNumber(raw.h4h_exit_usdc_raw),
    h4hNetReturnBps: asNullableNumber(raw.h4h_net_return_bps),
    h24hStatus,
    h24hTs: asNullableNumber(raw.h24h_ts),
    h24hExitUsdcRaw: asNullableNumber(raw.h24h_exit_usdc_raw),
    h24hNetReturnBps: asNullableNumber(raw.h24h_net_return_bps),
    clock: Math.trunc(asNumber(raw.clock, asNumber(raw.t0_recorded_at, 0))),
  };
}

function validatePitHorizonFields(
  label: string,
  t0RecordedAt: number,
  clock: number,
  minLag: number,
  maxLag: number,
  status: HorizonStatus,
  ts: number | null,
  exitUsdcRaw: number | null,
  netReturnBps: number | null,
): string | null {
  if (status === "HPending") {
    if (ts !== null || exitUsdcRaw !== null || netReturnBps !== null) {
      return `pit_crucible_observations ${label} pending horizon must have null ts/exit/return`;
    }
    return null;
  }
  if (ts === null || !Number.isFinite(ts) || ts > clock) {
    return `pit_crucible_observations ${label} horizon ts cannot be null or exceed clock`;
  }
  if (status === "HQuoted") {
    if (ts < t0RecordedAt + minLag || ts > t0RecordedAt + maxLag) {
      return `pit_crucible_observations ${label} HQuoted ts outside [${minLag}, ${maxLag}] lag window`;
    }
    if (exitUsdcRaw === null || exitUsdcRaw <= 0 || exitUsdcRaw > 2_000_000_000_000 || netReturnBps === null) {
      return `pit_crucible_observations ${label} HQuoted requires positive bounded exit_usdc_raw and net_return_bps`;
    }
    return null;
  }
  if (status === "HUnroutable") {
    if (ts < t0RecordedAt + minLag || ts > t0RecordedAt + maxLag) {
      return `pit_crucible_observations ${label} HUnroutable ts outside [${minLag}, ${maxLag}] lag window`;
    }
    if ((exitUsdcRaw !== null && exitUsdcRaw !== 0) || netReturnBps !== -10_000) {
      return `pit_crucible_observations ${label} HUnroutable requires zero/null exit and -10000 net_return_bps`;
    }
    return null;
  }
  // HMissed
  if (ts <= t0RecordedAt + maxLag) {
    return `pit_crucible_observations ${label} HMissed ts must exceed maxLag (${maxLag})`;
  }
  if (exitUsdcRaw !== null && exitUsdcRaw !== 0) {
    return `pit_crucible_observations ${label} HMissed cannot carry non-zero exit_usdc_raw`;
  }
  return null;
}

function validatePitCrucibleInsert(row: PersistedPitCrucibleRow): string | null {
  if (!row.observationId || row.observationId.trim().length === 0) {
    return "observation_id must be non-empty";
  }
  if (row.epistemicVerdict !== "ACTIVE_VERIFIED" && row.epistemicVerdict !== "PARTIAL_OFF_DEX") {
    return `invalid epistemic_verdict: ${String(row.epistemicVerdict)}`;
  }
  if (row.signalTs <= 0 || row.t0RecordedAt < row.signalTs) {
    return "t0_recorded_at cannot precede signal_ts";
  }
  if (!row.t0EntryOutRaw || row.t0EntryOutRaw.trim().length === 0) {
    return "t0_entry_out_raw must be non-empty";
  }
  if (row.t0RtImpactBps < 0 || row.t0RtImpactBps > 10000) {
    return "t0_rt_impact_bps must be in 0..10000";
  }
  if (row.clock < row.t0RecordedAt) {
    return "clock cannot precede t0_recorded_at";
  }
  if (
    (row.phase === "Complete" && row.h24hStatus === "HPending") ||
    (row.phase === "Open" && row.h24hStatus !== "HPending")
  ) {
    return "pit_crucible_observations phase must match h24h_status completion";
  }
  const h15mErr = validatePitHorizonFields(
    "h15m",
    row.t0RecordedAt,
    row.clock,
    900,
    3600,
    row.h15mStatus,
    row.h15mTs,
    row.h15mExitUsdcRaw,
    row.h15mNetReturnBps,
  );
  if (h15mErr !== null) return h15mErr;
  const h4hErr = validatePitHorizonFields(
    "h4h",
    row.t0RecordedAt,
    row.clock,
    14400,
    21600,
    row.h4hStatus,
    row.h4hTs,
    row.h4hExitUsdcRaw,
    row.h4hNetReturnBps,
  );
  if (h4hErr !== null) return h4hErr;
  const h24hErr = validatePitHorizonFields(
    "h24h",
    row.t0RecordedAt,
    row.clock,
    86400,
    100800,
    row.h24hStatus,
    row.h24hTs,
    row.h24hExitUsdcRaw,
    row.h24hNetReturnBps,
  );
  if (h24hErr !== null) return h24hErr;
  return null;
}

function validatePitCrucibleUpdate(
  oldRow: PersistedPitCrucibleRow,
  newRow: PersistedPitCrucibleRow,
): string | null {
  if (oldRow.phase === "Complete") {
    return "pit_crucible_observations is immutable once Complete";
  }
  if (
    oldRow.observationId !== newRow.observationId ||
    oldRow.walletAddress !== newRow.walletAddress ||
    oldRow.epistemicVerdict !== newRow.epistemicVerdict ||
    oldRow.tokenMint !== newRow.tokenMint ||
    oldRow.tokenSymbol !== newRow.tokenSymbol ||
    oldRow.signalTs !== newRow.signalTs ||
    oldRow.t0RecordedAt !== newRow.t0RecordedAt ||
    oldRow.t0EntryOutRaw !== newRow.t0EntryOutRaw ||
    oldRow.t0RtImpactBps !== newRow.t0RtImpactBps
  ) {
    return "pit_crucible_observations is write-once: t+0 fields cannot be modified";
  }
  if (newRow.clock < oldRow.clock) {
    return "pit_crucible_observations clock must be monotonic";
  }
  if (oldRow.h15mStatus === "HPending" && newRow.h15mStatus !== "HPending" && oldRow.h4hStatus !== "HPending") {
    return "pit_crucible_observations cannot backdate h15m after h4h is resolved";
  }
  if (
    oldRow.h15mStatus !== "HPending" &&
    (newRow.h15mStatus !== oldRow.h15mStatus ||
      newRow.h15mTs !== oldRow.h15mTs ||
      newRow.h15mExitUsdcRaw !== oldRow.h15mExitUsdcRaw ||
      newRow.h15mNetReturnBps !== oldRow.h15mNetReturnBps)
  ) {
    return "pit_crucible_observations h15m horizon is write-once";
  }
  if (
    oldRow.h4hStatus !== "HPending" &&
    (newRow.h4hStatus !== oldRow.h4hStatus ||
      newRow.h4hTs !== oldRow.h4hTs ||
      newRow.h4hExitUsdcRaw !== oldRow.h4hExitUsdcRaw ||
      newRow.h4hNetReturnBps !== oldRow.h4hNetReturnBps)
  ) {
    return "pit_crucible_observations h4h horizon is write-once";
  }
  if (
    oldRow.h24hStatus !== "HPending" &&
    (newRow.h24hStatus !== oldRow.h24hStatus ||
      newRow.h24hTs !== oldRow.h24hTs ||
      newRow.h24hExitUsdcRaw !== oldRow.h24hExitUsdcRaw ||
      newRow.h24hNetReturnBps !== oldRow.h24hNetReturnBps)
  ) {
    return "pit_crucible_observations h24h horizon is write-once";
  }
  const h15mErr = validatePitHorizonFields(
    "h15m",
    oldRow.t0RecordedAt,
    newRow.clock,
    900,
    3600,
    newRow.h15mStatus,
    newRow.h15mTs,
    newRow.h15mExitUsdcRaw,
    newRow.h15mNetReturnBps,
  );
  if (h15mErr !== null) return h15mErr;
  const h4hErr = validatePitHorizonFields(
    "h4h",
    oldRow.t0RecordedAt,
    newRow.clock,
    14400,
    21600,
    newRow.h4hStatus,
    newRow.h4hTs,
    newRow.h4hExitUsdcRaw,
    newRow.h4hNetReturnBps,
  );
  if (h4hErr !== null) return h4hErr;
  const h24hErr = validatePitHorizonFields(
    "h24h",
    oldRow.t0RecordedAt,
    newRow.clock,
    86400,
    100800,
    newRow.h24hStatus,
    newRow.h24hTs,
    newRow.h24hExitUsdcRaw,
    newRow.h24hNetReturnBps,
  );
  if (h24hErr !== null) return h24hErr;
  if (
    (newRow.h15mTs !== null && newRow.h4hTs !== null && newRow.h4hTs < newRow.h15mTs) ||
    (newRow.h4hTs !== null && newRow.h24hTs !== null && newRow.h24hTs < newRow.h4hTs) ||
    (newRow.h15mTs !== null && newRow.h24hTs !== null && newRow.h24hTs < newRow.h15mTs)
  ) {
    return "pit_crucible_observations horizon timestamps must be non-decreasing";
  }
  if (
    (newRow.phase === "Complete" && newRow.h24hStatus === "HPending") ||
    (newRow.phase === "Open" && newRow.h24hStatus !== "HPending")
  ) {
    return "pit_crucible_observations phase must match h24h_status completion";
  }
  return null;
}

function comparePitCrucibleDesc(a: PersistedPitCrucibleRow, b: PersistedPitCrucibleRow): number {
  return b.t0RecordedAt - a.t0RecordedAt || a.observationId.localeCompare(b.observationId);
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function bootstrapSqliteSchema(sql: SqliteStorageLike): void {
  sql.exec(
    `CREATE TABLE IF NOT EXISTS proof_wall_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      formation_key TEXT NOT NULL UNIQUE,
      token_mint TEXT NOT NULL,
      symbol TEXT NOT NULL,
      direction TEXT NOT NULL,
      entry_price_micro_usd INTEGER NOT NULL CHECK (entry_price_micro_usd >= 1),
      current_price_usd REAL,
      confirmed_at INTEGER NOT NULL,
      signal_hash INTEGER NOT NULL,
      independent_clusters INTEGER NOT NULL CHECK (independent_clusters >= 3),
      pool_reserve_usd REAL NOT NULL CHECK (pool_reserve_usd >= 50000),
      round_trip_impact_bps INTEGER NOT NULL CHECK (round_trip_impact_bps >= 0 AND round_trip_impact_bps <= 250),
      phase TEXT NOT NULL CHECK (phase IN ('Confirmed','Exhausted','Invalidated')),
      outcome_recorded INTEGER NOT NULL DEFAULT 0 CHECK (outcome_recorded IN (0, 1)),
      outcome_return_bps INTEGER NOT NULL DEFAULT 0 CHECK (outcome_return_bps >= -10000 AND outcome_return_bps <= 1000000),
      unrealized_return_bps INTEGER,
      resolved_at INTEGER
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS swarm_formations (
      formation_key TEXT PRIMARY KEY,
      token_mint TEXT NOT NULL,
      symbol TEXT NOT NULL,
      name TEXT,
      pool_address TEXT NOT NULL,
      dex_id TEXT,
      state_json TEXT NOT NULL,
      seen_wallet_hashes_json TEXT NOT NULL,
      seen_cluster_hashes_json TEXT NOT NULL,
      wallet_addresses_json TEXT NOT NULL,
      current_price_usd REAL,
      copy_guard_verdict TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS kv_snapshots (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS wallet_funder_cache (
      wallet_address TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS coingecko_credit_budget (
      day_utc TEXT PRIMARY KEY,
      global_used INTEGER NOT NULL DEFAULT 0,
      diagnose_used INTEGER NOT NULL DEFAULT 0
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS wallets (
      wallet_address TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      origin TEXT NOT NULL CHECK (origin IN ('live', 'seed')),
      proven INTEGER NOT NULL CHECK (proven IN (0, 1)),
      skill_score REAL NOT NULL DEFAULT 0,
      epistemic_verdict TEXT NOT NULL DEFAULT 'UNMEASURED',
      ledger_coverage_bps INTEGER NOT NULL DEFAULT 0,
      top1_concentration_bps INTEGER NOT NULL DEFAULT 0,
      recent_closed_lots_14d INTEGER NOT NULL DEFAULT 0,
      held_bag_drawdown_bps INTEGER,
      discovered_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  const existingWalletCols = new Set(
    sql
      .exec("SELECT name FROM pragma_table_info('wallets')")
      .toArray()
      .map((r) => asString(r.name)),
  );
  const walletColumnMigrations: ReadonlyArray<readonly [string, string]> = [
    ["epistemic_verdict", "ALTER TABLE wallets ADD COLUMN epistemic_verdict TEXT NOT NULL DEFAULT 'UNMEASURED'"],
    ["ledger_coverage_bps", "ALTER TABLE wallets ADD COLUMN ledger_coverage_bps INTEGER NOT NULL DEFAULT 0"],
    ["top1_concentration_bps", "ALTER TABLE wallets ADD COLUMN top1_concentration_bps INTEGER NOT NULL DEFAULT 0"],
    ["recent_closed_lots_14d", "ALTER TABLE wallets ADD COLUMN recent_closed_lots_14d INTEGER NOT NULL DEFAULT 0"],
    ["held_bag_drawdown_bps", "ALTER TABLE wallets ADD COLUMN held_bag_drawdown_bps INTEGER"],
  ];
  for (const [colName, ddl] of walletColumnMigrations) {
    if (!existingWalletCols.has(colName)) {
      sql.exec(ddl);
    }
  }

  sql.exec(
    `CREATE TABLE IF NOT EXISTS pit_crucible_observations (
      observation_id TEXT PRIMARY KEY,
      wallet_address TEXT NOT NULL,
      epistemic_verdict TEXT NOT NULL CHECK (epistemic_verdict IN ('ACTIVE_VERIFIED', 'PARTIAL_OFF_DEX')),
      token_mint TEXT NOT NULL,
      token_symbol TEXT NOT NULL,
      signal_ts INTEGER NOT NULL CHECK (signal_ts > 0),
      t0_recorded_at INTEGER NOT NULL CHECK (t0_recorded_at >= signal_ts),
      t0_entry_out_raw TEXT NOT NULL CHECK (length(t0_entry_out_raw) > 0),
      t0_rt_impact_bps INTEGER NOT NULL CHECK (t0_rt_impact_bps >= 0 AND t0_rt_impact_bps <= 10000),
      phase TEXT NOT NULL DEFAULT 'Open' CHECK (phase IN ('Open', 'Complete')),
      h15m_status TEXT NOT NULL DEFAULT 'HPending' CHECK (h15m_status IN ('HPending', 'HQuoted', 'HUnroutable', 'HMissed')),
      h15m_ts INTEGER,
      h15m_exit_usdc_raw INTEGER,
      h15m_net_return_bps INTEGER,
      h4h_status TEXT NOT NULL DEFAULT 'HPending' CHECK (h4h_status IN ('HPending', 'HQuoted', 'HUnroutable', 'HMissed')),
      h4h_ts INTEGER,
      h4h_exit_usdc_raw INTEGER,
      h4h_net_return_bps INTEGER,
      h24h_status TEXT NOT NULL DEFAULT 'HPending' CHECK (h24h_status IN ('HPending', 'HQuoted', 'HUnroutable', 'HMissed')),
      h24h_ts INTEGER,
      h24h_exit_usdc_raw INTEGER,
      h24h_net_return_bps INTEGER,
      clock INTEGER NOT NULL CHECK (clock >= t0_recorded_at),
      CHECK ((phase = 'Complete' AND h24h_status != 'HPending') OR (phase = 'Open' AND h24h_status = 'HPending')),
      CHECK (
        (h15m_status = 'HPending' AND h15m_ts IS NULL AND h15m_exit_usdc_raw IS NULL AND h15m_net_return_bps IS NULL) OR
        (h15m_status = 'HQuoted' AND h15m_ts IS NOT NULL AND h15m_ts >= t0_recorded_at + 900 AND h15m_ts <= t0_recorded_at + 3600 AND h15m_ts <= clock AND h15m_exit_usdc_raw > 0 AND h15m_exit_usdc_raw <= 2000000000000 AND h15m_net_return_bps IS NOT NULL) OR
        (h15m_status = 'HUnroutable' AND h15m_ts IS NOT NULL AND h15m_ts >= t0_recorded_at + 900 AND h15m_ts <= t0_recorded_at + 3600 AND h15m_ts <= clock AND (h15m_exit_usdc_raw IS NULL OR h15m_exit_usdc_raw = 0) AND h15m_net_return_bps = -10000) OR
        (h15m_status = 'HMissed' AND h15m_ts IS NOT NULL AND h15m_ts > t0_recorded_at + 3600 AND h15m_ts <= clock AND (h15m_exit_usdc_raw IS NULL OR h15m_exit_usdc_raw = 0))
      ),
      CHECK (
        (h4h_status = 'HPending' AND h4h_ts IS NULL AND h4h_exit_usdc_raw IS NULL AND h4h_net_return_bps IS NULL) OR
        (h4h_status = 'HQuoted' AND h4h_ts IS NOT NULL AND h4h_ts >= t0_recorded_at + 14400 AND h4h_ts <= t0_recorded_at + 21600 AND h4h_ts <= clock AND h4h_exit_usdc_raw > 0 AND h4h_exit_usdc_raw <= 2000000000000 AND h4h_net_return_bps IS NOT NULL) OR
        (h4h_status = 'HUnroutable' AND h4h_ts IS NOT NULL AND h4h_ts >= t0_recorded_at + 14400 AND h4h_ts <= t0_recorded_at + 21600 AND h4h_ts <= clock AND (h4h_exit_usdc_raw IS NULL OR h4h_exit_usdc_raw = 0) AND h4h_net_return_bps = -10000) OR
        (h4h_status = 'HMissed' AND h4h_ts IS NOT NULL AND h4h_ts > t0_recorded_at + 21600 AND h4h_ts <= clock AND (h4h_exit_usdc_raw IS NULL OR h4h_exit_usdc_raw = 0))
      ),
      CHECK (
        (h24h_status = 'HPending' AND h24h_ts IS NULL AND h24h_exit_usdc_raw IS NULL AND h24h_net_return_bps IS NULL) OR
        (h24h_status = 'HQuoted' AND h24h_ts IS NOT NULL AND h24h_ts >= t0_recorded_at + 86400 AND h24h_ts <= t0_recorded_at + 100800 AND h24h_ts <= clock AND h24h_exit_usdc_raw > 0 AND h24h_exit_usdc_raw <= 2000000000000 AND h24h_net_return_bps IS NOT NULL) OR
        (h24h_status = 'HUnroutable' AND h24h_ts IS NOT NULL AND h24h_ts >= t0_recorded_at + 86400 AND h24h_ts <= t0_recorded_at + 100800 AND h24h_ts <= clock AND (h24h_exit_usdc_raw IS NULL OR h24h_exit_usdc_raw = 0) AND h24h_net_return_bps = -10000) OR
        (h24h_status = 'HMissed' AND h24h_ts IS NOT NULL AND h24h_ts > t0_recorded_at + 100800 AND h24h_ts <= clock AND (h24h_exit_usdc_raw IS NULL OR h24h_exit_usdc_raw = 0))
      )
    )`,
  );

  sql.exec(
    `CREATE INDEX IF NOT EXISTS idx_pit_crucible_phase_t0 ON pit_crucible_observations(phase, t0_recorded_at DESC)`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS coordinator_meta (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS wallet_token_flows (
      flow_id TEXT PRIMARY KEY,
      wallet_address TEXT NOT NULL,
      token_mint TEXT NOT NULL,
      token_symbol TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('buy', 'sell')),
      volume_usd REAL NOT NULL,
      block_ts INTEGER NOT NULL,
      origin TEXT NOT NULL CHECK (origin IN ('live', 'seed')),
      recorded_at TEXT NOT NULL
    )`,
  );

  sql.exec(
    `CREATE INDEX IF NOT EXISTS idx_wallet_token_flows_ts ON wallet_token_flows(block_ts DESC)`,
  );

  sql.exec(
    `CREATE TABLE IF NOT EXISTS proven_token_flows (
      flow_id TEXT PRIMARY KEY,
      wallet_address TEXT NOT NULL,
      token_mint TEXT NOT NULL,
      token_symbol TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('buy', 'sell')),
      volume_usd REAL NOT NULL,
      block_ts INTEGER NOT NULL,
      origin TEXT NOT NULL CHECK (origin IN ('live', 'seed')),
      recorded_at TEXT NOT NULL
    )`,
  );

  sql.exec(
    `CREATE INDEX IF NOT EXISTS idx_proven_token_flows_ts ON proven_token_flows(block_ts DESC)`,
  );

  sql.exec(
    `CREATE TRIGGER IF NOT EXISTS proof_wall_no_delete
     BEFORE DELETE ON proof_wall_entries
     BEGIN
       SELECT RAISE(ABORT, 'proof_wall_entries is append-only: deletes are forbidden');
     END`,
  );

  sql.exec(`DROP TRIGGER IF EXISTS proof_wall_write_once`);

  sql.exec(
    `CREATE TRIGGER proof_wall_write_once
     BEFORE UPDATE ON proof_wall_entries
     WHEN
       OLD.id != NEW.id OR
       OLD.formation_key != NEW.formation_key OR
       OLD.token_mint != NEW.token_mint OR
       OLD.symbol != NEW.symbol OR
       OLD.direction != NEW.direction OR
       OLD.entry_price_micro_usd != NEW.entry_price_micro_usd OR
       OLD.confirmed_at != NEW.confirmed_at OR
       OLD.signal_hash != NEW.signal_hash OR
       OLD.independent_clusters != NEW.independent_clusters OR
       OLD.pool_reserve_usd != NEW.pool_reserve_usd OR
       OLD.round_trip_impact_bps != NEW.round_trip_impact_bps OR
       OLD.outcome_recorded = 1 OR
       (NEW.phase = 'Confirmed' AND NEW.outcome_recorded = 1) OR
       (NEW.phase IN ('Exhausted','Invalidated') AND NEW.outcome_recorded = 0) OR
       (NEW.resolved_at IS NOT NULL AND NEW.resolved_at < OLD.confirmed_at)
     BEGIN
       SELECT RAISE(ABORT, 'proof_wall_entries is write-once: immutable fields or resolved entries cannot be modified');
     END`,
  );

  sql.exec(
    `CREATE TRIGGER IF NOT EXISTS pit_crucible_no_delete
     BEFORE DELETE ON pit_crucible_observations
     BEGIN
       SELECT RAISE(ABORT, 'pit_crucible_observations is immutable: DELETE is forbidden');
     END`,
  );

  sql.exec(`DROP TRIGGER IF EXISTS pit_crucible_write_once`);

  sql.exec(
    `CREATE TRIGGER pit_crucible_write_once
     BEFORE UPDATE ON pit_crucible_observations
     WHEN
       OLD.phase = 'Complete' OR
       OLD.observation_id != NEW.observation_id OR
       OLD.wallet_address != NEW.wallet_address OR
       OLD.epistemic_verdict != NEW.epistemic_verdict OR
       OLD.token_mint != NEW.token_mint OR
       OLD.token_symbol != NEW.token_symbol OR
       OLD.signal_ts != NEW.signal_ts OR
       OLD.t0_recorded_at != NEW.t0_recorded_at OR
       OLD.t0_entry_out_raw != NEW.t0_entry_out_raw OR
       OLD.t0_rt_impact_bps != NEW.t0_rt_impact_bps OR
       NEW.clock < OLD.clock OR
       (OLD.h15m_status != 'HPending' AND (
         NEW.h15m_status != OLD.h15m_status OR
         NEW.h15m_ts IS NOT OLD.h15m_ts OR
         NEW.h15m_exit_usdc_raw IS NOT OLD.h15m_exit_usdc_raw OR
         NEW.h15m_net_return_bps IS NOT OLD.h15m_net_return_bps
       )) OR
       (OLD.h4h_status != 'HPending' AND (
         NEW.h4h_status != OLD.h4h_status OR
         NEW.h4h_ts IS NOT OLD.h4h_ts OR
         NEW.h4h_exit_usdc_raw IS NOT OLD.h4h_exit_usdc_raw OR
         NEW.h4h_net_return_bps IS NOT OLD.h4h_net_return_bps
       )) OR
       (OLD.h24h_status != 'HPending' AND (
         NEW.h24h_status != OLD.h24h_status OR
         NEW.h24h_ts IS NOT OLD.h24h_ts OR
         NEW.h24h_exit_usdc_raw IS NOT OLD.h24h_exit_usdc_raw OR
         NEW.h24h_net_return_bps IS NOT OLD.h24h_net_return_bps
       )) OR
       (OLD.h15m_status = 'HPending' AND NEW.h15m_status != 'HPending' AND OLD.h4h_status != 'HPending') OR
       (NEW.h15m_status != 'HPending' AND (NEW.h15m_ts IS NULL OR NEW.h15m_ts < OLD.t0_recorded_at + 900 OR NEW.h15m_ts > NEW.clock)) OR
       (NEW.h4h_status != 'HPending' AND (NEW.h4h_ts IS NULL OR NEW.h4h_ts < OLD.t0_recorded_at + 14400 OR NEW.h4h_ts > NEW.clock)) OR
       (NEW.h24h_status != 'HPending' AND (NEW.h24h_ts IS NULL OR NEW.h24h_ts < OLD.t0_recorded_at + 86400 OR NEW.h24h_ts > NEW.clock)) OR
       (NEW.h15m_ts IS NOT NULL AND NEW.h4h_ts IS NOT NULL AND NEW.h4h_ts < NEW.h15m_ts) OR
       (NEW.h4h_ts IS NOT NULL AND NEW.h24h_ts IS NOT NULL AND NEW.h24h_ts < NEW.h4h_ts) OR
       (NEW.h15m_ts IS NOT NULL AND NEW.h24h_ts IS NOT NULL AND NEW.h24h_ts < NEW.h15m_ts) OR
       (NEW.phase = 'Complete' AND NEW.h24h_status = 'HPending') OR
       (NEW.phase = 'Open' AND NEW.h24h_status != 'HPending')
     BEGIN
       SELECT RAISE(ABORT, 'pit_crucible_observations is write-once: immutable fields, resolved horizons, or Complete rows cannot be modified');
     END`,
  );
}

export class SwarmPersistence extends Context.Service<
  SwarmPersistence,
  SwarmPersistenceShape
>()("@solaswarm/api/SwarmPersistence") {
  static readonly memoryLayer: Layer.Layer<SwarmPersistence> = Layer.effect(
    SwarmPersistence,
    Effect.gen(function* () {
      const proofWallRef = yield* Ref.make<ReadonlyArray<ProofWallRow>>([]);
      const nextProofIdRef = yield* Ref.make<number>(1);
      const formationsRef = yield* Ref.make(new Map<string, PersistedFormationRow>());
      const kvRef = yield* Ref.make(new Map<string, KvSnapshotRecord<unknown>>());
      const funderRef = yield* Ref.make(new Map<string, FirstFunderResult>());
      const creditsRef = yield* Ref.make(
        new Map<string, { readonly globalUsed: number; readonly diagnoseUsed: number }>(),
      );
      const walletsRef = yield* Ref.make(new Map<string, PersistedWalletRecord>());
      const metaRef = yield* Ref.make(
        new Map<string, { readonly value: unknown; readonly updatedAt: string }>(),
      );
      const provenFlowsRef = yield* Ref.make(new Map<string, PersistedTokenFlowRow>());
      const botFlowsRef = yield* Ref.make(new Map<string, PersistedTokenFlowRow>());
      const pitCrucibleRef = yield* Ref.make(new Map<string, PersistedPitCrucibleRow>());

      const listProofWall: SwarmPersistenceShape["listProofWall"] = () =>
        Ref.get(proofWallRef);

      const insertProofWallEntry: SwarmPersistenceShape["insertProofWallEntry"] = (entry) =>
        Effect.gen(function* () {
          const existing = yield* Ref.get(proofWallRef);
          if (existing.some((row) => row.formationKey === entry.formationKey)) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "insertProofWallEntry",
                message: `Duplicate proof_wall_entries formation_key: ${entry.formationKey}`,
              }),
            );
          }
          const id = yield* Ref.getAndUpdate(nextProofIdRef, (n) => n + 1);
          const inserted: ProofWallRow = {
            ...entry,
            id,
            origin: entry.origin ?? deriveProofWallOrigin(entry.formationKey),
          };
          yield* Ref.update(proofWallRef, (rows) => [...rows, inserted]);
          return inserted;
        });

      const resolveProofWallEntry: SwarmPersistenceShape["resolveProofWallEntry"] = (
        formationKey,
        update,
      ) =>
        Effect.gen(function* () {
          const rows = yield* Ref.get(proofWallRef);
          const idx = rows.findIndex((row) => row.formationKey === formationKey);
          if (idx < 0) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "resolveProofWallEntry",
                message: `Proof Wall entry not found: ${formationKey}`,
              }),
            );
          }
          const current = rows[idx]!;
          if (current.outcomeRecorded) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "resolveProofWallEntry",
                message: `Proof Wall entry is write-once and already resolved: ${formationKey}`,
              }),
            );
          }
          if (Math.trunc(update.resolvedAt) < current.confirmedAt) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "resolveProofWallEntry",
                message: `resolved_at cannot precede confirmed_at for ${formationKey}`,
              }),
            );
          }
          const updated: ProofWallRow = {
            ...current,
            phase: update.phase,
            outcomeRecorded: true,
            outcomeReturnBps: Math.trunc(update.outcomeReturnBps),
            resolvedAt: Math.trunc(update.resolvedAt),
          };
          yield* Ref.update(proofWallRef, (prev) =>
            prev.map((row) => (row.formationKey === formationKey ? updated : row)),
          );
          return updated;
        });

      const attemptDeleteProofWallEntry: SwarmPersistenceShape["attemptDeleteProofWallEntry"] = (
        formationKey,
      ) =>
        Effect.fail(
          new PersistenceConstraintError({
            operation: "attemptDeleteProofWallEntry",
            message: `proof_wall_entries is append-only: deletes are forbidden (${formationKey})`,
          }),
        );

      const attemptTamperProofWallEntry: SwarmPersistenceShape["attemptTamperProofWallEntry"] = (
        formationKey,
        _newEntryPriceMicroUsd,
      ) =>
        Effect.fail(
          new PersistenceConstraintError({
            operation: "attemptTamperProofWallEntry",
            message: `proof_wall_entries is write-once: entry_price_micro_usd cannot be modified (${formationKey})`,
          }),
        );

      const attemptTamperProofWallId: SwarmPersistenceShape["attemptTamperProofWallId"] = (
        formationKey,
        _newId,
      ) =>
        Effect.fail(
          new PersistenceConstraintError({
            operation: "attemptTamperProofWallId",
            message: `proof_wall_entries is write-once: id cannot be modified (${formationKey})`,
          }),
        );

      const saveFormation: SwarmPersistenceShape["saveFormation"] = (row) =>
        Ref.update(formationsRef, (prev) => {
          const next = new Map(prev);
          next.set(row.formationKey, row);
          return next;
        });

      const listFormations: SwarmPersistenceShape["listFormations"] = () =>
        Ref.get(formationsRef).pipe(Effect.map((m) => [...m.values()]));

      const getKv: SwarmPersistenceShape["getKv"] = <T>(
        key: string,
        nowMs: number = Date.now(),
      ): Effect.Effect<KvSnapshotRecord<T> | null> =>
        Effect.gen(function* () {
          const map = yield* Ref.get(kvRef);
          const entry = map.get(key);
          if (!entry || entry.expiresAt <= nowMs) {
            return null;
          }
          return entry as KvSnapshotRecord<T>;
        });

      const setKv: SwarmPersistenceShape["setKv"] = (
        key,
        value,
        ttlMs,
        nowMs = Date.now(),
      ) =>
        Ref.update(kvRef, (prev) => {
          const next = new Map(prev);
          next.set(key, {
            value,
            fetchedAt: nowMs,
            expiresAt: nowMs + Math.max(0, Math.trunc(ttlMs)),
          });
          return next;
        });

      const getFunderCache: SwarmPersistenceShape["getFunderCache"] = (walletAddress) =>
        Ref.get(funderRef).pipe(Effect.map((m) => m.get(walletAddress) ?? null));

      const setFunderCache: SwarmPersistenceShape["setFunderCache"] = (result) =>
        Ref.update(funderRef, (prev) => {
          const next = new Map(prev);
          next.set(result.walletAddress, result);
          return next;
        });

      const consumeCredits: SwarmPersistenceShape["consumeCredits"] = (
        rawCredits,
        bucket,
        limits,
        dayUtc = currentUtcDay(),
      ) =>
        Effect.gen(function* () {
          const credits = Math.max(0, Math.trunc(rawCredits));
          type ConsumeOutcome =
            | { readonly ok: true; readonly summary: CreditUsageSummary }
            | { readonly ok: false; readonly err: CreditBudgetExceededError };

          const outcome = yield* Ref.modify(
            creditsRef,
            (
              prev,
            ): readonly [
              ConsumeOutcome,
              Map<string, { readonly globalUsed: number; readonly diagnoseUsed: number }>,
            ] => {
              const current = prev.get(dayUtc) ?? { globalUsed: 0, diagnoseUsed: 0 };
              const nextGlobal = current.globalUsed + credits;
              const nextDiagnose =
                bucket === "diagnose" ? current.diagnoseUsed + credits : current.diagnoseUsed;

              if (bucket === "diagnose" && nextDiagnose > limits.diagnoseLimit) {
                return [
                  {
                    ok: false as const,
                    err: new CreditBudgetExceededError({
                      bucket: "diagnose",
                      used: current.diagnoseUsed,
                      limit: limits.diagnoseLimit,
                      dayUtc,
                      message: `Daily diagnose CoinGecko credit budget exceeded (${current.diagnoseUsed}/${limits.diagnoseLimit} on ${dayUtc})`,
                    }),
                  },
                  prev,
                ] as const;
              }

              if (nextGlobal > limits.globalLimit) {
                return [
                  {
                    ok: false as const,
                    err: new CreditBudgetExceededError({
                      bucket: "global",
                      used: current.globalUsed,
                      limit: limits.globalLimit,
                      dayUtc,
                      message: `Daily global CoinGecko credit budget exceeded (${current.globalUsed}/${limits.globalLimit} on ${dayUtc})`,
                    }),
                  },
                  prev,
                ] as const;
              }

              const next = new Map(prev);
              next.set(dayUtc, { globalUsed: nextGlobal, diagnoseUsed: nextDiagnose });
              return [
                {
                  ok: true as const,
                  summary: {
                    dayUtc,
                    globalUsed: nextGlobal,
                    diagnoseUsed: nextDiagnose,
                  },
                },
                next,
              ] as const;
            },
          );

          if (!outcome.ok) {
            return yield* Effect.fail(outcome.err);
          }
          return outcome.summary;
        });

      const getCreditUsage: SwarmPersistenceShape["getCreditUsage"] = (
        dayUtc = currentUtcDay(),
      ) =>
        Ref.get(creditsRef).pipe(
          Effect.map((map) => {
            const row = map.get(dayUtc) ?? { globalUsed: 0, diagnoseUsed: 0 };
            return {
              dayUtc,
              globalUsed: row.globalUsed,
              diagnoseUsed: row.diagnoseUsed,
            };
          }),
        );

      const upsertWallets: SwarmPersistenceShape["upsertWallets"] = (rows) =>
        Ref.update(walletsRef, (prev) => {
          if (rows.length === 0) return prev;
          const next = new Map(prev);
          for (const record of rows) {
            const address = record.wallet.walletAddress;
            const existing = next.get(address);
            if (existing && existing.origin === "live" && record.origin === "seed") {
              continue;
            }
            const origin: DataOrigin = record.origin;
            next.set(address, {
              wallet: { ...record.wallet, origin },
              origin,
              discoveredAt: existing ? existing.discoveredAt : record.discoveredAt,
              updatedAt: record.updatedAt,
            });
          }
          return next;
        });

      const listWallets: SwarmPersistenceShape["listWallets"] = () =>
        Ref.get(walletsRef).pipe(
          Effect.map((m) =>
            [...m.values()]
              .map((record) => ({
                ...record,
                wallet: { ...record.wallet, origin: record.origin },
              }))
              .sort(
                (a, b) =>
                  b.wallet.skillScore - a.wallet.skillScore ||
                  a.wallet.walletAddress.localeCompare(b.wallet.walletAddress),
              ),
          ),
        );

      const getMeta: SwarmPersistenceShape["getMeta"] = <T>(
        key: string,
      ): Effect.Effect<T | null> =>
        Ref.get(metaRef).pipe(
          Effect.map((m) => {
            const entry = m.get(key);
            return entry ? (entry.value as T) : null;
          }),
        );

      const setMeta: SwarmPersistenceShape["setMeta"] = (
        key,
        value,
        updatedAt = new Date().toISOString(),
      ) =>
        Ref.update(metaRef, (prev) => {
          const next = new Map(prev);
          next.set(key, { value, updatedAt });
          return next;
        });

      const recordTokenFlows: SwarmPersistenceShape["recordTokenFlows"] = (
        rows,
        maxRows,
      ) =>
        Effect.gen(function* () {
          if (rows.length === 0) return;
          const provenRows: PersistedTokenFlowRow[] = [];
          const botRows: PersistedTokenFlowRow[] = [];
          for (const row of rows) {
            if (row.bucket === "bot") {
              botRows.push(row);
            } else {
              provenRows.push(row);
            }
          }
          if (provenRows.length > 0) {
            const maxProvenRows = Math.max(
              0,
              Math.min(MAX_PROVEN_TOKEN_FLOWS, Math.trunc(maxRows ?? MAX_PROVEN_TOKEN_FLOWS)),
            );
            yield* Ref.update(provenFlowsRef, (prev) =>
              upsertAndPruneFlowMap(prev, provenRows, "proven", maxProvenRows),
            );
          }
          if (botRows.length > 0) {
            const maxBotRows = Math.max(
              0,
              Math.min(MAX_BOT_TOKEN_FLOWS, Math.trunc(maxRows ?? MAX_BOT_TOKEN_FLOWS)),
            );
            yield* Ref.update(botFlowsRef, (prev) =>
              upsertAndPruneFlowMap(prev, botRows, "bot", maxBotRows),
            );
          }
        });

      const listTokenFlows: SwarmPersistenceShape["listTokenFlows"] = (opts) =>
        Effect.gen(function* () {
          const limit = Math.max(0, Math.trunc(opts?.limit ?? DEFAULT_LIST_TOKEN_FLOWS_LIMIT));
          if (limit === 0) return [];
          const provenMap = yield* Ref.get(provenFlowsRef);
          const botMap = yield* Ref.get(botFlowsRef);
          const sinceTs = opts?.sinceTs;
          const hasSince =
            sinceTs !== undefined && Number.isFinite(sinceTs) && sinceTs > 0;
          if (!hasSince && limit === 1) {
            const firstProven = provenMap.values().next().value;
            if (firstProven !== undefined) return [firstProven];
            const firstBot = botMap.values().next().value;
            return firstBot !== undefined ? [firstBot] : [];
          }
          const minTs = hasSince ? Math.trunc(sinceTs) : 0;
          const provenRows = [...provenMap.values()]
            .filter((row) => (!hasSince ? true : row.blockTs >= minTs))
            .sort(compareTokenFlowDesc)
            .slice(0, MAX_PROVEN_TOKEN_FLOWS);
          const botRows = [...botMap.values()]
            .filter((row) => (!hasSince ? true : row.blockTs >= minTs))
            .sort(compareTokenFlowDesc)
            .slice(0, MAX_BOT_TOKEN_FLOWS);
          return mergeTokenFlowBuckets(provenRows, botRows, limit);
        });

      const listPitCrucibleObservations: SwarmPersistenceShape["listPitCrucibleObservations"] = () =>
        Ref.get(pitCrucibleRef).pipe(
          Effect.map((m) => [...m.values()].sort(comparePitCrucibleDesc)),
        );

      const insertPitCrucibleObservation: SwarmPersistenceShape["insertPitCrucibleObservation"] = (
        row,
      ) =>
        Effect.gen(function* () {
          const err = validatePitCrucibleInsert(row);
          if (err !== null) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "insertPitCrucibleObservation",
                message: err,
              }),
            );
          }
          const existing = yield* Ref.get(pitCrucibleRef);
          if (existing.has(row.observationId)) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "insertPitCrucibleObservation",
                message: `Duplicate pit_crucible_observations observation_id: ${row.observationId}`,
              }),
            );
          }
          yield* Ref.update(pitCrucibleRef, (prev) => {
            const next = new Map(prev);
            next.set(row.observationId, row);
            return next;
          });
          return row;
        });

      const updatePitCrucibleObservation: SwarmPersistenceShape["updatePitCrucibleObservation"] = (
        row,
      ) =>
        Effect.gen(function* () {
          const map = yield* Ref.get(pitCrucibleRef);
          const existing = map.get(row.observationId);
          if (!existing) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "updatePitCrucibleObservation",
                message: `PIT Crucible observation not found: ${row.observationId}`,
              }),
            );
          }
          const err = validatePitCrucibleUpdate(existing, row);
          if (err !== null) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "updatePitCrucibleObservation",
                message: err,
              }),
            );
          }
          yield* Ref.update(pitCrucibleRef, (prev) => {
            const next = new Map(prev);
            next.set(row.observationId, row);
            return next;
          });
          return row;
        });

      const attemptDeletePitCrucibleObservation: SwarmPersistenceShape["attemptDeletePitCrucibleObservation"] =
        (observationId) =>
          Effect.fail(
            new PersistenceConstraintError({
              operation: "attemptDeletePitCrucibleObservation",
              message: `pit_crucible_observations is immutable: DELETE is forbidden (${observationId})`,
            }),
          );

      const attemptTamperPitCrucibleObservation: SwarmPersistenceShape["attemptTamperPitCrucibleObservation"] =
        (observationId, patch) =>
          Effect.gen(function* () {
            const map = yield* Ref.get(pitCrucibleRef);
            const existing = map.get(observationId);
            if (!existing) {
              return yield* Effect.fail(
                new PersistenceConstraintError({
                  operation: "attemptTamperPitCrucibleObservation",
                  message: `PIT Crucible observation not found: ${observationId}`,
                }),
              );
            }
            const candidate: PersistedPitCrucibleRow = {
              ...existing,
              ...(patch.t0RtImpactBps !== undefined ? { t0RtImpactBps: patch.t0RtImpactBps } : {}),
              ...(patch.t0RecordedAt !== undefined ? { t0RecordedAt: patch.t0RecordedAt } : {}),
              ...(patch.t0EntryOutRaw !== undefined ? { t0EntryOutRaw: patch.t0EntryOutRaw } : {}),
              ...(patch.h15mStatus !== undefined ? { h15mStatus: patch.h15mStatus } : {}),
              ...(patch.h15mTs !== undefined ? { h15mTs: patch.h15mTs } : {}),
              ...(patch.h15mExitUsdcRaw !== undefined ? { h15mExitUsdcRaw: patch.h15mExitUsdcRaw } : {}),
              ...(patch.h15mNetReturnBps !== undefined ? { h15mNetReturnBps: patch.h15mNetReturnBps } : {}),
              ...(patch.h4hStatus !== undefined ? { h4hStatus: patch.h4hStatus } : {}),
              ...(patch.h4hTs !== undefined ? { h4hTs: patch.h4hTs } : {}),
              ...(patch.h4hExitUsdcRaw !== undefined ? { h4hExitUsdcRaw: patch.h4hExitUsdcRaw } : {}),
              ...(patch.h4hNetReturnBps !== undefined ? { h4hNetReturnBps: patch.h4hNetReturnBps } : {}),
              ...(patch.h24hStatus !== undefined ? { h24hStatus: patch.h24hStatus } : {}),
              ...(patch.h24hTs !== undefined ? { h24hTs: patch.h24hTs } : {}),
              ...(patch.h24hExitUsdcRaw !== undefined ? { h24hExitUsdcRaw: patch.h24hExitUsdcRaw } : {}),
              ...(patch.h24hNetReturnBps !== undefined ? { h24hNetReturnBps: patch.h24hNetReturnBps } : {}),
              ...(patch.phase !== undefined ? { phase: patch.phase } : {}),
              ...(patch.clock !== undefined ? { clock: patch.clock } : {}),
            };
            const err = validatePitCrucibleUpdate(existing, candidate);
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "attemptTamperPitCrucibleObservation",
                message:
                  err ??
                  `pit_crucible_observations is write-once: tamper rejected (${observationId})`,
              }),
            );
          });

      const getWalletStats: NonNullable<SwarmPersistenceShape["getWalletStats"]> = () =>
        Ref.get(walletsRef).pipe(
          Effect.map((m) => computeWalletStatsFromRecords(m.values(), false)),
        );

      const getWalletByAddress: NonNullable<SwarmPersistenceShape["getWalletByAddress"]> = (
        walletAddress,
      ) =>
        Ref.get(walletsRef).pipe(
          Effect.map((m) => {
            const rec = m.get(walletAddress);
            return rec ? { ...rec, wallet: { ...rec.wallet, origin: rec.origin } } : null;
          }),
        );

      const getWalletsByAddresses: NonNullable<SwarmPersistenceShape["getWalletsByAddresses"]> = (
        addresses,
      ) =>
        Ref.get(walletsRef).pipe(
          Effect.map((m) => {
            const out = new Map<string, PersistedWalletRecord>();
            for (const addr of addresses) {
              const rec = m.get(addr);
              if (rec) {
                out.set(addr, { ...rec, wallet: { ...rec.wallet, origin: rec.origin } });
              }
            }
            return out;
          }),
        );

      const searchWallets: NonNullable<SwarmPersistenceShape["searchWallets"]> = (
        query,
        limit = 10,
      ) =>
        Ref.get(walletsRef).pipe(
          Effect.map((m) => {
            const cleaned = query.trim();
            if (cleaned.length === 0) return [];
            const qLower = cleaned.toLowerCase();
            const clamped = Math.min(50, Math.max(1, Math.trunc(limit)));
            const matches: PersistedWalletRecord[] = [];
            for (const rec of m.values()) {
              if (matchWalletRecordQuery(rec, qLower)) {
                matches.push({ ...rec, wallet: { ...rec.wallet, origin: rec.origin } });
              }
            }
            return sortWalletSearchMatches(matches, cleaned, clamped);
          }),
        );

      const refreshMeta: NonNullable<SwarmPersistenceShape["refreshMeta"]> = <T>(key: string) =>
        getMeta<T>(key);

      const persistCopyGuardExecTransition: NonNullable<
        SwarmPersistenceShape["persistCopyGuardExecTransition"]
      > = (input) =>
        Effect.gen(function* () {
          const prev = yield* getMeta<Partial<CopyGuardExecState>>(COPYGUARD_EXEC_META_KEY);
          const merged = mergeMonotonicCopyGuardExecState(prev, input);
          yield* setMeta(COPYGUARD_EXEC_META_KEY, merged, input.updatedAt);
          return merged;
        });

      return SwarmPersistence.of({
        listProofWall,
        insertProofWallEntry,
        resolveProofWallEntry,
        attemptDeleteProofWallEntry,
        attemptTamperProofWallEntry,
        attemptTamperProofWallId,
        saveFormation,
        listFormations,
        getKv,
        setKv,
        getFunderCache,
        setFunderCache,
        consumeCredits,
        getCreditUsage,
        upsertWallets,
        listWallets,
        getWalletStats,
        getWalletByAddress,
        getWalletsByAddresses,
        searchWallets,
        getMeta,
        setMeta,
        refreshMeta,
        persistCopyGuardExecTransition,
        recordTokenFlows,
        listTokenFlows,
        listPitCrucibleObservations,
        insertPitCrucibleObservation,
        updatePitCrucibleObservation,
        attemptDeletePitCrucibleObservation,
        attemptTamperPitCrucibleObservation,
      });
    }),
  );

  static doSqliteLayer(sql: SqliteStorageLike): Layer.Layer<SwarmPersistence> {
    return Layer.sync(SwarmPersistence, () => {
      bootstrapSqliteSchema(sql);

      const listProofWall: SwarmPersistenceShape["listProofWall"] = () =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT * FROM proof_wall_entries ORDER BY id ASC")
            .toArray();
          return rows.map(mapSqlProofWallRow);
        });

      const insertProofWallEntry: SwarmPersistenceShape["insertProofWallEntry"] = (entry) =>
        Effect.try({
          try: () => {
            sql.exec(
              `INSERT INTO proof_wall_entries (
                formation_key,
                token_mint,
                symbol,
                direction,
                entry_price_micro_usd,
                current_price_usd,
                confirmed_at,
                signal_hash,
                independent_clusters,
                pool_reserve_usd,
                round_trip_impact_bps,
                phase,
                outcome_recorded,
                outcome_return_bps,
                unrealized_return_bps,
                resolved_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              entry.formationKey,
              entry.tokenMint,
              entry.symbol,
              entry.direction,
              Math.trunc(entry.entryPriceMicroUsd),
              entry.currentPriceUsd,
              Math.trunc(entry.confirmedAt),
              Math.trunc(entry.signalHash),
              Math.trunc(entry.independentClusters),
              entry.poolReserveUsd,
              Math.trunc(entry.roundTripImpactBps),
              entry.phase,
              entry.outcomeRecorded ? 1 : 0,
              Math.trunc(entry.outcomeReturnBps),
              entry.unrealizedReturnBps,
              entry.resolvedAt,
            );
            const rows = sql
              .exec("SELECT * FROM proof_wall_entries WHERE formation_key = ?", entry.formationKey)
              .toArray();
            if (rows.length === 0) {
              throw new Error(`Failed to read back inserted proof_wall_entries row: ${entry.formationKey}`);
            }
            return mapSqlProofWallRow(rows[0]!);
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "insertProofWallEntry",
              message:
                cause instanceof Error
                  ? cause.message
                  : `Failed to insert proof_wall_entries row: ${entry.formationKey}`,
              cause,
            }),
        });

      const resolveProofWallEntry: SwarmPersistenceShape["resolveProofWallEntry"] = (
        formationKey,
        update,
      ) =>
        Effect.try({
          try: () => {
            const existing = sql
              .exec("SELECT * FROM proof_wall_entries WHERE formation_key = ?", formationKey)
              .toArray();
            if (existing.length === 0) {
              throw new Error(`Proof Wall entry not found: ${formationKey}`);
            }
            sql.exec(
              `UPDATE proof_wall_entries
               SET phase = ?, outcome_recorded = 1, outcome_return_bps = ?, resolved_at = ?
               WHERE formation_key = ?`,
              update.phase,
              Math.trunc(update.outcomeReturnBps),
              Math.trunc(update.resolvedAt),
              formationKey,
            );
            const updatedRows = sql
              .exec("SELECT * FROM proof_wall_entries WHERE formation_key = ?", formationKey)
              .toArray();
            return mapSqlProofWallRow(updatedRows[0]!);
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "resolveProofWallEntry",
              message:
                cause instanceof Error
                  ? cause.message
                  : `Failed to resolve proof_wall_entries row: ${formationKey}`,
              cause,
            }),
        });

      const attemptDeleteProofWallEntry: SwarmPersistenceShape["attemptDeleteProofWallEntry"] = (
        formationKey,
      ) =>
        Effect.try({
          try: () => {
            sql.exec("DELETE FROM proof_wall_entries WHERE formation_key = ?", formationKey);
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "attemptDeleteProofWallEntry",
              message:
                cause instanceof Error
                  ? cause.message
                  : `proof_wall_entries is append-only: deletes are forbidden (${formationKey})`,
              cause,
            }),
        });

      const attemptTamperProofWallEntry: SwarmPersistenceShape["attemptTamperProofWallEntry"] = (
        formationKey,
        newEntryPriceMicroUsd,
      ) =>
        Effect.try({
          try: () => {
            sql.exec(
              "UPDATE proof_wall_entries SET entry_price_micro_usd = ? WHERE formation_key = ?",
              Math.trunc(newEntryPriceMicroUsd),
              formationKey,
            );
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "attemptTamperProofWallEntry",
              message:
                cause instanceof Error
                  ? cause.message
                  : `proof_wall_entries is write-once: entry_price_micro_usd cannot be modified (${formationKey})`,
              cause,
            }),
        });

      const attemptTamperProofWallId: SwarmPersistenceShape["attemptTamperProofWallId"] = (
        formationKey,
        newId,
      ) =>
        Effect.try({
          try: () => {
            sql.exec(
              "UPDATE proof_wall_entries SET id = ? WHERE formation_key = ?",
              Math.trunc(newId),
              formationKey,
            );
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "attemptTamperProofWallId",
              message:
                cause instanceof Error
                  ? cause.message
                  : `proof_wall_entries is write-once: id cannot be modified (${formationKey})`,
              cause,
            }),
        });

      const saveFormation: SwarmPersistenceShape["saveFormation"] = (row) =>
        Effect.sync(() => {
          sql.exec(
            `INSERT INTO swarm_formations (
              formation_key,
              token_mint,
              symbol,
              name,
              pool_address,
              dex_id,
              state_json,
              seen_wallet_hashes_json,
              seen_cluster_hashes_json,
              wallet_addresses_json,
              current_price_usd,
              copy_guard_verdict,
              updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(formation_key) DO UPDATE SET
              token_mint = excluded.token_mint,
              symbol = excluded.symbol,
              name = excluded.name,
              pool_address = excluded.pool_address,
              dex_id = excluded.dex_id,
              state_json = excluded.state_json,
              seen_wallet_hashes_json = excluded.seen_wallet_hashes_json,
              seen_cluster_hashes_json = excluded.seen_cluster_hashes_json,
              wallet_addresses_json = excluded.wallet_addresses_json,
              current_price_usd = excluded.current_price_usd,
              copy_guard_verdict = excluded.copy_guard_verdict,
              updated_at = excluded.updated_at`,
            row.formationKey,
            row.tokenMint,
            row.symbol,
            row.name,
            row.poolAddress,
            row.dexId,
            JSON.stringify(row.state),
            JSON.stringify(row.seenWalletHashes),
            JSON.stringify(row.seenClusterHashes),
            JSON.stringify(row.walletAddresses),
            row.currentPriceUsd,
            row.copyGuardVerdict,
            row.updatedAt,
          );
        });

      const listFormations: SwarmPersistenceShape["listFormations"] = () =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT * FROM swarm_formations ORDER BY updated_at DESC")
            .toArray();
          const out: PersistedFormationRow[] = [];
          for (const raw of rows) {
            const state = safeJsonParse<SwarmFormation | null>(raw.state_json, null);
            if (!state) continue;
            out.push({
              formationKey: asString(raw.formation_key),
              tokenMint: asString(raw.token_mint),
              symbol: asString(raw.symbol),
              name: asNullableString(raw.name),
              poolAddress: asString(raw.pool_address),
              dexId: asNullableString(raw.dex_id),
              state,
              seenWalletHashes: safeJsonParse<number[]>(raw.seen_wallet_hashes_json, []),
              seenClusterHashes: safeJsonParse<number[]>(raw.seen_cluster_hashes_json, []),
              walletAddresses: safeJsonParse<string[]>(raw.wallet_addresses_json, []),
              currentPriceUsd: asNullableNumber(raw.current_price_usd),
              copyGuardVerdict: asString(raw.copy_guard_verdict, "CAUTION") as CopyGuardVerdict,
              updatedAt: asString(raw.updated_at),
            });
          }
          return out;
        });

      const getKv: SwarmPersistenceShape["getKv"] = <T>(
        key: string,
        nowMs: number = Date.now(),
      ): Effect.Effect<KvSnapshotRecord<T> | null> =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT value_json, fetched_at, expires_at FROM kv_snapshots WHERE key = ?", key)
            .toArray();
          if (rows.length === 0) return null;
          const row = rows[0]!;
          const expiresAt = Math.trunc(asNumber(row.expires_at, 0));
          if (expiresAt <= nowMs) return null;
          const value = safeJsonParse<T | undefined>(row.value_json, undefined);
          if (value === undefined) return null;
          return {
            value,
            fetchedAt: Math.trunc(asNumber(row.fetched_at, 0)),
            expiresAt,
          };
        });

      const setKv: SwarmPersistenceShape["setKv"] = (
        key,
        value,
        ttlMs,
        nowMs = Date.now(),
      ) =>
        Effect.sync(() => {
          const expiresAt = nowMs + Math.max(0, Math.trunc(ttlMs));
          sql.exec(
            `INSERT INTO kv_snapshots (key, value_json, fetched_at, expires_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET
               value_json = excluded.value_json,
               fetched_at = excluded.fetched_at,
               expires_at = excluded.expires_at`,
            key,
            JSON.stringify(value),
            Math.trunc(nowMs),
            Math.trunc(expiresAt),
          );
        });

      const getFunderCache: SwarmPersistenceShape["getFunderCache"] = (walletAddress) =>
        Effect.sync(() => {
          const rows = sql
            .exec(
              "SELECT payload_json FROM wallet_funder_cache WHERE wallet_address = ?",
              walletAddress,
            )
            .toArray();
          if (rows.length === 0) return null;
          return safeJsonParse<FirstFunderResult | null>(rows[0]!.payload_json, null);
        });

      const setFunderCache: SwarmPersistenceShape["setFunderCache"] = (result) =>
        Effect.sync(() => {
          sql.exec(
            `INSERT INTO wallet_funder_cache (wallet_address, payload_json, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(wallet_address) DO UPDATE SET
               payload_json = excluded.payload_json,
               updated_at = excluded.updated_at`,
            result.walletAddress,
            JSON.stringify(result),
            Date.now(),
          );
        });

      const readCreditRow = (dayUtc: string): CreditUsageSummary => {
        const rows = sql
          .exec(
            "SELECT global_used, diagnose_used FROM coingecko_credit_budget WHERE day_utc = ?",
            dayUtc,
          )
          .toArray();
        if (rows.length === 0) {
          return { dayUtc, globalUsed: 0, diagnoseUsed: 0 };
        }
        return {
          dayUtc,
          globalUsed: Math.trunc(asNumber(rows[0]!.global_used, 0)),
          diagnoseUsed: Math.trunc(asNumber(rows[0]!.diagnose_used, 0)),
        };
      };

      const consumeCredits: SwarmPersistenceShape["consumeCredits"] = (
        rawCredits,
        bucket,
        limits,
        dayUtc = currentUtcDay(),
      ) =>
        Effect.suspend(() => {
          const credits = Math.max(0, Math.trunc(rawCredits));
          const current = readCreditRow(dayUtc);
          const nextGlobal = current.globalUsed + credits;
          const nextDiagnose =
            bucket === "diagnose" ? current.diagnoseUsed + credits : current.diagnoseUsed;

          if (bucket === "diagnose" && nextDiagnose > limits.diagnoseLimit) {
            return Effect.fail(
              new CreditBudgetExceededError({
                bucket: "diagnose",
                used: current.diagnoseUsed,
                limit: limits.diagnoseLimit,
                dayUtc,
                message: `Daily diagnose CoinGecko credit budget exceeded (${current.diagnoseUsed}/${limits.diagnoseLimit} on ${dayUtc})`,
              }),
            );
          }

          if (nextGlobal > limits.globalLimit) {
            return Effect.fail(
              new CreditBudgetExceededError({
                bucket: "global",
                used: current.globalUsed,
                limit: limits.globalLimit,
                dayUtc,
                message: `Daily global CoinGecko credit budget exceeded (${current.globalUsed}/${limits.globalLimit} on ${dayUtc})`,
              }),
            );
          }

          sql.exec(
            `INSERT INTO coingecko_credit_budget (day_utc, global_used, diagnose_used)
             VALUES (?, ?, ?)
             ON CONFLICT(day_utc) DO UPDATE SET
               global_used = excluded.global_used,
               diagnose_used = excluded.diagnose_used`,
            dayUtc,
            nextGlobal,
            nextDiagnose,
          );

          return Effect.succeed({
            dayUtc,
            globalUsed: nextGlobal,
            diagnoseUsed: nextDiagnose,
          });
        });

      const getCreditUsage: SwarmPersistenceShape["getCreditUsage"] = (
        dayUtc = currentUtcDay(),
      ) => Effect.sync(() => readCreditRow(dayUtc));

      const upsertWallets: SwarmPersistenceShape["upsertWallets"] = (rows) =>
        Effect.sync(() => {
          for (const record of rows) {
            const origin: DataOrigin = record.origin;
            const stampedWallet: LeaderboardWalletRow = { ...record.wallet, origin };
            sql.exec(
              `INSERT INTO wallets (
                wallet_address,
                payload_json,
                origin,
                proven,
                skill_score,
                epistemic_verdict,
                ledger_coverage_bps,
                top1_concentration_bps,
                recent_closed_lots_14d,
                held_bag_drawdown_bps,
                discovered_at,
                updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(wallet_address) DO UPDATE SET
                payload_json = excluded.payload_json,
                origin = excluded.origin,
                proven = excluded.proven,
                skill_score = excluded.skill_score,
                epistemic_verdict = excluded.epistemic_verdict,
                ledger_coverage_bps = excluded.ledger_coverage_bps,
                top1_concentration_bps = excluded.top1_concentration_bps,
                recent_closed_lots_14d = excluded.recent_closed_lots_14d,
                held_bag_drawdown_bps = excluded.held_bag_drawdown_bps,
                updated_at = excluded.updated_at
              WHERE excluded.origin = 'live' OR wallets.origin = 'seed'`,
              stampedWallet.walletAddress,
              JSON.stringify(stampedWallet),
              origin,
              stampedWallet.proven ? 1 : 0,
              Number.isFinite(stampedWallet.skillScore) ? stampedWallet.skillScore : 0,
              stampedWallet.epistemicVerdict ?? (stampedWallet.proven ? "ACTIVE_VERIFIED" : "UNMEASURED"),
              Math.trunc(Number.isFinite(stampedWallet.ledgerCoverageBps) ? stampedWallet.ledgerCoverageBps : 0),
              Math.trunc(Number.isFinite(stampedWallet.top1ConcentrationBps) ? stampedWallet.top1ConcentrationBps : 0),
              Math.trunc(Number.isFinite(stampedWallet.recentClosedLots14d) ? stampedWallet.recentClosedLots14d : 0),
              stampedWallet.heldBagDrawdownBps !== null && stampedWallet.heldBagDrawdownBps !== undefined
                ? Math.trunc(stampedWallet.heldBagDrawdownBps)
                : null,
              record.discoveredAt,
              record.updatedAt,
            );
          }
        });

      const listWallets: SwarmPersistenceShape["listWallets"] = () =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT * FROM wallets ORDER BY skill_score DESC, wallet_address ASC")
            .toArray();
          const out: PersistedWalletRecord[] = [];
          for (const raw of rows) {
            const parsedWallet = safeJsonParse<LeaderboardWalletRow | null>(raw.payload_json, null);
            if (!parsedWallet) continue;
            const origin: DataOrigin = asString(raw.origin, "seed") === "live" ? "live" : "seed";
            out.push({
              wallet: { ...parsedWallet, origin },
              origin,
              discoveredAt: asString(raw.discovered_at),
              updatedAt: asString(raw.updated_at),
            });
          }
          return out;
        });

      const getMeta: SwarmPersistenceShape["getMeta"] = <T>(
        key: string,
      ): Effect.Effect<T | null> =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT value_json FROM coordinator_meta WHERE key = ?", key)
            .toArray();
          if (rows.length === 0) return null;
          const value = safeJsonParse<T | undefined>(rows[0]!.value_json, undefined);
          return value === undefined ? null : value;
        });

      const setMeta: SwarmPersistenceShape["setMeta"] = (
        key,
        value,
        updatedAt = new Date().toISOString(),
      ) =>
        Effect.sync(() => {
          sql.exec(
            `INSERT INTO coordinator_meta (key, value_json, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = excluded.updated_at`,
            key,
            JSON.stringify(value),
            updatedAt,
          );
        });

      const recordTokenFlows: SwarmPersistenceShape["recordTokenFlows"] = (
        rows,
        maxRows,
      ) =>
        Effect.sync(() => {
          if (rows.length === 0) return;
          const provenRows: PersistedTokenFlowRow[] = [];
          const botRows: PersistedTokenFlowRow[] = [];
          for (const row of rows) {
            if (row.bucket === "bot") {
              botRows.push(row);
            } else {
              provenRows.push(row);
            }
          }

          if (provenRows.length > 0) {
            for (const row of provenRows) {
              sql.exec(
                `INSERT INTO proven_token_flows (
                  flow_id,
                  wallet_address,
                  token_mint,
                  token_symbol,
                  kind,
                  volume_usd,
                  block_ts,
                  origin,
                  recorded_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(flow_id) DO UPDATE SET
                  wallet_address = excluded.wallet_address,
                  token_mint = excluded.token_mint,
                  token_symbol = excluded.token_symbol,
                  kind = excluded.kind,
                  volume_usd = excluded.volume_usd,
                  block_ts = excluded.block_ts,
                  origin = excluded.origin,
                  recorded_at = excluded.recorded_at
                WHERE excluded.origin = 'live' OR proven_token_flows.origin = 'seed'`,
                row.flowId,
                row.walletAddress,
                row.tokenMint,
                row.tokenSymbol,
                row.kind,
                Number.isFinite(row.volumeUsd) ? row.volumeUsd : 0,
                Math.trunc(row.blockTs),
                row.origin,
                row.recordedAt,
              );
            }
            const maxProvenRows = Math.max(
              0,
              Math.min(MAX_PROVEN_TOKEN_FLOWS, Math.trunc(maxRows ?? MAX_PROVEN_TOKEN_FLOWS)),
            );
            sql.exec(
              `DELETE FROM proven_token_flows
               WHERE flow_id NOT IN (
                 SELECT flow_id FROM proven_token_flows
                 ORDER BY block_ts DESC, flow_id DESC
                 LIMIT ?
               )`,
              maxProvenRows,
            );
          }

          if (botRows.length > 0) {
            for (const row of botRows) {
              sql.exec(
                `INSERT INTO wallet_token_flows (
                  flow_id,
                  wallet_address,
                  token_mint,
                  token_symbol,
                  kind,
                  volume_usd,
                  block_ts,
                  origin,
                  recorded_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(flow_id) DO UPDATE SET
                  wallet_address = excluded.wallet_address,
                  token_mint = excluded.token_mint,
                  token_symbol = excluded.token_symbol,
                  kind = excluded.kind,
                  volume_usd = excluded.volume_usd,
                  block_ts = excluded.block_ts,
                  origin = excluded.origin,
                  recorded_at = excluded.recorded_at
                WHERE excluded.origin = 'live' OR wallet_token_flows.origin = 'seed'`,
                row.flowId,
                row.walletAddress,
                row.tokenMint,
                row.tokenSymbol,
                row.kind,
                Number.isFinite(row.volumeUsd) ? row.volumeUsd : 0,
                Math.trunc(row.blockTs),
                row.origin,
                row.recordedAt,
              );
            }
            const maxBotRows = Math.max(
              0,
              Math.min(MAX_BOT_TOKEN_FLOWS, Math.trunc(maxRows ?? MAX_BOT_TOKEN_FLOWS)),
            );
            sql.exec(
              `DELETE FROM wallet_token_flows
               WHERE flow_id NOT IN (
                 SELECT flow_id FROM wallet_token_flows
                 ORDER BY block_ts DESC, flow_id DESC
                 LIMIT ?
               )`,
              maxBotRows,
            );
          }
        });

      const listTokenFlows: SwarmPersistenceShape["listTokenFlows"] = (opts) =>
        Effect.sync(() => {
          const limit = Math.max(0, Math.trunc(opts?.limit ?? DEFAULT_LIST_TOKEN_FLOWS_LIMIT));
          const sinceTs = opts?.sinceTs;
          const hasSince =
            sinceTs !== undefined && Number.isFinite(sinceTs) && sinceTs > 0;
          const minTs = hasSince ? Math.trunc(sinceTs) : 0;

          const provenRaw = hasSince
            ? sql
                .exec(
                  "SELECT * FROM proven_token_flows WHERE block_ts >= ? ORDER BY block_ts DESC, flow_id DESC LIMIT ?",
                  minTs,
                  MAX_PROVEN_TOKEN_FLOWS,
                )
                .toArray()
            : sql
                .exec(
                  "SELECT * FROM proven_token_flows ORDER BY block_ts DESC, flow_id DESC LIMIT ?",
                  MAX_PROVEN_TOKEN_FLOWS,
                )
                .toArray();

          const botRaw = hasSince
            ? sql
                .exec(
                  "SELECT * FROM wallet_token_flows WHERE block_ts >= ? ORDER BY block_ts DESC, flow_id DESC LIMIT ?",
                  minTs,
                  MAX_BOT_TOKEN_FLOWS,
                )
                .toArray()
            : sql
                .exec(
                  "SELECT * FROM wallet_token_flows ORDER BY block_ts DESC, flow_id DESC LIMIT ?",
                  MAX_BOT_TOKEN_FLOWS,
                )
                .toArray();

          const provenRows = provenRaw.map((raw) => mapSqlTokenFlowRow(raw, "proven"));
          const botRows = botRaw.map((raw) => mapSqlTokenFlowRow(raw, "bot"));
          return mergeTokenFlowBuckets(provenRows, botRows, limit);
        });

      const listPitCrucibleObservations: SwarmPersistenceShape["listPitCrucibleObservations"] = () =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT * FROM pit_crucible_observations ORDER BY t0_recorded_at DESC, observation_id ASC LIMIT 500")
            .toArray();
          return rows.map(mapSqlPitCrucibleRow);
        });

      const insertPitCrucibleObservation: SwarmPersistenceShape["insertPitCrucibleObservation"] = (
        row,
      ) =>
        Effect.try({
          try: () => {
            sql.exec(
              `INSERT INTO pit_crucible_observations (
                observation_id,
                wallet_address,
                epistemic_verdict,
                token_mint,
                token_symbol,
                signal_ts,
                t0_recorded_at,
                t0_entry_out_raw,
                t0_rt_impact_bps,
                phase,
                h15m_status,
                h15m_ts,
                h15m_exit_usdc_raw,
                h15m_net_return_bps,
                h4h_status,
                h4h_ts,
                h4h_exit_usdc_raw,
                h4h_net_return_bps,
                h24h_status,
                h24h_ts,
                h24h_exit_usdc_raw,
                h24h_net_return_bps,
                clock
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              row.observationId,
              row.walletAddress,
              row.epistemicVerdict,
              row.tokenMint,
              row.tokenSymbol,
              Math.trunc(row.signalTs),
              Math.trunc(row.t0RecordedAt),
              row.t0EntryOutRaw,
              Math.trunc(row.t0RtImpactBps),
              row.phase,
              row.h15mStatus,
              row.h15mTs !== null ? Math.trunc(row.h15mTs) : null,
              row.h15mExitUsdcRaw !== null ? Math.trunc(row.h15mExitUsdcRaw) : null,
              row.h15mNetReturnBps !== null ? Math.trunc(row.h15mNetReturnBps) : null,
              row.h4hStatus,
              row.h4hTs !== null ? Math.trunc(row.h4hTs) : null,
              row.h4hExitUsdcRaw !== null ? Math.trunc(row.h4hExitUsdcRaw) : null,
              row.h4hNetReturnBps !== null ? Math.trunc(row.h4hNetReturnBps) : null,
              row.h24hStatus,
              row.h24hTs !== null ? Math.trunc(row.h24hTs) : null,
              row.h24hExitUsdcRaw !== null ? Math.trunc(row.h24hExitUsdcRaw) : null,
              row.h24hNetReturnBps !== null ? Math.trunc(row.h24hNetReturnBps) : null,
              Math.trunc(row.clock),
            );
            const inserted = sql
              .exec(
                "SELECT * FROM pit_crucible_observations WHERE observation_id = ?",
                row.observationId,
              )
              .toArray();
            if (inserted.length === 0) {
              throw new Error(`Failed to read back inserted pit_crucible_observations row: ${row.observationId}`);
            }
            return mapSqlPitCrucibleRow(inserted[0]!);
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "insertPitCrucibleObservation",
              message:
                cause instanceof Error
                  ? cause.message
                  : `Failed to insert pit_crucible_observations row: ${row.observationId}`,
              cause,
            }),
        });

      const updatePitCrucibleObservation: SwarmPersistenceShape["updatePitCrucibleObservation"] = (
        row,
      ) =>
        Effect.try({
          try: () => {
            const existing = sql
              .exec(
                "SELECT observation_id FROM pit_crucible_observations WHERE observation_id = ?",
                row.observationId,
              )
              .toArray();
            if (existing.length === 0) {
              throw new Error(`PIT Crucible observation not found: ${row.observationId}`);
            }
            sql.exec(
              `UPDATE pit_crucible_observations
               SET phase = ?,
                   h15m_status = ?,
                   h15m_ts = ?,
                   h15m_exit_usdc_raw = ?,
                   h15m_net_return_bps = ?,
                   h4h_status = ?,
                   h4h_ts = ?,
                   h4h_exit_usdc_raw = ?,
                   h4h_net_return_bps = ?,
                   h24h_status = ?,
                   h24h_ts = ?,
                   h24h_exit_usdc_raw = ?,
                   h24h_net_return_bps = ?,
                   clock = ?
               WHERE observation_id = ?`,
              row.phase,
              row.h15mStatus,
              row.h15mTs !== null ? Math.trunc(row.h15mTs) : null,
              row.h15mExitUsdcRaw !== null ? Math.trunc(row.h15mExitUsdcRaw) : null,
              row.h15mNetReturnBps !== null ? Math.trunc(row.h15mNetReturnBps) : null,
              row.h4hStatus,
              row.h4hTs !== null ? Math.trunc(row.h4hTs) : null,
              row.h4hExitUsdcRaw !== null ? Math.trunc(row.h4hExitUsdcRaw) : null,
              row.h4hNetReturnBps !== null ? Math.trunc(row.h4hNetReturnBps) : null,
              row.h24hStatus,
              row.h24hTs !== null ? Math.trunc(row.h24hTs) : null,
              row.h24hExitUsdcRaw !== null ? Math.trunc(row.h24hExitUsdcRaw) : null,
              row.h24hNetReturnBps !== null ? Math.trunc(row.h24hNetReturnBps) : null,
              Math.trunc(row.clock),
              row.observationId,
            );
            const updated = sql
              .exec(
                "SELECT * FROM pit_crucible_observations WHERE observation_id = ?",
                row.observationId,
              )
              .toArray();
            return mapSqlPitCrucibleRow(updated[0]!);
          },
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "updatePitCrucibleObservation",
              message:
                cause instanceof Error
                  ? cause.message
                  : `Failed to update pit_crucible_observations row: ${row.observationId}`,
              cause,
            }),
        });

      const attemptDeletePitCrucibleObservation: SwarmPersistenceShape["attemptDeletePitCrucibleObservation"] =
        (observationId) =>
          Effect.try({
            try: () => {
              sql.exec(
                "DELETE FROM pit_crucible_observations WHERE observation_id = ?",
                observationId,
              );
            },
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "attemptDeletePitCrucibleObservation",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `pit_crucible_observations is immutable: DELETE is forbidden (${observationId})`,
                cause,
              }),
          });

      const attemptTamperPitCrucibleObservation: SwarmPersistenceShape["attemptTamperPitCrucibleObservation"] =
        (observationId, patch) =>
          Effect.try({
            try: () => {
              const sets: string[] = [];
              const bindings: unknown[] = [];
              const pushSet = (col: string, val: unknown) => {
                sets.push(`${col} = ?`);
                bindings.push(val);
              };
              if (patch.t0RtImpactBps !== undefined) pushSet("t0_rt_impact_bps", Math.trunc(patch.t0RtImpactBps));
              if (patch.t0RecordedAt !== undefined) pushSet("t0_recorded_at", Math.trunc(patch.t0RecordedAt));
              if (patch.t0EntryOutRaw !== undefined) pushSet("t0_entry_out_raw", patch.t0EntryOutRaw);
              if (patch.h15mStatus !== undefined) pushSet("h15m_status", patch.h15mStatus);
              if (patch.h15mTs !== undefined) pushSet("h15m_ts", patch.h15mTs !== null ? Math.trunc(patch.h15mTs) : null);
              if (patch.h15mExitUsdcRaw !== undefined) pushSet("h15m_exit_usdc_raw", patch.h15mExitUsdcRaw !== null ? Math.trunc(patch.h15mExitUsdcRaw) : null);
              if (patch.h15mNetReturnBps !== undefined) pushSet("h15m_net_return_bps", patch.h15mNetReturnBps !== null ? Math.trunc(patch.h15mNetReturnBps) : null);
              if (patch.h4hStatus !== undefined) pushSet("h4h_status", patch.h4hStatus);
              if (patch.h4hTs !== undefined) pushSet("h4h_ts", patch.h4hTs !== null ? Math.trunc(patch.h4hTs) : null);
              if (patch.h4hExitUsdcRaw !== undefined) pushSet("h4h_exit_usdc_raw", patch.h4hExitUsdcRaw !== null ? Math.trunc(patch.h4hExitUsdcRaw) : null);
              if (patch.h4hNetReturnBps !== undefined) pushSet("h4h_net_return_bps", patch.h4hNetReturnBps !== null ? Math.trunc(patch.h4hNetReturnBps) : null);
              if (patch.h24hStatus !== undefined) pushSet("h24h_status", patch.h24hStatus);
              if (patch.h24hTs !== undefined) pushSet("h24h_ts", patch.h24hTs !== null ? Math.trunc(patch.h24hTs) : null);
              if (patch.h24hExitUsdcRaw !== undefined) pushSet("h24h_exit_usdc_raw", patch.h24hExitUsdcRaw !== null ? Math.trunc(patch.h24hExitUsdcRaw) : null);
              if (patch.h24hNetReturnBps !== undefined) pushSet("h24h_net_return_bps", patch.h24hNetReturnBps !== null ? Math.trunc(patch.h24hNetReturnBps) : null);
              if (patch.phase !== undefined) pushSet("phase", patch.phase);
              if (patch.clock !== undefined) pushSet("clock", Math.trunc(patch.clock));

              if (sets.length === 0) {
                throw new Error("No tamper fields specified");
              }
              bindings.push(observationId);
              sql.exec(
                `UPDATE pit_crucible_observations SET ${sets.join(", ")} WHERE observation_id = ?`,
                ...bindings,
              );
            },
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "attemptTamperPitCrucibleObservation",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `pit_crucible_observations is write-once: tamper rejected (${observationId})`,
                cause,
              }),
          });

      const getWalletStatsSqlite: NonNullable<SwarmPersistenceShape["getWalletStats"]> = () =>
        listWallets().pipe(Effect.map((rows) => computeWalletStatsFromRecords(rows, false)));

      const getWalletByAddressSqlite: NonNullable<SwarmPersistenceShape["getWalletByAddress"]> = (
        walletAddress,
      ) =>
        Effect.sync(() => {
          const rows = sql
            .exec("SELECT * FROM wallets WHERE wallet_address = ? LIMIT 1", walletAddress)
            .toArray();
          if (rows.length === 0) return null;
          const raw = rows[0]!;
          const parsedWallet = safeJsonParse<LeaderboardWalletRow | null>(raw.payload_json, null);
          if (!parsedWallet) return null;
          const origin: DataOrigin = asString(raw.origin, "seed") === "live" ? "live" : "seed";
          return {
            wallet: { ...parsedWallet, origin },
            origin,
            discoveredAt: asString(raw.discovered_at),
            updatedAt: asString(raw.updated_at),
          };
        });

      const getWalletsByAddressesSqlite: NonNullable<
        SwarmPersistenceShape["getWalletsByAddresses"]
      > = (addresses) =>
        Effect.sync(() => {
          const out = new Map<string, PersistedWalletRecord>();
          const unique = [...new Set(addresses.filter((a) => a.trim().length > 0))];
          if (unique.length === 0) return out;
          const placeholders = unique.map(() => "?").join(", ");
          const rows = sql
            .exec(`SELECT * FROM wallets WHERE wallet_address IN (${placeholders})`, ...unique)
            .toArray();
          for (const raw of rows) {
            const parsedWallet = safeJsonParse<LeaderboardWalletRow | null>(raw.payload_json, null);
            if (!parsedWallet) continue;
            const addr = asString(raw.wallet_address) || parsedWallet.walletAddress;
            const origin: DataOrigin = asString(raw.origin, "seed") === "live" ? "live" : "seed";
            out.set(addr, {
              wallet: { ...parsedWallet, walletAddress: addr, origin },
              origin,
              discoveredAt: asString(raw.discovered_at),
              updatedAt: asString(raw.updated_at),
            });
          }
          return out;
        });

      const searchWalletsSqlite: NonNullable<SwarmPersistenceShape["searchWallets"]> = (
        query,
        limit = 10,
      ) =>
        listWallets().pipe(
          Effect.map((rows) => {
            const cleaned = query.trim();
            if (cleaned.length === 0) return [];
            const qLower = cleaned.toLowerCase();
            const clamped = Math.min(50, Math.max(1, Math.trunc(limit)));
            const matches = rows.filter((rec) => matchWalletRecordQuery(rec, qLower));
            return sortWalletSearchMatches(matches, cleaned, clamped);
          }),
        );

      const refreshMetaSqlite: NonNullable<SwarmPersistenceShape["refreshMeta"]> = <T>(
        key: string,
      ) => getMeta<T>(key);

      const persistCopyGuardExecTransitionSqlite: NonNullable<
        SwarmPersistenceShape["persistCopyGuardExecTransition"]
      > = (input) =>
        Effect.gen(function* () {
          const prev = yield* getMeta<Partial<CopyGuardExecState>>(COPYGUARD_EXEC_META_KEY);
          const merged = mergeMonotonicCopyGuardExecState(prev, input);
          yield* setMeta(COPYGUARD_EXEC_META_KEY, merged, input.updatedAt);
          return merged;
        });

      return SwarmPersistence.of({
        listProofWall,
        insertProofWallEntry,
        resolveProofWallEntry,
        attemptDeleteProofWallEntry,
        attemptTamperProofWallEntry,
        attemptTamperProofWallId,
        saveFormation,
        listFormations,
        getKv,
        setKv,
        getFunderCache,
        setFunderCache,
        consumeCredits,
        getCreditUsage,
        upsertWallets,
        listWallets,
        getWalletStats: getWalletStatsSqlite,
        getWalletByAddress: getWalletByAddressSqlite,
        getWalletsByAddresses: getWalletsByAddressesSqlite,
        searchWallets: searchWalletsSqlite,
        getMeta,
        setMeta,
        refreshMeta: refreshMetaSqlite,
        persistCopyGuardExecTransition: persistCopyGuardExecTransitionSqlite,
        recordTokenFlows,
        listTokenFlows,
        listPitCrucibleObservations,
        insertPitCrucibleObservation,
        updatePitCrucibleObservation,
        attemptDeletePitCrucibleObservation,
        attemptTamperPitCrucibleObservation,
      });
    });
  }

  static neonPostgresLayer(
    client: NeonSqlClient,
    opts?: NeonPersistenceOptions,
  ): Layer.Layer<SwarmPersistence> {
    return makeNeonPersistenceRuntime(client, opts).layer;
  }
}

export interface NeonPersistenceOptions {
  readonly flushCreditsImmediately?: boolean;
  readonly batchWrites?: boolean;
  readonly priorityWalletAddresses?: ReadonlyArray<string>;
}

export interface NeonPersistenceRuntime {
  readonly layer: Layer.Layer<SwarmPersistence>;
  readonly flushPendingCredits: () => Effect.Effect<void>;
  readonly flushPendingWrites: () => Effect.Effect<void>;
}

function parseJsonColumn<T>(val: unknown): T | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null as T;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return val as T;
    }
  }
  return val as T;
}

function parseJsonObjectColumn<T extends object>(val: unknown): T | null {
  const parsed = parseJsonColumn<unknown>(val);
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as T;
  }
  return null;
}

function mapNeonProofWallRow(raw: Record<string, unknown>): ProofWallRow {
  const base = mapSqlProofWallRow(raw);
  const rawOrigin = asString(raw.origin);
  const origin: DataOrigin =
    rawOrigin === "live" || rawOrigin === "seed"
      ? rawOrigin
      : deriveProofWallOrigin(base.formationKey);
  return {
    ...base,
    origin,
  };
}

function dedupeWalletBatch(
  rows: ReadonlyArray<PersistedWalletRecord>,
): ReadonlyArray<PersistedWalletRecord> {
  const deduped = new Map<string, PersistedWalletRecord>();
  for (const record of rows) {
    const address = record.wallet.walletAddress;
    const existing = deduped.get(address);
    if (existing && existing.origin === "live" && record.origin === "seed") {
      continue;
    }
    const origin: DataOrigin = record.origin;
    deduped.set(address, {
      wallet: { ...record.wallet, origin },
      origin,
      discoveredAt: existing ? existing.discoveredAt : record.discoveredAt,
      updatedAt: record.updatedAt,
    });
  }
  return [...deduped.values()];
}

function dedupeTokenFlowBatch(
  rows: ReadonlyArray<PersistedTokenFlowRow>,
  bucket: TokenFlowBucket,
): ReadonlyArray<PersistedTokenFlowRow> {
  const deduped = new Map<string, PersistedTokenFlowRow>();
  for (const row of rows) {
    const existing = deduped.get(row.flowId);
    if (existing && existing.origin === "live" && row.origin === "seed") {
      continue;
    }
    deduped.set(row.flowId, {
      ...row,
      volumeUsd: Number.isFinite(row.volumeUsd) ? row.volumeUsd : 0,
      blockTs: Math.trunc(row.blockTs),
      bucket,
    });
  }
  return [...deduped.values()];
}

function buildFormationsUnnestQuery(
  rows: ReadonlyArray<PersistedFormationRow>,
): NeonSqlQuery {
  const formationKeys: string[] = [];
  const payloadJsons: string[] = [];
  const updatedAts: string[] = [];
  for (const row of rows) {
    formationKeys.push(row.formationKey);
    payloadJsons.push(JSON.stringify(row));
    updatedAts.push(row.updatedAt);
  }
  return {
    query: `INSERT INTO swarm_formations (formation_key, payload_json, updated_at)
    SELECT * FROM UNNEST($1::text[], $2::jsonb[], $3::text[])
    ON CONFLICT (formation_key) DO UPDATE SET
      payload_json = EXCLUDED.payload_json,
      updated_at = EXCLUDED.updated_at`,
    params: [formationKeys, payloadJsons, updatedAts],
  };
}

function buildMetaUnnestQuery(
  entries: ReadonlyArray<readonly [string, { readonly value: unknown; readonly updatedAt: string }]>,
): NeonSqlQuery {
  const metaKeys: string[] = [];
  const valueJsons: string[] = [];
  const updatedAts: string[] = [];
  for (const [key, entry] of entries) {
    metaKeys.push(key);
    valueJsons.push(JSON.stringify(entry.value ?? null));
    updatedAts.push(entry.updatedAt);
  }
  return {
    query: `INSERT INTO coordinator_meta (meta_key, value_json, updated_at)
    SELECT * FROM UNNEST($1::text[], $2::jsonb[], $3::text[])
    ON CONFLICT (meta_key) DO UPDATE SET
      value_json = EXCLUDED.value_json,
      updated_at = EXCLUDED.updated_at`,
    params: [metaKeys, valueJsons, updatedAts],
  };
}

function buildFundersUnnestQuery(
  rows: ReadonlyArray<FirstFunderResult>,
  cachedAtMs: number,
): NeonSqlQuery {
  const walletAddresses: string[] = [];
  const payloadJsons: string[] = [];
  const cachedAts: number[] = [];
  const ts = Math.trunc(cachedAtMs);
  for (const row of rows) {
    walletAddresses.push(row.walletAddress);
    payloadJsons.push(JSON.stringify(row));
    cachedAts.push(ts);
  }
  return {
    query: `INSERT INTO funder_cache (wallet_address, payload_json, cached_at)
    SELECT * FROM UNNEST($1::text[], $2::jsonb[], $3::bigint[])
    ON CONFLICT (wallet_address) DO UPDATE SET
      payload_json = EXCLUDED.payload_json,
      cached_at = EXCLUDED.cached_at`,
    params: [walletAddresses, payloadJsons, cachedAts],
  };
}

function buildWalletsUnnestQuery(
  deduped: ReadonlyArray<PersistedWalletRecord>,
): NeonSqlQuery {
  const walletAddresses: string[] = [];
  const origins: string[] = [];
  const provens: boolean[] = [];
  const tiers: string[] = [];
  const skillScores: number[] = [];
  const realizedPnlUsds: number[] = [];
  const payloadJsons: string[] = [];
  const discoveredAts: string[] = [];
  const updatedAts: string[] = [];
  const epistemicVerdicts: string[] = [];
  const ledgerCoverageBpss: number[] = [];
  const top1ConcentrationBpss: number[] = [];
  const recentClosedLots14ds: number[] = [];
  const heldBagDrawdownBpss: Array<number | null> = [];

  for (const record of deduped) {
    const w = record.wallet;
    walletAddresses.push(w.walletAddress);
    origins.push(record.origin);
    provens.push(Boolean(w.proven));
    tiers.push(w.tier);
    skillScores.push(Math.round(Number.isFinite(w.skillScore) ? w.skillScore : 0));
    realizedPnlUsds.push(Number.isFinite(w.realizedPnlUsd) ? w.realizedPnlUsd : 0);
    payloadJsons.push(JSON.stringify(w));
    discoveredAts.push(record.discoveredAt);
    updatedAts.push(record.updatedAt);
    epistemicVerdicts.push(w.epistemicVerdict ?? (w.proven ? "ACTIVE_VERIFIED" : "UNMEASURED"));
    ledgerCoverageBpss.push(
      Math.trunc(Number.isFinite(w.ledgerCoverageBps) ? w.ledgerCoverageBps : 0),
    );
    top1ConcentrationBpss.push(
      Math.trunc(Number.isFinite(w.top1ConcentrationBps) ? w.top1ConcentrationBps : 0),
    );
    recentClosedLots14ds.push(
      Math.trunc(Number.isFinite(w.recentClosedLots14d) ? w.recentClosedLots14d : 0),
    );
    heldBagDrawdownBpss.push(
      w.heldBagDrawdownBps !== null && w.heldBagDrawdownBps !== undefined
        ? Math.trunc(w.heldBagDrawdownBps)
        : null,
    );
  }

  return {
    query: `INSERT INTO wallets (
      wallet_address,
      origin,
      proven,
      tier,
      skill_score,
      realized_pnl_usd,
      payload_json,
      discovered_at,
      updated_at,
      epistemic_verdict,
      ledger_coverage_bps,
      top1_concentration_bps,
      recent_closed_lots_14d,
      held_bag_drawdown_bps
    )
    SELECT * FROM UNNEST(
      $1::text[],
      $2::text[],
      $3::boolean[],
      $4::text[],
      $5::integer[],
      $6::double precision[],
      $7::jsonb[],
      $8::text[],
      $9::text[],
      $10::text[],
      $11::integer[],
      $12::integer[],
      $13::integer[],
      $14::integer[]
    )
    ON CONFLICT (wallet_address) DO UPDATE SET
      origin = EXCLUDED.origin,
      proven = EXCLUDED.proven,
      tier = EXCLUDED.tier,
      skill_score = EXCLUDED.skill_score,
      realized_pnl_usd = EXCLUDED.realized_pnl_usd,
      payload_json = EXCLUDED.payload_json,
      updated_at = EXCLUDED.updated_at,
      epistemic_verdict = EXCLUDED.epistemic_verdict,
      ledger_coverage_bps = EXCLUDED.ledger_coverage_bps,
      top1_concentration_bps = EXCLUDED.top1_concentration_bps,
      recent_closed_lots_14d = EXCLUDED.recent_closed_lots_14d,
      held_bag_drawdown_bps = EXCLUDED.held_bag_drawdown_bps
    WHERE EXCLUDED.origin = 'live' OR wallets.origin = 'seed'`,
    params: [
      walletAddresses,
      origins,
      provens,
      tiers,
      skillScores,
      realizedPnlUsds,
      payloadJsons,
      discoveredAts,
      updatedAts,
      epistemicVerdicts,
      ledgerCoverageBpss,
      top1ConcentrationBpss,
      recentClosedLots14ds,
      heldBagDrawdownBpss,
    ],
  };
}

function buildPitCrucibleInsertUnnestQuery(
  rows: ReadonlyArray<PersistedPitCrucibleRow>,
): NeonSqlQuery {
  const observationIds: string[] = [];
  const walletAddresses: string[] = [];
  const epistemicVerdicts: string[] = [];
  const tokenMints: string[] = [];
  const tokenSymbols: string[] = [];
  const signalTss: number[] = [];
  const t0RecordedAts: number[] = [];
  const t0EntryOutRaws: string[] = [];
  const t0RtImpactBpss: number[] = [];
  const phases: string[] = [];
  const h15mStatuses: string[] = [];
  const h15mTss: Array<number | null> = [];
  const h15mExitUsdcRaws: Array<number | null> = [];
  const h15mNetReturnBpss: Array<number | null> = [];
  const h4hStatuses: string[] = [];
  const h4hTss: Array<number | null> = [];
  const h4hExitUsdcRaws: Array<number | null> = [];
  const h4hNetReturnBpss: Array<number | null> = [];
  const h24hStatuses: string[] = [];
  const h24hTss: Array<number | null> = [];
  const h24hExitUsdcRaws: Array<number | null> = [];
  const h24hNetReturnBpss: Array<number | null> = [];
  const clocks: number[] = [];

  for (const row of rows) {
    observationIds.push(row.observationId);
    walletAddresses.push(row.walletAddress);
    epistemicVerdicts.push(row.epistemicVerdict);
    tokenMints.push(row.tokenMint);
    tokenSymbols.push(row.tokenSymbol);
    signalTss.push(Math.trunc(row.signalTs));
    t0RecordedAts.push(Math.trunc(row.t0RecordedAt));
    t0EntryOutRaws.push(row.t0EntryOutRaw);
    t0RtImpactBpss.push(Math.trunc(row.t0RtImpactBps));
    phases.push(row.phase);
    h15mStatuses.push(row.h15mStatus);
    h15mTss.push(row.h15mTs !== null ? Math.trunc(row.h15mTs) : null);
    h15mExitUsdcRaws.push(row.h15mExitUsdcRaw !== null ? Math.trunc(row.h15mExitUsdcRaw) : null);
    h15mNetReturnBpss.push(row.h15mNetReturnBps !== null ? Math.trunc(row.h15mNetReturnBps) : null);
    h4hStatuses.push(row.h4hStatus);
    h4hTss.push(row.h4hTs !== null ? Math.trunc(row.h4hTs) : null);
    h4hExitUsdcRaws.push(row.h4hExitUsdcRaw !== null ? Math.trunc(row.h4hExitUsdcRaw) : null);
    h4hNetReturnBpss.push(row.h4hNetReturnBps !== null ? Math.trunc(row.h4hNetReturnBps) : null);
    h24hStatuses.push(row.h24hStatus);
    h24hTss.push(row.h24hTs !== null ? Math.trunc(row.h24hTs) : null);
    h24hExitUsdcRaws.push(row.h24hExitUsdcRaw !== null ? Math.trunc(row.h24hExitUsdcRaw) : null);
    h24hNetReturnBpss.push(row.h24hNetReturnBps !== null ? Math.trunc(row.h24hNetReturnBps) : null);
    clocks.push(Math.trunc(row.clock));
  }

  return {
    query: `INSERT INTO pit_crucible_observations (
      observation_id,
      wallet_address,
      epistemic_verdict,
      token_mint,
      token_symbol,
      signal_ts,
      t0_recorded_at,
      t0_entry_out_raw,
      t0_rt_impact_bps,
      phase,
      h15m_status,
      h15m_ts,
      h15m_exit_usdc_raw,
      h15m_net_return_bps,
      h4h_status,
      h4h_ts,
      h4h_exit_usdc_raw,
      h4h_net_return_bps,
      h24h_status,
      h24h_ts,
      h24h_exit_usdc_raw,
      h24h_net_return_bps,
      clock
    )
    SELECT * FROM UNNEST(
      $1::text[],
      $2::text[],
      $3::text[],
      $4::text[],
      $5::text[],
      $6::bigint[],
      $7::bigint[],
      $8::text[],
      $9::integer[],
      $10::text[],
      $11::text[],
      $12::bigint[],
      $13::bigint[],
      $14::integer[],
      $15::text[],
      $16::bigint[],
      $17::bigint[],
      $18::integer[],
      $19::text[],
      $20::bigint[],
      $21::bigint[],
      $22::integer[],
      $23::bigint[]
    )
    ON CONFLICT (observation_id) DO NOTHING`,
    params: [
      observationIds,
      walletAddresses,
      epistemicVerdicts,
      tokenMints,
      tokenSymbols,
      signalTss,
      t0RecordedAts,
      t0EntryOutRaws,
      t0RtImpactBpss,
      phases,
      h15mStatuses,
      h15mTss,
      h15mExitUsdcRaws,
      h15mNetReturnBpss,
      h4hStatuses,
      h4hTss,
      h4hExitUsdcRaws,
      h4hNetReturnBpss,
      h24hStatuses,
      h24hTss,
      h24hExitUsdcRaws,
      h24hNetReturnBpss,
      clocks,
    ],
  };
}

function buildPitCrucibleUpdateUnnestQuery(
  rows: ReadonlyArray<PersistedPitCrucibleRow>,
): NeonSqlQuery {
  const observationIds: string[] = [];
  const phases: string[] = [];
  const h15mStatuses: string[] = [];
  const h15mTss: Array<number | null> = [];
  const h15mExitUsdcRaws: Array<number | null> = [];
  const h15mNetReturnBpss: Array<number | null> = [];
  const h4hStatuses: string[] = [];
  const h4hTss: Array<number | null> = [];
  const h4hExitUsdcRaws: Array<number | null> = [];
  const h4hNetReturnBpss: Array<number | null> = [];
  const h24hStatuses: string[] = [];
  const h24hTss: Array<number | null> = [];
  const h24hExitUsdcRaws: Array<number | null> = [];
  const h24hNetReturnBpss: Array<number | null> = [];
  const clocks: number[] = [];

  for (const row of rows) {
    observationIds.push(row.observationId);
    phases.push(row.phase);
    h15mStatuses.push(row.h15mStatus);
    h15mTss.push(row.h15mTs !== null ? Math.trunc(row.h15mTs) : null);
    h15mExitUsdcRaws.push(row.h15mExitUsdcRaw !== null ? Math.trunc(row.h15mExitUsdcRaw) : null);
    h15mNetReturnBpss.push(row.h15mNetReturnBps !== null ? Math.trunc(row.h15mNetReturnBps) : null);
    h4hStatuses.push(row.h4hStatus);
    h4hTss.push(row.h4hTs !== null ? Math.trunc(row.h4hTs) : null);
    h4hExitUsdcRaws.push(row.h4hExitUsdcRaw !== null ? Math.trunc(row.h4hExitUsdcRaw) : null);
    h4hNetReturnBpss.push(row.h4hNetReturnBps !== null ? Math.trunc(row.h4hNetReturnBps) : null);
    h24hStatuses.push(row.h24hStatus);
    h24hTss.push(row.h24hTs !== null ? Math.trunc(row.h24hTs) : null);
    h24hExitUsdcRaws.push(row.h24hExitUsdcRaw !== null ? Math.trunc(row.h24hExitUsdcRaw) : null);
    h24hNetReturnBpss.push(row.h24hNetReturnBps !== null ? Math.trunc(row.h24hNetReturnBps) : null);
    clocks.push(Math.trunc(row.clock));
  }

  return {
    query: `UPDATE pit_crucible_observations AS t
    SET phase = v.phase,
        h15m_status = v.h15m_status,
        h15m_ts = v.h15m_ts,
        h15m_exit_usdc_raw = v.h15m_exit_usdc_raw,
        h15m_net_return_bps = v.h15m_net_return_bps,
        h4h_status = v.h4h_status,
        h4h_ts = v.h4h_ts,
        h4h_exit_usdc_raw = v.h4h_exit_usdc_raw,
        h4h_net_return_bps = v.h4h_net_return_bps,
        h24h_status = v.h24h_status,
        h24h_ts = v.h24h_ts,
        h24h_exit_usdc_raw = v.h24h_exit_usdc_raw,
        h24h_net_return_bps = v.h24h_net_return_bps,
        clock = v.clock
    FROM UNNEST(
      $1::text[],
      $2::text[],
      $3::text[],
      $4::bigint[],
      $5::bigint[],
      $6::integer[],
      $7::text[],
      $8::bigint[],
      $9::bigint[],
      $10::integer[],
      $11::text[],
      $12::bigint[],
      $13::bigint[],
      $14::integer[],
      $15::bigint[]
    ) AS v(
      observation_id,
      phase,
      h15m_status,
      h15m_ts,
      h15m_exit_usdc_raw,
      h15m_net_return_bps,
      h4h_status,
      h4h_ts,
      h4h_exit_usdc_raw,
      h4h_net_return_bps,
      h24h_status,
      h24h_ts,
      h24h_exit_usdc_raw,
      h24h_net_return_bps,
      clock
    )
    WHERE t.observation_id = v.observation_id`,
    params: [
      observationIds,
      phases,
      h15mStatuses,
      h15mTss,
      h15mExitUsdcRaws,
      h15mNetReturnBpss,
      h4hStatuses,
      h4hTss,
      h4hExitUsdcRaws,
      h4hNetReturnBpss,
      h24hStatuses,
      h24hTss,
      h24hExitUsdcRaws,
      h24hNetReturnBpss,
      clocks,
    ],
  };
}

function buildCreditUsageUnnestQuery(
  entries: ReadonlyArray<
    readonly [string, { readonly globalDelta: number; readonly diagnoseDelta: number }]
  >,
  updatedAtIso: string,
): NeonSqlQuery {
  const dayUtcs: string[] = [];
  const globalDeltas: number[] = [];
  const diagnoseDeltas: number[] = [];
  const updatedAts: string[] = [];
  for (const [dayUtc, delta] of entries) {
    dayUtcs.push(dayUtc);
    globalDeltas.push(delta.globalDelta);
    diagnoseDeltas.push(delta.diagnoseDelta);
    updatedAts.push(updatedAtIso);
  }
  return {
    query: `INSERT INTO coingecko_credit_usage (day_utc, global_used, diagnose_used, updated_at)
    SELECT * FROM UNNEST($1::text[], $2::integer[], $3::integer[], $4::text[])
    ON CONFLICT (day_utc) DO UPDATE SET
      global_used = coingecko_credit_usage.global_used + EXCLUDED.global_used,
      diagnose_used = coingecko_credit_usage.diagnose_used + EXCLUDED.diagnose_used,
      updated_at = EXCLUDED.updated_at
    RETURNING day_utc, global_used, diagnose_used`,
    params: [dayUtcs, globalDeltas, diagnoseDeltas, updatedAts],
  };
}

function buildTokenFlowUnnestQuery(
  table: "proven_token_flows" | "wallet_token_flows",
  rows: ReadonlyArray<PersistedTokenFlowRow>,
): NeonSqlQuery {
  const flowIds: string[] = [];
  const walletAddresses: string[] = [];
  const tokenMints: string[] = [];
  const tokenSymbols: string[] = [];
  const kinds: string[] = [];
  const volumeUsds: number[] = [];
  const blockTss: number[] = [];
  const origins: string[] = [];
  const recordedAts: string[] = [];

  for (const row of rows) {
    flowIds.push(row.flowId);
    walletAddresses.push(row.walletAddress);
    tokenMints.push(row.tokenMint);
    tokenSymbols.push(row.tokenSymbol);
    kinds.push(row.kind);
    volumeUsds.push(Number.isFinite(row.volumeUsd) ? row.volumeUsd : 0);
    blockTss.push(Math.trunc(row.blockTs));
    origins.push(row.origin);
    recordedAts.push(row.recordedAt);
  }

  return {
    query: `INSERT INTO ${table} (
      flow_id,
      wallet_address,
      token_mint,
      token_symbol,
      kind,
      volume_usd,
      block_ts,
      origin,
      recorded_at
    )
    SELECT * FROM UNNEST(
      $1::text[],
      $2::text[],
      $3::text[],
      $4::text[],
      $5::text[],
      $6::double precision[],
      $7::bigint[],
      $8::text[],
      $9::text[]
    )
    ON CONFLICT (flow_id) DO UPDATE SET
      wallet_address = EXCLUDED.wallet_address,
      token_mint = EXCLUDED.token_mint,
      token_symbol = EXCLUDED.token_symbol,
      kind = EXCLUDED.kind,
      volume_usd = EXCLUDED.volume_usd,
      block_ts = EXCLUDED.block_ts,
      origin = EXCLUDED.origin,
      recorded_at = EXCLUDED.recorded_at
    WHERE EXCLUDED.origin = 'live' OR ${table}.origin = 'seed'`,
    params: [
      flowIds,
      walletAddresses,
      tokenMints,
      tokenSymbols,
      kinds,
      volumeUsds,
      blockTss,
      origins,
      recordedAts,
    ],
  };
}

export async function acquireNeonWorkerLock(
  client: NeonSqlClient,
  lockName: string,
  holder: string,
  ttlMs: number,
): Promise<boolean> {
  const nowMs = Date.now();
  const lockedUntilMs = nowMs + Math.max(0, Math.trunc(ttlMs));
  const rows = await client.query(
    `INSERT INTO worker_locks (lock_name, holder, locked_until_ms)
     VALUES ($1, $2, $3)
     ON CONFLICT (lock_name) DO UPDATE
     SET holder = EXCLUDED.holder, locked_until_ms = EXCLUDED.locked_until_ms
     WHERE worker_locks.locked_until_ms < $4 OR worker_locks.holder = $2
     RETURNING holder`,
    [lockName, holder, lockedUntilMs, nowMs],
  );
  return rows.length > 0;
}

export async function releaseNeonWorkerLock(
  client: NeonSqlClient,
  lockName: string,
  holder: string,
): Promise<void> {
  try {
    await client.query(
      "DELETE FROM worker_locks WHERE lock_name = $1 AND holder = $2",
      [lockName, holder],
    );
  } catch {
    // Best-effort release; expired leases are reclaimed automatically.
  }
}

export function makeNeonPersistenceRuntime(
  client: NeonSqlClient,
  opts?: NeonPersistenceOptions,
): NeonPersistenceRuntime {
  const flushCreditsImmediately = opts?.flushCreditsImmediately ?? true;
  const batchWrites = opts?.batchWrites ?? !flushCreditsImmediately;
  const priorityWalletAddresses = [
    ...new Set(
      (opts?.priorityWalletAddresses ?? DEFAULT_SEED_WALLET_ADDRESSES)
        .map((addr) => addr.trim())
        .filter((addr) => addr.length > 0),
    ),
  ];
  const pendingCreditDeltas = new Map<string, { globalDelta: number; diagnoseDelta: number }>();
  let activeCreditUsageRef: Ref.Ref<
    Map<string, { readonly globalUsed: number; readonly diagnoseUsed: number }>
  > | null = null;
  let dirtyFormationsRef: Ref.Ref<Map<string, PersistedFormationRow>> | null = null;
  let dirtyMetaRef: Ref.Ref<
    Map<string, { readonly value: unknown; readonly updatedAt: string }>
  > | null = null;
  let dirtyFundersRef: Ref.Ref<Map<string, FirstFunderResult>> | null = null;
  let dirtyWalletsRef: Ref.Ref<Map<string, PersistedWalletRecord>> | null = null;
  let dirtyProvenFlowsRef: Ref.Ref<Map<string, PersistedTokenFlowRow>> | null = null;
  let dirtyBotFlowsRef: Ref.Ref<Map<string, PersistedTokenFlowRow>> | null = null;
  let dirtyPitInsertsRef: Ref.Ref<Map<string, PersistedPitCrucibleRow>> | null = null;
  let dirtyPitUpdatesRef: Ref.Ref<Map<string, PersistedPitCrucibleRow>> | null = null;

  const clearFlushedMapKeys = <V>(
    ref: Ref.Ref<Map<string, V>> | null,
    flushed: ReadonlyMap<string, V>,
  ): Effect.Effect<void> =>
    ref === null || flushed.size === 0
      ? Effect.void
      : Ref.update(ref, (prev) => {
          const next = new Map(prev);
          for (const [key, val] of flushed.entries()) {
            if (next.get(key) === val) {
              next.delete(key);
            }
          }
          return next;
        });

  const flushPendingWrites = (): Effect.Effect<void> =>
    Effect.gen(function* () {
      const formationsSnapshot = dirtyFormationsRef
        ? yield* Ref.get(dirtyFormationsRef)
        : new Map<string, PersistedFormationRow>();
      const metaSnapshot = dirtyMetaRef
        ? yield* Ref.get(dirtyMetaRef)
        : new Map<string, { readonly value: unknown; readonly updatedAt: string }>();
      const fundersSnapshot = dirtyFundersRef
        ? yield* Ref.get(dirtyFundersRef)
        : new Map<string, FirstFunderResult>();
      const walletsSnapshot = dirtyWalletsRef
        ? yield* Ref.get(dirtyWalletsRef)
        : new Map<string, PersistedWalletRecord>();
      const provenFlowsSnapshot = dirtyProvenFlowsRef
        ? yield* Ref.get(dirtyProvenFlowsRef)
        : new Map<string, PersistedTokenFlowRow>();
      const botFlowsSnapshot = dirtyBotFlowsRef
        ? yield* Ref.get(dirtyBotFlowsRef)
        : new Map<string, PersistedTokenFlowRow>();
      const pitInsertsSnapshot = dirtyPitInsertsRef
        ? yield* Ref.get(dirtyPitInsertsRef)
        : new Map<string, PersistedPitCrucibleRow>();
      const pitUpdatesSnapshot = dirtyPitUpdatesRef
        ? yield* Ref.get(dirtyPitUpdatesRef)
        : new Map<string, PersistedPitCrucibleRow>();
      const creditEntries = [...pendingCreditDeltas.entries()]
        .filter(([, delta]) => delta.globalDelta > 0 || delta.diagnoseDelta > 0)
        .map(
          ([dayUtc, delta]) =>
            [
              dayUtc,
              { globalDelta: delta.globalDelta, diagnoseDelta: delta.diagnoseDelta },
            ] as const,
        );

      const queries: NeonSqlQuery[] = [];
      if (formationsSnapshot.size > 0) {
        queries.push(buildFormationsUnnestQuery([...formationsSnapshot.values()]));
      }
      if (metaSnapshot.size > 0) {
        queries.push(buildMetaUnnestQuery([...metaSnapshot.entries()]));
      }
      if (fundersSnapshot.size > 0) {
        queries.push(buildFundersUnnestQuery([...fundersSnapshot.values()], Date.now()));
      }
      if (walletsSnapshot.size > 0) {
        queries.push(buildWalletsUnnestQuery([...walletsSnapshot.values()]));
      }
      if (provenFlowsSnapshot.size > 0) {
        queries.push(
          buildTokenFlowUnnestQuery("proven_token_flows", [...provenFlowsSnapshot.values()]),
        );
      }
      if (botFlowsSnapshot.size > 0) {
        queries.push(
          buildTokenFlowUnnestQuery("wallet_token_flows", [...botFlowsSnapshot.values()]),
        );
      }
      if (pitInsertsSnapshot.size > 0) {
        queries.push(buildPitCrucibleInsertUnnestQuery([...pitInsertsSnapshot.values()]));
      }
      if (pitUpdatesSnapshot.size > 0) {
        queries.push(buildPitCrucibleUpdateUnnestQuery([...pitUpdatesSnapshot.values()]));
      }

      let creditQueryIndex = -1;
      if (creditEntries.length > 0) {
        creditQueryIndex = queries.length;
        queries.push(buildCreditUsageUnnestQuery(creditEntries, new Date().toISOString()));
      }

      if (queries.length === 0) {
        return;
      }

      const results = yield* Effect.promise(() => client.transaction(queries));

      yield* clearFlushedMapKeys(dirtyFormationsRef, formationsSnapshot);
      yield* clearFlushedMapKeys(dirtyMetaRef, metaSnapshot);
      yield* clearFlushedMapKeys(dirtyFundersRef, fundersSnapshot);
      yield* clearFlushedMapKeys(dirtyWalletsRef, walletsSnapshot);
      yield* clearFlushedMapKeys(dirtyProvenFlowsRef, provenFlowsSnapshot);
      yield* clearFlushedMapKeys(dirtyBotFlowsRef, botFlowsSnapshot);
      yield* clearFlushedMapKeys(dirtyPitInsertsRef, pitInsertsSnapshot);
      yield* clearFlushedMapKeys(dirtyPitUpdatesRef, pitUpdatesSnapshot);

      if (creditEntries.length > 0) {
        for (const [dayUtc, flushed] of creditEntries) {
          const current = pendingCreditDeltas.get(dayUtc);
          if (!current) continue;
          const remainingGlobal = Math.max(0, current.globalDelta - flushed.globalDelta);
          const remainingDiagnose = Math.max(0, current.diagnoseDelta - flushed.diagnoseDelta);
          if (remainingGlobal === 0 && remainingDiagnose === 0) {
            pendingCreditDeltas.delete(dayUtc);
          } else {
            pendingCreditDeltas.set(dayUtc, {
              globalDelta: remainingGlobal,
              diagnoseDelta: remainingDiagnose,
            });
          }
        }

        const updatedRows = creditQueryIndex >= 0 ? (results[creditQueryIndex] ?? []) : [];
        if (activeCreditUsageRef && updatedRows.length > 0) {
          yield* Ref.update(activeCreditUsageRef, (prev) => {
            const next = new Map(prev);
            for (const row of updatedRows) {
              const dayUtc = asString(row.day_utc);
              if (!dayUtc) continue;
              const pending = pendingCreditDeltas.get(dayUtc);
              next.set(dayUtc, {
                globalUsed: Math.trunc(asNumber(row.global_used, 0)) + (pending?.globalDelta ?? 0),
                diagnoseUsed:
                  Math.trunc(asNumber(row.diagnose_used, 0)) + (pending?.diagnoseDelta ?? 0),
              });
            }
            return next;
          });
        }
      }
    });

  const flushPendingCredits = (): Effect.Effect<void> =>
    Effect.gen(function* () {
      const entries = [...pendingCreditDeltas.entries()].filter(
        ([, delta]) => delta.globalDelta > 0 || delta.diagnoseDelta > 0,
      );
      if (entries.length === 0) {
        return;
      }

      const nowIso = new Date().toISOString();
      const upsertSql = `INSERT INTO coingecko_credit_usage (day_utc, global_used, diagnose_used, updated_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (day_utc) DO UPDATE SET
          global_used = coingecko_credit_usage.global_used + EXCLUDED.global_used,
          diagnose_used = coingecko_credit_usage.diagnose_used + EXCLUDED.diagnose_used,
          updated_at = EXCLUDED.updated_at
        RETURNING day_utc, global_used, diagnose_used`;

      const updatedRows: Array<Record<string, unknown>> = [];
      if (entries.length === 1) {
        const [dayUtc, delta] = entries[0]!;
        const rows = yield* Effect.promise(() =>
          client.query(upsertSql, [dayUtc, delta.globalDelta, delta.diagnoseDelta, nowIso]),
        );
        updatedRows.push(...rows);
      } else {
        const results = yield* Effect.promise(() =>
          client.transaction(
            entries.map(([dayUtc, delta]) => ({
              query: upsertSql,
              params: [dayUtc, delta.globalDelta, delta.diagnoseDelta, nowIso],
            })),
          ),
        );
        for (const rows of results) {
          updatedRows.push(...rows);
        }
      }

      for (const [dayUtc, flushed] of entries) {
        const current = pendingCreditDeltas.get(dayUtc);
        if (!current) continue;
        const remainingGlobal = Math.max(0, current.globalDelta - flushed.globalDelta);
        const remainingDiagnose = Math.max(0, current.diagnoseDelta - flushed.diagnoseDelta);
        if (remainingGlobal === 0 && remainingDiagnose === 0) {
          pendingCreditDeltas.delete(dayUtc);
        } else {
          pendingCreditDeltas.set(dayUtc, {
            globalDelta: remainingGlobal,
            diagnoseDelta: remainingDiagnose,
          });
        }
      }

      if (activeCreditUsageRef && updatedRows.length > 0) {
        yield* Ref.update(activeCreditUsageRef, (prev) => {
          const next = new Map(prev);
          for (const row of updatedRows) {
            const dayUtc = asString(row.day_utc);
            if (!dayUtc) continue;
            const pending = pendingCreditDeltas.get(dayUtc);
            next.set(dayUtc, {
              globalUsed: Math.trunc(asNumber(row.global_used, 0)) + (pending?.globalDelta ?? 0),
              diagnoseUsed:
                Math.trunc(asNumber(row.diagnose_used, 0)) + (pending?.diagnoseDelta ?? 0),
            });
          }
          return next;
        });
      }
    });

  const layer: Layer.Layer<SwarmPersistence> = Layer.effect(
    SwarmPersistence,
    Effect.gen(function* () {
      const todayUtc = currentUtcDay();
      const activePredicate =
        priorityWalletAddresses.length > 0
          ? "epistemic_verdict = 'ACTIVE_VERIFIED' OR proven = TRUE OR origin = 'seed' OR wallet_address = ANY($1::text[])"
          : "epistemic_verdict = 'ACTIVE_VERIFIED' OR proven = TRUE OR origin = 'seed'";
      const bootstrapWalletsQuery: NeonSqlQuery = {
        query: `WITH active_rows AS (
              SELECT wallet_address, origin, payload_json, discovered_at, updated_at
              FROM wallets
              WHERE ${activePredicate}
            ),
            other_rows AS (
              SELECT wallet_address, origin, payload_json, discovered_at, updated_at
              FROM wallets
              WHERE NOT (${activePredicate})
              ORDER BY
                CASE WHEN epistemic_verdict = 'PARTIAL_OFF_DEX' THEN 0 ELSE 1 END ASC,
                updated_at DESC,
                skill_score DESC
              LIMIT GREATEST(0, ${NEON_BOOTSTRAP_WALLET_LIMIT} - (SELECT COUNT(*) FROM active_rows))
            ),
            hydrated AS (
              SELECT
                wallet_address,
                origin,
                payload_json,
                discovered_at,
                updated_at,
                NULL::text AS agg_origin,
                NULL::text AS agg_verdict,
                NULL::boolean AS agg_proven,
                NULL::text AS agg_tier,
                NULL::boolean AS agg_is_mm,
                NULL::text AS agg_leak,
                NULL::bigint AS agg_count,
                0 AS is_agg
              FROM active_rows
              UNION ALL
              SELECT
                wallet_address,
                origin,
                payload_json,
                discovered_at,
                updated_at,
                NULL::text AS agg_origin,
                NULL::text AS agg_verdict,
                NULL::boolean AS agg_proven,
                NULL::text AS agg_tier,
                NULL::boolean AS agg_is_mm,
                NULL::text AS agg_leak,
                NULL::bigint AS agg_count,
                0 AS is_agg
              FROM other_rows
            ),
            agg AS (
              SELECT
                NULL::text AS wallet_address,
                NULL::text AS origin,
                NULL::jsonb AS payload_json,
                NULL::text AS discovered_at,
                NULL::text AS updated_at,
                origin AS agg_origin,
                epistemic_verdict AS agg_verdict,
                proven AS agg_proven,
                tier AS agg_tier,
                CASE WHEN LOWER(COALESCE(payload_json->>'isMarketMakerOrArb', '')) = 'true' THEN TRUE ELSE FALSE END AS agg_is_mm,
                COALESCE(payload_json->>'leakArchetype', '') AS agg_leak,
                COUNT(*)::bigint AS agg_count,
                1 AS is_agg
              FROM wallets
              GROUP BY
                origin,
                epistemic_verdict,
                proven,
                tier,
                CASE WHEN LOWER(COALESCE(payload_json->>'isMarketMakerOrArb', '')) = 'true' THEN TRUE ELSE FALSE END,
                COALESCE(payload_json->>'leakArchetype', '')
            )
            SELECT * FROM hydrated
            UNION ALL
            SELECT * FROM agg`,
        ...(priorityWalletAddresses.length > 0 ? { params: [priorityWalletAddresses] } : {}),
      };
      const bootstrapResults = yield* Effect.promise(() =>
        client.transaction([
          { query: "SELECT formation_key, payload_json FROM swarm_formations ORDER BY updated_at DESC" },
          { query: "SELECT * FROM proof_wall_entries ORDER BY id ASC" },
          bootstrapWalletsQuery,
          { query: "SELECT meta_key, value_json FROM coordinator_meta" },
          {
            query: `SELECT * FROM proven_token_flows ORDER BY block_ts DESC, flow_id DESC LIMIT ${MAX_PROVEN_TOKEN_FLOWS}`,
          },
          {
            query: `SELECT * FROM wallet_token_flows ORDER BY block_ts DESC, flow_id DESC LIMIT ${MAX_BOT_TOKEN_FLOWS}`,
          },
          {
            query:
              "SELECT day_utc, global_used, diagnose_used FROM coingecko_credit_usage WHERE day_utc = $1",
            params: [todayUtc],
          },
          {
            query: `SELECT wallet_address, payload_json FROM funder_cache ORDER BY cached_at DESC LIMIT ${NEON_BOOTSTRAP_FUNDER_LIMIT}`,
          },
          {
            query:
              "SELECT * FROM pit_crucible_observations ORDER BY t0_recorded_at DESC, observation_id ASC LIMIT 500",
          },
        ]),
      );

      const initialFormations = new Map<string, PersistedFormationRow>();
      for (const raw of bootstrapResults[0] ?? []) {
        const parsed = parseJsonObjectColumn<PersistedFormationRow>(raw.payload_json);
        if (!parsed) continue;
        const formationKey = asString(raw.formation_key) || parsed.formationKey;
        if (!formationKey) continue;
        initialFormations.set(formationKey, { ...parsed, formationKey });
      }

      const initialProofWall: ProofWallRow[] = (bootstrapResults[1] ?? []).map(mapNeonProofWallRow);

      const initialWallets = new Map<string, PersistedWalletRecord>();
      let sqlAggAcc = makeEmptyWalletAggregateStats(false);
      let sawSqlAggRows = false;
      for (const raw of bootstrapResults[2] ?? []) {
        if (Math.trunc(asNumber(raw.is_agg, 0)) === 1) {
          sawSqlAggRows = true;
          const cnt = Math.max(0, Math.trunc(asNumber(raw.agg_count, 0)));
          if (cnt === 0) continue;
          const aggOrigin: DataOrigin = asString(raw.agg_origin, "seed") === "live" ? "live" : "seed";
          const aggProven =
            raw.agg_proven === true || raw.agg_proven === "true" || raw.agg_proven === "t";
          const aggVerdict = normalizeVerdictForStats(raw.agg_verdict, aggProven);
          const aggTier = asString(raw.agg_tier, "C");
          const aggIsMm =
            raw.agg_is_mm === true || raw.agg_is_mm === "true" || raw.agg_is_mm === "t";
          const aggLeak = asString(raw.agg_leak, "");
          sqlAggAcc = applyStatsBucketDelta(
            sqlAggAcc,
            {
              origin: aggOrigin,
              verdict: aggVerdict,
              proven: aggProven,
              tier: aggTier,
              isMarketMakerOrArb: aggIsMm,
              leakArchetype: aggLeak,
            },
            cnt,
          );
          continue;
        }
        const rec = parseNeonWalletRow(raw);
        if (!rec) continue;
        initialWallets.set(rec.wallet.walletAddress, rec);
      }
      const walletsHydratedCapped = sawSqlAggRows && sqlAggAcc.total > initialWallets.size;
      const initialWalletStats: WalletAggregateStats | null = sawSqlAggRows
        ? {
            ...sqlAggAcc,
            hydratedCapped: walletsHydratedCapped,
            ...(priorityWalletAddresses.length > 0
              ? { checkedBootstrapAddresses: priorityWalletAddresses }
              : {}),
          }
        : null;

      const initialMeta = new Map<string, unknown>();
      for (const raw of bootstrapResults[3] ?? []) {
        const metaKey = asString(raw.meta_key);
        if (!metaKey) continue;
        const parsedValue = parseJsonColumn<unknown>(raw.value_json);
        if (parsedValue !== undefined) {
          initialMeta.set(metaKey, parsedValue);
        }
      }

      const initialProvenFlows = new Map<string, PersistedTokenFlowRow>();
      for (const raw of bootstrapResults[4] ?? []) {
        const flow = mapSqlTokenFlowRow(raw, "proven");
        if (flow.flowId) {
          initialProvenFlows.set(flow.flowId, flow);
        }
      }

      const initialBotFlows = new Map<string, PersistedTokenFlowRow>();
      for (const raw of bootstrapResults[5] ?? []) {
        const flow = mapSqlTokenFlowRow(raw, "bot");
        if (flow.flowId) {
          initialBotFlows.set(flow.flowId, flow);
        }
      }

      const initialCredits = new Map<
        string,
        { readonly globalUsed: number; readonly diagnoseUsed: number }
      >();
      for (const raw of bootstrapResults[6] ?? []) {
        const dayUtc = asString(raw.day_utc) || todayUtc;
        initialCredits.set(dayUtc, {
          globalUsed: Math.trunc(asNumber(raw.global_used, 0)),
          diagnoseUsed: Math.trunc(asNumber(raw.diagnose_used, 0)),
        });
      }

      const initialFunderCache = new Map<string, FirstFunderResult>();
      const rawFunderRows = bootstrapResults[7] ?? [];
      for (const raw of rawFunderRows) {
        const parsed = parseJsonObjectColumn<FirstFunderResult>(raw.payload_json);
        if (!parsed) continue;
        const address = asString(raw.wallet_address) || parsed.walletAddress;
        if (!address) continue;
        initialFunderCache.set(address, parsed);
      }
      const funderCacheCapped = rawFunderRows.length >= NEON_BOOTSTRAP_FUNDER_LIMIT;

      const initialPitCrucible = new Map<string, PersistedPitCrucibleRow>();
      for (const raw of bootstrapResults[8] ?? []) {
        const mapped = mapSqlPitCrucibleRow(raw);
        if (mapped.observationId) {
          initialPitCrucible.set(mapped.observationId, mapped);
        }
      }

      const formationsRef = yield* Ref.make(initialFormations);
      const proofWallRef = yield* Ref.make<ReadonlyArray<ProofWallRow>>(initialProofWall);
      const walletsRef = yield* Ref.make(initialWallets);
      const walletStatsRef = yield* Ref.make<WalletAggregateStats | null>(initialWalletStats);
      const metaRef = yield* Ref.make(initialMeta);
      const provenFlowsRef = yield* Ref.make(initialProvenFlows);
      const botFlowsRef = yield* Ref.make(initialBotFlows);
      const creditUsageRef = yield* Ref.make(initialCredits);
      const funderCacheRef = yield* Ref.make(initialFunderCache);
      const pitCrucibleRef = yield* Ref.make(initialPitCrucible);

      const localDirtyFormationsRef = yield* Ref.make(new Map<string, PersistedFormationRow>());
      const localDirtyMetaRef = yield* Ref.make(
        new Map<string, { readonly value: unknown; readonly updatedAt: string }>(),
      );
      const localDirtyFundersRef = yield* Ref.make(new Map<string, FirstFunderResult>());
      const localDirtyWalletsRef = yield* Ref.make(new Map<string, PersistedWalletRecord>());
      const localDirtyProvenFlowsRef = yield* Ref.make(new Map<string, PersistedTokenFlowRow>());
      const localDirtyBotFlowsRef = yield* Ref.make(new Map<string, PersistedTokenFlowRow>());
      const localDirtyPitInsertsRef = yield* Ref.make(new Map<string, PersistedPitCrucibleRow>());
      const localDirtyPitUpdatesRef = yield* Ref.make(new Map<string, PersistedPitCrucibleRow>());

      activeCreditUsageRef = creditUsageRef;
      dirtyFormationsRef = localDirtyFormationsRef;
      dirtyMetaRef = localDirtyMetaRef;
      dirtyFundersRef = localDirtyFundersRef;
      dirtyWalletsRef = localDirtyWalletsRef;
      dirtyProvenFlowsRef = localDirtyProvenFlowsRef;
      dirtyBotFlowsRef = localDirtyBotFlowsRef;
      dirtyPitInsertsRef = localDirtyPitInsertsRef;
      dirtyPitUpdatesRef = localDirtyPitUpdatesRef;

      const listProofWall: SwarmPersistenceShape["listProofWall"] = () => Ref.get(proofWallRef);

      const insertProofWallEntry: SwarmPersistenceShape["insertProofWallEntry"] = (entry) =>
        Effect.gen(function* () {
          const origin: DataOrigin = entry.origin ?? deriveProofWallOrigin(entry.formationKey);
          const rows = yield* Effect.tryPromise({
            try: () =>
              client.query(
                `INSERT INTO proof_wall_entries (
                  formation_key,
                  origin,
                  token_mint,
                  symbol,
                  direction,
                  entry_price_micro_usd,
                  current_price_usd,
                  confirmed_at,
                  signal_hash,
                  independent_clusters,
                  pool_reserve_usd,
                  round_trip_impact_bps,
                  phase,
                  outcome_recorded,
                  outcome_return_bps,
                  unrealized_return_bps,
                  resolved_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                RETURNING *`,
                [
                  entry.formationKey,
                  origin,
                  entry.tokenMint,
                  entry.symbol,
                  entry.direction,
                  Math.trunc(entry.entryPriceMicroUsd),
                  entry.currentPriceUsd,
                  Math.trunc(entry.confirmedAt),
                  Math.trunc(entry.signalHash),
                  Math.trunc(entry.independentClusters),
                  entry.poolReserveUsd,
                  Math.trunc(entry.roundTripImpactBps),
                  entry.phase,
                  entry.outcomeRecorded ? 1 : 0,
                  Math.trunc(entry.outcomeReturnBps),
                  entry.unrealizedReturnBps !== null ? Math.trunc(entry.unrealizedReturnBps) : 0,
                  entry.resolvedAt !== null ? Math.trunc(entry.resolvedAt) : null,
                ],
              ),
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "insertProofWallEntry",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `Failed to insert proof_wall_entries row: ${entry.formationKey}`,
                cause,
              }),
          });

          if (rows.length === 0) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "insertProofWallEntry",
                message: `Failed to read back inserted proof_wall_entries row: ${entry.formationKey}`,
              }),
            );
          }

          const inserted = mapNeonProofWallRow(rows[0]!);
          yield* Ref.update(proofWallRef, (prev) => [...prev, inserted]);
          return inserted;
        });

      const resolveProofWallEntry: SwarmPersistenceShape["resolveProofWallEntry"] = (
        formationKey,
        update,
      ) =>
        Effect.gen(function* () {
          const currentRows = yield* Ref.get(proofWallRef);
          const existing = currentRows.find((row) => row.formationKey === formationKey);
          const resolvedAt = Math.trunc(update.resolvedAt);
          if (existing && resolvedAt < existing.confirmedAt) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "resolveProofWallEntry",
                message: `resolved_at cannot precede confirmed_at for ${formationKey}`,
              }),
            );
          }

          const outcomeReturnBps = Math.trunc(update.outcomeReturnBps);
          const rows = yield* Effect.tryPromise({
            try: () =>
              client.query(
                `UPDATE proof_wall_entries
                 SET phase = $1,
                     outcome_recorded = 1,
                     outcome_return_bps = $2,
                     unrealized_return_bps = $2,
                     resolved_at = $3
                 WHERE formation_key = $4
                 RETURNING *`,
                [update.phase, outcomeReturnBps, resolvedAt, formationKey],
              ),
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "resolveProofWallEntry",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `Failed to resolve proof_wall_entries row: ${formationKey}`,
                cause,
              }),
          });

          if (rows.length === 0) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "resolveProofWallEntry",
                message: `Proof Wall entry not found: ${formationKey}`,
              }),
            );
          }

          const updated = mapNeonProofWallRow(rows[0]!);
          yield* Ref.update(proofWallRef, (prev) =>
            prev.some((row) => row.formationKey === formationKey)
              ? prev.map((row) => (row.formationKey === formationKey ? updated : row))
              : [...prev, updated],
          );
          return updated;
        });

      const attemptDeleteProofWallEntry: SwarmPersistenceShape["attemptDeleteProofWallEntry"] = (
        formationKey,
      ) =>
        Effect.tryPromise({
          try: () =>
            client.query("DELETE FROM proof_wall_entries WHERE formation_key = $1", [
              formationKey,
            ]),
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "attemptDeleteProofWallEntry",
              message:
                cause instanceof Error
                  ? cause.message
                  : `proof_wall_entries is immutable: DELETE is forbidden (${formationKey})`,
              cause,
            }),
        }).pipe(
          Effect.flatMap(() =>
            Effect.fail(
              new PersistenceConstraintError({
                operation: "attemptDeleteProofWallEntry",
                message: `proof_wall_entries is immutable: DELETE is forbidden (${formationKey})`,
              }),
            ),
          ),
        );

      const attemptTamperProofWallEntry: SwarmPersistenceShape["attemptTamperProofWallEntry"] = (
        formationKey,
        newEntryPriceMicroUsd,
      ) =>
        Effect.tryPromise({
          try: () =>
            client.query(
              "UPDATE proof_wall_entries SET entry_price_micro_usd = $1 WHERE formation_key = $2",
              [Math.trunc(newEntryPriceMicroUsd), formationKey],
            ),
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "attemptTamperProofWallEntry",
              message:
                cause instanceof Error
                  ? cause.message
                  : `proof_wall_entries is write-once: entry_price_micro_usd cannot be modified (${formationKey})`,
              cause,
            }),
        }).pipe(
          Effect.flatMap(() =>
            Effect.fail(
              new PersistenceConstraintError({
                operation: "attemptTamperProofWallEntry",
                message: `proof_wall_entries is write-once: entry_price_micro_usd cannot be modified (${formationKey})`,
              }),
            ),
          ),
        );

      const attemptTamperProofWallId: SwarmPersistenceShape["attemptTamperProofWallId"] = (
        formationKey,
        newId,
      ) =>
        Effect.tryPromise({
          try: () =>
            client.query("UPDATE proof_wall_entries SET id = $1 WHERE formation_key = $2", [
              Math.trunc(newId),
              formationKey,
            ]),
          catch: (cause) =>
            new PersistenceConstraintError({
              operation: "attemptTamperProofWallId",
              message:
                cause instanceof Error
                  ? cause.message
                  : `proof_wall_entries is write-once: id cannot be modified (${formationKey})`,
              cause,
            }),
        }).pipe(
          Effect.flatMap(() =>
            Effect.fail(
              new PersistenceConstraintError({
                operation: "attemptTamperProofWallId",
                message: `proof_wall_entries is write-once: id cannot be modified (${formationKey})`,
              }),
            ),
          ),
        );

      const saveFormation: SwarmPersistenceShape["saveFormation"] = (row) =>
        Effect.gen(function* () {
          if (batchWrites) {
            yield* Ref.update(formationsRef, (prev) => {
              const next = new Map(prev);
              next.set(row.formationKey, row);
              return next;
            });
            yield* Ref.update(localDirtyFormationsRef, (prev) => {
              const next = new Map(prev);
              next.set(row.formationKey, row);
              return next;
            });
            return;
          }
          yield* Effect.promise(() =>
            client.query(
              `INSERT INTO swarm_formations (formation_key, payload_json, updated_at)
               VALUES ($1, $2::jsonb, $3)
               ON CONFLICT (formation_key) DO UPDATE SET
                 payload_json = EXCLUDED.payload_json,
                 updated_at = EXCLUDED.updated_at`,
              [row.formationKey, JSON.stringify(row), row.updatedAt],
            ),
          );
          yield* Ref.update(formationsRef, (prev) => {
            const next = new Map(prev);
            next.set(row.formationKey, row);
            return next;
          });
        });

      const listFormations: SwarmPersistenceShape["listFormations"] = () =>
        Ref.get(formationsRef).pipe(
          Effect.map((m) =>
            [...m.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          ),
        );

      const getKv: SwarmPersistenceShape["getKv"] = <T>(
        key: string,
        nowMs: number = Date.now(),
      ): Effect.Effect<KvSnapshotRecord<T> | null> =>
        Effect.gen(function* () {
          const rows = yield* Effect.promise(() =>
            client.query(
              "SELECT payload_json, fetched_at, expires_at FROM kv_snapshots WHERE cache_key = $1",
              [key],
            ),
          );
          if (rows.length === 0) return null;
          const row = rows[0]!;
          const expiresAt = Math.trunc(asNumber(row.expires_at, 0));
          if (expiresAt <= nowMs) return null;
          const value = parseJsonColumn<T>(row.payload_json);
          if (value === undefined) return null;
          return {
            value,
            fetchedAt: Math.trunc(asNumber(row.fetched_at, 0)),
            expiresAt,
          };
        });

      const setKv: SwarmPersistenceShape["setKv"] = (
        key,
        value,
        ttlMs,
        nowMs = Date.now(),
      ) =>
        Effect.promise(async () => {
          const fetchedAt = Math.trunc(nowMs);
          const expiresAt = fetchedAt + Math.max(0, Math.trunc(ttlMs));
          await client.query(
            `INSERT INTO kv_snapshots (cache_key, payload_json, fetched_at, expires_at)
             VALUES ($1, $2::jsonb, $3, $4)
             ON CONFLICT (cache_key) DO UPDATE SET
               payload_json = EXCLUDED.payload_json,
               fetched_at = EXCLUDED.fetched_at,
               expires_at = EXCLUDED.expires_at`,
            [key, JSON.stringify(value ?? null), fetchedAt, expiresAt],
          );
        });

      const getFunderCache: SwarmPersistenceShape["getFunderCache"] = (walletAddress) =>
        Effect.gen(function* () {
          const cached = (yield* Ref.get(funderCacheRef)).get(walletAddress);
          if (cached !== undefined) {
            return cached;
          }
          if (!funderCacheCapped) {
            return null;
          }
          const rows = yield* Effect.promise(() =>
            client.query(
              "SELECT payload_json FROM funder_cache WHERE wallet_address = $1 LIMIT 1",
              [walletAddress],
            ),
          );
          if (rows.length === 0) return null;
          const parsed = parseJsonObjectColumn<FirstFunderResult>(rows[0]!.payload_json);
          if (!parsed) return null;
          yield* Ref.update(funderCacheRef, (prev) => {
            const next = new Map(prev);
            next.set(walletAddress, parsed);
            return next;
          });
          return parsed;
        });

      const setFunderCache: SwarmPersistenceShape["setFunderCache"] = (result) =>
        Effect.gen(function* () {
          if (batchWrites) {
            yield* Ref.update(funderCacheRef, (prev) => {
              const next = new Map(prev);
              next.set(result.walletAddress, result);
              return next;
            });
            yield* Ref.update(localDirtyFundersRef, (prev) => {
              const next = new Map(prev);
              next.set(result.walletAddress, result);
              return next;
            });
            return;
          }
          yield* Effect.promise(() =>
            client.query(
              `INSERT INTO funder_cache (wallet_address, payload_json, cached_at)
               VALUES ($1, $2::jsonb, $3)
               ON CONFLICT (wallet_address) DO UPDATE SET
                 payload_json = EXCLUDED.payload_json,
                 cached_at = EXCLUDED.cached_at`,
              [result.walletAddress, JSON.stringify(result), Date.now()],
            ),
          );
          yield* Ref.update(funderCacheRef, (prev) => {
            const next = new Map(prev);
            next.set(result.walletAddress, result);
            return next;
          });
        });

      const consumeCredits: SwarmPersistenceShape["consumeCredits"] = (
        rawCredits,
        bucket,
        limits,
        dayUtc = currentUtcDay(),
      ) =>
        Effect.gen(function* () {
          const credits = Math.max(0, Math.trunc(rawCredits));
          const diagnoseDelta = bucket === "diagnose" ? credits : 0;

          if (batchWrites || !flushCreditsImmediately) {
            type ConsumeOutcome =
              | { readonly ok: true; readonly summary: CreditUsageSummary }
              | { readonly ok: false; readonly err: CreditBudgetExceededError };

            const outcome = yield* Ref.modify(
              creditUsageRef,
              (
                prev,
              ): readonly [
                ConsumeOutcome,
                Map<string, { readonly globalUsed: number; readonly diagnoseUsed: number }>,
              ] => {
                const current = prev.get(dayUtc) ?? { globalUsed: 0, diagnoseUsed: 0 };
                const nextGlobal = current.globalUsed + credits;
                const nextDiagnose = current.diagnoseUsed + diagnoseDelta;

                if (bucket === "diagnose" && nextDiagnose > limits.diagnoseLimit) {
                  return [
                    {
                      ok: false as const,
                      err: new CreditBudgetExceededError({
                        bucket: "diagnose",
                        used: current.diagnoseUsed,
                        limit: limits.diagnoseLimit,
                        dayUtc,
                        message: `Daily diagnose CoinGecko credit budget exceeded (${current.diagnoseUsed}/${limits.diagnoseLimit} on ${dayUtc})`,
                      }),
                    },
                    prev,
                  ] as const;
                }

                if (nextGlobal > limits.globalLimit) {
                  return [
                    {
                      ok: false as const,
                      err: new CreditBudgetExceededError({
                        bucket: "global",
                        used: current.globalUsed,
                        limit: limits.globalLimit,
                        dayUtc,
                        message: `Daily global CoinGecko credit budget exceeded (${current.globalUsed}/${limits.globalLimit} on ${dayUtc})`,
                      }),
                    },
                    prev,
                  ] as const;
                }

                const next = new Map(prev);
                next.set(dayUtc, { globalUsed: nextGlobal, diagnoseUsed: nextDiagnose });
                return [
                  {
                    ok: true as const,
                    summary: {
                      dayUtc,
                      globalUsed: nextGlobal,
                      diagnoseUsed: nextDiagnose,
                    },
                  },
                  next,
                ] as const;
              },
            );

            if (!outcome.ok) {
              return yield* Effect.fail(outcome.err);
            }

            if (credits > 0) {
              const existingPending = pendingCreditDeltas.get(dayUtc) ?? {
                globalDelta: 0,
                diagnoseDelta: 0,
              };
              pendingCreditDeltas.set(dayUtc, {
                globalDelta: existingPending.globalDelta + credits,
                diagnoseDelta: existingPending.diagnoseDelta + diagnoseDelta,
              });
            }

            return outcome.summary;
          }

          const cachedUsageMap = yield* Ref.get(creditUsageRef);
          const cached = cachedUsageMap.get(dayUtc) ?? { globalUsed: 0, diagnoseUsed: 0 };
          if (bucket === "diagnose" && credits > limits.diagnoseLimit) {
            return yield* Effect.fail(
              new CreditBudgetExceededError({
                bucket: "diagnose",
                used: cached.diagnoseUsed,
                limit: limits.diagnoseLimit,
                dayUtc,
                message: `Daily diagnose CoinGecko credit budget exceeded (${cached.diagnoseUsed}/${limits.diagnoseLimit} on ${dayUtc})`,
              }),
            );
          }
          if (credits > limits.globalLimit) {
            return yield* Effect.fail(
              new CreditBudgetExceededError({
                bucket: "global",
                used: cached.globalUsed,
                limit: limits.globalLimit,
                dayUtc,
                message: `Daily global CoinGecko credit budget exceeded (${cached.globalUsed}/${limits.globalLimit} on ${dayUtc})`,
              }),
            );
          }

          const rows = yield* Effect.promise(() =>
            client.query(
              `INSERT INTO coingecko_credit_usage (day_utc, global_used, diagnose_used, updated_at)
               VALUES ($1, $2, $3, $6)
               ON CONFLICT (day_utc) DO UPDATE SET
                 global_used = coingecko_credit_usage.global_used + $2,
                 diagnose_used = coingecko_credit_usage.diagnose_used + $3,
                 updated_at = $6
               WHERE coingecko_credit_usage.global_used + $2 <= $4
                 AND ($3 = 0 OR coingecko_credit_usage.diagnose_used + $3 <= $5)
               RETURNING day_utc, global_used, diagnose_used`,
              [
                dayUtc,
                credits,
                diagnoseDelta,
                limits.globalLimit,
                limits.diagnoseLimit,
                new Date().toISOString(),
              ],
            ),
          );

          if (rows.length === 0) {
            const isDiagnoseExceeded =
              bucket === "diagnose" && cached.diagnoseUsed + credits > limits.diagnoseLimit;
            if (isDiagnoseExceeded) {
              return yield* Effect.fail(
                new CreditBudgetExceededError({
                  bucket: "diagnose",
                  used: cached.diagnoseUsed,
                  limit: limits.diagnoseLimit,
                  dayUtc,
                  message: `Daily diagnose CoinGecko credit budget exceeded (${cached.diagnoseUsed}/${limits.diagnoseLimit} on ${dayUtc})`,
                }),
              );
            }
            return yield* Effect.fail(
              new CreditBudgetExceededError({
                bucket: "global",
                used: cached.globalUsed,
                limit: limits.globalLimit,
                dayUtc,
                message: `Daily global CoinGecko credit budget exceeded (${cached.globalUsed}/${limits.globalLimit} on ${dayUtc})`,
              }),
            );
          }

          const globalUsed = Math.trunc(asNumber(rows[0]!.global_used, 0));
          const diagnoseUsed = Math.trunc(asNumber(rows[0]!.diagnose_used, 0));
          yield* Ref.update(creditUsageRef, (prev) => {
            const next = new Map(prev);
            next.set(dayUtc, { globalUsed, diagnoseUsed });
            return next;
          });

          return {
            dayUtc,
            globalUsed,
            diagnoseUsed,
          };
        });

      const getCreditUsage: SwarmPersistenceShape["getCreditUsage"] = (
        dayUtc = currentUtcDay(),
      ) =>
        Ref.get(creditUsageRef).pipe(
          Effect.map((map) => {
            const row = map.get(dayUtc) ?? { globalUsed: 0, diagnoseUsed: 0 };
            return {
              dayUtc,
              globalUsed: row.globalUsed,
              diagnoseUsed: row.diagnoseUsed,
            };
          }),
        );

      const upsertWallets: SwarmPersistenceShape["upsertWallets"] = (rows) =>
        Effect.gen(function* () {
          if (rows.length === 0) return;
          const deduped = dedupeWalletBatch(rows);

          if (!batchWrites) {
            const unnestQuery = buildWalletsUnnestQuery(deduped);
            yield* Effect.promise(() => client.query(unnestQuery.query, unnestQuery.params));
          }

          const prevWallets = yield* Ref.get(walletsRef);
          yield* Ref.update(walletsRef, (prev) => {
            const next = new Map(prev);
            for (const record of deduped) {
              const address = record.wallet.walletAddress;
              const existing = next.get(address);
              if (existing && existing.origin === "live" && record.origin === "seed") {
                continue;
              }
              next.set(address, {
                wallet: { ...record.wallet, origin: record.origin },
                origin: record.origin,
                discoveredAt: existing ? existing.discoveredAt : record.discoveredAt,
                updatedAt: record.updatedAt,
              });
            }
            return next;
          });

          yield* Ref.update(walletStatsRef, (prevStats) => {
            if (prevStats === null) return null;
            let nextStats = prevStats;
            for (const record of deduped) {
              const address = record.wallet.walletAddress;
              const existing = prevWallets.get(address);
              if (existing && existing.origin === "live" && record.origin === "seed") {
                continue;
              }
              if (existing) {
                nextStats = applyStatsBucketDelta(nextStats, recordToStatsBucket(existing), -1);
              }
              nextStats = applyStatsBucketDelta(nextStats, recordToStatsBucket(record), 1);
            }
            return nextStats;
          });

          if (batchWrites) {
            yield* Ref.update(localDirtyWalletsRef, (prev) => {
              const next = new Map(prev);
              for (const record of deduped) {
                const address = record.wallet.walletAddress;
                const existing = next.get(address);
                if (existing && existing.origin === "live" && record.origin === "seed") {
                  continue;
                }
                next.set(address, {
                  wallet: { ...record.wallet, origin: record.origin },
                  origin: record.origin,
                  discoveredAt: existing ? existing.discoveredAt : record.discoveredAt,
                  updatedAt: record.updatedAt,
                });
              }
              return next;
            });
          }
        });

      const listWallets: SwarmPersistenceShape["listWallets"] = () =>
        Ref.get(walletsRef).pipe(
          Effect.map((m) =>
            [...m.values()]
              .map((record) => ({
                ...record,
                wallet: { ...record.wallet, origin: record.origin },
              }))
              .sort(
                (a, b) =>
                  b.wallet.skillScore - a.wallet.skillScore ||
                  a.wallet.walletAddress.localeCompare(b.wallet.walletAddress),
              ),
          ),
        );

      const getMeta: SwarmPersistenceShape["getMeta"] = <T>(
        key: string,
      ): Effect.Effect<T | null> =>
        Ref.get(metaRef).pipe(
          Effect.map((m) => {
            if (!m.has(key)) return null;
            return m.get(key) as T;
          }),
        );

      const setMeta: SwarmPersistenceShape["setMeta"] = (
        key,
        value,
        updatedAt = new Date().toISOString(),
      ) =>
        Effect.gen(function* () {
          if (batchWrites) {
            yield* Ref.update(metaRef, (prev) => {
              const next = new Map(prev);
              next.set(key, value);
              return next;
            });
            yield* Ref.update(localDirtyMetaRef, (prev) => {
              const next = new Map(prev);
              next.set(key, { value, updatedAt });
              return next;
            });
            return;
          }
          yield* Effect.promise(() =>
            client.query(
              `INSERT INTO coordinator_meta (meta_key, value_json, updated_at)
               VALUES ($1, $2::jsonb, $3)
               ON CONFLICT (meta_key) DO UPDATE SET
                 value_json = EXCLUDED.value_json,
                 updated_at = EXCLUDED.updated_at`,
              [key, JSON.stringify(value ?? null), updatedAt],
            ),
          );
          yield* Ref.update(metaRef, (prev) => {
            const next = new Map(prev);
            next.set(key, value);
            return next;
          });
        });

      const recordTokenFlows: SwarmPersistenceShape["recordTokenFlows"] = (rows, maxRows) =>
        Effect.gen(function* () {
          if (rows.length === 0) return;

          const rawProven: PersistedTokenFlowRow[] = [];
          const rawBot: PersistedTokenFlowRow[] = [];
          for (const row of rows) {
            if (row.bucket === "bot") {
              rawBot.push(row);
            } else {
              rawProven.push(row);
            }
          }

          const dedupedProven =
            rawProven.length > 0 ? dedupeTokenFlowBatch(rawProven, "proven") : [];
          const dedupedBot = rawBot.length > 0 ? dedupeTokenFlowBatch(rawBot, "bot") : [];

          if (batchWrites) {
            if (dedupedProven.length > 0) {
              yield* Ref.update(localDirtyProvenFlowsRef, (prev) => {
                const next = new Map(prev);
                for (const row of dedupedProven) {
                  const existing = next.get(row.flowId);
                  if (existing && existing.origin === "live" && row.origin === "seed") {
                    continue;
                  }
                  next.set(row.flowId, row);
                }
                return next;
              });
            }
            if (dedupedBot.length > 0) {
              yield* Ref.update(localDirtyBotFlowsRef, (prev) => {
                const next = new Map(prev);
                for (const row of dedupedBot) {
                  const existing = next.get(row.flowId);
                  if (existing && existing.origin === "live" && row.origin === "seed") {
                    continue;
                  }
                  next.set(row.flowId, row);
                }
                return next;
              });
            }
          } else {
            const queries: NeonSqlQuery[] = [];
            if (dedupedProven.length > 0) {
              queries.push(buildTokenFlowUnnestQuery("proven_token_flows", dedupedProven));
            }
            if (dedupedBot.length > 0) {
              queries.push(buildTokenFlowUnnestQuery("wallet_token_flows", dedupedBot));
            }

            if (queries.length > 0) {
              yield* Effect.promise(() => client.transaction(queries));
            }
          }

          if (dedupedProven.length > 0) {
            const maxProvenRows = Math.max(
              0,
              Math.min(MAX_PROVEN_TOKEN_FLOWS, Math.trunc(maxRows ?? MAX_PROVEN_TOKEN_FLOWS)),
            );
            yield* Ref.update(provenFlowsRef, (prev) =>
              upsertAndPruneFlowMap(prev, dedupedProven, "proven", maxProvenRows),
            );
          }

          if (dedupedBot.length > 0) {
            const maxBotRows = Math.max(
              0,
              Math.min(MAX_BOT_TOKEN_FLOWS, Math.trunc(maxRows ?? MAX_BOT_TOKEN_FLOWS)),
            );
            yield* Ref.update(botFlowsRef, (prev) =>
              upsertAndPruneFlowMap(prev, dedupedBot, "bot", maxBotRows),
            );
          }
        });

      const listTokenFlows: SwarmPersistenceShape["listTokenFlows"] = (opts) =>
        Effect.gen(function* () {
          const limit = Math.max(0, Math.trunc(opts?.limit ?? DEFAULT_LIST_TOKEN_FLOWS_LIMIT));
          if (limit === 0) return [];
          const provenMap = yield* Ref.get(provenFlowsRef);
          const botMap = yield* Ref.get(botFlowsRef);
          const sinceTs = opts?.sinceTs;
          const hasSince = sinceTs !== undefined && Number.isFinite(sinceTs) && sinceTs > 0;
          if (!hasSince && limit === 1) {
            const firstProven = provenMap.values().next().value;
            if (firstProven !== undefined) return [firstProven];
            const firstBot = botMap.values().next().value;
            return firstBot !== undefined ? [firstBot] : [];
          }
          const minTs = hasSince ? Math.trunc(sinceTs) : 0;
          const provenRows = [...provenMap.values()]
            .filter((row) => (!hasSince ? true : row.blockTs >= minTs))
            .sort(compareTokenFlowDesc)
            .slice(0, MAX_PROVEN_TOKEN_FLOWS);
          const botRows = [...botMap.values()]
            .filter((row) => (!hasSince ? true : row.blockTs >= minTs))
            .sort(compareTokenFlowDesc)
            .slice(0, MAX_BOT_TOKEN_FLOWS);
          return mergeTokenFlowBuckets(provenRows, botRows, limit);
        });

      const listPitCrucibleObservations: SwarmPersistenceShape["listPitCrucibleObservations"] = () =>
        Ref.get(pitCrucibleRef).pipe(
          Effect.map((m) => [...m.values()].sort(comparePitCrucibleDesc)),
        );

      const insertPitCrucibleObservation: SwarmPersistenceShape["insertPitCrucibleObservation"] = (
        row,
      ) =>
        Effect.gen(function* () {
          const err = validatePitCrucibleInsert(row);
          if (err !== null) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "insertPitCrucibleObservation",
                message: err,
              }),
            );
          }
          const existing = yield* Ref.get(pitCrucibleRef);
          if (existing.has(row.observationId)) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "insertPitCrucibleObservation",
                message: `Duplicate pit_crucible_observations observation_id: ${row.observationId}`,
              }),
            );
          }

          if (batchWrites) {
            yield* Ref.update(pitCrucibleRef, (prev) => {
              const next = new Map(prev);
              next.set(row.observationId, row);
              return next;
            });
            yield* Ref.update(localDirtyPitInsertsRef, (prev) => {
              const next = new Map(prev);
              next.set(row.observationId, row);
              return next;
            });
            return row;
          }

          const rows = yield* Effect.tryPromise({
            try: () =>
              client.query(
                `INSERT INTO pit_crucible_observations (
                  observation_id,
                  wallet_address,
                  epistemic_verdict,
                  token_mint,
                  token_symbol,
                  signal_ts,
                  t0_recorded_at,
                  t0_entry_out_raw,
                  t0_rt_impact_bps,
                  phase,
                  h15m_status,
                  h15m_ts,
                  h15m_exit_usdc_raw,
                  h15m_net_return_bps,
                  h4h_status,
                  h4h_ts,
                  h4h_exit_usdc_raw,
                  h4h_net_return_bps,
                  h24h_status,
                  h24h_ts,
                  h24h_exit_usdc_raw,
                  h24h_net_return_bps,
                  clock
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
                RETURNING *`,
                [
                  row.observationId,
                  row.walletAddress,
                  row.epistemicVerdict,
                  row.tokenMint,
                  row.tokenSymbol,
                  Math.trunc(row.signalTs),
                  Math.trunc(row.t0RecordedAt),
                  row.t0EntryOutRaw,
                  Math.trunc(row.t0RtImpactBps),
                  row.phase,
                  row.h15mStatus,
                  row.h15mTs !== null ? Math.trunc(row.h15mTs) : null,
                  row.h15mExitUsdcRaw !== null ? Math.trunc(row.h15mExitUsdcRaw) : null,
                  row.h15mNetReturnBps !== null ? Math.trunc(row.h15mNetReturnBps) : null,
                  row.h4hStatus,
                  row.h4hTs !== null ? Math.trunc(row.h4hTs) : null,
                  row.h4hExitUsdcRaw !== null ? Math.trunc(row.h4hExitUsdcRaw) : null,
                  row.h4hNetReturnBps !== null ? Math.trunc(row.h4hNetReturnBps) : null,
                  row.h24hStatus,
                  row.h24hTs !== null ? Math.trunc(row.h24hTs) : null,
                  row.h24hExitUsdcRaw !== null ? Math.trunc(row.h24hExitUsdcRaw) : null,
                  row.h24hNetReturnBps !== null ? Math.trunc(row.h24hNetReturnBps) : null,
                  Math.trunc(row.clock),
                ],
              ),
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "insertPitCrucibleObservation",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `Failed to insert pit_crucible_observations row: ${row.observationId}`,
                cause,
              }),
          });
          const inserted = rows.length > 0 ? mapSqlPitCrucibleRow(rows[0]!) : row;
          yield* Ref.update(pitCrucibleRef, (prev) => {
            const next = new Map(prev);
            next.set(inserted.observationId, inserted);
            return next;
          });
          return inserted;
        });

      const updatePitCrucibleObservation: SwarmPersistenceShape["updatePitCrucibleObservation"] = (
        row,
      ) =>
        Effect.gen(function* () {
          const map = yield* Ref.get(pitCrucibleRef);
          const existing = map.get(row.observationId);
          if (!existing) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "updatePitCrucibleObservation",
                message: `PIT Crucible observation not found: ${row.observationId}`,
              }),
            );
          }
          const err = validatePitCrucibleUpdate(existing, row);
          if (err !== null) {
            return yield* Effect.fail(
              new PersistenceConstraintError({
                operation: "updatePitCrucibleObservation",
                message: err,
              }),
            );
          }

          if (batchWrites) {
            yield* Ref.update(pitCrucibleRef, (prev) => {
              const next = new Map(prev);
              next.set(row.observationId, row);
              return next;
            });
            const pendingInserts = yield* Ref.get(localDirtyPitInsertsRef);
            if (pendingInserts.has(row.observationId)) {
              yield* Ref.update(localDirtyPitInsertsRef, (prev) => {
                const next = new Map(prev);
                next.set(row.observationId, row);
                return next;
              });
            } else {
              yield* Ref.update(localDirtyPitUpdatesRef, (prev) => {
                const next = new Map(prev);
                next.set(row.observationId, row);
                return next;
              });
            }
            return row;
          }

          const rows = yield* Effect.tryPromise({
            try: () =>
              client.query(
                `UPDATE pit_crucible_observations
                 SET phase = $1,
                     h15m_status = $2,
                     h15m_ts = $3,
                     h15m_exit_usdc_raw = $4,
                     h15m_net_return_bps = $5,
                     h4h_status = $6,
                     h4h_ts = $7,
                     h4h_exit_usdc_raw = $8,
                     h4h_net_return_bps = $9,
                     h24h_status = $10,
                     h24h_ts = $11,
                     h24h_exit_usdc_raw = $12,
                     h24h_net_return_bps = $13,
                     clock = $14
                 WHERE observation_id = $15
                 RETURNING *`,
                [
                  row.phase,
                  row.h15mStatus,
                  row.h15mTs !== null ? Math.trunc(row.h15mTs) : null,
                  row.h15mExitUsdcRaw !== null ? Math.trunc(row.h15mExitUsdcRaw) : null,
                  row.h15mNetReturnBps !== null ? Math.trunc(row.h15mNetReturnBps) : null,
                  row.h4hStatus,
                  row.h4hTs !== null ? Math.trunc(row.h4hTs) : null,
                  row.h4hExitUsdcRaw !== null ? Math.trunc(row.h4hExitUsdcRaw) : null,
                  row.h4hNetReturnBps !== null ? Math.trunc(row.h4hNetReturnBps) : null,
                  row.h24hStatus,
                  row.h24hTs !== null ? Math.trunc(row.h24hTs) : null,
                  row.h24hExitUsdcRaw !== null ? Math.trunc(row.h24hExitUsdcRaw) : null,
                  row.h24hNetReturnBps !== null ? Math.trunc(row.h24hNetReturnBps) : null,
                  Math.trunc(row.clock),
                  row.observationId,
                ],
              ),
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "updatePitCrucibleObservation",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `Failed to update pit_crucible_observations row: ${row.observationId}`,
                cause,
              }),
          });
          const updated = rows.length > 0 ? mapSqlPitCrucibleRow(rows[0]!) : row;
          yield* Ref.update(pitCrucibleRef, (prev) => {
            const next = new Map(prev);
            next.set(updated.observationId, updated);
            return next;
          });
          return updated;
        });

      const attemptDeletePitCrucibleObservation: SwarmPersistenceShape["attemptDeletePitCrucibleObservation"] =
        (observationId) =>
          Effect.tryPromise({
            try: () =>
              client.query("DELETE FROM pit_crucible_observations WHERE observation_id = $1", [
                observationId,
              ]),
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "attemptDeletePitCrucibleObservation",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `pit_crucible_observations is immutable: DELETE is forbidden (${observationId})`,
                cause,
              }),
          }).pipe(
            Effect.flatMap(() =>
              Effect.fail(
                new PersistenceConstraintError({
                  operation: "attemptDeletePitCrucibleObservation",
                  message: `pit_crucible_observations is immutable: DELETE is forbidden (${observationId})`,
                }),
              ),
            ),
          );

      const attemptTamperPitCrucibleObservation: SwarmPersistenceShape["attemptTamperPitCrucibleObservation"] =
        (observationId, patch) => {
          const sets: string[] = [];
          const params: unknown[] = [];
          const pushSet = (col: string, val: unknown) => {
            params.push(val);
            sets.push(`${col} = $${params.length}`);
          };
          if (patch.t0RtImpactBps !== undefined) pushSet("t0_rt_impact_bps", Math.trunc(patch.t0RtImpactBps));
          if (patch.t0RecordedAt !== undefined) pushSet("t0_recorded_at", Math.trunc(patch.t0RecordedAt));
          if (patch.t0EntryOutRaw !== undefined) pushSet("t0_entry_out_raw", patch.t0EntryOutRaw);
          if (patch.h15mStatus !== undefined) pushSet("h15m_status", patch.h15mStatus);
          if (patch.h15mTs !== undefined) pushSet("h15m_ts", patch.h15mTs !== null ? Math.trunc(patch.h15mTs) : null);
          if (patch.h15mExitUsdcRaw !== undefined) pushSet("h15m_exit_usdc_raw", patch.h15mExitUsdcRaw !== null ? Math.trunc(patch.h15mExitUsdcRaw) : null);
          if (patch.h15mNetReturnBps !== undefined) pushSet("h15m_net_return_bps", patch.h15mNetReturnBps !== null ? Math.trunc(patch.h15mNetReturnBps) : null);
          if (patch.h4hStatus !== undefined) pushSet("h4h_status", patch.h4hStatus);
          if (patch.h4hTs !== undefined) pushSet("h4h_ts", patch.h4hTs !== null ? Math.trunc(patch.h4hTs) : null);
          if (patch.h4hExitUsdcRaw !== undefined) pushSet("h4h_exit_usdc_raw", patch.h4hExitUsdcRaw !== null ? Math.trunc(patch.h4hExitUsdcRaw) : null);
          if (patch.h4hNetReturnBps !== undefined) pushSet("h4h_net_return_bps", patch.h4hNetReturnBps !== null ? Math.trunc(patch.h4hNetReturnBps) : null);
          if (patch.h24hStatus !== undefined) pushSet("h24h_status", patch.h24hStatus);
          if (patch.h24hTs !== undefined) pushSet("h24h_ts", patch.h24hTs !== null ? Math.trunc(patch.h24hTs) : null);
          if (patch.h24hExitUsdcRaw !== undefined) pushSet("h24h_exit_usdc_raw", patch.h24hExitUsdcRaw !== null ? Math.trunc(patch.h24hExitUsdcRaw) : null);
          if (patch.h24hNetReturnBps !== undefined) pushSet("h24h_net_return_bps", patch.h24hNetReturnBps !== null ? Math.trunc(patch.h24hNetReturnBps) : null);
          if (patch.phase !== undefined) pushSet("phase", patch.phase);
          if (patch.clock !== undefined) pushSet("clock", Math.trunc(patch.clock));

          if (sets.length === 0) {
            return Effect.fail(
              new PersistenceConstraintError({
                operation: "attemptTamperPitCrucibleObservation",
                message: `No tamper fields specified for ${observationId}`,
              }),
            );
          }
          params.push(observationId);
          return Effect.tryPromise({
            try: () =>
              client.query(
                `UPDATE pit_crucible_observations SET ${sets.join(", ")} WHERE observation_id = $${params.length}`,
                params,
              ),
            catch: (cause) =>
              new PersistenceConstraintError({
                operation: "attemptTamperPitCrucibleObservation",
                message:
                  cause instanceof Error
                    ? cause.message
                    : `pit_crucible_observations is write-once: tamper rejected (${observationId})`,
                cause,
              }),
          }).pipe(
            Effect.flatMap(() =>
              Effect.fail(
                new PersistenceConstraintError({
                  operation: "attemptTamperPitCrucibleObservation",
                  message: `pit_crucible_observations is write-once: tamper rejected (${observationId})`,
                }),
              ),
            ),
          );
        };

      const getWalletStatsNeon: NonNullable<SwarmPersistenceShape["getWalletStats"]> = () =>
        Effect.gen(function* () {
          const sqlStats = yield* Ref.get(walletStatsRef);
          if (sqlStats !== null) {
            return sqlStats;
          }
          const map = yield* Ref.get(walletsRef);
          return computeWalletStatsFromRecords(map.values(), false);
        });

      const getWalletByAddressNeon: NonNullable<SwarmPersistenceShape["getWalletByAddress"]> = (
        walletAddress,
      ) =>
        Effect.gen(function* () {
          const cached = (yield* Ref.get(walletsRef)).get(walletAddress);
          if (cached !== undefined) {
            return { ...cached, wallet: { ...cached.wallet, origin: cached.origin } };
          }
          const sqlStats = yield* Ref.get(walletStatsRef);
          if (!sqlStats?.hydratedCapped) {
            return null;
          }
          const rows = yield* Effect.promise(() =>
            client.query(
              "SELECT wallet_address, origin, payload_json, discovered_at, updated_at FROM wallets WHERE wallet_address = $1 LIMIT 1",
              [walletAddress],
            ),
          );
          if (rows.length === 0) return null;
          const rec = parseNeonWalletRow(rows[0]!);
          if (!rec) return null;
          yield* Ref.update(walletsRef, (prev) => {
            const next = new Map(prev);
            next.set(rec.wallet.walletAddress, rec);
            return next;
          });
          return rec;
        });

      const getWalletsByAddressesNeon: NonNullable<
        SwarmPersistenceShape["getWalletsByAddresses"]
      > = (addresses) =>
        Effect.gen(function* () {
          const cachedMap = yield* Ref.get(walletsRef);
          const out = new Map<string, PersistedWalletRecord>();
          const missing: string[] = [];
          const seen = new Set<string>();
          for (const addr of addresses) {
            const trimmed = addr.trim();
            if (!trimmed || seen.has(trimmed)) continue;
            seen.add(trimmed);
            const cached = cachedMap.get(trimmed);
            if (cached !== undefined) {
              out.set(trimmed, { ...cached, wallet: { ...cached.wallet, origin: cached.origin } });
            } else {
              missing.push(trimmed);
            }
          }
          const sqlStats = yield* Ref.get(walletStatsRef);
          if (missing.length > 0 && sqlStats?.hydratedCapped) {
            const rows = yield* Effect.promise(() =>
              client.query(
                "SELECT wallet_address, origin, payload_json, discovered_at, updated_at FROM wallets WHERE wallet_address = ANY($1::text[])",
                [missing],
              ),
            );
            const fetched: PersistedWalletRecord[] = [];
            for (const raw of rows) {
              const rec = parseNeonWalletRow(raw);
              if (rec) {
                out.set(rec.wallet.walletAddress, rec);
                fetched.push(rec);
              }
            }
            if (fetched.length > 0) {
              yield* Ref.update(walletsRef, (prev) => {
                const next = new Map(prev);
                for (const rec of fetched) {
                  if (!next.has(rec.wallet.walletAddress)) {
                    next.set(rec.wallet.walletAddress, rec);
                  }
                }
                return next;
              });
            }
          }
          return out;
        });

      const searchWalletsNeon: NonNullable<SwarmPersistenceShape["searchWallets"]> = (
        query,
        limit = 10,
      ) =>
        Effect.gen(function* () {
          const cleaned = query.trim();
          if (cleaned.length === 0) return [];
          const clamped = Math.min(50, Math.max(1, Math.trunc(limit)));
          const sqlStats = yield* Ref.get(walletStatsRef);
          if (!sqlStats?.hydratedCapped) {
            const map = yield* Ref.get(walletsRef);
            const qLower = cleaned.toLowerCase();
            const matches: PersistedWalletRecord[] = [];
            for (const rec of map.values()) {
              if (matchWalletRecordQuery(rec, qLower)) {
                matches.push({ ...rec, wallet: { ...rec.wallet, origin: rec.origin } });
              }
            }
            return sortWalletSearchMatches(matches, cleaned, clamped);
          }

          const likePattern = `%${escapeSqlLikePattern(cleaned)}%`;
          const rows = yield* Effect.promise(() =>
            client.query(
              `SELECT wallet_address, origin, payload_json, discovered_at, updated_at
               FROM wallets
               WHERE wallet_address = $3
                  OR wallet_address ILIKE $1 ESCAPE '\\'
                  OR COALESCE(payload_json->>'label', '') ILIKE $1 ESCAPE '\\'
                  OR COALESCE(payload_json->>'sourceTokenSymbol', '') ILIKE $1 ESCAPE '\\'
               ORDER BY
                 CASE WHEN wallet_address = $3 THEN 0 ELSE 1 END ASC,
                 proven DESC,
                 skill_score DESC,
                 realized_pnl_usd DESC
               LIMIT $2`,
              [likePattern, clamped, cleaned],
            ),
          );
          const out: PersistedWalletRecord[] = [];
          for (const raw of rows) {
            const rec = parseNeonWalletRow(raw);
            if (rec) out.push(rec);
          }
          return out;
        });

      const refreshMetaNeon: NonNullable<SwarmPersistenceShape["refreshMeta"]> = <T>(
        key: string,
      ): Effect.Effect<T | null> =>
        Effect.gen(function* () {
          const rows = yield* Effect.promise(() =>
            client.query("SELECT value_json FROM coordinator_meta WHERE meta_key = $1 LIMIT 1", [
              key,
            ]),
          );
          if (rows.length === 0) {
            return null;
          }
          const parsed = parseJsonColumn<T>(rows[0]!.value_json);
          if (parsed === undefined) {
            return null;
          }
          yield* Ref.update(metaRef, (prev) => {
            const next = new Map(prev);
            next.set(key, parsed);
            return next;
          });
          return parsed;
        });

      const persistCopyGuardExecTransitionNeon: NonNullable<
        SwarmPersistenceShape["persistCopyGuardExecTransition"]
      > = (input) =>
        Effect.gen(function* () {
          const updatedAt = input.updatedAt ?? new Date().toISOString();
          const auditDelta = Math.max(0, Math.trunc(input.auditDelta));
          const refusalDelta = Math.max(0, Math.trunc(input.refusalDelta));
          const simDelta = Math.max(0, Math.trunc(input.simDelta));
          const s = input.nextState;

          if (batchWrites) {
            const prev = yield* getMeta<Partial<CopyGuardExecState>>(COPYGUARD_EXEC_META_KEY);
            const merged = mergeMonotonicCopyGuardExecState(prev, input);
            yield* setMeta(COPYGUARD_EXEC_META_KEY, merged, updatedAt);
            return merged;
          }

          const initialPayload: CopyGuardExecState = {
            ...s,
            b2bAuditCoingeckoCredits: 0,
          };
          const rows = yield* Effect.promise(() =>
            client.query(
              `INSERT INTO coordinator_meta (meta_key, value_json, updated_at)
               VALUES ($1, $2::jsonb, $3)
               ON CONFLICT (meta_key) DO UPDATE SET
                 value_json = jsonb_build_object(
                   'verdict', $4::text,
                   'sellBlocked', $5::boolean,
                   'lastSide', $6::text,
                   'lastSettlement', $7::text,
                   'platformFeeBps', $8::int,
                   'feeAccountMatched', $9::boolean,
                   'canExecute', $10::boolean,
                   'txBuilt', $11::boolean,
                   'auditCount', GREATEST(COALESCE((coordinator_meta.value_json->>'auditCount')::int, 0) + $12::int, $15::int),
                   'b2bAuditCoingeckoCredits', 0,
                   'blockedRefusalCount', GREATEST(COALESCE((coordinator_meta.value_json->>'blockedRefusalCount')::int, 0) + $13::int, $16::int),
                   'simExecutionCount', GREATEST(COALESCE((coordinator_meta.value_json->>'simExecutionCount')::int, 0) + $14::int, $17::int)
                 ),
                 updated_at = EXCLUDED.updated_at
               RETURNING value_json`,
              [
                COPYGUARD_EXEC_META_KEY,
                JSON.stringify(initialPayload),
                updatedAt,
                s.verdict,
                s.sellBlocked,
                s.lastSide,
                s.lastSettlement,
                Math.trunc(s.platformFeeBps),
                s.feeAccountMatched,
                s.canExecute,
                s.txBuilt,
                auditDelta,
                refusalDelta,
                simDelta,
                Math.trunc(s.auditCount),
                Math.trunc(s.blockedRefusalCount),
                Math.trunc(s.simExecutionCount),
              ],
            ),
          );

          const returned =
            rows.length > 0
              ? parseJsonObjectColumn<CopyGuardExecState>(rows[0]!.value_json)
              : null;
          const finalState: CopyGuardExecState = returned
            ? { ...returned, b2bAuditCoingeckoCredits: 0 }
            : initialPayload;

          yield* Ref.update(metaRef, (prev) => {
            const next = new Map(prev);
            next.set(COPYGUARD_EXEC_META_KEY, finalState);
            return next;
          });
          return finalState;
        });

      return SwarmPersistence.of({
        listProofWall,
        insertProofWallEntry,
        resolveProofWallEntry,
        attemptDeleteProofWallEntry,
        attemptTamperProofWallEntry,
        attemptTamperProofWallId,
        saveFormation,
        listFormations,
        getKv,
        setKv,
        getFunderCache,
        setFunderCache,
        consumeCredits,
        getCreditUsage,
        upsertWallets,
        listWallets,
        getWalletStats: getWalletStatsNeon,
        getWalletByAddress: getWalletByAddressNeon,
        getWalletsByAddresses: getWalletsByAddressesNeon,
        searchWallets: searchWalletsNeon,
        getMeta,
        setMeta,
        refreshMeta: refreshMetaNeon,
        persistCopyGuardExecTransition: persistCopyGuardExecTransitionNeon,
        recordTokenFlows,
        listTokenFlows,
        listPitCrucibleObservations,
        insertPitCrucibleObservation,
        updatePitCrucibleObservation,
        attemptDeletePitCrucibleObservation,
        attemptTamperPitCrucibleObservation,
      });
    }),
  );

  return {
    layer,
    flushPendingCredits,
    flushPendingWrites,
  };
}

export function makeCoinGeckoCreditGateLayer(): Layer.Layer<
  CoinGeckoCreditGate,
  never,
  SwarmPersistence | AppConfig
> {
  return Layer.effect(
    CoinGeckoCreditGate,
    Effect.gen(function* () {
      const persistence = yield* SwarmPersistence;
      const cfg = yield* AppConfig;

      return CoinGeckoCreditGate.of({
        consume: (credits, bucket) =>
          persistence
            .consumeCredits(credits, bucket, {
              globalLimit: cfg.dailyCoingeckoCreditBudget,
              diagnoseLimit: cfg.dailyDiagnoseCreditBudget,
            })
            .pipe(
              Effect.asVoid,
              Effect.mapError(
                (err) =>
                  new CoinGeckoRateLimitError({
                    endpoint: `budget:${err.bucket}`,
                    status: 429,
                    attempts: 1,
                    message: err.message,
                  }),
              ),
            ),
      });
    }),
  );
}
