// Generated directly from spec/index.md by vibestack/gen/dafny.ts

datatype SwarmPhase = Quiet | Watching | Confirmed | Exhausted | Invalidated

datatype SwarmDirection = Accumulation | Distribution

datatype EpistemicVerdict = ActiveVerified | PartialOffDex | Unmeasured | BotOrArb | Fail

datatype SmartWallet = SmartWallet(decidedTokens: int, realizedPnlCents: int, profitFactorBps: int, anomalousBps: int, isMarketMakerOrArb: bool, avgHoldSec: int, tradesPerDay: int, walletHash: int, funderClusterHash: int, epistemicVerdict: EpistemicVerdict, ledgerCoverageBps: int, top1ConcentrationBps: int, recentClosedLots14d: int, g2CurrencyPass: bool, heldBagDrawdownBps: int)

datatype LiquidityGate = LiquidityGate(poolReserveCents: int, roundTripImpactBps: int, blockingToken2022Flags: int, entryPriceMicroUsd: int, signalHash: int)

datatype SwarmFormation = SwarmFormation(phase: SwarmPhase, direction: SwarmDirection, observedArrivals: int, independentClusters: int, sybilFlags: int, wallet1Hash: int, wallet2Hash: int, cluster1Hash: int, cluster2Hash: int, lastWalletHash: int, lastClusterHash: int, minDecidedTokensSeen: int, minRealizedPnlCentsSeen: int, minProfitFactorBpsSeen: int, maxAnomalousBpsSeen: int, minArrivalVolumeCentsSeen: int, firstEntryAt: int, lastEntryAt: int, windowSec: int, poolReserveCents: int, roundTripImpactBps: int, blockingToken2022Flags: int, entryPriceMicroUsd: int, confirmedAt: int, signalHash: int, proofWallIndex: int, proofWallCount: int, outcomeReturnBps: int, outcomeRecorded: bool, clock: int)

datatype Event = openWatch(wallet: SmartWallet, dir: SwarmDirection, arrivalVolumeCents: int, tradeTs: int, now: int) | recordQualifiedEntry(wallet: SmartWallet, arrivalVolumeCents: int, tradeTs: int, now: int) | flagSybilCluster(now: int) | promoteSwarm(gate: LiquidityGate, now: int) | invalidateSwarm(now: int) | closeSwarmOutcome(outcomeReturnBps: int, now: int) | haltSwarm(outcomeReturnBps: int, now: int)

function inv(current: SwarmFormation): bool
{
  ((((((alwaysQuietClean(current) && alwaysPnLGatedWallets(current)) && alwaysClusterCountersConsistent(current)) && alwaysProofWallIndexConsistent(current)) && alwaysProofWallLiquidityAndToken2022(current)) && alwaysOutcomeConsistency(current)) && alwaysClockAndWindowValid(current))
}

function validSmartWallet(w: SmartWallet): bool
{
  ((((((((((((((((((((((w.decidedTokens >= minDecidedTokens) && (w.realizedPnlCents >= minRealizedPnlCents)) && (w.profitFactorBps >= minProfitFactorBps)) && (w.anomalousBps >= 0)) && (w.anomalousBps <= maxAnomalousBps)) && !(w.isMarketMakerOrArb)) && (w.avgHoldSec >= minAvgHoldSec)) && (w.tradesPerDay >= minTradesPerDay)) && (w.tradesPerDay <= maxTradesPerDay)) && (w.walletHash >= 1)) && (w.walletHash <= maxHash)) && (w.funderClusterHash >= 1)) && (w.funderClusterHash <= maxHash)) && w.epistemicVerdict.ActiveVerified?) && (w.ledgerCoverageBps >= minLedgerCoverageBps)) && (w.ledgerCoverageBps <= 10000)) && (w.top1ConcentrationBps >= 0)) && (w.top1ConcentrationBps <= maxTop1ConcentrationBps)) && (w.recentClosedLots14d >= minRecentClosedLots14d)) && w.g2CurrencyPass) && (w.heldBagDrawdownBps >= 0)) && (w.heldBagDrawdownBps <= maxHeldBagDrawdownBps))
}

function validLiquidityGate(g: LiquidityGate): bool
{
  (((((((g.poolReserveCents >= minReserveCents) && (g.roundTripImpactBps >= 0)) && (g.roundTripImpactBps <= maxRoundTripImpactBps)) && (g.blockingToken2022Flags == 0)) && (g.entryPriceMicroUsd >= 1)) && (g.signalHash >= 1)) && (g.signalHash <= maxHash))
}

