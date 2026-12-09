import type { SwarmDirection, SwarmPhase } from "@solaswarm/swarm-machine";
import type { WalletLeakArchetype, WalletTier } from "./scoring.ts";

export const COINGECKO_ATTRIBUTION = "Powered by CoinGecko API" as const;
export const SOLASWARM_DISCLAIMER =
  "Analytics & simulation only — not financial advice. SolaSwarm never holds private keys or executes custody transactions." as const;

export type MarketRegime = "RISK-ON" | "CHOPPY" | "RISK-OFF";
export type CopyGuardVerdict = "SAFE" | "CAUTION" | "UNMEASURED" | "BLOCKED";
export type AssetClass = "crypto" | "rwa" | "stable";
export type DataOrigin = "live" | "seed";
export type ProvenanceOrigin = "live" | "mixed" | "seed";
export type ApiEpistemicVerdict =
  | "ACTIVE_VERIFIED"
  | "PARTIAL_OFF_DEX"
  | "UNMEASURED"
  | "BOT_OR_ARB"
  | "FAIL";
export type HeldBagMtmStatus = "VERIFIED" | "UNMEASURED";
export type G2CurrencyStatus = "PASS" | "FAIL" | "UNMEASURED";

export interface ProvenanceMeta {
  readonly source: string;
  readonly updatedAt: string;
  readonly intervalLabel: string;
  readonly rowsShown: number;
  readonly rowsAvailable: number;
  readonly attribution: string;
  readonly dataOrigin: ProvenanceOrigin;
  readonly liveCount: number;
  readonly seedCount: number;
  readonly nextRefreshAt: string | null;
}

export interface HealthResponse {
  readonly status: "ok";
  readonly service: "solaswarm-api";
  readonly now: string;
  readonly solanaEpoch: string | null;
  readonly solanaSlot: string | null;
  readonly alarmLastTickAt: string | null;
  readonly nextAlarmAt: string | null;
  readonly tickCount: number;
  readonly alarmIntervalMs: number;
  readonly seededAt: string | null;
  readonly creditBudget: {
    readonly dayUtc: string;
    readonly globalUsed: number;
    readonly globalLimit: number;
    readonly diagnoseUsed: number;
    readonly diagnoseLimit: number;
  };
  readonly cohortCounts: {
    readonly scanned: number;
    readonly proven: number;
    readonly rejected: number;
    readonly liveScanned: number;
    readonly liveProven: number;
    readonly seedScanned: number;
    readonly seedProven: number;
  };
  readonly swarmCounts: {
    readonly liveTotal: number;
    readonly liveConfirmed: number;
    readonly liveWatching: number;
    readonly seedTotal: number;
  };
  readonly proofWallCount: number;
  readonly proofWallLiveCount: number;
  readonly proofWallSeedCount: number;
  readonly copyGuardExec?: {
    readonly auditCount: number;
    readonly blockedRefusalCount: number;
    readonly simExecutionCount: number;
    readonly b2bAuditCoingeckoCredits: number;
    readonly lastVerdict: string;
    readonly lastSellBlocked: boolean;
  };
  readonly attribution: string;
}

export interface UniverseFunnel {
  readonly scanned: number;
  readonly botsRejected: number;
  readonly negativePnlRejected: number;
  readonly insufficientSampleRejected: number;
  readonly sybilCollapsed: number;
  readonly provenTierA: number;
  readonly provenTierB: number;
  readonly provenTotal: number;
}

export interface RegimePulse {
  readonly regime: MarketRegime;
  readonly conviction: 1 | 2 | 3 | 4 | 5;
  readonly solPriceUsd: number | null;
  readonly sol24hChangePct: number | null;
  readonly activeAccumulationSwarms: number;
  readonly activeDistributionSwarms: number;
  readonly buySharePct: number;
  readonly updatedAt: string;
}

export interface LeaderboardWalletRow {
  readonly walletAddress: string;
  readonly label: string | null;
  readonly tier: WalletTier;
  readonly skillScore: number;
  readonly proven: boolean;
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
  readonly unrealizedPnlUsd: number;
  readonly profitFactor: number | null;
  readonly anomalousBps: number;
  readonly avgHoldSec: number | null;
  readonly tradesPerDay: number | null;
  readonly offDexTaintPct: number;
  readonly missingTailLossUsd: number;
  readonly portfolioValueUsd: number | null;
  readonly isMarketMakerOrArb: boolean;
  readonly botSignals: ReadonlyArray<string>;
  readonly rejectionReasons: ReadonlyArray<string>;
  readonly leakArchetype: WalletLeakArchetype;
  readonly funderAddress: string | null;
  readonly rootFunderAddress: string | null;
  readonly funderClusterId: string;
  readonly sourceTokenSymbol: string | null;
  readonly origin: DataOrigin;
  readonly scoredAt?: string;
}

