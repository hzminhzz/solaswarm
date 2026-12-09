// Generated directly from spec/pitCrucible/index.md by vibestack/gen/dafny.ts

datatype CruciblePhase = Pending | Open | Complete

datatype CrucibleCohort = None | ActiveVerified | PartialOffDex

datatype HorizonStatus = HPending | HQuoted | HUnroutable | HMissed

datatype PitCrucibleState = PitCrucibleState(phase: CruciblePhase, cohort: CrucibleCohort, signalTs: int, t0RecordedAt: int, t0EntryOutRaw: string, t0RtImpactBps: int, h15mStatus: HorizonStatus, h15mTs: int, h15mExitUsdcRaw: int, h15mNetReturnBps: int, h4hStatus: HorizonStatus, h4hTs: int, h4hExitUsdcRaw: int, h4hNetReturnBps: int, h24hStatus: HorizonStatus, h24hTs: int, h24hExitUsdcRaw: int, h24hNetReturnBps: int, clock: int)

datatype Event = openObservation(cohort: CrucibleCohort, signalTs: int, now: int, entryOutRaw: string, t0RtImpactBps: int) | resolveHorizon15m(now: int, status: HorizonStatus, exitUsdcRaw: int) | resolveHorizon4h(now: int, status: HorizonStatus, exitUsdcRaw: int) | resolveHorizon24h(now: int, status: HorizonStatus, exitUsdcRaw: int)

function inv(current: PitCrucibleState): bool
{
  ((((alwaysValidCohort(current) && alwaysZeroBackdating(current)) && alwaysHorizonOrderAndBounds(current)) && alwaysNetReturnExact(current)) && alwaysCompleteHas24h(current))
}

function computeNetReturnBps(exitUsdcRaw: int): int
{
  quotient_pitCrucible((exitUsdcRaw - notionalUsdcRaw), bpsDivisor)
}

function validHorizonResolution(t0: int, minLag: int, maxLag: int, now: int, status: HorizonStatus, exitUsdcRaw: int): bool
{
  if (now < t0) then
    false
  else
    ((((((status.HQuoted? && ((now - t0) >= minLag)) && ((now - t0) <= maxLag)) && (exitUsdcRaw > 0)) && (exitUsdcRaw <= maxExitUsdcRaw)) || (((status.HUnroutable? && ((now - t0) >= minLag)) && ((now - t0) <= maxLag)) && (exitUsdcRaw == 0))) || ((status.HMissed? && ((now - t0) > maxLag)) && (exitUsdcRaw == 0)))
}

function validRecordedHorizon(t0: int, minLag: int, maxLag: int, status: HorizonStatus, ts: int, exitUsdcRaw: int, clock: int): bool
{
  if status.HPending? then
    ((ts == 0) && (exitUsdcRaw == 0))
  else
    ((ts <= clock) && validHorizonResolution(t0, minLag, maxLag, ts, status, exitUsdcRaw))
}

function validHorizonNetReturn(status: HorizonStatus, exitUsdcRaw: int, netReturnBps: int): bool
{
  if status.HQuoted? then
    (netReturnBps == computeNetReturnBps(exitUsdcRaw))
  else
    (if status.HUnroutable? then (netReturnBps == -10000) else (netReturnBps == 0))
}

function alwaysValidCohort(s: PitCrucibleState): bool
{
  ((!(s.phase.Pending?) || ((((((((s.cohort.None? && (s.signalTs == 0)) && (s.t0RecordedAt == 0)) && (s.t0EntryOutRaw == "")) && (s.t0RtImpactBps == 0)) && s.h15mStatus.HPending?) && s.h4hStatus.HPending?) && s.h24hStatus.HPending?) && (s.clock == 0))) && (!((!s.phase.Pending?)) || ((((s.cohort.ActiveVerified? || s.cohort.PartialOffDex?) && (s.t0EntryOutRaw != "")) && (s.t0RtImpactBps >= 0)) && (s.t0RtImpactBps <= 10000))))
}

