// Generated directly from spec/cohortIntel/index.md by vibestack/gen/dafny.ts

datatype FreshnessStatus = Current | Behind | Overdue

datatype CohortFlowEvent = CohortFlowEvent(isProven: bool, isBuy: bool, volumeCents: int, tradeTs: int)

datatype CohortIntelState = CohortIntelState(freshness: FreshnessStatus, stateUpdatedAt: int, nextStateUpdateAt: int, clientSyncedAt: int, windowSec: int, clock: int, provenBuyCents: int, provenSellCents: int, provenFlowCount: int, botBuyCents: int, botSellCents: int, botFlowCount: int)

datatype Event = advanceSnapshot(newStateAt: int, newNextAt: int) | ackClientSync(syncedAt: int) | markOverdue(now: int) | setRecencyWindow(w: int) | recordCohortFlow(flow: CohortFlowEvent, now: int)

function inv(current: CohortIntelState): bool
{
  (alwaysClockAndFreshnessConsistent(current) && alwaysFlowCountersNonNegative(current))
}

function validWindowSec(w: int): bool
{
  ((((w == window24hSec) || (w == window7dSec)) || (w == window30dSec)) || (w == windowAllSec))
}

function validFlow(f: CohortFlowEvent, w: int, now: int): bool
{
  (((((f.volumeCents >= minVolumeCents) && (f.volumeCents <= maxVolumeCents)) && (f.tradeTs >= 0)) && (f.tradeTs <= now)) && ((w == windowAllSec) || ((now - f.tradeTs) <= w)))
}

function alwaysClockAndFreshnessConsistent(s: CohortIntelState): bool
{
  (((((((s.nextStateUpdateAt >= s.stateUpdatedAt) && (s.clientSyncedAt >= 0)) && (s.clientSyncedAt <= s.stateUpdatedAt)) && (s.clock >= s.stateUpdatedAt)) && validWindowSec(s.windowSec)) && (!((s.clientSyncedAt < s.stateUpdatedAt)) || (!s.freshness.Current?))) && (!(s.freshness.Overdue?) || (s.clock > s.nextStateUpdateAt)))
}

function alwaysFlowCountersNonNegative(s: CohortIntelState): bool
{
  ((((((((s.provenBuyCents >= 0) && (s.provenSellCents >= 0)) && (s.provenFlowCount >= 0)) && (s.botBuyCents >= 0)) && (s.botSellCents >= 0)) && (s.botFlowCount >= 0)) && (!((s.provenFlowCount == 0)) || ((s.provenBuyCents == 0) && (s.provenSellCents == 0)))) && (!((s.botFlowCount == 0)) || ((s.botBuyCents == 0) && (s.botSellCents == 0))))
}

function stepCohortIsolation(before: CohortIntelState, via: string, after: CohortIntelState): bool
{
  (((!(((via == "recordCohortFlow") && (after.provenFlowCount > before.provenFlowCount))) || (((after.botBuyCents == before.botBuyCents) && (after.botSellCents == before.botSellCents)) && (after.botFlowCount == before.botFlowCount))) && (!(((via == "recordCohortFlow") && (after.botFlowCount > before.botFlowCount))) || (((after.provenBuyCents == before.provenBuyCents) && (after.provenSellCents == before.provenSellCents)) && (after.provenFlowCount == before.provenFlowCount)))) && (!((via == "recordCohortFlow")) || ((((((after.provenBuyCents - before.provenBuyCents) + (after.provenSellCents - before.provenSellCents)) + (after.botBuyCents - before.botBuyCents)) + (after.botSellCents - before.botSellCents)) >= minVolumeCents) && (((((after.provenBuyCents - before.provenBuyCents) + (after.provenSellCents - before.provenSellCents)) + (after.botBuyCents - before.botBuyCents)) + (after.botSellCents - before.botSellCents)) <= maxVolumeCents))))
}

