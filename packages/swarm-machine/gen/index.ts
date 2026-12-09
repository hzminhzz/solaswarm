// GENERATED from spec/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
//@ backend dafny
import type { Checked } from "./_machine.ts";

/** Domain / Swarm formation state and boundary records (spec/index.md) */
export type SwarmPhase = "Quiet" | "Watching" | "Confirmed" | "Exhausted" | "Invalidated";
/** Domain / Swarm formation state and boundary records (spec/index.md) */
export type SwarmDirection = "Accumulation" | "Distribution";
/** Domain / Swarm formation state and boundary records (spec/index.md) */
export type EpistemicVerdict = "ActiveVerified" | "PartialOffDex" | "Unmeasured" | "BotOrArb" | "Fail";
/** Domain / Swarm formation state and boundary records (spec/index.md) */
export interface SmartWallet { decidedTokens: number; realizedPnlCents: number; profitFactorBps: number; anomalousBps: number; isMarketMakerOrArb: boolean; avgHoldSec: number; tradesPerDay: number; walletHash: number; funderClusterHash: number; epistemicVerdict: EpistemicVerdict; ledgerCoverageBps: number; top1ConcentrationBps: number; recentClosedLots14d: number; g2CurrencyPass: boolean; heldBagDrawdownBps: number }
/** Domain / Swarm formation state and boundary records (spec/index.md) */
export interface LiquidityGate { poolReserveCents: number; roundTripImpactBps: number; blockingToken2022Flags: number; entryPriceMicroUsd: number; signalHash: number }
/** Domain / Swarm formation state and boundary records (spec/index.md) */
export interface SwarmFormation { phase: SwarmPhase; direction: SwarmDirection; observedArrivals: number; independentClusters: number; sybilFlags: number; wallet1Hash: number; wallet2Hash: number; cluster1Hash: number; cluster2Hash: number; lastWalletHash: number; lastClusterHash: number; minDecidedTokensSeen: number; minRealizedPnlCentsSeen: number; minProfitFactorBpsSeen: number; maxAnomalousBpsSeen: number; minArrivalVolumeCentsSeen: number; firstEntryAt: number; lastEntryAt: number; windowSec: number; poolReserveCents: number; roundTripImpactBps: number; blockingToken2022Flags: number; entryPriceMicroUsd: number; confirmedAt: number; signalHash: number; proofWallIndex: number; proofWallCount: number; outcomeReturnBps: number; outcomeRecorded: boolean; clock: number }
/** Domain / Validated smart wallet and liquidity gate checks (spec/index.md) */
export type ValidSmartWallet = Checked<"index.validSmartWallet", SmartWallet>;
/** Domain / Validated smart wallet and liquidity gate checks (spec/index.md) */
export type ValidLiquidityGate = Checked<"index.validLiquidityGate", LiquidityGate>;

/** One variant per transition in the spec. */
export type Event =
  | { type: "openWatch"; wallet: SmartWallet; dir: SwarmDirection; arrivalVolumeCents: number; tradeTs: number; now: number }
  | { type: "recordQualifiedEntry"; wallet: SmartWallet; arrivalVolumeCents: number; tradeTs: number; now: number }
  | { type: "flagSybilCluster"; now: number }
  | { type: "promoteSwarm"; gate: LiquidityGate; now: number }
  | { type: "invalidateSwarm"; now: number }
  | { type: "closeSwarmOutcome"; outcomeReturnBps: number; now: number }
  | { type: "haltSwarm"; outcomeReturnBps: number; now: number };