function alwaysZeroBackdating(s: PitCrucibleState): bool
{
  (((s.clock >= 0) && (!((!s.phase.Pending?)) || (((s.signalTs > 0) && (s.t0RecordedAt >= s.signalTs)) && (s.clock >= s.t0RecordedAt)))) && (!(((s.phase.Open? && s.h15mStatus.HPending?) && s.h4hStatus.HPending?)) || (s.clock == s.t0RecordedAt)))
}

function alwaysHorizonOrderAndBounds(s: PitCrucibleState): bool
{
  (((((validRecordedHorizon(s.t0RecordedAt, h15mMinLag, h15mMaxLag, s.h15mStatus, s.h15mTs, s.h15mExitUsdcRaw, s.clock) && validRecordedHorizon(s.t0RecordedAt, h4hMinLag, h4hMaxLag, s.h4hStatus, s.h4hTs, s.h4hExitUsdcRaw, s.clock)) && validRecordedHorizon(s.t0RecordedAt, h24hMinLag, h24hMaxLag, s.h24hStatus, s.h24hTs, s.h24hExitUsdcRaw, s.clock)) && (!(((!s.h15mStatus.HPending?) && (!s.h4hStatus.HPending?))) || (s.h15mTs <= s.h4hTs))) && (!(((!s.h15mStatus.HPending?) && (!s.h24hStatus.HPending?))) || (s.h15mTs <= s.h24hTs))) && (!(((!s.h4hStatus.HPending?) && (!s.h24hStatus.HPending?))) || (s.h4hTs <= s.h24hTs)))
}

function alwaysNetReturnExact(s: PitCrucibleState): bool
{
  ((validHorizonNetReturn(s.h15mStatus, s.h15mExitUsdcRaw, s.h15mNetReturnBps) && validHorizonNetReturn(s.h4hStatus, s.h4hExitUsdcRaw, s.h4hNetReturnBps)) && validHorizonNetReturn(s.h24hStatus, s.h24hExitUsdcRaw, s.h24hNetReturnBps))
}

function alwaysCompleteHas24h(s: PitCrucibleState): bool
{
  (s.phase.Complete? == (!s.h24hStatus.HPending?))
}

function stepWriteOnceAndImmutable(before: PitCrucibleState, after: PitCrucibleState): bool
{
  ((((((after.clock >= before.clock) && (!((!before.phase.Pending?)) || ((((((!after.phase.Pending?) && (after.cohort == before.cohort)) && (after.signalTs == before.signalTs)) && (after.t0RecordedAt == before.t0RecordedAt)) && (after.t0EntryOutRaw == before.t0EntryOutRaw)) && (after.t0RtImpactBps == before.t0RtImpactBps)))) && (!((!before.h15mStatus.HPending?)) || ((((after.h15mStatus == before.h15mStatus) && (after.h15mTs == before.h15mTs)) && (after.h15mExitUsdcRaw == before.h15mExitUsdcRaw)) && (after.h15mNetReturnBps == before.h15mNetReturnBps)))) && (!((!before.h4hStatus.HPending?)) || ((((after.h4hStatus == before.h4hStatus) && (after.h4hTs == before.h4hTs)) && (after.h4hExitUsdcRaw == before.h4hExitUsdcRaw)) && (after.h4hNetReturnBps == before.h4hNetReturnBps)))) && (!((!before.h24hStatus.HPending?)) || ((((after.h24hStatus == before.h24hStatus) && (after.h24hTs == before.h24hTs)) && (after.h24hExitUsdcRaw == before.h24hExitUsdcRaw)) && (after.h24hNetReturnBps == before.h24hNetReturnBps)))) && (!(before.phase.Complete?) || (after == before)))
}

