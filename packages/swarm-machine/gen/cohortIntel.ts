// GENERATED from spec/cohortIntel/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
//@ backend dafny
import type { Checked } from "./_machine.ts";

/** Domain / Freshness status, flow event, and cohort state records (spec/cohortIntel/index.md) */
export type FreshnessStatus = "Current" | "Behind" | "Overdue";
/** Domain / Freshness status, flow event, and cohort state records (spec/cohortIntel/index.md) */
export interface CohortFlowEvent { isProven: boolean; isBuy: boolean; volumeCents: number; tradeTs: number }
/** Domain / Freshness status, flow event, and cohort state records (spec/cohortIntel/index.md) */
export interface CohortIntelState { freshness: FreshnessStatus; stateUpdatedAt: number; nextStateUpdateAt: number; clientSyncedAt: number; windowSec: number; clock: number; provenBuyCents: number; provenSellCents: number; provenFlowCount: number; botBuyCents: number; botSellCents: number; botFlowCount: number }
/** Domain / Window and cohort flow validation predicates (spec/cohortIntel/index.md) */
export type ValidWindowSec = Checked<"cohortIntel.validWindowSec", number>;

/** One variant per transition in the spec. */
export type Event =
  | { type: "advanceSnapshot"; newStateAt: number; newNextAt: number }
  | { type: "ackClientSync"; syncedAt: number }
  | { type: "markOverdue"; now: number }
  | { type: "setRecencyWindow"; w: number }
  | { type: "recordCohortFlow"; flow: CohortFlowEvent; now: number };

