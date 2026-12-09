module index { // # SolaSwarm Swarm Formation & Proof Wall Machine

// SolaSwarm detects coordinated Solana smart-money accumulation and distribution
// behind four formal safety gates: a **PnL-Gated Smart Wallet** boundary that
// blocks negative-PnL and high-anomalous wallets by construction, an
// **Anti-Sybil Cluster Independence** rule ensuring shared-funder wallets never
// inflate cluster counts, an **Executable-Liquidity & Token-2022 Safety Gate**
// blocking thin pools and frozen/paused/non-transferable mints before alert
// promotion, and a **Write-Once Monotonic Proof Wall** that locks confirmed call
// entries and requires realized outcomes on terminal resolution. All timestamps
// are whole epoch/session seconds, ratios are whole basis points, reserves and
// PnL are whole USD cents, and prices are whole micro-USD.

// ## Domain

// ### Swarm formation state and boundary records

// A token swarm progresses from `Quiet` into `Watching`, then either promotes to
// `Confirmed` (writing one immutable Proof Wall entry) or terminates in
// `Invalidated`. A `Confirmed` swarm closes into `Exhausted` or halts into
// `Invalidated` while retaining its write-once entry fields and recording a
// bounded realized return.

// ```quint
type SwarmPhase =
  | Quiet
  | Watching
  | Confirmed
  | Exhausted
  | Invalidated

type SwarmDirection =
  | Accumulation
  | Distribution

type EpistemicVerdict =
  | ActiveVerified
  | PartialOffDex
  | Unmeasured
  | BotOrArb
  | Fail

type SmartWallet = {
  decidedTokens: int,
  realizedPnlCents: int,
  profitFactorBps: int,
  anomalousBps: int,
  isMarketMakerOrArb: bool,
  avgHoldSec: int,
  tradesPerDay: int,
  walletHash: int,
  funderClusterHash: int,
  epistemicVerdict: EpistemicVerdict,
  ledgerCoverageBps: int,
  top1ConcentrationBps: int,
  recentClosedLots14d: int,
  g2CurrencyPass: bool,
  heldBagDrawdownBps: int,
}

type LiquidityGate = {
  poolReserveCents: int,
  roundTripImpactBps: int,
  blockingToken2022Flags: int,
  entryPriceMicroUsd: int,
  signalHash: int,
}

type SwarmFormation = {
  phase: SwarmPhase,
  direction: SwarmDirection,
  observedArrivals: int,
  independentClusters: int,
  sybilFlags: int,
  wallet1Hash: int,
  wallet2Hash: int,
  cluster1Hash: int,
  cluster2Hash: int,
  lastWalletHash: int,
  lastClusterHash: int,
  minDecidedTokensSeen: int,
  minRealizedPnlCentsSeen: int,
  minProfitFactorBpsSeen: int,
  maxAnomalousBpsSeen: int,
  minArrivalVolumeCentsSeen: int,
  firstEntryAt: int,
  lastEntryAt: int,
  windowSec: int,
  poolReserveCents: int,
  roundTripImpactBps: int,
  blockingToken2022Flags: int,
  entryPriceMicroUsd: int,
  confirmedAt: int,
  signalHash: int,
  proofWallIndex: int,
  proofWallCount: int,
  outcomeReturnBps: int,
  outcomeRecorded: bool,
  clock: int,
}
// ```

// ### Policy thresholds and bounds

// Smart wallets require at least 15 decided tokens, at least $5,000.00 (`500000`
// cents) realized PnL, at least 1.25x (`12500` bps) profit factor, at most 10%
// (`1000` bps) anomalous trades, non-market-maker/arb status, at least 300s
// average hold duration, 1..200 trades per day, an `ActiveVerified` epistemic
// verdict, at least 65% (`6500`..`10000` bps) ledger coverage, at most 35%
// (`0`..`3500` bps) top-1 PnL concentration, at least 1 recent closed lot within
// 14 days, a passing G2 currency check (`g2CurrencyPass`), and at most 50%
// (`0`..`5000` bps) held-bag drawdown. Each qualifying arrival trade must also carry at least
// $1,000.00 (`100000` cents) of trade volume (`minArrivalVolumeCents`), blocking
// dust spam from opening watches or advancing cluster counts. Swarm promotion
// requires 3 independent non-Sybil clusters (tracking caps at quorum 3
// pairwise-distinct wallets and clusters; Sybil noise is flagged without inflating
// `independentClusters` and cannot DoS-brick unrelated honest clusters) inside a
// 300..86400s window (default 14400s / 4h) for Solana spot accumulation
// convergence, at least $50,000 (`5000000` cents) pool reserve, at most 250 bps
// round-trip impact, and zero blocking Token-2022 flags.

// ```quint
pure val minDecidedTokens = 15
pure val minRealizedPnlCents = 500000
pure val minProfitFactorBps = 12500
pure val maxAnomalousBps = 1000
pure val minAvgHoldSec = 300
pure val minTradesPerDay = 1
pure val maxTradesPerDay = 200
pure val minLedgerCoverageBps = 6500
pure val maxTop1ConcentrationBps = 3500
pure val minRecentClosedLots14d = 1
pure val maxHeldBagDrawdownBps = 5000
pure val minArrivalVolumeCents = 100000
pure val minClusters = 3
pure val minWindowSec = 300
pure val maxWindowSec = 86400
pure val defaultWindowSec = 14400
pure val minReserveCents = 5000000
pure val maxRoundTripImpactBps = 250
pure val maxHash = 2147483647
pure val minOutcomeReturnBps = -10000
pure val maxOutcomeReturnBps = 1000000
// ```

// ### Validated smart wallet and liquidity gate checks

// `validSmartWallet` enforces the PnL-gated anti-bot qualification rule, positive
// 31-bit wallet/cluster hashes, and epistemic ledger-quality gates (`ActiveVerified`
// verdict, `minLedgerCoverageBps..10000` ledger coverage, `0..maxTop1ConcentrationBps`
// top-1 concentration, at least `minRecentClosedLots14d` closed lots in 14d,
// `g2CurrencyPass`, and `0..maxHeldBagDrawdownBps` held-bag drawdown).
// `validLiquidityGate` enforces executable pool liquidity, bounded round-trip
// impact, zero blocking Token-2022 flags, positive entry price, and a positive
// 31-bit signal hash.

// ```quint
pure def validSmartWallet(w: SmartWallet): bool =
  w.decidedTokens >= minDecidedTokens and
  w.realizedPnlCents >= minRealizedPnlCents and
  w.profitFactorBps >= minProfitFactorBps and
  w.anomalousBps >= 0 and
  w.anomalousBps <= maxAnomalousBps and
  not(w.isMarketMakerOrArb) and
  w.avgHoldSec >= minAvgHoldSec and
  w.tradesPerDay >= minTradesPerDay and
  w.tradesPerDay <= maxTradesPerDay and
  w.walletHash >= 1 and
  w.walletHash <= maxHash and
  w.funderClusterHash >= 1 and
  w.funderClusterHash <= maxHash and
  w.epistemicVerdict == ActiveVerified and
  w.ledgerCoverageBps >= minLedgerCoverageBps and
  w.ledgerCoverageBps <= 10000 and
  w.top1ConcentrationBps >= 0 and
  w.top1ConcentrationBps <= maxTop1ConcentrationBps and
  w.recentClosedLots14d >= minRecentClosedLots14d and
  w.g2CurrencyPass and
  w.heldBagDrawdownBps >= 0 and
  w.heldBagDrawdownBps <= maxHeldBagDrawdownBps

pure def validLiquidityGate(g: LiquidityGate): bool =
  g.poolReserveCents >= minReserveCents and
  g.roundTripImpactBps >= 0 and
  g.roundTripImpactBps <= maxRoundTripImpactBps and
  g.blockingToken2022Flags == 0 and
  g.entryPriceMicroUsd >= 1 and
  g.signalHash >= 1 and
  g.signalHash <= maxHash
// ```

// ### Inductive safety invariants

// Every reachable formation preserves clean `Quiet` fields, PnL-gated wallet
// watermarks after `Quiet`, exact cluster/Sybil arrival accounting, consistent
// Proof Wall indices, executable-liquidity and Token-2022 safety on promoted
// signals, bounded terminal outcomes, and valid monotonic timestamps.

// ```quint
pure def alwaysQuietClean(s: SwarmFormation): bool =
  (s.phase == Quiet implies s.independentClusters == 0) and
  (s.phase == Quiet implies s.sybilFlags == 0) and
  (s.phase == Quiet implies s.wallet1Hash == 0) and
  (s.phase == Quiet implies s.wallet2Hash == 0) and
  (s.phase == Quiet implies s.cluster1Hash == 0) and
  (s.phase == Quiet implies s.cluster2Hash == 0) and
  (s.phase == Quiet implies s.lastWalletHash == 0) and
  (s.phase == Quiet implies s.lastClusterHash == 0) and
  (s.phase == Quiet implies s.firstEntryAt == 0) and
  (s.phase == Quiet implies s.lastEntryAt == 0) and
  (s.phase == Quiet implies s.minDecidedTokensSeen == 0) and
  (s.phase == Quiet implies s.minRealizedPnlCentsSeen == 0) and
  (s.phase == Quiet implies s.minProfitFactorBpsSeen == 0) and
  (s.phase == Quiet implies s.maxAnomalousBpsSeen == 0) and
  (s.phase == Quiet implies s.minArrivalVolumeCentsSeen == 0) and
  (s.phase == Quiet implies s.clock == 0)

pure def alwaysPnLGatedWallets(s: SwarmFormation): bool =
  (s.phase != Quiet implies s.minDecidedTokensSeen >= minDecidedTokens) and
  (s.phase != Quiet implies s.minRealizedPnlCentsSeen >= minRealizedPnlCents) and
  (s.phase != Quiet implies s.minProfitFactorBpsSeen >= minProfitFactorBps) and
  (s.phase != Quiet implies (s.maxAnomalousBpsSeen >= 0 and s.maxAnomalousBpsSeen <= maxAnomalousBps)) and
  (s.phase != Quiet implies s.minArrivalVolumeCentsSeen >= minArrivalVolumeCents) and
  (s.phase != Quiet implies (s.lastWalletHash >= 1 and s.lastWalletHash <= maxHash)) and
  (s.phase != Quiet implies (s.lastClusterHash >= 1 and s.lastClusterHash <= maxHash))

pure def alwaysClusterCountersConsistent(s: SwarmFormation): bool =
  s.independentClusters >= 0 and
  s.independentClusters <= minClusters and
  s.sybilFlags >= 0 and
  s.observedArrivals == s.independentClusters + s.sybilFlags and
  (s.phase != Quiet implies s.independentClusters >= 1) and
  (s.independentClusters >= 1 implies (s.wallet1Hash >= 1 and s.wallet1Hash <= maxHash and s.cluster1Hash >= 1 and s.cluster1Hash <= maxHash)) and
  (s.independentClusters == 1 implies (s.wallet2Hash == 0 and s.cluster2Hash == 0 and s.lastWalletHash == s.wallet1Hash and s.lastClusterHash == s.cluster1Hash)) and
  (s.independentClusters == 2 implies (s.lastWalletHash == s.wallet2Hash and s.lastClusterHash == s.cluster2Hash)) and
  (s.independentClusters >= 2 implies (s.wallet2Hash >= 1 and s.wallet2Hash <= maxHash and s.cluster2Hash >= 1 and s.cluster2Hash <= maxHash and s.wallet1Hash != s.wallet2Hash and s.cluster1Hash != s.cluster2Hash)) and
  (s.independentClusters >= 3 implies (s.lastWalletHash != s.wallet1Hash and s.lastWalletHash != s.wallet2Hash and s.lastClusterHash != s.cluster1Hash and s.lastClusterHash != s.cluster2Hash)) and
  ((s.phase == Confirmed or s.phase == Exhausted) implies s.independentClusters >= minClusters) and
  ((s.phase == Invalidated and s.proofWallIndex > 0) implies s.independentClusters >= minClusters)

pure def alwaysProofWallIndexConsistent(s: SwarmFormation): bool =
  s.proofWallCount == s.proofWallIndex and
  ((s.phase == Quiet or s.phase == Watching) implies s.proofWallIndex == 0) and
  ((s.phase == Confirmed or s.phase == Exhausted) implies s.proofWallIndex == 1) and
  (s.phase == Invalidated implies (s.proofWallIndex == 0 or s.proofWallIndex == 1))

pure def alwaysProofWallLiquidityAndToken2022(s: SwarmFormation): bool =
  s.blockingToken2022Flags == 0 and
  (s.proofWallIndex == 0 implies s.poolReserveCents == 0) and
  (s.proofWallIndex == 0 implies s.roundTripImpactBps == 0) and
  (s.proofWallIndex == 0 implies s.entryPriceMicroUsd == 0) and
  (s.proofWallIndex == 0 implies s.confirmedAt == 0) and
  (s.proofWallIndex == 0 implies s.signalHash == 0) and
  (s.proofWallIndex > 0 implies s.poolReserveCents >= minReserveCents) and
  (s.proofWallIndex > 0 implies (s.roundTripImpactBps >= 0 and s.roundTripImpactBps <= maxRoundTripImpactBps)) and
  (s.proofWallIndex > 0 implies s.entryPriceMicroUsd >= 1) and
  (s.proofWallIndex > 0 implies (s.signalHash >= 1 and s.signalHash <= maxHash)) and
  (s.proofWallIndex > 0 implies (s.confirmedAt >= s.firstEntryAt and s.confirmedAt - s.firstEntryAt <= s.windowSec))

pure def alwaysOutcomeConsistency(s: SwarmFormation): bool =
  ((s.phase == Quiet or s.phase == Watching or s.phase == Confirmed) implies not(s.outcomeRecorded)) and
  (s.phase == Exhausted implies s.outcomeRecorded) and
  (s.phase == Invalidated implies (s.outcomeRecorded == (s.proofWallIndex > 0))) and
  (not(s.outcomeRecorded) implies s.outcomeReturnBps == 0) and
  (s.outcomeRecorded implies (s.outcomeReturnBps >= minOutcomeReturnBps and s.outcomeReturnBps <= maxOutcomeReturnBps))

pure def alwaysClockAndWindowValid(s: SwarmFormation): bool =
  s.windowSec >= minWindowSec and
  s.windowSec <= maxWindowSec and
  (s.phase != Quiet implies (s.firstEntryAt >= 1 and s.firstEntryAt <= s.lastEntryAt and s.lastEntryAt <= s.clock)) and
  (s.proofWallIndex > 0 implies s.confirmedAt <= s.clock)
// ```

// ### Monotonic clock, write-once Proof Wall, and terminal immutability

// Time never moves backwards, terminal states (`Exhausted`, `Invalidated`) cannot
// be modified, and once a signal enters the Proof Wall its index, entry price,
// confirmation timestamp, signal hash, and direction are write-once.

// ```quint
pure def stepClockMonotonic(before: SwarmFormation, after: SwarmFormation): bool =
  after.clock >= before.clock

pure def stepTerminalImmutable(before: SwarmFormation, after: SwarmFormation): bool =
  (before.phase == Exhausted or before.phase == Invalidated) implies (after == before)

pure def stepProofWallWriteOnce(before: SwarmFormation, after: SwarmFormation): bool =
  after.proofWallCount >= before.proofWallCount and
  (before.proofWallIndex > 0 implies after.proofWallIndex == before.proofWallIndex) and
  (before.proofWallIndex > 0 implies after.entryPriceMicroUsd == before.entryPriceMicroUsd) and
  (before.proofWallIndex > 0 implies after.confirmedAt == before.confirmedAt) and
  (before.proofWallIndex > 0 implies after.signalHash == before.signalHash) and
  (before.proofWallIndex > 0 implies after.direction == before.direction)
// ```

// ## Story: PnL-Gated Watch Opening and Independent Cluster Accumulation

// > As a Solana smart-money analyst, I want only PnL-gated, low-anomalous
// > `ValidSmartWallet` entries from distinct non-Sybil funder clusters inside the
// > active formation window to advance a swarm toward confirmation.

// ### A new token formation starts cleanly in Quiet

// ```quint
pure val initial: SwarmFormation = {
  phase: Quiet,
  direction: Accumulation,
  observedArrivals: 0,
  independentClusters: 0,
  sybilFlags: 0,
  wallet1Hash: 0,
  wallet2Hash: 0,
  cluster1Hash: 0,
  cluster2Hash: 0,
  lastWalletHash: 0,
  lastClusterHash: 0,
  minDecidedTokensSeen: 0,
  minRealizedPnlCentsSeen: 0,
  minProfitFactorBpsSeen: 0,
  maxAnomalousBpsSeen: 0,
  minArrivalVolumeCentsSeen: 0,
  firstEntryAt: 0,
  lastEntryAt: 0,
  windowSec: defaultWindowSec,
  poolReserveCents: 0,
  roundTripImpactBps: 0,
  blockingToken2022Flags: 0,
  entryPriceMicroUsd: 0,
  confirmedAt: 0,
  signalHash: 0,
  proofWallIndex: 0,
  proofWallCount: 0,
  outcomeReturnBps: 0,
  outcomeRecorded: false,
  clock: 0,
}
// ```

// ### Opening a watch requires a valid PnL-gated smart wallet, minimum arrival volume, and in-window trade timestamp

// ```quint
pure def canOpenWatch(
  s: SwarmFormation,
  wallet: SmartWallet,
  arrivalVolumeCents: int,
  tradeTs: int,
  now: int,
): bool =
  s.phase == Quiet and
  validSmartWallet(wallet) and
  arrivalVolumeCents >= minArrivalVolumeCents and
  tradeTs >= 1 and
  tradeTs <= now and
  now - tradeTs <= s.windowSec

pure def openWatch(
  s: SwarmFormation,
  wallet: SmartWallet,
  dir: SwarmDirection,
  arrivalVolumeCents: int,
  tradeTs: int,
  now: int,
): SwarmFormation = {
  ...s,
  phase: Watching,
  direction: dir,
  observedArrivals: 1,
  independentClusters: 1,
  sybilFlags: 0,
  wallet1Hash: wallet.walletHash,
  wallet2Hash: 0,
  cluster1Hash: wallet.funderClusterHash,
  cluster2Hash: 0,
  lastWalletHash: wallet.walletHash,
  lastClusterHash: wallet.funderClusterHash,
  minDecidedTokensSeen: wallet.decidedTokens,
  minRealizedPnlCentsSeen: wallet.realizedPnlCents,
  minProfitFactorBpsSeen: wallet.profitFactorBps,
  maxAnomalousBpsSeen: wallet.anomalousBps,
  minArrivalVolumeCentsSeen: arrivalVolumeCents,
  firstEntryAt: tradeTs,
  lastEntryAt: tradeTs,
  clock: now,
}
// ```

// ### Recording an independent entry requires below-quorum count, minimum volume, distinct wallet/cluster, and active window

// ```quint
pure def canRecordQualifiedEntry(
  s: SwarmFormation,
  wallet: SmartWallet,
  arrivalVolumeCents: int,
  tradeTs: int,
  now: int,
): bool = {
  val effectiveFirst = if (tradeTs < s.firstEntryAt) tradeTs else s.firstEntryAt
  s.phase == Watching and
  s.independentClusters < minClusters and
  validSmartWallet(wallet) and
  arrivalVolumeCents >= minArrivalVolumeCents and
  wallet.walletHash != s.wallet1Hash and
  wallet.walletHash != s.wallet2Hash and
  wallet.funderClusterHash != s.cluster1Hash and
  wallet.funderClusterHash != s.cluster2Hash and
  tradeTs >= 1 and
  tradeTs <= now and
  now >= s.clock and
  now - effectiveFirst <= s.windowSec
}

pure def recordQualifiedEntry(
  s: SwarmFormation,
  wallet: SmartWallet,
  arrivalVolumeCents: int,
  tradeTs: int,
  now: int,
): SwarmFormation = {
  ...s,
  observedArrivals: s.observedArrivals + 1,
  independentClusters: s.independentClusters + 1,
  wallet2Hash: if (s.independentClusters == 1) wallet.walletHash else s.wallet2Hash,
  cluster2Hash: if (s.independentClusters == 1) wallet.funderClusterHash else s.cluster2Hash,
  lastWalletHash: wallet.walletHash,
  lastClusterHash: wallet.funderClusterHash,
  minDecidedTokensSeen: if (wallet.decidedTokens < s.minDecidedTokensSeen) wallet.decidedTokens else s.minDecidedTokensSeen,
  minRealizedPnlCentsSeen: if (wallet.realizedPnlCents < s.minRealizedPnlCentsSeen) wallet.realizedPnlCents else s.minRealizedPnlCentsSeen,
  minProfitFactorBpsSeen: if (wallet.profitFactorBps < s.minProfitFactorBpsSeen) wallet.profitFactorBps else s.minProfitFactorBpsSeen,
  maxAnomalousBpsSeen: if (wallet.anomalousBps > s.maxAnomalousBpsSeen) wallet.anomalousBps else s.maxAnomalousBpsSeen,
  minArrivalVolumeCentsSeen: if (arrivalVolumeCents < s.minArrivalVolumeCentsSeen) arrivalVolumeCents else s.minArrivalVolumeCentsSeen,
  firstEntryAt: if (tradeTs < s.firstEntryAt) tradeTs else s.firstEntryAt,
  lastEntryAt: if (tradeTs > s.lastEntryAt) tradeTs else s.lastEntryAt,
  clock: now,
}
// ```

// ### Flagging a Sybil or duplicate cluster never inflates independent cluster counts

// ```quint
pure def canFlagSybilCluster(s: SwarmFormation, now: int): bool =
  s.phase == Watching and
  now >= s.clock

pure def flagSybilCluster(s: SwarmFormation, now: int): SwarmFormation = {
  ...s,
  observedArrivals: s.observedArrivals + 1,
  sybilFlags: s.sybilFlags + 1,
  clock: now,
}

pure def stepEntryRules(
  before: SwarmFormation,
  via: str,
  after: SwarmFormation,
): bool =
  (via == "openWatch" implies after.clock - after.firstEntryAt <= after.windowSec) and
  (via == "recordQualifiedEntry" implies after.lastWalletHash != before.lastWalletHash) and
  (via == "recordQualifiedEntry" implies after.lastClusterHash != before.lastClusterHash) and
  (via == "recordQualifiedEntry" implies after.lastWalletHash != before.wallet1Hash) and
  (via == "recordQualifiedEntry" implies after.lastWalletHash != before.wallet2Hash) and
  (via == "recordQualifiedEntry" implies after.lastClusterHash != before.cluster1Hash) and
  (via == "recordQualifiedEntry" implies after.lastClusterHash != before.cluster2Hash) and
  (via == "recordQualifiedEntry" implies after.wallet1Hash == before.wallet1Hash) and
  (via == "recordQualifiedEntry" implies after.cluster1Hash == before.cluster1Hash) and
  (via == "recordQualifiedEntry" implies after.firstEntryAt <= before.firstEntryAt) and
  (via == "recordQualifiedEntry" implies after.clock - after.firstEntryAt <= after.windowSec) and
  (via == "flagSybilCluster" implies after.independentClusters == before.independentClusters)
// ```

// ### Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable

// ```quint
pure def sometimesWatching(s: SwarmFormation): bool =
  s.phase == Watching and s.independentClusters == 2

pure def sometimesSybilFlagged(s: SwarmFormation): bool =
  s.phase == Watching and s.sybilFlags >= 1

pure def sometimesOutOfOrderArrivalAccepted(s: SwarmFormation): bool =
  s.phase == Watching and s.independentClusters == 2 and s.firstEntryAt < s.clock
// ```

// ## Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall

// > As a follower evaluating a swarm signal, I want promotion to `Confirmed` to
// > require 3 independent non-Sybil clusters inside the window plus a
// > verified executable-liquidity and Token-2022 safety gate, locking the call on
// > an append-only Proof Wall even if unrelated Sybil noise was previously flagged.

// ### Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window

// ```quint
pure def canPromoteSwarm(
  s: SwarmFormation,
  gate: LiquidityGate,
  now: int,
): bool =
  s.phase == Watching and
  s.independentClusters >= minClusters and
  validLiquidityGate(gate) and
  now >= s.clock and
  now - s.firstEntryAt <= s.windowSec

pure def promoteSwarm(
  s: SwarmFormation,
  gate: LiquidityGate,
  now: int,
): SwarmFormation = {
  ...s,
  phase: Confirmed,
  poolReserveCents: gate.poolReserveCents,
  roundTripImpactBps: gate.roundTripImpactBps,
  blockingToken2022Flags: gate.blockingToken2022Flags,
  entryPriceMicroUsd: gate.entryPriceMicroUsd,
  confirmedAt: now,
  signalHash: gate.signalHash,
  proofWallIndex: s.proofWallCount + 1,
  proofWallCount: s.proofWallCount + 1,
  clock: now,
}

pure def stepPromoteWritesProofWall(
  before: SwarmFormation,
  via: str,
  after: SwarmFormation,
): bool =
  (via == "promoteSwarm" implies after.proofWallCount == before.proofWallCount + 1) and
  (via == "promoteSwarm" implies after.phase == Confirmed)

pure def sometimesConfirmed(s: SwarmFormation): bool =
  s.phase == Confirmed and s.proofWallIndex == 1 and s.independentClusters >= minClusters

pure def sometimesConfirmedDespiteSybilNoise(s: SwarmFormation): bool =
  s.phase == Confirmed and s.proofWallIndex == 1 and s.independentClusters >= minClusters and s.sybilFlags >= 1
// ```

// ## Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting

// > As an auditor verifying Proof Wall integrity, I want unconfirmed watches to
// > invalidate cleanly without polluting the Proof Wall, while every confirmed
// > signal must record its realized outcome whether it closes normally or halts
// > due to a pause or rug.

// ### Invalidating an unconfirmed watch leaves the Proof Wall untouched

// ```quint
pure def canInvalidateSwarm(s: SwarmFormation, now: int): bool =
  s.phase == Watching and
  now >= s.clock

pure def invalidateSwarm(s: SwarmFormation, now: int): SwarmFormation = {
  ...s,
  phase: Invalidated,
  clock: now,
}
// ```

// ### Closing a confirmed swarm records realized return and locks Exhausted

// ```quint
pure def canCloseSwarmOutcome(
  s: SwarmFormation,
  outcomeReturnBps: int,
  now: int,
): bool =
  s.phase == Confirmed and
  outcomeReturnBps >= minOutcomeReturnBps and
  outcomeReturnBps <= maxOutcomeReturnBps and
  now >= s.clock

pure def closeSwarmOutcome(
  s: SwarmFormation,
  outcomeReturnBps: int,
  now: int,
): SwarmFormation = {
  ...s,
  phase: Exhausted,
  outcomeReturnBps: outcomeReturnBps,
  outcomeRecorded: true,
  clock: now,
}
// ```

// ### Halting a confirmed swarm on pause or liquidity rug retains Proof Wall entry and records realized outcome

// ```quint
pure def canHaltSwarm(
  s: SwarmFormation,
  outcomeReturnBps: int,
  now: int,
): bool =
  s.phase == Confirmed and
  outcomeReturnBps >= minOutcomeReturnBps and
  outcomeReturnBps <= maxOutcomeReturnBps and
  now >= s.clock

pure def haltSwarm(
  s: SwarmFormation,
  outcomeReturnBps: int,
  now: int,
): SwarmFormation = {
  ...s,
  phase: Invalidated,
  outcomeReturnBps: outcomeReturnBps,
  outcomeRecorded: true,
  clock: now,
}
// ```

// ### All terminal outcomes are reachable

// ```quint
pure def sometimesInvalidatedBeforeConfirm(s: SwarmFormation): bool =
  s.phase == Invalidated and s.proofWallIndex == 0 and not(s.outcomeRecorded)

pure def sometimesExhausted(s: SwarmFormation): bool =
  s.phase == Exhausted and s.outcomeRecorded and s.proofWallIndex == 1

pure def sometimesHaltedAfterConfirm(s: SwarmFormation): bool =
  s.phase == Invalidated and s.proofWallIndex == 1 and s.outcomeRecorded
// ```

// ## Domain: Simulation Bounds and Witnesses

// ### Simulator parameter domains and deterministic reachability witnesses

// Simulation domains live only in `<param>Values` and deterministic
// `eval_witness_*` paths; no artificial clock cap enters production guards.

// ```quint
pure val walletA: SmartWallet = {
  decidedTokens: 25,
  realizedPnlCents: 18500000,
  profitFactorBps: 21000,
  anomalousBps: 150,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  walletHash: 101,
  funderClusterHash: 201,
  epistemicVerdict: ActiveVerified,
  ledgerCoverageBps: 9200,
  top1ConcentrationBps: 1800,
  recentClosedLots14d: 4,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 1200,
}

pure val walletB: SmartWallet = {
  decidedTokens: 18,
  realizedPnlCents: 4200000,
  profitFactorBps: 15500,
  anomalousBps: 400,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  walletHash: 102,
  funderClusterHash: 202,
  epistemicVerdict: ActiveVerified,
  ledgerCoverageBps: 8100,
  top1ConcentrationBps: 2400,
  recentClosedLots14d: 2,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 2100,
}

pure val walletC: SmartWallet = {
  decidedTokens: 32,
  realizedPnlCents: 9100000,
  profitFactorBps: 18200,
  anomalousBps: 200,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  walletHash: 103,
  funderClusterHash: 203,
  epistemicVerdict: ActiveVerified,
  ledgerCoverageBps: 8800,
  top1ConcentrationBps: 2100,
  recentClosedLots14d: 3,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 1500,
}

pure val sybilOfA: SmartWallet = {
  decidedTokens: 20,
  realizedPnlCents: 3100000,
  profitFactorBps: 14000,
  anomalousBps: 100,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  walletHash: 104,
  funderClusterHash: 201,
  epistemicVerdict: ActiveVerified,
  ledgerCoverageBps: 7900,
  top1ConcentrationBps: 1900,
  recentClosedLots14d: 2,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 800,
}

pure val duplicateWalletA: SmartWallet = {
  decidedTokens: 25,
  realizedPnlCents: 18500000,
  profitFactorBps: 21000,
  anomalousBps: 150,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  walletHash: 101,
  funderClusterHash: 299,
  epistemicVerdict: ActiveVerified,
  ledgerCoverageBps: 9200,
  top1ConcentrationBps: 1800,
  recentClosedLots14d: 4,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 1200,
}

pure val negativePnlWallet: SmartWallet = {
  decidedTokens: 40,
  realizedPnlCents: -66379916,
  profitFactorBps: 8500,
  anomalousBps: 100,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  walletHash: 105,
  funderClusterHash: 205,
  epistemicVerdict: Fail,
  ledgerCoverageBps: 8500,
  top1ConcentrationBps: 4500,
  recentClosedLots14d: 0,
  g2CurrencyPass: false,
  heldBagDrawdownBps: 6500,
}

pure val arbBotWallet: SmartWallet = {
  decidedTokens: 50,
  realizedPnlCents: 12000000,
  profitFactorBps: 25000,
  anomalousBps: 50,
  isMarketMakerOrArb: true,
  avgHoldSec: 12,
  tradesPerDay: 900,
  walletHash: 106,
  funderClusterHash: 206,
  epistemicVerdict: BotOrArb,
  ledgerCoverageBps: 4000,
  top1ConcentrationBps: 1500,
  recentClosedLots14d: 10,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 500,
}

pure val partialOffDexWallet: SmartWallet = {
  decidedTokens: 24,
  realizedPnlCents: 7500000,
  profitFactorBps: 17500,
  anomalousBps: 100,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 6,
  walletHash: 107,
  funderClusterHash: 207,
  epistemicVerdict: PartialOffDex,
  ledgerCoverageBps: 5200,
  top1ConcentrationBps: 2000,
  recentClosedLots14d: 3,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 1000,
}

pure val unmeasuredWallet: SmartWallet = {
  decidedTokens: 28,
  realizedPnlCents: 6800000,
  profitFactorBps: 16800,
  anomalousBps: 120,
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 5,
  walletHash: 108,
  funderClusterHash: 208,
  epistemicVerdict: Unmeasured,
  ledgerCoverageBps: 9000,
  top1ConcentrationBps: 4200,
  recentClosedLots14d: 0,
  g2CurrencyPass: false,
  heldBagDrawdownBps: 5500,
}

pure val safeLiquidityGate: LiquidityGate = {
  poolReserveCents: 25000000,
  roundTripImpactBps: 85,
  blockingToken2022Flags: 0,
  entryPriceMicroUsd: 1425000,
  signalHash: 7001,
}

pure val frozenToken2022Gate: LiquidityGate = {
  poolReserveCents: 1000000,
  roundTripImpactBps: 600,
  blockingToken2022Flags: 1,
  entryPriceMicroUsd: 1425000,
  signalHash: 7002,
}

pure val walletValues = Set(
  walletA,
  walletB,
  walletC,
  sybilOfA,
  duplicateWalletA,
  negativePnlWallet,
  arbBotWallet,
  partialOffDexWallet,
  unmeasuredWallet,
)
pure val gateValues = Set(safeLiquidityGate, frozenToken2022Gate)
pure val dirValues = Set(Accumulation, Distribution)
pure val arrivalVolumeCentsValues = Set(0, 99999, 100000, 150000, 250000)
pure val tradeTsValues = Set(-1, 0, 1, 10, 50, 60, 120, 14500)
pure val nowValues = Set(-1, 0, 10, 60, 100, 120, 1900, 14500)
pure val outcomeReturnBpsValues = Set(-15000, -3500, 0, 2450, 1500000)

pure val eval_witness_sometimesWatching = (
  ("openWatch", walletA, Accumulation, 100000, 10, 10),
  ("recordQualifiedEntry", walletB, 250000, 60, 60),
)

pure val eval_witness_sometimesSybilFlagged = (
  ("openWatch", walletA, Accumulation, 250000, 10, 10),
  ("flagSybilCluster", 60),
)

pure val eval_witness_sometimesOutOfOrderArrivalAccepted = (
  ("openWatch", walletA, Accumulation, 250000, 60, 100),
  ("recordQualifiedEntry", walletB, 100000, 10, 120),
)

pure val eval_witness_sometimesConfirmed = (
  ("openWatch", walletA, Accumulation, 250000, 10, 10),
  ("recordQualifiedEntry", walletB, 100000, 60, 60),
  ("recordQualifiedEntry", walletC, 150000, 120, 120),
  ("promoteSwarm", safeLiquidityGate, 120),
)

pure val eval_witness_sometimesConfirmedDespiteSybilNoise = (
  ("openWatch", walletA, Accumulation, 250000, 10, 10),
  ("flagSybilCluster", 60),
  ("recordQualifiedEntry", walletB, 100000, 60, 60),
  ("recordQualifiedEntry", walletC, 150000, 120, 120),
  ("promoteSwarm", safeLiquidityGate, 120),
)

pure val eval_witness_sometimesInvalidatedBeforeConfirm = (
  ("openWatch", walletA, Distribution, 100000, 10, 10),
  ("invalidateSwarm", 1900),
)

pure val eval_witness_sometimesExhausted = (
  ("openWatch", walletA, Accumulation, 250000, 10, 10),
  ("recordQualifiedEntry", walletB, 100000, 60, 60),
  ("recordQualifiedEntry", walletC, 150000, 120, 120),
  ("promoteSwarm", safeLiquidityGate, 120),
  ("closeSwarmOutcome", 2450, 1900),
)

pure val eval_witness_sometimesHaltedAfterConfirm = (
  ("openWatch", walletA, Distribution, 250000, 10, 10),
  ("recordQualifiedEntry", walletB, 100000, 60, 60),
  ("recordQualifiedEntry", walletC, 150000, 120, 120),
  ("promoteSwarm", safeLiquidityGate, 120),
  ("haltSwarm", -3500, 1900),
)
// ```

}
