module pitCrucible { // # SolaSwarm Point-in-Time (PIT) Forward Crucible Machine

// SolaSwarm records live, point-in-time forward paper-trade outcomes for qualified
// smart-money cohorts behind five formal guarantees: **Valid Cohort Attribution**
// limiting every opened observation to `ActiveVerified` or `PartialOffDex` with
// non-empty string-encoded entry token output (`t0EntryOutRaw: str`, preserving
// precision for 9-decimal meme coins above `2^53 - 1`) and bounded `0..10000` bps
// round-trip impact, **Zero Backdating** enforcing `signalTs > 0` and
// `t0RecordedAt >= signalTs`, **Ordered Horizon Resolution & Lag Bounds** locking
// 15m (`900..3600`s), 4h (`14400..21600`s), and 24h (`86400..100800`s) forward
// evaluation windows in non-decreasing timestamp order, **Exact Overflow-Free Net
// Return Accounting** computing `(exitUsdcRaw - 2000000000) / 200000` bps on
// `$2,000` USDC (`2000000000` raw 6-decimal units, capped at `2000000000000`
// raw / 1000x) with `-10000` bps for unroutable rugs and `0` bps for missed or
// pending horizons, and **Write-Once Immutability** locking `t0` fields, resolved
// horizons, monotonic `clock`, and terminal `Complete` states.

// ## Domain

// ### Crucible phase, cohort, horizon status, and state records

// A point-in-time crucible observation progresses from `Pending` to `Open` when
// the `t0` entry quote is captured, and transitions to terminal `Complete` when
// the 24h horizon resolves. `t0EntryOutRaw` is stored as a decimal string so
// high-supply 9-decimal Solana token outputs never lose precision in IEEE-754
// `SafeInt`.

// ```quint
type CruciblePhase =
  | Pending
  | Open
  | Complete

type CrucibleCohort =
  | None
  | ActiveVerified
  | PartialOffDex

type HorizonStatus =
  | HPending
  | HQuoted
  | HUnroutable
  | HMissed

type PitCrucibleState = {
  phase: CruciblePhase,
  cohort: CrucibleCohort,
  signalTs: int,
  t0RecordedAt: int,
  t0EntryOutRaw: str,
  t0RtImpactBps: int,
  h15mStatus: HorizonStatus,
  h15mTs: int,
  h15mExitUsdcRaw: int,
  h15mNetReturnBps: int,
  h4hStatus: HorizonStatus,
  h4hTs: int,
  h4hExitUsdcRaw: int,
  h4hNetReturnBps: int,
  h24hStatus: HorizonStatus,
  h24hTs: int,
  h24hExitUsdcRaw: int,
  h24hNetReturnBps: int,
  clock: int,
}
// ```

// ### Notional sizing, SafeInt bounds, and horizon lag windows

// Each simulated crucible entry uses `$2,000` USDC (`2000000000` raw 6-decimal
// units), so dividing `(exitUsdcRaw - notionalUsdcRaw)` by `bpsDivisor = 200000`
// yields exact whole basis points without multiplying before division. Exit quotes
// are capped at `2000000000000` raw USDC (`1000x`, well within JS `SafeInt`).
// Forward resolution windows are `900..3600`s for 15m, `14400..21600`s for 4h,
// and `86400..100800`s for 24h; resolutions strictly past the upper lag bound
// must be recorded as `HMissed`.

// ```quint
pure val notionalUsdcRaw = 2000000000
pure val bpsDivisor = 200000
pure val maxExitUsdcRaw = 2000000000000
pure val h15mMinLag = 900
pure val h15mMaxLag = 3600
pure val h4hMinLag = 14400
pure val h4hMaxLag = 21600
pure val h24hMinLag = 86400
pure val h24hMaxLag = 100800
// ```

// ### Net return and horizon validation helpers

// `computeNetReturnBps` computes overflow-free whole-basis-point return against
// the `$2,000` USDC notional. `validHorizonResolution` checks lag window and exit
// amount bounds for `HQuoted`, `HUnroutable`, and `HMissed`. `validRecordedHorizon`
// and `validHorizonNetReturn` validate stored horizon fields against those rules.

// ```quint
pure def computeNetReturnBps(exitUsdcRaw: int): int =
  (exitUsdcRaw - notionalUsdcRaw) / bpsDivisor

pure def validHorizonResolution(
  t0: int,
  minLag: int,
  maxLag: int,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): bool =
  if (now < t0)
    false
  else
    (status == HQuoted and now - t0 >= minLag and now - t0 <= maxLag and exitUsdcRaw > 0 and exitUsdcRaw <= maxExitUsdcRaw) or
    (status == HUnroutable and now - t0 >= minLag and now - t0 <= maxLag and exitUsdcRaw == 0) or
    (status == HMissed and now - t0 > maxLag and exitUsdcRaw == 0)

pure def validRecordedHorizon(
  t0: int,
  minLag: int,
  maxLag: int,
  status: HorizonStatus,
  ts: int,
  exitUsdcRaw: int,
  clock: int,
): bool =
  if (status == HPending)
    ts == 0 and exitUsdcRaw == 0
  else
    ts <= clock and validHorizonResolution(t0, minLag, maxLag, ts, status, exitUsdcRaw)

pure def validHorizonNetReturn(
  status: HorizonStatus,
  exitUsdcRaw: int,
  netReturnBps: int,
): bool =
  if (status == HQuoted)
    netReturnBps == computeNetReturnBps(exitUsdcRaw)
  else if (status == HUnroutable)
    netReturnBps == -10000
  else
    netReturnBps == 0
// ```

// ### Inductive safety invariants

// Every reachable observation preserves clean `Pending` fields and valid opened
// cohort/entry/impact bounds (`alwaysValidCohort`), positive non-backdated `t0`
// timestamps and consistent logical clock (`alwaysZeroBackdating`), valid horizon
// lag bounds and non-decreasing timestamp ordering `h15mTs <= h4hTs <= h24hTs`
// (`alwaysHorizonOrderAndBounds`), exact net-return arithmetic including `-10000`
// bps on `HUnroutable` rugs and `0` bps on `HMissed`/`HPending`
// (`alwaysNetReturnExact`), and exact equivalence between terminal `Complete`
// phase and resolved `h24hStatus` (`alwaysCompleteHas24h`).

// ```quint
pure def alwaysValidCohort(s: PitCrucibleState): bool =
  (s.phase == Pending implies (
    s.cohort == None and
    s.signalTs == 0 and
    s.t0RecordedAt == 0 and
    s.t0EntryOutRaw == "" and
    s.t0RtImpactBps == 0 and
    s.h15mStatus == HPending and
    s.h4hStatus == HPending and
    s.h24hStatus == HPending and
    s.clock == 0
  )) and
  (s.phase != Pending implies (
    (s.cohort == ActiveVerified or s.cohort == PartialOffDex) and
    s.t0EntryOutRaw != "" and
    s.t0RtImpactBps >= 0 and
    s.t0RtImpactBps <= 10000
  ))

pure def alwaysZeroBackdating(s: PitCrucibleState): bool =
  s.clock >= 0 and
  (s.phase != Pending implies (
    s.signalTs > 0 and
    s.t0RecordedAt >= s.signalTs and
    s.clock >= s.t0RecordedAt
  )) and
  ((s.phase == Open and s.h15mStatus == HPending and s.h4hStatus == HPending) implies s.clock == s.t0RecordedAt)

pure def alwaysHorizonOrderAndBounds(s: PitCrucibleState): bool =
  validRecordedHorizon(s.t0RecordedAt, h15mMinLag, h15mMaxLag, s.h15mStatus, s.h15mTs, s.h15mExitUsdcRaw, s.clock) and
  validRecordedHorizon(s.t0RecordedAt, h4hMinLag, h4hMaxLag, s.h4hStatus, s.h4hTs, s.h4hExitUsdcRaw, s.clock) and
  validRecordedHorizon(s.t0RecordedAt, h24hMinLag, h24hMaxLag, s.h24hStatus, s.h24hTs, s.h24hExitUsdcRaw, s.clock) and
  ((s.h15mStatus != HPending and s.h4hStatus != HPending) implies s.h15mTs <= s.h4hTs) and
  ((s.h15mStatus != HPending and s.h24hStatus != HPending) implies s.h15mTs <= s.h24hTs) and
  ((s.h4hStatus != HPending and s.h24hStatus != HPending) implies s.h4hTs <= s.h24hTs)

pure def alwaysNetReturnExact(s: PitCrucibleState): bool =
  validHorizonNetReturn(s.h15mStatus, s.h15mExitUsdcRaw, s.h15mNetReturnBps) and
  validHorizonNetReturn(s.h4hStatus, s.h4hExitUsdcRaw, s.h4hNetReturnBps) and
  validHorizonNetReturn(s.h24hStatus, s.h24hExitUsdcRaw, s.h24hNetReturnBps)

pure def alwaysCompleteHas24h(s: PitCrucibleState): bool =
  (s.phase == Complete) == (s.h24hStatus != HPending)
// ```

// ### Monotonic clock, write-once fields, and terminal immutability

// Across every transition, `clock` never decreases, opened `t0` attribution fields
// never change once `phase != Pending`, each horizon's fields become write-once as
// soon as its status leaves `HPending`, and terminal `Complete` states are
// completely immutable.

// ```quint
pure def stepWriteOnceAndImmutable(
  before: PitCrucibleState,
  after: PitCrucibleState,
): bool =
  after.clock >= before.clock and
  (before.phase != Pending implies (
    after.phase != Pending and
    after.cohort == before.cohort and
    after.signalTs == before.signalTs and
    after.t0RecordedAt == before.t0RecordedAt and
    after.t0EntryOutRaw == before.t0EntryOutRaw and
    after.t0RtImpactBps == before.t0RtImpactBps
  )) and
  (before.h15mStatus != HPending implies (
    after.h15mStatus == before.h15mStatus and
    after.h15mTs == before.h15mTs and
    after.h15mExitUsdcRaw == before.h15mExitUsdcRaw and
    after.h15mNetReturnBps == before.h15mNetReturnBps
  )) and
  (before.h4hStatus != HPending implies (
    after.h4hStatus == before.h4hStatus and
    after.h4hTs == before.h4hTs and
    after.h4hExitUsdcRaw == before.h4hExitUsdcRaw and
    after.h4hNetReturnBps == before.h4hNetReturnBps
  )) and
  (before.h24hStatus != HPending implies (
    after.h24hStatus == before.h24hStatus and
    after.h24hTs == before.h24hTs and
    after.h24hExitUsdcRaw == before.h24hExitUsdcRaw and
    after.h24hNetReturnBps == before.h24hNetReturnBps
  )) and
  (before.phase == Complete implies after == before)
// ```

// ## Story: Point-in-Time Observation Opening with Zero Backdating

// > As an auditor verifying SolaSwarm's forward track record, I want every
// > observation to open strictly at or after the signal timestamp for an
// > `ActiveVerified` or `PartialOffDex` cohort with a non-empty string token
// > output and bounded round-trip impact.

// ### A new PIT crucible observation starts cleanly in Pending

// ```quint
pure val initial: PitCrucibleState = {
  phase: Pending,
  cohort: None,
  signalTs: 0,
  t0RecordedAt: 0,
  t0EntryOutRaw: "",
  t0RtImpactBps: 0,
  h15mStatus: HPending,
  h15mTs: 0,
  h15mExitUsdcRaw: 0,
  h15mNetReturnBps: 0,
  h4hStatus: HPending,
  h4hTs: 0,
  h4hExitUsdcRaw: 0,
  h4hNetReturnBps: 0,
  h24hStatus: HPending,
  h24hTs: 0,
  h24hExitUsdcRaw: 0,
  h24hNetReturnBps: 0,
  clock: 0,
}
// ```

// ### Opening an observation enforces cohort validity, non-backdated t0, non-empty output string, and bounded impact

// ```quint
pure def canOpenObservation(
  s: PitCrucibleState,
  cohort: CrucibleCohort,
  signalTs: int,
  now: int,
  entryOutRaw: str,
  t0RtImpactBps: int,
): bool =
  s.phase == Pending and
  (cohort == ActiveVerified or cohort == PartialOffDex) and
  signalTs > 0 and
  now >= signalTs and
  entryOutRaw != "" and
  t0RtImpactBps >= 0 and
  t0RtImpactBps <= 10000

pure def openObservation(
  s: PitCrucibleState,
  cohort: CrucibleCohort,
  signalTs: int,
  now: int,
  entryOutRaw: str,
  t0RtImpactBps: int,
): PitCrucibleState = {
  ...s,
  phase: Open,
  cohort: cohort,
  signalTs: signalTs,
  t0RecordedAt: now,
  t0EntryOutRaw: entryOutRaw,
  t0RtImpactBps: t0RtImpactBps,
  clock: now,
}
// ```

// ### Opening both ActiveVerified and PartialOffDex cohorts is reachable

// ```quint
pure def sometimesOpenActiveVerified(s: PitCrucibleState): bool =
  s.phase == Open and s.cohort == ActiveVerified

pure def sometimesOpenPartialOffDex(s: PitCrucibleState): bool =
  s.phase == Open and s.cohort == PartialOffDex
// ```

// ## Story: Forward Horizon Resolution and Terminal Completion

// > As a researcher evaluating forward edge at 15m, 4h, and 24h horizons, I want
// > each horizon to record an exact quoted return, a `-10000` bps rug loss when
// > unroutable, or `HMissed` when stale, in monotonic order until 24h locks the
// > observation in `Complete`.

// ### Resolving the 15m horizon enforces Open phase, pending 15m/4h horizons, and 15m lag and exit bounds

// ```quint
pure def canResolveHorizon15m(
  s: PitCrucibleState,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): bool =
  s.phase == Open and
  s.h15mStatus == HPending and
  s.h4hStatus == HPending and
  validHorizonResolution(s.t0RecordedAt, h15mMinLag, h15mMaxLag, now, status, exitUsdcRaw)

pure def resolveHorizon15m(
  s: PitCrucibleState,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): PitCrucibleState = {
  ...s,
  h15mStatus: status,
  h15mTs: now,
  h15mExitUsdcRaw: if (status == HQuoted) exitUsdcRaw else 0,
  h15mNetReturnBps: if (status == HQuoted) computeNetReturnBps(exitUsdcRaw) else if (status == HUnroutable) -10000 else 0,
  clock: now,
}
// ```

// ### Resolving the 4h horizon enforces Open phase, pending 4h horizon, monotonic clock, and 4h lag and exit bounds

// ```quint
pure def canResolveHorizon4h(
  s: PitCrucibleState,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): bool =
  s.phase == Open and
  s.h4hStatus == HPending and
  now >= s.clock and
  validHorizonResolution(s.t0RecordedAt, h4hMinLag, h4hMaxLag, now, status, exitUsdcRaw)

pure def resolveHorizon4h(
  s: PitCrucibleState,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): PitCrucibleState = {
  ...s,
  h4hStatus: status,
  h4hTs: now,
  h4hExitUsdcRaw: if (status == HQuoted) exitUsdcRaw else 0,
  h4hNetReturnBps: if (status == HQuoted) computeNetReturnBps(exitUsdcRaw) else if (status == HUnroutable) -10000 else 0,
  clock: now,
}
// ```

// ### Resolving the 24h horizon enforces Open phase, monotonic clock, and 24h lag and exit bounds before locking Complete

// ```quint
pure def canResolveHorizon24h(
  s: PitCrucibleState,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): bool =
  s.phase == Open and
  now >= s.clock and
  validHorizonResolution(s.t0RecordedAt, h24hMinLag, h24hMaxLag, now, status, exitUsdcRaw)

pure def resolveHorizon24h(
  s: PitCrucibleState,
  now: int,
  status: HorizonStatus,
  exitUsdcRaw: int,
): PitCrucibleState = {
  ...s,
  phase: Complete,
  h24hStatus: status,
  h24hTs: now,
  h24hExitUsdcRaw: if (status == HQuoted) exitUsdcRaw else 0,
  h24hNetReturnBps: if (status == HQuoted) computeNetReturnBps(exitUsdcRaw) else if (status == HUnroutable) -10000 else 0,
  clock: now,
}
// ```

// ### Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable

// ```quint
pure def sometimesHorizonQuoted(s: PitCrucibleState): bool =
  s.h15mStatus == HQuoted and s.h15mNetReturnBps == 2500

pure def sometimesHorizonUnroutable(s: PitCrucibleState): bool =
  s.h15mStatus == HUnroutable and s.h15mNetReturnBps == -10000

pure def sometimesHorizonMissed(s: PitCrucibleState): bool =
  s.h15mStatus == HMissed and s.h15mNetReturnBps == 0

pure def sometimesComplete(s: PitCrucibleState): bool =
  s.phase == Complete and s.h24hStatus == HQuoted
// ```

// ## Domain: Simulation Bounds and Witnesses

// ### Simulator parameter domains and deterministic reachability witnesses

// Simulation domains live only in `<param>Values` and deterministic `eval_witness_*`
// paths, covering valid and invalid cohorts, zero and positive signal timestamps,
// backdated and forward horizon timestamps, empty and >2^53 9-decimal token output
// strings, in-range and out-of-range impacts, all horizon statuses, and bounded or
// out-of-range USDC exit amounts.

// ```quint
pure val cohortValues = Set(None, ActiveVerified, PartialOffDex)
pure val signalTsValues = Set(0, 1000)
pure val nowValues = Set(500, 1000, 2500, 16000, 21000, 88000, 95000, 105000)
pure val entryOutRawValues = Set("", "200000000000000000", "987654321000")
pure val t0RtImpactBpsValues = Set(-1, 0, 85, 10001)
pure val statusValues = Set(HPending, HQuoted, HUnroutable, HMissed)
pure val exitUsdcRawValues = Set(-1, 0, 1500000000, 2500000000, 2000000000001)

                                                     
                                                                            
                                                   
 

                                                    
                                                                     
                                                   
 

                                                
                                                                            
                                                   
 

                                                    
                                                                            
                                              
 

                                                
                                                                            
                                           
 

                                           
                                                                            
                                                   
                                                   
                                                    
 
// ```

}