/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) */
export const window24hSec: number = 86400;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) */
export const window7dSec: number = 604800;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) */
export const window30dSec: number = 2592000;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) */
export const windowAllSec: number = 0;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) */
export const minVolumeCents: number = 1;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) */
export const maxVolumeCents: number = 100000000000;
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Cohort intelligence starts Current at epoch zero in the 24h window (spec/cohortIntel/index.md) */
export const initial: CohortIntelState = { freshness: "Current", stateUpdatedAt: 0, nextStateUpdateAt: 0, clientSyncedAt: 0, windowSec: window24hSec, clock: 0, provenBuyCents: 0, provenSellCents: 0, provenFlowCount: 0, botBuyCents: 0, botSellCents: 0, botFlowCount: 0 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const provenBuyRecent: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 250000, tradeTs: 99900 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const provenSellRecent: CohortFlowEvent = { isProven: true, isBuy: false, volumeCents: 150000, tradeTs: 99950 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const botBuyRecent: CohortFlowEvent = { isProven: false, isBuy: true, volumeCents: 80000, tradeTs: 99920 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const botSellRecent: CohortFlowEvent = { isProven: false, isBuy: false, volumeCents: 60000, tradeTs: 99960 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const provenBuyStale5d: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 500000, tradeTs: 268000 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const provenBuyAncient: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 300000, tradeTs: 100 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const futureTradeFlow: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 100000, tradeTs: 9999999 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const negativeTsFlow: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 100000, tradeTs: -10 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const zeroVolumeFlow: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 0, tradeTs: 100 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const negativeVolumeFlow: CohortFlowEvent = { isProven: false, isBuy: true, volumeCents: -500, tradeTs: 100 };
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) */
export const hugeVolumeFlow: CohortFlowEvent = { isProven: true, isBuy: true, volumeCents: 100000000001, tradeTs: 100 };

/** Every `always` rule at once. Holds initially and after every transition. @throws {never} */
//@ pure
export function inv(current: CohortIntelState): boolean {
  return alwaysClockAndFreshnessConsistent(current) && alwaysFlowCountersNonNegative(current);
}

/** Domain / Window and cohort flow validation predicates (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function validWindowSec(w: number): w is ValidWindowSec {
  return w === window24hSec || w === window7dSec || w === window30dSec || w === windowAllSec;
}

/** Domain / Window and cohort flow validation predicates (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function validFlow(f: CohortFlowEvent, w: number, now: number): boolean {
  return f.volumeCents >= minVolumeCents && f.volumeCents <= maxVolumeCents && f.tradeTs >= 0 && f.tradeTs <= now && (w === windowAllSec || exact_cohortIntel(now - f.tradeTs) <= w);
}

/** Domain / Inductive safety invariants (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function alwaysClockAndFreshnessConsistent(s: CohortIntelState): boolean {
  return s.nextStateUpdateAt >= s.stateUpdatedAt && s.clientSyncedAt >= 0 && s.clientSyncedAt <= s.stateUpdatedAt && s.clock >= s.stateUpdatedAt && validWindowSec(s.windowSec) && (!(s.clientSyncedAt < s.stateUpdatedAt) || s.freshness !== "Current") && (!(s.freshness === "Overdue") || s.clock > s.nextStateUpdateAt);
}

/** Domain / Inductive safety invariants (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function alwaysFlowCountersNonNegative(s: CohortIntelState): boolean {
  return s.provenBuyCents >= 0 && s.provenSellCents >= 0 && s.provenFlowCount >= 0 && s.botBuyCents >= 0 && s.botSellCents >= 0 && s.botFlowCount >= 0 && (!(s.provenFlowCount === 0) || (s.provenBuyCents === 0 && s.provenSellCents === 0)) && (!(s.botFlowCount === 0) || (s.botBuyCents === 0 && s.botSellCents === 0));
}

/** Domain / Cohort isolation and monotonic snapshot clock step laws (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function stepCohortIsolation(before: CohortIntelState, via: string, after: CohortIntelState): boolean {
  return (!(via === "recordCohortFlow" && after.provenFlowCount > before.provenFlowCount) || (after.botBuyCents === before.botBuyCents && after.botSellCents === before.botSellCents && after.botFlowCount === before.botFlowCount)) && (!(via === "recordCohortFlow" && after.botFlowCount > before.botFlowCount) || (after.provenBuyCents === before.provenBuyCents && after.provenSellCents === before.provenSellCents && after.provenFlowCount === before.provenFlowCount)) && (!(via === "recordCohortFlow") || (exact_cohortIntel(exact_cohortIntel(exact_cohortIntel(exact_cohortIntel(after.provenBuyCents - before.provenBuyCents) + exact_cohortIntel(after.provenSellCents - before.provenSellCents)) + exact_cohortIntel(after.botBuyCents - before.botBuyCents)) + exact_cohortIntel(after.botSellCents - before.botSellCents)) >= minVolumeCents && exact_cohortIntel(exact_cohortIntel(exact_cohortIntel(exact_cohortIntel(after.provenBuyCents - before.provenBuyCents) + exact_cohortIntel(after.provenSellCents - before.provenSellCents)) + exact_cohortIntel(after.botBuyCents - before.botBuyCents)) + exact_cohortIntel(after.botSellCents - before.botSellCents)) <= maxVolumeCents));
}

/** Domain / Cohort isolation and monotonic snapshot clock step laws (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function stepSnapshotClockMonotonic(before: CohortIntelState, after: CohortIntelState): boolean {
  return after.stateUpdatedAt >= before.stateUpdatedAt && after.clock >= before.clock && after.clientSyncedAt >= before.clientSyncedAt;
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Advancing a snapshot moves stateUpdatedAt and clock forward and marks Behind when client lags (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function canAdvanceSnapshot(s: CohortIntelState, newStateAt: number, newNextAt: number): boolean {
  return newNextAt >= newStateAt && newStateAt >= s.clock;
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Advancing a snapshot moves stateUpdatedAt and clock forward and marks Behind when client lags (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function advanceSnapshot(s: CohortIntelState, newStateAt: number, newNextAt: number): CohortIntelState {
  //@ ensures (inv(s) && canAdvanceSnapshot(s, newStateAt, newNextAt)) ==> alwaysClockAndFreshnessConsistent(\result)
  //@ ensures (inv(s) && canAdvanceSnapshot(s, newStateAt, newNextAt)) ==> alwaysFlowCountersNonNegative(\result)
  //@ ensures (inv(s) && canAdvanceSnapshot(s, newStateAt, newNextAt)) ==> stepCohortIsolation(s, "advanceSnapshot", \result)
  //@ ensures (inv(s) && canAdvanceSnapshot(s, newStateAt, newNextAt)) ==> stepSnapshotClockMonotonic(s, \result)
  return { ...s, stateUpdatedAt: newStateAt, nextStateUpdateAt: newNextAt, clock: newStateAt, freshness: s.clientSyncedAt < newStateAt ? "Behind" : "Current" };
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Acknowledging client sync catches up to stateUpdatedAt and sets Current or Overdue (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function canAckClientSync(s: CohortIntelState, syncedAt: number): boolean {
  return syncedAt === s.stateUpdatedAt;
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Acknowledging client sync catches up to stateUpdatedAt and sets Current or Overdue (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function ackClientSync(s: CohortIntelState, syncedAt: number): CohortIntelState {
  //@ ensures (inv(s) && canAckClientSync(s, syncedAt)) ==> alwaysClockAndFreshnessConsistent(\result)
  //@ ensures (inv(s) && canAckClientSync(s, syncedAt)) ==> alwaysFlowCountersNonNegative(\result)
  //@ ensures (inv(s) && canAckClientSync(s, syncedAt)) ==> stepCohortIsolation(s, "ackClientSync", \result)
  //@ ensures (inv(s) && canAckClientSync(s, syncedAt)) ==> stepSnapshotClockMonotonic(s, \result)
  return { ...s, clientSyncedAt: syncedAt, freshness: s.clock > s.nextStateUpdateAt ? "Overdue" : "Current" };
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Marking overdue requires the logical clock to move past nextStateUpdateAt (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function canMarkOverdue(s: CohortIntelState, now: number): boolean {
  return now > s.nextStateUpdateAt && now >= s.clock;
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Marking overdue requires the logical clock to move past nextStateUpdateAt (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function markOverdue(s: CohortIntelState, now: number): CohortIntelState {
  //@ ensures (inv(s) && canMarkOverdue(s, now)) ==> alwaysClockAndFreshnessConsistent(\result)
  //@ ensures (inv(s) && canMarkOverdue(s, now)) ==> alwaysFlowCountersNonNegative(\result)
  //@ ensures (inv(s) && canMarkOverdue(s, now)) ==> stepCohortIsolation(s, "markOverdue", \result)
  //@ ensures (inv(s) && canMarkOverdue(s, now)) ==> stepSnapshotClockMonotonic(s, \result)
  return { ...s, clock: now, freshness: "Overdue" };
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Behind and Overdue freshness states are both reachable (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function sometimesBehind(s: CohortIntelState): boolean {
  return s.freshness === "Behind" && s.clientSyncedAt < s.stateUpdatedAt;
}

/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Behind and Overdue freshness states are both reachable (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function sometimesOverdue(s: CohortIntelState): boolean {
  return s.freshness === "Overdue" && s.clock > s.nextStateUpdateAt;
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Switching the entry recency window requires a valid window and resets all six flow counters (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function canSetRecencyWindow(s: CohortIntelState, w: number): boolean {
  return validWindowSec(w);
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Switching the entry recency window requires a valid window and resets all six flow counters (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function setRecencyWindow(s: CohortIntelState, w: number): CohortIntelState {
  //@ ensures (inv(s) && canSetRecencyWindow(s, w)) ==> alwaysClockAndFreshnessConsistent(\result)
  //@ ensures (inv(s) && canSetRecencyWindow(s, w)) ==> alwaysFlowCountersNonNegative(\result)
  //@ ensures (inv(s) && canSetRecencyWindow(s, w)) ==> stepCohortIsolation(s, "setRecencyWindow", \result)
  //@ ensures (inv(s) && canSetRecencyWindow(s, w)) ==> stepSnapshotClockMonotonic(s, \result)
  return { ...s, windowSec: w, provenBuyCents: 0, provenSellCents: 0, provenFlowCount: 0, botBuyCents: 0, botSellCents: 0, botFlowCount: 0 };
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Recording a cohort flow enforces monotonic clock, valid flow bounds, and strict cohort isolation (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function canRecordCohortFlow(s: CohortIntelState, flow: CohortFlowEvent, now: number): boolean {
  return now >= s.clock && validFlow(flow, s.windowSec, now);
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Recording a cohort flow enforces monotonic clock, valid flow bounds, and strict cohort isolation (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function recordCohortFlow(s: CohortIntelState, flow: CohortFlowEvent, now: number): CohortIntelState {
  //@ ensures (inv(s) && canRecordCohortFlow(s, flow, now)) ==> alwaysClockAndFreshnessConsistent(\result)
  //@ ensures (inv(s) && canRecordCohortFlow(s, flow, now)) ==> alwaysFlowCountersNonNegative(\result)
  //@ ensures (inv(s) && canRecordCohortFlow(s, flow, now)) ==> stepCohortIsolation(s, "recordCohortFlow", \result)
  //@ ensures (inv(s) && canRecordCohortFlow(s, flow, now)) ==> stepSnapshotClockMonotonic(s, \result)
  return { ...s, clock: now, provenBuyCents: flow.isProven && flow.isBuy ? exact_cohortIntel(s.provenBuyCents + flow.volumeCents) : s.provenBuyCents, provenSellCents: flow.isProven && !flow.isBuy ? exact_cohortIntel(s.provenSellCents + flow.volumeCents) : s.provenSellCents, provenFlowCount: flow.isProven ? exact_cohortIntel(s.provenFlowCount + 1) : s.provenFlowCount, botBuyCents: !flow.isProven && flow.isBuy ? exact_cohortIntel(s.botBuyCents + flow.volumeCents) : s.botBuyCents, botSellCents: !flow.isProven && !flow.isBuy ? exact_cohortIntel(s.botSellCents + flow.volumeCents) : s.botSellCents, botFlowCount: !flow.isProven ? exact_cohortIntel(s.botFlowCount + 1) : s.botFlowCount };
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Proven flows, bot flows, and all-time recency window aggregation are reachable (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function sometimesProvenFlow(s: CohortIntelState): boolean {
  return s.provenFlowCount >= 1 && (s.provenBuyCents > 0 || s.provenSellCents > 0);
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Proven flows, bot flows, and all-time recency window aggregation are reachable (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function sometimesBotFlow(s: CohortIntelState): boolean {
  return s.botFlowCount >= 1 && (s.botBuyCents > 0 || s.botSellCents > 0);
}

/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Proven flows, bot flows, and all-time recency window aggregation are reachable (spec/cohortIntel/index.md) @throws {never} */
//@ pure
export function sometimesAllTimeWindow(s: CohortIntelState): boolean {
  return s.windowSec === windowAllSec && s.provenFlowCount >= 1;
}

/** Do the rules allow this event in this state? @throws {never} */
//@ pure
export function enabled(current: CohortIntelState, event: Event): boolean {
  if (event.type === "advanceSnapshot") return canAdvanceSnapshot(current, event.newStateAt, event.newNextAt);
  if (event.type === "ackClientSync") return canAckClientSync(current, event.syncedAt);
  if (event.type === "markOverdue") return canMarkOverdue(current, event.now);
  if (event.type === "setRecencyWindow") return canSetRecencyWindow(current, event.w);
  if (event.type === "recordCohortFlow") return canRecordCohortFlow(current, event.flow, event.now);
  return false;
}

/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} */
//@ pure
export function step(current: CohortIntelState, event: Event): CohortIntelState {
  //@ requires inv(current)
  //@ ensures inv(\result)
  if (event.type === "advanceSnapshot") return canAdvanceSnapshot(current, event.newStateAt, event.newNextAt) ? advanceSnapshot(current, event.newStateAt, event.newNextAt) : current;
  if (event.type === "ackClientSync") return canAckClientSync(current, event.syncedAt) ? ackClientSync(current, event.syncedAt) : current;
  if (event.type === "markOverdue") return canMarkOverdue(current, event.now) ? markOverdue(current, event.now) : current;
  if (event.type === "setRecencyWindow") return canSetRecencyWindow(current, event.w) ? setRecencyWindow(current, event.w) : current;
  if (event.type === "recordCohortFlow") return canRecordCohortFlow(current, event.flow, event.now) ? recordCohortFlow(current, event.flow, event.now) : current;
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
    const parse_CohortFlowEvent = (v: unknown): CohortFlowEvent | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; const f0_r0 = Object.hasOwn(o0, "isProven") ? o0["isProven"] : undefined; const f0_v0 = typeof f0_r0 === "boolean" ? f0_r0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "isBuy") ? o0["isBuy"] : undefined; const f0_v1 = typeof f0_r1 === "boolean" ? f0_r1 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "volumeCents") ? o0["volumeCents"] : undefined; const f0_v2 = typeof f0_r2 === "number" && Number.isSafeInteger(f0_r2) ? f0_r2 + 0 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "tradeTs") ? o0["tradeTs"] : undefined; const f0_v3 = typeof f0_r3 === "number" && Number.isSafeInteger(f0_r3) ? f0_r3 + 0 : undefined; if (f0_v3 === undefined) return undefined; return { isProven: f0_v0, isBuy: f0_v1, volumeCents: f0_v2, tradeTs: f0_v3 }; };
    if (type === "advanceSnapshot") { const r0 = Object.hasOwn(raw, "newStateAt") ? raw["newStateAt"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "newNextAt") ? raw["newNextAt"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; return { type: "advanceSnapshot", newStateAt: p0, newNextAt: p1 }; }
    if (type === "ackClientSync") { const r0 = Object.hasOwn(raw, "syncedAt") ? raw["syncedAt"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; return { type: "ackClientSync", syncedAt: p0 }; }
    if (type === "markOverdue") { const r0 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; return { type: "markOverdue", now: p0 }; }
    if (type === "setRecencyWindow") { const r0 = Object.hasOwn(raw, "w") ? raw["w"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; return { type: "setRecencyWindow", w: p0 }; }
    if (type === "recordCohortFlow") { const r0 = Object.hasOwn(raw, "flow") ? raw["flow"] : undefined; const p0 = parse_CohortFlowEvent(r0); if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; return { type: "recordCohortFlow", flow: p0, now: p1 }; }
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
export function parseState(x: unknown): CohortIntelState | undefined {
  try {
    const parse_CohortIntelState = (v: unknown): CohortIntelState | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; if (Object.keys(o0).length !== 12) return undefined; const f0_r0 = Object.hasOwn(o0, "freshness") ? o0["freshness"] : undefined; const f0_v0 = (f0_r0 === "Current" || f0_r0 === "Behind" || f0_r0 === "Overdue") ? f0_r0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "stateUpdatedAt") ? o0["stateUpdatedAt"] : undefined; const f0_v1 = typeof f0_r1 === "number" && Number.isSafeInteger(f0_r1) ? f0_r1 + 0 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "nextStateUpdateAt") ? o0["nextStateUpdateAt"] : undefined; const f0_v2 = typeof f0_r2 === "number" && Number.isSafeInteger(f0_r2) ? f0_r2 + 0 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "clientSyncedAt") ? o0["clientSyncedAt"] : undefined; const f0_v3 = typeof f0_r3 === "number" && Number.isSafeInteger(f0_r3) ? f0_r3 + 0 : undefined; if (f0_v3 === undefined) return undefined; const f0_r4 = Object.hasOwn(o0, "windowSec") ? o0["windowSec"] : undefined; const f0_v4 = typeof f0_r4 === "number" && Number.isSafeInteger(f0_r4) ? f0_r4 + 0 : undefined; if (f0_v4 === undefined) return undefined; const f0_r5 = Object.hasOwn(o0, "clock") ? o0["clock"] : undefined; const f0_v5 = typeof f0_r5 === "number" && Number.isSafeInteger(f0_r5) ? f0_r5 + 0 : undefined; if (f0_v5 === undefined) return undefined; const f0_r6 = Object.hasOwn(o0, "provenBuyCents") ? o0["provenBuyCents"] : undefined; const f0_v6 = typeof f0_r6 === "number" && Number.isSafeInteger(f0_r6) ? f0_r6 + 0 : undefined; if (f0_v6 === undefined) return undefined; const f0_r7 = Object.hasOwn(o0, "provenSellCents") ? o0["provenSellCents"] : undefined; const f0_v7 = typeof f0_r7 === "number" && Number.isSafeInteger(f0_r7) ? f0_r7 + 0 : undefined; if (f0_v7 === undefined) return undefined; const f0_r8 = Object.hasOwn(o0, "provenFlowCount") ? o0["provenFlowCount"] : undefined; const f0_v8 = typeof f0_r8 === "number" && Number.isSafeInteger(f0_r8) ? f0_r8 + 0 : undefined; if (f0_v8 === undefined) return undefined; const f0_r9 = Object.hasOwn(o0, "botBuyCents") ? o0["botBuyCents"] : undefined; const f0_v9 = typeof f0_r9 === "number" && Number.isSafeInteger(f0_r9) ? f0_r9 + 0 : undefined; if (f0_v9 === undefined) return undefined; const f0_r10 = Object.hasOwn(o0, "botSellCents") ? o0["botSellCents"] : undefined; const f0_v10 = typeof f0_r10 === "number" && Number.isSafeInteger(f0_r10) ? f0_r10 + 0 : undefined; if (f0_v10 === undefined) return undefined; const f0_r11 = Object.hasOwn(o0, "botFlowCount") ? o0["botFlowCount"] : undefined; const f0_v11 = typeof f0_r11 === "number" && Number.isSafeInteger(f0_r11) ? f0_r11 + 0 : undefined; if (f0_v11 === undefined) return undefined; return { freshness: f0_v0, stateUpdatedAt: f0_v1, nextStateUpdateAt: f0_v2, clientSyncedAt: f0_v3, windowSec: f0_v4, clock: f0_v5, provenBuyCents: f0_v6, provenSellCents: f0_v7, provenFlowCount: f0_v8, botBuyCents: f0_v9, botSellCents: f0_v10, botFlowCount: f0_v11 }; };
    const parsed: CohortIntelState | undefined = parse_CohortIntelState(x);
    return parsed !== undefined && inv(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Proof obligation: the initial state satisfies every `always` rule. */
export function initialHolds(): CohortIntelState {
  //@ ensures inv(\result)
  return initial;
}

/** An integer result, which must be exact: past 2^53 a number is rounded, where Quint's and the proof's integers are not. */
export function exact_cohortIntel(n: number): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`an integer result is ${n}, beyond 2^53, where TypeScript cannot hold it exactly`);
  return n === 0 ? 0 : n;
}