export interface CohortCrucibleSummary {
  readonly count: number;
  readonly completeCount: number;
  readonly unroutableCount: number;
  readonly medianT0RtImpactBps: number | null;
  readonly median15mNetBps: number | null;
  readonly median4hNetBps: number | null;
  readonly median24hNetBps: number | null;
}

export interface PitCrucibleObservationRow {
  readonly observationId: string;
  readonly walletAddress: string;
  readonly epistemicVerdict: "ACTIVE_VERIFIED" | "PARTIAL_OFF_DEX";
  readonly tokenMint: string;
  readonly tokenSymbol: string;
  readonly signalTs: number;
  readonly t0RecordedAt: number;
  readonly t0EntryOutRaw: string;
  readonly t0RtImpactBps: number;
  readonly phase: "Open" | "Complete";
  readonly h15mStatus: "HPending" | "HQuoted" | "HUnroutable" | "HMissed";
  readonly h15mTs: number | null;
  readonly h15mNetReturnBps: number | null;
  readonly h4hStatus: "HPending" | "HQuoted" | "HUnroutable" | "HMissed";
  readonly h4hTs: number | null;
  readonly h4hNetReturnBps: number | null;
  readonly h24hStatus: "HPending" | "HQuoted" | "HUnroutable" | "HMissed";
  readonly h24hTs: number | null;
  readonly h24hNetReturnBps: number | null;
}

export interface PitCrucibleResponse {
  readonly summary: {
    readonly totalObservations: number;
    readonly openCount: number;
    readonly completeCount: number;
    readonly activeVerified: CohortCrucibleSummary;
    readonly partialOffDex: CohortCrucibleSummary;
    readonly preRegisteredBar: {
      readonly minLiveEntries: number;
      readonly windowDays: number;
      readonly passMedianNetExcessBps: number;
      readonly killCiUpperBps: number;
    };
    readonly formalGuarantee: {
      readonly engine: "Vibestack 0.4.0 (Quint + Dafny)";
      readonly dafnyObligationsProved: number;
      readonly pitCrucibleObligations: number;
      readonly mutantsKilledPct: number;
      readonly writeOnceSqlTriggers: boolean;
    };
  };
  readonly observations: ReadonlyArray<PitCrucibleObservationRow>;
  readonly provenance: ProvenanceMeta;
}

export interface SwarmFormationRow {
  readonly formationKey: string;
  readonly origin: DataOrigin;
  readonly tokenMint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly poolAddress: string;
  readonly dexId: string | null;
  readonly phase: SwarmPhase;
  readonly direction: SwarmDirection;
  readonly observedArrivals: number;
  readonly independentClusters: number;
  readonly requiredClusters: number;
  readonly sybilFlags: number;
  readonly firstEntryAt: number;
  readonly lastEntryAt?: number;
  readonly minArrivalVolumeCentsSeen?: number;
  readonly windowSec: number;
  readonly confirmedAt: number;
  readonly entryPriceMicroUsd: number;
  readonly currentPriceUsd: number | null;
  readonly poolReserveUsd: number;
  readonly roundTripImpactBps: number;
  readonly blockingToken2022Flags: number;
  readonly copyGuardVerdict: CopyGuardVerdict;
  readonly signalHash: number;
  readonly proofWallIndex: number;
  readonly outcomeRecorded: boolean;
  readonly outcomeReturnBps: number;
  readonly walletAddresses: ReadonlyArray<string>;
  readonly updatedAt: string;
}

export interface ProofWallRow {
  readonly id: number;
  readonly formationKey: string;
  readonly origin: DataOrigin;
  readonly tokenMint: string;
  readonly symbol: string;
  readonly direction: SwarmDirection;
  readonly entryPriceMicroUsd: number;
  readonly currentPriceUsd: number | null;
  readonly confirmedAt: number;
  readonly signalHash: number;
  readonly independentClusters: number;
  readonly poolReserveUsd: number;
  readonly roundTripImpactBps: number;
  readonly phase: SwarmPhase;
  readonly outcomeRecorded: boolean;
  readonly outcomeReturnBps: number;
  readonly unrealizedReturnBps: number | null;
  readonly resolvedAt: number | null;
}