/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minDecidedTokens: number = 15;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minRealizedPnlCents: number = 500000;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minProfitFactorBps: number = 12500;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxAnomalousBps: number = 1000;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minAvgHoldSec: number = 300;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minTradesPerDay: number = 1;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxTradesPerDay: number = 200;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minLedgerCoverageBps: number = 6500;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxTop1ConcentrationBps: number = 3500;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minRecentClosedLots14d: number = 1;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxHeldBagDrawdownBps: number = 5000;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minArrivalVolumeCents: number = 100000;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minClusters: number = 3;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minWindowSec: number = 300;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxWindowSec: number = 86400;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const defaultWindowSec: number = 14400;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minReserveCents: number = 5000000;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxRoundTripImpactBps: number = 250;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxHash: number = 2147483647;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const minOutcomeReturnBps: number = -10000;
/** Domain / Policy thresholds and bounds (spec/index.md) */
export const maxOutcomeReturnBps: number = 1000000;
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / A new token formation starts cleanly in Quiet (spec/index.md) */
export const initial: SwarmFormation = { phase: "Quiet", direction: "Accumulation", observedArrivals: 0, independentClusters: 0, sybilFlags: 0, wallet1Hash: 0, wallet2Hash: 0, cluster1Hash: 0, cluster2Hash: 0, lastWalletHash: 0, lastClusterHash: 0, minDecidedTokensSeen: 0, minRealizedPnlCentsSeen: 0, minProfitFactorBpsSeen: 0, maxAnomalousBpsSeen: 0, minArrivalVolumeCentsSeen: 0, firstEntryAt: 0, lastEntryAt: 0, windowSec: defaultWindowSec, poolReserveCents: 0, roundTripImpactBps: 0, blockingToken2022Flags: 0, entryPriceMicroUsd: 0, confirmedAt: 0, signalHash: 0, proofWallIndex: 0, proofWallCount: 0, outcomeReturnBps: 0, outcomeRecorded: false, clock: 0 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const walletA: SmartWallet = { decidedTokens: 25, realizedPnlCents: 18500000, profitFactorBps: 21000, anomalousBps: 150, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 8, walletHash: 101, funderClusterHash: 201, epistemicVerdict: "ActiveVerified", ledgerCoverageBps: 9200, top1ConcentrationBps: 1800, recentClosedLots14d: 4, g2CurrencyPass: true, heldBagDrawdownBps: 1200 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const walletB: SmartWallet = { decidedTokens: 18, realizedPnlCents: 4200000, profitFactorBps: 15500, anomalousBps: 400, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 8, walletHash: 102, funderClusterHash: 202, epistemicVerdict: "ActiveVerified", ledgerCoverageBps: 8100, top1ConcentrationBps: 2400, recentClosedLots14d: 2, g2CurrencyPass: true, heldBagDrawdownBps: 2100 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const walletC: SmartWallet = { decidedTokens: 32, realizedPnlCents: 9100000, profitFactorBps: 18200, anomalousBps: 200, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 8, walletHash: 103, funderClusterHash: 203, epistemicVerdict: "ActiveVerified", ledgerCoverageBps: 8800, top1ConcentrationBps: 2100, recentClosedLots14d: 3, g2CurrencyPass: true, heldBagDrawdownBps: 1500 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const sybilOfA: SmartWallet = { decidedTokens: 20, realizedPnlCents: 3100000, profitFactorBps: 14000, anomalousBps: 100, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 8, walletHash: 104, funderClusterHash: 201, epistemicVerdict: "ActiveVerified", ledgerCoverageBps: 7900, top1ConcentrationBps: 1900, recentClosedLots14d: 2, g2CurrencyPass: true, heldBagDrawdownBps: 800 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const duplicateWalletA: SmartWallet = { decidedTokens: 25, realizedPnlCents: 18500000, profitFactorBps: 21000, anomalousBps: 150, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 8, walletHash: 101, funderClusterHash: 299, epistemicVerdict: "ActiveVerified", ledgerCoverageBps: 9200, top1ConcentrationBps: 1800, recentClosedLots14d: 4, g2CurrencyPass: true, heldBagDrawdownBps: 1200 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const negativePnlWallet: SmartWallet = { decidedTokens: 40, realizedPnlCents: -66379916, profitFactorBps: 8500, anomalousBps: 100, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 8, walletHash: 105, funderClusterHash: 205, epistemicVerdict: "Fail", ledgerCoverageBps: 8500, top1ConcentrationBps: 4500, recentClosedLots14d: 0, g2CurrencyPass: false, heldBagDrawdownBps: 6500 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const arbBotWallet: SmartWallet = { decidedTokens: 50, realizedPnlCents: 12000000, profitFactorBps: 25000, anomalousBps: 50, isMarketMakerOrArb: true, avgHoldSec: 12, tradesPerDay: 900, walletHash: 106, funderClusterHash: 206, epistemicVerdict: "BotOrArb", ledgerCoverageBps: 4000, top1ConcentrationBps: 1500, recentClosedLots14d: 10, g2CurrencyPass: true, heldBagDrawdownBps: 500 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const partialOffDexWallet: SmartWallet = { decidedTokens: 24, realizedPnlCents: 7500000, profitFactorBps: 17500, anomalousBps: 100, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 6, walletHash: 107, funderClusterHash: 207, epistemicVerdict: "PartialOffDex", ledgerCoverageBps: 5200, top1ConcentrationBps: 2000, recentClosedLots14d: 3, g2CurrencyPass: true, heldBagDrawdownBps: 1000 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const unmeasuredWallet: SmartWallet = { decidedTokens: 28, realizedPnlCents: 6800000, profitFactorBps: 16800, anomalousBps: 120, isMarketMakerOrArb: false, avgHoldSec: 3600, tradesPerDay: 5, walletHash: 108, funderClusterHash: 208, epistemicVerdict: "Unmeasured", ledgerCoverageBps: 9000, top1ConcentrationBps: 4200, recentClosedLots14d: 0, g2CurrencyPass: false, heldBagDrawdownBps: 5500 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const safeLiquidityGate: LiquidityGate = { poolReserveCents: 25000000, roundTripImpactBps: 85, blockingToken2022Flags: 0, entryPriceMicroUsd: 1425000, signalHash: 7001 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) */
export const frozenToken2022Gate: LiquidityGate = { poolReserveCents: 1000000, roundTripImpactBps: 600, blockingToken2022Flags: 1, entryPriceMicroUsd: 1425000, signalHash: 7002 };

/** Every `always` rule at once. Holds initially and after every transition. @throws {never} */
//@ pure
export function inv(current: SwarmFormation): boolean {
  return alwaysQuietClean(current) && alwaysPnLGatedWallets(current) && alwaysClusterCountersConsistent(current) && alwaysProofWallIndexConsistent(current) && alwaysProofWallLiquidityAndToken2022(current) && alwaysOutcomeConsistency(current) && alwaysClockAndWindowValid(current);
}

/** Domain / Validated smart wallet and liquidity gate checks (spec/index.md) @throws {never} */
//@ pure
export function validSmartWallet(w: SmartWallet): w is ValidSmartWallet {
  return w.decidedTokens >= minDecidedTokens && w.realizedPnlCents >= minRealizedPnlCents && w.profitFactorBps >= minProfitFactorBps && w.anomalousBps >= 0 && w.anomalousBps <= maxAnomalousBps && !w.isMarketMakerOrArb && w.avgHoldSec >= minAvgHoldSec && w.tradesPerDay >= minTradesPerDay && w.tradesPerDay <= maxTradesPerDay && w.walletHash >= 1 && w.walletHash <= maxHash && w.funderClusterHash >= 1 && w.funderClusterHash <= maxHash && w.epistemicVerdict === "ActiveVerified" && w.ledgerCoverageBps >= minLedgerCoverageBps && w.ledgerCoverageBps <= 10000 && w.top1ConcentrationBps >= 0 && w.top1ConcentrationBps <= maxTop1ConcentrationBps && w.recentClosedLots14d >= minRecentClosedLots14d && w.g2CurrencyPass && w.heldBagDrawdownBps >= 0 && w.heldBagDrawdownBps <= maxHeldBagDrawdownBps;
}

/** Domain / Validated smart wallet and liquidity gate checks (spec/index.md) @throws {never} */
//@ pure
export function validLiquidityGate(g: LiquidityGate): g is ValidLiquidityGate {
  return g.poolReserveCents >= minReserveCents && g.roundTripImpactBps >= 0 && g.roundTripImpactBps <= maxRoundTripImpactBps && g.blockingToken2022Flags === 0 && g.entryPriceMicroUsd >= 1 && g.signalHash >= 1 && g.signalHash <= maxHash;
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysQuietClean(s: SwarmFormation): boolean {
  return (!(s.phase === "Quiet") || s.independentClusters === 0) && (!(s.phase === "Quiet") || s.sybilFlags === 0) && (!(s.phase === "Quiet") || s.wallet1Hash === 0) && (!(s.phase === "Quiet") || s.wallet2Hash === 0) && (!(s.phase === "Quiet") || s.cluster1Hash === 0) && (!(s.phase === "Quiet") || s.cluster2Hash === 0) && (!(s.phase === "Quiet") || s.lastWalletHash === 0) && (!(s.phase === "Quiet") || s.lastClusterHash === 0) && (!(s.phase === "Quiet") || s.firstEntryAt === 0) && (!(s.phase === "Quiet") || s.lastEntryAt === 0) && (!(s.phase === "Quiet") || s.minDecidedTokensSeen === 0) && (!(s.phase === "Quiet") || s.minRealizedPnlCentsSeen === 0) && (!(s.phase === "Quiet") || s.minProfitFactorBpsSeen === 0) && (!(s.phase === "Quiet") || s.maxAnomalousBpsSeen === 0) && (!(s.phase === "Quiet") || s.minArrivalVolumeCentsSeen === 0) && (!(s.phase === "Quiet") || s.clock === 0);
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysPnLGatedWallets(s: SwarmFormation): boolean {
  return (!(s.phase !== "Quiet") || s.minDecidedTokensSeen >= minDecidedTokens) && (!(s.phase !== "Quiet") || s.minRealizedPnlCentsSeen >= minRealizedPnlCents) && (!(s.phase !== "Quiet") || s.minProfitFactorBpsSeen >= minProfitFactorBps) && (!(s.phase !== "Quiet") || (s.maxAnomalousBpsSeen >= 0 && s.maxAnomalousBpsSeen <= maxAnomalousBps)) && (!(s.phase !== "Quiet") || s.minArrivalVolumeCentsSeen >= minArrivalVolumeCents) && (!(s.phase !== "Quiet") || (s.lastWalletHash >= 1 && s.lastWalletHash <= maxHash)) && (!(s.phase !== "Quiet") || (s.lastClusterHash >= 1 && s.lastClusterHash <= maxHash));
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysClusterCountersConsistent(s: SwarmFormation): boolean {
  return s.independentClusters >= 0 && s.independentClusters <= minClusters && s.sybilFlags >= 0 && s.observedArrivals === exact_index(s.independentClusters + s.sybilFlags) && (!(s.phase !== "Quiet") || s.independentClusters >= 1) && (!(s.independentClusters >= 1) || (s.wallet1Hash >= 1 && s.wallet1Hash <= maxHash && s.cluster1Hash >= 1 && s.cluster1Hash <= maxHash)) && (!(s.independentClusters === 1) || (s.wallet2Hash === 0 && s.cluster2Hash === 0 && s.lastWalletHash === s.wallet1Hash && s.lastClusterHash === s.cluster1Hash)) && (!(s.independentClusters === 2) || (s.lastWalletHash === s.wallet2Hash && s.lastClusterHash === s.cluster2Hash)) && (!(s.independentClusters >= 2) || (s.wallet2Hash >= 1 && s.wallet2Hash <= maxHash && s.cluster2Hash >= 1 && s.cluster2Hash <= maxHash && s.wallet1Hash !== s.wallet2Hash && s.cluster1Hash !== s.cluster2Hash)) && (!(s.independentClusters >= 3) || (s.lastWalletHash !== s.wallet1Hash && s.lastWalletHash !== s.wallet2Hash && s.lastClusterHash !== s.cluster1Hash && s.lastClusterHash !== s.cluster2Hash)) && (!(s.phase === "Confirmed" || s.phase === "Exhausted") || s.independentClusters >= minClusters) && (!(s.phase === "Invalidated" && s.proofWallIndex > 0) || s.independentClusters >= minClusters);
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysProofWallIndexConsistent(s: SwarmFormation): boolean {
  return s.proofWallCount === s.proofWallIndex && (!(s.phase === "Quiet" || s.phase === "Watching") || s.proofWallIndex === 0) && (!(s.phase === "Confirmed" || s.phase === "Exhausted") || s.proofWallIndex === 1) && (!(s.phase === "Invalidated") || (s.proofWallIndex === 0 || s.proofWallIndex === 1));
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysProofWallLiquidityAndToken2022(s: SwarmFormation): boolean {
  return s.blockingToken2022Flags === 0 && (!(s.proofWallIndex === 0) || s.poolReserveCents === 0) && (!(s.proofWallIndex === 0) || s.roundTripImpactBps === 0) && (!(s.proofWallIndex === 0) || s.entryPriceMicroUsd === 0) && (!(s.proofWallIndex === 0) || s.confirmedAt === 0) && (!(s.proofWallIndex === 0) || s.signalHash === 0) && (!(s.proofWallIndex > 0) || s.poolReserveCents >= minReserveCents) && (!(s.proofWallIndex > 0) || (s.roundTripImpactBps >= 0 && s.roundTripImpactBps <= maxRoundTripImpactBps)) && (!(s.proofWallIndex > 0) || s.entryPriceMicroUsd >= 1) && (!(s.proofWallIndex > 0) || (s.signalHash >= 1 && s.signalHash <= maxHash)) && (!(s.proofWallIndex > 0) || (s.confirmedAt >= s.firstEntryAt && exact_index(s.confirmedAt - s.firstEntryAt) <= s.windowSec));
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysOutcomeConsistency(s: SwarmFormation): boolean {
  return (!(s.phase === "Quiet" || s.phase === "Watching" || s.phase === "Confirmed") || !s.outcomeRecorded) && (!(s.phase === "Exhausted") || s.outcomeRecorded) && (!(s.phase === "Invalidated") || s.outcomeRecorded === s.proofWallIndex > 0) && (!(!s.outcomeRecorded) || s.outcomeReturnBps === 0) && (!s.outcomeRecorded || (s.outcomeReturnBps >= minOutcomeReturnBps && s.outcomeReturnBps <= maxOutcomeReturnBps));
}

/** Domain / Inductive safety invariants (spec/index.md) @throws {never} */
//@ pure
export function alwaysClockAndWindowValid(s: SwarmFormation): boolean {
  return s.windowSec >= minWindowSec && s.windowSec <= maxWindowSec && (!(s.phase !== "Quiet") || (s.firstEntryAt >= 1 && s.firstEntryAt <= s.lastEntryAt && s.lastEntryAt <= s.clock)) && (!(s.proofWallIndex > 0) || s.confirmedAt <= s.clock);
}

/** Domain / Monotonic clock, write-once Proof Wall, and terminal immutability (spec/index.md) @throws {never} */
//@ pure
export function stepClockMonotonic(before: SwarmFormation, after: SwarmFormation): boolean {
  return after.clock >= before.clock;
}

/** Domain / Monotonic clock, write-once Proof Wall, and terminal immutability (spec/index.md) @throws {never} */
//@ pure
export function stepTerminalImmutable(before: SwarmFormation, after: SwarmFormation): boolean {
  return !(before.phase === "Exhausted" || before.phase === "Invalidated") || equal_index(after, before);
}

/** Domain / Monotonic clock, write-once Proof Wall, and terminal immutability (spec/index.md) @throws {never} */
//@ pure
export function stepProofWallWriteOnce(before: SwarmFormation, after: SwarmFormation): boolean {
  return after.proofWallCount >= before.proofWallCount && (!(before.proofWallIndex > 0) || after.proofWallIndex === before.proofWallIndex) && (!(before.proofWallIndex > 0) || after.entryPriceMicroUsd === before.entryPriceMicroUsd) && (!(before.proofWallIndex > 0) || after.confirmedAt === before.confirmedAt) && (!(before.proofWallIndex > 0) || after.signalHash === before.signalHash) && (!(before.proofWallIndex > 0) || after.direction === before.direction);
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Opening a watch requires a valid PnL-gated smart wallet, minimum arrival volume, and in-window trade timestamp (spec/index.md) @throws {never} */
//@ pure
export function canOpenWatch(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: number, tradeTs: number, now: number): boolean {
  return s.phase === "Quiet" && validSmartWallet(wallet) && arrivalVolumeCents >= minArrivalVolumeCents && tradeTs >= 1 && tradeTs <= now && exact_index(now - tradeTs) <= s.windowSec;
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Opening a watch requires a valid PnL-gated smart wallet, minimum arrival volume, and in-window trade timestamp (spec/index.md) @throws {never} */
//@ pure
export function openWatch(s: SwarmFormation, wallet: SmartWallet, dir: SwarmDirection, arrivalVolumeCents: number, tradeTs: number, now: number): SwarmFormation {
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepEntryRules(s, "openWatch", \result)
  //@ ensures (inv(s) && canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepPromoteWritesProofWall(s, "openWatch", \result)
  return { ...s, phase: "Watching", direction: dir, observedArrivals: 1, independentClusters: 1, sybilFlags: 0, wallet1Hash: wallet.walletHash, wallet2Hash: 0, cluster1Hash: wallet.funderClusterHash, cluster2Hash: 0, lastWalletHash: wallet.walletHash, lastClusterHash: wallet.funderClusterHash, minDecidedTokensSeen: wallet.decidedTokens, minRealizedPnlCentsSeen: wallet.realizedPnlCents, minProfitFactorBpsSeen: wallet.profitFactorBps, maxAnomalousBpsSeen: wallet.anomalousBps, minArrivalVolumeCentsSeen: arrivalVolumeCents, firstEntryAt: tradeTs, lastEntryAt: tradeTs, clock: now };
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Recording an independent entry requires below-quorum count, minimum volume, distinct wallet/cluster, and active window (spec/index.md) @throws {never} */
//@ pure
export function canRecordQualifiedEntry(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: number, tradeTs: number, now: number): boolean {
  const local_0 = tradeTs < s.firstEntryAt ? tradeTs : s.firstEntryAt;
  return s.phase === "Watching" && s.independentClusters < minClusters && validSmartWallet(wallet) && arrivalVolumeCents >= minArrivalVolumeCents && wallet.walletHash !== s.wallet1Hash && wallet.walletHash !== s.wallet2Hash && wallet.funderClusterHash !== s.cluster1Hash && wallet.funderClusterHash !== s.cluster2Hash && tradeTs >= 1 && tradeTs <= now && now >= s.clock && exact_index(now - local_0) <= s.windowSec;
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Recording an independent entry requires below-quorum count, minimum volume, distinct wallet/cluster, and active window (spec/index.md) @throws {never} */
//@ pure
export function recordQualifiedEntry(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: number, tradeTs: number, now: number): SwarmFormation {
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepEntryRules(s, "recordQualifiedEntry", \result)
  //@ ensures (inv(s) && canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)) ==> stepPromoteWritesProofWall(s, "recordQualifiedEntry", \result)
  return { ...s, observedArrivals: exact_index(s.observedArrivals + 1), independentClusters: exact_index(s.independentClusters + 1), wallet2Hash: s.independentClusters === 1 ? wallet.walletHash : s.wallet2Hash, cluster2Hash: s.independentClusters === 1 ? wallet.funderClusterHash : s.cluster2Hash, lastWalletHash: wallet.walletHash, lastClusterHash: wallet.funderClusterHash, minDecidedTokensSeen: wallet.decidedTokens < s.minDecidedTokensSeen ? wallet.decidedTokens : s.minDecidedTokensSeen, minRealizedPnlCentsSeen: wallet.realizedPnlCents < s.minRealizedPnlCentsSeen ? wallet.realizedPnlCents : s.minRealizedPnlCentsSeen, minProfitFactorBpsSeen: wallet.profitFactorBps < s.minProfitFactorBpsSeen ? wallet.profitFactorBps : s.minProfitFactorBpsSeen, maxAnomalousBpsSeen: wallet.anomalousBps > s.maxAnomalousBpsSeen ? wallet.anomalousBps : s.maxAnomalousBpsSeen, minArrivalVolumeCentsSeen: arrivalVolumeCents < s.minArrivalVolumeCentsSeen ? arrivalVolumeCents : s.minArrivalVolumeCentsSeen, firstEntryAt: tradeTs < s.firstEntryAt ? tradeTs : s.firstEntryAt, lastEntryAt: tradeTs > s.lastEntryAt ? tradeTs : s.lastEntryAt, clock: now };
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Flagging a Sybil or duplicate cluster never inflates independent cluster counts (spec/index.md) @throws {never} */
//@ pure
export function canFlagSybilCluster(s: SwarmFormation, now: number): boolean {
  return s.phase === "Watching" && now >= s.clock;
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Flagging a Sybil or duplicate cluster never inflates independent cluster counts (spec/index.md) @throws {never} */
//@ pure
export function flagSybilCluster(s: SwarmFormation, now: number): SwarmFormation {
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> stepEntryRules(s, "flagSybilCluster", \result)
  //@ ensures (inv(s) && canFlagSybilCluster(s, now)) ==> stepPromoteWritesProofWall(s, "flagSybilCluster", \result)
  return { ...s, observedArrivals: exact_index(s.observedArrivals + 1), sybilFlags: exact_index(s.sybilFlags + 1), clock: now };
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Flagging a Sybil or duplicate cluster never inflates independent cluster counts (spec/index.md) @throws {never} */
//@ pure
export function stepEntryRules(before: SwarmFormation, via: string, after: SwarmFormation): boolean {
  return (!(via === "openWatch") || exact_index(after.clock - after.firstEntryAt) <= after.windowSec) && (!(via === "recordQualifiedEntry") || after.lastWalletHash !== before.lastWalletHash) && (!(via === "recordQualifiedEntry") || after.lastClusterHash !== before.lastClusterHash) && (!(via === "recordQualifiedEntry") || after.lastWalletHash !== before.wallet1Hash) && (!(via === "recordQualifiedEntry") || after.lastWalletHash !== before.wallet2Hash) && (!(via === "recordQualifiedEntry") || after.lastClusterHash !== before.cluster1Hash) && (!(via === "recordQualifiedEntry") || after.lastClusterHash !== before.cluster2Hash) && (!(via === "recordQualifiedEntry") || after.wallet1Hash === before.wallet1Hash) && (!(via === "recordQualifiedEntry") || after.cluster1Hash === before.cluster1Hash) && (!(via === "recordQualifiedEntry") || after.firstEntryAt <= before.firstEntryAt) && (!(via === "recordQualifiedEntry") || exact_index(after.clock - after.firstEntryAt) <= after.windowSec) && (!(via === "flagSybilCluster") || after.independentClusters === before.independentClusters);
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable (spec/index.md) @throws {never} */
//@ pure
export function sometimesWatching(s: SwarmFormation): boolean {
  return s.phase === "Watching" && s.independentClusters === 2;
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable (spec/index.md) @throws {never} */
//@ pure
export function sometimesSybilFlagged(s: SwarmFormation): boolean {
  return s.phase === "Watching" && s.sybilFlags >= 1;
}

/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable (spec/index.md) @throws {never} */
//@ pure
export function sometimesOutOfOrderArrivalAccepted(s: SwarmFormation): boolean {
  return s.phase === "Watching" && s.independentClusters === 2 && s.firstEntryAt < s.clock;
}

/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} */
//@ pure
export function canPromoteSwarm(s: SwarmFormation, gate: LiquidityGate, now: number): boolean {
  return s.phase === "Watching" && s.independentClusters >= minClusters && validLiquidityGate(gate) && now >= s.clock && exact_index(now - s.firstEntryAt) <= s.windowSec;
}

/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} */
//@ pure
export function promoteSwarm(s: SwarmFormation, gate: LiquidityGate, now: number): SwarmFormation {
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> stepEntryRules(s, "promoteSwarm", \result)
  //@ ensures (inv(s) && canPromoteSwarm(s, gate, now)) ==> stepPromoteWritesProofWall(s, "promoteSwarm", \result)
  return { ...s, phase: "Confirmed", poolReserveCents: gate.poolReserveCents, roundTripImpactBps: gate.roundTripImpactBps, blockingToken2022Flags: gate.blockingToken2022Flags, entryPriceMicroUsd: gate.entryPriceMicroUsd, confirmedAt: now, signalHash: gate.signalHash, proofWallIndex: exact_index(s.proofWallCount + 1), proofWallCount: exact_index(s.proofWallCount + 1), clock: now };
}

/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} */
//@ pure
export function stepPromoteWritesProofWall(before: SwarmFormation, via: string, after: SwarmFormation): boolean {
  return (!(via === "promoteSwarm") || after.proofWallCount === exact_index(before.proofWallCount + 1)) && (!(via === "promoteSwarm") || after.phase === "Confirmed");
}

/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} */
//@ pure
export function sometimesConfirmed(s: SwarmFormation): boolean {
  return s.phase === "Confirmed" && s.proofWallIndex === 1 && s.independentClusters >= minClusters;
}

/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} */
//@ pure
export function sometimesConfirmedDespiteSybilNoise(s: SwarmFormation): boolean {
  return s.phase === "Confirmed" && s.proofWallIndex === 1 && s.independentClusters >= minClusters && s.sybilFlags >= 1;
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Invalidating an unconfirmed watch leaves the Proof Wall untouched (spec/index.md) @throws {never} */
//@ pure
export function canInvalidateSwarm(s: SwarmFormation, now: number): boolean {
  return s.phase === "Watching" && now >= s.clock;
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Invalidating an unconfirmed watch leaves the Proof Wall untouched (spec/index.md) @throws {never} */
//@ pure
export function invalidateSwarm(s: SwarmFormation, now: number): SwarmFormation {
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> stepEntryRules(s, "invalidateSwarm", \result)
  //@ ensures (inv(s) && canInvalidateSwarm(s, now)) ==> stepPromoteWritesProofWall(s, "invalidateSwarm", \result)
  return { ...s, phase: "Invalidated", clock: now };
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Closing a confirmed swarm records realized return and locks Exhausted (spec/index.md) @throws {never} */
//@ pure
export function canCloseSwarmOutcome(s: SwarmFormation, outcomeReturnBps: number, now: number): boolean {
  return s.phase === "Confirmed" && outcomeReturnBps >= minOutcomeReturnBps && outcomeReturnBps <= maxOutcomeReturnBps && now >= s.clock;
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Closing a confirmed swarm records realized return and locks Exhausted (spec/index.md) @throws {never} */
//@ pure
export function closeSwarmOutcome(s: SwarmFormation, outcomeReturnBps: number, now: number): SwarmFormation {
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> stepEntryRules(s, "closeSwarmOutcome", \result)
  //@ ensures (inv(s) && canCloseSwarmOutcome(s, outcomeReturnBps, now)) ==> stepPromoteWritesProofWall(s, "closeSwarmOutcome", \result)
  return { ...s, phase: "Exhausted", outcomeReturnBps: outcomeReturnBps, outcomeRecorded: true, clock: now };
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Halting a confirmed swarm on pause or liquidity rug retains Proof Wall entry and records realized outcome (spec/index.md) @throws {never} */
//@ pure
export function canHaltSwarm(s: SwarmFormation, outcomeReturnBps: number, now: number): boolean {
  return s.phase === "Confirmed" && outcomeReturnBps >= minOutcomeReturnBps && outcomeReturnBps <= maxOutcomeReturnBps && now >= s.clock;
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Halting a confirmed swarm on pause or liquidity rug retains Proof Wall entry and records realized outcome (spec/index.md) @throws {never} */
//@ pure
export function haltSwarm(s: SwarmFormation, outcomeReturnBps: number, now: number): SwarmFormation {
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysQuietClean(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysPnLGatedWallets(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysClusterCountersConsistent(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysProofWallIndexConsistent(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysProofWallLiquidityAndToken2022(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysOutcomeConsistency(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> alwaysClockAndWindowValid(\result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> stepClockMonotonic(s, \result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> stepTerminalImmutable(s, \result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> stepProofWallWriteOnce(s, \result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> stepEntryRules(s, "haltSwarm", \result)
  //@ ensures (inv(s) && canHaltSwarm(s, outcomeReturnBps, now)) ==> stepPromoteWritesProofWall(s, "haltSwarm", \result)
  return { ...s, phase: "Invalidated", outcomeReturnBps: outcomeReturnBps, outcomeRecorded: true, clock: now };
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / All terminal outcomes are reachable (spec/index.md) @throws {never} */
//@ pure
export function sometimesInvalidatedBeforeConfirm(s: SwarmFormation): boolean {
  return s.phase === "Invalidated" && s.proofWallIndex === 0 && !s.outcomeRecorded;
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / All terminal outcomes are reachable (spec/index.md) @throws {never} */
//@ pure
export function sometimesExhausted(s: SwarmFormation): boolean {
  return s.phase === "Exhausted" && s.outcomeRecorded && s.proofWallIndex === 1;
}

/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / All terminal outcomes are reachable (spec/index.md) @throws {never} */
//@ pure
export function sometimesHaltedAfterConfirm(s: SwarmFormation): boolean {
  return s.phase === "Invalidated" && s.proofWallIndex === 1 && s.outcomeRecorded;
}

/** Do the rules allow this event in this state? @throws {never} */
//@ pure
export function enabled(current: SwarmFormation, event: Event): boolean {
  if (event.type === "openWatch") return canOpenWatch(current, event.wallet, event.arrivalVolumeCents, event.tradeTs, event.now);
  if (event.type === "recordQualifiedEntry") return canRecordQualifiedEntry(current, event.wallet, event.arrivalVolumeCents, event.tradeTs, event.now);
  if (event.type === "flagSybilCluster") return canFlagSybilCluster(current, event.now);
  if (event.type === "promoteSwarm") return canPromoteSwarm(current, event.gate, event.now);
  if (event.type === "invalidateSwarm") return canInvalidateSwarm(current, event.now);
  if (event.type === "closeSwarmOutcome") return canCloseSwarmOutcome(current, event.outcomeReturnBps, event.now);
  if (event.type === "haltSwarm") return canHaltSwarm(current, event.outcomeReturnBps, event.now);
  return false;
}

/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} */
//@ pure
export function step(current: SwarmFormation, event: Event): SwarmFormation {
  //@ requires inv(current)
  //@ ensures inv(\result)
  if (event.type === "openWatch") return canOpenWatch(current, event.wallet, event.arrivalVolumeCents, event.tradeTs, event.now) ? openWatch(current, event.wallet, event.dir, event.arrivalVolumeCents, event.tradeTs, event.now) : current;
  if (event.type === "recordQualifiedEntry") return canRecordQualifiedEntry(current, event.wallet, event.arrivalVolumeCents, event.tradeTs, event.now) ? recordQualifiedEntry(current, event.wallet, event.arrivalVolumeCents, event.tradeTs, event.now) : current;
  if (event.type === "flagSybilCluster") return canFlagSybilCluster(current, event.now) ? flagSybilCluster(current, event.now) : current;
  if (event.type === "promoteSwarm") return canPromoteSwarm(current, event.gate, event.now) ? promoteSwarm(current, event.gate, event.now) : current;
  if (event.type === "invalidateSwarm") return canInvalidateSwarm(current, event.now) ? invalidateSwarm(current, event.now) : current;
  if (event.type === "closeSwarmOutcome") return canCloseSwarmOutcome(current, event.outcomeReturnBps, event.now) ? closeSwarmOutcome(current, event.outcomeReturnBps, event.now) : current;
  if (event.type === "haltSwarm") return canHaltSwarm(current, event.outcomeReturnBps, event.now) ? haltSwarm(current, event.outcomeReturnBps, event.now) : current;
  return current;
}

/**
 * Turn an untrusted value into an event, or undefined if it is not one. Use it wherever events enter the program:
 * the proofs assume whole numbers and plain data, and this is what makes that true. The result is a fresh copy
 * with exactly the fields the event has, so nothing the caller keeps can change it afterwards. @throws {never}
 */
//@ skip
export function parseEvent(x: unknown): Event | undefined {
  try {
    if (typeof x !== "object" || x === null || Array.isArray(x)) return undefined;
    const raw = x as Record<string, unknown>;
    const type = Object.hasOwn(raw, "type") ? raw.type : undefined;
    const parse_SmartWallet = (v: unknown): SmartWallet | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; const f0_r0 = Object.hasOwn(o0, "decidedTokens") ? o0["decidedTokens"] : undefined; const f0_v0 = typeof f0_r0 === "number" && Number.isSafeInteger(f0_r0) ? f0_r0 + 0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "realizedPnlCents") ? o0["realizedPnlCents"] : undefined; const f0_v1 = typeof f0_r1 === "number" && Number.isSafeInteger(f0_r1) ? f0_r1 + 0 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "profitFactorBps") ? o0["profitFactorBps"] : undefined; const f0_v2 = typeof f0_r2 === "number" && Number.isSafeInteger(f0_r2) ? f0_r2 + 0 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "anomalousBps") ? o0["anomalousBps"] : undefined; const f0_v3 = typeof f0_r3 === "number" && Number.isSafeInteger(f0_r3) ? f0_r3 + 0 : undefined; if (f0_v3 === undefined) return undefined; const f0_r4 = Object.hasOwn(o0, "isMarketMakerOrArb") ? o0["isMarketMakerOrArb"] : undefined; const f0_v4 = typeof f0_r4 === "boolean" ? f0_r4 : undefined; if (f0_v4 === undefined) return undefined; const f0_r5 = Object.hasOwn(o0, "avgHoldSec") ? o0["avgHoldSec"] : undefined; const f0_v5 = typeof f0_r5 === "number" && Number.isSafeInteger(f0_r5) ? f0_r5 + 0 : undefined; if (f0_v5 === undefined) return undefined; const f0_r6 = Object.hasOwn(o0, "tradesPerDay") ? o0["tradesPerDay"] : undefined; const f0_v6 = typeof f0_r6 === "number" && Number.isSafeInteger(f0_r6) ? f0_r6 + 0 : undefined; if (f0_v6 === undefined) return undefined; const f0_r7 = Object.hasOwn(o0, "walletHash") ? o0["walletHash"] : undefined; const f0_v7 = typeof f0_r7 === "number" && Number.isSafeInteger(f0_r7) ? f0_r7 + 0 : undefined; if (f0_v7 === undefined) return undefined; const f0_r8 = Object.hasOwn(o0, "funderClusterHash") ? o0["funderClusterHash"] : undefined; const f0_v8 = typeof f0_r8 === "number" && Number.isSafeInteger(f0_r8) ? f0_r8 + 0 : undefined; if (f0_v8 === undefined) return undefined; const f0_r9 = Object.hasOwn(o0, "epistemicVerdict") ? o0["epistemicVerdict"] : undefined; const f0_v9 = (f0_r9 === "ActiveVerified" || f0_r9 === "PartialOffDex" || f0_r9 === "Unmeasured" || f0_r9 === "BotOrArb" || f0_r9 === "Fail") ? f0_r9 : undefined; if (f0_v9 === undefined) return undefined; const f0_r10 = Object.hasOwn(o0, "ledgerCoverageBps") ? o0["ledgerCoverageBps"] : undefined; const f0_v10 = typeof f0_r10 === "number" && Number.isSafeInteger(f0_r10) ? f0_r10 + 0 : undefined; if (f0_v10 === undefined) return undefined; const f0_r11 = Object.hasOwn(o0, "top1ConcentrationBps") ? o0["top1ConcentrationBps"] : undefined; const f0_v11 = typeof f0_r11 === "number" && Number.isSafeInteger(f0_r11) ? f0_r11 + 0 : undefined; if (f0_v11 === undefined) return undefined; const f0_r12 = Object.hasOwn(o0, "recentClosedLots14d") ? o0["recentClosedLots14d"] : undefined; const f0_v12 = typeof f0_r12 === "number" && Number.isSafeInteger(f0_r12) ? f0_r12 + 0 : undefined; if (f0_v12 === undefined) return undefined; const f0_r13 = Object.hasOwn(o0, "g2CurrencyPass") ? o0["g2CurrencyPass"] : undefined; const f0_v13 = typeof f0_r13 === "boolean" ? f0_r13 : undefined; if (f0_v13 === undefined) return undefined; const f0_r14 = Object.hasOwn(o0, "heldBagDrawdownBps") ? o0["heldBagDrawdownBps"] : undefined; const f0_v14 = typeof f0_r14 === "number" && Number.isSafeInteger(f0_r14) ? f0_r14 + 0 : undefined; if (f0_v14 === undefined) return undefined; return { decidedTokens: f0_v0, realizedPnlCents: f0_v1, profitFactorBps: f0_v2, anomalousBps: f0_v3, isMarketMakerOrArb: f0_v4, avgHoldSec: f0_v5, tradesPerDay: f0_v6, walletHash: f0_v7, funderClusterHash: f0_v8, epistemicVerdict: f0_v9, ledgerCoverageBps: f0_v10, top1ConcentrationBps: f0_v11, recentClosedLots14d: f0_v12, g2CurrencyPass: f0_v13, heldBagDrawdownBps: f0_v14 }; };
    const parse_LiquidityGate = (v: unknown): LiquidityGate | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; const f0_r0 = Object.hasOwn(o0, "poolReserveCents") ? o0["poolReserveCents"] : undefined; const f0_v0 = typeof f0_r0 === "number" && Number.isSafeInteger(f0_r0) ? f0_r0 + 0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "roundTripImpactBps") ? o0["roundTripImpactBps"] : undefined; const f0_v1 = typeof f0_r1 === "number" && Number.isSafeInteger(f0_r1) ? f0_r1 + 0 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "blockingToken2022Flags") ? o0["blockingToken2022Flags"] : undefined; const f0_v2 = typeof f0_r2 === "number" && Number.isSafeInteger(f0_r2) ? f0_r2 + 0 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "entryPriceMicroUsd") ? o0["entryPriceMicroUsd"] : undefined; const f0_v3 = typeof f0_r3 === "number" && Number.isSafeInteger(f0_r3) ? f0_r3 + 0 : undefined; if (f0_v3 === undefined) return undefined; const f0_r4 = Object.hasOwn(o0, "signalHash") ? o0["signalHash"] : undefined; const f0_v4 = typeof f0_r4 === "number" && Number.isSafeInteger(f0_r4) ? f0_r4 + 0 : undefined; if (f0_v4 === undefined) return undefined; return { poolReserveCents: f0_v0, roundTripImpactBps: f0_v1, blockingToken2022Flags: f0_v2, entryPriceMicroUsd: f0_v3, signalHash: f0_v4 }; };
    if (type === "openWatch") { const r0 = Object.hasOwn(raw, "wallet") ? raw["wallet"] : undefined; const p0 = parse_SmartWallet(r0); if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "dir") ? raw["dir"] : undefined; const p1 = (r1 === "Accumulation" || r1 === "Distribution") ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "arrivalVolumeCents") ? raw["arrivalVolumeCents"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; const r3 = Object.hasOwn(raw, "tradeTs") ? raw["tradeTs"] : undefined; const p3 = typeof r3 === "number" && Number.isSafeInteger(r3) ? r3 + 0 : undefined; if (p3 === undefined) return undefined; const r4 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p4 = typeof r4 === "number" && Number.isSafeInteger(r4) ? r4 + 0 : undefined; if (p4 === undefined) return undefined; return { type: "openWatch", wallet: p0, dir: p1, arrivalVolumeCents: p2, tradeTs: p3, now: p4 }; }
    if (type === "recordQualifiedEntry") { const r0 = Object.hasOwn(raw, "wallet") ? raw["wallet"] : undefined; const p0 = parse_SmartWallet(r0); if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "arrivalVolumeCents") ? raw["arrivalVolumeCents"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "tradeTs") ? raw["tradeTs"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; const r3 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p3 = typeof r3 === "number" && Number.isSafeInteger(r3) ? r3 + 0 : undefined; if (p3 === undefined) return undefined; return { type: "recordQualifiedEntry", wallet: p0, arrivalVolumeCents: p1, tradeTs: p2, now: p3 }; }
    if (type === "flagSybilCluster") { const r0 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; return { type: "flagSybilCluster", now: p0 }; }
    if (type === "promoteSwarm") { const r0 = Object.hasOwn(raw, "gate") ? raw["gate"] : undefined; const p0 = parse_LiquidityGate(r0); if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; return { type: "promoteSwarm", gate: p0, now: p1 }; }
    if (type === "invalidateSwarm") { const r0 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; return { type: "invalidateSwarm", now: p0 }; }
    if (type === "closeSwarmOutcome") { const r0 = Object.hasOwn(raw, "outcomeReturnBps") ? raw["outcomeReturnBps"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; return { type: "closeSwarmOutcome", outcomeReturnBps: p0, now: p1 }; }
    if (type === "haltSwarm") { const r0 = Object.hasOwn(raw, "outcomeReturnBps") ? raw["outcomeReturnBps"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; return { type: "haltSwarm", outcomeReturnBps: p0, now: p1 }; }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Turn an untrusted value, such as a state loaded from storage, into a state, or undefined if it is not one. It must
 * have exactly the state's shape (no other fields, whole numbers within their declared bounds, sets that hold nothing
 * twice, prototype-free maps) and satisfy every `always` rule. The result is a fresh copy, so nothing the caller
 * keeps can change it afterwards. @throws {never}
 */
//@ skip
export function parseState(x: unknown): SwarmFormation | undefined {
  try {
    const parse_SwarmFormation = (v: unknown): SwarmFormation | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; if (Object.keys(o0).length !== 30) return undefined; const f0_r0 = Object.hasOwn(o0, "phase") ? o0["phase"] : undefined; const f0_v0 = (f0_r0 === "Quiet" || f0_r0 === "Watching" || f0_r0 === "Confirmed" || f0_r0 === "Exhausted" || f0_r0 === "Invalidated") ? f0_r0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "direction") ? o0["direction"] : undefined; const f0_v1 = (f0_r1 === "Accumulation" || f0_r1 === "Distribution") ? f0_r1 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "observedArrivals") ? o0["observedArrivals"] : undefined; const f0_v2 = typeof f0_r2 === "number" && Number.isSafeInteger(f0_r2) ? f0_r2 + 0 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "independentClusters") ? o0["independentClusters"] : undefined; const f0_v3 = typeof f0_r3 === "number" && Number.isSafeInteger(f0_r3) ? f0_r3 + 0 : undefined; if (f0_v3 === undefined) return undefined; const f0_r4 = Object.hasOwn(o0, "sybilFlags") ? o0["sybilFlags"] : undefined; const f0_v4 = typeof f0_r4 === "number" && Number.isSafeInteger(f0_r4) ? f0_r4 + 0 : undefined; if (f0_v4 === undefined) return undefined; const f0_r5 = Object.hasOwn(o0, "wallet1Hash") ? o0["wallet1Hash"] : undefined; const f0_v5 = typeof f0_r5 === "number" && Number.isSafeInteger(f0_r5) ? f0_r5 + 0 : undefined; if (f0_v5 === undefined) return undefined; const f0_r6 = Object.hasOwn(o0, "wallet2Hash") ? o0["wallet2Hash"] : undefined; const f0_v6 = typeof f0_r6 === "number" && Number.isSafeInteger(f0_r6) ? f0_r6 + 0 : undefined; if (f0_v6 === undefined) return undefined; const f0_r7 = Object.hasOwn(o0, "cluster1Hash") ? o0["cluster1Hash"] : undefined; const f0_v7 = typeof f0_r7 === "number" && Number.isSafeInteger(f0_r7) ? f0_r7 + 0 : undefined; if (f0_v7 === undefined) return undefined; const f0_r8 = Object.hasOwn(o0, "cluster2Hash") ? o0["cluster2Hash"] : undefined; const f0_v8 = typeof f0_r8 === "number" && Number.isSafeInteger(f0_r8) ? f0_r8 + 0 : undefined; if (f0_v8 === undefined) return undefined; const f0_r9 = Object.hasOwn(o0, "lastWalletHash") ? o0["lastWalletHash"] : undefined; const f0_v9 = typeof f0_r9 === "number" && Number.isSafeInteger(f0_r9) ? f0_r9 + 0 : undefined; if (f0_v9 === undefined) return undefined; const f0_r10 = Object.hasOwn(o0, "lastClusterHash") ? o0["lastClusterHash"] : undefined; const f0_v10 = typeof f0_r10 === "number" && Number.isSafeInteger(f0_r10) ? f0_r10 + 0 : undefined; if (f0_v10 === undefined) return undefined; const f0_r11 = Object.hasOwn(o0, "minDecidedTokensSeen") ? o0["minDecidedTokensSeen"] : undefined; const f0_v11 = typeof f0_r11 === "number" && Number.isSafeInteger(f0_r11) ? f0_r11 + 0 : undefined; if (f0_v11 === undefined) return undefined; const f0_r12 = Object.hasOwn(o0, "minRealizedPnlCentsSeen") ? o0["minRealizedPnlCentsSeen"] : undefined; const f0_v12 = typeof f0_r12 === "number" && Number.isSafeInteger(f0_r12) ? f0_r12 + 0 : undefined; if (f0_v12 === undefined) return undefined; const f0_r13 = Object.hasOwn(o0, "minProfitFactorBpsSeen") ? o0["minProfitFactorBpsSeen"] : undefined; const f0_v13 = typeof f0_r13 === "number" && Number.isSafeInteger(f0_r13) ? f0_r13 + 0 : undefined; if (f0_v13 === undefined) return undefined; const f0_r14 = Object.hasOwn(o0, "maxAnomalousBpsSeen") ? o0["maxAnomalousBpsSeen"] : undefined; const f0_v14 = typeof f0_r14 === "number" && Number.isSafeInteger(f0_r14) ? f0_r14 + 0 : undefined; if (f0_v14 === undefined) return undefined; const f0_r15 = Object.hasOwn(o0, "minArrivalVolumeCentsSeen") ? o0["minArrivalVolumeCentsSeen"] : undefined; const f0_v15 = typeof f0_r15 === "number" && Number.isSafeInteger(f0_r15) ? f0_r15 + 0 : undefined; if (f0_v15 === undefined) return undefined; const f0_r16 = Object.hasOwn(o0, "firstEntryAt") ? o0["firstEntryAt"] : undefined; const f0_v16 = typeof f0_r16 === "number" && Number.isSafeInteger(f0_r16) ? f0_r16 + 0 : undefined; if (f0_v16 === undefined) return undefined; const f0_r17 = Object.hasOwn(o0, "lastEntryAt") ? o0["lastEntryAt"] : undefined; const f0_v17 = typeof f0_r17 === "number" && Number.isSafeInteger(f0_r17) ? f0_r17 + 0 : undefined; if (f0_v17 === undefined) return undefined; const f0_r18 = Object.hasOwn(o0, "windowSec") ? o0["windowSec"] : undefined; const f0_v18 = typeof f0_r18 === "number" && Number.isSafeInteger(f0_r18) ? f0_r18 + 0 : undefined; if (f0_v18 === undefined) return undefined; const f0_r19 = Object.hasOwn(o0, "poolReserveCents") ? o0["poolReserveCents"] : undefined; const f0_v19 = typeof f0_r19 === "number" && Number.isSafeInteger(f0_r19) ? f0_r19 + 0 : undefined; if (f0_v19 === undefined) return undefined; const f0_r20 = Object.hasOwn(o0, "roundTripImpactBps") ? o0["roundTripImpactBps"] : undefined; const f0_v20 = typeof f0_r20 === "number" && Number.isSafeInteger(f0_r20) ? f0_r20 + 0 : undefined; if (f0_v20 === undefined) return undefined; const f0_r21 = Object.hasOwn(o0, "blockingToken2022Flags") ? o0["blockingToken2022Flags"] : undefined; const f0_v21 = typeof f0_r21 === "number" && Number.isSafeInteger(f0_r21) ? f0_r21 + 0 : undefined; if (f0_v21 === undefined) return undefined; const f0_r22 = Object.hasOwn(o0, "entryPriceMicroUsd") ? o0["entryPriceMicroUsd"] : undefined; const f0_v22 = typeof f0_r22 === "number" && Number.isSafeInteger(f0_r22) ? f0_r22 + 0 : undefined; if (f0_v22 === undefined) return undefined; const f0_r23 = Object.hasOwn(o0, "confirmedAt") ? o0["confirmedAt"] : undefined; const f0_v23 = typeof f0_r23 === "number" && Number.isSafeInteger(f0_r23) ? f0_r23 + 0 : undefined; if (f0_v23 === undefined) return undefined; const f0_r24 = Object.hasOwn(o0, "signalHash") ? o0["signalHash"] : undefined; const f0_v24 = typeof f0_r24 === "number" && Number.isSafeInteger(f0_r24) ? f0_r24 + 0 : undefined; if (f0_v24 === undefined) return undefined; const f0_r25 = Object.hasOwn(o0, "proofWallIndex") ? o0["proofWallIndex"] : undefined; const f0_v25 = typeof f0_r25 === "number" && Number.isSafeInteger(f0_r25) ? f0_r25 + 0 : undefined; if (f0_v25 === undefined) return undefined; const f0_r26 = Object.hasOwn(o0, "proofWallCount") ? o0["proofWallCount"] : undefined; const f0_v26 = typeof f0_r26 === "number" && Number.isSafeInteger(f0_r26) ? f0_r26 + 0 : undefined; if (f0_v26 === undefined) return undefined; const f0_r27 = Object.hasOwn(o0, "outcomeReturnBps") ? o0["outcomeReturnBps"] : undefined; const f0_v27 = typeof f0_r27 === "number" && Number.isSafeInteger(f0_r27) ? f0_r27 + 0 : undefined; if (f0_v27 === undefined) return undefined; const f0_r28 = Object.hasOwn(o0, "outcomeRecorded") ? o0["outcomeRecorded"] : undefined; const f0_v28 = typeof f0_r28 === "boolean" ? f0_r28 : undefined; if (f0_v28 === undefined) return undefined; const f0_r29 = Object.hasOwn(o0, "clock") ? o0["clock"] : undefined; const f0_v29 = typeof f0_r29 === "number" && Number.isSafeInteger(f0_r29) ? f0_r29 + 0 : undefined; if (f0_v29 === undefined) return undefined; return { phase: f0_v0, direction: f0_v1, observedArrivals: f0_v2, independentClusters: f0_v3, sybilFlags: f0_v4, wallet1Hash: f0_v5, wallet2Hash: f0_v6, cluster1Hash: f0_v7, cluster2Hash: f0_v8, lastWalletHash: f0_v9, lastClusterHash: f0_v10, minDecidedTokensSeen: f0_v11, minRealizedPnlCentsSeen: f0_v12, minProfitFactorBpsSeen: f0_v13, maxAnomalousBpsSeen: f0_v14, minArrivalVolumeCentsSeen: f0_v15, firstEntryAt: f0_v16, lastEntryAt: f0_v17, windowSec: f0_v18, poolReserveCents: f0_v19, roundTripImpactBps: f0_v20, blockingToken2022Flags: f0_v21, entryPriceMicroUsd: f0_v22, confirmedAt: f0_v23, signalHash: f0_v24, proofWallIndex: f0_v25, proofWallCount: f0_v26, outcomeReturnBps: f0_v27, outcomeRecorded: f0_v28, clock: f0_v29 }; };
    const parsed: SwarmFormation | undefined = parse_SwarmFormation(x);
    return parsed !== undefined && inv(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Proof obligation: the initial state satisfies every `always` rule. */
export function initialHolds(): SwarmFormation {
  //@ ensures inv(\result)
  return initial;
}

/** An integer result, which must be exact: past 2^53 a number is rounded, where Quint's and the proof's integers are not. */
export function exact_index(n: number): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`an integer result is ${n}, beyond 2^53, where TypeScript cannot hold it exactly`);
  return n === 0 ? 0 : n;
}

/** Equality by structure, as Quint and the proof compare records, lists, maps and variants (none holds a set). @throws {never} */
export function equal_index(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equal_index(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((k) => Object.hasOwn(b, k) && equal_index((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