function stepSnapshotClockMonotonic(before: CohortIntelState, after: CohortIntelState): bool
{
  (((after.stateUpdatedAt >= before.stateUpdatedAt) && (after.clock >= before.clock)) && (after.clientSyncedAt >= before.clientSyncedAt))
}

function canAdvanceSnapshot(s: CohortIntelState, newStateAt: int, newNextAt: int): bool
{
  ((newNextAt >= newStateAt) && (newStateAt >= s.clock))
}

function advanceSnapshot(s: CohortIntelState, newStateAt: int, newNextAt: int): CohortIntelState
{
  s.(stateUpdatedAt := newStateAt, nextStateUpdateAt := newNextAt, clock := newStateAt, freshness := (if (s.clientSyncedAt < newStateAt) then Behind else Current))
}

lemma advanceSnapshot_ensures(s: CohortIntelState, newStateAt: int, newNextAt: int)
  ensures (inv(s) ==> canAdvanceSnapshot(s, newStateAt, newNextAt) ==> alwaysClockAndFreshnessConsistent(advanceSnapshot(s, newStateAt, newNextAt)))
  ensures (inv(s) ==> canAdvanceSnapshot(s, newStateAt, newNextAt) ==> alwaysFlowCountersNonNegative(advanceSnapshot(s, newStateAt, newNextAt)))
  ensures (inv(s) ==> canAdvanceSnapshot(s, newStateAt, newNextAt) ==> stepCohortIsolation(s, "advanceSnapshot", advanceSnapshot(s, newStateAt, newNextAt)))
  ensures (inv(s) ==> canAdvanceSnapshot(s, newStateAt, newNextAt) ==> stepSnapshotClockMonotonic(s, advanceSnapshot(s, newStateAt, newNextAt)))
{
}

function canAckClientSync(s: CohortIntelState, syncedAt: int): bool
{
  (syncedAt == s.stateUpdatedAt)
}

function ackClientSync(s: CohortIntelState, syncedAt: int): CohortIntelState
{
  s.(clientSyncedAt := syncedAt, freshness := (if (s.clock > s.nextStateUpdateAt) then Overdue else Current))
}

lemma ackClientSync_ensures(s: CohortIntelState, syncedAt: int)
  ensures (inv(s) ==> canAckClientSync(s, syncedAt) ==> alwaysClockAndFreshnessConsistent(ackClientSync(s, syncedAt)))
  ensures (inv(s) ==> canAckClientSync(s, syncedAt) ==> alwaysFlowCountersNonNegative(ackClientSync(s, syncedAt)))
  ensures (inv(s) ==> canAckClientSync(s, syncedAt) ==> stepCohortIsolation(s, "ackClientSync", ackClientSync(s, syncedAt)))
  ensures (inv(s) ==> canAckClientSync(s, syncedAt) ==> stepSnapshotClockMonotonic(s, ackClientSync(s, syncedAt)))
{
}

function canMarkOverdue(s: CohortIntelState, now: int): bool
{
  ((now > s.nextStateUpdateAt) && (now >= s.clock))
}

function markOverdue(s: CohortIntelState, now: int): CohortIntelState
{
  s.(clock := now, freshness := Overdue)
}

lemma markOverdue_ensures(s: CohortIntelState, now: int)
  ensures (inv(s) ==> canMarkOverdue(s, now) ==> alwaysClockAndFreshnessConsistent(markOverdue(s, now)))
  ensures (inv(s) ==> canMarkOverdue(s, now) ==> alwaysFlowCountersNonNegative(markOverdue(s, now)))
  ensures (inv(s) ==> canMarkOverdue(s, now) ==> stepCohortIsolation(s, "markOverdue", markOverdue(s, now)))
  ensures (inv(s) ==> canMarkOverdue(s, now) ==> stepSnapshotClockMonotonic(s, markOverdue(s, now)))
{
}

function sometimesBehind(s: CohortIntelState): bool
{
  (s.freshness.Behind? && (s.clientSyncedAt < s.stateUpdatedAt))
}

function sometimesOverdue(s: CohortIntelState): bool
{
  (s.freshness.Overdue? && (s.clock > s.nextStateUpdateAt))
}