export interface ProofWallResponse {
  readonly summary: {
    readonly totalEntries: number;
    readonly activeCount: number;
    readonly resolvedCount: number;
    readonly hitCount: number;
    readonly hitRate: number | null;
    readonly medianReturnBps: number | null;
    readonly liveCount?: number;
    readonly seedCount?: number;
    readonly kpiOrigin?: "live" | "seed";
    readonly formalGuarantee: {
      readonly engine: "Vibestack 0.4.0 (Quint + Dafny)";
      readonly dafnyObligationsProved: number;
      readonly mutantsKilledPct: number;
      readonly writeOnceSqlTriggers: boolean;
    };
  };
  readonly entries: ReadonlyArray<ProofWallRow>;
  readonly provenance: ProvenanceMeta;
}

export interface TapeTradeRow {
  readonly id: string;
  readonly txHash: string;
  readonly blockTimestamp: string;
  readonly tokenMint: string;
  readonly tokenSymbol: string;
  readonly poolAddress: string | null;
  readonly poolDex: string | null;
  readonly walletAddress: string;
  readonly walletTier: WalletTier | null;
  readonly walletProven: boolean;
  readonly walletEpistemicVerdict?: ApiEpistemicVerdict | null;
  readonly kind: "buy" | "sell";
  readonly volumeInUsd: number;
  readonly priceUsd: number | null;
  readonly isAnomalous: boolean;
}

export interface TapeResponse {
  readonly buysCount: number;
  readonly sellsCount: number;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly trades: ReadonlyArray<TapeTradeRow>;
  readonly provenance: ProvenanceMeta;
}

export interface CopyGuardAssessment {
  readonly tokenMint: string;
  readonly symbol: string | null;
  readonly verdict: CopyGuardVerdict;
  readonly sellBlocked: boolean;
  readonly reasons: ReadonlyArray<string>;
  readonly issuerRestrictions: ReadonlyArray<string>;
  readonly tokenProgramLabel: "SPL" | "Token-2022";
  readonly blockingToken2022Flags: number;
  readonly extensionKinds: ReadonlyArray<string>;
  readonly transferFeeBps: number;
  readonly maxTransferFeeBps: number;
  readonly defaultAccountStateFrozen: boolean;
  readonly pausable: boolean;
  readonly paused: boolean;
  readonly nonTransferable: boolean;
  readonly permanentDelegate: string | null;
  readonly transferHookProgramId: string | null;
  readonly scaledUiMultiplier: number | null;
  readonly curatedRwaAllowlisted: boolean;
  readonly canonicalSettlementAllowlisted?: boolean;
  readonly dormantHookAuthority?: string | null;
  readonly transferFeeConfigAuthority?: string | null;
  readonly pendingScaledUiMultiplier?: number | null;
  readonly pendingScaledUiEffectiveTs?: number | null;
  readonly unknownExtensionDiscriminants?: ReadonlyArray<number>;
  readonly depthClip10kImpactBps?: number | null;
  readonly poolReserveUsd: number | null;
  readonly roundTripImpactBps: number | null;
  readonly routeDexes: ReadonlyArray<string>;
  readonly gtScore: number | null;
  readonly top10HolderPct: number | null;
  readonly tradeSizeUsd: number;
}

export interface RwaAssetRow {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  readonly issuer: string;
  readonly category: "tokenized-equity" | "tokenized-etf" | "commodity" | "treasury";
  readonly underlyingTicker: string;
  readonly curatedRwaAllowlisted: boolean;
  readonly isNegativeControl: boolean;
  readonly priceUsd: number | null;
  readonly priceChangePct24h: number | null;
  readonly volume24hUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly reserveInUsd: number | null;
  readonly roundTripImpactBps: number | null;
  readonly marketHoursStatus: "US Equities Open" | "Off-Hours Onchain Liquidity" | "24/7 Treasury";
  readonly copyGuard: CopyGuardAssessment;
}

