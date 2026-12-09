import { isAddress } from "@solana/kit";
import {
  buildValidatedLiquidityGate,
  buildValidatedSmartWallet,
  COHORT_WINDOW_SECONDS,
  CohortIntelStore,
  computeDeterministicHash,
  computeFreshnessStatus,
  computeSellBlockedFromFlags,
  copyGuardExecApply,
  copyGuardExecEnabled,
  copyGuardExecInitial,
  copyGuardExecInv,
  copyGuardExecStep,
  decodeCopyGuardExecState,
  defaultWindowSec,
  h15mMaxLag,
  h15mMinLag,
  h24hMaxLag,
  h24hMinLag,
  h4hMaxLag,
  h4hMinLag,
  isWithinRecencyWindow,
  maxAnomalousBps,
  maxExitUsdcRaw,
  maxHash,
  maxOutcomeReturnBps,
  maxPlatformFeeBps,
  maxRoundTripImpactBps,
  maxTop1ConcentrationBps,
  maxTradesPerDay,
  maxTransferFeeBps,
  maxVolumeCents,
  maxWindowSec,
  minArrivalVolumeCents,
  minAvgHoldSec,
  minClusters,
  minDecidedTokens,
  minOutcomeReturnBps,
  minProfitFactorBps,
  minRealizedPnlCents,
  minRecentClosedLots14d,
  minReserveCents,
  minTradesPerDay,
  minVolumeCents,
  minWindowSec,
  PitCrucibleStore,
  SwarmFormationStore,
  TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY,
  type CopyGuardExecEvent,
  type CopyGuardExecState,
  type CrucibleCohort,
  type ExecVerdict,
  type HorizonStatus,
  type PitCrucibleState,
  type SettlementAsset,
  type SwarmDirection,
  type SwarmFormation,
  type TradeSide,
} from "@solaswarm/swarm-machine";
import { Context, Data, Effect, Exit, Layer, Ref } from "effect";
import { AppConfig } from "../config.ts";
import seedSnapshotJson from "../data/solaswarm-seed.json" with { type: "json" };
import {
  COINGECKO_ATTRIBUTION,
  SOLASWARM_DISCLAIMER,
  type ApiEpistemicVerdict,
  type AssetClass,
  type CohortBand,
  type CohortCrucibleSummary,
  type CohortDefinition,
  type CohortId,
  type CohortMatrixCell,
  type CohortMatrixResponse,
  type CohortMatrixTokenRow,
  type CohortSentiment,
  type CohortSummaryCard,
  type CohortWindowKey,
  type CopyGuardAssessment,
  type CopyGuardAuditMachineCode,
  type CopyGuardAuditRequest,
  type CopyGuardAuditResponse,
  type CopyGuardSimulateRequest,
  type CopyGuardSimulateResponse,
  type CopyGuardTradeSide,
  type CopyGuardVerdict,
  type DataOrigin,
  type DiagnosticResponse,
  type FeedCardRow,
  type FeedResponse,
  type HealthResponse,
  type HeatmapResponse,
  type HeatmapTokenRow,
  type IntelligenceStateResponse,
  type LeaderboardResponse,
  type LeaderboardWalletRow,
  type MarketRegime,
  type OverviewResponse,
  type PitCrucibleObservationRow,
  type PitCrucibleResponse,
  type PortfolioHoldingRow,
  type PortfolioResponse,
  type ProofWallResponse,
  type ProofWallRow,
  type ProvenanceMeta,
  type ProvenanceOrigin,
  type RegimePulse,
  type RwaAssetRow,
  type RwasResponse,
  type SearchResponse,
  type SearchTokenHit,
  type SearchWalletHit,
  type SeedWalletSnapshotRow,
  type SolaSwarmSeedSnapshot,
  type SwarmFormationRow,
  type SwarmsResponse,
  type TapeResponse,
  type TapeTradeRow,
  type TokenDetailResponse,
  type TokenOhlcvResponse,
  type TokenOhlcvTimeframe,
  type UniverseFunnel,
  type WalletProfileResponse,
} from "../domain/contracts.ts";
import { evaluateCopyGuard } from "../domain/copyguard.ts";
import { buildWalletDiagnostic } from "../domain/diagnostics.ts";
import {
  CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
  CANONICAL_SETTLEMENT_BY_MINT,
  CURATED_RWA_ALLOWLIST_MINTS,
  CURATED_RWA_ASSETS,
  CURATED_RWA_BY_MINT,
  getUsEquitiesMarketHoursStatus,
  type CuratedRwaDefinition,
} from "../domain/rwa-catalog.ts";
import {
  clusterWalletsByFunder,
  isDenylistedEntityLabel,
  isKnownCexLabel,
  KNOWN_SOLANA_CEX_ADDRESSES,
  scoreSmartWallet,
  toMachineEpistemicVerdict,
  type SmartWalletScore,
} from "../domain/scoring.ts";
import {
  COPYGUARD_EXEC_META_KEY,
  SwarmPersistence,
  type PersistedFormationRow,
  type PersistedPitCrucibleRow,
  type PersistedTokenFlowRow,
  type PersistedWalletRecord,
  type TokenFlowBucket,
  type WalletAggregateStats,
} from "../persistence.ts";
import { SingleFlight } from "../single-flight.ts";
import {
  CANONICAL_SOL_USDC_ORCA_POOL,
  CoinGeckoClient,
  MAX_TOKENS_MULTI_BATCH,
  SOL_NATIVE_MINT,
  type CoinGeckoError,
  type MegafilterPool,
  type OnchainTradeRow,
  type OnchainTradesPage,
  type WalletBalanceRow,
  type WalletPnlResult,
} from "./coingecko.ts";
import {
  JupiterClient,
  USDC_MINT,
  type JupiterError,
  type JupiterQuoteResponse,
  type JupiterRoundTripImpactResult,
} from "./jupiter.ts";
import {
  SolanaRpcClient,
  SPL_TOKEN_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  type FirstFunderResult,
  type MintAudit,
  type SolanaError,
} from "./solana-rpc.ts";

export class SwarmEngineBadRequestError extends Data.TaggedError("SwarmEngineBadRequestError")<{
  readonly field?: string;
  readonly message: string;
}> {}

export class SwarmEngineRateLimitError extends Data.TaggedError("SwarmEngineRateLimitError")<{
  readonly retryAfterSeconds?: number;
  readonly message: string;
}> {}

export class SwarmEngineUpstreamError extends Data.TaggedError("SwarmEngineUpstreamError")<{
  readonly service: string;
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type SwarmEngineError =
  | SwarmEngineBadRequestError
  | SwarmEngineRateLimitError
  | SwarmEngineUpstreamError;

export interface AlarmTickSummary {
  readonly tick: number;
  readonly phase: number;
  readonly subrequests: number;
  readonly updatedAt: string;
}

export interface LiveStreamIngestResult {
  readonly acceptedTapeRows: number;
  readonly mutatedSwarms: ReadonlyArray<SwarmFormationRow>;
  readonly crucibleOpened: number;
}

export interface SwarmEngineShape {
  readonly getHealth: () => Effect.Effect<HealthResponse>;
  readonly getIntelligenceState: () => Effect.Effect<IntelligenceStateResponse>;
  readonly getCohortMatrix: (window: CohortWindowKey) => Effect.Effect<CohortMatrixResponse>;
  readonly getOverview: () => Effect.Effect<OverviewResponse>;
  readonly getLeaderboard: () => Effect.Effect<LeaderboardResponse>;
  readonly getSwarms: () => Effect.Effect<SwarmsResponse>;
  readonly getProofWall: () => Effect.Effect<ProofWallResponse>;
  readonly getPitCrucible: () => Effect.Effect<PitCrucibleResponse>;
  readonly getTape: () => Effect.Effect<TapeResponse>;
  readonly getRwas: () => Effect.Effect<RwasResponse>;
  readonly getHeatmap: () => Effect.Effect<HeatmapResponse>;
  readonly getFeed: () => Effect.Effect<FeedResponse>;
  readonly search: (
    query: string,
    limit?: number,
  ) => Effect.Effect<SearchResponse, SwarmEngineError>;
  readonly getTokenDetail: (
    mint: string,
  ) => Effect.Effect<TokenDetailResponse, SwarmEngineError>;
  readonly getTokenOhlcv: (
    mint: string,
    timeframe: TokenOhlcvTimeframe,
    poolHint?: string | null,
  ) => Effect.Effect<TokenOhlcvResponse, SwarmEngineError>;
  readonly getWalletProfile: (
    address: string,
  ) => Effect.Effect<WalletProfileResponse, SwarmEngineError>;
  readonly getPortfolio: (
    walletAddress: string,
  ) => Effect.Effect<PortfolioResponse, SwarmEngineError>;
  readonly diagnoseWallet: (
    address: string,
  ) => Effect.Effect<DiagnosticResponse, SwarmEngineError>;
  readonly simulateCopyGuard: (
    req: CopyGuardSimulateRequest,
  ) => Effect.Effect<CopyGuardSimulateResponse, SwarmEngineError>;
  readonly auditCopyGuard: (
    req: CopyGuardAuditRequest,
  ) => Effect.Effect<CopyGuardAuditResponse, SwarmEngineError>;
  readonly ingestLiveStreamTrades: (
    poolMeta: MegafilterPool,
    trades: ReadonlyArray<OnchainTradeRow>,
  ) => Effect.Effect<LiveStreamIngestResult>;
  readonly runAlarmTick: (opts?: {
    readonly nextAlarmAt?: string;
  }) => Effect.Effect<AlarmTickSummary>;
}

interface AlarmMeta {
  readonly alarmLastTickAt: string | null;
  readonly nextAlarmAt: string | null;
  readonly tickCount: number;
  readonly lastWalletDiscoveryAt: string | null;
  readonly lastLiveTradeIngestAt: string | null;
  readonly hotPoolsUpdatedAt?: string | null;
  readonly solanaEpoch?: string | null;
  readonly solanaSlot?: string | null;
}

interface RwaRefreshMeta {
  readonly updatedAt: string;
  readonly liveMints: ReadonlyArray<string>;
  readonly auditedAt?: string | null;
  readonly liveAuditedMints?: ReadonlyArray<string>;
  readonly rows?: ReadonlyArray<RwaAssetRow>;
}

interface TokenMetaRecord {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly poolAddress: string;
  readonly dexId: string | null;
  readonly priceUsd: number | null;
  readonly reserveInUsd: number;
  readonly gtScore: number | null;
}

interface EngineState {
  readonly walletsByAddress: ReadonlyMap<string, LeaderboardWalletRow>;
  readonly swarmsByKey: ReadonlyMap<string, SwarmFormationRow>;
  readonly tape: ReadonlyArray<TapeTradeRow>;
  readonly rwasByMint: ReadonlyMap<string, RwaAssetRow>;
  readonly hotPools: ReadonlyArray<MegafilterPool>;
  readonly provenActiveMints: ReadonlyArray<{ readonly mint: string; readonly symbol: string }>;
  readonly tokenMetaByMint: ReadonlyMap<string, TokenMetaRecord>;
  readonly diagnosticPresets: OverviewResponse["diagnosticPresets"];
  readonly pulse: RegimePulse;
  readonly funnel: UniverseFunnel;
  readonly walletStats: WalletAggregateStats | null;
  readonly persistedSeedWalletAddresses: ReadonlySet<string>;
  readonly solanaEpoch: string | null;
  readonly solanaSlot: string | null;
  readonly seededAt: string | null;
  readonly alarmLastTickAt: string | null;
  readonly nextAlarmAt: string | null;
  readonly tickCount: number;
  readonly lastWalletDiscoveryAt: string | null;
  readonly lastLiveTradeIngestAt: string | null;
  readonly hotPoolsUpdatedAt: string | null;
  readonly lastRwaRefreshAt: string | null;
  readonly liveRwaMints: ReadonlySet<string>;
  readonly rwaLiveAuditedAt: string | null;
  readonly liveAuditedRwaMints: ReadonlySet<string>;
  readonly seedTradeIds: ReadonlySet<string>;
}

const DIAGNOSE_CACHE_TTL_MS = 10 * 60 * 1000;
const TOKEN_DETAIL_CACHE_TTL_MS = 2 * 60 * 1000;
const WALLET_PROFILE_CACHE_TTL_MS = 5 * 60 * 1000;
const PORTFOLIO_CACHE_TTL_MS = 30_000;
const AUTO_RESOLVE_AGE_SEC = 7 * 24 * 60 * 60;
const MAX_TAPE_ROWS = 120;
const MAX_SUBREQUESTS_PER_TICK = 18;
const SCORING_HEURISTIC_EPOCH_ISO = "2026-12-09T02:15:00Z";

function normalizeWalletRow(
  raw: SeedWalletSnapshotRow | LeaderboardWalletRow,
  originOverride?: DataOrigin,
): LeaderboardWalletRow {
  const origin: DataOrigin = originOverride ?? raw.origin ?? "seed";
  const nonOffDexBotSignals = raw.botSignals.filter((s) => s !== "off_dex_inventory_taint");
  const hasRealBotSignal = nonOffDexBotSignals.length > 0;
  const legacyOnlyOffDex =
    !raw.proven &&
    !hasRealBotSignal &&
    (raw.botSignals.includes("off_dex_inventory_taint") ||
      raw.leakArchetype === "off_dex_inventory_taint");

  const ledgerCoverageBps =
    typeof raw.ledgerCoverageBps === "number" && Number.isFinite(raw.ledgerCoverageBps)
      ? Math.min(10_000, Math.max(0, Math.round(raw.ledgerCoverageBps)))
      : Math.min(10_000, Math.max(0, Math.round((1 - (raw.offDexTaintPct ?? 0)) * 10_000)));

  const isLegacyUnverifiedLiveProven =
    origin === "live" && raw.epistemicVerdict === undefined && raw.proven === true;

  let epistemicVerdict: ApiEpistemicVerdict;
  if (isLegacyUnverifiedLiveProven) {
    epistemicVerdict = "UNMEASURED";
  } else if (
    raw.epistemicVerdict !== undefined &&
    !(raw.epistemicVerdict === "ACTIVE_VERIFIED" && !raw.proven)
  ) {
    epistemicVerdict = raw.epistemicVerdict;
  } else if (raw.proven) {
    epistemicVerdict = "ACTIVE_VERIFIED";
  } else if (legacyOnlyOffDex) {
    epistemicVerdict = "PARTIAL_OFF_DEX";
  } else if (raw.isMarketMakerOrArb || hasRealBotSignal) {
    epistemicVerdict = "BOT_OR_ARB";
  } else if (raw.decidedTokens < minDecidedTokens) {
    epistemicVerdict = "UNMEASURED";
  } else {
    epistemicVerdict = "FAIL";
  }

  const proven = epistemicVerdict === "ACTIVE_VERIFIED";
  const isMarketMakerOrArb =
    epistemicVerdict === "PARTIAL_OFF_DEX" ? false : Boolean(raw.isMarketMakerOrArb);
  const botSignals =
    epistemicVerdict === "PARTIAL_OFF_DEX" ? nonOffDexBotSignals : raw.botSignals;

  return {
    ...raw,
    origin,
    proven,
    isMarketMakerOrArb,
    botSignals,
    epistemicVerdict,
    ledgerCoverageBps,
    top1ConcentrationBps: isLegacyUnverifiedLiveProven
      ? 0
      : typeof raw.top1ConcentrationBps === "number" && Number.isFinite(raw.top1ConcentrationBps)
        ? Math.min(10_000, Math.max(0, Math.round(raw.top1ConcentrationBps)))
        : proven
          ? 1500
          : 0,
    recentClosedLots14d: isLegacyUnverifiedLiveProven
      ? 0
      : typeof raw.recentClosedLots14d === "number" && Number.isFinite(raw.recentClosedLots14d)
        ? Math.max(0, Math.trunc(raw.recentClosedLots14d))
        : proven
          ? 2
          : 0,
    g2CurrencyPass: isLegacyUnverifiedLiveProven
      ? false
      : raw.g2CurrencyPass !== undefined
        ? Boolean(raw.g2CurrencyPass)
        : proven,
    g2CurrencyStatus: isLegacyUnverifiedLiveProven
      ? "UNMEASURED"
      : raw.g2CurrencyStatus !== undefined
        ? raw.g2CurrencyStatus
        : proven
          ? "PASS"
          : "UNMEASURED",
    heldBagDrawdownBps: isLegacyUnverifiedLiveProven
      ? null
      : raw.heldBagDrawdownBps !== undefined
        ? raw.heldBagDrawdownBps
        : proven
          ? 0
          : null,
    heldBagMtmStatus: isLegacyUnverifiedLiveProven
      ? "UNMEASURED"
      : raw.heldBagMtmStatus !== undefined
        ? raw.heldBagMtmStatus
        : proven
          ? "VERIFIED"
          : "UNMEASURED",
    verifiedHeldUnrealizedPnlUsd: isLegacyUnverifiedLiveProven
      ? null
      : raw.verifiedHeldUnrealizedPnlUsd !== undefined
        ? raw.verifiedHeldUnrealizedPnlUsd
        : proven
          ? 0
          : null,
    unpricedHeldCostUsd:
      typeof raw.unpricedHeldCostUsd === "number" && Number.isFinite(raw.unpricedHeldCostUsd)
        ? raw.unpricedHeldCostUsd
        : 0,
    measuredHoldSec:
      raw.measuredHoldSec !== undefined ? raw.measuredHoldSec : (raw.avgHoldSec ?? null),
    profitFactor: raw.profitFactor ?? null,
    avgHoldSec: raw.avgHoldSec ?? null,
    tradesPerDay: raw.tradesPerDay ?? null,
  };
}

function persistedCrucibleRowToState(row: PersistedPitCrucibleRow): PitCrucibleState {
  const cohort: CrucibleCohort =
    row.epistemicVerdict === "ACTIVE_VERIFIED" ? "ActiveVerified" : "PartialOffDex";
  return {
    phase: row.phase,
    cohort,
    signalTs: row.signalTs,
    t0RecordedAt: row.t0RecordedAt,
    t0EntryOutRaw: row.t0EntryOutRaw,
    t0RtImpactBps: row.t0RtImpactBps,
    h15mStatus: row.h15mStatus,
    h15mTs: row.h15mStatus === "HPending" ? 0 : (row.h15mTs ?? 0),
    h15mExitUsdcRaw: row.h15mStatus === "HQuoted" ? (row.h15mExitUsdcRaw ?? 0) : 0,
    h15mNetReturnBps:
      row.h15mStatus === "HQuoted"
        ? (row.h15mNetReturnBps ?? 0)
        : row.h15mStatus === "HUnroutable"
          ? -10000
          : 0,
    h4hStatus: row.h4hStatus,
    h4hTs: row.h4hStatus === "HPending" ? 0 : (row.h4hTs ?? 0),
    h4hExitUsdcRaw: row.h4hStatus === "HQuoted" ? (row.h4hExitUsdcRaw ?? 0) : 0,
    h4hNetReturnBps:
      row.h4hStatus === "HQuoted"
        ? (row.h4hNetReturnBps ?? 0)
        : row.h4hStatus === "HUnroutable"
          ? -10000
          : 0,
    h24hStatus: row.h24hStatus,
    h24hTs: row.h24hStatus === "HPending" ? 0 : (row.h24hTs ?? 0),
    h24hExitUsdcRaw: row.h24hStatus === "HQuoted" ? (row.h24hExitUsdcRaw ?? 0) : 0,
    h24hNetReturnBps:
      row.h24hStatus === "HQuoted"
        ? (row.h24hNetReturnBps ?? 0)
        : row.h24hStatus === "HUnroutable"
          ? -10000
          : 0,
    clock: row.clock,
  };
}

function stateToPersistedCrucibleRow(
  observationId: string,
  walletAddress: string,
  tokenMint: string,
  tokenSymbol: string,
  state: PitCrucibleState,
): PersistedPitCrucibleRow {
  const epistemicVerdict: "ACTIVE_VERIFIED" | "PARTIAL_OFF_DEX" =
    state.cohort === "PartialOffDex" ? "PARTIAL_OFF_DEX" : "ACTIVE_VERIFIED";
  const phase: "Open" | "Complete" = state.phase === "Complete" ? "Complete" : "Open";

  const mapNetReturn = (status: HorizonStatus, bps: number): number | null => {
    if (status === "HQuoted") return bps;
    if (status === "HUnroutable") return -10000;
    return null;
  };
  const mapExitRaw = (status: HorizonStatus, raw: number): number | null => {
    if (status === "HQuoted") return raw;
    if (status === "HUnroutable") return 0;
    return null;
  };

  return {
    observationId,
    walletAddress,
    epistemicVerdict,
    tokenMint,
    tokenSymbol,
    signalTs: state.signalTs,
    t0RecordedAt: state.t0RecordedAt,
    t0EntryOutRaw: state.t0EntryOutRaw,
    t0RtImpactBps: state.t0RtImpactBps,
    phase,
    h15mStatus: state.h15mStatus,
    h15mTs: state.h15mStatus === "HPending" ? null : state.h15mTs,
    h15mExitUsdcRaw: mapExitRaw(state.h15mStatus, state.h15mExitUsdcRaw),
    h15mNetReturnBps: mapNetReturn(state.h15mStatus, state.h15mNetReturnBps),
    h4hStatus: state.h4hStatus,
    h4hTs: state.h4hStatus === "HPending" ? null : state.h4hTs,
    h4hExitUsdcRaw: mapExitRaw(state.h4hStatus, state.h4hExitUsdcRaw),
    h4hNetReturnBps: mapNetReturn(state.h4hStatus, state.h4hNetReturnBps),
    h24hStatus: state.h24hStatus,
    h24hTs: state.h24hStatus === "HPending" ? null : state.h24hTs,
    h24hExitUsdcRaw: mapExitRaw(state.h24hStatus, state.h24hExitUsdcRaw),
    h24hNetReturnBps: mapNetReturn(state.h24hStatus, state.h24hNetReturnBps),
    clock: state.clock,
  };
}

function toPublicCrucibleRow(row: PersistedPitCrucibleRow): PitCrucibleObservationRow {
  return {
    observationId: row.observationId,
    walletAddress: row.walletAddress,
    epistemicVerdict: row.epistemicVerdict,
    tokenMint: row.tokenMint,
    tokenSymbol: row.tokenSymbol,
    signalTs: row.signalTs,
    t0RecordedAt: row.t0RecordedAt,
    t0EntryOutRaw: row.t0EntryOutRaw,
    t0RtImpactBps: row.t0RtImpactBps,
    phase: row.phase,
    h15mStatus: row.h15mStatus,
    h15mTs: row.h15mTs,
    h15mNetReturnBps: row.h15mNetReturnBps,
    h4hStatus: row.h4hStatus,
    h4hTs: row.h4hTs,
    h4hNetReturnBps: row.h4hNetReturnBps,
    h24hStatus: row.h24hStatus,
    h24hTs: row.h24hTs,
    h24hNetReturnBps: row.h24hNetReturnBps,
  };
}

function summarizeCrucibleCohort(
  rows: ReadonlyArray<PitCrucibleObservationRow>,
): CohortCrucibleSummary {
  let completeCount = 0;
  let unroutableCount = 0;
  const t0Impacts: number[] = [];
  const r15m: number[] = [];
  const r4h: number[] = [];
  const r24h: number[] = [];

  for (const row of rows) {
    if (row.phase === "Complete") completeCount += 1;
    if (
      row.h15mStatus === "HUnroutable" ||
      row.h4hStatus === "HUnroutable" ||
      row.h24hStatus === "HUnroutable"
    ) {
      unroutableCount += 1;
    }
    t0Impacts.push(row.t0RtImpactBps);
    if (
      (row.h15mStatus === "HQuoted" || row.h15mStatus === "HUnroutable") &&
      row.h15mNetReturnBps !== null
    ) {
      r15m.push(row.h15mNetReturnBps);
    }
    if (
      (row.h4hStatus === "HQuoted" || row.h4hStatus === "HUnroutable") &&
      row.h4hNetReturnBps !== null
    ) {
      r4h.push(row.h4hNetReturnBps);
    }
    if (
      (row.h24hStatus === "HQuoted" || row.h24hStatus === "HUnroutable") &&
      row.h24hNetReturnBps !== null
    ) {
      r24h.push(row.h24hNetReturnBps);
    }
  }

  return {
    count: rows.length,
    completeCount,
    unroutableCount,
    medianT0RtImpactBps: computeMedianNullable(t0Impacts),
    median15mNetBps: computeMedianNullable(r15m),
    median4hNetBps: computeMedianNullable(r4h),
    median24hNetBps: computeMedianNullable(r24h),
  };
}

function isAlreadyScoredCurrent(w: LeaderboardWalletRow | undefined): boolean {
  if (!w || w.origin !== "live") return false;
  if (w.scoredAt !== undefined && w.scoredAt !== null && w.scoredAt >= SCORING_HEURISTIC_EPOCH_ISO) {
    return true;
  }
  if (
    w.proven ||
    (w.epistemicVerdict === "UNMEASURED" &&
      (w.decidedTokens >= minDecidedTokens || w.realizedPnlUsd >= 5_000)) ||
    w.leakArchetype === "off_dex_inventory_taint" ||
    w.epistemicVerdict === "PARTIAL_OFF_DEX" ||
    w.botSignals.includes("off_dex_inventory_taint") ||
    w.botSignals.includes("atomic_arb_bot")
  ) {
    return false;
  }
  return true;
}

const EXCLUDED_HOT_MINTS = new Set<string>([
  SOL_NATIVE_MINT,
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
  "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", // USDY
  "AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj", // syrupUSDC
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", // cbBTC
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // WBTC
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // WETH
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // jupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", // INF
]);

const EXCLUDED_HOT_SYMBOLS = new Set<string>([
  "SOL",
  "WSOL",
  "USDC",
  "USDT",
  "PYUSD",
  "USDS",
  "USD1",
  "USDY",
  "SYRUPUSDC",
  "USDG",
  "CBBTC",
  "WBTC",
  "WETH",
  "JITOSOL",
  "MSOL",
  "BSOL",
  "JUPSOL",
  "INF",
]);

function isExcludedHotPool(pool: MegafilterPool): boolean {
  if (EXCLUDED_HOT_MINTS.has(pool.baseTokenMint)) return true;
  const symbol = pool.baseTokenSymbol?.trim().toUpperCase();
  return symbol !== undefined && symbol.length > 0 && EXCLUDED_HOT_SYMBOLS.has(symbol);
}

const DISCOVERY_ALPHA_MINTS: ReadonlyArray<{ readonly mint: string; readonly symbol: string }> = [
  { symbol: "PUMP", mint: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn" },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "RAY", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "Fartcoin", mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump" },
  { symbol: "TRUMP", mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN" },
];

export const SEARCH_BLUECHIP_MINTS: ReadonlyArray<{ readonly mint: string; readonly symbol: string }> = [
  ...DISCOVERY_ALPHA_MINTS,
  { symbol: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "PENGU", mint: "2zMMhcVQEXDtdE4vsFS7S7D5oUodfJHE8vd1gnBouauv" },
  { symbol: "ORCA", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE" },
  { symbol: "DRIFT", mint: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7" },
  { symbol: "PYTH", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
  { symbol: "JTO", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL" },
  { symbol: "KMNO", mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS" },
  { symbol: "POPCAT", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" },
  { symbol: "MEW", mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5" },
  { symbol: "BOME", mint: "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82" },
];

const COHORT_DEFINITIONS: ReadonlyArray<CohortDefinition> = [
  {
    id: "tier_a",
    label: "Tier A Proven",
    shortLabel: "Tier A",
    band: "skill" satisfies CohortBand,
    description: "Elite PnL-gated human wallets (skill >= 1800, proven edge, zero bot signals)",
  },
  {
    id: "tier_b",
    label: "Tier B Proven",
    shortLabel: "Tier B",
    band: "skill" satisfies CohortBand,
    description: "Verified profitable human wallets (skill 1600–1799, proven edge)",
  },
  {
    id: "developing",
    label: "Developing",
    shortLabel: "Devel",
    band: "skill" satisfies CohortBand,
    description: "Positive realized PnL non-bot wallets building sample depth or profit factor",
  },
  {
    id: "rejected_bots",
    label: "Rejected Bots/MMs",
    shortLabel: "Bots/MMs",
    band: "skill" satisfies CohortBand,
    description: "Filtered MEV, market-maker, and arb bot wallets (contrarian counter-signal)",
    isContrarian: true,
  },
  {
    id: "mega_whales",
    label: "Mega Whales (>$1M)",
    shortLabel: "Mega >$1M",
    band: "scale" satisfies CohortBand,
    description: "Non-bot wallets with >= $1M portfolio value or realized PnL scale",
  },
  {
    id: "whales",
    label: "Whales ($100k–$1M)",
    shortLabel: "Whales",
    band: "scale" satisfies CohortBand,
    description: "Non-bot wallets with $100k–$1M portfolio value or realized PnL scale",
  },
  {
    id: "sharks",
    label: "Sharks ($10k–$100k)",
    shortLabel: "Sharks",
    band: "scale" satisfies CohortBand,
    description: "Non-bot wallets with $10k–$100k portfolio value or realized PnL scale",
  },
];

function isBotWallet(w: LeaderboardWalletRow): boolean {
  if (w.epistemicVerdict === "ACTIVE_VERIFIED" || w.epistemicVerdict === "PARTIAL_OFF_DEX") {
    return false;
  }
  return (
    w.epistemicVerdict === "BOT_OR_ARB" ||
    w.isMarketMakerOrArb ||
    w.leakArchetype === "market_maker_or_arb_bot" ||
    w.leakArchetype === "mev_or_anomalous_flow"
  );
}

function classifyWalletCohorts(w: LeaderboardWalletRow): ReadonlyArray<CohortId> {
  const cohorts: CohortId[] = [];
  const isBot = isBotWallet(w);

  if (w.epistemicVerdict === "ACTIVE_VERIFIED" && w.proven && w.tier === "A") {
    cohorts.push("tier_a");
  } else if (w.epistemicVerdict === "ACTIVE_VERIFIED" && w.proven && w.tier === "B") {
    cohorts.push("tier_b");
  } else if (isBot) {
    cohorts.push("rejected_bots");
  } else if (w.realizedPnlUsd > 0) {
    cohorts.push("developing");
  }

  if (!isBot) {
    const positiveRealized = Math.max(0, w.realizedPnlUsd);
    const scaleUsd = Math.max(w.portfolioValueUsd ?? 0, positiveRealized);
    if (scaleUsd >= 1_000_000) {
      cohorts.push("mega_whales");
    } else if (scaleUsd >= 100_000) {
      cohorts.push("whales");
    } else if (scaleUsd >= 10_000) {
      cohorts.push("sharks");
    }
  }

  return cohorts;
}

function classifyFlowBucket(w: LeaderboardWalletRow | undefined): TokenFlowBucket | null {
  if (w === undefined) return "bot";
  if (w.epistemicVerdict === "ACTIVE_VERIFIED" && w.proven) {
    return "proven";
  }
  if (w.epistemicVerdict === "PARTIAL_OFF_DEX") {
    return null;
  }
  return "bot";
}

function classifyCohortSentiment(biasPct: number, totalUsd: number): CohortSentiment {
  if (totalUsd <= 0) return "neutral";
  if (biasPct >= 50) return "very_bullish";
  if (biasPct >= 15) return "bullish";
  if (biasPct <= -50) return "very_bearish";
  if (biasPct <= -15) return "bearish";
  return "neutral";
}

function roundUsd2(value: number): number {
  return Math.round(value * 100) / 100;
}

function mapCoinGeckoError(err: CoinGeckoError): SwarmEngineError {
  switch (err._tag) {
    case "CoinGeckoValidationError":
      return new SwarmEngineBadRequestError({
        field: err.field,
        message: err.message,
      });
    case "CoinGeckoRateLimitError":
      return new SwarmEngineRateLimitError({
        retryAfterSeconds: 60,
        message: err.message,
      });
    case "CoinGeckoConfigError":
      return new SwarmEngineUpstreamError({
        service: "coingecko",
        status: 503,
        message: err.message,
      });
    case "CoinGeckoRequestError":
      return new SwarmEngineUpstreamError({
        service: "coingecko",
        ...(err.status !== undefined ? { status: err.status } : {}),
        message: err.message,
        cause: err.cause,
      });
  }
}

function mapJupiterError(err: JupiterError): SwarmEngineError {
  switch (err._tag) {
    case "JupiterRateLimitError":
      return new SwarmEngineRateLimitError({
        retryAfterSeconds: 15,
        message: err.message,
      });
    case "JupiterNoRoutesError":
      return new SwarmEngineUpstreamError({
        service: "jupiter",
        status: err.status ?? 404,
        message: err.message,
      });
    case "JupiterRequestError":
      return new SwarmEngineUpstreamError({
        service: "jupiter",
        ...(err.status !== undefined ? { status: err.status } : {}),
        message: err.message,
        cause: err.cause,
      });
  }
}

function mapSolanaError(err: SolanaError): SwarmEngineError {
  switch (err._tag) {
    case "SolanaInvalidAddressError":
      return new SwarmEngineBadRequestError({
        field: "address",
        message: err.message,
      });
    case "SolanaRpcError":
      return new SwarmEngineUpstreamError({
        service: "solana-rpc",
        status: 502,
        message: err.message,
        cause: err.cause,
      });
  }
}

function deriveFormationOrigin(formationKey: string): DataOrigin {
  return formationKey.startsWith("seed:") ? "seed" : "live";
}

function maxIso(timestamps: ReadonlyArray<string>, fallback: string): string {
  let best: string | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms)) {
      if (ms > bestMs) {
        bestMs = ms;
        best = ts;
      }
    } else if (best === null || ts > best) {
      best = ts;
    }
  }
  return best ?? fallback;
}

function resolveOriginAndUpdatedAt(
  liveUpdatedAts: ReadonlyArray<string>,
  seedCount: number,
  seededAt: string,
): {
  readonly dataOrigin: ProvenanceOrigin;
  readonly liveCount: number;
  readonly seedCount: number;
  readonly updatedAt: string;
} {
  const liveCount = liveUpdatedAts.length;
  const dataOrigin: ProvenanceOrigin =
    liveCount > 0 && seedCount > 0 ? "mixed" : liveCount > 0 ? "live" : "seed";
  const updatedAt = liveCount > 0 ? maxIso(liveUpdatedAts, seededAt) : seededAt;
  return {
    dataOrigin,
    liveCount,
    seedCount,
    updatedAt,
  };
}

function selectRotatingPools(
  pools: ReadonlyArray<MegafilterPool>,
  offset: number,
  count: number,
): ReadonlyArray<MegafilterPool> {
  if (pools.length === 0 || count <= 0) return [];
  const limit = Math.min(count, pools.length);
  const start = ((Math.trunc(offset) % pools.length) + pools.length) % pools.length;
  const selected: MegafilterPool[] = [];
  const seenMints = new Set<string>();
  for (let i = 0; i < pools.length && selected.length < limit; i++) {
    const pool = pools[(start + i) % pools.length]!;
    if (seenMints.has(pool.baseTokenMint)) continue;
    seenMints.add(pool.baseTokenMint);
    selected.push(pool);
  }
  return selected;
}

function makeProvenance(
  source: string,
  updatedAt: string,
  intervalLabel: string,
  rowsShown: number,
  rowsAvailable: number,
  meta: {
    readonly dataOrigin: ProvenanceOrigin;
    readonly liveCount: number;
    readonly seedCount: number;
    readonly nextRefreshAt: string | null;
  },
): ProvenanceMeta {
  return {
    source,
    updatedAt,
    intervalLabel,
    rowsShown,
    rowsAvailable,
    attribution: COINGECKO_ATTRIBUTION,
    dataOrigin: meta.dataOrigin,
    liveCount: meta.liveCount,
    seedCount: meta.seedCount,
    nextRefreshAt: meta.nextRefreshAt,
  };
}

function computeMedianNullable(values: ReadonlyArray<number>): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  if (clean.length % 2 === 1) return Math.round(clean[mid]!);
  return Math.round((clean[mid - 1]! + clean[mid]!) / 2);
}

function computeReturnBps(
  direction: SwarmDirection,
  entryPriceMicroUsd: number,
  currentPriceUsd: number | null,
): number | null {
  if (currentPriceUsd === null || !Number.isFinite(currentPriceUsd) || currentPriceUsd <= 0) {
    return null;
  }
  const entryUsd = entryPriceMicroUsd / 1_000_000;
  if (!Number.isFinite(entryUsd) || entryUsd <= 0) {
    return null;
  }
  const raw =
    direction === "Accumulation"
      ? ((currentPriceUsd - entryUsd) / entryUsd) * 10_000
      : ((entryUsd - currentPriceUsd) / entryUsd) * 10_000;
  const rounded = Math.round(raw);
  return Math.min(maxOutcomeReturnBps, Math.max(minOutcomeReturnBps, rounded));
}

function parseTimestampSec(raw: string | null | undefined, fallbackSec: number): number {
  if (!raw) return fallbackSec;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fallbackSec;
  const num = Number(trimmed);
  if (Number.isFinite(num) && num > 0) {
    return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : fallbackSec;
}

function toLeaderboardRow(
  score: SmartWalletScore,
  funder: FirstFunderResult | null,
  label: string | null,
  sourceTokenSymbol: string | null,
  origin: DataOrigin = "live",
  scoredAt?: string,
): LeaderboardWalletRow {
  const funderAddress = funder?.funderAddress ?? null;
  const rootFunderAddress = funder?.rootFunderAddress ?? funderAddress;
  const effectiveFunder =
    rootFunderAddress &&
    !funder?.historyTruncated &&
    !KNOWN_SOLANA_CEX_ADDRESSES.has(rootFunderAddress)
      ? rootFunderAddress
      : null;
  const funderClusterId = effectiveFunder
    ? `funder:${effectiveFunder}`
    : `wallet:${score.walletAddress}`;

  return {
    walletAddress: score.walletAddress,
    label,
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
    winRate: score.winRate,
    wilsonLowerBound: score.wilsonLowerBound,
    realizedPnlUsd: score.realizedPnlUsd,
    unrealizedPnlUsd: score.unrealizedPnlUsd,
    profitFactor: score.profitFactor,
    anomalousBps: score.anomalousBps,
    avgHoldSec: score.avgHoldSec,
    tradesPerDay: score.tradesPerDay,
    offDexTaintPct: score.offDexTaintPct,
    missingTailLossUsd: score.missingTailLossUsd,
    portfolioValueUsd: score.portfolioValueUsd,
    isMarketMakerOrArb: score.isMarketMakerOrArb,
    botSignals: score.botSignals,
    rejectionReasons: score.rejectionReasons,
    leakArchetype: score.leakArchetype,
    funderAddress,
    rootFunderAddress,
    funderClusterId,
    sourceTokenSymbol,
    origin,
    ...(scoredAt !== undefined ? { scoredAt } : {}),
  };
}

function computeUniverseFunnel(
  wallets: ReadonlyArray<LeaderboardWalletRow>,
): UniverseFunnel {
  if (wallets.length === 0) {
    return {
      scanned: 0,
      botsRejected: 0,
      negativePnlRejected: 0,
      insufficientSampleRejected: 0,
      sybilCollapsed: 0,
      provenTierA: 0,
      provenTierB: 0,
      provenTotal: 0,
    };
  }

  let botsRejected = 0;
  let negativePnlRejected = 0;
  let insufficientSampleRejected = 0;
  let provenTierA = 0;
  let provenTierB = 0;
  let provenTotal = 0;
  const provenClusterIds = new Set<string>();
  let sybilCollapsed = 0;

  for (const w of wallets) {
    if (w.epistemicVerdict === "ACTIVE_VERIFIED" && w.proven) {
      provenTotal += 1;
      if (w.tier === "A") provenTierA += 1;
      else if (w.tier === "B") provenTierB += 1;
      if (provenClusterIds.has(w.funderClusterId)) {
        sybilCollapsed += 1;
      } else {
        provenClusterIds.add(w.funderClusterId);
      }
    } else if (isBotWallet(w)) {
      botsRejected += 1;
    } else if (
      w.epistemicVerdict === "PARTIAL_OFF_DEX" ||
      w.epistemicVerdict === "UNMEASURED" ||
      w.leakArchetype === "insufficient_sample"
    ) {
      insufficientSampleRejected += 1;
    } else {
      negativePnlRejected += 1;
    }
  }

  return {
    scanned: wallets.length,
    botsRejected,
    negativePnlRejected,
    insufficientSampleRejected,
    sybilCollapsed,
    provenTierA,
    provenTierB,
    provenTotal,
  };
}

function reconcileSqlWalletStats(
  wallets: ReadonlyArray<LeaderboardWalletRow>,
  sqlStats: WalletAggregateStats | null,
  persistedSeedWalletAddresses: ReadonlySet<string>,
): WalletAggregateStats | null {
  if (sqlStats === null || !sqlStats.hydratedCapped) {
    return null;
  }
  let extraTotal = 0;
  let extraSeedProven = 0;
  let extraTierA = 0;
  let extraTierB = 0;
  let extraBotsRejected = 0;
  let extraInsufficient = 0;
  let extraNegativePnl = 0;
  const byVerdict: Record<ApiEpistemicVerdict, number> = {
    ACTIVE_VERIFIED: sqlStats.byVerdict.ACTIVE_VERIFIED,
    PARTIAL_OFF_DEX: sqlStats.byVerdict.PARTIAL_OFF_DEX,
    UNMEASURED: sqlStats.byVerdict.UNMEASURED,
    BOT_OR_ARB: sqlStats.byVerdict.BOT_OR_ARB,
    FAIL: sqlStats.byVerdict.FAIL,
  };

  for (const w of wallets) {
    // Only add in-memory-only seed wallets not already persisted in SQL (active_rows hydrates all SQL seed rows)
    if (w.origin !== "seed" || persistedSeedWalletAddresses.has(w.walletAddress)) {
      continue;
    }
    extraTotal += 1;
    byVerdict[w.epistemicVerdict] = (byVerdict[w.epistemicVerdict] ?? 0) + 1;
    if (w.epistemicVerdict === "ACTIVE_VERIFIED" && w.proven) {
      extraSeedProven += 1;
      if (w.tier === "A") extraTierA += 1;
      else if (w.tier === "B") extraTierB += 1;
    } else if (isBotWallet(w)) {
      extraBotsRejected += 1;
    } else if (
      w.epistemicVerdict === "PARTIAL_OFF_DEX" ||
      w.epistemicVerdict === "UNMEASURED" ||
      w.leakArchetype === "insufficient_sample"
    ) {
      extraInsufficient += 1;
    } else {
      extraNegativePnl += 1;
    }
  }

  if (extraTotal === 0) {
    return sqlStats;
  }
  return {
    total: sqlStats.total + extraTotal,
    liveTotal: sqlStats.liveTotal,
    liveProven: sqlStats.liveProven,
    seedTotal: sqlStats.seedTotal + extraTotal,
    seedProven: sqlStats.seedProven + extraSeedProven,
    provenTotal: sqlStats.provenTotal + extraSeedProven,
    provenTierA: sqlStats.provenTierA + extraTierA,
    provenTierB: sqlStats.provenTierB + extraTierB,
    botsRejected: sqlStats.botsRejected + extraBotsRejected,
    insufficientSampleRejected: sqlStats.insufficientSampleRejected + extraInsufficient,
    negativePnlRejected: sqlStats.negativePnlRejected + extraNegativePnl,
    byVerdict,
    hydratedCapped: sqlStats.hydratedCapped,
    ...(sqlStats.checkedBootstrapAddresses !== undefined
      ? { checkedBootstrapAddresses: sqlStats.checkedBootstrapAddresses }
      : {}),
  };
}

function hasLiveWalletCohort(
  state: Pick<EngineState, "walletsByAddress" | "walletStats">,
): boolean {
  if ((state.walletStats?.liveTotal ?? 0) > 0) {
    return true;
  }
  for (const w of state.walletsByAddress.values()) {
    if (w.origin === "live") {
      return true;
    }
  }
  return false;
}

function isWalletEligibleForLiveSignals(
  wallet: LeaderboardWalletRow | undefined,
  requireLiveOrigin: boolean,
): wallet is LeaderboardWalletRow {
  if (!wallet) return false;
  if (requireLiveOrigin && wallet.origin !== "live") return false;
  return true;
}

function computeUniverseFunnelWithSqlStats(
  wallets: ReadonlyArray<LeaderboardWalletRow>,
  sqlStats: WalletAggregateStats | null,
  persistedSeedWalletAddresses: ReadonlySet<string>,
): UniverseFunnel {
  const effective = reconcileSqlWalletStats(wallets, sqlStats, persistedSeedWalletAddresses);
  if (effective === null) {
    return computeUniverseFunnel(wallets);
  }
  const provenClusterIds = new Set<string>();
  let sybilCollapsed = 0;
  for (const w of wallets) {
    if (w.epistemicVerdict === "ACTIVE_VERIFIED" && w.proven) {
      if (provenClusterIds.has(w.funderClusterId)) {
        sybilCollapsed += 1;
      } else {
        provenClusterIds.add(w.funderClusterId);
      }
    }
  }
  return {
    scanned: effective.total,
    botsRejected: effective.botsRejected,
    negativePnlRejected: effective.negativePnlRejected,
    insufficientSampleRejected: effective.insufficientSampleRejected,
    sybilCollapsed,
    provenTierA: effective.provenTierA,
    provenTierB: effective.provenTierB,
    provenTotal: effective.provenTotal,
  };
}

function computeRegimePulse(
  prev: RegimePulse,
  swarms: ReadonlyArray<SwarmFormationRow>,
  tape: ReadonlyArray<TapeTradeRow>,
  solPriceUsd: number | null,
  sol24hChangePct: number | null,
  updatedAt: string,
): RegimePulse {
  let activeAccumulationSwarms = 0;
  let activeDistributionSwarms = 0;
  for (const s of swarms) {
    if (s.phase === "Watching" || s.phase === "Confirmed") {
      if (s.direction === "Accumulation") activeAccumulationSwarms += 1;
      else activeDistributionSwarms += 1;
    }
  }

  let buyVol = 0;
  let sellVol = 0;
  for (const t of tape) {
    if (t.kind === "buy") buyVol += Math.max(0, t.volumeInUsd);
    else sellVol += Math.max(0, t.volumeInUsd);
  }
  const totalVol = buyVol + sellVol;
  const buySharePct =
    totalVol > 0 ? Math.round((buyVol / totalVol) * 1000) / 10 : prev.buySharePct;

  const effectiveSol24h = sol24hChangePct ?? prev.sol24hChangePct;
  let score = 0;
  if (effectiveSol24h !== null) {
    if (effectiveSol24h >= 3) score += 2;
    else if (effectiveSol24h >= 0.5) score += 1;
    else if (effectiveSol24h <= -3) score -= 2;
    else if (effectiveSol24h <= -0.5) score -= 1;
  }
  if (buySharePct >= 58) score += 1;
  else if (buySharePct <= 42) score -= 1;
  if (activeAccumulationSwarms > activeDistributionSwarms) score += 1;
  else if (activeDistributionSwarms > activeAccumulationSwarms) score -= 1;

  const regime: MarketRegime =
    score >= 2 ? "RISK-ON" : score <= -2 ? "RISK-OFF" : "CHOPPY";
  const rawConviction = Math.min(5, Math.max(1, 2 + Math.abs(score)));
  const conviction = rawConviction as 1 | 2 | 3 | 4 | 5;

  return {
    regime,
    conviction,
    solPriceUsd: solPriceUsd ?? prev.solPriceUsd,
    sol24hChangePct: effectiveSol24h,
    activeAccumulationSwarms,
    activeDistributionSwarms,
    buySharePct,
    updatedAt,
  };
}

function buildPlaceholderRwaRow(
  def: CuratedRwaDefinition,
  marketHours: "US Equities Open" | "Off-Hours Onchain Liquidity",
): RwaAssetRow {
  const isBlockedControl = def.isNegativeControl;
  const verdict: CopyGuardVerdict = isBlockedControl ? "BLOCKED" : "CAUTION";
  const blockingFlags = isBlockedControl ? 1 : 0;
  const copyGuard: CopyGuardAssessment = {
    tokenMint: def.mint,
    symbol: def.symbol,
    verdict,
    sellBlocked: isBlockedControl,
    reasons: isBlockedControl
      ? ["Token-2022 DefaultAccountState is Frozen (requires issuer KYC allowlist)"]
      : ["Curated RWA issuer controls present (awaiting live refresh)"],
    issuerRestrictions: isBlockedControl
      ? ["DefaultAccountState=Frozen (KYC allowlist required)"]
      : ["Curated RWA issuer compliance controls"],
    tokenProgramLabel: "Token-2022",
    blockingToken2022Flags: blockingFlags,
    extensionKinds: isBlockedControl ? ["DefaultAccountState"] : [],
    transferFeeBps: 0,
    maxTransferFeeBps: 0,
    defaultAccountStateFrozen: isBlockedControl,
    pausable: false,
    paused: false,
    nonTransferable: false,
    permanentDelegate: null,
    transferHookProgramId: null,
    scaledUiMultiplier: null,
    curatedRwaAllowlisted: def.curatedRwaAllowlisted,
    canonicalSettlementAllowlisted: false,
    dormantHookAuthority: null,
    transferFeeConfigAuthority: null,
    pendingScaledUiMultiplier: null,
    pendingScaledUiEffectiveTs: null,
    unknownExtensionDiscriminants: [],
    depthClip10kImpactBps: null,
    poolReserveUsd: null,
    roundTripImpactBps: null,
    routeDexes: [],
    gtScore: null,
    top10HolderPct: null,
    tradeSizeUsd: 1000,
  };

  return {
    mint: def.mint,
    symbol: def.symbol,
    name: def.name,
    issuer: def.issuer,
    category: def.category,
    underlyingTicker: def.underlyingTicker,
    curatedRwaAllowlisted: def.curatedRwaAllowlisted,
    isNegativeControl: def.isNegativeControl,
    priceUsd: null,
    priceChangePct24h: null,
    volume24hUsd: null,
    marketCapUsd: null,
    reserveInUsd: null,
    roundTripImpactBps: null,
    marketHoursStatus: def.category === "treasury" ? "24/7 Treasury" : marketHours,
    copyGuard,
  };
}

function persistedToSwarmRow(row: PersistedFormationRow): SwarmFormationRow {
  const s = row.state;
  return {
    formationKey: row.formationKey,
    origin: deriveFormationOrigin(row.formationKey),
    tokenMint: row.tokenMint,
    symbol: row.symbol,
    name: row.name,
    poolAddress: row.poolAddress,
    dexId: row.dexId,
    phase: s.phase,
    direction: s.direction,
    observedArrivals: s.observedArrivals,
    independentClusters: s.independentClusters,
    requiredClusters: minClusters,
    sybilFlags: s.sybilFlags,
    firstEntryAt: s.firstEntryAt,
    lastEntryAt: s.lastEntryAt,
    minArrivalVolumeCentsSeen: s.minArrivalVolumeCentsSeen,
    windowSec: s.windowSec,
    confirmedAt: s.confirmedAt,
    entryPriceMicroUsd: s.entryPriceMicroUsd,
    currentPriceUsd: row.currentPriceUsd,
    poolReserveUsd: s.poolReserveCents / 100,
    roundTripImpactBps: s.roundTripImpactBps,
    blockingToken2022Flags: s.blockingToken2022Flags,
    copyGuardVerdict: row.copyGuardVerdict,
    signalHash: s.signalHash,
    proofWallIndex: s.proofWallIndex,
    outcomeRecorded: s.outcomeRecorded,
    outcomeReturnBps: s.outcomeReturnBps,
    walletAddresses: row.walletAddresses,
    updatedAt: row.updatedAt,
  };
}

function buildFallbackMintAudit(mint: string): MintAudit {
  const allowlisted = CURATED_RWA_ALLOWLIST_MINTS.has(mint);
  const canonicalAllowlisted = CANONICAL_SETTLEMENT_ALLOWLIST_MINTS.has(mint);
  const def = CURATED_RWA_BY_MINT.get(mint);
  const frozen = def?.isNegativeControl === true;
  return {
    mint,
    tokenProgram: frozen ? TOKEN_2022_PROGRAM_ADDRESS : SPL_TOKEN_PROGRAM_ADDRESS,
    tokenProgramLabel: frozen ? "Token-2022" : "SPL",
    decimals: 6,
    supplyRaw: "0",
    isInitialized: true,
    mintAuthority: null,
    freezeAuthority: null,
    extensionKinds: frozen ? ["DefaultAccountState"] : [],
    transferFeeBps: 0,
    maxTransferFeeBps: 0,
    transferFeeConfigAuthority: null,
    permanentDelegate: null,
    pausable: false,
    paused: false,
    defaultAccountStateFrozen: frozen,
    scaledUiMultiplier: null,
    pendingScaledUiMultiplier: null,
    pendingScaledUiEffectiveTs: null,
    nonTransferable: false,
    transferHookProgramId: null,
    dormantHookAuthority: null,
    mintCloseAuthority: null,
    interestRateAuthority: null,
    confidentialTransferMint: false,
    confidentialMintBurn: false,
    permissionedBurn: false,
    unknownExtensionDiscriminants: [],
    curatedRwaAllowlisted: allowlisted,
    canonicalSettlementAllowlisted: canonicalAllowlisted,
    blockingToken2022Flags: frozen ? 1 : 0,
  };
}

function buildSeedRehydrationPayload(
  s: SwarmFormationRow,
  walletsByAddress: ReadonlyMap<string, LeaderboardWalletRow>,
): {
  readonly state: SwarmFormation;
  readonly seenWalletHashes: ReadonlyArray<number>;
  readonly seenClusterHashes: ReadonlyArray<number>;
} | null {
  if (s.phase === "Quiet") return null;

  const hasProofWall =
    s.phase === "Confirmed" ||
    s.phase === "Exhausted" ||
    (s.phase === "Invalidated" && s.outcomeRecorded);
  const proofWallIndex = hasProofWall ? 1 : 0;
  const independentClusters = hasProofWall
    ? minClusters
    : Math.min(minClusters, Math.max(1, Math.trunc(s.independentClusters)));
  const sybilFlags = hasProofWall ? 0 : Math.max(0, Math.trunc(s.sybilFlags));
  const observedArrivals = independentClusters + sybilFlags;

  const walletHashes: number[] = [];
  const clusterHashes: number[] = [];
  const usedWallets = new Set<number>();
  const usedClusters = new Set<number>();

  for (const addr of s.walletAddresses) {
    if (walletHashes.length >= independentClusters) break;
    const wHash = computeDeterministicHash(`wallet:${addr}`);
    const clusterId = walletsByAddress.get(addr)?.funderClusterId ?? `wallet:${addr}`;
    const cHash = computeDeterministicHash(`cluster:${clusterId}`);
    if (!usedWallets.has(wHash) && !usedClusters.has(cHash)) {
      usedWallets.add(wHash);
      usedClusters.add(cHash);
      walletHashes.push(wHash);
      clusterHashes.push(cHash);
    }
  }

  let synthIdx = 1;
  while (walletHashes.length < independentClusters) {
    const wHash = computeDeterministicHash(`seed-wallet:${s.formationKey}:${synthIdx}`);
    const cHash = computeDeterministicHash(`seed-cluster:${s.formationKey}:${synthIdx}`);
    synthIdx += 1;
    if (!usedWallets.has(wHash) && !usedClusters.has(cHash)) {
      usedWallets.add(wHash);
      usedClusters.add(cHash);
      walletHashes.push(wHash);
      clusterHashes.push(cHash);
    }
  }

  const wallet1Hash = walletHashes[0]!;
  const cluster1Hash = clusterHashes[0]!;
  const wallet2Hash = independentClusters >= 2 ? walletHashes[1]! : 0;
  const cluster2Hash = independentClusters >= 2 ? clusterHashes[1]! : 0;
  const lastWalletHash = walletHashes[independentClusters - 1]!;
  const lastClusterHash = clusterHashes[independentClusters - 1]!;

  const windowSec = Math.min(
    maxWindowSec,
    Math.max(minWindowSec, Math.trunc(s.windowSec || defaultWindowSec)),
  );
  const firstEntryAt = Math.max(1, Math.trunc(s.firstEntryAt));
  const confirmedAt = hasProofWall
    ? Math.min(
        firstEntryAt + windowSec,
        Math.max(firstEntryAt, Math.trunc(s.confirmedAt || firstEntryAt)),
      )
    : 0;
  const clock = Math.max(firstEntryAt, confirmedAt);
  const lastEntryAtRaw =
    typeof s.lastEntryAt === "number" && Number.isFinite(s.lastEntryAt)
      ? Math.trunc(s.lastEntryAt)
      : hasProofWall
        ? confirmedAt
        : firstEntryAt;
  const lastEntryAt = Math.min(clock, Math.max(firstEntryAt, lastEntryAtRaw));
  const minArrivalVolumeCentsSeen =
    typeof s.minArrivalVolumeCentsSeen === "number" &&
    Number.isFinite(s.minArrivalVolumeCentsSeen) &&
    s.minArrivalVolumeCentsSeen >= minArrivalVolumeCents
      ? Math.trunc(s.minArrivalVolumeCentsSeen)
      : minArrivalVolumeCents;
  const poolReserveCents = hasProofWall
    ? Math.max(minReserveCents, Math.round(s.poolReserveUsd * 100))
    : 0;
  const roundTripImpactBps = hasProofWall
    ? Math.min(maxRoundTripImpactBps, Math.max(0, Math.trunc(s.roundTripImpactBps)))
    : 0;
  const entryPriceMicroUsd = hasProofWall
    ? Math.max(1, Math.trunc(s.entryPriceMicroUsd))
    : 0;
  const signalHash = hasProofWall
    ? s.signalHash >= 1 && s.signalHash <= maxHash
      ? Math.trunc(s.signalHash)
      : computeDeterministicHash(s.formationKey)
    : 0;
  const outcomeRecorded = s.phase === "Exhausted" || (s.phase === "Invalidated" && hasProofWall);
  const outcomeReturnBps = outcomeRecorded
    ? Math.min(maxOutcomeReturnBps, Math.max(minOutcomeReturnBps, Math.trunc(s.outcomeReturnBps)))
    : 0;

  const state: SwarmFormation = {
    phase: s.phase,
    direction: s.direction,
    observedArrivals,
    independentClusters,
    sybilFlags,
    wallet1Hash,
    wallet2Hash,
    cluster1Hash,
    cluster2Hash,
    lastWalletHash,
    lastClusterHash,
    minDecidedTokensSeen: minDecidedTokens,
    minRealizedPnlCentsSeen: minRealizedPnlCents,
    minProfitFactorBpsSeen: minProfitFactorBps,
    maxAnomalousBpsSeen: 0,
    minArrivalVolumeCentsSeen,
    firstEntryAt,
    lastEntryAt,
    windowSec,
    poolReserveCents,
    roundTripImpactBps,
    blockingToken2022Flags: 0,
    entryPriceMicroUsd,
    confirmedAt,
    signalHash,
    proofWallIndex,
    proofWallCount: proofWallIndex,
    outcomeReturnBps,
    outcomeRecorded,
    clock,
  };

  return {
    state,
    seenWalletHashes: walletHashes,
    seenClusterHashes: clusterHashes,
  };
}

function toExecVerdict(verdict: CopyGuardVerdict): ExecVerdict {
  switch (verdict) {
    case "SAFE":
      return "Safe";
    case "CAUTION":
      return "Caution";
    case "UNMEASURED":
      return "Unmeasured";
    case "BLOCKED":
      return "Blocked";
  }
}

function toTradeSide(side: CopyGuardTradeSide): TradeSide {
  return side === "sell" ? "Sell" : "Buy";
}

function toSettlementAsset(inputMint: string): SettlementAsset {
  return inputMint === SOL_NATIVE_MINT ? "Sol" : "Usdc";
}

function parseOptionalFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function classifyCopyGuardAuditMachineCode(
  copyGuard: CopyGuardAssessment,
  hasRoute: boolean,
): CopyGuardAuditMachineCode {
  if (copyGuard.verdict === "SAFE") {
    return "PASS_SAFE";
  }
  if (copyGuard.verdict === "UNMEASURED") {
    return "PASS_UNMEASURED_DEPTH";
  }
  if (copyGuard.verdict === "CAUTION") {
    if (
      copyGuard.dormantHookAuthority !== null &&
      copyGuard.dormantHookAuthority !== undefined &&
      !copyGuard.curatedRwaAllowlisted &&
      !copyGuard.canonicalSettlementAllowlisted
    ) {
      return "CAUTION_DORMANT_HOOK";
    }
    return copyGuard.curatedRwaAllowlisted
      ? "PASS_CAUTION_ALLOWLISTED_RWA"
      : "PASS_CAUTION_WARN";
  }
  if ((copyGuard.unknownExtensionDiscriminants?.length ?? 0) > 0) {
    return "BLOCK_UNKNOWN_EXTENSION";
  }
  if (copyGuard.defaultAccountStateFrozen) {
    return "BLOCK_FROZEN_DEFAULT";
  }
  if (copyGuard.paused || copyGuard.nonTransferable) {
    return "BLOCK_PAUSED_OR_NON_TRANSFERABLE";
  }
  if (Math.max(copyGuard.transferFeeBps, copyGuard.maxTransferFeeBps) > maxTransferFeeBps) {
    return "BLOCK_TRANSFER_FEE_EXCEEDED";
  }
  if ((copyGuard.blockingToken2022Flags & TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY) !== 0) {
    return "BLOCK_MUTABLE_FEE_AUTHORITY";
  }
  if (copyGuard.blockingToken2022Flags !== 0) {
    return "BLOCK_UNALLOWLISTED_AUTHORITY";
  }
  if (!hasRoute) {
    return "BLOCK_NO_ROUTE";
  }
  if (
    (copyGuard.depthClip10kImpactBps !== null &&
      copyGuard.depthClip10kImpactBps !== undefined &&
      copyGuard.depthClip10kImpactBps > 1500) ||
    copyGuard.reasons.some((r) => r.startsWith("Thin depth cliff:"))
  ) {
    return "BLOCK_THIN_DEPTH_CLIFF";
  }
  return "BLOCK_LIQUIDITY_OR_SLIPPAGE";
}

function buildProofWallSummary(
  entries: ReadonlyArray<ProofWallRow>,
): ProofWallResponse["summary"] {
  const liveEntries = entries.filter((row) => row.origin === "live");
  const seedCount = entries.length - liveEntries.length;
  // Strictly quarantine synthetic seed rows from live Proof Wall KPIs
  const kpiRows = liveEntries;
  const kpiOrigin: "live" | "seed" = "live";

  let activeCount = 0;
  let resolvedCount = 0;
  let hitCount = 0;
  const returnsForMedian: number[] = [];

  for (const row of kpiRows) {
    if (row.outcomeRecorded) {
      resolvedCount += 1;
      if (row.outcomeReturnBps > 0) hitCount += 1;
      returnsForMedian.push(row.outcomeReturnBps);
    } else {
      activeCount += 1;
    }
  }

  return {
    totalEntries: kpiRows.length,
    activeCount,
    resolvedCount,
    hitCount,
    hitRate: resolvedCount > 0 ? Math.round((hitCount / resolvedCount) * 1000) / 1000 : null,
    medianReturnBps: computeMedianNullable(returnsForMedian),
    liveCount: liveEntries.length,
    seedCount,
    kpiOrigin,
    formalGuarantee: {
      engine: "Vibestack 0.4.0 (Quint + Dafny)",
      dafnyObligationsProved: 168,
      mutantsKilledPct: 100,
      writeOnceSqlTriggers: true,
    },
  };
}

export class SwarmEngine extends Context.Service<SwarmEngine, SwarmEngineShape>()(
  "@solaswarm/api/SwarmEngine",
) {
  static makeLayer(
    seedOverride?: SolaSwarmSeedSnapshot,
  ): Layer.Layer<
    SwarmEngine,
    never,
    | AppConfig
    | CoinGeckoClient
    | JupiterClient
    | SolanaRpcClient
    | SwarmFormationStore
    | SwarmPersistence
    | SingleFlight
  > {
    return Layer.effect(
      SwarmEngine,
      Effect.gen(function* () {
        const cfg = yield* AppConfig;
        const coingecko = yield* CoinGeckoClient;
        const jupiter = yield* JupiterClient;
        const solanaRpc = yield* SolanaRpcClient;
        const store = yield* SwarmFormationStore;
        const persistence = yield* SwarmPersistence;
        const singleFlight = yield* SingleFlight;
        const tryDecodeCopyGuardExec = (
          raw: unknown,
        ): Effect.Effect<CopyGuardExecState | null> => {
          if (!raw || typeof raw !== "object") {
            return Effect.succeed(null);
          }
          return Effect.exit(decodeCopyGuardExecState(raw)).pipe(
            Effect.map((exit) =>
              Exit.isSuccess(exit) &&
              copyGuardExecInv(exit.value) &&
              exit.value.b2bAuditCoingeckoCredits === 0
                ? exit.value
                : null,
            ),
          );
        };

        const persistedCopyGuardExecRaw = yield* persistence.getMeta<unknown>(
          COPYGUARD_EXEC_META_KEY,
        );
        const initialCopyGuardExec =
          (yield* tryDecodeCopyGuardExec(persistedCopyGuardExecRaw)) ?? copyGuardExecInitial;
        const copyGuardExecStateRef = yield* Ref.make<CopyGuardExecState>(initialCopyGuardExec);
        const pitCrucibleStore = yield* Effect.gen(function* () {
          return yield* PitCrucibleStore;
        }).pipe(Effect.provide(PitCrucibleStore.layer));
        const cohortIntelStore = yield* Effect.gen(function* () {
          return yield* CohortIntelStore;
        }).pipe(Effect.provide(CohortIntelStore.layer));

        const applyCopyGuardExecEvent = <E extends CopyGuardExecEvent>(event: E) =>
          Effect.gen(function* () {
            const current = yield* Ref.get(copyGuardExecStateRef);
            const proven = yield* copyGuardExecApply(current, event);
            const nextLocal = copyGuardExecEnabled(current, event)
              ? copyGuardExecStep(current, event)
              : current;
            const auditDelta = Math.max(0, nextLocal.auditCount - current.auditCount);
            const refusalDelta = Math.max(
              0,
              nextLocal.blockedRefusalCount - current.blockedRefusalCount,
            );
            const simDelta = Math.max(0, nextLocal.simExecutionCount - current.simExecutionCount);

            let syncedState = nextLocal;
            if (persistence.persistCopyGuardExecTransition) {
              const persistExit = yield* Effect.exit(
                persistence.persistCopyGuardExecTransition({
                  nextState: nextLocal,
                  auditDelta,
                  refusalDelta,
                  simDelta,
                  updatedAt: new Date().toISOString(),
                }),
              );
              if (Exit.isSuccess(persistExit)) {
                const decoded = yield* tryDecodeCopyGuardExec(persistExit.value);
                if (decoded !== null) {
                  syncedState = decoded;
                }
              }
            } else {
              yield* Effect.exit(
                persistence.setMeta(COPYGUARD_EXEC_META_KEY, nextLocal, new Date().toISOString()),
              );
            }

            yield* Ref.update(copyGuardExecStateRef, (latest) => ({
              ...syncedState,
              auditCount: Math.max(latest.auditCount, syncedState.auditCount),
              blockedRefusalCount: Math.max(
                latest.blockedRefusalCount,
                syncedState.blockedRefusalCount,
              ),
              simExecutionCount: Math.max(latest.simExecutionCount, syncedState.simExecutionCount),
              b2bAuditCoingeckoCredits: 0,
            }));
            return proven;
          });

        const seed: SolaSwarmSeedSnapshot =
          seedOverride ?? (seedSnapshotJson as unknown as SolaSwarmSeedSnapshot);

        // 1. Rehydrate persisted formations into SwarmFormationStore (rejecting corrupted states)
        const persistedFormations = yield* persistence.listFormations();
        const validPersistedFormations: PersistedFormationRow[] = [];
        const persistedKeys = new Set<string>();
        for (const row of persistedFormations) {
          const rehydExit = yield* Effect.exit(
            store.rehydrateFormation(
              row.formationKey,
              row.state,
              row.seenWalletHashes,
              row.seenClusterHashes,
            ),
          );
          if (Exit.isSuccess(rehydExit)) {
            validPersistedFormations.push(row);
            persistedKeys.add(row.formationKey);
          }
        }

        // 2. Seed proof_wall_entries idempotently
        const existingProofWall = yield* persistence.listProofWall();
        const existingProofKeys = new Set(existingProofWall.map((r) => r.formationKey));
        for (const entry of seed.proofWall) {
          if (!existingProofKeys.has(entry.formationKey)) {
            const { id: _ignoredId, ...withoutId } = entry;
            yield* Effect.result(
              persistence.insertProofWallEntry({
                ...withoutId,
                origin: deriveFormationOrigin(entry.formationKey),
              }),
            );
            existingProofKeys.add(entry.formationKey);
          }
        }

        // 2b. Rehydrate persisted PIT Crucible observations into PitCrucibleStore
        const persistedCrucibleRows = yield* persistence.listPitCrucibleObservations();
        for (const row of persistedCrucibleRows) {
          yield* Effect.exit(
            pitCrucibleStore.rehydrate(row.observationId, persistedCrucibleRowToState(row)),
          );
        }

        // 3. Hydrate persisted wallets and coordinator metadata (survives DO eviction)
        const [
          persistedWallets,
          persistedWalletStats,
          alarmMeta,
          persistedHotPools,
          persistedProvenActiveMints,
          persistedTape,
          persistedPulse,
          persistedRwaRefresh,
          persistedProofWallPrices,
        ] = yield* Effect.all([
          persistence.listWallets(),
          persistence.getWalletStats ? persistence.getWalletStats() : Effect.succeed(null),
          persistence.getMeta<AlarmMeta>("alarm_state"),
          persistence.getMeta<ReadonlyArray<MegafilterPool>>("hot_pools"),
          persistence.getMeta<
            ReadonlyArray<{ readonly mint: string; readonly symbol: string }>
          >("proven_active_mints"),
          persistence.getMeta<ReadonlyArray<TapeTradeRow>>("recent_tape"),
          persistence.getMeta<RegimePulse>("regime_pulse"),
          persistence.getMeta<RwaRefreshMeta>("rwa_refresh"),
          persistence.getMeta<{
            readonly updatedAt: string;
            readonly prices: Readonly<Record<string, number>>;
          }>("proof_wall_prices"),
        ]);

        // 4. Build initial engine state maps from seed + persisted overlays (live always wins).
        // When persistence hydration is capped (Neon LIMIT 400), resolve any seed wallet addresses
        // that were not already checked during bootstrap so live-audited Neon rows outside the cap
        // are never resurrected as stale seed zombies.
        const persistedByAddress = new Map<string, PersistedWalletRecord>();
        for (const rec of persistedWallets) {
          persistedByAddress.set(rec.wallet.walletAddress, rec);
        }
        if (persistedWalletStats?.hydratedCapped && persistence.getWalletsByAddresses) {
          const checkedBootstrapSet = new Set(
            persistedWalletStats.checkedBootstrapAddresses ?? [],
          );
          const missingSeedAddresses: string[] = [];
          const seenMissing = new Set<string>();
          for (const w of seed.wallets) {
            const addr = w.walletAddress;
            if (
              !persistedByAddress.has(addr) &&
              !checkedBootstrapSet.has(addr) &&
              !seenMissing.has(addr)
            ) {
              seenMissing.add(addr);
              missingSeedAddresses.push(addr);
            }
          }
          if (missingSeedAddresses.length > 0) {
            const fetchedOverrides = yield* persistence.getWalletsByAddresses(missingSeedAddresses);
            for (const [addr, rec] of fetchedOverrides.entries()) {
              persistedByAddress.set(addr, rec);
            }
          }
        }
        const walletsByAddress = new Map<string, LeaderboardWalletRow>();
        const persistedSeedWalletAddresses = new Set<string>();
        for (const w of seed.wallets) {
          walletsByAddress.set(w.walletAddress, normalizeWalletRow(w, "seed"));
        }
        for (const rec of persistedByAddress.values()) {
          const normalized = normalizeWalletRow(rec.wallet, rec.origin);
          if (rec.origin === "seed") {
            persistedSeedWalletAddresses.add(normalized.walletAddress);
          }
          walletsByAddress.set(normalized.walletAddress, {
            ...normalized,
            scoredAt: normalized.scoredAt ?? rec.updatedAt,
          });
        }

        const swarmsByKey = new Map<string, SwarmFormationRow>();
        for (const s of seed.swarms) {
          const stampedSwarm: SwarmFormationRow = {
            ...s,
            origin: deriveFormationOrigin(s.formationKey),
          };
          swarmsByKey.set(stampedSwarm.formationKey, stampedSwarm);
          if (!persistedKeys.has(stampedSwarm.formationKey)) {
            const payload = buildSeedRehydrationPayload(stampedSwarm, walletsByAddress);
            if (payload !== null) {
              yield* Effect.exit(
                store.rehydrateFormation(
                  stampedSwarm.formationKey,
                  payload.state,
                  payload.seenWalletHashes,
                  payload.seenClusterHashes,
                ),
              );
            }
          }
        }
        for (const pf of validPersistedFormations) {
          swarmsByKey.set(pf.formationKey, persistedToSwarmRow(pf));
        }

        const hydratedHotPools: ReadonlyArray<MegafilterPool> = Array.isArray(persistedHotPools)
          ? persistedHotPools.filter((p) => !isExcludedHotPool(p))
          : [];
        const hydratedProvenActiveMints: ReadonlyArray<{
          readonly mint: string;
          readonly symbol: string;
        }> = Array.isArray(persistedProvenActiveMints)
          ? persistedProvenActiveMints
              .filter(
                (item): item is { readonly mint: string; readonly symbol: string } =>
                  typeof item === "object" &&
                  item !== null &&
                  typeof item.mint === "string" &&
                  item.mint.length > 0 &&
                  typeof item.symbol === "string" &&
                  !EXCLUDED_HOT_MINTS.has(item.mint) &&
                  !EXCLUDED_HOT_SYMBOLS.has(item.symbol.trim().toUpperCase()),
              )
              .slice(0, 12)
          : [];
        const seedTradeIds = new Set<string>(seed.tape.map((t) => t.id));
        const hydratedTape: ReadonlyArray<TapeTradeRow> =
          Array.isArray(persistedTape) && persistedTape.length > 0 ? persistedTape : seed.tape;
        const hydratedPulse: RegimePulse = persistedPulse ?? seed.pulse;

        // 4b. Seed baseline wallet_token_flows idempotently if empty
        const existingFlows = yield* persistence.listTokenFlows({ limit: 1 });
        if (existingFlows.length === 0) {
          const seedFallbackSec = parseTimestampSec(
            seed.generatedAt,
            Math.floor(Date.now() / 1000),
          );
          const seedFlows: PersistedTokenFlowRow[] = [];
          for (const t of seed.tape) {
            if (t.isAnomalous) continue;
            if (t.kind !== "buy" && t.kind !== "sell") continue;
            const wallet = walletsByAddress.get(t.walletAddress);
            if (!wallet) continue;
            if (EXCLUDED_HOT_MINTS.has(t.tokenMint) && !CURATED_RWA_BY_MINT.has(t.tokenMint)) {
              continue;
            }
            const vol = roundUsd2(Math.max(0, t.volumeInUsd));
            if (!Number.isFinite(vol) || vol <= 0) continue;
            const bucket = classifyFlowBucket(wallet);
            if (bucket === null) continue;
            seedFlows.push({
              flowId: `seed:tape:${t.id}`,
              walletAddress: t.walletAddress,
              tokenMint: t.tokenMint,
              tokenSymbol: t.tokenSymbol || t.tokenMint.slice(0, 6),
              kind: t.kind,
              volumeUsd: vol,
              blockTs: Math.max(1, parseTimestampSec(t.blockTimestamp, seedFallbackSec)),
              origin: "seed",
              recordedAt: seed.generatedAt,
              bucket,
            });
          }
          for (const sw of seed.swarms) {
            const kind: "buy" | "sell" = sw.direction === "Accumulation" ? "buy" : "sell";
            const volumeUsd = roundUsd2(
              Math.min(Math.max(1000, sw.poolReserveUsd * 0.005), 10_000),
            );
            const blockTs = Math.max(
              1,
              Math.trunc(
                sw.confirmedAt ||
                  sw.firstEntryAt ||
                  parseTimestampSec(sw.updatedAt, seedFallbackSec),
              ),
            );
            for (const addr of sw.walletAddresses) {
              const wallet = walletsByAddress.get(addr);
              if (!wallet) continue;
              const bucket = classifyFlowBucket(wallet);
              if (bucket === null) continue;
              seedFlows.push({
                flowId: `seed:swarm:${sw.formationKey}:${addr}`,
                walletAddress: addr,
                tokenMint: sw.tokenMint,
                tokenSymbol: sw.symbol || sw.tokenMint.slice(0, 6),
                kind,
                volumeUsd,
                blockTs,
                origin: "seed",
                recordedAt: seed.generatedAt,
                bucket,
              });
            }
          }
          if (seedFlows.length > 0) {
            yield* persistence.recordTokenFlows(seedFlows);
          }
        }
        const hydratedTickCount =
          typeof alarmMeta?.tickCount === "number" && Number.isFinite(alarmMeta.tickCount)
            ? Math.max(0, Math.trunc(alarmMeta.tickCount))
            : 0;
        const hasPersistedRwaRows =
          persistedRwaRefresh !== null &&
          Array.isArray(persistedRwaRefresh.rows) &&
          persistedRwaRefresh.rows.length > 0;
        const liveRwaMints = new Set<string>();
        const liveAuditedRwaMints = new Set<string>();

        const marketHoursInit = getUsEquitiesMarketHoursStatus();
        const rwasByMint = new Map<string, RwaAssetRow>();
        for (const rwa of seed.rwas) {
          rwasByMint.set(rwa.mint, {
            ...rwa,
            copyGuard: {
              ...rwa.copyGuard,
              sellBlocked:
                rwa.copyGuard.sellBlocked ??
                computeSellBlockedFromFlags(rwa.copyGuard.blockingToken2022Flags),
            },
          });
        }
        for (const def of CURATED_RWA_ASSETS) {
          if (!rwasByMint.has(def.mint)) {
            rwasByMint.set(def.mint, buildPlaceholderRwaRow(def, marketHoursInit));
          }
        }
        if (hasPersistedRwaRows && persistedRwaRefresh.rows) {
          const allowedLiveMints =
            Array.isArray(persistedRwaRefresh.liveMints) &&
            persistedRwaRefresh.liveMints.length > 0
              ? new Set(persistedRwaRefresh.liveMints)
              : null;
          const allowedAuditedMints =
            Array.isArray(persistedRwaRefresh.liveAuditedMints) &&
            persistedRwaRefresh.liveAuditedMints.length > 0
              ? new Set(persistedRwaRefresh.liveAuditedMints)
              : null;
          for (const liveRow of persistedRwaRefresh.rows) {
            rwasByMint.set(liveRow.mint, {
              ...liveRow,
              copyGuard: {
                ...liveRow.copyGuard,
                sellBlocked:
                  liveRow.copyGuard.sellBlocked ??
                  computeSellBlockedFromFlags(liveRow.copyGuard.blockingToken2022Flags),
              },
            });
            if (allowedLiveMints === null || allowedLiveMints.has(liveRow.mint)) {
              liveRwaMints.add(liveRow.mint);
            }
            if (allowedAuditedMints !== null && allowedAuditedMints.has(liveRow.mint)) {
              liveAuditedRwaMints.add(liveRow.mint);
            }
          }
        }
        const hydratedLastRwaRefreshAt =
          hasPersistedRwaRows && liveRwaMints.size > 0 ? persistedRwaRefresh.updatedAt : null;
        const hydratedRwaLiveAuditedAt =
          hasPersistedRwaRows &&
          liveAuditedRwaMints.size > 0 &&
          typeof persistedRwaRefresh.auditedAt === "string" &&
          persistedRwaRefresh.auditedAt.length > 0
            ? persistedRwaRefresh.auditedAt
            : null;

        const tokenMetaByMint = new Map<string, TokenMetaRecord>();
        for (const rwa of rwasByMint.values()) {
          tokenMetaByMint.set(rwa.mint, {
            mint: rwa.mint,
            symbol: rwa.symbol,
            name: rwa.name,
            poolAddress: rwa.mint,
            dexId: null,
            priceUsd: rwa.priceUsd,
            reserveInUsd: rwa.reserveInUsd ?? 0,
            gtScore: rwa.copyGuard.gtScore,
          });
        }
        for (const pool of hydratedHotPools) {
          if (!tokenMetaByMint.has(pool.baseTokenMint)) {
            tokenMetaByMint.set(pool.baseTokenMint, {
              mint: pool.baseTokenMint,
              symbol: pool.baseTokenSymbol ?? pool.baseTokenMint.slice(0, 6),
              name: pool.baseTokenName,
              poolAddress: pool.poolAddress,
              dexId: pool.dexId,
              priceUsd: pool.baseTokenPriceUsd,
              reserveInUsd: pool.reserveInUsd,
              gtScore: null,
            });
          }
        }
        for (const sw of swarmsByKey.values()) {
          const existingMeta = tokenMetaByMint.get(sw.tokenMint);
          const swPrice = sw.currentPriceUsd ?? sw.entryPriceMicroUsd / 1_000_000;
          // Never overwrite fresher live tokenMetaByMint price with stale seed swarm price
          if (
            existingMeta !== undefined &&
            existingMeta.priceUsd !== null &&
            existingMeta.priceUsd > 0 &&
            sw.origin === "seed"
          ) {
            continue;
          }
          const hotPoolsTs = alarmMeta?.hotPoolsUpdatedAt ?? null;
          const keepExistingPrice =
            existingMeta !== undefined &&
            existingMeta.priceUsd !== null &&
            existingMeta.priceUsd > 0 &&
            (sw.currentPriceUsd === null || (hotPoolsTs !== null && hotPoolsTs > sw.updatedAt));
          tokenMetaByMint.set(sw.tokenMint, {
            mint: sw.tokenMint,
            symbol: existingMeta?.symbol ?? sw.symbol,
            name: existingMeta?.name ?? sw.name,
            poolAddress: existingMeta?.poolAddress ?? sw.poolAddress,
            dexId: existingMeta?.dexId ?? sw.dexId,
            priceUsd: keepExistingPrice ? existingMeta.priceUsd : swPrice,
            reserveInUsd:
              existingMeta && existingMeta.reserveInUsd > 0
                ? existingMeta.reserveInUsd
                : sw.poolReserveUsd,
            gtScore: existingMeta?.gtScore ?? null,
          });
        }
        if (
          persistedProofWallPrices !== null &&
          persistedProofWallPrices.prices &&
          typeof persistedProofWallPrices.prices === "object"
        ) {
          const proofPricesTs =
            typeof persistedProofWallPrices.updatedAt === "string"
              ? persistedProofWallPrices.updatedAt
              : null;
          const hotPoolsTs = alarmMeta?.hotPoolsUpdatedAt ?? null;
          for (const [mint, livePrice] of Object.entries(persistedProofWallPrices.prices)) {
            if (typeof livePrice !== "number" || !Number.isFinite(livePrice) || livePrice <= 0) {
              continue;
            }
            const existingMeta = tokenMetaByMint.get(mint);
            if (
              existingMeta !== undefined &&
              existingMeta.priceUsd !== null &&
              existingMeta.priceUsd > 0 &&
              hotPoolsTs !== null &&
              proofPricesTs !== null &&
              hotPoolsTs > proofPricesTs
            ) {
              continue;
            }
            tokenMetaByMint.set(mint, {
              mint,
              symbol: existingMeta?.symbol ?? mint.slice(0, 6),
              name: existingMeta?.name ?? null,
              poolAddress: existingMeta?.poolAddress ?? mint,
              dexId: existingMeta?.dexId ?? null,
              priceUsd: livePrice,
              reserveInUsd: existingMeta?.reserveInUsd ?? 0,
              gtScore: existingMeta?.gtScore ?? null,
            });
          }
        }

        const initialFunnel =
          walletsByAddress.size > 0 || (persistedWalletStats?.total ?? 0) > 0
            ? computeUniverseFunnelWithSqlStats(
                [...walletsByAddress.values()],
                persistedWalletStats,
                persistedSeedWalletAddresses,
              )
            : computeUniverseFunnel([]);

        const stateRef = yield* Ref.make<EngineState>({
          walletsByAddress,
          swarmsByKey,
          tape: hydratedTape,
          rwasByMint,
          hotPools: hydratedHotPools,
          provenActiveMints: hydratedProvenActiveMints,
          tokenMetaByMint,
          diagnosticPresets: seed.diagnosticPresets,
          pulse: hydratedPulse,
          funnel: initialFunnel,
          walletStats: persistedWalletStats,
          persistedSeedWalletAddresses,
          solanaEpoch: alarmMeta?.solanaEpoch ?? seed.solanaEpoch,
          solanaSlot: alarmMeta?.solanaSlot ?? seed.solanaSlot,
          seededAt: seed.generatedAt,
          alarmLastTickAt: alarmMeta?.alarmLastTickAt ?? null,
          nextAlarmAt: alarmMeta?.nextAlarmAt ?? null,
          tickCount: hydratedTickCount,
          lastWalletDiscoveryAt: alarmMeta?.lastWalletDiscoveryAt ?? null,
          lastLiveTradeIngestAt: alarmMeta?.lastLiveTradeIngestAt ?? null,
          hotPoolsUpdatedAt: alarmMeta?.hotPoolsUpdatedAt ?? null,
          lastRwaRefreshAt: hydratedLastRwaRefreshAt,
          liveRwaMints,
          rwaLiveAuditedAt: hydratedRwaLiveAuditedAt,
          liveAuditedRwaMints,
          seedTradeIds,
        });

        const enrichProofWallEntries = (
          rows: ReadonlyArray<ProofWallRow>,
          state: EngineState,
        ): ReadonlyArray<ProofWallRow> =>
          rows.map((row) => {
            const metaPrice =
              state.tokenMetaByMint.get(row.tokenMint)?.priceUsd ??
              state.rwasByMint.get(row.tokenMint)?.priceUsd ??
              row.currentPriceUsd;
            const unrealizedReturnBps = row.outcomeRecorded
              ? row.unrealizedReturnBps
              : computeReturnBps(row.direction, row.entryPriceMicroUsd, metaPrice);
            return {
              ...row,
              origin: deriveFormationOrigin(row.formationKey),
              currentPriceUsd: metaPrice,
              unrealizedReturnBps,
            };
          });

        const getHealth: SwarmEngineShape["getHealth"] = () =>
          Effect.gen(function* () {
            const liveSlotExit = yield* Effect.exit(solanaRpc.getEpochAndSlot());
            if (Exit.isSuccess(liveSlotExit)) {
              yield* Ref.update(stateRef, (prev) => ({
                ...prev,
                solanaEpoch: liveSlotExit.value.epoch,
                solanaSlot: liveSlotExit.value.slot,
              }));
            }
            const state = yield* Ref.get(stateRef);
            if (persistence.refreshMeta) {
              const refreshedExit = yield* Effect.exit(
                persistence.refreshMeta<unknown>(COPYGUARD_EXEC_META_KEY),
              );
              if (Exit.isSuccess(refreshedExit) && refreshedExit.value !== null) {
                const decoded = yield* tryDecodeCopyGuardExec(refreshedExit.value);
                if (decoded !== null) {
                  yield* Ref.update(copyGuardExecStateRef, (latest) =>
                    decoded.auditCount >= latest.auditCount &&
                    decoded.blockedRefusalCount >= latest.blockedRefusalCount &&
                    decoded.simExecutionCount >= latest.simExecutionCount
                      ? decoded
                      : {
                          ...decoded,
                          auditCount: Math.max(latest.auditCount, decoded.auditCount),
                          blockedRefusalCount: Math.max(
                            latest.blockedRefusalCount,
                            decoded.blockedRefusalCount,
                          ),
                          simExecutionCount: Math.max(
                            latest.simExecutionCount,
                            decoded.simExecutionCount,
                          ),
                          b2bAuditCoingeckoCredits: 0,
                        },
                  );
                }
              }
            }
            const cgExec = yield* Ref.get(copyGuardExecStateRef);
            const usage = yield* persistence.getCreditUsage();
            const proofRows = yield* persistence.listProofWall();
            let scanned = state.walletsByAddress.size;
            let proven = 0;
            let rejected = 0;
            let liveScanned = 0;
            let liveProven = 0;
            let seedScanned = 0;
            let seedProven = 0;
            const effectiveHealthStats = reconcileSqlWalletStats(
              [...state.walletsByAddress.values()],
              state.walletStats,
              state.persistedSeedWalletAddresses,
            );
            if (effectiveHealthStats !== null) {
              scanned = effectiveHealthStats.total;
              proven = effectiveHealthStats.provenTotal;
              rejected = Math.max(0, effectiveHealthStats.total - effectiveHealthStats.provenTotal);
              liveScanned = effectiveHealthStats.liveTotal;
              liveProven = effectiveHealthStats.liveProven;
              seedScanned = effectiveHealthStats.seedTotal;
              seedProven = effectiveHealthStats.seedProven;
            } else {
              for (const w of state.walletsByAddress.values()) {
                if (w.proven) proven += 1;
                else rejected += 1;
                if (w.origin === "live") {
                  liveScanned += 1;
                  if (w.proven) liveProven += 1;
                } else {
                  seedScanned += 1;
                  if (w.proven) seedProven += 1;
                }
              }
            }
            let liveTotal = 0;
            let liveConfirmed = 0;
            let liveWatching = 0;
            let seedTotal = 0;
            for (const sw of state.swarmsByKey.values()) {
              if (sw.origin === "live") {
                liveTotal += 1;
                if (sw.phase === "Confirmed") liveConfirmed += 1;
                else if (sw.phase === "Watching") liveWatching += 1;
              } else {
                seedTotal += 1;
              }
            }
            let proofWallLiveCount = 0;
            let proofWallSeedCount = 0;
            for (const row of proofRows) {
              if (deriveFormationOrigin(row.formationKey) === "live") {
                proofWallLiveCount += 1;
              } else {
                proofWallSeedCount += 1;
              }
            }
            return {
              status: "ok",
              service: "solaswarm-api",
              now: new Date().toISOString(),
              solanaEpoch: state.solanaEpoch,
              solanaSlot: state.solanaSlot,
              alarmLastTickAt: state.alarmLastTickAt,
              nextAlarmAt: state.nextAlarmAt,
              tickCount: state.tickCount,
              alarmIntervalMs: cfg.alarmIntervalMs,
              seededAt: state.seededAt,
              creditBudget: {
                dayUtc: usage.dayUtc,
                globalUsed: usage.globalUsed,
                globalLimit: cfg.dailyCoingeckoCreditBudget,
                diagnoseUsed: usage.diagnoseUsed,
                diagnoseLimit: cfg.dailyDiagnoseCreditBudget,
              },
              cohortCounts: {
                scanned,
                proven,
                rejected,
                liveScanned,
                liveProven,
                seedScanned,
                seedProven,
              },
              swarmCounts: {
                liveTotal,
                liveConfirmed,
                liveWatching,
                seedTotal,
              },
              proofWallCount: proofRows.length,
              proofWallLiveCount,
              proofWallSeedCount,
              copyGuardExec: {
                auditCount: cgExec.auditCount,
                blockedRefusalCount: cgExec.blockedRefusalCount,
                simExecutionCount: cgExec.simExecutionCount,
                b2bAuditCoingeckoCredits: cgExec.b2bAuditCoingeckoCredits,
                lastVerdict: cgExec.verdict,
                lastSellBlocked: cgExec.sellBlocked,
              },
              attribution: COINGECKO_ATTRIBUTION,
            };
          });

        const getIntelligenceState: SwarmEngineShape["getIntelligenceState"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const cgExec = yield* Ref.get(copyGuardExecStateRef);
            const flows = yield* persistence.listTokenFlows({ limit: 3500 });

            let liveWalletCount = 0;
            let liveProvenCount = 0;
            if (state.walletStats !== null && state.walletStats.hydratedCapped) {
              liveWalletCount = state.walletStats.liveTotal;
              liveProvenCount = state.walletStats.liveProven;
            } else {
              for (const w of state.walletsByAddress.values()) {
                if (w.origin === "live") {
                  liveWalletCount += 1;
                  if (w.proven) liveProvenCount += 1;
                }
              }
            }

            let liveSwarmCount = 0;
            for (const sw of state.swarmsByKey.values()) {
              if (sw.origin === "live") {
                liveSwarmCount += 1;
              }
            }

            let provenFlowCount = 0;
            let botFlowCount = 0;
            for (const f of flows) {
              if (f.origin === "live") {
                if (f.bucket === "bot") {
                  botFlowCount += 1;
                } else {
                  provenFlowCount += 1;
                }
              }
            }
            const liveFlowCount = provenFlowCount + botFlowCount;

            const nowMs = Date.now();
            const stateUpdatedAt =
              state.alarmLastTickAt ?? state.seededAt ?? new Date(nowMs).toISOString();
            const parsedStateUpdatedAtMs = Date.parse(stateUpdatedAt);
            const stateUpdatedAtMs = Number.isFinite(parsedStateUpdatedAtMs)
              ? parsedStateUpdatedAtMs
              : nowMs;
            const nextStateUpdateAt = state.nextAlarmAt;
            const parsedNextMs = nextStateUpdateAt ? Date.parse(nextStateUpdateAt) : Number.NaN;
            const nextStateUpdateAtMs = Number.isFinite(parsedNextMs) ? parsedNextMs : null;

            const freshness = computeFreshnessStatus({
              stateUpdatedAtMs,
              nextStateUpdateAtMs,
              nowMs,
            });

            return {
              stateUpdatedAt,
              stateUpdatedAtMs,
              nextStateUpdateAt,
              nextStateUpdateAtMs,
              tickCount: state.tickCount,
              alarmIntervalMs: cfg.alarmIntervalMs,
              solanaSlot: state.solanaSlot,
              liveWalletCount,
              liveProvenCount,
              liveSwarmCount,
              liveFlowCount,
              provenFlowCount,
              botFlowCount,
              copyGuardExec: {
                auditCount: cgExec.auditCount,
                blockedRefusalCount: cgExec.blockedRefusalCount,
                simExecutionCount: cgExec.simExecutionCount,
                b2bAuditCoingeckoCredits: cgExec.b2bAuditCoingeckoCredits,
                lastVerdict: cgExec.verdict,
                lastSellBlocked: cgExec.sellBlocked,
              },
              freshness,
            };
          });

        const getCohortMatrix: SwarmEngineShape["getCohortMatrix"] = (window) =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const nowSec = Math.floor(Date.now() / 1000);
            const seededAt = state.seededAt ?? new Date().toISOString();
            const windowSec = COHORT_WINDOW_SECONDS[window];

            const rawFlows = yield* persistence.listTokenFlows({
              ...(windowSec > 0 ? { sinceTs: nowSec - windowSec } : {}),
              limit: 3500,
            });
            const flows = rawFlows.filter((f) => isWithinRecencyWindow(f.blockTs, nowSec, window));

            const walletCohortsByAddr = new Map<string, ReadonlyArray<CohortId>>();
            const totalWalletsByCohort = new Map<CohortId, number>();
            for (const def of COHORT_DEFINITIONS) {
              totalWalletsByCohort.set(def.id, 0);
            }
            for (const w of state.walletsByAddress.values()) {
              const cohorts = classifyWalletCohorts(w);
              walletCohortsByAddr.set(w.walletAddress, cohorts);
              for (const cId of cohorts) {
                totalWalletsByCohort.set(cId, (totalWalletsByCohort.get(cId) ?? 0) + 1);
              }
            }

            interface CellAcc {
              buyUsd: number;
              sellUsd: number;
              readonly walletVolumes: Map<string, number>;
              readonly clusters: Set<string>;
            }

            interface CohortSummaryAcc {
              buyUsd: number;
              sellUsd: number;
              readonly activeWallets: Set<string>;
              readonly byToken: Map<
                string,
                { symbol: string; buyUsd: number; sellUsd: number }
              >;
            }

            const cellsByMint = new Map<string, Map<CohortId, CellAcc>>();
            const summaryByCohort = new Map<CohortId, CohortSummaryAcc>();
            for (const def of COHORT_DEFINITIONS) {
              summaryByCohort.set(def.id, {
                buyUsd: 0,
                sellUsd: 0,
                activeWallets: new Set<string>(),
                byToken: new Map(),
              });
            }

            const tokenFlowVolMap = new Map<string, number>();
            const tokenLiveFlowTsByMint = new Map<string, string[]>();
            const flowSymbolByMint = new Map<string, string>();

            for (const f of flows) {
              const wallet = state.walletsByAddress.get(f.walletAddress);
              if (!wallet) continue;
              const cohorts = walletCohortsByAddr.get(f.walletAddress);
              if (!cohorts || cohorts.length === 0) continue;
              if (EXCLUDED_HOT_MINTS.has(f.tokenMint) && !CURATED_RWA_BY_MINT.has(f.tokenMint)) {
                continue;
              }
              const vol = Number.isFinite(f.volumeUsd) && f.volumeUsd > 0 ? f.volumeUsd : 0;
              if (vol <= 0) continue;

              if (f.tokenSymbol && !flowSymbolByMint.has(f.tokenMint)) {
                flowSymbolByMint.set(f.tokenMint, f.tokenSymbol);
              }

              tokenFlowVolMap.set(f.tokenMint, (tokenFlowVolMap.get(f.tokenMint) ?? 0) + vol);
              if (f.origin === "live") {
                const liveList = tokenLiveFlowTsByMint.get(f.tokenMint);
                if (liveList) {
                  liveList.push(f.recordedAt);
                } else {
                  tokenLiveFlowTsByMint.set(f.tokenMint, [f.recordedAt]);
                }
              }

              let mintCells = cellsByMint.get(f.tokenMint);
              if (!mintCells) {
                mintCells = new Map<CohortId, CellAcc>();
                cellsByMint.set(f.tokenMint, mintCells);
              }

              for (const cohortId of cohorts) {
                let cell = mintCells.get(cohortId);
                if (!cell) {
                  cell = {
                    buyUsd: 0,
                    sellUsd: 0,
                    walletVolumes: new Map<string, number>(),
                    clusters: new Set<string>(),
                  };
                  mintCells.set(cohortId, cell);
                }
                if (f.kind === "buy") cell.buyUsd += vol;
                else cell.sellUsd += vol;
                cell.walletVolumes.set(
                  f.walletAddress,
                  (cell.walletVolumes.get(f.walletAddress) ?? 0) + vol,
                );
                cell.clusters.add(wallet.funderClusterId);

                const sAcc = summaryByCohort.get(cohortId)!;
                if (f.kind === "buy") sAcc.buyUsd += vol;
                else sAcc.sellUsd += vol;
                sAcc.activeWallets.add(f.walletAddress);
                const tokEntry = sAcc.byToken.get(f.tokenMint);
                if (tokEntry) {
                  if (f.kind === "buy") tokEntry.buyUsd += vol;
                  else tokEntry.sellUsd += vol;
                } else {
                  sAcc.byToken.set(f.tokenMint, {
                    symbol: f.tokenSymbol || f.tokenMint.slice(0, 6),
                    buyUsd: f.kind === "buy" ? vol : 0,
                    sellUsd: f.kind === "sell" ? vol : 0,
                  });
                }
              }
            }

            const hotPoolByMint = new Map<string, MegafilterPool>();
            for (const p of state.hotPools) {
              if (!isExcludedHotPool(p) && !hotPoolByMint.has(p.baseTokenMint)) {
                hotPoolByMint.set(p.baseTokenMint, p);
              }
            }

            const bestSwarmByMint = new Map<string, SwarmFormationRow>();
            const phaseRank = (p: SwarmFormationRow["phase"]): number =>
              p === "Confirmed" ? 4 : p === "Watching" ? 3 : p === "Exhausted" ? 2 : 1;
            for (const sw of state.swarmsByKey.values()) {
              const prev = bestSwarmByMint.get(sw.tokenMint);
              if (!prev || phaseRank(sw.phase) > phaseRank(prev.phase)) {
                bestSwarmByMint.set(sw.tokenMint, sw);
              }
            }

            const candidateMints = new Set<string>();
            for (const p of hotPoolByMint.values()) {
              candidateMints.add(p.baseTokenMint);
            }
            for (const sw of state.swarmsByKey.values()) {
              candidateMints.add(sw.tokenMint);
            }
            for (const def of CURATED_RWA_ASSETS) {
              candidateMints.add(def.mint);
            }
            for (const mint of tokenFlowVolMap.keys()) {
              candidateMints.add(mint);
            }

            const taggedRows: Array<{
              readonly row: CohortMatrixTokenRow;
              readonly liveUpdatedAt: string | null;
            }> = [];

            for (const mint of candidateMints) {
              const rwa = state.rwasByMint.get(mint);
              const meta = state.tokenMetaByMint.get(mint);
              const hotPool = hotPoolByMint.get(mint);
              const swarm = bestSwarmByMint.get(mint);
              const isRwa = CURATED_RWA_BY_MINT.has(mint) || rwa !== undefined;
              const assetClass: AssetClass = isRwa
                ? "rwa"
                : EXCLUDED_HOT_MINTS.has(mint)
                  ? "stable"
                  : "crypto";

              const mintCells = cellsByMint.get(mint);
              const builtCells = {} as Record<CohortId, CohortMatrixCell>;
              for (const def of COHORT_DEFINITIONS) {
                const acc = mintCells?.get(def.id);
                const buyUsd = roundUsd2(acc?.buyUsd ?? 0);
                const sellUsd = roundUsd2(acc?.sellUsd ?? 0);
                const netUsd = roundUsd2(buyUsd - sellUsd);
                const totalUsd = roundUsd2(buyUsd + sellUsd);
                const biasPct = totalUsd > 0 ? Math.round((netUsd / totalUsd) * 100) : 0;
                const sentiment = classifyCohortSentiment(biasPct, totalUsd);
                const topWallets = acc
                  ? [...acc.walletVolumes.entries()]
                      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                      .slice(0, 5)
                      .map(([addr]) => addr)
                  : [];
                builtCells[def.id] = {
                  cohortId: def.id,
                  buyUsd,
                  sellUsd,
                  netUsd,
                  totalUsd,
                  walletCount: acc?.walletVolumes.size ?? 0,
                  clusterCount: acc?.clusters.size ?? 0,
                  biasPct,
                  sentiment,
                  topWallets,
                };
              }

              const totalFlowUsd = roundUsd2(tokenFlowVolMap.get(mint) ?? 0);
              const provenNetUsd = roundUsd2(
                builtCells.tier_a.netUsd + builtCells.tier_b.netUsd,
              );
              const botNetUsd = builtCells.rejected_bots.netUsd;

              const rowLiveTimestamps: string[] = [
                ...(tokenLiveFlowTsByMint.get(mint) ?? []),
              ];
              if (swarm?.origin === "live") {
                rowLiveTimestamps.push(swarm.updatedAt);
              }
              if (isRwa && state.lastRwaRefreshAt !== null && state.liveRwaMints.has(mint)) {
                rowLiveTimestamps.push(state.lastRwaRefreshAt);
              }
              if (hotPool !== undefined && rowLiveTimestamps.length === 0) {
                const hotPoolTs = state.hotPoolsUpdatedAt ?? state.lastLiveTradeIngestAt;
                if (hotPoolTs !== null) {
                  rowLiveTimestamps.push(hotPoolTs);
                }
              }

              const origin: DataOrigin = rowLiveTimestamps.length > 0 ? "live" : "seed";
              const liveUpdatedAt =
                rowLiveTimestamps.length > 0 ? maxIso(rowLiveTimestamps, seededAt) : null;

              const reserveInUsd = roundUsd2(
                hotPool?.reserveInUsd ??
                  rwa?.reserveInUsd ??
                  meta?.reserveInUsd ??
                  swarm?.poolReserveUsd ??
                  0,
              );
              const volume24hUsd = roundUsd2(
                hotPool?.volume24hUsd ?? rwa?.volume24hUsd ?? totalFlowUsd,
              );
              const copyGuardVerdict: CopyGuardVerdict =
                rwa?.copyGuard.verdict ?? swarm?.copyGuardVerdict ?? "UNMEASURED";

              const symbol =
                rwa?.symbol ??
                swarm?.symbol ??
                hotPool?.baseTokenSymbol ??
                meta?.symbol ??
                flowSymbolByMint.get(mint) ??
                mint.slice(0, 6);

              taggedRows.push({
                liveUpdatedAt,
                row: {
                  mint,
                  symbol,
                  name: rwa?.name ?? swarm?.name ?? hotPool?.baseTokenName ?? meta?.name ?? null,
                  assetClass,
                  priceUsd:
                    rwa?.priceUsd ??
                    hotPool?.baseTokenPriceUsd ??
                    meta?.priceUsd ??
                    swarm?.currentPriceUsd ??
                    null,
                  priceChangePct24h: rwa?.priceChangePct24h ?? null,
                  volume24hUsd,
                  reserveInUsd,
                  copyGuardVerdict,
                  totalFlowUsd,
                  provenNetUsd,
                  botNetUsd,
                  origin,
                  cells: builtCells,
                },
              });
            }

            taggedRows.sort((a, b) => {
              if (b.row.totalFlowUsd !== a.row.totalFlowUsd) {
                return b.row.totalFlowUsd - a.row.totalFlowUsd;
              }
              if (b.row.volume24hUsd !== a.row.volume24hUsd) {
                return b.row.volume24hUsd - a.row.volume24hUsd;
              }
              if (b.row.reserveInUsd !== a.row.reserveInUsd) {
                return b.row.reserveInUsd - a.row.reserveInUsd;
              }
              return a.row.symbol.localeCompare(b.row.symbol);
            });

            const cappedTagged = taggedRows.slice(0, 40);
            const liveUpdatedAts: string[] = [];
            let seedCount = 0;
            for (const item of cappedTagged) {
              if (item.liveUpdatedAt !== null) {
                liveUpdatedAts.push(item.liveUpdatedAt);
              } else {
                seedCount += 1;
              }
            }
            const prov = resolveOriginAndUpdatedAt(liveUpdatedAts, seedCount, seededAt);

            // Drive formally verified CohortIntelStore state machine on monitorKey = "matrix:" + window
            const monitorKey = `matrix:${window}`;
            const curCohortMachine = yield* cohortIntelStore.get(monitorKey);
            const stateUpdatedAtSec = Math.max(1, parseTimestampSec(prov.updatedAt, nowSec));
            const nextUpdateSec = Math.max(
              stateUpdatedAtSec,
              state.nextAlarmAt
                ? parseTimestampSec(state.nextAlarmAt, stateUpdatedAtSec)
                : stateUpdatedAtSec,
            );
            const evalNow = Math.max(nowSec, curCohortMachine.clock, stateUpdatedAtSec);
            if (
              stateUpdatedAtSec >= curCohortMachine.clock &&
              (stateUpdatedAtSec > curCohortMachine.stateUpdatedAt ||
                nextUpdateSec > curCohortMachine.nextStateUpdateAt)
            ) {
              yield* Effect.result(
                cohortIntelStore.send(monitorKey, {
                  type: "advanceSnapshot",
                  newStateAt: stateUpdatedAtSec,
                  newNextAt: nextUpdateSec,
                }),
              );
            }
            yield* Effect.result(
              cohortIntelStore.send(monitorKey, {
                type: "setRecencyWindow",
                w: windowSec,
              }),
            );
            for (const f of flows) {
              const wallet = state.walletsByAddress.get(f.walletAddress);
              if (!wallet) continue;
              if (EXCLUDED_HOT_MINTS.has(f.tokenMint) && !CURATED_RWA_BY_MINT.has(f.tokenMint)) {
                continue;
              }
              const isProvenCohort = wallet.epistemicVerdict === "ACTIVE_VERIFIED";
              const isBotCohort = wallet.epistemicVerdict === "BOT_OR_ARB";
              if (!isProvenCohort && !isBotCohort) continue;
              const vol = Number.isFinite(f.volumeUsd) && f.volumeUsd > 0 ? f.volumeUsd : 0;
              if (vol <= 0) continue;
              const volumeCents = Math.min(
                maxVolumeCents,
                Math.max(minVolumeCents, Math.round(vol * 100)),
              );
              const tradeTs = Math.max(0, Math.min(Math.trunc(f.blockTs), evalNow));
              if (windowSec === 0 || evalNow - tradeTs <= windowSec) {
                yield* Effect.result(
                  cohortIntelStore.send(monitorKey, {
                    type: "recordCohortFlow",
                    flow: {
                      isProven: isProvenCohort,
                      isBuy: f.kind === "buy",
                      volumeCents,
                      tradeTs,
                    },
                    now: evalNow,
                  }),
                );
              }
            }
            const afterFlows = yield* cohortIntelStore.get(monitorKey);
            if (evalNow > afterFlows.nextStateUpdateAt && evalNow >= afterFlows.clock) {
              yield* Effect.result(
                cohortIntelStore.send(monitorKey, {
                  type: "markOverdue",
                  now: evalNow,
                }),
              );
            } else if (afterFlows.clientSyncedAt < afterFlows.stateUpdatedAt) {
              yield* Effect.result(
                cohortIntelStore.send(monitorKey, {
                  type: "ackClientSync",
                  syncedAt: afterFlows.stateUpdatedAt,
                }),
              );
            }
            const finalMachineState = yield* cohortIntelStore.get(monitorKey);

            const summaries: CohortSummaryCard[] = COHORT_DEFINITIONS.map((def) => {
              const acc = summaryByCohort.get(def.id)!;
              const buyUsd = roundUsd2(acc.buyUsd);
              const sellUsd = roundUsd2(acc.sellUsd);
              const netUsd = roundUsd2(buyUsd - sellUsd);
              const totalUsd = buyUsd + sellUsd;
              const biasPct = totalUsd > 0 ? Math.round((netUsd / totalUsd) * 100) : 0;
              const sentiment = classifyCohortSentiment(biasPct, totalUsd);
              const topTokens = [...acc.byToken.entries()]
                .map(([mint, entry]) => {
                  const tokBuy = roundUsd2(entry.buyUsd);
                  const tokSell = roundUsd2(entry.sellUsd);
                  const sym =
                    state.rwasByMint.get(mint)?.symbol ??
                    bestSwarmByMint.get(mint)?.symbol ??
                    hotPoolByMint.get(mint)?.baseTokenSymbol ??
                    state.tokenMetaByMint.get(mint)?.symbol ??
                    entry.symbol;
                  return {
                    mint,
                    symbol: sym,
                    netUsd: roundUsd2(tokBuy - tokSell),
                    totalUsd: roundUsd2(tokBuy + tokSell),
                  };
                })
                .sort(
                  (a, b) =>
                    b.totalUsd - a.totalUsd ||
                    Math.abs(b.netUsd) - Math.abs(a.netUsd) ||
                    a.symbol.localeCompare(b.symbol),
                )
                .slice(0, 5);

              return {
                cohort: def,
                totalWallets: totalWalletsByCohort.get(def.id) ?? 0,
                activeWalletsInWindow: acc.activeWallets.size,
                buyUsd,
                sellUsd,
                netUsd,
                biasPct,
                sentiment,
                topTokens,
              };
            });

            return {
              window,
              cohorts: COHORT_DEFINITIONS,
              summaries,
              rows: cappedTagged.map((item) => item.row),
              totalFlowsInWindow: flows.length,
              cohortIntelMachine: {
                freshness: finalMachineState.freshness,
                provenFlowCount: finalMachineState.provenFlowCount,
                botFlowCount: finalMachineState.botFlowCount,
                provenBuyUsd: roundUsd2(finalMachineState.provenBuyCents / 100),
                provenSellUsd: roundUsd2(finalMachineState.provenSellCents / 100),
                botBuyUsd: roundUsd2(finalMachineState.botBuyCents / 100),
                botSellUsd: roundUsd2(finalMachineState.botSellCents / 100),
              },
              provenance: makeProvenance(
                "SolaSwarm Cohort Intelligence Matrix + Persisted Token Flows",
                prov.updatedAt,
                window === "all" ? "all tracked flows" : `${window} rolling cohort flows`,
                cappedTagged.length,
                taggedRows.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getProofWall: SwarmEngineShape["getProofWall"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const rawRows = yield* persistence.listProofWall();
            const entries = enrichProofWallEntries(rawRows, state);
            const summary = buildProofWallSummary(entries);
            const seededAt = state.seededAt ?? new Date().toISOString();
            const liveUpdatedAts: string[] = [];
            let seedCount = 0;
            for (const row of entries) {
              if (row.origin === "live") {
                const tsSec = row.resolvedAt ?? row.confirmedAt;
                liveUpdatedAts.push(new Date(tsSec * 1000).toISOString());
              } else {
                seedCount += 1;
              }
            }
            const prov = resolveOriginAndUpdatedAt(liveUpdatedAts, seedCount, seededAt);
            return {
              summary,
              entries,
              provenance: makeProvenance(
                "Vibestack Verified Proof Wall + CoinGecko Mark-to-Market",
                prov.updatedAt,
                "append-only ledger",
                entries.length,
                entries.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getPitCrucible: SwarmEngineShape["getPitCrucible"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const persisted = yield* persistence.listPitCrucibleObservations();
            const observations = persisted.map(toPublicCrucibleRow);
            const activeRows = observations.filter(
              (o) => o.epistemicVerdict === "ACTIVE_VERIFIED",
            );
            const partialRows = observations.filter(
              (o) => o.epistemicVerdict === "PARTIAL_OFF_DEX",
            );
            let openCount = 0;
            let completeCount = 0;
            const liveUpdatedAts: string[] = [];
            for (const row of observations) {
              if (row.phase === "Complete") completeCount += 1;
              else openCount += 1;
              const latestTs = Math.max(
                row.t0RecordedAt,
                row.h15mTs ?? 0,
                row.h4hTs ?? 0,
                row.h24hTs ?? 0,
              );
              if (latestTs > 0) {
                liveUpdatedAts.push(new Date(latestTs * 1000).toISOString());
              }
            }
            const nowIso = new Date().toISOString();
            const updatedAt =
              liveUpdatedAts.length > 0
                ? maxIso(liveUpdatedAts, nowIso)
                : (state.alarmLastTickAt ?? state.seededAt ?? nowIso);
            return {
              summary: {
                totalObservations: observations.length,
                openCount,
                completeCount,
                activeVerified: summarizeCrucibleCohort(activeRows),
                partialOffDex: summarizeCrucibleCohort(partialRows),
                preRegisteredBar: {
                  minLiveEntries: 20,
                  windowDays: 3,
                  passMedianNetExcessBps: 150,
                  killCiUpperBps: 0,
                },
                formalGuarantee: {
                  engine: "Vibestack 0.4.0 (Quint + Dafny)",
                  dafnyObligationsProved: 168,
                  pitCrucibleObligations: 26,
                  mutantsKilledPct: 100,
                  writeOnceSqlTriggers: true,
                },
              },
              observations,
              provenance: makeProvenance(
                "Vibestack Verified PIT Forward Crucible (Jupiter v1 $2K Quoted Horizon Ledger)",
                updatedAt,
                "write-once t+0 / t+15m / t+4h / t+24h crucible",
                observations.length,
                observations.length,
                {
                  dataOrigin: observations.length > 0 ? "live" : "seed",
                  liveCount: observations.length,
                  seedCount: 0,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getLeaderboard: SwarmEngineShape["getLeaderboard"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const all = [...state.walletsByAddress.values()];
            const proven = all
              .filter((w) => w.proven)
              .sort((a, b) => b.skillScore - a.skillScore || b.realizedPnlUsd - a.realizedPnlUsd);
            const rejected = all
              .filter((w) => !w.proven)
              .sort((a, b) => Math.abs(b.realizedPnlUsd) - Math.abs(a.realizedPnlUsd));
            const seededAt = state.seededAt ?? new Date().toISOString();
            const liveWallets = all.filter((w) => w.origin === "live");
            const effectiveStats = reconcileSqlWalletStats(
              all,
              state.walletStats,
              state.persistedSeedWalletAddresses,
            );
            const liveCount = effectiveStats !== null ? effectiveStats.liveTotal : liveWallets.length;
            const seedCount = effectiveStats !== null ? effectiveStats.seedTotal : all.length - liveCount;
            const rowsAvailable = effectiveStats !== null ? effectiveStats.total : all.length;
            const liveScoredAts = liveWallets
              .map((w) => w.scoredAt)
              .filter((ts): ts is string => typeof ts === "string" && ts.length > 0);
            const maxLiveScoredAt =
              liveScoredAts.length > 0 ? maxIso(liveScoredAts, seededAt) : null;
            const dataOrigin: ProvenanceOrigin =
              liveCount > 0 && seedCount > 0 ? "mixed" : liveCount > 0 ? "live" : "seed";
            const updatedAt =
              liveCount > 0
                ? (state.lastWalletDiscoveryAt ?? maxLiveScoredAt ?? seededAt)
                : seededAt;
            return {
              proven,
              rejected,
              funnel: state.funnel,
              provenance: makeProvenance(
                "CoinGecko Onchain Wallet PnL + Solana Funder Lineage",
                updatedAt,
                "30d rolling cohort",
                proven.length + rejected.length,
                rowsAvailable,
                {
                  dataOrigin,
                  liveCount,
                  seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getSwarms: SwarmEngineShape["getSwarms"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const all = [...state.swarmsByKey.values()].sort((a, b) => {
              if (a.origin !== b.origin) {
                return a.origin === "live" ? -1 : 1;
              }
              return b.updatedAt.localeCompare(a.updatedAt);
            });
            const active = all.filter((s) => s.phase === "Watching" || s.phase === "Confirmed");
            const recent = all.filter((s) => s.phase !== "Watching" && s.phase !== "Confirmed");
            const seededAt = state.seededAt ?? new Date().toISOString();
            const liveUpdatedAts = all
              .filter((s) => s.origin === "live")
              .map((s) => s.updatedAt);
            const seedCount = all.length - liveUpdatedAts.length;
            const prov = resolveOriginAndUpdatedAt(liveUpdatedAts, seedCount, seededAt);
            return {
              active,
              recent,
              provenance: makeProvenance(
                "SolaSwarm Verified Swarm Machine",
                prov.updatedAt,
                "4h convergence window",
                all.length,
                all.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getTape: SwarmEngineShape["getTape"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            let buysCount = 0;
            let sellsCount = 0;
            let buyVolumeUsd = 0;
            let sellVolumeUsd = 0;
            const liveBlockTimestamps: string[] = [];
            let seedCount = 0;
            for (const row of state.tape) {
              if (row.kind === "buy") {
                buysCount += 1;
                buyVolumeUsd += row.volumeInUsd;
              } else {
                sellsCount += 1;
                sellVolumeUsd += row.volumeInUsd;
              }
              if (!state.seedTradeIds.has(row.id)) {
                liveBlockTimestamps.push(row.blockTimestamp);
              } else {
                seedCount += 1;
              }
            }
            const seededAt = state.seededAt ?? new Date().toISOString();
            const prov = resolveOriginAndUpdatedAt(liveBlockTimestamps, seedCount, seededAt);
            return {
              buysCount,
              sellsCount,
              buyVolumeUsd: Math.round(buyVolumeUsd * 100) / 100,
              sellVolumeUsd: Math.round(sellVolumeUsd * 100) / 100,
              trades: state.tape,
              provenance: makeProvenance(
                "CoinGecko Onchain Token Trades (Two-Way Flow)",
                prov.updatedAt,
                "24h live tape",
                state.tape.length,
                state.tape.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getRwas: SwarmEngineShape["getRwas"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const marketHoursStatus = getUsEquitiesMarketHoursStatus();
            const assets = CURATED_RWA_ASSETS.map((def) => {
              const existing =
                state.rwasByMint.get(def.mint) ?? buildPlaceholderRwaRow(def, marketHoursStatus);
              return {
                ...existing,
                marketHoursStatus:
                  def.category === "treasury" ? ("24/7 Treasury" as const) : marketHoursStatus,
              };
            });
            const seededAt = state.seededAt ?? new Date().toISOString();
            const liveUpdatedAts: string[] = [];
            let seedCount = 0;
            for (const asset of assets) {
              if (
                state.rwaLiveAuditedAt !== null &&
                state.liveAuditedRwaMints.has(asset.mint)
              ) {
                liveUpdatedAts.push(state.rwaLiveAuditedAt);
              } else {
                seedCount += 1;
              }
            }
            const prov = resolveOriginAndUpdatedAt(liveUpdatedAts, seedCount, seededAt);
            return {
              marketHoursStatus,
              assets,
              provenance: makeProvenance(
                "Solana Token-2022 On-Chain Audit + CoinGecko Multi-Token + Jupiter Quotes",
                prov.updatedAt,
                "curated Solana RWA catalog",
                assets.length,
                assets.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getHeatmap: SwarmEngineShape["getHeatmap"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const seededAt = state.seededAt ?? new Date().toISOString();

            const candidateMints = new Set<string>();
            for (const sw of state.swarmsByKey.values()) {
              candidateMints.add(sw.tokenMint);
            }
            for (const pool of state.hotPools) {
              if (!isExcludedHotPool(pool)) {
                candidateMints.add(pool.baseTokenMint);
              }
            }
            for (const meta of state.tokenMetaByMint.values()) {
              if (!EXCLUDED_HOT_MINTS.has(meta.mint) || CURATED_RWA_BY_MINT.has(meta.mint)) {
                candidateMints.add(meta.mint);
              }
            }
            for (const rwa of state.rwasByMint.values()) {
              candidateMints.add(rwa.mint);
            }
            for (const trade of state.tape) {
              if (!EXCLUDED_HOT_MINTS.has(trade.tokenMint) || CURATED_RWA_BY_MINT.has(trade.tokenMint)) {
                candidateMints.add(trade.tokenMint);
              }
            }

            const hotPoolByMint = new Map<string, MegafilterPool>();
            for (const p of state.hotPools) {
              if (!hotPoolByMint.has(p.baseTokenMint)) {
                hotPoolByMint.set(p.baseTokenMint, p);
              }
            }

            const bestSwarmByMint = new Map<string, SwarmFormationRow>();
            const phaseRank = (p: SwarmFormationRow["phase"]): number =>
              p === "Confirmed" ? 4 : p === "Watching" ? 3 : p === "Exhausted" ? 2 : 1;
            for (const sw of state.swarmsByKey.values()) {
              const prev = bestSwarmByMint.get(sw.tokenMint);
              if (!prev || phaseRank(sw.phase) > phaseRank(prev.phase)) {
                bestSwarmByMint.set(sw.tokenMint, sw);
              }
            }

            const rows: HeatmapTokenRow[] = [];
            const liveUpdatedAts: string[] = [];
            let seedCount = 0;

            for (const mint of candidateMints) {
              const rwa = state.rwasByMint.get(mint);
              const meta = state.tokenMetaByMint.get(mint);
              const hotPool = hotPoolByMint.get(mint);
              const swarm = bestSwarmByMint.get(mint);
              const isRwa = CURATED_RWA_BY_MINT.has(mint) || rwa !== undefined;

              let provenBuys = 0;
              let provenSells = 0;
              let totalBuys = 0;
              let totalSells = 0;
              let tapeVolUsd = 0;
              const provenWallets = new Set<string>();
              const liveTradeTimestamps: string[] = [];

              for (const t of state.tape) {
                if (t.tokenMint !== mint) continue;
                tapeVolUsd += Math.max(0, t.volumeInUsd);
                if (!state.seedTradeIds.has(t.id)) {
                  liveTradeTimestamps.push(t.blockTimestamp);
                }
                if (t.kind === "buy") {
                  totalBuys += 1;
                  if (t.walletProven) {
                    provenBuys += 1;
                    provenWallets.add(t.walletAddress);
                  }
                } else if (t.kind === "sell") {
                  totalSells += 1;
                  if (t.walletProven) {
                    provenSells += 1;
                    provenWallets.add(t.walletAddress);
                  }
                }
              }

              const rowLiveTimestamps: string[] = [...liveTradeTimestamps];
              if (swarm?.origin === "live") {
                rowLiveTimestamps.push(swarm.updatedAt);
              }
              if (isRwa && state.lastRwaRefreshAt !== null && state.liveRwaMints.has(mint)) {
                rowLiveTimestamps.push(state.lastRwaRefreshAt);
              }
              if (hotPool !== undefined && rowLiveTimestamps.length === 0) {
                const hotPoolTs = state.hotPoolsUpdatedAt ?? state.lastLiveTradeIngestAt;
                if (hotPoolTs !== null) {
                  rowLiveTimestamps.push(hotPoolTs);
                }
              }
              if (rowLiveTimestamps.length > 0) {
                liveUpdatedAts.push(maxIso(rowLiveTimestamps, seededAt));
              } else {
                seedCount += 1;
              }

              if (swarm) {
                for (const addr of swarm.walletAddresses) {
                  provenWallets.add(addr);
                }
              }

              const smartBuyCount =
                provenBuys + provenSells > 0
                  ? provenBuys
                  : swarm && swarm.direction === "Accumulation"
                    ? Math.max(totalBuys, swarm.independentClusters)
                    : totalBuys;
              const smartSellCount =
                provenBuys + provenSells > 0
                  ? provenSells
                  : swarm && swarm.direction === "Distribution"
                    ? Math.max(totalSells, swarm.independentClusters)
                    : totalSells;

              const totalSmart = smartBuyCount + smartSellCount;
              const consensusPct =
                totalSmart > 0
                  ? Math.round((smartBuyCount / totalSmart) * 100)
                  : swarm?.direction === "Distribution"
                    ? 20
                    : 50;

              const direction: SwarmDirection =
                swarm?.direction ?? (consensusPct >= 50 ? "Accumulation" : "Distribution");
              const activeProvenWallets = Math.max(
                provenWallets.size,
                swarm && (swarm.phase === "Watching" || swarm.phase === "Confirmed")
                  ? swarm.independentClusters
                  : 0,
              );

              const reserveInUsd =
                hotPool?.reserveInUsd ??
                rwa?.reserveInUsd ??
                meta?.reserveInUsd ??
                swarm?.poolReserveUsd ??
                0;
              const volume24hUsd =
                hotPool?.volume24hUsd ??
                rwa?.volume24hUsd ??
                Math.round(tapeVolUsd * 100) / 100;

              let convScore = 1;
              if (swarm?.phase === "Confirmed") convScore += 2;
              else if (swarm?.phase === "Watching") convScore += 1;
              if (activeProvenWallets >= minClusters) convScore += 1;
              if (Math.abs(consensusPct - 50) >= 25) convScore += 1;
              if (reserveInUsd >= 1_000_000 && convScore < 5) convScore += 1;
              const conviction = Math.min(5, Math.max(1, convScore)) as 1 | 2 | 3 | 4 | 5;

              const copyGuardVerdict: CopyGuardVerdict =
                rwa?.copyGuard.verdict ?? swarm?.copyGuardVerdict ?? "UNMEASURED";

              rows.push({
                mint,
                symbol:
                  rwa?.symbol ??
                  swarm?.symbol ??
                  hotPool?.baseTokenSymbol ??
                  meta?.symbol ??
                  mint.slice(0, 6),
                name: rwa?.name ?? swarm?.name ?? hotPool?.baseTokenName ?? meta?.name ?? null,
                assetClass: isRwa ? "rwa" : "crypto",
                priceUsd:
                  rwa?.priceUsd ??
                  hotPool?.baseTokenPriceUsd ??
                  meta?.priceUsd ??
                  swarm?.currentPriceUsd ??
                  null,
                priceChangePct24h: rwa?.priceChangePct24h ?? null,
                volume24hUsd: Math.round(volume24hUsd * 100) / 100,
                reserveInUsd: Math.round(reserveInUsd * 100) / 100,
                smartBuyCount,
                smartSellCount,
                consensusPct,
                direction,
                conviction,
                activeProvenWallets,
                swarmPhase: swarm?.phase ?? null,
                copyGuardVerdict,
              });
            }

            rows.sort((a, b) => {
              const aActive = a.swarmPhase === "Confirmed" ? 2 : a.swarmPhase === "Watching" ? 1 : 0;
              const bActive = b.swarmPhase === "Confirmed" ? 2 : b.swarmPhase === "Watching" ? 1 : 0;
              if (bActive !== aActive) return bActive - aActive;
              if (b.activeProvenWallets !== a.activeProvenWallets) {
                return b.activeProvenWallets - a.activeProvenWallets;
              }
              if (b.volume24hUsd !== a.volume24hUsd) return b.volume24hUsd - a.volume24hUsd;
              return b.reserveInUsd - a.reserveInUsd;
            });

            const prov = resolveOriginAndUpdatedAt(liveUpdatedAts, seedCount, seededAt);

            return {
              tokens: rows,
              provenance: makeProvenance(
                "SolaSwarm Smart Consensus Heatmap + Curated RWA Liquidity",
                prov.updatedAt,
                "24h consensus & active swarms",
                rows.length,
                rows.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getFeed: SwarmEngineShape["getFeed"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const rawProofWall = yield* persistence.listProofWall();
            const proofEntries = enrichProofWallEntries(rawProofWall, state);
            const seededAt = state.seededAt ?? new Date().toISOString();

            const taggedCards: Array<{ readonly card: FeedCardRow; readonly origin: DataOrigin }> = [];

            // 1. Active swarms (Accumulation & Distribution)
            for (const sw of state.swarmsByKey.values()) {
              if (sw.phase !== "Confirmed" && sw.phase !== "Watching") continue;
              const arc: FeedCardRow["arc"] =
                sw.direction === "Distribution" ? "smart_exit" : "swarm_accumulation";
              const returnBps = sw.outcomeRecorded
                ? sw.outcomeReturnBps
                : computeReturnBps(sw.direction, sw.entryPriceMicroUsd, sw.currentPriceUsd);
              const conviction = (
                sw.phase === "Confirmed"
                  ? sw.copyGuardVerdict === "SAFE"
                    ? 5
                    : 4
                  : Math.min(3, Math.max(1, sw.independentClusters))
              ) as 1 | 2 | 3 | 4 | 5;
              const impactLabel =
                sw.roundTripImpactBps > 0 ? `${sw.roundTripImpactBps} bps RT impact` : "liquidity check pending";
              const headline =
                arc === "smart_exit"
                  ? `$${sw.symbol}: ${sw.independentClusters} independent proven clusters distributing`
                  : `$${sw.symbol}: ${sw.independentClusters} independent proven clusters accumulating`;
              const verdictBlurb =
                sw.phase === "Confirmed"
                  ? `Confirmed on Proof Wall · CopyGuard ${sw.copyGuardVerdict} · ${impactLabel}.`
                  : `Watching convergence (${sw.independentClusters}/${sw.requiredClusters} independent clusters).`;
              const crowdContrast =
                arc === "smart_exit"
                  ? `Proven humans rotating out across ${sw.independentClusters} distinct funder clusters while retail tape remains active.`
                  : `PnL-gated human wallets converging cleanly (0 Sybil flags) on $${Math.round(sw.poolReserveUsd).toLocaleString("en-US")} pool depth.`;
              const tweetText = `${headline} (${sw.phase}, CopyGuard ${sw.copyGuardVerdict}, ${impactLabel}). Verified by SolaSwarm.`;

              taggedCards.push({
                origin: sw.origin,
                card: {
                  id: `swarm:${sw.formationKey}`,
                  arc,
                  headline,
                  verdictBlurb,
                  crowdContrast,
                  tokenMint: sw.tokenMint,
                  symbol: sw.symbol,
                  direction: sw.direction,
                  phase: sw.phase,
                  conviction,
                  independentClusters: sw.independentClusters,
                  roundTripImpactBps: sw.roundTripImpactBps > 0 ? sw.roundTripImpactBps : null,
                  returnBps,
                  copyGuardVerdict: sw.copyGuardVerdict,
                  tweetText,
                  timestamp:
                    sw.confirmedAt > 0
                      ? new Date(sw.confirmedAt * 1000).toISOString()
                      : sw.updatedAt,
                },
              });
            }

            // 2. Resolved Proof Wall entries
            for (const entry of proofEntries) {
              if (!entry.outcomeRecorded) continue;
              const sign = entry.outcomeReturnBps >= 0 ? "+" : "";
              const pct = (entry.outcomeReturnBps / 100).toFixed(2);
              const copyGuardVerdict: CopyGuardVerdict =
                entry.phase === "Invalidated"
                  ? "BLOCKED"
                  : entry.roundTripImpactBps <= 120
                    ? "SAFE"
                    : "CAUTION";
              const headline = `$${entry.symbol} Proof Wall resolved (${entry.phase}): ${sign}${pct}%`;
              const verdictBlurb = `Immutable write-once ledger outcome across ${entry.independentClusters} independent clusters (${entry.roundTripImpactBps} bps RT impact at entry).`;
              const crowdContrast =
                entry.outcomeReturnBps > 0
                  ? `Verified smart-wallet quorum outperformed entry mark by ${sign}${pct}% on-chain.`
                  : `Transparently logged ${sign}${pct}% outcome — append-only ledger never deletes losing calls.`;
              const tweetText = `${headline} · ${entry.independentClusters} independent clusters · Write-once Proof Wall #${entry.id}.`;

              taggedCards.push({
                origin: entry.origin,
                card: {
                  id: `proof:${entry.formationKey}`,
                  arc: "proof_wall_resolved",
                  headline,
                  verdictBlurb,
                  crowdContrast,
                  tokenMint: entry.tokenMint,
                  symbol: entry.symbol,
                  direction: entry.direction,
                  phase: entry.phase,
                  conviction: (entry.outcomeReturnBps > 0 ? 5 : 3) as 1 | 2 | 3 | 4 | 5,
                  independentClusters: entry.independentClusters,
                  roundTripImpactBps: entry.roundTripImpactBps,
                  returnBps: entry.outcomeReturnBps,
                  copyGuardVerdict,
                  tweetText,
                  timestamp:
                    entry.resolvedAt !== null
                      ? new Date(entry.resolvedAt * 1000).toISOString()
                      : new Date(entry.confirmedAt * 1000).toISOString(),
                },
              });
            }

            // 3. Top Curated RWA liquidity cards
            const rwaCandidates = [...state.rwasByMint.values()]
              .filter((r) => !r.isNegativeControl && r.priceUsd !== null)
              .sort((a, b) => (b.reserveInUsd ?? 0) - (a.reserveInUsd ?? 0))
              .slice(0, 4);
            for (const rwa of rwaCandidates) {
              const impactStr =
                rwa.roundTripImpactBps !== null ? `${rwa.roundTripImpactBps} bps` : "quote pending";
              const chgBps =
                rwa.priceChangePct24h !== null ? Math.round(rwa.priceChangePct24h * 100) : null;
              const headline = `${rwa.symbol} (${rwa.issuer} RWA): ${impactStr} $2K round-trip on Solana`;
              const verdictBlurb = `${rwa.marketHoursStatus} · CopyGuard ${rwa.copyGuard.verdict} · Token-2022 audited.`;
              const crowdContrast =
                rwa.copyGuard.issuerRestrictions.length > 0
                  ? `Curated RWA allowlisted with ${rwa.copyGuard.issuerRestrictions.length} disclosed issuer compliance controls vs KYC-frozen negative controls.`
                  : `Executable Solana RWA liquidity with $${Math.round(rwa.reserveInUsd ?? 0).toLocaleString("en-US")} on-chain reserve.`;
              const tweetText = `${headline} · ${rwa.marketHoursStatus} · CopyGuard ${rwa.copyGuard.verdict}.`;
              const rwaIsLive =
                state.rwaLiveAuditedAt !== null && state.liveAuditedRwaMints.has(rwa.mint);
              const rwaTimestamp = rwaIsLive ? state.rwaLiveAuditedAt! : seededAt;

              taggedCards.push({
                origin: rwaIsLive ? "live" : "seed",
                card: {
                  id: `rwa:${rwa.mint}`,
                  arc: "rwa_liquidity",
                  headline,
                  verdictBlurb,
                  crowdContrast,
                  tokenMint: rwa.mint,
                  symbol: rwa.symbol,
                  direction: "Accumulation",
                  phase: "Confirmed",
                  conviction: (
                    rwa.roundTripImpactBps !== null && rwa.roundTripImpactBps <= 80 ? 4 : 3
                  ) as 1 | 2 | 3 | 4 | 5,
                  independentClusters: 0,
                  roundTripImpactBps: rwa.roundTripImpactBps,
                  returnBps: chgBps,
                  copyGuardVerdict: rwa.copyGuard.verdict,
                  tweetText,
                  timestamp: rwaTimestamp,
                },
              });
            }

            taggedCards.sort((a, b) => b.card.timestamp.localeCompare(a.card.timestamp));
            const limitedTagged = taggedCards.slice(0, 24);
            const liveUpdatedAts = limitedTagged
              .filter((c) => c.origin === "live")
              .map((c) => c.card.timestamp);
            const seedCount = limitedTagged.length - liveUpdatedAts.length;
            const prov = resolveOriginAndUpdatedAt(liveUpdatedAts, seedCount, seededAt);

            return {
              cards: limitedTagged.map((c) => c.card),
              provenance: makeProvenance(
                "SolaSwarm Live Intelligence Feed + Proof Wall",
                prov.updatedAt,
                "live narrative stream",
                limitedTagged.length,
                taggedCards.length,
                {
                  dataOrigin: prov.dataOrigin,
                  liveCount: prov.liveCount,
                  seedCount: prov.seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getOverview: SwarmEngineShape["getOverview"] = () =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const proofWall = yield* getProofWall();
            const leaderboard = yield* getLeaderboard();
            const swarms = yield* getSwarms();
            const tape = yield* getTape();
            const seededAt = state.seededAt ?? new Date().toISOString();

            const subProvenances = [
              swarms.provenance,
              leaderboard.provenance,
              proofWall.provenance,
              tape.provenance,
            ];
            let liveCount = 0;
            let seedCount = 0;
            const liveUpdatedAts: string[] = [];
            for (const sub of subProvenances) {
              liveCount += sub.liveCount;
              seedCount += sub.seedCount;
              if (sub.liveCount > 0) {
                liveUpdatedAts.push(sub.updatedAt);
              }
            }
            const dataOrigin: ProvenanceOrigin =
              liveCount > 0 && seedCount > 0 ? "mixed" : liveCount > 0 ? "live" : "seed";
            const updatedAt = liveCount > 0 ? maxIso(liveUpdatedAts, seededAt) : seededAt;

            const liveProven = leaderboard.proven
              .filter((w) => w.origin === "live")
              .sort((a, b) => b.skillScore - a.skillScore || b.realizedPnlUsd - a.realizedPnlUsd);
            const seedProven = leaderboard.proven.filter((w) => w.origin !== "live");
            const topWallets = [...liveProven, ...seedProven].slice(0, 10);

            let presets: OverviewResponse["diagnosticPresets"];
            if (liveProven.length >= 2) {
              const liveRejected = leaderboard.rejected.filter((w) => w.origin === "live");
              const liveBotOrRejected =
                liveRejected.find((w) => w.isMarketMakerOrArb) ?? liveRejected[0] ?? null;
              const dynamicPresets: Array<OverviewResponse["diagnosticPresets"][number]> =
                liveProven.slice(0, 2).map((w) => ({
                  address: w.walletAddress,
                  label: w.label ?? `Tier ${w.tier} Live Whale`,
                  note: `Tier ${w.tier} live proven (${w.decidedTokens} decided tokens, PF ${w.profitFactor !== null ? `${w.profitFactor.toFixed(2)}x` : "N/A"})`,
                  tier: w.tier,
                  realizedPnlUsd: w.realizedPnlUsd,
                }));
              if (liveBotOrRejected !== null) {
                dynamicPresets.push({
                  address: liveBotOrRejected.walletAddress,
                  label:
                    liveBotOrRejected.label ??
                    (liveBotOrRejected.isMarketMakerOrArb
                      ? "Rejected Bot/MM Receipt"
                      : "Rejected Live Wallet"),
                  note: liveBotOrRejected.isMarketMakerOrArb
                    ? `Anti-bot rejected (${liveBotOrRejected.leakArchetype.replaceAll("_", " ")})`
                    : `Rejected (${liveBotOrRejected.leakArchetype.replaceAll("_", " ")})`,
                  tier: liveBotOrRejected.tier,
                  realizedPnlUsd: liveBotOrRejected.realizedPnlUsd,
                });
              }
              presets = dynamicPresets;
            } else if (state.diagnosticPresets.length > 0) {
              presets = state.diagnosticPresets;
            } else {
              presets = [
                ...leaderboard.proven.slice(0, 2),
                ...leaderboard.rejected.slice(0, 2),
              ].map((w) => ({
                address: w.walletAddress,
                label: w.label ?? `${w.walletAddress.slice(0, 4)}…${w.walletAddress.slice(-4)}`,
                note: w.proven
                  ? `Tier ${w.tier} proven edge (${w.profitFactor !== null ? `${w.profitFactor.toFixed(2)}x` : "N/A"} PF)`
                  : w.leakArchetype.replaceAll("_", " "),
                tier: w.tier,
                realizedPnlUsd: w.realizedPnlUsd,
              }));
            }

            return {
              pulse: state.pulse,
              funnel: state.funnel,
              activeSwarms: swarms.active.slice(0, 12),
              topWallets,
              proofWallSummary: proofWall.summary,
              recentTape: state.tape.slice(0, 25),
              diagnosticPresets: presets,
              attribution: COINGECKO_ATTRIBUTION,
              disclaimer: SOLASWARM_DISCLAIMER,
              provenance: makeProvenance(
                "SolaSwarm Live Coordinator",
                updatedAt,
                "continuous 4-phase alarm loop",
                swarms.active.length + leaderboard.proven.length,
                state.funnel.scanned,
                {
                  dataOrigin,
                  liveCount,
                  seedCount,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const getTokenDetail: SwarmEngineShape["getTokenDetail"] = (rawMint) =>
          Effect.gen(function* () {
            const mint = rawMint.trim();
            if (!isAddress(mint)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "mint",
                  message: "Invalid Solana token mint address",
                }),
              );
            }

            const cacheKey = `token:v2:${mint}`;
            const cached = yield* persistence.getKv<TokenDetailResponse>(cacheKey);
            if (cached !== null) {
              return cached.value;
            }

            return yield* singleFlight.coalesce(
              cacheKey,
              Effect.gen(function* () {
                const rechecked = yield* persistence.getKv<TokenDetailResponse>(cacheKey);
                if (rechecked !== null) {
                  return rechecked.value;
                }

                const state = yield* Ref.get(stateRef);
                const knownMeta = state.tokenMetaByMint.get(mint);
                const knownRwa = state.rwasByMint.get(mint);
                const knownPool = state.hotPools.find((p) => p.baseTokenMint === mint);

                const [auditRes, multiRes, infoRes, holdersRes] = yield* Effect.all([
                  Effect.result(
                    solanaRpc.auditMints([mint], {
                      curatedRwaMints: CURATED_RWA_ALLOWLIST_MINTS,
                      canonicalSettlementMints: CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
                    }),
                  ),
                  Effect.result(coingecko.getTokensMulti([mint])),
                  Effect.result(coingecko.getTokenInfo(mint)),
                  Effect.result(
                    coingecko.getTokenTopHolders(mint, {
                      holders: 15,
                      includePnlDetails: true,
                    }),
                  ),
                ]);

                // Propagate rate limit if CoinGecko budget/429 triggered on all calls
                if (
                  multiRes._tag === "Failure" &&
                  multiRes.failure._tag === "CoinGeckoRateLimitError" &&
                  infoRes._tag === "Failure" &&
                  infoRes.failure._tag === "CoinGeckoRateLimitError"
                ) {
                  return yield* Effect.fail(mapCoinGeckoError(multiRes.failure));
                }

                const mintAudit =
                  auditRes._tag === "Success"
                    ? (auditRes.success.get(mint) ?? buildFallbackMintAudit(mint))
                    : buildFallbackMintAudit(mint);
                const multiRow =
                  multiRes._tag === "Success" ? (multiRes.success[0] ?? null) : null;
                const tokenInfo = infoRes._tag === "Success" ? infoRes.success : null;
                const topHoldersRaw =
                  holdersRes._tag === "Success" ? holdersRes.success.holders : [];

                const top10PctSum = topHoldersRaw
                  .slice(0, 10)
                  .reduce((acc, h) => acc + (h.percentage ?? 0), 0);
                const top10HolderPct =
                  topHoldersRaw.some((h) => h.percentage !== null) ? top10PctSum : null;

                const multiTopPool =
                  multiRow?.topPoolAddress &&
                  multiRow.topPoolAddress !== mint &&
                  isAddress(multiRow.topPoolAddress)
                    ? multiRow.topPoolAddress
                    : null;
                const activeSwarmForPool =
                  [...state.swarmsByKey.values()].find(
                    (s) =>
                      s.tokenMint === mint &&
                      s.poolAddress !== mint &&
                      isAddress(s.poolAddress),
                  ) ?? null;

                const poolAddress =
                  knownPool?.poolAddress && knownPool.poolAddress !== mint
                    ? knownPool.poolAddress
                    : knownMeta?.poolAddress && knownMeta.poolAddress !== mint
                      ? knownMeta.poolAddress
                      : multiTopPool ?? activeSwarmForPool?.poolAddress ?? null;

                const ohlcvRes =
                  poolAddress !== null && poolAddress !== mint && isAddress(poolAddress)
                    ? yield* Effect.result(
                        coingecko.getPoolOhlcv(poolAddress, "hour", { limit: 96 }),
                      )
                    : null;
                const ohlcv =
                  ohlcvRes && ohlcvRes._tag === "Success" ? ohlcvRes.success : [];

                const symbol =
                  multiRow?.symbol ??
                  tokenInfo?.symbol ??
                  knownRwa?.symbol ??
                  knownMeta?.symbol ??
                  mint.slice(0, 6);
                const name =
                  multiRow?.name ?? tokenInfo?.name ?? knownRwa?.name ?? knownMeta?.name ?? null;
                const totalReserveInUsd =
                  multiRow?.totalReserveInUsd ??
                  knownPool?.reserveInUsd ??
                  knownRwa?.reserveInUsd ??
                  (knownMeta && knownMeta.reserveInUsd > 0 ? knownMeta.reserveInUsd : null);
                const gtScore =
                  multiRow?.gtScore ?? tokenInfo?.gtScore ?? knownRwa?.copyGuard.gtScore ?? null;

                const activeSwarm =
                  [...state.swarmsByKey.values()].find(
                    (s) =>
                      s.tokenMint === mint &&
                      (s.phase === "Watching" || s.phase === "Confirmed"),
                  ) ?? null;

                const mergedImpactBps =
                  knownRwa !== undefined
                    ? knownRwa.roundTripImpactBps
                    : activeSwarm !== null &&
                        (activeSwarm.phase === "Confirmed" || activeSwarm.roundTripImpactBps > 0)
                      ? activeSwarm.roundTripImpactBps
                      : null;
                const mergedRouteDexes =
                  knownRwa !== undefined
                    ? knownRwa.copyGuard.routeDexes
                    : activeSwarm?.dexId
                      ? [activeSwarm.dexId]
                      : [];

                const copyGuard = evaluateCopyGuard({
                  mintAudit,
                  symbol,
                  poolReserveUsd: totalReserveInUsd,
                  roundTripImpactBps: mergedImpactBps,
                  routeDexes: mergedRouteDexes,
                  gtScore,
                  top10HolderPct,
                  tradeSizeUsd: knownRwa !== undefined ? 2000 : 1000,
                });

                const recentSmartTrades = state.tape
                  .filter((t) => t.tokenMint === mint)
                  .slice(0, 20);

                const nowIso = new Date().toISOString();
                const hasLiveUpstream =
                  auditRes._tag === "Success" ||
                  multiRes._tag === "Success" ||
                  infoRes._tag === "Success" ||
                  holdersRes._tag === "Success";
                const seededAt = state.seededAt ?? nowIso;
                const detail: TokenDetailResponse = {
                  mint,
                  symbol,
                  name,
                  poolAddress: poolAddress ?? null,
                  imageUrl: multiRow?.imageUrl ?? tokenInfo?.imageUrl ?? null,
                  coingeckoCoinId: multiRow?.coingeckoCoinId ?? tokenInfo?.coingeckoCoinId ?? null,
                  priceUsd: multiRow?.priceUsd ?? knownRwa?.priceUsd ?? knownMeta?.priceUsd ?? null,
                  fdvUsd: multiRow?.fdvUsd ?? knownPool?.fdvUsd ?? null,
                  marketCapUsd:
                    multiRow?.marketCapUsd ??
                    knownRwa?.marketCapUsd ??
                    knownPool?.marketCapUsd ??
                    null,
                  volume24hUsd:
                    multiRow?.volume24hUsd ??
                    knownRwa?.volume24hUsd ??
                    knownPool?.volume24hUsd ??
                    null,
                  totalReserveInUsd,
                  gtScore,
                  websites: tokenInfo?.websites ?? [],
                  copyGuard,
                  ohlcv,
                  topHolders: topHoldersRaw.slice(0, 15).map((h) => ({
                    rank: h.rank,
                    address: h.address,
                    label: h.label,
                    percentage: h.percentage,
                    valueUsd: h.valueUsd,
                    realizedPnlUsd: h.realizedPnlUsd,
                  })),
                  smartMoneyConcentration: {
                    activeSwarm,
                    recentSmartTrades,
                  },
                  provenance: makeProvenance(
                    "Solana Mint Audit + CoinGecko Onchain Token Analytics",
                    hasLiveUpstream ? nowIso : seededAt,
                    "96h hourly OHLCV + live holders",
                    topHoldersRaw.length,
                    topHoldersRaw.length,
                    {
                      dataOrigin: hasLiveUpstream ? "live" : "seed",
                      liveCount: hasLiveUpstream ? Math.max(1, topHoldersRaw.length) : 0,
                      seedCount: hasLiveUpstream ? 0 : 1,
                      nextRefreshAt: state.nextAlarmAt,
                    },
                  ),
                };

                yield* persistence.setKv(cacheKey, detail, TOKEN_DETAIL_CACHE_TTL_MS);
                return detail;
              }),
            );
          });

        const getTokenOhlcv: SwarmEngineShape["getTokenOhlcv"] = (
          rawMint,
          timeframe,
          rawPoolHint,
        ) =>
          Effect.gen(function* () {
            const mint = rawMint.trim();
            if (!isAddress(mint)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "mint",
                  message: "Invalid Solana token mint address",
                }),
              );
            }

            const tfMap: Record<
              TokenOhlcvTimeframe,
              {
                readonly cgTimeframe: "minute" | "hour" | "day";
                readonly aggregate: number;
                readonly limit: number;
                readonly ttlMs: number;
              }
            > = {
              "1m": { cgTimeframe: "minute", aggregate: 1, limit: 120, ttlMs: 30_000 },
              "5m": { cgTimeframe: "minute", aggregate: 5, limit: 120, ttlMs: 30_000 },
              "15m": { cgTimeframe: "minute", aggregate: 15, limit: 120, ttlMs: 60_000 },
              "1h": { cgTimeframe: "hour", aggregate: 1, limit: 120, ttlMs: 60_000 },
              "4h": { cgTimeframe: "hour", aggregate: 4, limit: 120, ttlMs: 180_000 },
              "1d": { cgTimeframe: "day", aggregate: 1, limit: 120, ttlMs: 300_000 },
            };
            const cfg = tfMap[timeframe];

            const cacheKey = `ohlcv:${mint}:${timeframe}`;
            const cached = yield* persistence.getKv<TokenOhlcvResponse>(cacheKey);
            if (cached !== null) {
              return cached.value;
            }

            return yield* singleFlight.coalesce(
              cacheKey,
              Effect.gen(function* () {
                const rechecked = yield* persistence.getKv<TokenOhlcvResponse>(cacheKey);
                if (rechecked !== null) {
                  return rechecked.value;
                }

                const state = yield* Ref.get(stateRef);
                const knownPool = state.hotPools.find((p) => p.baseTokenMint === mint);
                const knownMeta = state.tokenMetaByMint.get(mint);
                const hintTrimmed = rawPoolHint?.trim() ?? "";
                const validHint =
                  hintTrimmed.length > 0 && hintTrimmed !== mint && isAddress(hintTrimmed)
                    ? hintTrimmed
                    : null;

                let poolAddress: string | null =
                  validHint ??
                  (knownPool?.poolAddress && knownPool.poolAddress !== mint
                    ? knownPool.poolAddress
                    : knownMeta?.poolAddress && knownMeta.poolAddress !== mint
                      ? knownMeta.poolAddress
                      : null);

                if (poolAddress === null) {
                  const multiRes = yield* Effect.result(coingecko.getTokensMulti([mint]));
                  if (multiRes._tag === "Success") {
                    const topPool = multiRes.success[0]?.topPoolAddress ?? null;
                    if (topPool && topPool !== mint && isAddress(topPool)) {
                      poolAddress = topPool;
                    }
                  }
                }

                const ohlcvRes =
                  poolAddress !== null
                    ? yield* Effect.result(
                        coingecko.getPoolOhlcv(poolAddress, cfg.cgTimeframe, {
                          aggregate: cfg.aggregate,
                          limit: cfg.limit,
                        }),
                      )
                    : null;

                const candles =
                  ohlcvRes && ohlcvRes._tag === "Success" ? ohlcvRes.success : [];
                const payload: TokenOhlcvResponse = {
                  mint,
                  poolAddress,
                  timeframe,
                  candles,
                  updatedAt: new Date().toISOString(),
                };

                yield* persistence.setKv(cacheKey, payload, cfg.ttlMs);
                return payload;
              }),
            );
          });

        const getWalletProfile: SwarmEngineShape["getWalletProfile"] = (rawAddress) =>
          Effect.gen(function* () {
            const walletAddress = rawAddress.trim();
            if (!isAddress(walletAddress)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "address",
                  message: "Invalid Solana wallet address",
                }),
              );
            }

            const cacheKey = `wallet:${walletAddress}`;
            const cached = yield* persistence.getKv<WalletProfileResponse>(cacheKey);
            if (cached !== null) {
              return cached.value;
            }

            return yield* singleFlight.coalesce(
              cacheKey,
              Effect.gen(function* () {
                const rechecked = yield* persistence.getKv<WalletProfileResponse>(cacheKey);
                if (rechecked !== null) {
                  return rechecked.value;
                }

                const state = yield* Ref.get(stateRef);
                let knownRow = state.walletsByAddress.get(walletAddress) ?? null;
                if (
                  (knownRow === null || knownRow.origin === "seed") &&
                  persistence.getWalletByAddress
                ) {
                  const directRec = yield* persistence.getWalletByAddress(walletAddress);
                  if (directRec !== null) {
                    const normalized = normalizeWalletRow(directRec.wallet, directRec.origin);
                    knownRow = {
                      ...normalized,
                      scoredAt: normalized.scoredAt ?? directRec.updatedAt,
                    };
                  }
                }

                const [pnlRes, tradesRes, balancesRes, cachedFunder, rpcHeldRes] = yield* Effect.all([
                  knownRow
                    ? Effect.succeed(null)
                    : Effect.result(
                        coingecko.getWalletPnl(walletAddress, {
                          perPage: 300,
                          bucket: "global",
                        }),
                      ),
                  Effect.result(
                    coingecko.getWalletTrades(walletAddress, {
                      includeAnomalous: true,
                      perPage: 40,
                      bucket: "global",
                    }),
                  ),
                  Effect.result(
                    coingecko.getWalletBalances(walletAddress, {
                      perPage: 30,
                      bucket: "global",
                    }),
                  ),
                  persistence.getFunderCache(walletAddress),
                  knownRow
                    ? Effect.succeed(null)
                    : Effect.result(
                        solanaRpc.getWalletTokenAccounts(walletAddress, { maxAttempts: 2 }),
                      ),
                ]);

                if (pnlRes !== null && pnlRes._tag === "Failure") {
                  return yield* Effect.fail(mapCoinGeckoError(pnlRes.failure));
                }

                const tradesPage: OnchainTradesPage =
                  tradesRes._tag === "Success"
                    ? tradesRes.success
                    : { trades: [], nextCursor: null };
                const balances = balancesRes._tag === "Success" ? balancesRes.success : undefined;
                const rpcHeldBalances =
                  rpcHeldRes !== null && rpcHeldRes._tag === "Success" ? rpcHeldRes.success : null;

                const nowIso = new Date().toISOString();
                const funder = cachedFunder;
                const fetchedPnl =
                  pnlRes !== null && pnlRes._tag === "Success" ? pnlRes.success : null;
                let scoreRow: LeaderboardWalletRow;
                if (knownRow) {
                  scoreRow = knownRow;
                } else {
                  if (!fetchedPnl) {
                    return yield* Effect.fail(
                      new SwarmEngineUpstreamError({
                        service: "coingecko",
                        message: "Wallet PnL unavailable",
                      }),
                    );
                  }
                  const knownPrices = new Map<string, number>();
                  for (const [m, meta] of state.tokenMetaByMint.entries()) {
                    if (meta.priceUsd !== null && meta.priceUsd > 0) knownPrices.set(m, meta.priceUsd);
                  }
                  for (const [m, rwa] of state.rwasByMint.entries()) {
                    if (rwa.priceUsd !== null && rwa.priceUsd > 0) knownPrices.set(m, rwa.priceUsd);
                  }
                  const scored = scoreSmartWallet(fetchedPnl, tradesPage, balances, null, {
                    rpcHeldBalances,
                    tokenPricesByMint: knownPrices,
                  });
                  scoreRow = toLeaderboardRow(scored, funder, null, null, "live", nowIso);
                }

                const symbolByMint = new Map<string, string>([
                  [SOL_NATIVE_MINT, "SOL"],
                  [USDC_MINT, "USDC"],
                  ["Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USDT"],
                ]);
                for (const [m, def] of CURATED_RWA_BY_MINT.entries()) {
                  symbolByMint.set(m, def.symbol);
                }
                for (const [m, meta] of state.tokenMetaByMint.entries()) {
                  if (meta.symbol) symbolByMint.set(m, meta.symbol);
                }
                for (const b of balances?.balances ?? []) {
                  if (b.symbol) symbolByMint.set(b.mint, b.symbol);
                }
                for (const stat of fetchedPnl?.tokenStats ?? []) {
                  if (stat.symbol) symbolByMint.set(stat.address, stat.symbol);
                }

                const hasLiveWalletUpstream =
                  tradesRes._tag === "Success" ||
                  balancesRes._tag === "Success" ||
                  fetchedPnl !== null;
                const walletSeedCount = scoreRow.origin === "seed" ? 1 : 0;
                const walletLiveCount = hasLiveWalletUpstream
                  ? Math.max(1, tradesPage.trades.length)
                  : scoreRow.origin === "live"
                    ? 1
                    : 0;
                const walletDataOrigin: ProvenanceOrigin =
                  walletLiveCount > 0 && walletSeedCount > 0
                    ? "mixed"
                    : walletLiveCount > 0
                      ? "live"
                      : "seed";
                const walletUpdatedAt =
                  walletLiveCount > 0 ? nowIso : (state.seededAt ?? nowIso);
                const profile: WalletProfileResponse = {
                  walletAddress,
                  score: scoreRow,
                  funderLineage: {
                    funderAddress: funder?.funderAddress ?? scoreRow.funderAddress,
                    rootFunderAddress: funder?.rootFunderAddress ?? scoreRow.rootFunderAddress,
                    hopChain:
                      funder?.hopChain ??
                      (scoreRow.funderAddress ? [scoreRow.funderAddress] : []),
                    method: funder?.method ?? (scoreRow.funderAddress ? "cached" : "none"),
                    historyTruncated: funder?.historyTruncated ?? false,
                    funderClusterId: scoreRow.funderClusterId,
                  },
                  balances: (balances?.balances ?? []).slice(0, 20).map((b) => ({
                    mint: b.mint,
                    symbol: b.symbol,
                    name: b.name,
                    balanceUi: b.balanceUi,
                    priceUsd: b.priceUsd,
                    valueUsd: b.valueUsd,
                    h24PriceChangePercentage: b.h24PriceChangePercentage,
                  })),
                  recentTrades: tradesPage.trades.slice(0, 30).map((t) => {
                    const tokenMint =
                      t.kind === "buy"
                        ? (t.toTokenAddress ?? t.fromTokenAddress)
                        : (t.fromTokenAddress ?? t.toTokenAddress);
                    return {
                      txHash: t.txHash,
                      blockTimestamp: t.blockTimestamp,
                      kind: t.kind,
                      tokenMint,
                      tokenSymbol: tokenMint ? (symbolByMint.get(tokenMint) ?? null) : null,
                      poolDex: t.poolDex,
                      volumeInUsd: Math.round(t.volumeInUsd * 100) / 100,
                      isAnomalous: t.isAnomalous,
                    };
                  }),
                  provenance: makeProvenance(
                    "CoinGecko Onchain Wallet Analytics + Solana Funder Lineage",
                    walletUpdatedAt,
                    "30d execution window",
                    tradesPage.trades.length,
                    tradesPage.trades.length,
                    {
                      dataOrigin: walletDataOrigin,
                      liveCount: walletLiveCount,
                      seedCount: walletSeedCount,
                      nextRefreshAt: state.nextAlarmAt,
                    },
                  ),
                };

                yield* persistence.setKv(cacheKey, profile, WALLET_PROFILE_CACHE_TTL_MS);
                return profile;
              }),
            );
          });

        const getPortfolio: SwarmEngineShape["getPortfolio"] = (rawAddress) =>
          Effect.gen(function* () {
            const walletAddress = rawAddress.trim();
            if (!isAddress(walletAddress)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "address",
                  message: "Invalid Solana wallet address",
                }),
              );
            }

            const cacheKey = `portfolio:${walletAddress}`;
            const cached = yield* persistence.getKv<PortfolioResponse>(cacheKey);
            if (cached !== null) {
              return cached.value;
            }

            return yield* singleFlight.coalesce(
              cacheKey,
              Effect.gen(function* () {
                const rechecked = yield* persistence.getKv<PortfolioResponse>(cacheKey);
                if (rechecked !== null) {
                  return rechecked.value;
                }

                const state = yield* Ref.get(stateRef);
                const [solBalanceRes, tokenAccountsRes, cgBalancesRes] = yield* Effect.all(
                  [
                    Effect.result(solanaRpc.getSolBalance(walletAddress)),
                    Effect.result(
                      solanaRpc.getWalletTokenAccounts(walletAddress, { maxAttempts: 2 }),
                    ),
                    Effect.result(
                      coingecko.getWalletBalances(walletAddress, {
                        perPage: 40,
                        bucket: "global",
                      }),
                    ),
                  ],
                  { concurrency: "unbounded" },
                );

                if (
                  solBalanceRes._tag === "Failure" &&
                  tokenAccountsRes._tag === "Failure" &&
                  cgBalancesRes._tag === "Failure"
                ) {
                  return yield* Effect.fail(mapSolanaError(solBalanceRes.failure));
                }

                const cgBalances =
                  cgBalancesRes._tag === "Success" ? cgBalancesRes.success : null;
                const cgByMint = new Map<string, WalletBalanceRow>();
                for (const row of cgBalances?.balances ?? []) {
                  const existing = cgByMint.get(row.mint);
                  if (!existing || (row.valueUsd ?? 0) > (existing.valueUsd ?? 0)) {
                    cgByMint.set(row.mint, row);
                  }
                }

                const cgSol = cgByMint.get(SOL_NATIVE_MINT);
                const solLamports =
                  solBalanceRes._tag === "Success"
                    ? solBalanceRes.success.lamports
                    : cgSol !== undefined
                      ? BigInt(Math.max(0, Math.round(cgSol.balanceUi * 1_000_000_000)))
                      : 0n;
                const solBalance =
                  solBalanceRes._tag === "Success"
                    ? solBalanceRes.success.sol
                    : (cgSol?.balanceUi ?? 0);
                const solPriceUsd =
                  cgSol?.priceUsd ??
                  (state.pulse.solPriceUsd !== null && state.pulse.solPriceUsd > 0
                    ? state.pulse.solPriceUsd
                    : null);
                const solValueUsd =
                  solPriceUsd !== null
                    ? roundUsd2(solBalance * solPriceUsd)
                    : cgSol?.valueUsd !== undefined && cgSol.valueUsd !== null
                      ? roundUsd2(cgSol.valueUsd)
                      : null;

                interface RawPortfolioToken {
                  readonly mint: string;
                  readonly tokenProgramLabel: "SPL" | "Token-2022";
                  readonly decimals: number;
                  readonly balanceRaw: string;
                  readonly balanceUi: number;
                  readonly frozen: boolean;
                  readonly rawSynthesizedFromUi: boolean;
                }

                const rawTokens: RawPortfolioToken[] = [];
                if (tokenAccountsRes._tag === "Success") {
                  for (const acct of tokenAccountsRes.success) {
                    if (BigInt(acct.amountRaw) <= 0n) continue;
                    rawTokens.push({
                      mint: acct.mint,
                      tokenProgramLabel: acct.tokenProgramLabel,
                      decimals: acct.decimals,
                      balanceRaw: acct.amountRaw,
                      balanceUi: acct.uiAmount,
                      frozen: acct.frozen,
                      rawSynthesizedFromUi: false,
                    });
                  }
                } else if (cgBalances !== null) {
                  for (const b of cgBalances.balances) {
                    if (b.isNative || b.mint === SOL_NATIVE_MINT || b.balanceUi <= 0) continue;
                    const decimals =
                      b.decimals !== null &&
                      Number.isInteger(b.decimals) &&
                      b.decimals >= 0 &&
                      b.decimals <= 18
                        ? b.decimals
                        : 6;
                    const trimmedRaw = b.balanceRaw?.trim();
                    const hasValidRaw =
                      trimmedRaw !== undefined &&
                      /^\d+$/.test(trimmedRaw) &&
                      BigInt(trimmedRaw) > 0n;
                    const balanceRaw = hasValidRaw
                      ? trimmedRaw
                      : BigInt(Math.max(1, Math.round(b.balanceUi * 10 ** decimals))).toString();
                    rawTokens.push({
                      mint: b.mint,
                      tokenProgramLabel: "SPL",
                      decimals,
                      balanceRaw,
                      balanceUi: b.balanceUi,
                      frozen: false,
                      rawSynthesizedFromUi: !hasValidRaw,
                    });
                  }
                }

                const enrichedDrafts = rawTokens.map((t) => {
                  const cg = cgByMint.get(t.mint);
                  const rwaDef = CURATED_RWA_BY_MINT.get(t.mint);
                  const canonicalDef = CANONICAL_SETTLEMENT_BY_MINT.get(t.mint);
                  const rwaMeta = state.rwasByMint.get(t.mint);
                  const tokenMeta = state.tokenMetaByMint.get(t.mint);

                  const symbol =
                    t.mint === USDC_MINT
                      ? "USDC"
                      : t.mint === SOL_NATIVE_MINT
                        ? "SOL"
                        : (cg?.symbol ??
                          canonicalDef?.symbol ??
                          rwaDef?.symbol ??
                          rwaMeta?.symbol ??
                          tokenMeta?.symbol ??
                          t.mint.slice(0, 6));
                  const name =
                    t.mint === USDC_MINT
                      ? (cg?.name ?? "USD Coin")
                      : t.mint === SOL_NATIVE_MINT
                        ? (cg?.name ?? "Wrapped SOL")
                        : (cg?.name ??
                          canonicalDef?.name ??
                          rwaDef?.name ??
                          rwaMeta?.name ??
                          tokenMeta?.name ??
                          null);
                  const priceUsd =
                    cg?.priceUsd ??
                    rwaMeta?.priceUsd ??
                    tokenMeta?.priceUsd ??
                    (t.mint === USDC_MINT
                      ? 1
                      : t.mint === SOL_NATIVE_MINT
                        ? solPriceUsd
                        : null);
                  const valueUsd =
                    priceUsd !== null
                      ? roundUsd2(t.balanceUi * priceUsd)
                      : cg?.valueUsd !== undefined && cg.valueUsd !== null
                        ? roundUsd2(cg.valueUsd)
                        : null;
                  const h24PriceChangePercentage =
                    cg?.h24PriceChangePercentage ?? rwaMeta?.priceChangePct24h ?? null;

                  return {
                    token: t,
                    rwaMeta,
                    tokenMeta,
                    symbol,
                    name,
                    priceUsd,
                    valueUsd,
                    h24PriceChangePercentage,
                  };
                });

                const topMints = [...enrichedDrafts]
                  .filter(
                    (d) =>
                      d.token.mint !== SOL_NATIVE_MINT &&
                      d.token.mint !== USDC_MINT &&
                      isAddress(d.token.mint),
                  )
                  .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
                  .map((d) => d.token.mint)
                  .filter((mint, idx, arr) => arr.indexOf(mint) === idx)
                  .slice(0, 15);

                let auditMap = new Map<string, MintAudit>();
                if (topMints.length > 0) {
                  const auditRes = yield* Effect.result(
                    solanaRpc.auditMints(topMints, {
                      curatedRwaMints: CURATED_RWA_ALLOWLIST_MINTS,
                      canonicalSettlementMints: CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
                      isolateErrors: true,
                      maxAttempts: 2,
                    }),
                  );
                  if (auditRes._tag === "Success") {
                    auditMap = auditRes.success;
                  }
                }

                const swarmImpactByMint = new Map<string, number>();
                for (const sw of state.swarmsByKey.values()) {
                  if (sw.roundTripImpactBps > 0 && !swarmImpactByMint.has(sw.tokenMint)) {
                    swarmImpactByMint.set(sw.tokenMint, sw.roundTripImpactBps);
                  }
                }

                const holdings: PortfolioHoldingRow[] = [];

                if (solLamports > 0n) {
                  holdings.push({
                    mint: SOL_NATIVE_MINT,
                    symbol: "SOL",
                    name: "Solana",
                    tokenProgramLabel: "Native",
                    decimals: 9,
                    balanceRaw: solLamports.toString(),
                    balanceUi: solBalance,
                    priceUsd: solPriceUsd,
                    valueUsd: solValueUsd,
                    h24PriceChangePercentage:
                      cgSol?.h24PriceChangePercentage ?? state.pulse.sol24hChangePct,
                    frozen: false,
                    copyGuardVerdict: "SAFE",
                    transferFeeBps: 0,
                    scaledUiMultiplier: null,
                    defaultAccountStateFrozen: false,
                    blockingToken2022Flags: 0,
                    sellBlocked: false,
                    canQuickSell: false,
                    isSettlementAsset: true,
                  });
                }

                for (const draft of enrichedDrafts) {
                  const { token, rwaMeta, tokenMeta } = draft;
                  const isSettlementAsset =
                    token.mint === SOL_NATIVE_MINT || token.mint === USDC_MINT;
                  const mintAudit = auditMap.get(token.mint);

                  const tokenProgramLabel: "SPL" | "Token-2022" =
                    mintAudit?.tokenProgramLabel ?? token.tokenProgramLabel;
                  const transferFeeBps =
                    mintAudit?.transferFeeBps ?? rwaMeta?.copyGuard.transferFeeBps ?? 0;
                  const scaledUiMultiplier =
                    mintAudit?.scaledUiMultiplier ?? rwaMeta?.copyGuard.scaledUiMultiplier ?? null;
                  const defaultAccountStateFrozen =
                    mintAudit?.defaultAccountStateFrozen ??
                    rwaMeta?.copyGuard.defaultAccountStateFrozen ??
                    false;
                  const blockingToken2022Flags =
                    mintAudit?.blockingToken2022Flags ??
                    rwaMeta?.copyGuard.blockingToken2022Flags ??
                    0;

                  const effectiveDecimals = mintAudit?.decimals ?? token.decimals;
                  // When falling back to CoinGecko balanceUi without balanceRaw, recover raw base units using on-chain decimals and ScaledUiAmount multiplier
                  const effectiveMultiplier =
                    scaledUiMultiplier !== null &&
                    Number.isFinite(scaledUiMultiplier) &&
                    scaledUiMultiplier > 0
                      ? scaledUiMultiplier
                      : 1;
                  const needsResynthesis =
                    token.rawSynthesizedFromUi &&
                    (effectiveMultiplier !== 1 || effectiveDecimals !== token.decimals);
                  let effectiveBalanceRaw = token.balanceRaw;
                  if (needsResynthesis) {
                    const scaledUnits =
                      (token.balanceUi / effectiveMultiplier) * 10 ** effectiveDecimals;
                    if (Number.isFinite(scaledUnits) && scaledUnits > 0) {
                      effectiveBalanceRaw = BigInt(Math.max(1, Math.round(scaledUnits))).toString();
                    }
                  }

                  let copyGuardVerdict: CopyGuardVerdict;
                  let sellBlocked = token.frozen || computeSellBlockedFromFlags(blockingToken2022Flags);
                  if (isSettlementAsset) {
                    copyGuardVerdict = "SAFE";
                    sellBlocked = false;
                  } else if (mintAudit !== undefined) {
                    const knownPoolReserveUsd =
                      rwaMeta?.reserveInUsd ??
                      (tokenMeta && tokenMeta.reserveInUsd > 0 ? tokenMeta.reserveInUsd : null);
                    const knownRoundTripImpactBps =
                      rwaMeta?.roundTripImpactBps ?? swarmImpactByMint.get(token.mint) ?? null;
                    const assessment = evaluateCopyGuard({
                      mintAudit,
                      symbol: draft.symbol,
                      poolReserveUsd: knownPoolReserveUsd,
                      roundTripImpactBps: knownRoundTripImpactBps,
                      routeDexes: rwaMeta?.copyGuard.routeDexes ?? [],
                      gtScore: rwaMeta?.copyGuard.gtScore ?? tokenMeta?.gtScore ?? null,
                      top10HolderPct: rwaMeta?.copyGuard.top10HolderPct ?? null,
                      tradeSizeUsd: Math.max(10, draft.valueUsd ?? 1000),
                    });
                    sellBlocked = token.frozen || assessment.sellBlocked;
                    if (token.frozen) {
                      copyGuardVerdict = "BLOCKED";
                    } else if (
                      assessment.verdict === "SAFE" &&
                      mintAudit.transferFeeBps > 0
                    ) {
                      copyGuardVerdict = "CAUTION";
                    } else {
                      copyGuardVerdict = assessment.verdict;
                    }
                  } else if (token.frozen || blockingToken2022Flags > 0) {
                    copyGuardVerdict = "BLOCKED";
                  } else if (rwaMeta !== undefined) {
                    copyGuardVerdict = rwaMeta.copyGuard.verdict;
                    sellBlocked = token.frozen || rwaMeta.copyGuard.sellBlocked;
                  } else if (tokenProgramLabel === "Token-2022") {
                    copyGuardVerdict = "CAUTION";
                  } else {
                    copyGuardVerdict = "UNMEASURED";
                  }

                  const canQuickSell =
                    !isSettlementAsset &&
                    !token.frozen &&
                    !sellBlocked &&
                    BigInt(effectiveBalanceRaw) > 0n;

                  holdings.push({
                    mint: token.mint,
                    symbol: draft.symbol,
                    name: draft.name,
                    tokenProgramLabel,
                    decimals: effectiveDecimals,
                    balanceRaw: effectiveBalanceRaw,
                    balanceUi: token.balanceUi,
                    priceUsd: draft.priceUsd,
                    valueUsd: draft.valueUsd,
                    h24PriceChangePercentage: draft.h24PriceChangePercentage,
                    frozen: token.frozen,
                    copyGuardVerdict,
                    transferFeeBps,
                    scaledUiMultiplier,
                    defaultAccountStateFrozen,
                    blockingToken2022Flags,
                    sellBlocked,
                    canQuickSell,
                    isSettlementAsset,
                  });
                }

                const allUnvalued = holdings.every(
                  (h) => h.valueUsd === null || h.valueUsd <= 0,
                );
                holdings.sort((a, b) => {
                  if (allUnvalued) {
                    if (a.tokenProgramLabel === "Native" && b.tokenProgramLabel !== "Native") {
                      return -1;
                    }
                    if (b.tokenProgramLabel === "Native" && a.tokenProgramLabel !== "Native") {
                      return 1;
                    }
                  }
                  const va = a.valueUsd ?? -1;
                  const vb = b.valueUsd ?? -1;
                  if (vb !== va) return vb - va;
                  if (a.tokenProgramLabel === "Native" && b.tokenProgramLabel !== "Native") {
                    return -1;
                  }
                  if (b.tokenProgramLabel === "Native" && a.tokenProgramLabel !== "Native") {
                    return 1;
                  }
                  return b.balanceUi - a.balanceUi;
                });

                let totalValueUsd = 0;
                let token2022Count = 0;
                let safeCount = 0;
                let cautionCount = 0;
                let unmeasuredCount = 0;
                let blockedCount = 0;
                for (const h of holdings) {
                  if (h.valueUsd !== null && Number.isFinite(h.valueUsd)) {
                    totalValueUsd += h.valueUsd;
                  }
                  if (h.tokenProgramLabel === "Token-2022") token2022Count += 1;
                  if (h.copyGuardVerdict === "SAFE") safeCount += 1;
                  else if (h.copyGuardVerdict === "CAUTION") cautionCount += 1;
                  else if (h.copyGuardVerdict === "UNMEASURED") unmeasuredCount += 1;
                  else blockedCount += 1;
                }

                const nowMs = Date.now();
                const nowIso = new Date(nowMs).toISOString();
                const response: PortfolioResponse = {
                  walletAddress,
                  solBalance,
                  solValueUsd,
                  totalValueUsd: roundUsd2(totalValueUsd),
                  holdingsCount: holdings.length,
                  token2022Count,
                  safeCount,
                  cautionCount,
                  unmeasuredCount,
                  blockedCount,
                  holdings,
                  provenance: makeProvenance(
                    "Solana Mainnet RPC (SPL + Token-2022) + CoinGecko API",
                    nowIso,
                    "30s live portfolio cache",
                    holdings.length,
                    holdings.length,
                    {
                      dataOrigin: "live",
                      liveCount: Math.max(1, holdings.length),
                      seedCount: 0,
                      nextRefreshAt: new Date(nowMs + PORTFOLIO_CACHE_TTL_MS).toISOString(),
                    },
                  ),
                  disclaimer: SOLASWARM_DISCLAIMER,
                };

                yield* persistence.setKv(cacheKey, response, PORTFOLIO_CACHE_TTL_MS);
                return response;
              }),
            );
          });

        const diagnoseWallet: SwarmEngineShape["diagnoseWallet"] = (rawAddress) =>
          Effect.gen(function* () {
            const walletAddress = rawAddress.trim();
            if (!isAddress(walletAddress)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "address",
                  message: "Invalid Solana wallet address",
                }),
              );
            }

            const cacheKey = `diagnose:${walletAddress}`;
            const cached = yield* persistence.getKv<DiagnosticResponse>(cacheKey);
            if (cached !== null) {
              return { ...cached.value, cached: true };
            }

            return yield* singleFlight.coalesce(
              cacheKey,
              Effect.gen(function* () {
                const rechecked = yield* persistence.getKv<DiagnosticResponse>(cacheKey);
                if (rechecked !== null) {
                  return { ...rechecked.value, cached: true };
                }

                const pnl = yield* coingecko
                  .getWalletPnl(walletAddress, {
                    perPage: 300,
                    bucket: "diagnose",
                  })
                  .pipe(Effect.mapError(mapCoinGeckoError));

                const tradesRes = yield* Effect.result(
                  coingecko.getWalletTrades(walletAddress, {
                    includeAnomalous: true,
                    perPage: 100,
                    bucket: "diagnose",
                  }),
                );
                if (
                  tradesRes._tag === "Failure" &&
                  tradesRes.failure._tag === "CoinGeckoRateLimitError"
                ) {
                  return yield* Effect.fail(mapCoinGeckoError(tradesRes.failure));
                }
                const tradesPage: OnchainTradesPage =
                  tradesRes._tag === "Success"
                    ? tradesRes.success
                    : { trades: [], nextCursor: null };

                const [balancesRes, rpcHeldRes] = yield* Effect.all(
                  [
                    Effect.result(
                      coingecko.getWalletBalances(walletAddress, {
                        perPage: 50,
                        bucket: "diagnose",
                      }),
                    ),
                    Effect.result(
                      solanaRpc.getWalletTokenAccounts(walletAddress, { maxAttempts: 2 }),
                    ),
                  ],
                  { concurrency: "unbounded" },
                );
                if (
                  balancesRes._tag === "Failure" &&
                  balancesRes.failure._tag === "CoinGeckoRateLimitError"
                ) {
                  return yield* Effect.fail(mapCoinGeckoError(balancesRes.failure));
                }
                const balances =
                  balancesRes._tag === "Success" ? balancesRes.success : undefined;
                const rpcHeldBalances =
                  rpcHeldRes._tag === "Success" ? rpcHeldRes.success : null;

                let funder = yield* persistence.getFunderCache(walletAddress);
                if (funder === null) {
                  const funderRes = yield* Effect.result(
                    solanaRpc.findFirstSolFunder(walletAddress, {
                      maxPages: 1,
                      pageLimit: 250,
                      maxDepth: 1,
                      cexAddresses: KNOWN_SOLANA_CEX_ADDRESSES,
                    }),
                  );
                  if (funderRes._tag === "Success") {
                    funder = funderRes.success;
                    yield* persistence.setFunderCache(funder);
                  }
                }

                const state = yield* Ref.get(stateRef);
                let existing = state.walletsByAddress.get(walletAddress);
                if (
                  (existing === undefined || existing.origin === "seed") &&
                  persistence.getWalletByAddress
                ) {
                  const directRec = yield* persistence.getWalletByAddress(walletAddress);
                  if (directRec !== null) {
                    const normalized = normalizeWalletRow(directRec.wallet, directRec.origin);
                    existing = {
                      ...normalized,
                      scoredAt: normalized.scoredAt ?? directRec.updatedAt,
                    };
                  }
                }
                const knownPrices = new Map<string, number>();
                for (const [m, meta] of state.tokenMetaByMint.entries()) {
                  if (meta.priceUsd !== null && meta.priceUsd > 0) knownPrices.set(m, meta.priceUsd);
                }
                for (const [m, rwa] of state.rwasByMint.entries()) {
                  if (rwa.priceUsd !== null && rwa.priceUsd > 0) knownPrices.set(m, rwa.priceUsd);
                }
                const scored = scoreSmartWallet(
                  pnl,
                  tradesPage,
                  balances,
                  existing?.label ?? null,
                  {
                    rpcHeldBalances,
                    tokenPricesByMint: knownPrices,
                  },
                );
                const nowIso = new Date().toISOString();
                const scoreRow = toLeaderboardRow(
                  scored,
                  funder,
                  existing?.label ?? null,
                  existing?.sourceTokenSymbol ?? null,
                  "live",
                  nowIso,
                );

                let clusteredScoreRow: LeaderboardWalletRow = scoreRow;
                if (funder !== null) {
                  const funderInputs: FirstFunderResult[] = [];
                  const knownLabels = new Map<string, string | null>();
                  for (const w of state.walletsByAddress.values()) {
                    if (w.walletAddress === walletAddress) continue;
                    knownLabels.set(w.walletAddress, w.label);
                    if (w.funderAddress !== null || w.rootFunderAddress !== null) {
                      funderInputs.push({
                        walletAddress: w.walletAddress,
                        funderAddress: w.funderAddress,
                        rootFunderAddress: w.rootFunderAddress,
                        hopChain: w.funderAddress ? [w.funderAddress] : [],
                        fundingSignature: null,
                        fundingBlockTime: null,
                        fundingLamports: null,
                        historyTruncated: false,
                        signaturesScanned: 0,
                        method: "system_instruction",
                      });
                    }
                  }
                  knownLabels.set(walletAddress, existing?.label ?? null);
                  funderInputs.push(funder);
                  const clusterSummary = clusterWalletsByFunder(funderInputs, knownLabels);
                  const assignment = clusterSummary.assignments.find(
                    (a) => a.walletAddress === walletAddress,
                  );
                  if (assignment) {
                    clusteredScoreRow = {
                      ...scoreRow,
                      funderClusterId: assignment.funderClusterId,
                    };
                  }
                }

                const requireLiveDiagnoseCohort = hasLiveWalletCohort(state);
                const provenCohort = [...state.walletsByAddress.values()].filter(
                  (w) => isWalletEligibleForLiveSignals(w, requireLiveDiagnoseCohort) && w.proven,
                );

                // Strictly read-only diagnostic isolation: NEVER mutate wallets, stateRef, or token flows
                const diagnostic = buildWalletDiagnostic({
                  walletAddress,
                  cached: false,
                  diagnosedAt: nowIso,
                  scoreRow: clusteredScoreRow,
                  pnl,
                  tradesPage,
                  balances,
                  provenCohort,
                  provenance: makeProvenance(
                    "CoinGecko Onchain Wallet PnL + Trades + Balances + Solana RPC Funder Lineage",
                    nowIso,
                    "live wallet diagnostic (10m cache)",
                    pnl.tokenStats.length,
                    pnl.totalTokens,
                    {
                      dataOrigin: "live",
                      liveCount: Math.max(1, pnl.tokenStats.length),
                      seedCount: 0,
                      nextRefreshAt: state.nextAlarmAt,
                    },
                  ),
                });

                // Cache in kv_snapshots ONLY when getWalletTrades succeeded (never cache degraded diagnostics)
                if (tradesRes._tag === "Success") {
                  yield* persistence.setKv(cacheKey, diagnostic, DIAGNOSE_CACHE_TTL_MS);
                }
                return diagnostic;
              }),
            );
          });

        const resolveLiveSolPriceUsd = (
          state: EngineState,
        ): Effect.Effect<number, SwarmEngineError> =>
          Effect.gen(function* () {
            if (
              state.pulse.solPriceUsd !== null &&
              Number.isFinite(state.pulse.solPriceUsd) &&
              state.pulse.solPriceUsd > 0
            ) {
              return state.pulse.solPriceUsd;
            }
            const solQuoteRes = yield* Effect.result(
              jupiter.quote({
                inputMint: SOL_NATIVE_MINT,
                outputMint: USDC_MINT,
                amountRaw: "1000000000",
                slippageBps: 50,
              }),
            );
            if (solQuoteRes._tag === "Success") {
              const quotedPrice = Number(solQuoteRes.success.outAmount) / 1_000_000;
              if (Number.isFinite(quotedPrice) && quotedPrice > 0) {
                return quotedPrice;
              }
            }
            return yield* Effect.fail(
              new SwarmEngineUpstreamError({
                service: "jupiter",
                status: 503,
                message: "Live SOL/USD price unavailable from state and Jupiter quote",
              }),
            );
          });

        const probeDepthClip10k = (
          tokenMint: string,
          tradeSizeUsd: number,
          rtQuote: JupiterRoundTripImpactResult | null,
          poolReserveUsd: number | null,
          slippageBps: number,
        ): Effect.Effect<{
          readonly depthClip10kImpactBps: number | null;
          readonly depthClip10kNoRoute: boolean;
        }> =>
          Effect.gen(function* () {
            if (
              poolReserveUsd !== null ||
              rtQuote === null ||
              rtQuote.roundTripImpactBps > maxRoundTripImpactBps ||
              CANONICAL_SETTLEMENT_ALLOWLIST_MINTS.has(tokenMint) ||
              CURATED_RWA_ALLOWLIST_MINTS.has(tokenMint)
            ) {
              return { depthClip10kImpactBps: null, depthClip10kNoRoute: false };
            }
            if (tradeSizeUsd >= 10_000) {
              return {
                depthClip10kImpactBps: rtQuote.roundTripImpactBps,
                depthClip10kNoRoute: false,
              };
            }
            const probeRes = yield* Effect.result(
              jupiter.quoteRoundTripImpact({
                tokenMint,
                usdcAmountUsd: 10_000,
                inputMint: USDC_MINT,
                slippageBps,
                maxRetries: 1,
              }),
            );
            if (probeRes._tag === "Success") {
              return {
                depthClip10kImpactBps: probeRes.success.roundTripImpactBps,
                depthClip10kNoRoute: false,
              };
            }
            if (probeRes.failure._tag === "JupiterNoRoutesError") {
              return { depthClip10kImpactBps: null, depthClip10kNoRoute: true };
            }
            return { depthClip10kImpactBps: null, depthClip10kNoRoute: false };
          });

        const simulateCopyGuard: SwarmEngineShape["simulateCopyGuard"] = (req) =>
          Effect.gen(function* () {
            const tokenMint = req.tokenMint.trim();
            if (!isAddress(tokenMint)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "tokenMint",
                  message: "Invalid Solana tokenMint address",
                }),
              );
            }

            const inputMint = (req.inputMint ?? USDC_MINT).trim();
            if (!isAddress(inputMint)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "inputMint",
                  message: "Invalid Solana inputMint address",
                }),
              );
            }
            if (inputMint !== USDC_MINT && inputMint !== SOL_NATIVE_MINT) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "inputMint",
                  message: "Unsupported inputMint. Only USDC and native SOL are supported.",
                }),
              );
            }
            if (tokenMint === inputMint) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "tokenMint",
                  message: "tokenMint and inputMint must be different mints.",
                }),
              );
            }

            const side: CopyGuardTradeSide = req.side ?? "buy";
            if (side !== "buy" && side !== "sell") {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "side",
                  message: "side must be buy or sell.",
                }),
              );
            }

            let tokenAmountRaw: string | undefined;
            if (req.tokenAmountRaw !== undefined) {
              const trimmedAmt = req.tokenAmountRaw.trim();
              if (!/^\d+$/.test(trimmedAmt) || BigInt(trimmedAmt) <= 0n) {
                return yield* Effect.fail(
                  new SwarmEngineBadRequestError({
                    field: "tokenAmountRaw",
                    message: "tokenAmountRaw must be a positive integer string.",
                  }),
                );
              }
              tokenAmountRaw = trimmedAmt;
            }

            const minAmountUsd = side === "sell" && tokenAmountRaw !== undefined ? 1 : 10;
            if (
              !Number.isFinite(req.amountUsd) ||
              req.amountUsd < minAmountUsd ||
              req.amountUsd > 100_000
            ) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "amountUsd",
                  message: `amountUsd must be a finite number between ${minAmountUsd} and 100000`,
                }),
              );
            }

            const rawUserKey = req.userPublicKey?.trim();
            const userPublicKey =
              rawUserKey !== undefined && rawUserKey.length > 0 ? rawUserKey : undefined;
            if (userPublicKey !== undefined && !isAddress(userPublicKey)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "userPublicKey",
                  message: "Invalid Solana userPublicKey address",
                }),
              );
            }

            const slippageBps = Math.min(
              2500,
              Math.max(1, Math.trunc(req.slippageBps ?? 100)),
            );

            const rawFeeAccount =
              inputMint === USDC_MINT
                ? cfg.swapFeeAccountUsdc
                : inputMint === SOL_NATIVE_MINT
                  ? cfg.swapFeeAccountSol
                  : undefined;
            const trimmedFeeAccount = rawFeeAccount?.trim();
            const configuredFeeAccount =
              trimmedFeeAccount !== undefined &&
              trimmedFeeAccount.length > 0 &&
              isAddress(trimmedFeeAccount)
                ? trimmedFeeAccount
                : undefined;

            let feeAccount: string | undefined;
            let feeAccountMatched = false;
            let effectiveFeeBps = 0;
            if ((cfg.swapPlatformFeeBps ?? 0) > 0 && configuredFeeAccount !== undefined) {
              const feeCheck = yield* solanaRpc.validateFeeAccount(
                configuredFeeAccount,
                inputMint,
              );
              if (feeCheck.valid) {
                if (
                  inputMint === SOL_NATIVE_MINT &&
                  userPublicKey !== undefined &&
                  feeCheck.owner === userPublicKey
                ) {
                  return yield* Effect.fail(
                    new SwarmEngineBadRequestError({
                      field: "userPublicKey",
                      message:
                        "Fee account owner cannot match userPublicKey on native SOL swaps.",
                    }),
                  );
                }
                feeAccount = configuredFeeAccount;
                feeAccountMatched = true;
                effectiveFeeBps = Math.min(
                  maxPlatformFeeBps,
                  Math.trunc(cfg.swapPlatformFeeBps!),
                );
              }
            }

            const auditMap = yield* solanaRpc
              .auditMints([tokenMint], {
                curatedRwaMints: CURATED_RWA_ALLOWLIST_MINTS,
                canonicalSettlementMints: CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
              })
              .pipe(Effect.mapError(mapSolanaError));
            const mintAudit = auditMap.get(tokenMint);
            if (!mintAudit) {
              return yield* Effect.fail(
                new SwarmEngineUpstreamError({
                  service: "solana-rpc",
                  status: 404,
                  message: `Mint account audit unavailable for ${tokenMint}`,
                }),
              );
            }

            const top10HolderPct = yield* solanaRpc.getTop10HolderPct(
              tokenMint,
              mintAudit.supplyRaw,
            );

            const state = yield* Ref.get(stateRef);
            const rtProbeUsd = Math.max(10, req.amountUsd);
            let inputAmountRaw: string;
            if (inputMint === SOL_NATIVE_MINT) {
              const solPriceUsd = yield* resolveLiveSolPriceUsd(state);
              inputAmountRaw = String(
                Math.max(1, Math.round((rtProbeUsd / solPriceUsd) * 1_000_000_000)),
              );
            } else {
              inputAmountRaw = String(Math.round(rtProbeUsd * 1_000_000));
            }

            const hardSellBlocked = computeSellBlockedFromFlags(mintAudit.blockingToken2022Flags);
            const isExactRawSell = side === "sell" && tokenAmountRaw !== undefined;

            // Decoupled exact-raw sell: quote actual raw sell size FIRST so impact is evaluated honestly
            let exactSellQuote: JupiterQuoteResponse | null = null;
            let sellPriceImpactBps: number | null = null;
            if (side === "sell" && tokenAmountRaw !== undefined && !hardSellBlocked) {
              const exactSellRes = yield* Effect.result(
                jupiter.quote({
                  inputMint: tokenMint,
                  outputMint: inputMint,
                  amountRaw: tokenAmountRaw,
                  slippageBps,
                  bypassCache: true,
                  ...(effectiveFeeBps > 0 ? { platformFeeBps: effectiveFeeBps } : {}),
                }),
              );
              if (exactSellRes._tag === "Success") {
                exactSellQuote = exactSellRes.success;
                const rawImpact = parseOptionalFiniteNumber(exactSellQuote.priceImpactPct);
                sellPriceImpactBps =
                  rawImpact !== null ? Math.round(Math.abs(rawImpact) * 10_000) : null;
              } else if (
                exactSellRes.failure._tag === "JupiterRateLimitError" ||
                exactSellRes.failure._tag === "JupiterRequestError"
              ) {
                return yield* Effect.fail(mapJupiterError(exactSellRes.failure));
              }
            }

            const quoteRes = yield* Effect.result(
              jupiter.quoteRoundTripImpact({
                tokenMint,
                usdcAmountUsd: rtProbeUsd,
                inputMint,
                inputAmountRaw,
                slippageBps,
                ...(userPublicKey !== undefined && effectiveFeeBps === 0 && !isExactRawSell
                  ? { bypassCache: true }
                  : {}),
              }),
            );

            let rtQuote: JupiterRoundTripImpactResult | null = null;
            if (quoteRes._tag === "Success") {
              rtQuote = quoteRes.success;
            } else if (quoteRes.failure._tag === "JupiterRateLimitError") {
              return yield* Effect.fail(mapJupiterError(quoteRes.failure));
            } else if (quoteRes.failure._tag === "JupiterRequestError") {
              return yield* Effect.fail(mapJupiterError(quoteRes.failure));
            }

            const rwaMeta = state.rwasByMint.get(tokenMint);
            const tokenMeta = state.tokenMetaByMint.get(tokenMint);
            const rwaDef = CURATED_RWA_BY_MINT.get(tokenMint);
            const canonicalDef = CANONICAL_SETTLEMENT_BY_MINT.get(tokenMint);
            const poolReserveUsd =
              rwaMeta?.reserveInUsd ??
              (tokenMeta && tokenMeta.reserveInUsd > 0 ? tokenMeta.reserveInUsd : null);
            const gtScore = rwaMeta?.copyGuard.gtScore ?? tokenMeta?.gtScore ?? null;
            const symbol =
              canonicalDef?.symbol ?? rwaDef?.symbol ?? rwaMeta?.symbol ?? tokenMeta?.symbol ?? null;

            const depthProbe =
              side === "buy"
                ? yield* probeDepthClip10k(
                    tokenMint,
                    rtProbeUsd,
                    rtQuote,
                    poolReserveUsd,
                    slippageBps,
                  )
                : { depthClip10kImpactBps: null, depthClip10kNoRoute: false };

            const exactSellRouteDexes =
              exactSellQuote !== null
                ? [
                    ...new Set(
                      (exactSellQuote.routePlan ?? [])
                        .map((leg) => leg.swapInfo?.label)
                        .filter(
                          (label): label is string =>
                            typeof label === "string" && label.length > 0,
                        ),
                    ),
                  ]
                : [];

            const noRoute = isExactRawSell
              ? !hardSellBlocked && exactSellQuote === null
              : rtQuote === null;

            const copyGuard = evaluateCopyGuard({
              mintAudit,
              symbol,
              poolReserveUsd,
              roundTripImpactBps: rtQuote?.roundTripImpactBps ?? null,
              sellPriceImpactBps,
              depthClip10kImpactBps: depthProbe.depthClip10kImpactBps,
              depthClip10kNoRoute: depthProbe.depthClip10kNoRoute,
              noRoute,
              routeDexes:
                rtQuote !== null && rtQuote.routeDexes.length > 0
                  ? rtQuote.routeDexes
                  : exactSellRouteDexes,
              gtScore,
              top10HolderPct,
              tradeSizeUsd: req.amountUsd,
            });

            const execVerdict = toExecVerdict(copyGuard.verdict);
            const execSide = toTradeSide(side);
            const execSettlement = toSettlementAsset(inputMint);

            const gateAllowsExec =
              side === "sell" ? !copyGuard.sellBlocked : copyGuard.verdict !== "BLOCKED";
            const hasExecutableQuote = isExactRawSell
              ? exactSellQuote !== null
              : rtQuote !== null;

            let canExecute = gateAllowsExec && hasExecutableQuote;
            let simulation: CopyGuardSimulateResponse["simulation"] = null;

            if (!gateAllowsExec) {
              canExecute = false;
              yield* Effect.result(
                applyCopyGuardExecEvent({
                  type: "refuseBlockedSwap",
                  side: execSide,
                  settlement: execSettlement,
                  verdict: execVerdict,
                  sellBlocked: copyGuard.sellBlocked,
                }),
              );
            } else if (userPublicKey !== undefined && hasExecutableQuote) {
              const execInMint = side === "buy" ? inputMint : tokenMint;
              const execOutMint = side === "buy" ? tokenMint : inputMint;
              const execAmtRaw =
                side === "buy"
                  ? rtQuote!.inputAmountRaw || inputAmountRaw
                  : tokenAmountRaw ?? rtQuote!.entryOutAmountRaw;

              const execQuote =
                isExactRawSell && exactSellQuote !== null
                  ? exactSellQuote
                  : effectiveFeeBps > 0
                    ? yield* jupiter
                        .quote({
                          inputMint: execInMint,
                          outputMint: execOutMint,
                          amountRaw: execAmtRaw,
                          slippageBps,
                          bypassCache: true,
                          platformFeeBps: effectiveFeeBps,
                        })
                        .pipe(Effect.mapError(mapJupiterError))
                    : side === "buy"
                      ? rtQuote!.buyQuote
                      : rtQuote!.sellQuote;

              const builtSwap = yield* jupiter
                .buildSwap({
                  quoteResponse: execQuote,
                  userPublicKey,
                  ...(effectiveFeeBps > 0 && feeAccount !== undefined ? { feeAccount } : {}),
                })
                .pipe(Effect.mapError(mapJupiterError));

              const sim = yield* solanaRpc
                .simulateSwapTransaction({
                  swapTransactionBase64: builtSwap.swapTransaction,
                  walletAddress: userPublicKey,
                  outputMint: side === "buy" ? tokenMint : inputMint,
                  outputTokenProgram:
                    side === "buy" ? mintAudit.tokenProgram : SPL_TOKEN_PROGRAM_ADDRESS,
                })
                .pipe(Effect.mapError(mapSolanaError));

              simulation = {
                destAta: sim.destAta,
                destTokenProgram: sim.destTokenProgram,
                err: sim.err,
                unitsConsumed: sim.unitsConsumed,
                destAtaDeltaRaw: sim.destAtaDeltaRaw.toString(),
                logsPreview: sim.logsPreview,
                unsignedSwapTransaction: builtSwap.swapTransaction,
                lastValidBlockHeight: builtSwap.lastValidBlockHeight,
              };

              // Enforce prepareGatedSwap ONLY after simulation succeeds (sim.err === null)
              if (sim.err !== null) {
                canExecute = false;
                yield* Effect.result(
                  applyCopyGuardExecEvent({
                    type: "refuseBlockedSwap",
                    side: execSide,
                    settlement: execSettlement,
                    verdict: "Blocked",
                    sellBlocked: side === "sell" ? true : copyGuard.sellBlocked,
                  }),
                );
              } else {
                const execGate = yield* Effect.result(
                  applyCopyGuardExecEvent({
                    type: "prepareGatedSwap",
                    side: execSide,
                    settlement: execSettlement,
                    verdict: execVerdict,
                    sellBlocked: copyGuard.sellBlocked,
                    feeBps: effectiveFeeBps,
                    feeAccountMatched,
                  }),
                );
                canExecute = execGate._tag === "Success";
              }
            }

            const executionFee: CopyGuardSimulateResponse["executionFee"] = {
              platformFeeBps: effectiveFeeBps,
              standardFeeBps: 35,
              competitorBenchmarkBps: 100,
              estimatedFeeUsd: roundUsd2((req.amountUsd * effectiveFeeBps) / 10_000),
              estimatedSavingsVs100BpsUsd: roundUsd2(
                (req.amountUsd * Math.max(0, 100 - (effectiveFeeBps > 0 ? effectiveFeeBps : 35))) /
                  10_000,
              ),
              feeMint: effectiveFeeBps > 0 ? inputMint : null,
              feeAccountConfigured: feeAccountMatched,
              mode: effectiveFeeBps > 0 ? "active_fee" : "hackathon_preview_0bps",
            };

            return {
              tokenMint,
              inputMint,
              side,
              amountUsd: req.amountUsd,
              slippageBps,
              canExecute,
              copyGuard,
              executionFee,
              quote:
                side === "sell" && tokenAmountRaw !== undefined && exactSellQuote !== null
                  ? {
                      inputAmountRaw: tokenAmountRaw,
                      estimatedOutAmountRaw: exactSellQuote.outAmount,
                      exitUsdcAmountRaw:
                        inputMint === USDC_MINT ? exactSellQuote.outAmount : null,
                      roundTripImpactBps: rtQuote?.roundTripImpactBps ?? null,
                      buyPriceImpactPct: rtQuote?.buyPriceImpactPct ?? null,
                      sellPriceImpactPct: parseOptionalFiniteNumber(exactSellQuote.priceImpactPct),
                      routeDexes:
                        rtQuote !== null && rtQuote.routeDexes.length > 0
                          ? rtQuote.routeDexes
                          : exactSellRouteDexes,
                    }
                  : rtQuote !== null
                    ? side === "sell"
                      ? {
                          inputAmountRaw: rtQuote.entryOutAmountRaw,
                          estimatedOutAmountRaw: rtQuote.exitUsdcAmountRaw,
                          exitUsdcAmountRaw:
                            inputMint === USDC_MINT ? rtQuote.exitUsdcAmountRaw : null,
                          roundTripImpactBps: rtQuote.roundTripImpactBps,
                          buyPriceImpactPct: rtQuote.buyPriceImpactPct,
                          sellPriceImpactPct: rtQuote.sellPriceImpactPct,
                          routeDexes: rtQuote.routeDexes,
                        }
                      : {
                          inputAmountRaw: rtQuote.inputAmountRaw || inputAmountRaw,
                          estimatedOutAmountRaw: rtQuote.entryOutAmountRaw,
                          exitUsdcAmountRaw:
                            inputMint === USDC_MINT ? rtQuote.exitUsdcAmountRaw : null,
                          roundTripImpactBps: rtQuote.roundTripImpactBps,
                          buyPriceImpactPct: rtQuote.buyPriceImpactPct,
                          sellPriceImpactPct: rtQuote.sellPriceImpactPct,
                          routeDexes: rtQuote.routeDexes,
                        }
                    : null,
              simulation,
              disclaimer: SOLASWARM_DISCLAIMER,
              attribution: COINGECKO_ATTRIBUTION,
            };
          });

        const auditCopyGuard: SwarmEngineShape["auditCopyGuard"] = (req) =>
          Effect.gen(function* () {
            const startedAtMs = Date.now();
            const tokenMint = req.tokenMint.trim();
            if (!isAddress(tokenMint)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "tokenMint",
                  message: "Invalid Solana tokenMint address",
                }),
              );
            }

            const inputMint = (req.inputMint ?? USDC_MINT).trim();
            if (!isAddress(inputMint)) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "inputMint",
                  message: "Invalid Solana inputMint address",
                }),
              );
            }
            if (inputMint !== USDC_MINT && inputMint !== SOL_NATIVE_MINT) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "inputMint",
                  message: "Unsupported inputMint. Only USDC and native SOL are supported.",
                }),
              );
            }
            if (tokenMint === inputMint) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "tokenMint",
                  message: "tokenMint and inputMint must be different mints.",
                }),
              );
            }

            const tradeSizeUsd = req.tradeSizeUsd ?? 2000;
            if (!Number.isFinite(tradeSizeUsd) || tradeSizeUsd < 10 || tradeSizeUsd > 100_000) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "tradeSizeUsd",
                  message: "tradeSizeUsd must be a finite number between 10 and 100000",
                }),
              );
            }

            const slippageBps = Math.min(
              2500,
              Math.max(1, Math.trunc(req.slippageBps ?? 100)),
            );

            // ZERO CoinGecko calls: Solana RPC mint audit + largest holders + Jupiter round-trip impact quote
            const auditMap = yield* solanaRpc
              .auditMints([tokenMint], {
                curatedRwaMints: CURATED_RWA_ALLOWLIST_MINTS,
                canonicalSettlementMints: CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
              })
              .pipe(Effect.mapError(mapSolanaError));
            const mintAudit = auditMap.get(tokenMint);
            if (!mintAudit) {
              return yield* Effect.fail(
                new SwarmEngineUpstreamError({
                  service: "solana-rpc",
                  status: 404,
                  message: `Mint account audit unavailable for ${tokenMint}`,
                }),
              );
            }

            const top10HolderPct = yield* solanaRpc.getTop10HolderPct(
              tokenMint,
              mintAudit.supplyRaw,
            );

            const state = yield* Ref.get(stateRef);
            let inputAmountRaw: string;
            if (inputMint === SOL_NATIVE_MINT) {
              const solPriceUsd = yield* resolveLiveSolPriceUsd(state);
              inputAmountRaw = String(
                Math.max(1, Math.round((tradeSizeUsd / solPriceUsd) * 1_000_000_000)),
              );
            } else {
              inputAmountRaw = String(Math.round(tradeSizeUsd * 1_000_000));
            }

            const quoteRes = yield* Effect.result(
              jupiter.quoteRoundTripImpact({
                tokenMint,
                usdcAmountUsd: tradeSizeUsd,
                inputMint,
                inputAmountRaw,
                slippageBps,
              }),
            );

            let rtQuote: JupiterRoundTripImpactResult | null = null;
            if (quoteRes._tag === "Success") {
              rtQuote = quoteRes.success;
            } else if (quoteRes.failure._tag === "JupiterRateLimitError") {
              return yield* Effect.fail(mapJupiterError(quoteRes.failure));
            } else if (quoteRes.failure._tag === "JupiterRequestError") {
              return yield* Effect.fail(mapJupiterError(quoteRes.failure));
            }

            const rwaMeta = state.rwasByMint.get(tokenMint);
            const tokenMeta = state.tokenMetaByMint.get(tokenMint);
            const rwaDef = CURATED_RWA_BY_MINT.get(tokenMint);
            const canonicalDef = CANONICAL_SETTLEMENT_BY_MINT.get(tokenMint);
            const poolReserveUsd =
              rwaMeta?.reserveInUsd ??
              (tokenMeta && tokenMeta.reserveInUsd > 0 ? tokenMeta.reserveInUsd : null);
            const gtScore = rwaMeta?.copyGuard.gtScore ?? tokenMeta?.gtScore ?? null;
            const symbol =
              canonicalDef?.symbol ?? rwaDef?.symbol ?? rwaMeta?.symbol ?? tokenMeta?.symbol ?? null;

            const depthProbe = yield* probeDepthClip10k(
              tokenMint,
              tradeSizeUsd,
              rtQuote,
              poolReserveUsd,
              slippageBps,
            );

            const copyGuard = evaluateCopyGuard({
              mintAudit,
              symbol,
              poolReserveUsd,
              roundTripImpactBps: rtQuote?.roundTripImpactBps ?? null,
              depthClip10kImpactBps: depthProbe.depthClip10kImpactBps,
              depthClip10kNoRoute: depthProbe.depthClip10kNoRoute,
              noRoute: rtQuote === null,
              routeDexes: rtQuote?.routeDexes ?? [],
              gtScore,
              top10HolderPct,
              tradeSizeUsd,
            });

            const execProven = yield* applyCopyGuardExecEvent({
              type: "recordB2bAudit",
              verdict: toExecVerdict(copyGuard.verdict),
              sellBlocked: copyGuard.sellBlocked,
              cgCreditsUsed: 0,
            }).pipe(
              Effect.mapError(
                () =>
                  new SwarmEngineUpstreamError({
                    service: "copyguard-exec",
                    status: 500,
                    message: "Formal CopyGuard execution guard rejected B2B audit transition",
                  }),
              ),
            );

            const machineCode = classifyCopyGuardAuditMachineCode(copyGuard, rtQuote !== null);
            const auditedAt = new Date().toISOString();
            const latencyMs = Math.max(0, Date.now() - startedAtMs);

            return {
              tokenMint,
              symbol,
              verdict: copyGuard.verdict,
              canExecute: execProven.canExecute,
              machineCode,
              copyGuard,
              quote:
                rtQuote !== null
                  ? {
                      inputMint,
                      tradeSizeUsd,
                      roundTripImpactBps: rtQuote.roundTripImpactBps,
                      routeDexes: rtQuote.routeDexes,
                    }
                  : null,
              metering: {
                protocol: "x402-ready / usage-metered",
                tier: "hackathon_preview_free",
                plannedUnitPriceUsd: 0.005,
                coingeckoCreditsUsed: 0,
                dataSources: [
                  "Solana RPC (getMultipleAccounts + getTokenLargestAccounts)",
                  "Jupiter Swap API v1 (round-trip quote)",
                ],
              },
              auditedAt,
              latencyMs,
              disclaimer: SOLASWARM_DISCLAIMER,
            };
          });

        const ingestTokenTradesIntoTapeAndSwarms = (
          pool: MegafilterPool,
          trades: ReadonlyArray<OnchainTradeRow>,
          nowIso: string,
          opts?: {
            readonly remainingSubrequests?: () => number;
            readonly consumeSubrequests?: (n: number) => boolean;
            readonly attemptedPromotions?: Set<string>;
            readonly pitCapturesThisTick?: { count: number };
            readonly allowPitCapture?: boolean;
            readonly skipFlowPersistence?: boolean;
            readonly alarmRetryCap?: boolean;
          },
        ) =>
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const nowSec = Math.floor(Date.now() / 1000);
            const symbol = pool.baseTokenSymbol ?? pool.baseTokenMint.slice(0, 6);
            const attemptedPromotions = opts?.attemptedPromotions ?? new Set<string>();
            const pitCapturesThisTick = opts?.pitCapturesThisTick ?? { count: 0 };

            const existingPitRows = yield* persistence.listPitCrucibleObservations();
            const existingPitIds = new Set(existingPitRows.map((r) => r.observationId));
            const openPitPairs = new Set(
              existingPitRows
                .filter((r) => r.phase === "Open")
                .map((r) => `${r.walletAddress}:${r.tokenMint}`),
            );

            const sortedTrades = [...trades].sort(
              (a, b) =>
                parseTimestampSec(a.blockTimestamp, nowSec) -
                parseTimestampSec(b.blockTimestamp, nowSec),
            );
            const requireLiveOrigin = hasLiveWalletCohort(state);

            // Pre-cluster active proven wallets on (pool.baseTokenMint, direction) using co-arrival
            // snapshots (<= 15s & <= 5% USD volume) + known labels so mature funderAddress===null
            // Sybil pairs trading in lockstep collapse to the SAME funderClusterId.
            const coArrivalClusterByDir = new Map<SwarmDirection, Map<string, string>>();
            for (const dir of ["Accumulation", "Distribution"] as const) {
              const kindFilter = dir === "Accumulation" ? "buy" : "sell";
              const dirSnapshots = new Map<string, { ts: number; volumeUsd: number }>();
              const dirWallets = new Map<string, LeaderboardWalletRow>();

              // Include recent tape trades on same (tokenMint, direction) within defaultWindowSec
              for (const row of state.tape) {
                if (row.isAnomalous || row.tokenMint !== pool.baseTokenMint || row.kind !== kindFilter) {
                  continue;
                }
                const w = state.walletsByAddress.get(row.walletAddress);
                if (
                  !isWalletEligibleForLiveSignals(w, requireLiveOrigin) ||
                  w.epistemicVerdict !== "ACTIVE_VERIFIED" ||
                  !w.proven
                ) {
                  continue;
                }
                const rowTs = Math.max(1, parseTimestampSec(row.blockTimestamp, nowSec));
                if (rowTs < nowSec - defaultWindowSec || rowTs > nowSec + 300) continue;
                const rowVol = Number.isFinite(row.volumeInUsd) ? row.volumeInUsd : 0;
                if (Math.round(Math.max(0, rowVol) * 100) < minArrivalVolumeCents) continue;
                dirWallets.set(w.walletAddress, w);
                const prevSnap = dirSnapshots.get(w.walletAddress);
                if (!prevSnap || rowTs >= prevSnap.ts) {
                  dirSnapshots.set(w.walletAddress, { ts: rowTs, volumeUsd: rowVol });
                }
              }

              // Include current incoming batch trades on same (tokenMint, direction)
              for (const trade of sortedTrades) {
                if (trade.isAnomalous || trade.kind !== kindFilter) continue;
                const w = state.walletsByAddress.get(trade.txFromAddress);
                if (
                  !isWalletEligibleForLiveSignals(w, requireLiveOrigin) ||
                  w.epistemicVerdict !== "ACTIVE_VERIFIED" ||
                  !w.proven
                ) {
                  continue;
                }
                const tradeTs = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                if (tradeTs < nowSec - defaultWindowSec || tradeTs > nowSec + 300) continue;
                const tradeVol = Number.isFinite(trade.volumeInUsd) ? trade.volumeInUsd : 0;
                if (Math.round(Math.max(0, tradeVol) * 100) < minArrivalVolumeCents) continue;
                dirWallets.set(w.walletAddress, w);
                const prevSnap = dirSnapshots.get(w.walletAddress);
                if (!prevSnap || tradeTs >= prevSnap.ts) {
                  dirSnapshots.set(w.walletAddress, { ts: tradeTs, volumeUsd: tradeVol });
                }
              }

              if (dirWallets.size >= 2) {
                const dirFunderInputs: FirstFunderResult[] = [];
                const dirKnownLabels = new Map<string, string | null>();
                for (const w of dirWallets.values()) {
                  dirKnownLabels.set(w.walletAddress, w.label);
                  if (w.funderAddress) {
                    const fRow = state.walletsByAddress.get(w.funderAddress);
                    if (fRow?.label) dirKnownLabels.set(w.funderAddress, fRow.label);
                  }
                  if (w.rootFunderAddress) {
                    const rRow = state.walletsByAddress.get(w.rootFunderAddress);
                    if (rRow?.label) dirKnownLabels.set(w.rootFunderAddress, rRow.label);
                  }
                  dirFunderInputs.push({
                    walletAddress: w.walletAddress,
                    funderAddress: w.funderAddress,
                    rootFunderAddress: w.rootFunderAddress,
                    hopChain: w.funderAddress ? [w.funderAddress] : [],
                    fundingSignature: null,
                    fundingBlockTime: null,
                    fundingLamports: null,
                    historyTruncated: false,
                    signaturesScanned: 0,
                    method: w.funderAddress ? "system_instruction" : "none",
                  });
                }
                const dirClusterSummary = clusterWalletsByFunder(dirFunderInputs, dirKnownLabels, {
                  arrivalSnapshots: dirSnapshots,
                });
                const membersByCluster = new Map<string, string[]>();
                for (const a of dirClusterSummary.assignments) {
                  const list = membersByCluster.get(a.funderClusterId) ?? [];
                  list.push(a.walletAddress);
                  membersByCluster.set(a.funderClusterId, list);
                }

                // If an existing active formation already recorded one member of a co-arrival
                // cluster in a prior tick, adopt that member's funderClusterId so the machine
                // hashes the exact same cluster and flags the Sybil arrival.
                let existingFormationAddrs: ReadonlySet<string> = new Set();
                for (const existing of state.swarmsByKey.values()) {
                  if (
                    existing.origin === "live" &&
                    existing.tokenMint === pool.baseTokenMint &&
                    existing.direction === dir &&
                    (existing.phase === "Watching" || existing.phase === "Confirmed")
                  ) {
                    existingFormationAddrs = new Set(existing.walletAddresses);
                    break;
                  }
                }

                const resolvedClusterMap = new Map<string, string>();
                for (const a of dirClusterSummary.assignments) {
                  if (a.clusterSize > 1) {
                    const members = membersByCluster.get(a.funderClusterId) ?? [];
                    const anchorAddr = members.find((m) => existingFormationAddrs.has(m));
                    const anchorClusterId = anchorAddr
                      ? state.walletsByAddress.get(anchorAddr)?.funderClusterId
                      : undefined;
                    resolvedClusterMap.set(a.walletAddress, anchorClusterId ?? a.funderClusterId);
                  }
                }
                if (resolvedClusterMap.size > 0) {
                  coArrivalClusterByDir.set(dir, resolvedClusterMap);
                }
              }
            }

            const incomingTape: TapeTradeRow[] = [];
            const liveFlows: PersistedTokenFlowRow[] = [];
            const updatedSwarms = new Map(state.swarmsByKey);
            let swarmsMutated = false;

            const resolveLiveFormationKey = (
              tokenMint: string,
              direction: SwarmDirection,
              tsSec: number,
            ): string => {
              for (const [k, existing] of updatedSwarms.entries()) {
                if (
                  existing.origin === "live" &&
                  existing.tokenMint === tokenMint &&
                  existing.direction === direction &&
                  (existing.phase === "Watching" || existing.phase === "Confirmed")
                ) {
                  return k;
                }
              }
              const baseKey = `${tokenMint}:${direction}`;
              if (!updatedSwarms.has(baseKey)) {
                return baseKey;
              }
              let candidateKey = `${baseKey}:${tsSec}`;
              let suffix = 1;
              while (updatedSwarms.has(candidateKey)) {
                candidateKey = `${baseKey}:${tsSec}:${suffix}`;
                suffix += 1;
              }
              return candidateKey;
            };

            for (const trade of sortedTrades) {
              if (trade.kind !== "buy" && trade.kind !== "sell") continue;
              const rawWallet = state.walletsByAddress.get(trade.txFromAddress);
              const wallet = isWalletEligibleForLiveSignals(rawWallet, requireLiveOrigin)
                ? rawWallet
                : undefined;
              const priceUsd =
                trade.kind === "buy"
                  ? (trade.priceToInUsd ?? pool.baseTokenPriceUsd)
                  : (trade.priceFromInUsd ?? pool.baseTokenPriceUsd);

              incomingTape.push({
                id: trade.id,
                txHash: trade.txHash,
                blockTimestamp: trade.blockTimestamp ?? nowIso,
                tokenMint: pool.baseTokenMint,
                tokenSymbol: symbol,
                poolAddress: trade.poolAddress ?? pool.poolAddress,
                poolDex: trade.poolDex ?? pool.dexId,
                walletAddress: trade.txFromAddress,
                walletTier: wallet?.tier ?? null,
                walletProven: wallet?.proven ?? false,
                walletEpistemicVerdict: wallet?.epistemicVerdict ?? null,
                kind: trade.kind,
                volumeInUsd: Math.round(trade.volumeInUsd * 100) / 100,
                priceUsd,
                isAnomalous: trade.isAnomalous,
              });

              if (
                opts?.skipFlowPersistence !== true &&
                wallet &&
                !trade.isAnomalous &&
                Number.isFinite(trade.volumeInUsd) &&
                trade.volumeInUsd > 0 &&
                (!EXCLUDED_HOT_MINTS.has(pool.baseTokenMint) ||
                  CURATED_RWA_BY_MINT.has(pool.baseTokenMint))
              ) {
                const flowBucket = classifyFlowBucket(wallet);
                if (flowBucket !== null) {
                  const flowTsSec = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                  const flowId =
                    trade.id && trade.id.length > 0
                      ? `live:${trade.id}`
                      : `live:${trade.txFromAddress}:${trade.txHash}:${pool.baseTokenMint}:${trade.kind}`;
                  liveFlows.push({
                    flowId,
                    walletAddress: trade.txFromAddress,
                    tokenMint: pool.baseTokenMint,
                    tokenSymbol: symbol,
                    kind: trade.kind,
                    volumeUsd: roundUsd2(trade.volumeInUsd),
                    blockTs: flowTsSec,
                    origin: "live",
                    recordedAt: nowIso,
                    bucket: flowBucket,
                  });
                }
              }

              let promotedRtQuoteForTrade: JupiterRoundTripImpactResult | null = null;

              if (
                wallet &&
                wallet.epistemicVerdict === "ACTIVE_VERIFIED" &&
                wallet.proven &&
                !trade.isAnomalous
              ) {
                const arrivalVolumeCents = Math.round(
                  Math.max(0, Number.isFinite(trade.volumeInUsd) ? trade.volumeInUsd : 0) * 100,
                );
                const tsSec = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                if (
                  arrivalVolumeCents >= minArrivalVolumeCents &&
                  tsSec >= nowSec - defaultWindowSec &&
                  tsSec <= nowSec + 300
                ) {
                  const direction: SwarmDirection =
                    trade.kind === "buy" ? "Accumulation" : "Distribution";
                  const formationKey = resolveLiveFormationKey(
                    pool.baseTokenMint,
                    direction,
                    tsSec,
                  );
                  const effectiveClusterId =
                    coArrivalClusterByDir.get(direction)?.get(wallet.walletAddress) ??
                    wallet.funderClusterId;

                  const validWalletRes = yield* Effect.result(
                    buildValidatedSmartWallet({
                      walletAddress: wallet.walletAddress,
                      funderClusterId: effectiveClusterId,
                      decidedTokens: wallet.decidedTokens,
                      realizedPnlCents: Math.round(wallet.realizedPnlUsd * 100),
                      profitFactorBps:
                        wallet.profitFactor !== null
                          ? Math.round(wallet.profitFactor * 10_000)
                          : -1,
                      anomalousBps: wallet.anomalousBps,
                      isMarketMakerOrArb: wallet.isMarketMakerOrArb,
                      avgHoldSec: wallet.avgHoldSec ?? -1,
                      tradesPerDay: wallet.tradesPerDay ?? -1,
                      epistemicVerdict: toMachineEpistemicVerdict(wallet.epistemicVerdict),
                      ledgerCoverageBps: wallet.ledgerCoverageBps,
                      top1ConcentrationBps: wallet.top1ConcentrationBps,
                      recentClosedLots14d: wallet.recentClosedLots14d,
                      g2CurrencyPass: wallet.g2CurrencyPass,
                      heldBagDrawdownBps: wallet.heldBagDrawdownBps ?? -1,
                    }),
                  );

                  if (validWalletRes._tag === "Success") {
                    const prevSnap = yield* store.snapshotFormation(formationKey);
                    const observationNow = Math.max(nowSec, tsSec, prevSnap?.state.clock ?? 0);
                    const arrivalRes = yield* Effect.result(
                      store.recordWalletArrival(
                        formationKey,
                        validWalletRes.success,
                        direction,
                        arrivalVolumeCents,
                        tsSec,
                        observationNow,
                      ),
                    );
                    if (arrivalRes._tag === "Success") {
                      const prevRow = updatedSwarms.get(formationKey);
                      const needsPromotionRetry =
                        prevRow !== undefined &&
                        prevRow.phase === "Watching" &&
                        prevRow.independentClusters >= minClusters &&
                        !attemptedPromotions.has(formationKey);
                      const shouldSkipSwarmPersist =
                        prevRow !== undefined &&
                        !needsPromotionRetry &&
                        arrivalRes.success.kind !== "qualified" &&
                        arrivalRes.success.kind !== "sybil_flagged";
                      if (!shouldSkipSwarmPersist) {
                        let snap = yield* store.snapshotFormation(formationKey);
                        if (snap) {
                          const existingAddrs = new Set(prevRow?.walletAddresses ?? []);
                          existingAddrs.add(wallet.walletAddress);
                          let copyGuardVerdict: CopyGuardVerdict =
                            prevRow?.copyGuardVerdict ?? "CAUTION";

                          if (
                            (arrivalRes.success.kind === "qualified" ||
                              arrivalRes.success.kind === "quorum_already_reached" ||
                              needsPromotionRetry) &&
                            snap.state.phase === "Watching" &&
                            snap.state.independentClusters >= minClusters &&
                            !attemptedPromotions.has(formationKey)
                          ) {
                            const hasBudget = opts?.consumeSubrequests
                              ? opts.consumeSubrequests(4)
                              : opts?.remainingSubrequests
                                ? opts.remainingSubrequests() >= 4
                                : true;
                            if (hasBudget) {
                              const [auditRes, rtRes] = yield* Effect.all([
                                Effect.result(
                                  solanaRpc.auditMints([pool.baseTokenMint], {
                                    curatedRwaMints: CURATED_RWA_ALLOWLIST_MINTS,
                                    canonicalSettlementMints: CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
                                    ...(opts?.alarmRetryCap ? { maxAttempts: 1 } : {}),
                                  }),
                                ),
                                Effect.result(
                                  jupiter.quoteRoundTripImpact({
                                    tokenMint: pool.baseTokenMint,
                                    usdcAmountUsd: 2000,
                                    ...(opts?.alarmRetryCap ? { maxRetries: 0 } : {}),
                                  }),
                                ),
                              ]);

                              const mintAudit =
                                auditRes._tag === "Success"
                                  ? (auditRes.success.get(pool.baseTokenMint) ?? null)
                                  : null;
                              const rtQuote = rtRes._tag === "Success" ? rtRes.success : null;
                              if (rtQuote !== null) {
                                promotedRtQuoteForTrade = rtQuote;
                              }

                              if (mintAudit !== null && rtQuote !== null) {
                                attemptedPromotions.add(formationKey);
                                const cgEval = evaluateCopyGuard({
                                  mintAudit,
                                  symbol,
                                  poolReserveUsd: pool.reserveInUsd,
                                  roundTripImpactBps: rtQuote.roundTripImpactBps,
                                  routeDexes: rtQuote.routeDexes,
                                  tradeSizeUsd: 2000,
                                });
                                copyGuardVerdict = cgEval.verdict;

                                const entryPrice =
                                  priceUsd !== null && priceUsd > 0
                                    ? priceUsd
                                    : pool.baseTokenPriceUsd !== null && pool.baseTokenPriceUsd > 0
                                      ? pool.baseTokenPriceUsd
                                      : 0;
                                const promoteNow = Math.max(tsSec, snap.state.clock);
                                const entryPriceMicroUsd = Math.max(
                                  1,
                                  Math.round(entryPrice * 1_000_000),
                                );

                                if (entryPrice > 0) {
                                  const gateRes = yield* Effect.result(
                                    buildValidatedLiquidityGate({
                                      tokenMint: pool.baseTokenMint,
                                      poolAddress: pool.poolAddress,
                                      direction,
                                      poolReserveCents: Math.round(pool.reserveInUsd * 100),
                                      roundTripImpactBps: rtQuote.roundTripImpactBps,
                                      token2022: {
                                        defaultAccountStateFrozen: mintAudit.defaultAccountStateFrozen,
                                        paused: mintAudit.paused,
                                        pausable: mintAudit.pausable,
                                        nonTransferable: mintAudit.nonTransferable,
                                        transferHookProgramId: mintAudit.transferHookProgramId,
                                        transferFeeBps: mintAudit.transferFeeBps,
                                        maxTransferFeeBps: mintAudit.maxTransferFeeBps,
                                        permanentDelegate: mintAudit.permanentDelegate,
                                        freezeAuthority: mintAudit.freezeAuthority,
                                        mintAuthority: mintAudit.mintAuthority,
                                        curatedRwaAllowlisted: mintAudit.curatedRwaAllowlisted,
                                        canonicalSettlementAllowlisted:
                                          mintAudit.canonicalSettlementAllowlisted,
                                        unknownExtensionDiscriminants:
                                          mintAudit.unknownExtensionDiscriminants,
                                        transferFeeConfigAuthority:
                                          mintAudit.transferFeeConfigAuthority,
                                        mintCloseAuthority: mintAudit.mintCloseAuthority,
                                        confidentialMintBurn: mintAudit.confidentialMintBurn,
                                        permissionedBurn: mintAudit.permissionedBurn,
                                      },
                                      entryPriceMicroUsd,
                                      confirmedAt: promoteNow,
                                    }),
                                  );

                                  if (gateRes._tag === "Success") {
                                    const promotedRes = yield* Effect.result(
                                      store.promoteSwarmWithReceipt(
                                        formationKey,
                                        gateRes.success,
                                        promoteNow,
                                      ),
                                    );
                                    if (promotedRes._tag === "Success") {
                                      const promotedSnap = yield* store.snapshotFormation(formationKey);
                                      if (promotedSnap) {
                                        snap = promotedSnap;
                                      }
                                      const promotedState = promotedRes.success.state;
                                      yield* Effect.result(
                                        persistence.insertProofWallEntry({
                                          formationKey,
                                          origin: "live",
                                          tokenMint: pool.baseTokenMint,
                                          symbol,
                                          direction: promotedState.direction,
                                          entryPriceMicroUsd: promotedState.entryPriceMicroUsd,
                                          currentPriceUsd: entryPrice,
                                          confirmedAt: promotedState.confirmedAt,
                                          signalHash: promotedState.signalHash,
                                          independentClusters: promotedState.independentClusters,
                                          poolReserveUsd: promotedState.poolReserveCents / 100,
                                          roundTripImpactBps: promotedState.roundTripImpactBps,
                                          phase: promotedState.phase,
                                          outcomeRecorded: false,
                                          outcomeReturnBps: 0,
                                          unrealizedReturnBps: 0,
                                          resolvedAt: null,
                                        }),
                                      );
                                    }
                                  }
                                }
                              }
                            }
                          }

                          const persisted: PersistedFormationRow = {
                            formationKey,
                            tokenMint: pool.baseTokenMint,
                            symbol,
                            name: pool.baseTokenName,
                            poolAddress: pool.poolAddress,
                            dexId: pool.dexId,
                            state: snap.state,
                            seenWalletHashes: snap.seenWalletHashes,
                            seenClusterHashes: snap.seenClusterHashes,
                            walletAddresses: [...existingAddrs],
                            currentPriceUsd: priceUsd ?? pool.baseTokenPriceUsd,
                            copyGuardVerdict,
                            updatedAt: nowIso,
                          };
                          yield* persistence.saveFormation(persisted);
                          updatedSwarms.set(formationKey, persistedToSwarmRow(persisted));
                          swarmsMutated = true;
                        }
                      }
                    }
                  }
                }
              }

              // Zero-extra-CG-credit t+0 PIT Crucible observation capture for BOTH ACTIVE_VERIFIED and PARTIAL_OFF_DEX buys
              if (
                opts?.allowPitCapture !== false &&
                pitCapturesThisTick.count < 2 &&
                trade.kind === "buy" &&
                !trade.isAnomalous &&
                wallet !== undefined &&
                (wallet.epistemicVerdict === "ACTIVE_VERIFIED" ||
                  wallet.epistemicVerdict === "PARTIAL_OFF_DEX") &&
                !EXCLUDED_HOT_MINTS.has(pool.baseTokenMint) &&
                isAddress(pool.baseTokenMint)
              ) {
                const signalTs = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                const openPairKey = `${wallet.walletAddress}:${pool.baseTokenMint}`;
                const tradeRef = trade.txHash || trade.id || String(signalTs);
                const observationId = `pit:${wallet.walletAddress}:${pool.baseTokenMint}:${tradeRef}`;
                if (
                  signalTs >= nowSec - defaultWindowSec &&
                  signalTs <= nowSec + 300 &&
                  !existingPitIds.has(observationId) &&
                  !openPitPairs.has(openPairKey)
                ) {
                  let pitQuote: JupiterRoundTripImpactResult | null = promotedRtQuoteForTrade;
                  if (pitQuote === null) {
                    const remaining = opts?.remainingSubrequests
                      ? opts.remainingSubrequests()
                      : MAX_SUBREQUESTS_PER_TICK;
                    if (remaining >= 4 && (opts?.consumeSubrequests ? opts.consumeSubrequests(2) : true)) {
                      const rtRes = yield* Effect.result(
                        jupiter.quoteRoundTripImpact({
                          tokenMint: pool.baseTokenMint,
                          usdcAmountUsd: 2000,
                          inputMint: USDC_MINT,
                          ...(opts?.alarmRetryCap ? { maxRetries: 0 } : {}),
                        }),
                      );
                      if (rtRes._tag === "Success") {
                        pitQuote = rtRes.success;
                      }
                    }
                  }

                  if (
                    pitQuote !== null &&
                    pitQuote.entryOutAmountRaw.trim().length > 0 &&
                    Number.isSafeInteger(pitQuote.roundTripImpactBps) &&
                    pitQuote.roundTripImpactBps >= 0 &&
                    pitQuote.roundTripImpactBps <= 10_000
                  ) {
                    const cohort: CrucibleCohort =
                      wallet.epistemicVerdict === "ACTIVE_VERIFIED"
                        ? "ActiveVerified"
                        : "PartialOffDex";
                    const t0Now = Math.max(nowSec, signalTs);
                    const openRes = yield* Effect.result(
                      pitCrucibleStore.send(observationId, {
                        type: "openObservation",
                        cohort,
                        signalTs,
                        now: t0Now,
                        entryOutRaw: pitQuote.entryOutAmountRaw,
                        t0RtImpactBps: pitQuote.roundTripImpactBps,
                      }),
                    );
                    if (openRes._tag === "Success") {
                      const persistedObs = stateToPersistedCrucibleRow(
                        observationId,
                        wallet.walletAddress,
                        pool.baseTokenMint,
                        symbol,
                        openRes.success,
                      );
                      const insertRes = yield* Effect.result(
                        persistence.insertPitCrucibleObservation(persistedObs),
                      );
                      if (insertRes._tag === "Success") {
                        pitCapturesThisTick.count += 1;
                        existingPitIds.add(observationId);
                        openPitPairs.add(openPairKey);
                      }
                    }
                  }
                }
              }
            }

            if (opts?.skipFlowPersistence !== true && liveFlows.length > 0) {
              yield* persistence.recordTokenFlows(liveFlows);
            }

            if (incomingTape.length > 0 || swarmsMutated) {
              yield* Ref.update(stateRef, (prev) => {
                const seenIds = new Set<string>();
                const mergedTape: TapeTradeRow[] = [];
                for (const item of [...incomingTape, ...prev.tape]) {
                  if (seenIds.has(item.id)) continue;
                  seenIds.add(item.id);
                  mergedTape.push(item);
                  if (mergedTape.length >= MAX_TAPE_ROWS) break;
                }
                mergedTape.sort((a, b) => b.blockTimestamp.localeCompare(a.blockTimestamp));

                const nextMeta = new Map(prev.tokenMetaByMint);
                const prevMeta = prev.tokenMetaByMint.get(pool.baseTokenMint);
                nextMeta.set(pool.baseTokenMint, {
                  mint: pool.baseTokenMint,
                  symbol:
                    prevMeta && symbol === pool.baseTokenMint.slice(0, 6) ? prevMeta.symbol : symbol,
                  name: pool.baseTokenName ?? prevMeta?.name ?? null,
                  poolAddress:
                    pool.poolAddress && pool.poolAddress !== pool.baseTokenMint
                      ? pool.poolAddress
                      : (prevMeta?.poolAddress ?? pool.poolAddress),
                  dexId: pool.dexId ?? prevMeta?.dexId ?? null,
                  priceUsd:
                    pool.baseTokenPriceUsd !== null && pool.baseTokenPriceUsd > 0
                      ? pool.baseTokenPriceUsd
                      : (prevMeta?.priceUsd ?? null),
                  reserveInUsd:
                    pool.reserveInUsd > 0 ? pool.reserveInUsd : (prevMeta?.reserveInUsd ?? 0),
                  gtScore: prevMeta?.gtScore ?? null,
                });

                return {
                  ...prev,
                  tape: mergedTape,
                  swarmsByKey: updatedSwarms,
                  tokenMetaByMint: nextMeta,
                  lastLiveTradeIngestAt:
                    incomingTape.length > 0 ? nowIso : prev.lastLiveTradeIngestAt,
                };
              });
            }
          });

        const countDuePitQuotes = (nowSec: number): Effect.Effect<number> =>
          Effect.gen(function* () {
            const rows = yield* persistence.listPitCrucibleObservations();
            let due = 0;
            for (const row of rows) {
              if (row.phase !== "Open") continue;
              const lag = nowSec - row.t0RecordedAt;
              if (
                row.h15mStatus === "HPending" &&
                row.h4hStatus === "HPending" &&
                lag >= h15mMinLag &&
                lag <= h15mMaxLag
              ) {
                due += 1;
              } else if (
                row.h4hStatus === "HPending" &&
                lag >= h4hMinLag &&
                lag <= h4hMaxLag
              ) {
                due += 1;
              } else if (
                row.h24hStatus === "HPending" &&
                lag >= h24hMinLag &&
                lag <= h24hMaxLag
              ) {
                due += 1;
              }
              if (due >= 2) break;
            }
            return due;
          });

        const resolveDuePitCrucibleHorizons = (
          nowSec: number,
          opts: {
            readonly remainingSubrequests: () => number;
            readonly consumeSubrequests: (n: number) => boolean;
            readonly alarmRetryCap?: boolean;
          },
        ): Effect.Effect<void> =>
          Effect.gen(function* () {
            const rows = yield* persistence.listPitCrucibleObservations();
            const openObs = rows
              .filter((r) => r.phase === "Open")
              .sort((a, b) => a.t0RecordedAt - b.t0RecordedAt);

            let quotesUsed = 0;
            const MAX_QUOTES = 2;

            for (const obs of openObs) {
              let current = yield* pitCrucibleStore.get(obs.observationId);
              if (current.phase === "Pending") {
                const rehyd = yield* Effect.exit(
                  pitCrucibleStore.rehydrate(obs.observationId, persistedCrucibleRowToState(obs)),
                );
                if (Exit.isFailure(rehyd)) continue;
                current = rehyd.value;
              }
              if (current.phase !== "Open") continue;

              const tryResolveHorizon = (
                eventType: "resolveHorizon15m" | "resolveHorizon4h" | "resolveHorizon24h",
                minLag: number,
                maxLag: number,
              ): Effect.Effect<boolean> =>
                Effect.gen(function* () {
                  const effNow = Math.max(nowSec, current.clock);
                  const lag = effNow - current.t0RecordedAt;
                  if (lag > maxLag) {
                    const missRes = yield* Effect.result(
                      pitCrucibleStore.send(obs.observationId, {
                        type: eventType,
                        now: effNow,
                        status: "HMissed",
                        exitUsdcRaw: 0,
                      }),
                    );
                    if (missRes._tag === "Success") {
                      current = missRes.success;
                      yield* Effect.result(
                        persistence.updatePitCrucibleObservation(
                          stateToPersistedCrucibleRow(
                            obs.observationId,
                            obs.walletAddress,
                            obs.tokenMint,
                            obs.tokenSymbol,
                            current,
                          ),
                        ),
                      );
                      return true;
                    }
                    return false;
                  }

                  if (lag < minLag) return false;
                  if (quotesUsed >= MAX_QUOTES || opts.remainingSubrequests() < 1) {
                    return false;
                  }
                  if (!opts.consumeSubrequests(1)) return false;
                  quotesUsed += 1;

                  const quoteRes = yield* Effect.result(
                    jupiter.quote({
                      inputMint: obs.tokenMint,
                      outputMint: USDC_MINT,
                      amountRaw: obs.t0EntryOutRaw,
                      slippageBps: 100,
                      bypassCache: true,
                      ...(opts.alarmRetryCap ? { maxRetries: 0 } : {}),
                    }),
                  );

                  if (quoteRes._tag === "Success") {
                    const outStr = quoteRes.success.outAmount.trim();
                    let parsedOutBig: bigint | null = null;
                    if (/^\d+$/.test(outStr)) {
                      parsedOutBig = BigInt(outStr);
                    }
                    if (parsedOutBig !== null && parsedOutBig === 0n) {
                      const unroutableZeroRes = yield* Effect.result(
                        pitCrucibleStore.send(obs.observationId, {
                          type: eventType,
                          now: effNow,
                          status: "HUnroutable",
                          exitUsdcRaw: 0,
                        }),
                      );
                      if (unroutableZeroRes._tag === "Success") {
                        current = unroutableZeroRes.success;
                        yield* Effect.result(
                          persistence.updatePitCrucibleObservation(
                            stateToPersistedCrucibleRow(
                              obs.observationId,
                              obs.walletAddress,
                              obs.tokenMint,
                              obs.tokenSymbol,
                              current,
                            ),
                          ),
                        );
                        return true;
                      }
                      return false;
                    }
                    const clampedExitUsdcRaw =
                      parsedOutBig !== null && parsedOutBig > 0n
                        ? parsedOutBig > BigInt(maxExitUsdcRaw)
                          ? maxExitUsdcRaw
                          : Number(parsedOutBig)
                        : null;
                    if (
                      clampedExitUsdcRaw !== null &&
                      Number.isSafeInteger(clampedExitUsdcRaw) &&
                      clampedExitUsdcRaw > 0 &&
                      clampedExitUsdcRaw <= maxExitUsdcRaw
                    ) {
                      const quotedRes = yield* Effect.result(
                        pitCrucibleStore.send(obs.observationId, {
                          type: eventType,
                          now: effNow,
                          status: "HQuoted",
                          exitUsdcRaw: clampedExitUsdcRaw,
                        }),
                      );
                      if (quotedRes._tag === "Success") {
                        current = quotedRes.success;
                        yield* Effect.result(
                          persistence.updatePitCrucibleObservation(
                            stateToPersistedCrucibleRow(
                              obs.observationId,
                              obs.walletAddress,
                              obs.tokenMint,
                              obs.tokenSymbol,
                              current,
                            ),
                          ),
                        );
                        return true;
                      }
                    }
                    return false;
                  }

                  if (quoteRes.failure._tag === "JupiterNoRoutesError") {
                    const unroutableRes = yield* Effect.result(
                      pitCrucibleStore.send(obs.observationId, {
                        type: eventType,
                        now: effNow,
                        status: "HUnroutable",
                        exitUsdcRaw: 0,
                      }),
                    );
                    if (unroutableRes._tag === "Success") {
                      current = unroutableRes.success;
                      yield* Effect.result(
                        persistence.updatePitCrucibleObservation(
                          stateToPersistedCrucibleRow(
                            obs.observationId,
                            obs.walletAddress,
                            obs.tokenMint,
                            obs.tokenSymbol,
                            current,
                          ),
                        ),
                      );
                      return true;
                    }
                  }
                  return false;
                });

              if (current.h15mStatus === "HPending" && current.h4hStatus === "HPending") {
                yield* tryResolveHorizon("resolveHorizon15m", h15mMinLag, h15mMaxLag);
              }
              if (current.phase === "Open" && current.h4hStatus === "HPending") {
                yield* tryResolveHorizon("resolveHorizon4h", h4hMinLag, h4hMaxLag);
              }
              if (current.phase === "Open" && current.h24hStatus === "HPending") {
                yield* tryResolveHorizon("resolveHorizon24h", h24hMinLag, h24hMaxLag);
              }
            }
          });

        const runAlarmTick: SwarmEngineShape["runAlarmTick"] = (opts) =>
          Effect.gen(function* () {
            const stateBefore = yield* Ref.get(stateRef);
            const tick = stateBefore.tickCount;
            const phase = tick % 4;
            const cycle = Math.floor(tick / 4);
            const nowIso = new Date().toISOString();
            const nowSec = Math.floor(Date.now() / 1000);
            let subrequests = 0;
            let tapeUpdated = false;
            const attemptedPromotions = new Set<string>();
            const pitCapturesThisTick = { count: 0 };

            const ingestOpts = {
              remainingSubrequests: () => Math.max(0, MAX_SUBREQUESTS_PER_TICK - subrequests),
              consumeSubrequests: (n: number) => {
                if (subrequests + n > MAX_SUBREQUESTS_PER_TICK) return false;
                subrequests += n;
                return true;
              },
              attemptedPromotions,
              pitCapturesThisTick,
              alarmRetryCap: true,
            };

            const trySubrequest = <A, E>(
              eff: Effect.Effect<A, E>,
            ): Effect.Effect<A | null> => {
              if (subrequests >= MAX_SUBREQUESTS_PER_TICK) {
                return Effect.succeed(null);
              }
              subrequests += 1;
              return Effect.result(eff).pipe(
                Effect.map((r) => (r._tag === "Success" ? r.success : null)),
              );
            };

            if (phase === 0) {
              // Phase 0 (5 CG credits): Megafilter top 25 + 4 rotating pools token trades
              const megafilterSort = cycle % 2 === 0 ? "h6_trending" : "h24_trending";
              const pools = yield* trySubrequest(
                coingecko.getMegafilterPools({
                  checks: "good_gt_score",
                  reserveInUsdMin: 50_000,
                  h24VolumeUsdMin: 25_000,
                  sort: megafilterSort,
                  maxRetries: 0,
                }),
              );
              const nonExcludedPools = (pools ?? []).filter((p) => !isExcludedHotPool(p));
              const organicPools = nonExcludedPools.filter(
                (p) =>
                  (p.buyers24h === null || p.buyers24h >= 25) &&
                  (p.reserveInUsd <= 0 || p.volume24hUsd / p.reserveInUsd <= 30),
              );
              const filteredPools = organicPools.length >= 6 ? organicPools : nonExcludedPools;
              const top25 = filteredPools.slice(0, 25);
              if (top25.length > 0) {
                yield* Ref.update(stateRef, (prev) => {
                  const nextMeta = new Map(prev.tokenMetaByMint);
                  for (const pool of top25) {
                    const prevMeta = nextMeta.get(pool.baseTokenMint);
                    nextMeta.set(pool.baseTokenMint, {
                      mint: pool.baseTokenMint,
                      symbol:
                        pool.baseTokenSymbol ??
                        prevMeta?.symbol ??
                        pool.baseTokenMint.slice(0, 6),
                      name: pool.baseTokenName ?? prevMeta?.name ?? null,
                      poolAddress: pool.poolAddress,
                      dexId: pool.dexId ?? prevMeta?.dexId ?? null,
                      priceUsd: pool.baseTokenPriceUsd ?? prevMeta?.priceUsd ?? null,
                      reserveInUsd: pool.reserveInUsd,
                      gtScore: prevMeta?.gtScore ?? null,
                    });
                  }
                  return {
                    ...prev,
                    hotPools: top25,
                    hotPoolsUpdatedAt: nowIso,
                    tokenMetaByMint: nextMeta,
                  };
                });
                yield* persistence.setMeta("hot_pools", top25, nowIso);
              }
              const poolList = top25.length > 0 ? top25 : stateBefore.hotPools;
              const targetPools = selectRotatingPools(poolList, cycle * 6, 4);

              for (const pool of targetPools) {
                const page = yield* trySubrequest(
                  coingecko.getTokenTrades(pool.baseTokenMint, {
                    tradingPeriod: "1d",
                    perPage: 100,
                    tradeVolumeInUsdGreaterThan: 500,
                    includeAnomalous: true,
                    maxRetries: 0,
                  }),
                );
                if (page && page.trades.length > 0) {
                  yield* ingestTokenTradesIntoTapeAndSwarms(
                    pool,
                    page.trades,
                    nowIso,
                    ingestOpts,
                  );
                  tapeUpdated = true;
                }
              }
            } else if (phase === 1) {
              // Phase 1 (3 CG credits + RPC): SOL OHLCV + getTokensMulti + RWA 24h change + machine-routed expiry/halt/resolve
              const candles = yield* trySubrequest(
                coingecko.getPoolOhlcv(CANONICAL_SOL_USDC_ORCA_POOL, "hour", {
                  limit: 24,
                  maxRetries: 0,
                }),
              );
              let solPriceUsd: number | null = null;
              let sol24hChangePct: number | null = null;
              if (candles && candles.length > 0) {
                const sorted = [...candles].sort((a, b) => a.ts - b.ts);
                const first = sorted[0]!;
                const last = sorted[sorted.length - 1]!;
                solPriceUsd = last.close;
                if (first.open > 0) {
                  sol24hChangePct =
                    Math.round(((last.close - first.open) / first.open) * 10_000) / 100;
                }
              }

              const proofRows = yield* persistence.listProofWall();
              const activeConfirmed = proofRows.filter(
                (r) => !r.outcomeRecorded && r.phase === "Confirmed",
              );
              const activeSwarmMints = [...stateBefore.swarmsByKey.values()]
                .filter((s) => s.phase === "Watching" || s.phase === "Confirmed")
                .map((s) => s.tokenMint);
              const hotPoolMints = stateBefore.hotPools.map((p) => p.baseTokenMint);
              const batchMints = [
                ...new Set([
                  ...CURATED_RWA_ASSETS.map((a) => a.mint),
                  ...activeConfirmed.map((r) => r.tokenMint),
                  ...activeSwarmMints,
                  ...hotPoolMints,
                ]),
              ].slice(0, MAX_TOKENS_MULTI_BATCH);

              const multiRows =
                batchMints.length > 0
                  ? yield* trySubrequest(coingecko.getTokensMulti(batchMints, { maxRetries: 0 }))
                  : null;

              const rwaMarkets = yield* trySubrequest(
                coingecko.getCoinsMarkets({
                  category: "tokenized-stocks",
                  perPage: 50,
                  maxRetries: 0,
                }),
              );
              const rwaChangeBySymbol = new Map<string, number>();
              const rwaChangeByName = new Map<string, number>();
              for (const row of rwaMarkets ?? []) {
                if (row.priceChangePct24h !== null && Number.isFinite(row.priceChangePct24h)) {
                  rwaChangeBySymbol.set(row.symbol.trim().toLowerCase(), row.priceChangePct24h);
                  rwaChangeByName.set(row.name.trim().toLowerCase(), row.priceChangePct24h);
                }
              }

              // Credit-free live RWA + active Proof Wall on-chain audit in ONE batched RPC call
              const activeMintsToAudit = [...new Set(activeConfirmed.map((e) => e.tokenMint))];
              const combinedPhase1AuditMints = [
                ...new Set([
                  ...CURATED_RWA_ASSETS.map((a) => a.mint),
                  ...activeMintsToAudit,
                ]),
              ].slice(0, 100);
              let combinedPhase1Audits: Map<string, MintAudit> | null = null;
              if (combinedPhase1AuditMints.length > 0 && subrequests + 2 <= MAX_SUBREQUESTS_PER_TICK) {
                subrequests += 1; // Reserve 2 total subrequests with trySubrequest (getEpochInfo + getMultipleAccounts)
                combinedPhase1Audits = yield* trySubrequest(
                  solanaRpc.auditMints(combinedPhase1AuditMints, {
                    curatedRwaMints: CURATED_RWA_ALLOWLIST_MINTS,
                    canonicalSettlementMints: CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
                    isolateErrors: true,
                    maxAttempts: 1,
                  }),
                );
              }
              const rwaAuditMap: Map<string, MintAudit> | null = combinedPhase1Audits;
              const rwaRtQuotes = new Map<string, JupiterRoundTripImpactResult | null>();
              if (rwaAuditMap !== null && rwaAuditMap.size > 0) {
                // Rotate up to 2 RWAs per Phase 1 tick (2 subrequests each, 0 CG credits) to stay well within Worker subrequest caps
                const rotatingRwas: CuratedRwaDefinition[] = [];
                const totalRwas = CURATED_RWA_ASSETS.length;
                const startIdx = (cycle * 2) % totalRwas;
                for (let k = 0; k < totalRwas && rotatingRwas.length < 2; k++) {
                  const candidate = CURATED_RWA_ASSETS[(startIdx + k) % totalRwas]!;
                  if (rwaAuditMap.has(candidate.mint)) {
                    rotatingRwas.push(candidate);
                  }
                }
                for (const def of rotatingRwas) {
                  if (subrequests + 4 > MAX_SUBREQUESTS_PER_TICK) break;
                  subrequests += 1; // Reserve 2 total subrequests (buy + sell leg)
                  const rtRes = yield* trySubrequest(
                    jupiter.quoteRoundTripImpact({
                      tokenMint: def.mint,
                      usdcAmountUsd: 2000,
                      maxRetries: 0,
                    }),
                  );
                  rwaRtQuotes.set(def.mint, rtRes);
                }
              }

              const priceByMint = new Map<string, number>();
              const reserveByMint = new Map<string, number>();
              let rwaRefreshedThisTick = false;
              let rwaAuditedThisTick = false;
              let latestLiveRwaMints: ReadonlyArray<string> = [];
              let latestLiveAuditedRwaMints: ReadonlyArray<string> = [];
              let latestLiveRwaRows: ReadonlyArray<RwaAssetRow> = [];
              if (
                (multiRows && multiRows.length > 0) ||
                rwaChangeBySymbol.size > 0 ||
                (rwaAuditMap !== null && rwaAuditMap.size > 0)
              ) {
                const marketHours = getUsEquitiesMarketHoursStatus();
                const updatedState = yield* Ref.updateAndGet(stateRef, (prev) => {
                  const nextRwas = new Map(prev.rwasByMint);
                  const nextMeta = new Map(prev.tokenMetaByMint);
                  const nextLiveRwaMints = new Set(prev.liveRwaMints);
                  const nextLiveAuditedRwaMints = new Set(prev.liveAuditedRwaMints);

                  for (const row of multiRows ?? []) {
                    if (row.priceUsd !== null && row.priceUsd > 0) {
                      priceByMint.set(row.address, row.priceUsd);
                    }
                    if (row.totalReserveInUsd !== null && Number.isFinite(row.totalReserveInUsd)) {
                      reserveByMint.set(row.address, row.totalReserveInUsd);
                    }
                    const prevMeta = nextMeta.get(row.address);
                    nextMeta.set(row.address, {
                      mint: row.address,
                      symbol: row.symbol ?? prevMeta?.symbol ?? row.address.slice(0, 6),
                      name: row.name ?? prevMeta?.name ?? null,
                      poolAddress: prevMeta?.poolAddress ?? row.address,
                      dexId: prevMeta?.dexId ?? null,
                      priceUsd: row.priceUsd ?? prevMeta?.priceUsd ?? null,
                      reserveInUsd: row.totalReserveInUsd ?? prevMeta?.reserveInUsd ?? 0,
                      gtScore: row.gtScore ?? prevMeta?.gtScore ?? null,
                    });

                    const existingRwa = nextRwas.get(row.address);
                    if (existingRwa) {
                      nextLiveRwaMints.add(row.address);
                      rwaRefreshedThisTick = true;
                      nextRwas.set(row.address, {
                        ...existingRwa,
                        priceUsd: row.priceUsd ?? existingRwa.priceUsd,
                        volume24hUsd: row.volume24hUsd ?? existingRwa.volume24hUsd,
                        marketCapUsd: row.marketCapUsd ?? existingRwa.marketCapUsd,
                        reserveInUsd: row.totalReserveInUsd ?? existingRwa.reserveInUsd,
                        marketHoursStatus:
                          existingRwa.category === "treasury" ? "24/7 Treasury" : marketHours,
                        copyGuard: {
                          ...existingRwa.copyGuard,
                          poolReserveUsd:
                            row.totalReserveInUsd ?? existingRwa.copyGuard.poolReserveUsd,
                          gtScore: row.gtScore ?? existingRwa.copyGuard.gtScore,
                        },
                      });
                    }
                  }

                  if (rwaChangeBySymbol.size > 0) {
                    for (const [mint, rwa] of nextRwas.entries()) {
                      const matched =
                        rwaChangeBySymbol.get(rwa.symbol.toLowerCase()) ??
                        rwaChangeByName.get(rwa.name.toLowerCase()) ??
                        rwaChangeBySymbol.get(`${rwa.underlyingTicker.toLowerCase()}x`) ??
                        null;
                      if (matched !== null) {
                        nextLiveRwaMints.add(mint);
                        rwaRefreshedThisTick = true;
                        nextRwas.set(mint, {
                          ...rwa,
                          priceChangePct24h: Math.round(matched * 100) / 100,
                        });
                      }
                    }
                  }

                  if (rwaAuditMap !== null && rwaAuditMap.size > 0) {
                    for (const [mint, mintAudit] of rwaAuditMap.entries()) {
                      const existingRwa = nextRwas.get(mint);
                      if (!existingRwa) continue;
                      const probedRt = rwaRtQuotes.get(mint);
                      const hasProbedRt = rwaRtQuotes.has(mint);
                      const liveImpactBps =
                        probedRt !== undefined && probedRt !== null
                          ? probedRt.roundTripImpactBps
                          : existingRwa.roundTripImpactBps;
                      const liveRouteDexes =
                        probedRt !== undefined && probedRt !== null
                          ? probedRt.routeDexes
                          : existingRwa.copyGuard.routeDexes;
                      const assessed = evaluateCopyGuard({
                        mintAudit,
                        symbol: existingRwa.symbol,
                        poolReserveUsd:
                          existingRwa.reserveInUsd ?? existingRwa.copyGuard.poolReserveUsd,
                        roundTripImpactBps: liveImpactBps,
                        noRoute: hasProbedRt && probedRt === null && existingRwa.isNegativeControl,
                        routeDexes: liveRouteDexes,
                        gtScore: existingRwa.copyGuard.gtScore,
                        top10HolderPct: existingRwa.copyGuard.top10HolderPct,
                        tradeSizeUsd: 2000,
                      });
                      nextLiveRwaMints.add(mint);
                      nextLiveAuditedRwaMints.add(mint);
                      rwaRefreshedThisTick = true;
                      rwaAuditedThisTick = true;
                      nextRwas.set(mint, {
                        ...existingRwa,
                        roundTripImpactBps: liveImpactBps,
                        marketHoursStatus:
                          existingRwa.category === "treasury" ? "24/7 Treasury" : marketHours,
                        copyGuard: assessed,
                      });
                    }
                  }

                  return {
                    ...prev,
                    rwasByMint: nextRwas,
                    tokenMetaByMint: nextMeta,
                    liveRwaMints: nextLiveRwaMints,
                    liveAuditedRwaMints: nextLiveAuditedRwaMints,
                    lastRwaRefreshAt: rwaRefreshedThisTick ? nowIso : prev.lastRwaRefreshAt,
                    rwaLiveAuditedAt: rwaAuditedThisTick ? nowIso : prev.rwaLiveAuditedAt,
                  };
                });
                latestLiveRwaMints = [...updatedState.liveRwaMints];
                latestLiveAuditedRwaMints = [...updatedState.liveAuditedRwaMints];
                latestLiveRwaRows = [...updatedState.rwasByMint.values()].filter((r) =>
                  updatedState.liveRwaMints.has(r.mint),
                );
              }
              if (rwaRefreshedThisTick && latestLiveRwaRows.length > 0) {
                const latestStateForRwa = yield* Ref.get(stateRef);
                yield* persistence.setMeta(
                  "rwa_refresh",
                  {
                    updatedAt: nowIso,
                    liveMints: latestLiveRwaMints,
                    auditedAt: latestStateForRwa.rwaLiveAuditedAt,
                    liveAuditedMints: latestLiveAuditedRwaMints,
                    rows: latestLiveRwaRows,
                  } satisfies RwaRefreshMeta,
                  nowIso,
                );
              }
              if (activeConfirmed.length > 0 && priceByMint.size > 0) {
                const liveProofPrices: Record<string, number> = {};
                let proofPriceCount = 0;
                for (const entry of activeConfirmed) {
                  const p = priceByMint.get(entry.tokenMint);
                  if (p !== undefined && Number.isFinite(p) && p > 0) {
                    liveProofPrices[entry.tokenMint] = p;
                    proofPriceCount += 1;
                  }
                }
                if (proofPriceCount > 0) {
                  yield* persistence.setMeta(
                    "proof_wall_prices",
                    { updatedAt: nowIso, prices: liveProofPrices },
                    nowIso,
                  );
                }
              }

              const syncFormationFromStore = (
                formationKey: string,
                fallbackRow: SwarmFormationRow | undefined,
                overrideVerdict?: CopyGuardVerdict,
              ) =>
                Effect.gen(function* () {
                  const snap = yield* store.snapshotFormation(formationKey);
                  if (!snap || !fallbackRow) return;
                  const persisted: PersistedFormationRow = {
                    formationKey,
                    tokenMint: fallbackRow.tokenMint,
                    symbol: fallbackRow.symbol,
                    name: fallbackRow.name,
                    poolAddress: fallbackRow.poolAddress,
                    dexId: fallbackRow.dexId,
                    state: snap.state,
                    seenWalletHashes: snap.seenWalletHashes,
                    seenClusterHashes: snap.seenClusterHashes,
                    walletAddresses: fallbackRow.walletAddresses,
                    currentPriceUsd:
                      priceByMint.get(fallbackRow.tokenMint) ?? fallbackRow.currentPriceUsd,
                    copyGuardVerdict: overrideVerdict ?? fallbackRow.copyGuardVerdict,
                    updatedAt: nowIso,
                  };
                  yield* persistence.saveFormation(persisted);
                  yield* Ref.update(stateRef, (prev) => {
                    const nextSwarms = new Map(prev.swarmsByKey);
                    nextSwarms.set(formationKey, persistedToSwarmRow(persisted));
                    return { ...prev, swarmsByKey: nextSwarms };
                  });
                });

              // 1a. Expire stale unconfirmed Watching formations strictly via invalidateSwarm
              const currentStateForExpiry = yield* Ref.get(stateRef);
              for (const [key, row] of currentStateForExpiry.swarmsByKey.entries()) {
                if (row.phase !== "Watching") continue;
                const watchSnap = yield* store.snapshotFormation(key);
                if (!watchSnap || watchSnap.state.phase !== "Watching") continue;
                if (nowSec - watchSnap.state.firstEntryAt <= watchSnap.state.windowSec) continue;
                const invRes = yield* Effect.result(
                  store.send(key, {
                    type: "invalidateSwarm",
                    now: Math.max(nowSec, watchSnap.state.clock),
                  }),
                );
                if (invRes._tag === "Success") {
                  yield* syncFormationFromStore(key, row);
                }
              }

              // 1b. Check active Confirmed Proof Wall entries for rug/pause halt or auto-resolve strictly via machine
              const activeAudits: Map<string, MintAudit> | null = combinedPhase1Audits;

              const currentStateForProof = yield* Ref.get(stateRef);
              for (const entry of activeConfirmed) {
                const curPrice =
                  priceByMint.get(entry.tokenMint) ??
                  currentStateForProof.tokenMetaByMint.get(entry.tokenMint)?.priceUsd ??
                  entry.currentPriceUsd;
                const returnBps = computeReturnBps(
                  entry.direction,
                  entry.entryPriceMicroUsd,
                  curPrice,
                );
                const audit = activeAudits?.get(entry.tokenMint);
                const liveReserve = reserveByMint.get(entry.tokenMint);
                const isRuggedOrPaused =
                  (audit !== undefined && (audit.paused || audit.defaultAccountStateFrozen)) ||
                  (liveReserve !== undefined && liveReserve < minReserveCents / 100);

                if (isRuggedOrPaused) {
                  const haltReturnBps = returnBps ?? 0;
                  const haltRes = yield* Effect.result(
                    store.send(entry.formationKey, {
                      type: "haltSwarm",
                      outcomeReturnBps: haltReturnBps,
                      now: nowSec,
                    }),
                  );
                  if (haltRes._tag === "Success") {
                    yield* Effect.result(
                      persistence.resolveProofWallEntry(entry.formationKey, {
                        phase: "Invalidated",
                        outcomeReturnBps: haltReturnBps,
                        resolvedAt: nowSec,
                      }),
                    );
                    yield* syncFormationFromStore(
                      entry.formationKey,
                      currentStateForProof.swarmsByKey.get(entry.formationKey),
                      "BLOCKED",
                    );
                  }
                  continue;
                }

                const ageSec = nowSec - entry.confirmedAt;
                if (ageSec < AUTO_RESOLVE_AGE_SEC || returnBps === null) continue;

                const closeRes = yield* Effect.result(
                  store.send(entry.formationKey, {
                    type: "closeSwarmOutcome",
                    outcomeReturnBps: returnBps,
                    now: nowSec,
                  }),
                );
                if (closeRes._tag === "Success") {
                  yield* Effect.result(
                    persistence.resolveProofWallEntry(entry.formationKey, {
                      phase: "Exhausted",
                      outcomeReturnBps: returnBps,
                      resolvedAt: nowSec,
                    }),
                  );
                  yield* syncFormationFromStore(
                    entry.formationKey,
                    currentStateForProof.swarmsByKey.get(entry.formationKey),
                  );
                }
              }

              if (solPriceUsd !== null || sol24hChangePct !== null) {
                const updatedPulseState = yield* Ref.updateAndGet(stateRef, (prev) => ({
                  ...prev,
                  pulse: computeRegimePulse(
                    prev.pulse,
                    [...prev.swarmsByKey.values()],
                    prev.tape,
                    solPriceUsd,
                    sol24hChangePct,
                    nowIso,
                  ),
                }));
                yield* persistence.setMeta("regime_pulse", updatedPulseState.pulse, nowIso);
              }

              // Bounded PIT horizon resolution at end of Phase 1 (<= 2 Jupiter quotes, 0 CG credits)
              yield* resolveDuePitCrucibleHorizons(nowSec, ingestOpts);
            } else if (phase === 2) {
              // Phase 2 (11-12 CG credits + <=2 conditional RPC): interleaved proven-active / alpha / liquid-hot discovery + co-holder fallback + partitioned flows + bonus arrival path
              const isExcludedDiscoveryEntry = (
                mint: string,
                sym: string | null | undefined,
              ): boolean => {
                if (EXCLUDED_HOT_MINTS.has(mint)) return true;
                const upper = sym?.trim().toUpperCase();
                return upper !== undefined && upper.length > 0 && EXCLUDED_HOT_SYMBOLS.has(upper);
              };

              const provenActiveEntries: Array<{ readonly mint: string; readonly symbol: string }> =
                [];
              const provenActiveSeen = new Set<string>();
              for (const entry of stateBefore.provenActiveMints) {
                if (
                  !entry.mint ||
                  isExcludedDiscoveryEntry(entry.mint, entry.symbol) ||
                  provenActiveSeen.has(entry.mint)
                ) {
                  continue;
                }
                provenActiveSeen.add(entry.mint);
                provenActiveEntries.push(entry);
              }

              const alphaEntries: Array<{ readonly mint: string; readonly symbol: string }> = [];
              for (const entry of DISCOVERY_ALPHA_MINTS) {
                if (isExcludedDiscoveryEntry(entry.mint, entry.symbol)) continue;
                alphaEntries.push(entry);
              }

              const liquidHotEntries: Array<{ readonly mint: string; readonly symbol: string }> = [];
              const hotSeen = new Set<string>();
              for (const p of stateBefore.hotPools) {
                if (isExcludedHotPool(p)) continue;
                if (p.reserveInUsd < 100_000) continue;
                if (hotSeen.has(p.baseTokenMint)) continue;
                hotSeen.add(p.baseTokenMint);
                liquidHotEntries.push({
                  mint: p.baseTokenMint,
                  symbol: p.baseTokenSymbol ?? p.baseTokenMint.slice(0, 6),
                });
              }

              const discoveryTargets: Array<{ readonly mint: string; readonly symbol: string }> = [];
              const discoverySeen = new Set<string>();
              const pushDiscoveryTarget = (
                entry: { readonly mint: string; readonly symbol: string } | undefined,
              ) => {
                if (!entry || discoverySeen.has(entry.mint)) return;
                discoverySeen.add(entry.mint);
                discoveryTargets.push(entry);
              };
              const maxInterleave = Math.max(
                provenActiveEntries.length,
                alphaEntries.length,
                liquidHotEntries.length,
              );
              for (let i = 0; i < maxInterleave; i++) {
                pushDiscoveryTarget(provenActiveEntries[i]);
                pushDiscoveryTarget(liquidHotEntries[i]);
                pushDiscoveryTarget(alphaEntries[i]);
              }

              const rotatingTarget =
                discoveryTargets.length > 0
                  ? discoveryTargets[cycle % discoveryTargets.length]!
                  : null;
              const targetMint =
                rotatingTarget?.mint ??
                [...stateBefore.swarmsByKey.values()][0]?.tokenMint ??
                null;
              const sourceSymbol =
                rotatingTarget?.symbol ??
                [...stateBefore.swarmsByKey.values()][0]?.symbol ??
                null;

              if (targetMint !== null) {
                const topTraderSort =
                  cycle % 3 === 0
                    ? "realized_pnl_usd_desc"
                    : cycle % 3 === 1
                      ? "unrealized_pnl_usd_desc"
                      : "total_buy_usd_desc";
                const traders = yield* trySubrequest(
                  coingecko.getTokenTopTraders(targetMint, {
                    traders: 50,
                    sort: topTraderSort,
                    includeAddressLabel: true,
                    maxRetries: 0,
                  }),
                );

                // Check Neon directly for trader addresses absent from the bounded 400-row hydration window
                const traderAddrs = (traders ?? [])
                  .map((t) => t.address)
                  .filter((addr) => isAddress(addr));
                const directExistingMap =
                  traderAddrs.length > 0 && persistence.getWalletsByAddresses
                    ? yield* persistence.getWalletsByAddresses(traderAddrs)
                    : new Map<string, PersistedWalletRecord>();
                const resolveExistingWallet = (addr: string): LeaderboardWalletRow | undefined => {
                  const inMem = stateBefore.walletsByAddress.get(addr);
                  if (inMem && inMem.origin === "live") return inMem;
                  const fromDb = directExistingMap.get(addr);
                  if (fromDb) {
                    const normalized = normalizeWalletRow(fromDb.wallet, fromDb.origin);
                    return {
                      ...normalized,
                      scoredAt: normalized.scoredAt ?? fromDb.updatedAt,
                    };
                  }
                  return inMem;
                };

                const seenCandidateAddrs = new Set<string>();
                type TraderRow = NonNullable<typeof traders>[number];
                const strictUnseen: TraderRow[] = [];
                const strictSeed: TraderRow[] = [];
                const fallbackUnseen: TraderRow[] = [];
                const fallbackSeed: TraderRow[] = [];

                for (const t of traders ?? []) {
                  if (!isAddress(t.address) || seenCandidateAddrs.has(t.address)) continue;
                  const existingWallet = resolveExistingWallet(t.address);
                  if (isAlreadyScoredCurrent(existingWallet)) continue;
                  if (KNOWN_SOLANA_CEX_ADDRESSES.has(t.address)) continue;
                  const entityLabel = t.label ?? t.name;
                  if (
                    isDenylistedEntityLabel(entityLabel) ||
                    isKnownCexLabel(entityLabel) ||
                    isDenylistedEntityLabel(t.name) ||
                    isKnownCexLabel(t.name)
                  ) {
                    continue;
                  }
                  const totalSwaps = t.totalBuyCount + t.totalSellCount;
                  if (t.totalBuyCount < 1 || totalSwaps > 600) continue;
                  const hasTokenAmounts =
                    t.totalBuyTokenAmount > 0 || t.totalSellTokenAmount > 0;
                  const notOffDexDumping = hasTokenAmounts
                    ? t.totalBuyTokenAmount > 0 &&
                      t.totalSellTokenAmount <= 1.35 * t.totalBuyTokenAmount
                    : t.totalBuyUsd >= 500;
                  if (!notOffDexDumping) continue;

                  const effectiveProfitUsd = Math.max(t.realizedPnlUsd, t.unrealizedPnlUsd);
                  const isStrict =
                    t.totalBuyUsd >= 500 &&
                    (effectiveProfitUsd >= 500 ||
                      (topTraderSort === "total_buy_usd_desc" &&
                        t.totalBuyUsd >= 2_500 &&
                        t.realizedPnlUsd + t.unrealizedPnlUsd >= 0));
                  const isFallback =
                    !isStrict &&
                    t.totalBuyUsd >= 500 &&
                    (effectiveProfitUsd >= 250 ||
                      (topTraderSort === "total_buy_usd_desc" && t.totalBuyUsd >= 1_500));
                  if (!isStrict && !isFallback) continue;

                  seenCandidateAddrs.add(t.address);
                  if (isStrict) {
                    if (!existingWallet) strictUnseen.push(t);
                    else strictSeed.push(t);
                  } else {
                    if (!existingWallet) fallbackUnseen.push(t);
                    else fallbackSeed.push(t);
                  }
                }

                // Rank diversified human swing traders (<=250 swaps on this token first) ahead of high-churn accounts
                const rankSwingTrader = (a: TraderRow, b: TraderRow): number => {
                  const swapsA = a.totalBuyCount + a.totalSellCount;
                  const swapsB = b.totalBuyCount + b.totalSellCount;
                  const sweetA = swapsA <= 250 ? 1 : 0;
                  const sweetB = swapsB <= 250 ? 1 : 0;
                  if (sweetB !== sweetA) return sweetB - sweetA;
                  const pnlA = Math.max(a.realizedPnlUsd, a.unrealizedPnlUsd);
                  const pnlB = Math.max(b.realizedPnlUsd, b.unrealizedPnlUsd);
                  if (pnlB !== pnlA) return pnlB - pnlA;
                  return a.address.localeCompare(b.address);
                };
                strictUnseen.sort(rankSwingTrader);
                strictSeed.sort(rankSwingTrader);
                fallbackUnseen.sort(rankSwingTrader);
                fallbackSeed.sort(rankSwingTrader);

                interface DiscoveryCandidate {
                  readonly address: string;
                  readonly label: string | null;
                  readonly name: string | null;
                }

                // Reserve up to 2 of the 5 Phase 2 candidate slots for pre-epoch live wallets
                // so legacy pre-Phase-B wallets are proactively re-audited instead of rotting.
                const preEpochAuditCandidates: DiscoveryCandidate[] = [
                  ...stateBefore.walletsByAddress.values(),
                ]
                  .filter(
                    (w) =>
                      w.origin === "live" &&
                      !isAlreadyScoredCurrent(w) &&
                      isAddress(w.walletAddress) &&
                      !KNOWN_SOLANA_CEX_ADDRESSES.has(w.walletAddress) &&
                      !isDenylistedEntityLabel(w.label) &&
                      !isKnownCexLabel(w.label),
                  )
                  .sort(
                    (a, b) =>
                      b.realizedPnlUsd - a.realizedPnlUsd ||
                      a.walletAddress.localeCompare(b.walletAddress),
                  )
                  .slice(0, 2)
                  .map((w) => ({
                    address: w.walletAddress,
                    label: w.label,
                    name: w.label,
                  }));
                const preEpochAddrSet = new Set(preEpochAuditCandidates.map((c) => c.address));
                for (const addr of preEpochAddrSet) {
                  seenCandidateAddrs.add(addr);
                }

                const freshSlotBudget = Math.max(0, 5 - preEpochAuditCandidates.length);
                const topTraderCandidates: DiscoveryCandidate[] = [
                  ...strictUnseen,
                  ...strictSeed,
                  ...fallbackUnseen,
                  ...fallbackSeed,
                ]
                  .filter((t) => !preEpochAddrSet.has(t.address))
                  .slice(0, freshSlotBudget)
                  .map((t) => ({
                    address: t.address,
                    label: t.label,
                    name: t.name,
                  }));

                const candidates: DiscoveryCandidate[] = [
                  ...topTraderCandidates,
                  ...preEpochAuditCandidates,
                ];

                let directHolderExistingMap: ReadonlyMap<string, PersistedWalletRecord> = new Map();
                if (candidates.length < 5) {
                  const topHoldersRes = yield* trySubrequest(
                    coingecko.getTokenTopHolders(targetMint, {
                      holders: 40,
                      includePnlDetails: true,
                      maxRetries: 0,
                    }),
                  );
                  const holderAddrs = (topHoldersRes?.holders ?? [])
                    .map((h) => h.address)
                    .filter((addr) => isAddress(addr) && !seenCandidateAddrs.has(addr));
                  directHolderExistingMap =
                    holderAddrs.length > 0 && persistence.getWalletsByAddresses
                      ? yield* persistence.getWalletsByAddresses(holderAddrs)
                      : new Map<string, PersistedWalletRecord>();
                  const resolveHolderExisting = (addr: string): LeaderboardWalletRow | undefined => {
                    const inMem = stateBefore.walletsByAddress.get(addr);
                    if (inMem && inMem.origin === "live") return inMem;
                    const fromDb = directHolderExistingMap.get(addr) ?? directExistingMap.get(addr);
                    if (fromDb) {
                      const normalized = normalizeWalletRow(fromDb.wallet, fromDb.origin);
                      return {
                        ...normalized,
                        scoredAt: normalized.scoredAt ?? fromDb.updatedAt,
                      };
                    }
                    return inMem;
                  };
                  const holderPnlUnseen: DiscoveryCandidate[] = [];
                  const holderPnlSeed: DiscoveryCandidate[] = [];
                  const holderUnindexedUnseen: DiscoveryCandidate[] = [];
                  const holderUnindexedSeed: DiscoveryCandidate[] = [];
                  for (const h of topHoldersRes?.holders ?? []) {
                    if (!isAddress(h.address) || seenCandidateAddrs.has(h.address)) continue;
                    const existingWallet = resolveHolderExisting(h.address);
                    if (isAlreadyScoredCurrent(existingWallet)) continue;
                    if (KNOWN_SOLANA_CEX_ADDRESSES.has(h.address)) continue;
                    if (isDenylistedEntityLabel(h.label) || isKnownCexLabel(h.label)) continue;
                    if ((h.percentage ?? 0) > 5) continue;
                    const totalSwaps = (h.totalBuyCount ?? 0) + (h.totalSellCount ?? 0);
                    const isTier1 =
                      (h.totalBuyCount ?? 0) >= 1 &&
                      totalSwaps <= 600 &&
                      ((h.realizedPnlUsd ?? 0) >= 500 ||
                        (h.unrealizedPnlUsd ?? 0) >= 500 ||
                        (h.valueUsd ?? 0) >= 25_000);
                    const isTier2 =
                      !isTier1 &&
                      h.totalBuyCount === null &&
                      h.percentage !== null &&
                      h.percentage <= 2.5 &&
                      (h.valueUsd ?? 0) >= 10_000 &&
                      (h.valueUsd ?? 0) <= 25_000_000;
                    if (!isTier1 && !isTier2) continue;
                    seenCandidateAddrs.add(h.address);
                    const holderCandidate: DiscoveryCandidate = {
                      address: h.address,
                      label: h.label,
                      name: h.label,
                    };
                    if (isTier1) {
                      if (!existingWallet) holderPnlUnseen.push(holderCandidate);
                      else holderPnlSeed.push(holderCandidate);
                    } else {
                      if (!existingWallet) holderUnindexedUnseen.push(holderCandidate);
                      else holderUnindexedSeed.push(holderCandidate);
                    }
                  }
                  for (const holderCandidate of [
                    ...holderPnlUnseen,
                    ...holderPnlSeed,
                    ...holderUnindexedUnseen,
                    ...holderUnindexedSeed,
                  ]) {
                    if (candidates.length >= 5) break;
                    candidates.push(holderCandidate);
                  }
                }

                if (candidates.length < 5) {
                  const tapeAppearanceCount = new Map<string, number>();
                  for (const row of stateBefore.tape) {
                    tapeAppearanceCount.set(
                      row.walletAddress,
                      (tapeAppearanceCount.get(row.walletAddress) ?? 0) + 1,
                    );
                  }
                  const tapeBuyerAddrSet = new Set<string>();
                  for (const row of stateBefore.tape) {
                    if (row.isAnomalous || row.kind !== "buy") continue;
                    const addr = row.walletAddress;
                    if (!isAddress(addr) || seenCandidateAddrs.has(addr)) continue;
                    if (KNOWN_SOLANA_CEX_ADDRESSES.has(addr)) continue;
                    if ((tapeAppearanceCount.get(addr) ?? 0) > 6) continue;
                    if (!Number.isFinite(row.volumeInUsd) || row.volumeInUsd < 500) continue;
                    const inMem = stateBefore.walletsByAddress.get(addr);
                    if (inMem && inMem.origin === "live") continue;
                    if (directExistingMap.has(addr) || directHolderExistingMap.has(addr)) continue;
                    tapeBuyerAddrSet.add(addr);
                  }
                  const tapeBuyerAddrs = [...tapeBuyerAddrSet];
                  const directTapeExistingMap =
                    tapeBuyerAddrs.length > 0 && persistence.getWalletsByAddresses
                      ? yield* persistence.getWalletsByAddresses(tapeBuyerAddrs)
                      : new Map<string, PersistedWalletRecord>();
                  const resolveTapeExisting = (addr: string): LeaderboardWalletRow | undefined => {
                    const inMem = stateBefore.walletsByAddress.get(addr);
                    if (inMem && inMem.origin === "live") return inMem;
                    const fromDb =
                      directTapeExistingMap.get(addr) ??
                      directHolderExistingMap.get(addr) ??
                      directExistingMap.get(addr);
                    if (fromDb) {
                      const normalized = normalizeWalletRow(fromDb.wallet, fromDb.origin);
                      return {
                        ...normalized,
                        scoredAt: normalized.scoredAt ?? fromDb.updatedAt,
                      };
                    }
                    return inMem;
                  };
                  const maxBuyUsdByWallet = new Map<string, number>();
                  for (const row of stateBefore.tape) {
                    if (row.isAnomalous || row.kind !== "buy") continue;
                    const addr = row.walletAddress;
                    if (!isAddress(addr) || seenCandidateAddrs.has(addr)) continue;
                    const existingWallet = resolveTapeExisting(addr);
                    if (isAlreadyScoredCurrent(existingWallet)) continue;
                    if (KNOWN_SOLANA_CEX_ADDRESSES.has(addr)) continue;
                    if (
                      isDenylistedEntityLabel(existingWallet?.label) ||
                      isKnownCexLabel(existingWallet?.label)
                    ) {
                      continue;
                    }
                    if ((tapeAppearanceCount.get(addr) ?? 0) > 6) continue;
                    if (!Number.isFinite(row.volumeInUsd) || row.volumeInUsd < 500) continue;
                    const prevMax = maxBuyUsdByWallet.get(addr) ?? 0;
                    if (row.volumeInUsd > prevMax) {
                      maxBuyUsdByWallet.set(addr, row.volumeInUsd);
                    }
                  }
                  const sortedTapeBuyers = [...maxBuyUsdByWallet.entries()].sort(
                    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
                  );
                  for (const [addr] of sortedTapeBuyers) {
                    if (candidates.length >= 5) break;
                    seenCandidateAddrs.add(addr);
                    candidates.push({ address: addr, label: null, name: null });
                  }
                }

                const newlyScoredRaw: Array<{
                  scored: SmartWalletScore;
                  readonly pnl: WalletPnlResult;
                  funder: FirstFunderResult | null;
                  readonly label: string | null;
                  readonly tradesPage: OnchainTradesPage;
                  readonly tokenSymbols: ReadonlyMap<string, string>;
                }> = [];

                const knownPricesPhase2 = new Map<string, number>();
                for (const [m, meta] of stateBefore.tokenMetaByMint.entries()) {
                  if (meta.priceUsd !== null && meta.priceUsd > 0) {
                    knownPricesPhase2.set(m, meta.priceUsd);
                  }
                }
                for (const [m, rwa] of stateBefore.rwasByMint.entries()) {
                  if (rwa.priceUsd !== null && rwa.priceUsd > 0) {
                    knownPricesPhase2.set(m, rwa.priceUsd);
                  }
                }

                for (const candidate of candidates) {
                  if (subrequests + 2 > MAX_SUBREQUESTS_PER_TICK) break;
                  const pnl = yield* trySubrequest(
                    coingecko.getWalletPnl(candidate.address, {
                      perPage: 300,
                      bucket: "global",
                      maxRetries: 0,
                    }),
                  );
                  if (!pnl) continue;
                  const tradesPage = yield* trySubrequest(
                    coingecko.getWalletTrades(candidate.address, {
                      includeAnomalous: true,
                      perPage: 100,
                      bucket: "global",
                      maxRetries: 0,
                    }),
                  );
                  if (tradesPage === null) continue;

                  const label = candidate.label ?? candidate.name ?? null;
                  const scored = scoreSmartWallet(pnl, tradesPage, undefined, label, {
                    rpcHeldBalances: null,
                    tokenPricesByMint: knownPricesPhase2,
                    nowSec,
                  });
                  const funder = yield* persistence.getFunderCache(candidate.address);

                  const tokenSymbols = new Map<string, string>();
                  for (const stat of pnl.tokenStats) {
                    if (stat.symbol) {
                      tokenSymbols.set(stat.address, stat.symbol);
                    }
                  }

                  newlyScoredRaw.push({ scored, pnl, funder, label, tradesPage, tokenSymbols });
                }

                // Reserve headroom for due PIT horizon resolution (<= 2 Jupiter quotes) before RPC passes
                const duePitQuotesPhase2 = yield* countDuePitQuotes(nowSec);
                let funderRpcLookupsThisTick = 0;

                // Post-CG RPC pass: prioritize candidates passing ALL non-MTM quantitative gates for RPC held-bag MTM (+2 RPC)
                // and first-funder lookup (+4 RPC), then spend any remaining headroom on other UNMEASURED MTM candidates,
                // while keeping subrequests <= 18.
                const passesNonMtmGates = (s: SmartWalletScore): boolean =>
                  s.epistemicVerdict === "UNMEASURED" &&
                  s.heldBagMtmStatus === "UNMEASURED" &&
                  s.avgHoldSec !== null &&
                  s.avgHoldSec >= minAvgHoldSec &&
                  s.tradesPerDay !== null &&
                  s.tradesPerDay >= minTradesPerDay &&
                  s.tradesPerDay <= maxTradesPerDay &&
                  s.profitFactor !== null &&
                  s.profitFactorBps >= minProfitFactorBps &&
                  s.g2CurrencyStatus === "PASS" &&
                  s.decidedTokens >= minDecidedTokens &&
                  s.realizedPnlCents >= minRealizedPnlCents &&
                  s.top1ConcentrationBps <= maxTop1ConcentrationBps &&
                  s.recentClosedLots14d >= minRecentClosedLots14d &&
                  s.anomalousBps <= maxAnomalousBps;

                const prioritizedForRpc = [...newlyScoredRaw].sort(
                  (a, b) =>
                    (passesNonMtmGates(b.scored) ? 1 : 0) -
                    (passesNonMtmGates(a.scored) ? 1 : 0),
                );

                for (const item of prioritizedForRpc) {
                  const needsOnlyRpcMtm =
                    item.scored.epistemicVerdict === "UNMEASURED" &&
                    item.scored.heldBagMtmStatus === "UNMEASURED" &&
                    item.scored.avgHoldSec !== null &&
                    item.scored.tradesPerDay !== null &&
                    item.scored.profitFactor !== null &&
                    item.scored.g2CurrencyStatus === "PASS" &&
                    item.scored.decidedTokens >= minDecidedTokens;

                  if (
                    needsOnlyRpcMtm &&
                    subrequests + 2 + duePitQuotesPhase2 <= MAX_SUBREQUESTS_PER_TICK
                  ) {
                    subrequests += 1; // Reserve 2 total subrequests (SPL + Token-2022)
                    const rpcHeld = yield* trySubrequest(
                      solanaRpc.getWalletTokenAccounts(item.scored.walletAddress, {
                        maxAttempts: 1,
                      }),
                    );
                    if (rpcHeld !== null) {
                      item.scored = scoreSmartWallet(
                        item.pnl,
                        item.tradesPage,
                        undefined,
                        item.label,
                        {
                          rpcHeldBalances: rpcHeld,
                          tokenPricesByMint: knownPricesPhase2,
                          nowSec,
                        },
                      );
                    }
                  }

                  if (
                    item.funder === null &&
                    item.scored.epistemicVerdict === "ACTIVE_VERIFIED" &&
                    funderRpcLookupsThisTick < 1 &&
                    subrequests + 5 + duePitQuotesPhase2 <= MAX_SUBREQUESTS_PER_TICK
                  ) {
                    funderRpcLookupsThisTick += 1;
                    subrequests += 4; // Reserve multi-hop RPC headroom (5 total with trySubrequest; fits 1+10+2+5=18 on 5-candidate ticks)
                    const liveFunder = yield* trySubrequest(
                      solanaRpc.findFirstSolFunder(item.scored.walletAddress, {
                        maxPages: 1,
                        pageLimit: 500,
                        maxDepth: 2,
                        maxTxInspect: 3,
                        maxAttempts: 1,
                        cexAddresses: KNOWN_SOLANA_CEX_ADDRESSES,
                      }),
                    );
                    if (liveFunder !== null) {
                      item.funder = liveFunder;
                      yield* persistence.setFunderCache(liveFunder);
                    }
                  }
                }

                if (newlyScoredRaw.length > 0) {
                  const newlyScoredAddresses = new Set(
                    newlyScoredRaw.map((item) => item.scored.walletAddress),
                  );
                  const arrivalSnapshots = new Map<string, { ts: number; volumeUsd: number }>();
                  for (const row of stateBefore.tape) {
                    if (row.isAnomalous || row.tokenMint !== targetMint) continue;
                    const vol = Number.isFinite(row.volumeInUsd) ? row.volumeInUsd : 0;
                    if (vol <= 0) continue;
                    const rowTs = Math.max(1, parseTimestampSec(row.blockTimestamp, nowSec));
                    const prev = arrivalSnapshots.get(row.walletAddress);
                    if (!prev || rowTs >= prev.ts) {
                      arrivalSnapshots.set(row.walletAddress, { ts: rowTs, volumeUsd: vol });
                    }
                  }
                  for (const item of newlyScoredRaw) {
                    for (const trade of item.tradesPage.trades) {
                      if (trade.isAnomalous) continue;
                      const tradeMint =
                        trade.kind === "buy"
                          ? (trade.toTokenAddress ?? trade.fromTokenAddress)
                          : (trade.fromTokenAddress ?? trade.toTokenAddress);
                      if (tradeMint !== targetMint) continue;
                      const vol = Number.isFinite(trade.volumeInUsd) ? trade.volumeInUsd : 0;
                      if (vol <= 0) continue;
                      const tradeTs = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                      const prev = arrivalSnapshots.get(item.scored.walletAddress);
                      if (!prev || tradeTs >= prev.ts) {
                        arrivalSnapshots.set(item.scored.walletAddress, {
                          ts: tradeTs,
                          volumeUsd: vol,
                        });
                      }
                    }
                  }

                  const funderInputs: FirstFunderResult[] = [];
                  const knownLabels = new Map<string, string | null>();
                  const addFunderLabels = (
                    funderAddr: string | null | undefined,
                    rootFunderAddr: string | null | undefined,
                  ) => {
                    if (funderAddr && !knownLabels.has(funderAddr)) {
                      const fRow = stateBefore.walletsByAddress.get(funderAddr);
                      if (fRow?.label) knownLabels.set(funderAddr, fRow.label);
                    }
                    if (rootFunderAddr && !knownLabels.has(rootFunderAddr)) {
                      const rRow = stateBefore.walletsByAddress.get(rootFunderAddr);
                      if (rRow?.label) knownLabels.set(rootFunderAddr, rRow.label);
                    }
                  };
                  for (const existing of stateBefore.walletsByAddress.values()) {
                    if (newlyScoredAddresses.has(existing.walletAddress)) continue;
                    knownLabels.set(existing.walletAddress, existing.label);
                    addFunderLabels(existing.funderAddress, existing.rootFunderAddress);
                    if (
                      existing.funderAddress !== null ||
                      existing.rootFunderAddress !== null ||
                      arrivalSnapshots.has(existing.walletAddress)
                    ) {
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
                  }
                  for (const item of newlyScoredRaw) {
                    knownLabels.set(item.scored.walletAddress, item.label);
                    addFunderLabels(item.funder?.funderAddress, item.funder?.rootFunderAddress);
                    if (item.funder !== null) {
                      funderInputs.push(item.funder);
                    } else if (arrivalSnapshots.has(item.scored.walletAddress)) {
                      funderInputs.push({
                        walletAddress: item.scored.walletAddress,
                        funderAddress: null,
                        rootFunderAddress: null,
                        hopChain: [],
                        fundingSignature: null,
                        fundingBlockTime: null,
                        fundingLamports: null,
                        historyTruncated: false,
                        signaturesScanned: 0,
                        method: "none",
                      });
                    }
                  }
                  const clusterSummary = clusterWalletsByFunder(funderInputs, knownLabels, {
                    arrivalSnapshots,
                  });
                  const clusterByWallet = new Map(
                    clusterSummary.assignments.map((a) => [a.walletAddress, a]),
                  );

                  const newlyScored: LeaderboardWalletRow[] = newlyScoredRaw.map((item) => {
                    const baseRow = toLeaderboardRow(
                      item.scored,
                      item.funder,
                      item.label,
                      sourceSymbol,
                      "live",
                      nowIso,
                    );
                    const assignment = clusterByWallet.get(item.scored.walletAddress);
                    return assignment
                      ? { ...baseRow, funderClusterId: assignment.funderClusterId }
                      : baseRow;
                  });

                  const walletRecords: PersistedWalletRecord[] = newlyScored.map((row) => ({
                    wallet: row,
                    origin: "live",
                    discoveredAt: nowIso,
                    updatedAt: nowIso,
                  }));
                  yield* persistence.upsertWallets(walletRecords);
                  const refreshedWalletStats = persistence.getWalletStats
                    ? yield* persistence.getWalletStats()
                    : null;

                  const stateAfterDiscovery = yield* Ref.updateAndGet(stateRef, (prev) => {
                    const nextWallets = new Map(prev.walletsByAddress);
                    for (const row of newlyScored) {
                      nextWallets.set(row.walletAddress, row);
                    }
                    const nextStats = refreshedWalletStats ?? prev.walletStats;
                    return {
                      ...prev,
                      walletsByAddress: nextWallets,
                      walletStats: nextStats,
                      funnel: computeUniverseFunnelWithSqlStats(
                        [...nextWallets.values()],
                        nextStats,
                        prev.persistedSeedWalletAddresses,
                      ),
                      lastWalletDiscoveryAt: nowIso,
                    };
                  });

                  // Zero-extra-credit partitioned token flows persistence (proven AND rejected candidates)
                  const hotPoolByMint = new Map<string, MegafilterPool>();
                  for (const p of stateAfterDiscovery.hotPools) {
                    if (!hotPoolByMint.has(p.baseTokenMint)) {
                      hotPoolByMint.set(p.baseTokenMint, p);
                    }
                  }

                  const phase2Flows: PersistedTokenFlowRow[] = [];
                  for (const item of newlyScoredRaw) {
                    const scoredRow = stateAfterDiscovery.walletsByAddress.get(
                      item.scored.walletAddress,
                    );
                    const flowBucket = classifyFlowBucket(scoredRow);
                    if (flowBucket === null) continue;
                    for (const trade of item.tradesPage.trades) {
                      if (trade.isAnomalous) continue;
                      if (trade.kind !== "buy" && trade.kind !== "sell") continue;
                      const tokenMint =
                        trade.kind === "buy"
                          ? (trade.toTokenAddress ?? trade.fromTokenAddress)
                          : (trade.fromTokenAddress ?? trade.toTokenAddress);
                      if (!tokenMint) continue;
                      if (
                        EXCLUDED_HOT_MINTS.has(tokenMint) &&
                        !CURATED_RWA_BY_MINT.has(tokenMint)
                      ) {
                        continue;
                      }
                      const vol = roundUsd2(Math.max(0, trade.volumeInUsd));
                      if (!Number.isFinite(vol) || vol <= 0) continue;
                      const blockTs = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                      const tokenSymbol =
                        item.tokenSymbols.get(tokenMint) ??
                        CURATED_RWA_BY_MINT.get(tokenMint)?.symbol ??
                        stateAfterDiscovery.tokenMetaByMint.get(tokenMint)?.symbol ??
                        hotPoolByMint.get(tokenMint)?.baseTokenSymbol ??
                        (tokenMint === targetMint ? sourceSymbol : null) ??
                        tokenMint.slice(0, 6);
                      const flowId =
                        trade.id && trade.id.length > 0
                          ? `live:${trade.id}`
                          : `live:${item.scored.walletAddress}:${trade.txHash}:${tokenMint}:${trade.kind}`;
                      phase2Flows.push({
                        flowId,
                        walletAddress: item.scored.walletAddress,
                        tokenMint,
                        tokenSymbol,
                        kind: trade.kind,
                        volumeUsd: vol,
                        blockTs,
                        origin: "live",
                        recordedAt: nowIso,
                        bucket: flowBucket,
                      });
                    }
                  }
                  if (phase2Flows.length > 0) {
                    yield* persistence.recordTokenFlows(phase2Flows);
                  }

                  // Zero-extra-credit bonus arrival & PIT Crucible path from ACTIVE_VERIFIED and PARTIAL_OFF_DEX trades
                  const bonusTradesByMint = new Map<string, OnchainTradeRow[]>();
                  for (const item of newlyScoredRaw) {
                    if (
                      item.scored.epistemicVerdict !== "ACTIVE_VERIFIED" &&
                      item.scored.epistemicVerdict !== "PARTIAL_OFF_DEX"
                    ) {
                      continue;
                    }
                    for (const trade of item.tradesPage.trades) {
                      if (trade.isAnomalous) continue;
                      if (trade.kind !== "buy" && trade.kind !== "sell") continue;
                      const tokenMint =
                        trade.kind === "buy"
                          ? (trade.toTokenAddress ?? trade.fromTokenAddress)
                          : (trade.fromTokenAddress ?? trade.toTokenAddress);
                      if (!tokenMint || EXCLUDED_HOT_MINTS.has(tokenMint)) continue;
                      if (
                        !hotPoolByMint.has(tokenMint) &&
                        !stateAfterDiscovery.tokenMetaByMint.has(tokenMint)
                      ) {
                        continue;
                      }
                      const tradeTsSec = parseTimestampSec(trade.blockTimestamp, 0);
                      if (
                        tradeTsSec <= 0 ||
                        nowSec - tradeTsSec > defaultWindowSec ||
                        tradeTsSec > nowSec + 300
                      ) {
                        continue;
                      }
                      const normalizedTrade: OnchainTradeRow = {
                        ...trade,
                        txFromAddress: item.scored.walletAddress,
                      };
                      const list = bonusTradesByMint.get(tokenMint);
                      if (list) {
                        list.push(normalizedTrade);
                      } else {
                        bonusTradesByMint.set(tokenMint, [normalizedTrade]);
                      }
                    }
                  }

                  for (const [mint, bonusTrades] of bonusTradesByMint.entries()) {
                    const existingHotPool = hotPoolByMint.get(mint);
                    let poolMeta: MegafilterPool;
                    if (existingHotPool) {
                      poolMeta = existingHotPool;
                    } else {
                      const meta = stateAfterDiscovery.tokenMetaByMint.get(mint)!;
                      poolMeta = {
                        id: `meta:${mint}`,
                        poolAddress: meta.poolAddress,
                        name: meta.name ?? meta.symbol,
                        dexId: meta.dexId,
                        baseTokenMint: mint,
                        baseTokenSymbol: meta.symbol,
                        baseTokenName: meta.name,
                        baseTokenDecimals: null,
                        quoteTokenMint: USDC_MINT,
                        baseTokenPriceUsd: meta.priceUsd,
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
                    yield* ingestTokenTradesIntoTapeAndSwarms(poolMeta, bonusTrades, nowIso, {
                      ...ingestOpts,
                      skipFlowPersistence: true,
                    });
                    tapeUpdated = true;
                  }
                }
              }

              // Bounded PIT horizon resolution at end of Phase 2 (<= 2 Jupiter quotes, 0 CG credits)
              yield* resolveDuePitCrucibleHorizons(nowSec, ingestOpts);
            } else {
              // Phase 3 (9 CG credits + 1 RPC): 2 rotating hot pools + 6 rotating ACTIVE_VERIFIED/PARTIAL_OFF_DEX wallets + 1 batched token metadata hydration + epoch/slot + PIT horizon resolution
              const nextPools = selectRotatingPools(stateBefore.hotPools, cycle * 6 + 4, 2);
              for (const pool of nextPools) {
                const page = yield* trySubrequest(
                  coingecko.getTokenTrades(pool.baseTokenMint, {
                    tradingPeriod: "1d",
                    perPage: 100,
                    tradeVolumeInUsdGreaterThan: 500,
                    includeAnomalous: true,
                    maxRetries: 0,
                  }),
                );
                if (page && page.trades.length > 0) {
                  yield* ingestTokenTradesIntoTapeAndSwarms(
                    pool,
                    page.trades,
                    nowIso,
                    ingestOpts,
                  );
                  tapeUpdated = true;
                }
              }

              const sortRadarWallet = (a: LeaderboardWalletRow, b: LeaderboardWalletRow): number =>
                ((b.tradesPerDay ?? 0) > 1 ? 1 : 0) - ((a.tradesPerDay ?? 0) > 1 ? 1 : 0) ||
                (b.tradesPerDay ?? 0) - (a.tradesPerDay ?? 0) ||
                (b.scoredAt ?? "").localeCompare(a.scoredAt ?? "") ||
                b.skillScore - a.skillScore ||
                a.walletAddress.localeCompare(b.walletAddress);

              const requireLiveRadarOrigin = hasLiveWalletCohort(stateBefore);
              const activeVerifiedWallets = [...stateBefore.walletsByAddress.values()]
                .filter(
                  (w) =>
                    isWalletEligibleForLiveSignals(w, requireLiveRadarOrigin) &&
                    w.epistemicVerdict === "ACTIVE_VERIFIED" &&
                    w.proven,
                )
                .sort(sortRadarWallet);
              const partialOffDexWallets = [...stateBefore.walletsByAddress.values()]
                .filter(
                  (w) =>
                    isWalletEligibleForLiveSignals(w, requireLiveRadarOrigin) &&
                    w.epistemicVerdict === "PARTIAL_OFF_DEX",
                )
                .sort(sortRadarWallet);

              const pickRotating = (
                list: ReadonlyArray<LeaderboardWalletRow>,
                count: number,
                offsetMult: number,
              ): LeaderboardWalletRow[] => {
                if (list.length === 0 || count <= 0) return [];
                const take = Math.min(count, list.length);
                const start = (((cycle * offsetMult) % list.length) + list.length) % list.length;
                const out: LeaderboardWalletRow[] = [];
                for (let i = 0; i < take; i++) {
                  out.push(list[(start + i) % list.length]!);
                }
                return out;
              };

              const selectedRadarWallets: LeaderboardWalletRow[] = [];
              const selectedRadarSet = new Set<string>();
              const pushRadarWallet = (w: LeaderboardWalletRow) => {
                if (selectedRadarWallets.length >= 6 || selectedRadarSet.has(w.walletAddress)) {
                  return;
                }
                selectedRadarSet.add(w.walletAddress);
                selectedRadarWallets.push(w);
              };

              if (activeVerifiedWallets.length > 0 && partialOffDexWallets.length > 0) {
                for (const w of pickRotating(activeVerifiedWallets, 4, 4)) pushRadarWallet(w);
                for (const w of pickRotating(partialOffDexWallets, 2, 2)) pushRadarWallet(w);
                for (const w of pickRotating(activeVerifiedWallets, 6, 4)) pushRadarWallet(w);
                for (const w of pickRotating(partialOffDexWallets, 6, 2)) pushRadarWallet(w);
              } else if (activeVerifiedWallets.length > 0) {
                for (const w of pickRotating(activeVerifiedWallets, 6, 6)) pushRadarWallet(w);
              } else {
                for (const w of pickRotating(partialOffDexWallets, 6, 6)) pushRadarWallet(w);
              }

              const stateForRadar = yield* Ref.get(stateRef);
              const radarHotPoolByMint = new Map<string, MegafilterPool>();
              for (const p of stateForRadar.hotPools) {
                if (!radarHotPoolByMint.has(p.baseTokenMint)) {
                  radarHotPoolByMint.set(p.baseTokenMint, p);
                }
              }

              const isExcludedRadarSymbol = (
                mint: string,
                sym: string | null | undefined,
              ): boolean => {
                if (CURATED_RWA_BY_MINT.has(mint)) return false;
                const upper = sym?.trim().toUpperCase();
                return upper !== undefined && upper.length > 0 && EXCLUDED_HOT_SYMBOLS.has(upper);
              };

              const extractedProvenTrades: Array<{
                readonly wallet: LeaderboardWalletRow;
                readonly tokenMint: string;
                readonly trade: OnchainTradeRow;
              }> = [];
              const mintsToHydrateSet = new Set<string>();

              for (const w of selectedRadarWallets) {
                const page = yield* trySubrequest(
                  coingecko.getWalletTrades(w.walletAddress, {
                    includeAnomalous: true,
                    perPage: 25,
                    bucket: "global",
                    maxRetries: 0,
                  }),
                );
                if (!page || page.trades.length === 0) continue;
                for (const trade of page.trades) {
                  if (trade.isAnomalous) continue;
                  if (trade.kind !== "buy" && trade.kind !== "sell") continue;
                  const tokenMint =
                    trade.kind === "buy"
                      ? (trade.toTokenAddress ?? trade.fromTokenAddress)
                      : (trade.fromTokenAddress ?? trade.toTokenAddress);
                  if (!tokenMint) continue;
                  if (
                    EXCLUDED_HOT_MINTS.has(tokenMint) &&
                    !CURATED_RWA_BY_MINT.has(tokenMint)
                  ) {
                    continue;
                  }
                  const knownSymbol =
                    CURATED_RWA_BY_MINT.get(tokenMint)?.symbol ??
                    radarHotPoolByMint.get(tokenMint)?.baseTokenSymbol ??
                    stateForRadar.tokenMetaByMint.get(tokenMint)?.symbol ??
                    null;
                  if (isExcludedRadarSymbol(tokenMint, knownSymbol)) continue;

                  const normalizedTrade: OnchainTradeRow = {
                    ...trade,
                    txFromAddress: w.walletAddress,
                  };

                  extractedProvenTrades.push({
                    wallet: w,
                    tokenMint,
                    trade: normalizedTrade,
                  });
                }
              }

              // Prioritize mints traded inside the active 4h window (defaultWindowSec) before
              // backfilling older 30d mints so fresh 4h swarm candidates are never starved.
              const hydrationPriority = [...extractedProvenTrades]
                .map((item) => {
                  const tsSec = Math.max(1, parseTimestampSec(item.trade.blockTimestamp, nowSec));
                  const inActiveWindow = nowSec - tsSec <= defaultWindowSec;
                  return { tokenMint: item.tokenMint, tsSec, inActiveWindow };
                })
                .sort(
                  (a, b) =>
                    (b.inActiveWindow ? 1 : 0) - (a.inActiveWindow ? 1 : 0) || b.tsSec - a.tsSec,
                );
              for (const item of hydrationPriority) {
                if (mintsToHydrateSet.size >= 15) break;
                if (!isAddress(item.tokenMint)) continue;
                const existingMeta = stateForRadar.tokenMetaByMint.get(item.tokenMint);
                if (
                  !existingMeta ||
                  existingMeta.reserveInUsd <= 0 ||
                  existingMeta.priceUsd === null
                ) {
                  mintsToHydrateSet.add(item.tokenMint);
                }
              }

              const mintsToHydrate = [...mintsToHydrateSet];
              if (mintsToHydrate.length > 0) {
                const multiRows = yield* trySubrequest(
                  coingecko.getTokensMulti(mintsToHydrate, { maxRetries: 0 }),
                );
                if (multiRows && multiRows.length > 0) {
                  yield* Ref.update(stateRef, (prev) => {
                    const nextMeta = new Map(prev.tokenMetaByMint);
                    for (const row of multiRows) {
                      const prevMeta = nextMeta.get(row.address);
                      nextMeta.set(row.address, {
                        mint: row.address,
                        symbol: row.symbol ?? prevMeta?.symbol ?? row.address.slice(0, 6),
                        name: row.name ?? prevMeta?.name ?? null,
                        poolAddress: prevMeta?.poolAddress ?? row.address,
                        dexId: prevMeta?.dexId ?? null,
                        priceUsd: row.priceUsd ?? prevMeta?.priceUsd ?? null,
                        reserveInUsd: row.totalReserveInUsd ?? prevMeta?.reserveInUsd ?? 0,
                        gtScore: row.gtScore ?? prevMeta?.gtScore ?? null,
                      });
                    }
                    return {
                      ...prev,
                      tokenMetaByMint: nextMeta,
                    };
                  });
                }
              }

              const stateAfterHydrate = yield* Ref.get(stateRef);
              const provenPhase3Flows: PersistedTokenFlowRow[] = [];
              const provenTradesByMint = new Map<string, OnchainTradeRow[]>();
              const newestBoughtCandidates: Array<{
                readonly mint: string;
                readonly symbol: string;
                readonly tsSec: number;
              }> = [];

              for (const item of extractedProvenTrades) {
                const { wallet, tokenMint, trade } = item;
                if (trade.kind !== "buy" && trade.kind !== "sell") continue;
                const hotPool = radarHotPoolByMint.get(tokenMint);
                const meta = stateAfterHydrate.tokenMetaByMint.get(tokenMint);
                const tokenSymbol =
                  CURATED_RWA_BY_MINT.get(tokenMint)?.symbol ??
                  hotPool?.baseTokenSymbol ??
                  meta?.symbol ??
                  tokenMint.slice(0, 6);
                if (isExcludedRadarSymbol(tokenMint, tokenSymbol)) continue;

                const blockTs = Math.max(1, parseTimestampSec(trade.blockTimestamp, nowSec));
                const vol = roundUsd2(Math.max(0, trade.volumeInUsd));
                const radarFlowBucket = classifyFlowBucket(wallet);
                if (radarFlowBucket !== null && Number.isFinite(vol) && vol > 0) {
                  const flowId =
                    trade.id && trade.id.length > 0
                      ? `live:${trade.id}`
                      : `live:${wallet.walletAddress}:${trade.txHash}:${tokenMint}:${trade.kind}`;
                  provenPhase3Flows.push({
                    flowId,
                    walletAddress: wallet.walletAddress,
                    tokenMint,
                    tokenSymbol,
                    kind: trade.kind,
                    volumeUsd: vol,
                    blockTs,
                    origin: "live",
                    recordedAt: nowIso,
                    bucket: radarFlowBucket,
                  });
                }

                const grouped = provenTradesByMint.get(tokenMint);
                if (grouped) {
                  grouped.push(trade);
                } else {
                  provenTradesByMint.set(tokenMint, [trade]);
                }

                if (
                  wallet.epistemicVerdict === "ACTIVE_VERIFIED" &&
                  trade.kind === "buy" &&
                  !EXCLUDED_HOT_MINTS.has(tokenMint) &&
                  !EXCLUDED_HOT_SYMBOLS.has(tokenSymbol.trim().toUpperCase())
                ) {
                  const hasVerifiedReserve =
                    hotPool !== undefined
                      ? hotPool.reserveInUsd >= 50_000
                      : meta !== undefined && meta.reserveInUsd >= 50_000;
                  if (hasVerifiedReserve) {
                    newestBoughtCandidates.push({
                      mint: tokenMint,
                      symbol: tokenSymbol,
                      tsSec: blockTs,
                    });
                  }
                }
              }

              if (provenPhase3Flows.length > 0) {
                yield* persistence.recordTokenFlows(provenPhase3Flows);
              }

              for (const [mint, trades] of provenTradesByMint.entries()) {
                const existingHotPool = radarHotPoolByMint.get(mint);
                const meta = stateAfterHydrate.tokenMetaByMint.get(mint);
                if (!existingHotPool && !meta) continue;
                let poolMeta: MegafilterPool;
                if (existingHotPool) {
                  poolMeta = existingHotPool;
                } else {
                  const safeMeta = meta!;
                  const tradePoolAddress =
                    safeMeta.poolAddress !== mint
                      ? safeMeta.poolAddress
                      : (trades.find((t) => t.poolAddress !== null)?.poolAddress ??
                        safeMeta.poolAddress);
                  const tradeDexId =
                    safeMeta.dexId ??
                    trades.find((t) => t.poolDex !== null)?.poolDex ??
                    null;
                  poolMeta = {
                    id: `meta:${mint}`,
                    poolAddress: tradePoolAddress,
                    name: safeMeta.name ?? safeMeta.symbol,
                    dexId: tradeDexId,
                    baseTokenMint: mint,
                    baseTokenSymbol: safeMeta.symbol,
                    baseTokenName: safeMeta.name,
                    baseTokenDecimals: null,
                    quoteTokenMint: USDC_MINT,
                    baseTokenPriceUsd: safeMeta.priceUsd,
                    reserveInUsd: safeMeta.reserveInUsd,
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
                yield* ingestTokenTradesIntoTapeAndSwarms(poolMeta, trades, nowIso, {
                  ...ingestOpts,
                  skipFlowPersistence: true,
                });
                tapeUpdated = true;
              }

              if (newestBoughtCandidates.length > 0) {
                newestBoughtCandidates.sort(
                  (a, b) => b.tsSec - a.tsSec || a.mint.localeCompare(b.mint),
                );
                const nextActiveMints: Array<{ readonly mint: string; readonly symbol: string }> =
                  [];
                const seenActiveMints = new Set<string>();
                for (const item of newestBoughtCandidates) {
                  if (seenActiveMints.has(item.mint)) continue;
                  seenActiveMints.add(item.mint);
                  nextActiveMints.push({ mint: item.mint, symbol: item.symbol });
                  if (nextActiveMints.length >= 12) break;
                }
                for (const prevItem of stateAfterHydrate.provenActiveMints) {
                  if (nextActiveMints.length >= 12) break;
                  if (seenActiveMints.has(prevItem.mint)) continue;
                  seenActiveMints.add(prevItem.mint);
                  nextActiveMints.push(prevItem);
                }
                yield* Ref.update(stateRef, (prev) => ({
                  ...prev,
                  provenActiveMints: nextActiveMints,
                }));
                yield* persistence.setMeta("proven_active_mints", nextActiveMints, nowIso);
              }

              const epochSlot = yield* trySubrequest(
                solanaRpc.getEpochAndSlot({ maxAttempts: 1 }),
              );
              yield* Ref.update(stateRef, (prev) => ({
                ...prev,
                solanaEpoch: epochSlot?.epoch ?? prev.solanaEpoch,
                solanaSlot: epochSlot?.slot ?? prev.solanaSlot,
                pulse: computeRegimePulse(
                  prev.pulse,
                  [...prev.swarmsByKey.values()],
                  prev.tape,
                  prev.pulse.solPriceUsd,
                  prev.pulse.sol24hChangePct,
                  nowIso,
                ),
                funnel: computeUniverseFunnelWithSqlStats(
                  [...prev.walletsByAddress.values()],
                  prev.walletStats,
                  prev.persistedSeedWalletAddresses,
                ),
              }));

              // Bounded PIT horizon resolution at end of Phase 3 (<= 2 Jupiter quotes, 0 CG credits)
              yield* resolveDuePitCrucibleHorizons(nowSec, ingestOpts);
            }

            const nextAlarmAt =
              opts?.nextAlarmAt ?? new Date(Date.now() + cfg.alarmIntervalMs).toISOString();

            const finalState = yield* Ref.updateAndGet(stateRef, (prev) => ({
              ...prev,
              alarmLastTickAt: nowIso,
              nextAlarmAt,
              tickCount: prev.tickCount + 1,
            }));

            const alarmMetaToSave: AlarmMeta = {
              alarmLastTickAt: finalState.alarmLastTickAt,
              nextAlarmAt: finalState.nextAlarmAt,
              tickCount: finalState.tickCount,
              lastWalletDiscoveryAt: finalState.lastWalletDiscoveryAt,
              lastLiveTradeIngestAt: finalState.lastLiveTradeIngestAt,
              hotPoolsUpdatedAt: finalState.hotPoolsUpdatedAt,
              solanaEpoch: finalState.solanaEpoch,
              solanaSlot: finalState.solanaSlot,
            };
            yield* persistence.setMeta("alarm_state", alarmMetaToSave, nowIso);
            yield* persistence.setMeta("regime_pulse", finalState.pulse, nowIso);
            if (tapeUpdated) {
              yield* persistence.setMeta("recent_tape", finalState.tape, nowIso);
            }

            return {
              tick,
              phase,
              subrequests,
              updatedAt: nowIso,
            };
          });

        const search: SwarmEngineShape["search"] = (rawQuery, rawLimit = 10) =>
          Effect.gen(function* () {
            const cleaned = rawQuery.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
            if (cleaned.length === 0 || cleaned.length > 64) {
              return yield* Effect.fail(
                new SwarmEngineBadRequestError({
                  field: "q",
                  message: "Search query q must be between 1 and 64 characters.",
                }),
              );
            }
            const limit = Math.min(20, Math.max(1, Math.trunc(rawLimit)));
            const qLower = cleaned.toLowerCase();
            const isExactAddress = isAddress(cleaned);
            const state = yield* Ref.get(stateRef);
            const nowIso = new Date().toISOString();

            // 1. Build local token index (RWAs + canonical settlements + alpha mints + hotPools + tokenMeta + swarms)
            const localTokensByMint = new Map<string, SearchTokenHit>();
            const upsertLocalToken = (hit: SearchTokenHit) => {
              const prev = localTokensByMint.get(hit.mint);
              if (!prev) {
                localTokensByMint.set(hit.mint, hit);
                return;
              }
              localTokensByMint.set(hit.mint, {
                mint: hit.mint,
                symbol: prev.symbol || hit.symbol,
                name: prev.name ?? hit.name,
                assetClass: prev.assetClass === "rwa" ? "rwa" : hit.assetClass,
                priceUsd: prev.priceUsd ?? hit.priceUsd,
                reserveInUsd: Math.max(prev.reserveInUsd ?? 0, hit.reserveInUsd ?? 0) || null,
                volume24hUsd: Math.max(prev.volume24hUsd ?? 0, hit.volume24hUsd ?? 0) || null,
                poolAddress: prev.poolAddress ?? hit.poolAddress,
                dexId: prev.dexId ?? hit.dexId,
                copyGuardVerdict: prev.copyGuardVerdict ?? hit.copyGuardVerdict,
                source: prev.source === "local" ? "local" : hit.source,
              });
            };

            const validPoolForMint = (
              poolAddr: string | null | undefined,
              mint: string,
            ): string | null =>
              typeof poolAddr === "string" && isAddress(poolAddr) && poolAddr !== mint
                ? poolAddr
                : null;

            for (const def of CURATED_RWA_ASSETS) {
              const liveRwa = state.rwasByMint.get(def.mint);
              upsertLocalToken({
                mint: def.mint,
                symbol: def.symbol,
                name: def.name,
                assetClass: "rwa",
                priceUsd: liveRwa?.priceUsd ?? null,
                reserveInUsd: liveRwa?.reserveInUsd ?? null,
                volume24hUsd: liveRwa?.volume24hUsd ?? null,
                poolAddress: validPoolForMint(state.tokenMetaByMint.get(def.mint)?.poolAddress, def.mint),
                dexId: state.tokenMetaByMint.get(def.mint)?.dexId ?? null,
                copyGuardVerdict: liveRwa?.copyGuard.verdict ?? null,
                source: "local",
              });
            }
            for (const [mint, def] of CANONICAL_SETTLEMENT_BY_MINT.entries()) {
              const meta = state.tokenMetaByMint.get(mint);
              upsertLocalToken({
                mint,
                symbol: def.symbol,
                name: def.name,
                assetClass: mint === SOL_NATIVE_MINT ? "crypto" : "stable",
                priceUsd:
                  mint === SOL_NATIVE_MINT
                    ? (state.pulse.solPriceUsd ?? meta?.priceUsd ?? null)
                    : (meta?.priceUsd ?? 1),
                reserveInUsd: meta && meta.reserveInUsd > 0 ? meta.reserveInUsd : null,
                volume24hUsd: null,
                poolAddress:
                  mint === SOL_NATIVE_MINT
                    ? CANONICAL_SOL_USDC_ORCA_POOL
                    : validPoolForMint(meta?.poolAddress, mint),
                dexId: meta?.dexId ?? null,
                copyGuardVerdict: "SAFE",
                source: "local",
              });
            }
            for (const entry of SEARCH_BLUECHIP_MINTS) {
              const meta = state.tokenMetaByMint.get(entry.mint);
              upsertLocalToken({
                mint: entry.mint,
                symbol: entry.symbol,
                name: meta?.name ?? entry.symbol,
                assetClass: "crypto",
                priceUsd: meta?.priceUsd ?? null,
                reserveInUsd: meta && meta.reserveInUsd > 0 ? meta.reserveInUsd : null,
                volume24hUsd: null,
                poolAddress: validPoolForMint(meta?.poolAddress, entry.mint),
                dexId: meta?.dexId ?? null,
                copyGuardVerdict: null,
                source: "local",
              });
            }
            for (const pool of state.hotPools) {
              upsertLocalToken({
                mint: pool.baseTokenMint,
                symbol: pool.baseTokenSymbol ?? pool.baseTokenMint.slice(0, 6),
                name: pool.baseTokenName,
                assetClass: CURATED_RWA_BY_MINT.has(pool.baseTokenMint) ? "rwa" : "crypto",
                priceUsd: pool.baseTokenPriceUsd,
                reserveInUsd: pool.reserveInUsd > 0 ? pool.reserveInUsd : null,
                volume24hUsd: pool.volume24hUsd > 0 ? pool.volume24hUsd : null,
                poolAddress: validPoolForMint(pool.poolAddress, pool.baseTokenMint),
                dexId: pool.dexId,
                copyGuardVerdict: state.rwasByMint.get(pool.baseTokenMint)?.copyGuard.verdict ?? null,
                source: "local",
              });
            }
            for (const sw of state.swarmsByKey.values()) {
              upsertLocalToken({
                mint: sw.tokenMint,
                symbol: sw.symbol,
                name: sw.name,
                assetClass: CURATED_RWA_BY_MINT.has(sw.tokenMint) ? "rwa" : "crypto",
                priceUsd: sw.currentPriceUsd ?? (sw.entryPriceMicroUsd > 0 ? sw.entryPriceMicroUsd / 1_000_000 : null),
                reserveInUsd: sw.poolReserveUsd > 0 ? sw.poolReserveUsd : null,
                volume24hUsd: null,
                poolAddress: validPoolForMint(sw.poolAddress, sw.tokenMint),
                dexId: sw.dexId,
                copyGuardVerdict: sw.copyGuardVerdict,
                source: "local",
              });
            }
            for (const meta of state.tokenMetaByMint.values()) {
              upsertLocalToken({
                mint: meta.mint,
                symbol: meta.symbol,
                name: meta.name,
                assetClass: CURATED_RWA_BY_MINT.has(meta.mint)
                  ? "rwa"
                  : EXCLUDED_HOT_MINTS.has(meta.mint) && meta.mint !== SOL_NATIVE_MINT
                    ? "stable"
                    : "crypto",
                priceUsd: meta.priceUsd,
                reserveInUsd: meta.reserveInUsd > 0 ? meta.reserveInUsd : null,
                volume24hUsd: null,
                poolAddress: validPoolForMint(meta.poolAddress, meta.mint),
                dexId: meta.dexId,
                copyGuardVerdict: state.rwasByMint.get(meta.mint)?.copyGuard.verdict ?? null,
                source: "local",
              });
            }

            const matchesToken = (hit: SearchTokenHit): boolean => {
              if (hit.mint === cleaned || hit.mint.toLowerCase().includes(qLower)) return true;
              if (hit.symbol.toLowerCase().includes(qLower)) return true;
              if (hit.name !== null && hit.name.toLowerCase().includes(qLower)) return true;
              const rwaDef = CURATED_RWA_BY_MINT.get(hit.mint);
              if (
                rwaDef &&
                (rwaDef.underlyingTicker.toLowerCase().includes(qLower) ||
                  rwaDef.issuer.toLowerCase().includes(qLower))
              ) {
                return true;
              }
              return false;
            };

            const tokenHitsByMint = new Map<string, SearchTokenHit>();
            for (const hit of localTokensByMint.values()) {
              if (matchesToken(hit)) {
                tokenHitsByMint.set(hit.mint, hit);
              }
            }

            // 2. Search wallets directly via Neon SQL / persistence + local overlay
            const walletHitsByAddr = new Map<string, SearchWalletHit>();
            const toWalletHit = (w: LeaderboardWalletRow): SearchWalletHit => ({
              walletAddress: w.walletAddress,
              label: w.label,
              tier: w.tier,
              proven: w.proven,
              epistemicVerdict: w.epistemicVerdict,
              skillScore: w.skillScore,
              realizedPnlUsd: w.realizedPnlUsd,
              ledgerCoverageBps: w.ledgerCoverageBps,
              sourceTokenSymbol: w.sourceTokenSymbol,
              origin: w.origin,
            });

            if (isExactAddress && persistence.getWalletByAddress) {
              const directRec = yield* persistence.getWalletByAddress(cleaned);
              if (directRec !== null) {
                const normalized = normalizeWalletRow(directRec.wallet, directRec.origin);
                walletHitsByAddr.set(normalized.walletAddress, toWalletHit(normalized));
              }
            } else if (!isExactAddress && persistence.searchWallets) {
              const dbMatches = yield* persistence.searchWallets(cleaned, limit);
              for (const rec of dbMatches) {
                const normalized = normalizeWalletRow(rec.wallet, rec.origin);
                if (!walletHitsByAddr.has(normalized.walletAddress)) {
                  walletHitsByAddr.set(normalized.walletAddress, toWalletHit(normalized));
                }
              }
            }
            for (const w of state.walletsByAddress.values()) {
              if (walletHitsByAddr.has(w.walletAddress)) continue;
              if (
                w.walletAddress === cleaned ||
                (!isExactAddress &&
                  (w.walletAddress.toLowerCase().includes(qLower) ||
                    (w.label !== null && w.label.toLowerCase().includes(qLower)) ||
                    (w.sourceTokenSymbol !== null &&
                      w.sourceTokenSymbol.toLowerCase().includes(qLower))))
              ) {
                walletHitsByAddr.set(w.walletAddress, toWalletHit(w));
              }
            }

            // 3. CoinGecko /onchain/search/pools fallback when no exact local symbol/mint match and local hits are sparse
            let usedCoinGeckoFallback = false;
            const hasExactLocalTokenMatch = [...tokenHitsByMint.values()].some(
              (hit) => hit.mint === cleaned || hit.symbol.toLowerCase() === qLower,
            );
            const shouldFallbackToCoinGecko =
              coingecko.searchPools !== undefined &&
              cleaned.length >= 2 &&
              !hasExactLocalTokenMatch &&
              ((isExactAddress && !walletHitsByAddr.has(cleaned)) ||
                (!isExactAddress && tokenHitsByMint.size < 3));

            if (shouldFallbackToCoinGecko && coingecko.searchPools) {
              const cgSearchKey = `search:cg:${qLower}`;
              const cachedPools = yield* persistence.getKv<ReadonlyArray<MegafilterPool>>(
                cgSearchKey,
              );
              let pools: ReadonlyArray<MegafilterPool> = [];
              if (cachedPools !== null) {
                pools = cachedPools.value;
                usedCoinGeckoFallback = true;
              } else {
                const fetchedExit = yield* Effect.exit(
                  singleFlight.coalesce(
                    cgSearchKey,
                    coingecko
                      .searchPools!(cleaned, { network: "solana", maxRetries: 1 })
                      .pipe(
                        Effect.tap((rows) =>
                          persistence.setKv(cgSearchKey, rows, 60_000),
                        ),
                      ),
                  ),
                );
                if (Exit.isSuccess(fetchedExit)) {
                  pools = fetchedExit.value;
                  usedCoinGeckoFallback = true;
                }
              }

              const bestPoolByMint = new Map<string, MegafilterPool>();
              for (const p of pools) {
                if (!p.baseTokenMint || !isAddress(p.baseTokenMint)) continue;
                const prev = bestPoolByMint.get(p.baseTokenMint);
                if (!prev || p.reserveInUsd > prev.reserveInUsd) {
                  bestPoolByMint.set(p.baseTokenMint, p);
                }
              }
              for (const p of bestPoolByMint.values()) {
                if (tokenHitsByMint.has(p.baseTokenMint)) continue;
                const rwa = state.rwasByMint.get(p.baseTokenMint);
                tokenHitsByMint.set(p.baseTokenMint, {
                  mint: p.baseTokenMint,
                  symbol: p.baseTokenSymbol ?? p.baseTokenMint.slice(0, 6),
                  name: p.baseTokenName,
                  assetClass: CURATED_RWA_BY_MINT.has(p.baseTokenMint) ? "rwa" : "crypto",
                  priceUsd: p.baseTokenPriceUsd,
                  reserveInUsd: p.reserveInUsd > 0 ? p.reserveInUsd : null,
                  volume24hUsd: p.volume24hUsd > 0 ? p.volume24hUsd : null,
                  poolAddress: p.poolAddress,
                  dexId: p.dexId,
                  copyGuardVerdict: rwa?.copyGuard.verdict ?? null,
                  source: "coingecko",
                });
              }
            }

            const rankTokenHit = (hit: SearchTokenHit): number => {
              if (hit.mint === cleaned) return 1000;
              if (hit.symbol.toLowerCase() === qLower) return 800 + (hit.source === "local" ? 50 : 0);
              if (hit.symbol.toLowerCase().startsWith(qLower)) return 600 + (hit.source === "local" ? 40 : 0);
              if (hit.name !== null && hit.name.toLowerCase() === qLower) return 550;
              if (hit.name !== null && hit.name.toLowerCase().startsWith(qLower)) return 450;
              return hit.source === "local" ? 250 : 150;
            };

            const tokens = [...tokenHitsByMint.values()]
              .sort((a, b) => {
                const scoreDiff = rankTokenHit(b) - rankTokenHit(a);
                if (scoreDiff !== 0) return scoreDiff;
                const resDiff = (b.reserveInUsd ?? 0) - (a.reserveInUsd ?? 0);
                if (resDiff !== 0) return resDiff;
                return a.symbol.localeCompare(b.symbol);
              })
              .slice(0, limit);

            const wallets = [...walletHitsByAddr.values()]
              .sort((a, b) => {
                const exactA = a.walletAddress === cleaned ? 1 : 0;
                const exactB = b.walletAddress === cleaned ? 1 : 0;
                if (exactB !== exactA) return exactB - exactA;
                const provA = a.proven ? 1 : 0;
                const provB = b.proven ? 1 : 0;
                if (provB !== provA) return provB - provA;
                if (b.skillScore !== a.skillScore) return b.skillScore - a.skillScore;
                return b.realizedPnlUsd - a.realizedPnlUsd;
              })
              .slice(0, limit);

            const exactAddressKind: SearchResponse["exactAddressKind"] = !isExactAddress
              ? null
              : tokenHitsByMint.has(cleaned)
                ? "token"
                : walletHitsByAddr.has(cleaned)
                  ? "wallet"
                  : "unknown";

            const totalShown = tokens.length + wallets.length;
            return {
              query: cleaned,
              exactAddressKind,
              tokens,
              wallets,
              usedCoinGeckoFallback,
              provenance: makeProvenance(
                usedCoinGeckoFallback
                  ? "Neon PostgreSQL + CoinGecko Onchain Pool Search"
                  : "Neon PostgreSQL + SolaSwarm Local Catalog",
                nowIso,
                "live search",
                totalShown,
                totalShown,
                {
                  dataOrigin: "live",
                  liveCount: totalShown,
                  seedCount: 0,
                  nextRefreshAt: state.nextAlarmAt,
                },
              ),
            };
          });

        const ingestLiveStreamTrades: SwarmEngineShape["ingestLiveStreamTrades"] = (
          poolMeta,
          trades,
        ) =>
          Effect.gen(function* () {
            if (trades.length === 0) {
              return { acceptedTapeRows: 0, mutatedSwarms: [], crucibleOpened: 0 };
            }
            const nowIso = new Date().toISOString();
            const MAX_LIVE_STREAM_SUBREQUESTS = 8;
            let usedSubrequests = 0;
            const attemptedPromotions = new Set<string>();
            const pitCapturesThisTick = { count: 0 };

            const beforeState = yield* Ref.get(stateRef);
            const beforeSwarmUpdatedAt = new Map<string, string>();
            for (const [k, s] of beforeState.swarmsByKey.entries()) {
              beforeSwarmUpdatedAt.set(k, s.updatedAt);
            }
            const beforeTapeIds = new Set(beforeState.tape.map((t) => t.id));

            yield* ingestTokenTradesIntoTapeAndSwarms(poolMeta, trades, nowIso, {
              remainingSubrequests: () => Math.max(0, MAX_LIVE_STREAM_SUBREQUESTS - usedSubrequests),
              consumeSubrequests: (n: number) => {
                if (usedSubrequests + n > MAX_LIVE_STREAM_SUBREQUESTS) return false;
                usedSubrequests += n;
                return true;
              },
              attemptedPromotions,
              pitCapturesThisTick,
              alarmRetryCap: true,
            });

            const afterState = yield* Ref.get(stateRef);
            let acceptedTapeRows = 0;
            for (const row of afterState.tape) {
              if (!beforeTapeIds.has(row.id)) acceptedTapeRows += 1;
            }
            if (acceptedTapeRows > 0) {
              yield* persistence.setMeta("recent_tape", afterState.tape, nowIso);
            }
            const mutatedSwarms: SwarmFormationRow[] = [];
            for (const [k, s] of afterState.swarmsByKey.entries()) {
              if (beforeSwarmUpdatedAt.get(k) !== s.updatedAt) {
                mutatedSwarms.push(s);
              }
            }

            return {
              acceptedTapeRows,
              mutatedSwarms,
              crucibleOpened: pitCapturesThisTick.count,
            };
          });

        return SwarmEngine.of({
          getHealth,
          getIntelligenceState,
          getCohortMatrix,
          getOverview,
          getLeaderboard,
          getSwarms,
          getProofWall,
          getPitCrucible,
          getTape,
          getRwas,
          getHeatmap,
          getFeed,
          search,
          getTokenDetail,
          getTokenOhlcv,
          getWalletProfile,
          getPortfolio,
          diagnoseWallet,
          simulateCopyGuard,
          auditCopyGuard,
          ingestLiveStreamTrades,
          runAlarmTick,
        });
      }),
    );
  }

  static readonly layer: Layer.Layer<
    SwarmEngine,
    never,
    | AppConfig
    | CoinGeckoClient
    | JupiterClient
    | SolanaRpcClient
    | SwarmFormationStore
    | SwarmPersistence
    | SingleFlight
  > = SwarmEngine.makeLayer();
}
