// GENERATED from spec/cohortIntel/index.md. Drives the spec's transitions, laws and definitions for simulation.
module cohortIntel_run {
  import cohortIntel as M from "./cohortIntel"
  type Out = Nothing | Out_validWindowSec(bool) | Out_alwaysClockAndFreshnessConsistent(bool) | Out_alwaysFlowCountersNonNegative(bool) | Out_stepCohortIsolation(bool) | Out_stepSnapshotClockMonotonic(bool) | Out_canAdvanceSnapshot(bool) | Out_advanceSnapshot(M::CohortIntelState) | Out_canAckClientSync(bool) | Out_ackClientSync(M::CohortIntelState) | Out_canMarkOverdue(bool) | Out_markOverdue(M::CohortIntelState) | Out_sometimesBehind(bool) | Out_sometimesOverdue(bool) | Out_canSetRecencyWindow(bool) | Out_setRecencyWindow(M::CohortIntelState) | Out_canRecordCohortFlow(bool) | Out_recordCohortFlow(M::CohortIntelState) | Out_sometimesProvenFlow(bool) | Out_sometimesBotFlow(bool) | Out_sometimesAllTimeWindow(bool)
  var outcome: Out
  var state: M::CohortIntelState
  var prev: M::CohortIntelState
  var moved: bool
  var last: str
  var lawsHold: bool
  action init = all { state' = M::initial, prev' = M::initial, moved' = false, last' = "", lawsHold' = true, outcome' = Nothing }
  action advanceSnapshot = { nondet newStateAt = M::newStateAtValues.oneOf() nondet newNextAt = M::newNextAtValues.oneOf() all { M::canAdvanceSnapshot(state, newStateAt, newNextAt), state' = M::advanceSnapshot(state, newStateAt, newNextAt), prev' = state, moved' = true, last' = "advanceSnapshot", lawsHold' = lawsHold, outcome' = outcome } }
  action ackClientSync = { nondet syncedAt = M::syncedAtValues.oneOf() all { M::canAckClientSync(state, syncedAt), state' = M::ackClientSync(state, syncedAt), prev' = state, moved' = true, last' = "ackClientSync", lawsHold' = lawsHold, outcome' = outcome } }
  action markOverdue = { nondet now = M::nowValues.oneOf() all { M::canMarkOverdue(state, now), state' = M::markOverdue(state, now), prev' = state, moved' = true, last' = "markOverdue", lawsHold' = lawsHold, outcome' = outcome } }
  action setRecencyWindow = { nondet w = M::wValues.oneOf() all { M::canSetRecencyWindow(state, w), state' = M::setRecencyWindow(state, w), prev' = state, moved' = true, last' = "setRecencyWindow", lawsHold' = lawsHold, outcome' = outcome } }
  action recordCohortFlow = { nondet flow = M::flowValues.oneOf() nondet now = M::nowValues.oneOf() all { M::canRecordCohortFlow(state, flow, now), state' = M::recordCohortFlow(state, flow, now), prev' = state, moved' = true, last' = "recordCohortFlow", lawsHold' = lawsHold, outcome' = outcome } }
  action eval_validWindowSec = { nondet w = M::wValues.oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_validWindowSec(M::validWindowSec(w)) } }
  action eval_alwaysClockAndFreshnessConsistent = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_alwaysClockAndFreshnessConsistent(M::alwaysClockAndFreshnessConsistent(state)) }
  action eval_alwaysFlowCountersNonNegative = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_alwaysFlowCountersNonNegative(M::alwaysFlowCountersNonNegative(state)) }
  action eval_stepCohortIsolation = { nondet via = Set("advanceSnapshot", "ackClientSync", "markOverdue", "setRecencyWindow", "recordCohortFlow").oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_stepCohortIsolation(M::stepCohortIsolation(prev, via, state)) } }
  action eval_stepSnapshotClockMonotonic = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_stepSnapshotClockMonotonic(M::stepSnapshotClockMonotonic(prev, state)) }
  action eval_canAdvanceSnapshot = { nondet newStateAt = M::newStateAtValues.oneOf() nondet newNextAt = M::newNextAtValues.oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canAdvanceSnapshot(M::canAdvanceSnapshot(state, newStateAt, newNextAt)) } }
  action eval_advanceSnapshot = { nondet newStateAt = M::newStateAtValues.oneOf() nondet newNextAt = M::newNextAtValues.oneOf() all { M::canAdvanceSnapshot(state, newStateAt, newNextAt), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_advanceSnapshot(M::advanceSnapshot(state, newStateAt, newNextAt)) } }
  action eval_canAckClientSync = { nondet syncedAt = M::syncedAtValues.oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canAckClientSync(M::canAckClientSync(state, syncedAt)) } }
  action eval_ackClientSync = { nondet syncedAt = M::syncedAtValues.oneOf() all { M::canAckClientSync(state, syncedAt), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_ackClientSync(M::ackClientSync(state, syncedAt)) } }
  action eval_canMarkOverdue = { nondet now = M::nowValues.oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canMarkOverdue(M::canMarkOverdue(state, now)) } }
  action eval_markOverdue = { nondet now = M::nowValues.oneOf() all { M::canMarkOverdue(state, now), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_markOverdue(M::markOverdue(state, now)) } }
  action eval_sometimesBehind = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_sometimesBehind(M::sometimesBehind(state)) }
  action eval_sometimesOverdue = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_sometimesOverdue(M::sometimesOverdue(state)) }
  action eval_canSetRecencyWindow = { nondet w = M::wValues.oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canSetRecencyWindow(M::canSetRecencyWindow(state, w)) } }
  action eval_setRecencyWindow = { nondet w = M::wValues.oneOf() all { M::canSetRecencyWindow(state, w), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_setRecencyWindow(M::setRecencyWindow(state, w)) } }
  action eval_canRecordCohortFlow = { nondet flow = M::flowValues.oneOf() nondet now = M::nowValues.oneOf() all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canRecordCohortFlow(M::canRecordCohortFlow(state, flow, now)) } }
  action eval_recordCohortFlow = { nondet flow = M::flowValues.oneOf() nondet now = M::nowValues.oneOf() all { M::canRecordCohortFlow(state, flow, now), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_recordCohortFlow(M::recordCohortFlow(state, flow, now)) } }
  action eval_sometimesProvenFlow = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_sometimesProvenFlow(M::sometimesProvenFlow(state)) }
  action eval_sometimesBotFlow = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_sometimesBotFlow(M::sometimesBotFlow(state)) }
  action eval_sometimesAllTimeWindow = all { state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_sometimesAllTimeWindow(M::sometimesAllTimeWindow(state)) }
  action step = any { advanceSnapshot, ackClientSync, markOverdue, setRecencyWindow, recordCohortFlow }
  action probe = any { any { advanceSnapshot, ackClientSync, markOverdue, setRecencyWindow, recordCohortFlow }, any { eval_validWindowSec, eval_alwaysClockAndFreshnessConsistent, eval_alwaysFlowCountersNonNegative, eval_stepCohortIsolation, eval_stepSnapshotClockMonotonic, eval_canAdvanceSnapshot, eval_advanceSnapshot, eval_canAckClientSync, eval_ackClientSync, eval_canMarkOverdue, eval_markOverdue, eval_sometimesBehind, eval_sometimesOverdue, eval_canSetRecencyWindow, eval_setRecencyWindow, eval_canRecordCohortFlow, eval_recordCohortFlow, eval_sometimesProvenFlow, eval_sometimesBotFlow, eval_sometimesAllTimeWindow } }
  val inv = and { lawsHold, M::alwaysClockAndFreshnessConsistent(state), M::alwaysFlowCountersNonNegative(state), (not(moved) or M::stepCohortIsolation(prev, last, state)), (not(moved) or M::stepSnapshotClockMonotonic(prev, state)), true }
  val never_sometimesBehind = inv and not(M::sometimesBehind(state))
  val never_sometimesOverdue = inv and not(M::sometimesOverdue(state))
  val never_sometimesProvenFlow = inv and not(M::sometimesProvenFlow(state))
  val never_sometimesBotFlow = inv and not(M::sometimesBotFlow(state))
  val never_sometimesAllTimeWindow = inv and not(M::sometimesAllTimeWindow(state))
  val never_allows_canAdvanceSnapshot = inv and not(Set("advanceSnapshot").contains(last)) and match outcome { | Out_canAdvanceSnapshot(r) => not(r) | _ => true }
  val never_refuses_canAdvanceSnapshot = inv and match outcome { | Out_canAdvanceSnapshot(r) => r | _ => true }
  val never_allows_canAckClientSync = inv and not(Set("ackClientSync").contains(last)) and match outcome { | Out_canAckClientSync(r) => not(r) | _ => true }
  val never_refuses_canAckClientSync = inv and match outcome { | Out_canAckClientSync(r) => r | _ => true }
  val never_allows_canMarkOverdue = inv and not(Set("markOverdue").contains(last)) and match outcome { | Out_canMarkOverdue(r) => not(r) | _ => true }
  val never_refuses_canMarkOverdue = inv and match outcome { | Out_canMarkOverdue(r) => r | _ => true }
  val never_allows_canSetRecencyWindow = inv and not(Set("setRecencyWindow").contains(last)) and match outcome { | Out_canSetRecencyWindow(r) => not(r) | _ => true }
  val never_refuses_canSetRecencyWindow = inv and match outcome { | Out_canSetRecencyWindow(r) => r | _ => true }
  val never_allows_canRecordCohortFlow = inv and not(Set("recordCohortFlow").contains(last)) and match outcome { | Out_canRecordCohortFlow(r) => not(r) | _ => true }
  val never_refuses_canRecordCohortFlow = inv and match outcome { | Out_canRecordCohortFlow(r) => r | _ => true }
  action eval_canAdvanceSnapshot__0 = { nondet newStateAt = M::newStateAtValues.oneOf() nondet newNextAt = M::newNextAtValues.oneOf() all { M::canAdvanceSnapshot(state, newStateAt, newNextAt), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canAdvanceSnapshot(M::canAdvanceSnapshot(state, newStateAt, newNextAt)) } }
  action eval_canAdvanceSnapshot__1 = any { step, eval_canAdvanceSnapshot__0 }
  action eval_canAckClientSync__0 = { nondet syncedAt = M::syncedAtValues.oneOf() all { M::canAckClientSync(state, syncedAt), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canAckClientSync(M::canAckClientSync(state, syncedAt)) } }
  action eval_canAckClientSync__1 = any { step, eval_canAckClientSync__0 }
  action eval_canMarkOverdue__0 = { nondet now = M::nowValues.oneOf() all { M::canMarkOverdue(state, now), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canMarkOverdue(M::canMarkOverdue(state, now)) } }
  action eval_canMarkOverdue__1 = any { step, eval_canMarkOverdue__0 }
  action eval_canSetRecencyWindow__0 = { nondet w = M::wValues.oneOf() all { M::canSetRecencyWindow(state, w), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canSetRecencyWindow(M::canSetRecencyWindow(state, w)) } }
  action eval_canSetRecencyWindow__1 = any { step, eval_canSetRecencyWindow__0 }
  action eval_canRecordCohortFlow__0 = { nondet flow = M::flowValues.oneOf() nondet now = M::nowValues.oneOf() all { M::canRecordCohortFlow(state, flow, now), state' = state, prev' = prev, moved' = moved, last' = last, lawsHold' = lawsHold, outcome' = Out_canRecordCohortFlow(M::canRecordCohortFlow(state, flow, now)) } }
  action eval_canRecordCohortFlow__1 = any { step, eval_canRecordCohortFlow__0 }
}