export interface RwasResponse {
  readonly marketHoursStatus: "US Equities Open" | "Off-Hours Onchain Liquidity";
  readonly assets: ReadonlyArray<RwaAssetRow>;
  readonly provenance: ProvenanceMeta;
}

export interface OverviewResponse {
  readonly pulse: RegimePulse;
  readonly funnel: UniverseFunnel;
  readonly activeSwarms: ReadonlyArray<SwarmFormationRow>;
  readonly topWallets: ReadonlyArray<LeaderboardWalletRow>;
  readonly proofWallSummary: ProofWallResponse["summary"];
  readonly recentTape: ReadonlyArray<TapeTradeRow>;
  readonly diagnosticPresets: ReadonlyArray<{
    readonly address: string;
    readonly label: string;
    readonly note: string;
    readonly tier: WalletTier;
    readonly realizedPnlUsd: number;
  }>;
  readonly attribution: string;
  readonly disclaimer: string;
  readonly provenance: ProvenanceMeta;
}

export interface LeaderboardResponse {
  readonly proven: ReadonlyArray<LeaderboardWalletRow>;
  readonly rejected: ReadonlyArray<LeaderboardWalletRow>;
  readonly funnel: UniverseFunnel;
  readonly provenance: ProvenanceMeta;
}

export interface SwarmsResponse {
  readonly active: ReadonlyArray<SwarmFormationRow>;
  readonly recent: ReadonlyArray<SwarmFormationRow>;
  readonly provenance: ProvenanceMeta;
}

export type TokenOhlcvTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export interface TokenOhlcvResponse {
  readonly mint: string;
  readonly poolAddress: string | null;
  readonly timeframe: TokenOhlcvTimeframe;
  readonly candles: ReadonlyArray<{
    readonly ts: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume: number;
  }>;
  readonly updatedAt: string;
}

export interface TokenDetailResponse {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly poolAddress?: string | null;
  readonly imageUrl: string | null;
  readonly coingeckoCoinId: string | null;
  readonly priceUsd: number | null;
  readonly fdvUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly totalReserveInUsd: number | null;
  readonly gtScore: number | null;
  readonly websites: ReadonlyArray<string>;
  readonly copyGuard: CopyGuardAssessment;
  readonly ohlcv: ReadonlyArray<{
    readonly ts: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume: number;
  }>;
  readonly topHolders: ReadonlyArray<{
    readonly rank: number;
    readonly address: string;
    readonly label: string | null;
    readonly percentage: number | null;
    readonly valueUsd: number | null;
    readonly realizedPnlUsd: number | null;
  }>;
  readonly smartMoneyConcentration: {
    readonly activeSwarm: SwarmFormationRow | null;
    readonly recentSmartTrades: ReadonlyArray<TapeTradeRow>;
  };
  readonly provenance: ProvenanceMeta;
}

export interface WalletProfileResponse {
  readonly walletAddress: string;
  readonly score: LeaderboardWalletRow;
  readonly funderLineage: {
    readonly funderAddress: string | null;
    readonly rootFunderAddress: string | null;
    readonly hopChain: ReadonlyArray<string>;
    readonly method: string;
    readonly historyTruncated: boolean;
    readonly funderClusterId: string;
  };
  readonly balances: ReadonlyArray<{
    readonly mint: string;
    readonly symbol: string;
    readonly name: string | null;
    readonly balanceUi: number;
    readonly priceUsd: number | null;
    readonly valueUsd: number | null;
    readonly h24PriceChangePercentage: number | null;
  }>;
  readonly recentTrades: ReadonlyArray<{
    readonly txHash: string;
    readonly blockTimestamp: string | null;
    readonly kind: "buy" | "sell" | "unknown";
    readonly tokenMint: string | null;
    readonly tokenSymbol: string | null;
    readonly poolDex: string | null;
    readonly volumeInUsd: number;
    readonly isAnomalous: boolean;
  }>;
  readonly provenance: ProvenanceMeta;
}

export interface PortfolioHoldingRow {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly tokenProgramLabel: "Native" | "SPL" | "Token-2022";
  readonly decimals: number;
  readonly balanceRaw: string;
  readonly balanceUi: number;
  readonly priceUsd: number | null;
  readonly valueUsd: number | null;
  readonly h24PriceChangePercentage: number | null;
  readonly frozen: boolean;
  readonly copyGuardVerdict: CopyGuardVerdict;
  readonly transferFeeBps: number;
  readonly scaledUiMultiplier: number | null;
  readonly defaultAccountStateFrozen: boolean;
  readonly blockingToken2022Flags: number;
  readonly sellBlocked?: boolean;
  readonly canQuickSell: boolean;
  readonly isSettlementAsset: boolean;
}