function canOpenObservation(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: int, now: int, entryOutRaw: string, t0RtImpactBps: int): bool
{
  ((((((s.phase.Pending? && (cohort.ActiveVerified? || cohort.PartialOffDex?)) && (signalTs > 0)) && (now >= signalTs)) && (entryOutRaw != "")) && (t0RtImpactBps >= 0)) && (t0RtImpactBps <= 10000))
}

function openObservation(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: int, now: int, entryOutRaw: string, t0RtImpactBps: int): PitCrucibleState
{
  s.(phase := Open, cohort := cohort, signalTs := signalTs, t0RecordedAt := now, t0EntryOutRaw := entryOutRaw, t0RtImpactBps := t0RtImpactBps, clock := now)
}

lemma openObservation_ensures(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: int, now: int, entryOutRaw: string, t0RtImpactBps: int)
  ensures (inv(s) ==> canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps) ==> alwaysValidCohort(openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)))
  ensures (inv(s) ==> canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps) ==> alwaysZeroBackdating(openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)))
  ensures (inv(s) ==> canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps) ==> alwaysHorizonOrderAndBounds(openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)))
  ensures (inv(s) ==> canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps) ==> alwaysNetReturnExact(openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)))
  ensures (inv(s) ==> canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps) ==> alwaysCompleteHas24h(openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)))
  ensures (inv(s) ==> canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps) ==> stepWriteOnceAndImmutable(s, openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)))
{
}

function sometimesOpenActiveVerified(s: PitCrucibleState): bool
{
  (s.phase.Open? && s.cohort.ActiveVerified?)
}

function sometimesOpenPartialOffDex(s: PitCrucibleState): bool
{
  (s.phase.Open? && s.cohort.PartialOffDex?)
}

function canResolveHorizon15m(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int): bool
{
  (((s.phase.Open? && s.h15mStatus.HPending?) && s.h4hStatus.HPending?) && validHorizonResolution(s.t0RecordedAt, h15mMinLag, h15mMaxLag, now, status, exitUsdcRaw))
}

function resolveHorizon15m(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int): PitCrucibleState
{
  s.(h15mStatus := status, h15mTs := now, h15mExitUsdcRaw := (if status.HQuoted? then exitUsdcRaw else 0), h15mNetReturnBps := (if status.HQuoted? then computeNetReturnBps(exitUsdcRaw) else (if status.HUnroutable? then -10000 else 0)), clock := now)
}