function alwaysQuietClean(s: SwarmFormation): bool
{
  ((((((((((((((((!(s.phase.Quiet?) || (s.independentClusters == 0)) && (!(s.phase.Quiet?) || (s.sybilFlags == 0))) && (!(s.phase.Quiet?) || (s.wallet1Hash == 0))) && (!(s.phase.Quiet?) || (s.wallet2Hash == 0))) && (!(s.phase.Quiet?) || (s.cluster1Hash == 0))) && (!(s.phase.Quiet?) || (s.cluster2Hash == 0))) && (!(s.phase.Quiet?) || (s.lastWalletHash == 0))) && (!(s.phase.Quiet?) || (s.lastClusterHash == 0))) && (!(s.phase.Quiet?) || (s.firstEntryAt == 0))) && (!(s.phase.Quiet?) || (s.lastEntryAt == 0))) && (!(s.phase.Quiet?) || (s.minDecidedTokensSeen == 0))) && (!(s.phase.Quiet?) || (s.minRealizedPnlCentsSeen == 0))) && (!(s.phase.Quiet?) || (s.minProfitFactorBpsSeen == 0))) && (!(s.phase.Quiet?) || (s.maxAnomalousBpsSeen == 0))) && (!(s.phase.Quiet?) || (s.minArrivalVolumeCentsSeen == 0))) && (!(s.phase.Quiet?) || (s.clock == 0)))
}

function alwaysPnLGatedWallets(s: SwarmFormation): bool
{
  (((((((!((!s.phase.Quiet?)) || (s.minDecidedTokensSeen >= minDecidedTokens)) && (!((!s.phase.Quiet?)) || (s.minRealizedPnlCentsSeen >= minRealizedPnlCents))) && (!((!s.phase.Quiet?)) || (s.minProfitFactorBpsSeen >= minProfitFactorBps))) && (!((!s.phase.Quiet?)) || ((s.maxAnomalousBpsSeen >= 0) && (s.maxAnomalousBpsSeen <= maxAnomalousBps)))) && (!((!s.phase.Quiet?)) || (s.minArrivalVolumeCentsSeen >= minArrivalVolumeCents))) && (!((!s.phase.Quiet?)) || ((s.lastWalletHash >= 1) && (s.lastWalletHash <= maxHash)))) && (!((!s.phase.Quiet?)) || ((s.lastClusterHash >= 1) && (s.lastClusterHash <= maxHash))))
}

function alwaysClusterCountersConsistent(s: SwarmFormation): bool
{
  ((((((((((((s.independentClusters >= 0) && (s.independentClusters <= minClusters)) && (s.sybilFlags >= 0)) && (s.observedArrivals == (s.independentClusters + s.sybilFlags))) && (!((!s.phase.Quiet?)) || (s.independentClusters >= 1))) && (!((s.independentClusters >= 1)) || ((((s.wallet1Hash >= 1) && (s.wallet1Hash <= maxHash)) && (s.cluster1Hash >= 1)) && (s.cluster1Hash <= maxHash)))) && (!((s.independentClusters == 1)) || ((((s.wallet2Hash == 0) && (s.cluster2Hash == 0)) && (s.lastWalletHash == s.wallet1Hash)) && (s.lastClusterHash == s.cluster1Hash)))) && (!((s.independentClusters == 2)) || ((s.lastWalletHash == s.wallet2Hash) && (s.lastClusterHash == s.cluster2Hash)))) && (!((s.independentClusters >= 2)) || ((((((s.wallet2Hash >= 1) && (s.wallet2Hash <= maxHash)) && (s.cluster2Hash >= 1)) && (s.cluster2Hash <= maxHash)) && (s.wallet1Hash != s.wallet2Hash)) && (s.cluster1Hash != s.cluster2Hash)))) && (!((s.independentClusters >= 3)) || ((((s.lastWalletHash != s.wallet1Hash) && (s.lastWalletHash != s.wallet2Hash)) && (s.lastClusterHash != s.cluster1Hash)) && (s.lastClusterHash != s.cluster2Hash)))) && (!((s.phase.Confirmed? || s.phase.Exhausted?)) || (s.independentClusters >= minClusters))) && (!((s.phase.Invalidated? && (s.proofWallIndex > 0))) || (s.independentClusters >= minClusters)))
}