export interface PortfolioResponse {
  readonly walletAddress: string;
  readonly solBalance: number;
  readonly solValueUsd: number | null;
  readonly totalValueUsd: number;
  readonly holdingsCount: number;
  readonly token2022Count: number;
  readonly safeCount: number;
  readonly cautionCount: number;
  readonly unmeasuredCount?: number;
  readonly blockedCount: number;
  readonly holdings: ReadonlyArray<PortfolioHoldingRow>;
  readonly provenance: ProvenanceMeta;
  readonly disclaimer: string;
}

export interface DiagnosticResponse {
  readonly walletAddress: string;
  readonly cached: boolean;
  readonly diagnosedAt: string;
  readonly verdict: "PROVEN_EDGE" | "BOT_OR_MM_FILTERED" | "NEGATIVE_SKEW_LEAK" | "DEVELOPING" | "SMALL_SAMPLE";
  readonly archetypeLabel: string;
  readonly score: LeaderboardWalletRow;
  readonly insight: {
    readonly headline: string;
    readonly subInsights: ReadonlyArray<string>;
    readonly chips: ReadonlyArray<{ readonly label: string; readonly tone: "good" | "warn" | "bad" | "neutral" }>;
  };
  readonly expectancy: {
    readonly avgWinUsd: number;
    readonly avgLossUsd: number;
    readonly expectancyUsd: number;
    readonly payoffRatio: number | null;
  };
  readonly streaks: {
    readonly bestWinStreak: number;
    readonly worstLossStreak: number;
    readonly currentStreak: number;
  };
  readonly winRateBySize: ReadonlyArray<{
    readonly bucket: "<$1K" | "$1K-$10K" | "$10K-$50K" | ">$50K";
    readonly decided: number;
    readonly wins: number;
    readonly winRate: number;
    readonly realizedPnlUsd: number;
  }>;
  readonly equityCurve: ReadonlyArray<{
    readonly label: string;
    readonly cumulativePnlUsd: number;
    readonly drawdownUsd: number;
  }>;
  readonly perTokenSkill: ReadonlyArray<{
    readonly mint: string;
    readonly symbol: string;
    readonly assetClass: AssetClass;
    readonly buys: number;
    readonly sells: number;
    readonly realizedPnlUsd: number;
    readonly unrealizedPnlUsd: number;
    readonly volumeUsd: number;
    readonly win: boolean;
    readonly status: "WIN" | "LOSS" | "OPEN" | "FLAT";
  }>;
  readonly tradeHistory: {
    readonly recent: ReadonlyArray<{
      readonly txHash: string;
      readonly blockTimestamp: string | null;
      readonly kind: "buy" | "sell" | "unknown";
      readonly tokenMint: string | null;
      readonly tokenSymbol: string | null;
      readonly poolDex: string | null;
      readonly volumeInUsd: number;
      readonly isAnomalous: boolean;
    }>;
    readonly biggestWins: ReadonlyArray<{
      readonly mint: string;
      readonly symbol: string;
      readonly realizedPnlUsd: number;
      readonly volumeUsd: number;
    }>;
    readonly biggestLosses: ReadonlyArray<{
      readonly mint: string;
      readonly symbol: string;
      readonly realizedPnlUsd: number;
      readonly volumeUsd: number;
    }>;
  };
  readonly activityHeatmap: ReadonlyArray<{
    readonly dayOfWeek: number; // 0=Sun..6=Sat UTC
    readonly hourUtc: number;   // 0..23
    readonly count: number;
  }>;
  readonly peerComparison: {
    readonly cohortMedianWinRate: number;
    readonly cohortMedianProfitFactor: number;
    readonly cohortMedianRealizedPnlUsd: number;
    readonly cohortMedianHoldSec: number;
    readonly cohortSize: number;
  };
  readonly holdings: ReadonlyArray<{
    readonly mint: string;
    readonly symbol: string;
    readonly balanceUi: number;
    readonly valueUsd: number | null;
    readonly h24PriceChangePercentage: number | null;
  }>;
  readonly provenance: ProvenanceMeta;
}