lemma resolveHorizon15m_ensures(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int)
  ensures (inv(s) ==> canResolveHorizon15m(s, now, status, exitUsdcRaw) ==> alwaysValidCohort(resolveHorizon15m(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon15m(s, now, status, exitUsdcRaw) ==> alwaysZeroBackdating(resolveHorizon15m(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon15m(s, now, status, exitUsdcRaw) ==> alwaysHorizonOrderAndBounds(resolveHorizon15m(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon15m(s, now, status, exitUsdcRaw) ==> alwaysNetReturnExact(resolveHorizon15m(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon15m(s, now, status, exitUsdcRaw) ==> alwaysCompleteHas24h(resolveHorizon15m(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon15m(s, now, status, exitUsdcRaw) ==> stepWriteOnceAndImmutable(s, resolveHorizon15m(s, now, status, exitUsdcRaw)))
{
}

function canResolveHorizon4h(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int): bool
{
  (((s.phase.Open? && s.h4hStatus.HPending?) && (now >= s.clock)) && validHorizonResolution(s.t0RecordedAt, h4hMinLag, h4hMaxLag, now, status, exitUsdcRaw))
}

function resolveHorizon4h(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int): PitCrucibleState
{
  s.(h4hStatus := status, h4hTs := now, h4hExitUsdcRaw := (if status.HQuoted? then exitUsdcRaw else 0), h4hNetReturnBps := (if status.HQuoted? then computeNetReturnBps(exitUsdcRaw) else (if status.HUnroutable? then -10000 else 0)), clock := now)
}

lemma resolveHorizon4h_ensures(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int)
  ensures (inv(s) ==> canResolveHorizon4h(s, now, status, exitUsdcRaw) ==> alwaysValidCohort(resolveHorizon4h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon4h(s, now, status, exitUsdcRaw) ==> alwaysZeroBackdating(resolveHorizon4h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon4h(s, now, status, exitUsdcRaw) ==> alwaysHorizonOrderAndBounds(resolveHorizon4h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon4h(s, now, status, exitUsdcRaw) ==> alwaysNetReturnExact(resolveHorizon4h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon4h(s, now, status, exitUsdcRaw) ==> alwaysCompleteHas24h(resolveHorizon4h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon4h(s, now, status, exitUsdcRaw) ==> stepWriteOnceAndImmutable(s, resolveHorizon4h(s, now, status, exitUsdcRaw)))
{
}

function canResolveHorizon24h(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int): bool
{
  ((s.phase.Open? && (now >= s.clock)) && validHorizonResolution(s.t0RecordedAt, h24hMinLag, h24hMaxLag, now, status, exitUsdcRaw))
}

function resolveHorizon24h(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int): PitCrucibleState
{
  s.(phase := Complete, h24hStatus := status, h24hTs := now, h24hExitUsdcRaw := (if status.HQuoted? then exitUsdcRaw else 0), h24hNetReturnBps := (if status.HQuoted? then computeNetReturnBps(exitUsdcRaw) else (if status.HUnroutable? then -10000 else 0)), clock := now)
}

lemma resolveHorizon24h_ensures(s: PitCrucibleState, now: int, status: HorizonStatus, exitUsdcRaw: int)
  ensures (inv(s) ==> canResolveHorizon24h(s, now, status, exitUsdcRaw) ==> alwaysValidCohort(resolveHorizon24h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon24h(s, now, status, exitUsdcRaw) ==> alwaysZeroBackdating(resolveHorizon24h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon24h(s, now, status, exitUsdcRaw) ==> alwaysHorizonOrderAndBounds(resolveHorizon24h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon24h(s, now, status, exitUsdcRaw) ==> alwaysNetReturnExact(resolveHorizon24h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon24h(s, now, status, exitUsdcRaw) ==> alwaysCompleteHas24h(resolveHorizon24h(s, now, status, exitUsdcRaw)))
  ensures (inv(s) ==> canResolveHorizon24h(s, now, status, exitUsdcRaw) ==> stepWriteOnceAndImmutable(s, resolveHorizon24h(s, now, status, exitUsdcRaw)))
{
}

function sometimesHorizonQuoted(s: PitCrucibleState): bool
{
  (s.h15mStatus.HQuoted? && (s.h15mNetReturnBps == 2500))
}

function sometimesHorizonUnroutable(s: PitCrucibleState): bool
{
  (s.h15mStatus.HUnroutable? && (s.h15mNetReturnBps == -10000))
}

function sometimesHorizonMissed(s: PitCrucibleState): bool
{
  (s.h15mStatus.HMissed? && (s.h15mNetReturnBps == 0))
}

function sometimesComplete(s: PitCrucibleState): bool
{
  (s.phase.Complete? && s.h24hStatus.HQuoted?)
}

function enabled(current: PitCrucibleState, event: Event): bool
{
  match event {
    case openObservation(i_event_cohort, i_event_signalTs, i_event_now, i_event_entryOutRaw, i_event_t0RtImpactBps) =>
      canOpenObservation(current, i_event_cohort, i_event_signalTs, i_event_now, i_event_entryOutRaw, i_event_t0RtImpactBps)
    case resolveHorizon15m(i_event_now, i_event_status, i_event_exitUsdcRaw) =>
      canResolveHorizon15m(current, i_event_now, i_event_status, i_event_exitUsdcRaw)
    case resolveHorizon4h(i_event_now, i_event_status, i_event_exitUsdcRaw) =>
      canResolveHorizon4h(current, i_event_now, i_event_status, i_event_exitUsdcRaw)
    case resolveHorizon24h(i_event_now, i_event_status, i_event_exitUsdcRaw) =>
      canResolveHorizon24h(current, i_event_now, i_event_status, i_event_exitUsdcRaw)
  }
}

function step(current: PitCrucibleState, event: Event): PitCrucibleState
  requires inv(current)
{
  match event {
    case openObservation(i_event_cohort, i_event_signalTs, i_event_now, i_event_entryOutRaw, i_event_t0RtImpactBps) =>
      if canOpenObservation(current, i_event_cohort, i_event_signalTs, i_event_now, i_event_entryOutRaw, i_event_t0RtImpactBps) then
        openObservation(current, i_event_cohort, i_event_signalTs, i_event_now, i_event_entryOutRaw, i_event_t0RtImpactBps)
      else
        current
    case resolveHorizon15m(i_event_now, i_event_status, i_event_exitUsdcRaw) =>
      if canResolveHorizon15m(current, i_event_now, i_event_status, i_event_exitUsdcRaw) then
        resolveHorizon15m(current, i_event_now, i_event_status, i_event_exitUsdcRaw)
      else
        current
    case resolveHorizon4h(i_event_now, i_event_status, i_event_exitUsdcRaw) =>
      if canResolveHorizon4h(current, i_event_now, i_event_status, i_event_exitUsdcRaw) then
        resolveHorizon4h(current, i_event_now, i_event_status, i_event_exitUsdcRaw)
      else
        current
    case resolveHorizon24h(i_event_now, i_event_status, i_event_exitUsdcRaw) =>
      if canResolveHorizon24h(current, i_event_now, i_event_status, i_event_exitUsdcRaw) then
        resolveHorizon24h(current, i_event_now, i_event_status, i_event_exitUsdcRaw)
      else
        current
  }
}

lemma step_ensures(current: PitCrucibleState, event: Event)
  requires inv(current)
  ensures inv(step(current, event))
{
  hide *;
  reveal step, inv;
  match event {
    case openObservation(i_cohort, i_signalTs, i_now, i_entryOutRaw, i_t0RtImpactBps) => openObservation_ensures(current, i_cohort, i_signalTs, i_now, i_entryOutRaw, i_t0RtImpactBps);
    case resolveHorizon15m(i_now, i_status, i_exitUsdcRaw) => resolveHorizon15m_ensures(current, i_now, i_status, i_exitUsdcRaw);
    case resolveHorizon4h(i_now, i_status, i_exitUsdcRaw) => resolveHorizon4h_ensures(current, i_now, i_status, i_exitUsdcRaw);
    case resolveHorizon24h(i_now, i_status, i_exitUsdcRaw) => resolveHorizon24h_ensures(current, i_now, i_status, i_exitUsdcRaw);
  }
}

function initialHolds(): PitCrucibleState
{
  initial
}

lemma initialHolds_ensures()
  ensures inv(initialHolds())
{
}

function quotient_pitCrucible(a: int, b: int): int
  requires b != 0
{
  if ((a < 0) == (b < 0)) then
    ((if (a < 0) then (-a) else a) / (if (b < 0) then (-b) else b))
  else
    (-(((if (a < 0) then (-a) else a) / (if (b < 0) then (-b) else b))))
}

const notionalUsdcRaw: int := 2000000000

const bpsDivisor: int := 200000

const maxExitUsdcRaw: int := 2000000000000

const h15mMinLag: int := 900

const h15mMaxLag: int := 3600

const h4hMinLag: int := 14400

const h4hMaxLag: int := 21600

const h24hMinLag: int := 86400

const h24hMaxLag: int := 100800

const initial: PitCrucibleState := PitCrucibleState(Pending, None, 0, 0, "", 0, HPending, 0, 0, 0, HPending, 0, 0, 0, HPending, 0, 0, 0, 0)