function canSetRecencyWindow(s: CohortIntelState, w: int): bool
{
  validWindowSec(w)
}

function setRecencyWindow(s: CohortIntelState, w: int): CohortIntelState
{
  s.(windowSec := w, provenBuyCents := 0, provenSellCents := 0, provenFlowCount := 0, botBuyCents := 0, botSellCents := 0, botFlowCount := 0)
}

lemma setRecencyWindow_ensures(s: CohortIntelState, w: int)
  ensures (inv(s) ==> canSetRecencyWindow(s, w) ==> alwaysClockAndFreshnessConsistent(setRecencyWindow(s, w)))
  ensures (inv(s) ==> canSetRecencyWindow(s, w) ==> alwaysFlowCountersNonNegative(setRecencyWindow(s, w)))
  ensures (inv(s) ==> canSetRecencyWindow(s, w) ==> stepCohortIsolation(s, "setRecencyWindow", setRecencyWindow(s, w)))
  ensures (inv(s) ==> canSetRecencyWindow(s, w) ==> stepSnapshotClockMonotonic(s, setRecencyWindow(s, w)))
{
}

function canRecordCohortFlow(s: CohortIntelState, flow: CohortFlowEvent, now: int): bool
{
  ((now >= s.clock) && validFlow(flow, s.windowSec, now))
}

function recordCohortFlow(s: CohortIntelState, flow: CohortFlowEvent, now: int): CohortIntelState
{
  s.(clock := now, provenBuyCents := (if (flow.isProven && flow.isBuy) then (s.provenBuyCents + flow.volumeCents) else s.provenBuyCents), provenSellCents := (if (flow.isProven && !(flow.isBuy)) then (s.provenSellCents + flow.volumeCents) else s.provenSellCents), provenFlowCount := (if flow.isProven then (s.provenFlowCount + 1) else s.provenFlowCount), botBuyCents := (if (!(flow.isProven) && flow.isBuy) then (s.botBuyCents + flow.volumeCents) else s.botBuyCents), botSellCents := (if (!(flow.isProven) && !(flow.isBuy)) then (s.botSellCents + flow.volumeCents) else s.botSellCents), botFlowCount := (if !(flow.isProven) then (s.botFlowCount + 1) else s.botFlowCount))
}

lemma recordCohortFlow_ensures(s: CohortIntelState, flow: CohortFlowEvent, now: int)
  ensures (inv(s) ==> canRecordCohortFlow(s, flow, now) ==> alwaysClockAndFreshnessConsistent(recordCohortFlow(s, flow, now)))
  ensures (inv(s) ==> canRecordCohortFlow(s, flow, now) ==> alwaysFlowCountersNonNegative(recordCohortFlow(s, flow, now)))
  ensures (inv(s) ==> canRecordCohortFlow(s, flow, now) ==> stepCohortIsolation(s, "recordCohortFlow", recordCohortFlow(s, flow, now)))
  ensures (inv(s) ==> canRecordCohortFlow(s, flow, now) ==> stepSnapshotClockMonotonic(s, recordCohortFlow(s, flow, now)))
{
}

function sometimesProvenFlow(s: CohortIntelState): bool
{
  ((s.provenFlowCount >= 1) && ((s.provenBuyCents > 0) || (s.provenSellCents > 0)))
}

function sometimesBotFlow(s: CohortIntelState): bool
{
  ((s.botFlowCount >= 1) && ((s.botBuyCents > 0) || (s.botSellCents > 0)))
}

function sometimesAllTimeWindow(s: CohortIntelState): bool
{
  ((s.windowSec == windowAllSec) && (s.provenFlowCount >= 1))
}