export type CopyGuardTradeSide = "buy" | "sell";

export interface CopyGuardSimulateRequest {
  readonly tokenMint: string;
  readonly inputMint?: string;
  readonly amountUsd: number;
  readonly userPublicKey?: string;
  readonly slippageBps?: number;
  readonly side?: CopyGuardTradeSide;
  readonly tokenAmountRaw?: string;
}

export interface CopyGuardSimulateResponse {
  readonly tokenMint: string;
  readonly inputMint: string;
  readonly side: CopyGuardTradeSide;
  readonly amountUsd: number;
  readonly slippageBps: number;
  readonly canExecute?: boolean;
  readonly copyGuard: CopyGuardAssessment;
  readonly executionFee: {
    readonly platformFeeBps: number;
    readonly standardFeeBps: number;
    readonly competitorBenchmarkBps: number;
    readonly estimatedFeeUsd: number;
    readonly estimatedSavingsVs100BpsUsd: number;
    readonly feeMint: string | null;
    readonly feeAccountConfigured: boolean;
    readonly mode: "hackathon_preview_0bps" | "active_fee";
  };
  readonly quote: {
    readonly inputAmountRaw: string;
    readonly estimatedOutAmountRaw: string;
    readonly exitUsdcAmountRaw: string | null;
    readonly roundTripImpactBps: number | null;
    readonly buyPriceImpactPct: number | null;
    readonly sellPriceImpactPct: number | null;
    readonly routeDexes: ReadonlyArray<string>;
  } | null;
  readonly simulation: {
    readonly destAta: string;
    readonly destTokenProgram: string;
    readonly err: unknown;
    readonly unitsConsumed: number | null;
    readonly destAtaDeltaRaw: string;
    readonly logsPreview: ReadonlyArray<string>;
    readonly unsignedSwapTransaction: string;
    readonly lastValidBlockHeight: number;
  } | null;
  readonly disclaimer: string;
  readonly attribution: string;
}

export interface CopyGuardAuditRequest {
  readonly tokenMint: string;
  readonly tradeSizeUsd?: number;
  readonly inputMint?: string;
  readonly slippageBps?: number;
}

export type CopyGuardAuditMachineCode =
  | "PASS_SAFE"
  | "PASS_CAUTION_ALLOWLISTED_RWA"
  | "PASS_CAUTION_WARN"
  | "CAUTION_DORMANT_HOOK"
  | "PASS_UNMEASURED_DEPTH"
  | "BLOCK_FROZEN_DEFAULT"
  | "BLOCK_PAUSED_OR_NON_TRANSFERABLE"
  | "BLOCK_TRANSFER_FEE_EXCEEDED"
  | "BLOCK_MUTABLE_FEE_AUTHORITY"
  | "BLOCK_UNKNOWN_EXTENSION"
  | "BLOCK_UNALLOWLISTED_AUTHORITY"
  | "BLOCK_THIN_DEPTH_CLIFF"
  | "BLOCK_LIQUIDITY_OR_SLIPPAGE"
  | "BLOCK_NO_ROUTE";

export interface CopyGuardAuditResponse {
  readonly tokenMint: string;
  readonly symbol: string | null;
  readonly verdict: CopyGuardVerdict;
  readonly canExecute: boolean;
  readonly machineCode: CopyGuardAuditMachineCode;
  readonly copyGuard: CopyGuardAssessment;
  readonly quote: {
    readonly inputMint: string;
    readonly tradeSizeUsd: number;
    readonly roundTripImpactBps: number;
    readonly routeDexes: ReadonlyArray<string>;
  } | null;
  readonly metering: {
    readonly protocol: "x402-ready / usage-metered";
    readonly tier: "hackathon_preview_free";
    readonly plannedUnitPriceUsd: number;
    readonly coingeckoCreditsUsed: 0;
    readonly dataSources: ReadonlyArray<string>;
  };
  readonly auditedAt: string;
  readonly latencyMs: number;
  readonly disclaimer: string;
}