function alwaysProofWallIndexConsistent(s: SwarmFormation): bool
{
  ((((s.proofWallCount == s.proofWallIndex) && (!((s.phase.Quiet? || s.phase.Watching?)) || (s.proofWallIndex == 0))) && (!((s.phase.Confirmed? || s.phase.Exhausted?)) || (s.proofWallIndex == 1))) && (!(s.phase.Invalidated?) || ((s.proofWallIndex == 0) || (s.proofWallIndex == 1))))
}

function alwaysProofWallLiquidityAndToken2022(s: SwarmFormation): bool
{
  (((((((((((s.blockingToken2022Flags == 0) && (!((s.proofWallIndex == 0)) || (s.poolReserveCents == 0))) && (!((s.proofWallIndex == 0)) || (s.roundTripImpactBps == 0))) && (!((s.proofWallIndex == 0)) || (s.entryPriceMicroUsd == 0))) && (!((s.proofWallIndex == 0)) || (s.confirmedAt == 0))) && (!((s.proofWallIndex == 0)) || (s.signalHash == 0))) && (!((s.proofWallIndex > 0)) || (s.poolReserveCents >= minReserveCents))) && (!((s.proofWallIndex > 0)) || ((s.roundTripImpactBps >= 0) && (s.roundTripImpactBps <= maxRoundTripImpactBps)))) && (!((s.proofWallIndex > 0)) || (s.entryPriceMicroUsd >= 1))) && (!((s.proofWallIndex > 0)) || ((s.signalHash >= 1) && (s.signalHash <= maxHash)))) && (!((s.proofWallIndex > 0)) || ((s.confirmedAt >= s.firstEntryAt) && ((s.confirmedAt - s.firstEntryAt) <= s.windowSec))))
}

function alwaysOutcomeConsistency(s: SwarmFormation): bool
{
  (((((!(((s.phase.Quiet? || s.phase.Watching?) || s.phase.Confirmed?)) || !(s.outcomeRecorded)) && (!(s.phase.Exhausted?) || s.outcomeRecorded)) && (!(s.phase.Invalidated?) || (s.outcomeRecorded == (s.proofWallIndex > 0)))) && (!(!(s.outcomeRecorded)) || (s.outcomeReturnBps == 0))) && (!(s.outcomeRecorded) || ((s.outcomeReturnBps >= minOutcomeReturnBps) && (s.outcomeReturnBps <= maxOutcomeReturnBps))))
}

function alwaysClockAndWindowValid(s: SwarmFormation): bool
{
  ((((s.windowSec >= minWindowSec) && (s.windowSec <= maxWindowSec)) && (!((!s.phase.Quiet?)) || (((s.firstEntryAt >= 1) && (s.firstEntryAt <= s.lastEntryAt)) && (s.lastEntryAt <= s.clock)))) && (!((s.proofWallIndex > 0)) || (s.confirmedAt <= s.clock)))
}

function stepClockMonotonic(before: SwarmFormation, after: SwarmFormation): bool
{
  (after.clock >= before.clock)
}

function stepTerminalImmutable(before: SwarmFormation, after: SwarmFormation): bool
{
  (!((before.phase.Exhausted? || before.phase.Invalidated?)) || (after == before))
}

function stepProofWallWriteOnce(before: SwarmFormation, after: SwarmFormation): bool
{
  ((((((after.proofWallCount >= before.proofWallCount) && (!((before.proofWallIndex > 0)) || (after.proofWallIndex == before.proofWallIndex))) && (!((before.proofWallIndex > 0)) || (after.entryPriceMicroUsd == before.entryPriceMicroUsd))) && (!((before.proofWallIndex > 0)) || (after.confirmedAt == before.confirmedAt))) && (!((before.proofWallIndex > 0)) || (after.signalHash == before.signalHash))) && (!((before.proofWallIndex > 0)) || (after.direction == before.direction)))
}

function canOpenWatch(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: int, tradeTs: int, now: int): bool
{
  (((((s.phase.Quiet? && validSmartWallet(wallet)) && (arrivalVolumeCents >= minArrivalVolumeCents)) && (tradeTs >= 1)) && (tradeTs <= now)) && ((now - tradeTs) <= s.windowSec))
}