function enabled(current: CohortIntelState, event: Event): bool
{
  match event {
    case advanceSnapshot(i_event_newStateAt, i_event_newNextAt) =>
      canAdvanceSnapshot(current, i_event_newStateAt, i_event_newNextAt)
    case ackClientSync(i_event_syncedAt) =>
      canAckClientSync(current, i_event_syncedAt)
    case markOverdue(i_event_now) =>
      canMarkOverdue(current, i_event_now)
    case setRecencyWindow(i_event_w) =>
      canSetRecencyWindow(current, i_event_w)
    case recordCohortFlow(i_event_flow, i_event_now) =>
      canRecordCohortFlow(current, i_event_flow, i_event_now)
  }
}

function step(current: CohortIntelState, event: Event): CohortIntelState
  requires inv(current)
{
  match event {
    case advanceSnapshot(i_event_newStateAt, i_event_newNextAt) =>
      if canAdvanceSnapshot(current, i_event_newStateAt, i_event_newNextAt) then
        advanceSnapshot(current, i_event_newStateAt, i_event_newNextAt)
      else
        current
    case ackClientSync(i_event_syncedAt) =>
      if canAckClientSync(current, i_event_syncedAt) then
        ackClientSync(current, i_event_syncedAt)
      else
        current
    case markOverdue(i_event_now) =>
      if canMarkOverdue(current, i_event_now) then
        markOverdue(current, i_event_now)
      else
        current
    case setRecencyWindow(i_event_w) =>
      if canSetRecencyWindow(current, i_event_w) then
        setRecencyWindow(current, i_event_w)
      else
        current
    case recordCohortFlow(i_event_flow, i_event_now) =>
      if canRecordCohortFlow(current, i_event_flow, i_event_now) then
        recordCohortFlow(current, i_event_flow, i_event_now)
      else
        current
  }
}

lemma step_ensures(current: CohortIntelState, event: Event)
  requires inv(current)
  ensures inv(step(current, event))
{
  hide *;
  reveal step, inv;
  match event {
    case advanceSnapshot(i_newStateAt, i_newNextAt) => advanceSnapshot_ensures(current, i_newStateAt, i_newNextAt);
    case ackClientSync(i_syncedAt) => ackClientSync_ensures(current, i_syncedAt);
    case markOverdue(i_now) => markOverdue_ensures(current, i_now);
    case setRecencyWindow(i_w) => setRecencyWindow_ensures(current, i_w);
    case recordCohortFlow(i_flow, i_now) => recordCohortFlow_ensures(current, i_flow, i_now);
  }
}

function initialHolds(): CohortIntelState
{
  initial
}

lemma initialHolds_ensures()
  ensures inv(initialHolds())
{
}

const window24hSec: int := 86400

const window7dSec: int := 604800

const window30dSec: int := 2592000

const windowAllSec: int := 0

const minVolumeCents: int := 1

const maxVolumeCents: int := 100000000000

const initial: CohortIntelState := CohortIntelState(Current, 0, 0, 0, window24hSec, 0, 0, 0, 0, 0, 0, 0)

const provenBuyRecent: CohortFlowEvent := CohortFlowEvent(true, true, 250000, 99900)

const provenSellRecent: CohortFlowEvent := CohortFlowEvent(true, false, 150000, 99950)

const botBuyRecent: CohortFlowEvent := CohortFlowEvent(false, true, 80000, 99920)

const botSellRecent: CohortFlowEvent := CohortFlowEvent(false, false, 60000, 99960)

const provenBuyStale5d: CohortFlowEvent := CohortFlowEvent(true, true, 500000, 268000)

const provenBuyAncient: CohortFlowEvent := CohortFlowEvent(true, true, 300000, 100)

const futureTradeFlow: CohortFlowEvent := CohortFlowEvent(true, true, 100000, 9999999)

const negativeTsFlow: CohortFlowEvent := CohortFlowEvent(true, true, 100000, -10)

const zeroVolumeFlow: CohortFlowEvent := CohortFlowEvent(true, true, 0, 100)

const negativeVolumeFlow: CohortFlowEvent := CohortFlowEvent(false, true, -500, 100)

const hugeVolumeFlow: CohortFlowEvent := CohortFlowEvent(true, true, 100000000001, 100)