export interface HeatmapTokenRow {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly assetClass: "crypto" | "rwa";
  readonly priceUsd: number | null;
  readonly priceChangePct24h: number | null;
  readonly volume24hUsd: number;
  readonly reserveInUsd: number;
  readonly smartBuyCount: number;
  readonly smartSellCount: number;
  readonly consensusPct: number; // 0..100 buy share
  readonly direction: SwarmDirection;
  readonly conviction: 1 | 2 | 3 | 4 | 5;
  readonly activeProvenWallets: number;
  readonly swarmPhase: SwarmPhase | null;
  readonly copyGuardVerdict: CopyGuardVerdict;
}

export interface HeatmapResponse {
  readonly tokens: ReadonlyArray<HeatmapTokenRow>;
  readonly provenance: ProvenanceMeta;
}

export interface FeedCardRow {
  readonly id: string;
  readonly arc: "swarm_accumulation" | "smart_exit" | "proof_wall_resolved" | "rwa_liquidity";
  readonly headline: string;
  readonly verdictBlurb: string;
  readonly crowdContrast: string;
  readonly tokenMint: string;
  readonly symbol: string;
  readonly direction: SwarmDirection;
  readonly phase: SwarmPhase;
  readonly conviction: 1 | 2 | 3 | 4 | 5;
  readonly independentClusters: number;
  readonly roundTripImpactBps: number | null;
  readonly returnBps: number | null;
  readonly copyGuardVerdict: CopyGuardVerdict;
  readonly tweetText: string;
  readonly timestamp: string;
}

export interface FeedResponse {
  readonly cards: ReadonlyArray<FeedCardRow>;
  readonly provenance: ProvenanceMeta;
}

export type CohortWindowKey = "24h" | "7d" | "30d" | "all";
export type CohortBand = "skill" | "scale";
export type CohortId =
  | "tier_a"
  | "tier_b"
  | "developing"
  | "rejected_bots"
  | "mega_whales"
  | "whales"
  | "sharks";
export type CohortSentiment =
  | "very_bullish"
  | "bullish"
  | "neutral"
  | "bearish"
  | "very_bearish";

export interface CohortDefinition {
  readonly id: CohortId;
  readonly label: string;
  readonly shortLabel: string;
  readonly band: CohortBand;
  readonly description: string;
  readonly isContrarian?: boolean;
}

export interface CohortMatrixCell {
  readonly cohortId: CohortId;
  readonly buyUsd: number;
  readonly sellUsd: number;
  readonly netUsd: number;
  readonly totalUsd: number;
  readonly walletCount: number;
  readonly clusterCount: number;
  readonly biasPct: number;
  readonly sentiment: CohortSentiment;
  readonly topWallets: ReadonlyArray<string>;
}

export interface CohortMatrixTokenRow {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly assetClass: AssetClass;
  readonly priceUsd: number | null;
  readonly priceChangePct24h: number | null;
  readonly volume24hUsd: number;
  readonly reserveInUsd: number;
  readonly copyGuardVerdict: CopyGuardVerdict;
  readonly totalFlowUsd: number;
  readonly provenNetUsd: number;
  readonly botNetUsd: number;
  readonly origin: DataOrigin;
  readonly cells: Readonly<Record<CohortId, CohortMatrixCell>>;
}

export interface CohortSummaryCard {
  readonly cohort: CohortDefinition;
  readonly totalWallets: number;
  readonly activeWalletsInWindow: number;
  readonly buyUsd: number;
  readonly sellUsd: number;
  readonly netUsd: number;
  readonly biasPct: number;
  readonly sentiment: CohortSentiment;
  readonly topTokens: ReadonlyArray<{
    readonly mint: string;
    readonly symbol: string;
    readonly netUsd: number;
    readonly totalUsd: number;
  }>;
}

export interface CohortMatrixResponse {
  readonly window: CohortWindowKey;
  readonly cohorts: ReadonlyArray<CohortDefinition>;
  readonly summaries: ReadonlyArray<CohortSummaryCard>;
  readonly rows: ReadonlyArray<CohortMatrixTokenRow>;
  readonly totalFlowsInWindow: number;
  readonly cohortIntelMachine?: {
    readonly freshness: "Current" | "Behind" | "Overdue";
    readonly provenFlowCount: number;
    readonly botFlowCount: number;
    readonly provenBuyUsd: number;
    readonly provenSellUsd: number;
    readonly botBuyUsd: number;
    readonly botSellUsd: number;
  };
  readonly provenance: ProvenanceMeta;
}