function openWatch(s: SwarmFormation, wallet: SmartWallet, dir: SwarmDirection, arrivalVolumeCents: int, tradeTs: int, now: int): SwarmFormation
{
  s.(phase := Watching, direction := dir, observedArrivals := 1, independentClusters := 1, sybilFlags := 0, wallet1Hash := wallet.walletHash, wallet2Hash := 0, cluster1Hash := wallet.funderClusterHash, cluster2Hash := 0, lastWalletHash := wallet.walletHash, lastClusterHash := wallet.funderClusterHash, minDecidedTokensSeen := wallet.decidedTokens, minRealizedPnlCentsSeen := wallet.realizedPnlCents, minProfitFactorBpsSeen := wallet.profitFactorBps, maxAnomalousBpsSeen := wallet.anomalousBps, minArrivalVolumeCentsSeen := arrivalVolumeCents, firstEntryAt := tradeTs, lastEntryAt := tradeTs, clock := now)
}

lemma openWatch_ensures(s: SwarmFormation, wallet: SmartWallet, dir: SwarmDirection, arrivalVolumeCents: int, tradeTs: int, now: int)
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysQuietClean(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysPnLGatedWallets(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysClusterCountersConsistent(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysProofWallIndexConsistent(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysProofWallLiquidityAndToken2022(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysOutcomeConsistency(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysClockAndWindowValid(openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepClockMonotonic(s, openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepTerminalImmutable(s, openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepProofWallWriteOnce(s, openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepEntryRules(s, "openWatch", openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepPromoteWritesProofWall(s, "openWatch", openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now)))
{
}

function canRecordQualifiedEntry(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: int, tradeTs: int, now: int): bool
{
  var local_0 := (if (tradeTs < s.firstEntryAt) then tradeTs else s.firstEntryAt);
  (((((((((((s.phase.Watching? && (s.independentClusters < minClusters)) && validSmartWallet(wallet)) && (arrivalVolumeCents >= minArrivalVolumeCents)) && (wallet.walletHash != s.wallet1Hash)) && (wallet.walletHash != s.wallet2Hash)) && (wallet.funderClusterHash != s.cluster1Hash)) && (wallet.funderClusterHash != s.cluster2Hash)) && (tradeTs >= 1)) && (tradeTs <= now)) && (now >= s.clock)) && ((now - local_0) <= s.windowSec))
}

function recordQualifiedEntry(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: int, tradeTs: int, now: int): SwarmFormation
{
  s.(observedArrivals := (s.observedArrivals + 1), independentClusters := (s.independentClusters + 1), wallet2Hash := (if (s.independentClusters == 1) then wallet.walletHash else s.wallet2Hash), cluster2Hash := (if (s.independentClusters == 1) then wallet.funderClusterHash else s.cluster2Hash), lastWalletHash := wallet.walletHash, lastClusterHash := wallet.funderClusterHash, minDecidedTokensSeen := (if (wallet.decidedTokens < s.minDecidedTokensSeen) then wallet.decidedTokens else s.minDecidedTokensSeen), minRealizedPnlCentsSeen := (if (wallet.realizedPnlCents < s.minRealizedPnlCentsSeen) then wallet.realizedPnlCents else s.minRealizedPnlCentsSeen), minProfitFactorBpsSeen := (if (wallet.profitFactorBps < s.minProfitFactorBpsSeen) then wallet.profitFactorBps else s.minProfitFactorBpsSeen), maxAnomalousBpsSeen := (if (wallet.anomalousBps > s.maxAnomalousBpsSeen) then wallet.anomalousBps else s.maxAnomalousBpsSeen), minArrivalVolumeCentsSeen := (if (arrivalVolumeCents < s.minArrivalVolumeCentsSeen) then arrivalVolumeCents else s.minArrivalVolumeCentsSeen), firstEntryAt := (if (tradeTs < s.firstEntryAt) then tradeTs else s.firstEntryAt), lastEntryAt := (if (tradeTs > s.lastEntryAt) then tradeTs else s.lastEntryAt), clock := now)
}

lemma recordQualifiedEntry_ensures(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: int, tradeTs: int, now: int)
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysQuietClean(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysPnLGatedWallets(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysClusterCountersConsistent(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysProofWallIndexConsistent(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysProofWallLiquidityAndToken2022(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysOutcomeConsistency(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> alwaysClockAndWindowValid(recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepClockMonotonic(s, recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepTerminalImmutable(s, recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepProofWallWriteOnce(s, recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepEntryRules(s, "recordQualifiedEntry", recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
  ensures (inv(s) ==> canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now) ==> stepPromoteWritesProofWall(s, "recordQualifiedEntry", recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now)))
{
}

function canFlagSybilCluster(s: SwarmFormation, now: int): bool
{
  (s.phase.Watching? && (now >= s.clock))
}

function flagSybilCluster(s: SwarmFormation, now: int): SwarmFormation
{
  s.(observedArrivals := (s.observedArrivals + 1), sybilFlags := (s.sybilFlags + 1), clock := now)
}

lemma flagSybilCluster_ensures(s: SwarmFormation, now: int)
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysQuietClean(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysPnLGatedWallets(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysClusterCountersConsistent(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysProofWallIndexConsistent(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysProofWallLiquidityAndToken2022(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysOutcomeConsistency(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> alwaysClockAndWindowValid(flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> stepClockMonotonic(s, flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> stepTerminalImmutable(s, flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> stepProofWallWriteOnce(s, flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> stepEntryRules(s, "flagSybilCluster", flagSybilCluster(s, now)))
  ensures (inv(s) ==> canFlagSybilCluster(s, now) ==> stepPromoteWritesProofWall(s, "flagSybilCluster", flagSybilCluster(s, now)))
{
}

function stepEntryRules(before: SwarmFormation, via: string, after: SwarmFormation): bool
{
  ((((((((((((!((via == "openWatch")) || ((after.clock - after.firstEntryAt) <= after.windowSec)) && (!((via == "recordQualifiedEntry")) || (after.lastWalletHash != before.lastWalletHash))) && (!((via == "recordQualifiedEntry")) || (after.lastClusterHash != before.lastClusterHash))) && (!((via == "recordQualifiedEntry")) || (after.lastWalletHash != before.wallet1Hash))) && (!((via == "recordQualifiedEntry")) || (after.lastWalletHash != before.wallet2Hash))) && (!((via == "recordQualifiedEntry")) || (after.lastClusterHash != before.cluster1Hash))) && (!((via == "recordQualifiedEntry")) || (after.lastClusterHash != before.cluster2Hash))) && (!((via == "recordQualifiedEntry")) || (after.wallet1Hash == before.wallet1Hash))) && (!((via == "recordQualifiedEntry")) || (after.cluster1Hash == before.cluster1Hash))) && (!((via == "recordQualifiedEntry")) || (after.firstEntryAt <= before.firstEntryAt))) && (!((via == "recordQualifiedEntry")) || ((after.clock - after.firstEntryAt) <= after.windowSec))) && (!((via == "flagSybilCluster")) || (after.independentClusters == before.independentClusters)))
}

function sometimesWatching(s: SwarmFormation): bool
{
  (s.phase.Watching? && (s.independentClusters == 2))
}

function sometimesSybilFlagged(s: SwarmFormation): bool
{
  (s.phase.Watching? && (s.sybilFlags >= 1))
}

function sometimesOutOfOrderArrivalAccepted(s: SwarmFormation): bool
{
  ((s.phase.Watching? && (s.independentClusters == 2)) && (s.firstEntryAt < s.clock))
}

function canPromoteSwarm(s: SwarmFormation, gate: LiquidityGate, now: int): bool
{
  ((((s.phase.Watching? && (s.independentClusters >= minClusters)) && validLiquidityGate(gate)) && (now >= s.clock)) && ((now - s.firstEntryAt) <= s.windowSec))
}

function promoteSwarm(s: SwarmFormation, gate: LiquidityGate, now: int): SwarmFormation
{
  s.(phase := Confirmed, poolReserveCents := gate.poolReserveCents, roundTripImpactBps := gate.roundTripImpactBps, blockingToken2022Flags := gate.blockingToken2022Flags, entryPriceMicroUsd := gate.entryPriceMicroUsd, confirmedAt := now, signalHash := gate.signalHash, proofWallIndex := (s.proofWallCount + 1), proofWallCount := (s.proofWallCount + 1), clock := now)
}

lemma promoteSwarm_ensures(s: SwarmFormation, gate: LiquidityGate, now: int)
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysQuietClean(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysPnLGatedWallets(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysClusterCountersConsistent(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysProofWallIndexConsistent(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysProofWallLiquidityAndToken2022(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysOutcomeConsistency(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> alwaysClockAndWindowValid(promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> stepClockMonotonic(s, promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> stepTerminalImmutable(s, promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> stepProofWallWriteOnce(s, promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> stepEntryRules(s, "promoteSwarm", promoteSwarm(s, gate, now)))
  ensures (inv(s) ==> canPromoteSwarm(s, gate, now) ==> stepPromoteWritesProofWall(s, "promoteSwarm", promoteSwarm(s, gate, now)))
{
}

function stepPromoteWritesProofWall(before: SwarmFormation, via: string, after: SwarmFormation): bool
{
  ((!((via == "promoteSwarm")) || (after.proofWallCount == (before.proofWallCount + 1))) && (!((via == "promoteSwarm")) || after.phase.Confirmed?))
}

function sometimesConfirmed(s: SwarmFormation): bool
{
  ((s.phase.Confirmed? && (s.proofWallIndex == 1)) && (s.independentClusters >= minClusters))
}

function sometimesConfirmedDespiteSybilNoise(s: SwarmFormation): bool
{
  (((s.phase.Confirmed? && (s.proofWallIndex == 1)) && (s.independentClusters >= minClusters)) && (s.sybilFlags >= 1))
}

function canInvalidateSwarm(s: SwarmFormation, now: int): bool
{
  (s.phase.Watching? && (now >= s.clock))
}

function invalidateSwarm(s: SwarmFormation, now: int): SwarmFormation
{
  s.(phase := Invalidated, clock := now)
}

lemma invalidateSwarm_ensures(s: SwarmFormation, now: int)
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysQuietClean(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysPnLGatedWallets(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysClusterCountersConsistent(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysProofWallIndexConsistent(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysProofWallLiquidityAndToken2022(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysOutcomeConsistency(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> alwaysClockAndWindowValid(invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> stepClockMonotonic(s, invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> stepTerminalImmutable(s, invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> stepProofWallWriteOnce(s, invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> stepEntryRules(s, "invalidateSwarm", invalidateSwarm(s, now)))
  ensures (inv(s) ==> canInvalidateSwarm(s, now) ==> stepPromoteWritesProofWall(s, "invalidateSwarm", invalidateSwarm(s, now)))
{
}

function canCloseSwarmOutcome(s: SwarmFormation, outcomeReturnBps: int, now: int): bool
{
  (((s.phase.Confirmed? && (outcomeReturnBps >= minOutcomeReturnBps)) && (outcomeReturnBps <= maxOutcomeReturnBps)) && (now >= s.clock))
}

function closeSwarmOutcome(s: SwarmFormation, outcomeReturnBps: int, now: int): SwarmFormation
{
  s.(phase := Exhausted, outcomeReturnBps := outcomeReturnBps, outcomeRecorded := true, clock := now)
}

lemma closeSwarmOutcome_ensures(s: SwarmFormation, outcomeReturnBps: int, now: int)
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysQuietClean(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysPnLGatedWallets(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysClusterCountersConsistent(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysProofWallIndexConsistent(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysProofWallLiquidityAndToken2022(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysOutcomeConsistency(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> alwaysClockAndWindowValid(closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> stepClockMonotonic(s, closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> stepTerminalImmutable(s, closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> stepProofWallWriteOnce(s, closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> stepEntryRules(s, "closeSwarmOutcome", closeSwarmOutcome(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canCloseSwarmOutcome(s, outcomeReturnBps, now) ==> stepPromoteWritesProofWall(s, "closeSwarmOutcome", closeSwarmOutcome(s, outcomeReturnBps, now)))
{
}

function canHaltSwarm(s: SwarmFormation, outcomeReturnBps: int, now: int): bool
{
  (((s.phase.Confirmed? && (outcomeReturnBps >= minOutcomeReturnBps)) && (outcomeReturnBps <= maxOutcomeReturnBps)) && (now >= s.clock))
}

function haltSwarm(s: SwarmFormation, outcomeReturnBps: int, now: int): SwarmFormation
{
  s.(phase := Invalidated, outcomeReturnBps := outcomeReturnBps, outcomeRecorded := true, clock := now)
}

lemma haltSwarm_ensures(s: SwarmFormation, outcomeReturnBps: int, now: int)
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysQuietClean(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysPnLGatedWallets(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysClusterCountersConsistent(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysProofWallIndexConsistent(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysProofWallLiquidityAndToken2022(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysOutcomeConsistency(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> alwaysClockAndWindowValid(haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> stepClockMonotonic(s, haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> stepTerminalImmutable(s, haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> stepProofWallWriteOnce(s, haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> stepEntryRules(s, "haltSwarm", haltSwarm(s, outcomeReturnBps, now)))
  ensures (inv(s) ==> canHaltSwarm(s, outcomeReturnBps, now) ==> stepPromoteWritesProofWall(s, "haltSwarm", haltSwarm(s, outcomeReturnBps, now)))
{
}

function sometimesInvalidatedBeforeConfirm(s: SwarmFormation): bool
{
  ((s.phase.Invalidated? && (s.proofWallIndex == 0)) && !(s.outcomeRecorded))
}

function sometimesExhausted(s: SwarmFormation): bool
{
  ((s.phase.Exhausted? && s.outcomeRecorded) && (s.proofWallIndex == 1))
}

function sometimesHaltedAfterConfirm(s: SwarmFormation): bool
{
  ((s.phase.Invalidated? && (s.proofWallIndex == 1)) && s.outcomeRecorded)
}

function enabled(current: SwarmFormation, event: Event): bool
{
  match event {
    case openWatch(i_event_wallet, i_event_dir, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now) =>
      canOpenWatch(current, i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now)
    case recordQualifiedEntry(i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now) =>
      canRecordQualifiedEntry(current, i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now)
    case flagSybilCluster(i_event_now) =>
      canFlagSybilCluster(current, i_event_now)
    case promoteSwarm(i_event_gate, i_event_now) =>
      canPromoteSwarm(current, i_event_gate, i_event_now)
    case invalidateSwarm(i_event_now) =>
      canInvalidateSwarm(current, i_event_now)
    case closeSwarmOutcome(i_event_outcomeReturnBps, i_event_now) =>
      canCloseSwarmOutcome(current, i_event_outcomeReturnBps, i_event_now)
    case haltSwarm(i_event_outcomeReturnBps, i_event_now) =>
      canHaltSwarm(current, i_event_outcomeReturnBps, i_event_now)
  }
}

function step(current: SwarmFormation, event: Event): SwarmFormation
  requires inv(current)
{
  match event {
    case openWatch(i_event_wallet, i_event_dir, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now) =>
      if canOpenWatch(current, i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now) then
        openWatch(current, i_event_wallet, i_event_dir, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now)
      else
        current
    case recordQualifiedEntry(i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now) =>
      if canRecordQualifiedEntry(current, i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now) then
        recordQualifiedEntry(current, i_event_wallet, i_event_arrivalVolumeCents, i_event_tradeTs, i_event_now)
      else
        current
    case flagSybilCluster(i_event_now) =>
      if canFlagSybilCluster(current, i_event_now) then
        flagSybilCluster(current, i_event_now)
      else
        current
    case promoteSwarm(i_event_gate, i_event_now) =>
      if canPromoteSwarm(current, i_event_gate, i_event_now) then
        promoteSwarm(current, i_event_gate, i_event_now)
      else
        current
    case invalidateSwarm(i_event_now) =>
      if canInvalidateSwarm(current, i_event_now) then
        invalidateSwarm(current, i_event_now)
      else
        current
    case closeSwarmOutcome(i_event_outcomeReturnBps, i_event_now) =>
      if canCloseSwarmOutcome(current, i_event_outcomeReturnBps, i_event_now) then
        closeSwarmOutcome(current, i_event_outcomeReturnBps, i_event_now)
      else
        current
    case haltSwarm(i_event_outcomeReturnBps, i_event_now) =>
      if canHaltSwarm(current, i_event_outcomeReturnBps, i_event_now) then
        haltSwarm(current, i_event_outcomeReturnBps, i_event_now)
      else
        current
  }
}

lemma step_ensures(current: SwarmFormation, event: Event)
  requires inv(current)
  ensures inv(step(current, event))
{
  hide *;
  reveal step, inv;
  match event {
    case openWatch(i_wallet, i_dir, i_arrivalVolumeCents, i_tradeTs, i_now) => openWatch_ensures(current, i_wallet, i_dir, i_arrivalVolumeCents, i_tradeTs, i_now);
    case recordQualifiedEntry(i_wallet, i_arrivalVolumeCents, i_tradeTs, i_now) => recordQualifiedEntry_ensures(current, i_wallet, i_arrivalVolumeCents, i_tradeTs, i_now);
    case flagSybilCluster(i_now) => flagSybilCluster_ensures(current, i_now);
    case promoteSwarm(i_gate, i_now) => promoteSwarm_ensures(current, i_gate, i_now);
    case invalidateSwarm(i_now) => invalidateSwarm_ensures(current, i_now);
    case closeSwarmOutcome(i_outcomeReturnBps, i_now) => closeSwarmOutcome_ensures(current, i_outcomeReturnBps, i_now);
    case haltSwarm(i_outcomeReturnBps, i_now) => haltSwarm_ensures(current, i_outcomeReturnBps, i_now);
  }
}

function initialHolds(): SwarmFormation
{
  initial
}

lemma initialHolds_ensures()
  ensures inv(initialHolds())
{
  var s := initialHolds();
  assert alwaysQuietClean(s);
  assert alwaysPnLGatedWallets(s);
  assert alwaysClusterCountersConsistent(s);
  assert alwaysProofWallIndexConsistent(s);
  assert alwaysProofWallLiquidityAndToken2022(s);
  assert alwaysOutcomeConsistency(s);
  assert alwaysClockAndWindowValid(s);
}

const minDecidedTokens: int := 15

const minRealizedPnlCents: int := 500000

const minProfitFactorBps: int := 12500

const maxAnomalousBps: int := 1000

const minAvgHoldSec: int := 300

const minTradesPerDay: int := 1

const maxTradesPerDay: int := 200

const minLedgerCoverageBps: int := 6500

const maxTop1ConcentrationBps: int := 3500

const minRecentClosedLots14d: int := 1

const maxHeldBagDrawdownBps: int := 5000

const minArrivalVolumeCents: int := 100000

const minClusters: int := 3

const minWindowSec: int := 300

const maxWindowSec: int := 86400

const defaultWindowSec: int := 14400

const minReserveCents: int := 5000000

const maxRoundTripImpactBps: int := 250

const maxHash: int := 2147483647

const minOutcomeReturnBps: int := -10000

const maxOutcomeReturnBps: int := 1000000

const initial: SwarmFormation := SwarmFormation(Quiet, Accumulation, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, defaultWindowSec, 0, 0, 0, 0, 0, 0, 0, 0, 0, false, 0)

const walletA: SmartWallet := SmartWallet(25, 18500000, 21000, 150, false, 3600, 8, 101, 201, ActiveVerified, 9200, 1800, 4, true, 1200)

const walletB: SmartWallet := SmartWallet(18, 4200000, 15500, 400, false, 3600, 8, 102, 202, ActiveVerified, 8100, 2400, 2, true, 2100)

const walletC: SmartWallet := SmartWallet(32, 9100000, 18200, 200, false, 3600, 8, 103, 203, ActiveVerified, 8800, 2100, 3, true, 1500)

const sybilOfA: SmartWallet := SmartWallet(20, 3100000, 14000, 100, false, 3600, 8, 104, 201, ActiveVerified, 7900, 1900, 2, true, 800)

const duplicateWalletA: SmartWallet := SmartWallet(25, 18500000, 21000, 150, false, 3600, 8, 101, 299, ActiveVerified, 9200, 1800, 4, true, 1200)

const negativePnlWallet: SmartWallet := SmartWallet(40, -66379916, 8500, 100, false, 3600, 8, 105, 205, Fail, 8500, 4500, 0, false, 6500)

const arbBotWallet: SmartWallet := SmartWallet(50, 12000000, 25000, 50, true, 12, 900, 106, 206, BotOrArb, 4000, 1500, 10, true, 500)

const partialOffDexWallet: SmartWallet := SmartWallet(24, 7500000, 17500, 100, false, 3600, 6, 107, 207, PartialOffDex, 5200, 2000, 3, true, 1000)

const unmeasuredWallet: SmartWallet := SmartWallet(28, 6800000, 16800, 120, false, 3600, 5, 108, 208, Unmeasured, 9000, 4200, 0, false, 5500)

const safeLiquidityGate: LiquidityGate := LiquidityGate(25000000, 85, 0, 1425000, 7001)

const frozenToken2022Gate: LiquidityGate := LiquidityGate(1000000, 600, 1, 1425000, 7002)