export interface IntelligenceStateResponse {
  readonly stateUpdatedAt: string;
  readonly stateUpdatedAtMs: number;
  readonly nextStateUpdateAt: string | null;
  readonly nextStateUpdateAtMs: number | null;
  readonly tickCount: number;
  readonly alarmIntervalMs: number;
  readonly solanaSlot: string | null;
  readonly liveWalletCount: number;
  readonly liveProvenCount: number;
  readonly liveSwarmCount: number;
  readonly liveFlowCount: number;
  readonly provenFlowCount?: number;
  readonly botFlowCount?: number;
  readonly copyGuardExec?: {
    readonly auditCount: number;
    readonly blockedRefusalCount: number;
    readonly simExecutionCount: number;
    readonly b2bAuditCoingeckoCredits: number;
    readonly lastVerdict: string;
    readonly lastSellBlocked: boolean;
  };
  readonly freshness: "current" | "behind" | "overdue";
}

export type SeedWalletSnapshotRow = Omit<
  LeaderboardWalletRow,
  | "origin"
  | "epistemicVerdict"
  | "ledgerCoverageBps"
  | "top1ConcentrationBps"
  | "recentClosedLots14d"
  | "g2CurrencyPass"
  | "g2CurrencyStatus"
  | "heldBagDrawdownBps"
  | "heldBagMtmStatus"
  | "verifiedHeldUnrealizedPnlUsd"
  | "unpricedHeldCostUsd"
  | "measuredHoldSec"
> & {
  readonly origin?: DataOrigin;
  readonly epistemicVerdict?: ApiEpistemicVerdict;
  readonly ledgerCoverageBps?: number;
  readonly top1ConcentrationBps?: number;
  readonly recentClosedLots14d?: number;
  readonly g2CurrencyPass?: boolean;
  readonly g2CurrencyStatus?: G2CurrencyStatus;
  readonly heldBagDrawdownBps?: number | null;
  readonly heldBagMtmStatus?: HeldBagMtmStatus;
  readonly verifiedHeldUnrealizedPnlUsd?: number | null;
  readonly unpricedHeldCostUsd?: number;
  readonly measuredHoldSec?: number | null;
};

export interface SearchTokenHit {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly assetClass: AssetClass;
  readonly priceUsd: number | null;
  readonly reserveInUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly poolAddress: string | null;
  readonly dexId: string | null;
  readonly copyGuardVerdict: CopyGuardVerdict | null;
  readonly source: "local" | "coingecko";
}

export interface SearchWalletHit {
  readonly walletAddress: string;
  readonly label: string | null;
  readonly tier: WalletTier;
  readonly proven: boolean;
  readonly epistemicVerdict: ApiEpistemicVerdict;
  readonly skillScore: number;
  readonly realizedPnlUsd: number;
  readonly ledgerCoverageBps: number;
  readonly sourceTokenSymbol: string | null;
  readonly origin: DataOrigin;
}

export interface SearchResponse {
  readonly query: string;
  readonly exactAddressKind: "token" | "wallet" | "unknown" | null;
  readonly tokens: ReadonlyArray<SearchTokenHit>;
  readonly wallets: ReadonlyArray<SearchWalletHit>;
  readonly usedCoinGeckoFallback: boolean;
  readonly provenance: ProvenanceMeta;
}

export interface StreamPriceTick {
  readonly mint: string;
  readonly symbol: string | null;
  readonly priceUsd: number;
  readonly priceChangePct24h: number | null;
  readonly marketCapUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly reserveInUsd: number | null;
  readonly poolAddress: string | null;
  readonly ts: number;
}

export interface SolaSwarmSeedSnapshot {
  readonly generatedAt: string;
  readonly solanaEpoch: string | null;
  readonly solanaSlot: string | null;
  readonly pulse: RegimePulse;
  readonly funnel: UniverseFunnel;
  readonly wallets: ReadonlyArray<SeedWalletSnapshotRow>;
  readonly swarms: ReadonlyArray<
    Omit<SwarmFormationRow, "origin"> & { readonly origin?: DataOrigin }
  >;
  readonly proofWall: ReadonlyArray<
    Omit<ProofWallRow, "origin"> & { readonly origin?: DataOrigin }
  >;
  readonly tape: ReadonlyArray<TapeTradeRow>;
  readonly rwas: ReadonlyArray<RwaAssetRow>;
  readonly diagnosticPresets: OverviewResponse["diagnosticPresets"];
}
