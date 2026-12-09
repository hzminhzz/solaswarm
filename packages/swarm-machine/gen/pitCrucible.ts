// GENERATED from spec/pitCrucible/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
//@ backend dafny

/** Domain / Crucible phase, cohort, horizon status, and state records (spec/pitCrucible/index.md) */
export type CruciblePhase = "Pending" | "Open" | "Complete";
/** Domain / Crucible phase, cohort, horizon status, and state records (spec/pitCrucible/index.md) */
export type CrucibleCohort = "None" | "ActiveVerified" | "PartialOffDex";
/** Domain / Crucible phase, cohort, horizon status, and state records (spec/pitCrucible/index.md) */
export type HorizonStatus = "HPending" | "HQuoted" | "HUnroutable" | "HMissed";
/** Domain / Crucible phase, cohort, horizon status, and state records (spec/pitCrucible/index.md) */
export interface PitCrucibleState { phase: CruciblePhase; cohort: CrucibleCohort; signalTs: number; t0RecordedAt: number; t0EntryOutRaw: string; t0RtImpactBps: number; h15mStatus: HorizonStatus; h15mTs: number; h15mExitUsdcRaw: number; h15mNetReturnBps: number; h4hStatus: HorizonStatus; h4hTs: number; h4hExitUsdcRaw: number; h4hNetReturnBps: number; h24hStatus: HorizonStatus; h24hTs: number; h24hExitUsdcRaw: number; h24hNetReturnBps: number; clock: number }

/** One variant per transition in the spec. */
export type Event =
  | { type: "openObservation"; cohort: CrucibleCohort; signalTs: number; now: number; entryOutRaw: string; t0RtImpactBps: number }
  | { type: "resolveHorizon15m"; now: number; status: HorizonStatus; exitUsdcRaw: number }
  | { type: "resolveHorizon4h"; now: number; status: HorizonStatus; exitUsdcRaw: number }
  | { type: "resolveHorizon24h"; now: number; status: HorizonStatus; exitUsdcRaw: number };

/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const notionalUsdcRaw: number = 2000000000;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const bpsDivisor: number = 200000;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const maxExitUsdcRaw: number = 2000000000000;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const h15mMinLag: number = 900;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const h15mMaxLag: number = 3600;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const h4hMinLag: number = 14400;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const h4hMaxLag: number = 21600;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const h24hMinLag: number = 86400;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) */
export const h24hMaxLag: number = 100800;
/** Story: Point-in-Time Observation Opening with Zero Backdating / A new PIT crucible observation starts cleanly in Pending (spec/pitCrucible/index.md) */
export const initial: PitCrucibleState = { phase: "Pending", cohort: "None", signalTs: 0, t0RecordedAt: 0, t0EntryOutRaw: "", t0RtImpactBps: 0, h15mStatus: "HPending", h15mTs: 0, h15mExitUsdcRaw: 0, h15mNetReturnBps: 0, h4hStatus: "HPending", h4hTs: 0, h4hExitUsdcRaw: 0, h4hNetReturnBps: 0, h24hStatus: "HPending", h24hTs: 0, h24hExitUsdcRaw: 0, h24hNetReturnBps: 0, clock: 0 };

/** Every `always` rule at once. Holds initially and after every transition. @throws {never} */
//@ pure
export function inv(current: PitCrucibleState): boolean {
  return alwaysValidCohort(current) && alwaysZeroBackdating(current) && alwaysHorizonOrderAndBounds(current) && alwaysNetReturnExact(current) && alwaysCompleteHas24h(current);
}

/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function computeNetReturnBps(exitUsdcRaw: number): number {
  return quotient_pitCrucible(exact_pitCrucible(exitUsdcRaw - notionalUsdcRaw), bpsDivisor);
}

/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function validHorizonResolution(t0: number, minLag: number, maxLag: number, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean {
  return now < t0 ? false : (status === "HQuoted" && exact_pitCrucible(now - t0) >= minLag && exact_pitCrucible(now - t0) <= maxLag && exitUsdcRaw > 0 && exitUsdcRaw <= maxExitUsdcRaw) || (status === "HUnroutable" && exact_pitCrucible(now - t0) >= minLag && exact_pitCrucible(now - t0) <= maxLag && exitUsdcRaw === 0) || (status === "HMissed" && exact_pitCrucible(now - t0) > maxLag && exitUsdcRaw === 0);
}

/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function validRecordedHorizon(t0: number, minLag: number, maxLag: number, status: HorizonStatus, ts: number, exitUsdcRaw: number, clock: number): boolean {
  return status === "HPending" ? ts === 0 && exitUsdcRaw === 0 : ts <= clock && validHorizonResolution(t0, minLag, maxLag, ts, status, exitUsdcRaw);
}

/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function validHorizonNetReturn(status: HorizonStatus, exitUsdcRaw: number, netReturnBps: number): boolean {
  return status === "HQuoted" ? netReturnBps === computeNetReturnBps(exitUsdcRaw) : (status === "HUnroutable" ? netReturnBps === -10000 : netReturnBps === 0);
}

/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function alwaysValidCohort(s: PitCrucibleState): boolean {
  return (!(s.phase === "Pending") || (s.cohort === "None" && s.signalTs === 0 && s.t0RecordedAt === 0 && s.t0EntryOutRaw === "" && s.t0RtImpactBps === 0 && s.h15mStatus === "HPending" && s.h4hStatus === "HPending" && s.h24hStatus === "HPending" && s.clock === 0)) && (!(s.phase !== "Pending") || ((s.cohort === "ActiveVerified" || s.cohort === "PartialOffDex") && s.t0EntryOutRaw !== "" && s.t0RtImpactBps >= 0 && s.t0RtImpactBps <= 10000));
}

/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function alwaysZeroBackdating(s: PitCrucibleState): boolean {
  return s.clock >= 0 && (!(s.phase !== "Pending") || (s.signalTs > 0 && s.t0RecordedAt >= s.signalTs && s.clock >= s.t0RecordedAt)) && (!(s.phase === "Open" && s.h15mStatus === "HPending" && s.h4hStatus === "HPending") || s.clock === s.t0RecordedAt);
}

/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function alwaysHorizonOrderAndBounds(s: PitCrucibleState): boolean {
  return validRecordedHorizon(s.t0RecordedAt, h15mMinLag, h15mMaxLag, s.h15mStatus, s.h15mTs, s.h15mExitUsdcRaw, s.clock) && validRecordedHorizon(s.t0RecordedAt, h4hMinLag, h4hMaxLag, s.h4hStatus, s.h4hTs, s.h4hExitUsdcRaw, s.clock) && validRecordedHorizon(s.t0RecordedAt, h24hMinLag, h24hMaxLag, s.h24hStatus, s.h24hTs, s.h24hExitUsdcRaw, s.clock) && (!(s.h15mStatus !== "HPending" && s.h4hStatus !== "HPending") || s.h15mTs <= s.h4hTs) && (!(s.h15mStatus !== "HPending" && s.h24hStatus !== "HPending") || s.h15mTs <= s.h24hTs) && (!(s.h4hStatus !== "HPending" && s.h24hStatus !== "HPending") || s.h4hTs <= s.h24hTs);
}

/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function alwaysNetReturnExact(s: PitCrucibleState): boolean {
  return validHorizonNetReturn(s.h15mStatus, s.h15mExitUsdcRaw, s.h15mNetReturnBps) && validHorizonNetReturn(s.h4hStatus, s.h4hExitUsdcRaw, s.h4hNetReturnBps) && validHorizonNetReturn(s.h24hStatus, s.h24hExitUsdcRaw, s.h24hNetReturnBps);
}

/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function alwaysCompleteHas24h(s: PitCrucibleState): boolean {
  return s.phase === "Complete" === (s.h24hStatus !== "HPending");
}

/** Domain / Monotonic clock, write-once fields, and terminal immutability (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function stepWriteOnceAndImmutable(before: PitCrucibleState, after: PitCrucibleState): boolean {
  return after.clock >= before.clock && (!(before.phase !== "Pending") || (after.phase !== "Pending" && after.cohort === before.cohort && after.signalTs === before.signalTs && after.t0RecordedAt === before.t0RecordedAt && after.t0EntryOutRaw === before.t0EntryOutRaw && after.t0RtImpactBps === before.t0RtImpactBps)) && (!(before.h15mStatus !== "HPending") || (after.h15mStatus === before.h15mStatus && after.h15mTs === before.h15mTs && after.h15mExitUsdcRaw === before.h15mExitUsdcRaw && after.h15mNetReturnBps === before.h15mNetReturnBps)) && (!(before.h4hStatus !== "HPending") || (after.h4hStatus === before.h4hStatus && after.h4hTs === before.h4hTs && after.h4hExitUsdcRaw === before.h4hExitUsdcRaw && after.h4hNetReturnBps === before.h4hNetReturnBps)) && (!(before.h24hStatus !== "HPending") || (after.h24hStatus === before.h24hStatus && after.h24hTs === before.h24hTs && after.h24hExitUsdcRaw === before.h24hExitUsdcRaw && after.h24hNetReturnBps === before.h24hNetReturnBps)) && (!(before.phase === "Complete") || equal_pitCrucible(after, before));
}

/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening an observation enforces cohort validity, non-backdated t0, non-empty output string, and bounded impact (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function canOpenObservation(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: number, now: number, entryOutRaw: string, t0RtImpactBps: number): boolean {
  return s.phase === "Pending" && (cohort === "ActiveVerified" || cohort === "PartialOffDex") && signalTs > 0 && now >= signalTs && entryOutRaw !== "" && t0RtImpactBps >= 0 && t0RtImpactBps <= 10000;
}

/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening an observation enforces cohort validity, non-backdated t0, non-empty output string, and bounded impact (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function openObservation(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: number, now: number, entryOutRaw: string, t0RtImpactBps: number): PitCrucibleState {
  //@ ensures (inv(s) && canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)) ==> alwaysValidCohort(\result)
  //@ ensures (inv(s) && canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)) ==> alwaysZeroBackdating(\result)
  //@ ensures (inv(s) && canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)) ==> alwaysHorizonOrderAndBounds(\result)
  //@ ensures (inv(s) && canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)) ==> alwaysNetReturnExact(\result)
  //@ ensures (inv(s) && canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)) ==> alwaysCompleteHas24h(\result)
  //@ ensures (inv(s) && canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps)) ==> stepWriteOnceAndImmutable(s, \result)
  return { ...s, phase: "Open", cohort: cohort, signalTs: signalTs, t0RecordedAt: now, t0EntryOutRaw: entryOutRaw, t0RtImpactBps: t0RtImpactBps, clock: now };
}

/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening both ActiveVerified and PartialOffDex cohorts is reachable (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function sometimesOpenActiveVerified(s: PitCrucibleState): boolean {
  return s.phase === "Open" && s.cohort === "ActiveVerified";
}

/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening both ActiveVerified and PartialOffDex cohorts is reachable (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function sometimesOpenPartialOffDex(s: PitCrucibleState): boolean {
  return s.phase === "Open" && s.cohort === "PartialOffDex";
}

/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 15m horizon enforces Open phase, pending 15m/4h horizons, and 15m lag and exit bounds (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function canResolveHorizon15m(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean {
  return s.phase === "Open" && s.h15mStatus === "HPending" && s.h4hStatus === "HPending" && validHorizonResolution(s.t0RecordedAt, h15mMinLag, h15mMaxLag, now, status, exitUsdcRaw);
}

/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 15m horizon enforces Open phase, pending 15m/4h horizons, and 15m lag and exit bounds (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function resolveHorizon15m(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): PitCrucibleState {
  //@ ensures (inv(s) && canResolveHorizon15m(s, now, status, exitUsdcRaw)) ==> alwaysValidCohort(\result)
  //@ ensures (inv(s) && canResolveHorizon15m(s, now, status, exitUsdcRaw)) ==> alwaysZeroBackdating(\result)
  //@ ensures (inv(s) && canResolveHorizon15m(s, now, status, exitUsdcRaw)) ==> alwaysHorizonOrderAndBounds(\result)
  //@ ensures (inv(s) && canResolveHorizon15m(s, now, status, exitUsdcRaw)) ==> alwaysNetReturnExact(\result)
  //@ ensures (inv(s) && canResolveHorizon15m(s, now, status, exitUsdcRaw)) ==> alwaysCompleteHas24h(\result)
  //@ ensures (inv(s) && canResolveHorizon15m(s, now, status, exitUsdcRaw)) ==> stepWriteOnceAndImmutable(s, \result)
  return { ...s, h15mStatus: status, h15mTs: now, h15mExitUsdcRaw: status === "HQuoted" ? exitUsdcRaw : 0, h15mNetReturnBps: status === "HQuoted" ? computeNetReturnBps(exitUsdcRaw) : (status === "HUnroutable" ? -10000 : 0), clock: now };
}

/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 4h horizon enforces Open phase, pending 4h horizon, monotonic clock, and 4h lag and exit bounds (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function canResolveHorizon4h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean {
  return s.phase === "Open" && s.h4hStatus === "HPending" && now >= s.clock && validHorizonResolution(s.t0RecordedAt, h4hMinLag, h4hMaxLag, now, status, exitUsdcRaw);
}

/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 4h horizon enforces Open phase, pending 4h horizon, monotonic clock, and 4h lag and exit bounds (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function resolveHorizon4h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): PitCrucibleState {
  //@ ensures (inv(s) && canResolveHorizon4h(s, now, status, exitUsdcRaw)) ==> alwaysValidCohort(\result)
  //@ ensures (inv(s) && canResolveHorizon4h(s, now, status, exitUsdcRaw)) ==> alwaysZeroBackdating(\result)
  //@ ensures (inv(s) && canResolveHorizon4h(s, now, status, exitUsdcRaw)) ==> alwaysHorizonOrderAndBounds(\result)
  //@ ensures (inv(s) && canResolveHorizon4h(s, now, status, exitUsdcRaw)) ==> alwaysNetReturnExact(\result)
  //@ ensures (inv(s) && canResolveHorizon4h(s, now, status, exitUsdcRaw)) ==> alwaysCompleteHas24h(\result)
  //@ ensures (inv(s) && canResolveHorizon4h(s, now, status, exitUsdcRaw)) ==> stepWriteOnceAndImmutable(s, \result)
  return { ...s, h4hStatus: status, h4hTs: now, h4hExitUsdcRaw: status === "HQuoted" ? exitUsdcRaw : 0, h4hNetReturnBps: status === "HQuoted" ? computeNetReturnBps(exitUsdcRaw) : (status === "HUnroutable" ? -10000 : 0), clock: now };
}

/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 24h horizon enforces Open phase, monotonic clock, and 24h lag and exit bounds before locking Complete (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function canResolveHorizon24h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean {
  return s.phase === "Open" && now >= s.clock && validHorizonResolution(s.t0RecordedAt, h24hMinLag, h24hMaxLag, now, status, exitUsdcRaw);
}

/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 24h horizon enforces Open phase, monotonic clock, and 24h lag and exit bounds before locking Complete (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function resolveHorizon24h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): PitCrucibleState {
  //@ ensures (inv(s) && canResolveHorizon24h(s, now, status, exitUsdcRaw)) ==> alwaysValidCohort(\result)
  //@ ensures (inv(s) && canResolveHorizon24h(s, now, status, exitUsdcRaw)) ==> alwaysZeroBackdating(\result)
  //@ ensures (inv(s) && canResolveHorizon24h(s, now, status, exitUsdcRaw)) ==> alwaysHorizonOrderAndBounds(\result)
  //@ ensures (inv(s) && canResolveHorizon24h(s, now, status, exitUsdcRaw)) ==> alwaysNetReturnExact(\result)
  //@ ensures (inv(s) && canResolveHorizon24h(s, now, status, exitUsdcRaw)) ==> alwaysCompleteHas24h(\result)
  //@ ensures (inv(s) && canResolveHorizon24h(s, now, status, exitUsdcRaw)) ==> stepWriteOnceAndImmutable(s, \result)
  return { ...s, phase: "Complete", h24hStatus: status, h24hTs: now, h24hExitUsdcRaw: status === "HQuoted" ? exitUsdcRaw : 0, h24hNetReturnBps: status === "HQuoted" ? computeNetReturnBps(exitUsdcRaw) : (status === "HUnroutable" ? -10000 : 0), clock: now };
}

/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function sometimesHorizonQuoted(s: PitCrucibleState): boolean {
  return s.h15mStatus === "HQuoted" && s.h15mNetReturnBps === 2500;
}

/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function sometimesHorizonUnroutable(s: PitCrucibleState): boolean {
  return s.h15mStatus === "HUnroutable" && s.h15mNetReturnBps === -10000;
}

/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function sometimesHorizonMissed(s: PitCrucibleState): boolean {
  return s.h15mStatus === "HMissed" && s.h15mNetReturnBps === 0;
}

/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} */
//@ pure
export function sometimesComplete(s: PitCrucibleState): boolean {
  return s.phase === "Complete" && s.h24hStatus === "HQuoted";
}

/** Do the rules allow this event in this state? @throws {never} */
//@ pure
export function enabled(current: PitCrucibleState, event: Event): boolean {
  if (event.type === "openObservation") return canOpenObservation(current, event.cohort, event.signalTs, event.now, event.entryOutRaw, event.t0RtImpactBps);
  if (event.type === "resolveHorizon15m") return canResolveHorizon15m(current, event.now, event.status, event.exitUsdcRaw);
  if (event.type === "resolveHorizon4h") return canResolveHorizon4h(current, event.now, event.status, event.exitUsdcRaw);
  if (event.type === "resolveHorizon24h") return canResolveHorizon24h(current, event.now, event.status, event.exitUsdcRaw);
  return false;
}

/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} */
//@ pure
export function step(current: PitCrucibleState, event: Event): PitCrucibleState {
  //@ requires inv(current)
  //@ ensures inv(\result)
  if (event.type === "openObservation") return canOpenObservation(current, event.cohort, event.signalTs, event.now, event.entryOutRaw, event.t0RtImpactBps) ? openObservation(current, event.cohort, event.signalTs, event.now, event.entryOutRaw, event.t0RtImpactBps) : current;
  if (event.type === "resolveHorizon15m") return canResolveHorizon15m(current, event.now, event.status, event.exitUsdcRaw) ? resolveHorizon15m(current, event.now, event.status, event.exitUsdcRaw) : current;
  if (event.type === "resolveHorizon4h") return canResolveHorizon4h(current, event.now, event.status, event.exitUsdcRaw) ? resolveHorizon4h(current, event.now, event.status, event.exitUsdcRaw) : current;
  if (event.type === "resolveHorizon24h") return canResolveHorizon24h(current, event.now, event.status, event.exitUsdcRaw) ? resolveHorizon24h(current, event.now, event.status, event.exitUsdcRaw) : current;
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
    if (type === "openObservation") { const r0 = Object.hasOwn(raw, "cohort") ? raw["cohort"] : undefined; const p0 = (r0 === "None" || r0 === "ActiveVerified" || r0 === "PartialOffDex") ? r0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "signalTs") ? raw["signalTs"] : undefined; const p1 = typeof r1 === "number" && Number.isSafeInteger(r1) ? r1 + 0 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; const r3 = Object.hasOwn(raw, "entryOutRaw") ? raw["entryOutRaw"] : undefined; const p3 = typeof r3 === "string" ? r3 : undefined; if (p3 === undefined) return undefined; const r4 = Object.hasOwn(raw, "t0RtImpactBps") ? raw["t0RtImpactBps"] : undefined; const p4 = typeof r4 === "number" && Number.isSafeInteger(r4) ? r4 + 0 : undefined; if (p4 === undefined) return undefined; return { type: "openObservation", cohort: p0, signalTs: p1, now: p2, entryOutRaw: p3, t0RtImpactBps: p4 }; }
    if (type === "resolveHorizon15m") { const r0 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "status") ? raw["status"] : undefined; const p1 = (r1 === "HPending" || r1 === "HQuoted" || r1 === "HUnroutable" || r1 === "HMissed") ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "exitUsdcRaw") ? raw["exitUsdcRaw"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; return { type: "resolveHorizon15m", now: p0, status: p1, exitUsdcRaw: p2 }; }
    if (type === "resolveHorizon4h") { const r0 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "status") ? raw["status"] : undefined; const p1 = (r1 === "HPending" || r1 === "HQuoted" || r1 === "HUnroutable" || r1 === "HMissed") ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "exitUsdcRaw") ? raw["exitUsdcRaw"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; return { type: "resolveHorizon4h", now: p0, status: p1, exitUsdcRaw: p2 }; }
    if (type === "resolveHorizon24h") { const r0 = Object.hasOwn(raw, "now") ? raw["now"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "status") ? raw["status"] : undefined; const p1 = (r1 === "HPending" || r1 === "HQuoted" || r1 === "HUnroutable" || r1 === "HMissed") ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "exitUsdcRaw") ? raw["exitUsdcRaw"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; return { type: "resolveHorizon24h", now: p0, status: p1, exitUsdcRaw: p2 }; }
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
export function parseState(x: unknown): PitCrucibleState | undefined {
  try {
    const parse_PitCrucibleState = (v: unknown): PitCrucibleState | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; if (Object.keys(o0).length !== 19) return undefined; const f0_r0 = Object.hasOwn(o0, "phase") ? o0["phase"] : undefined; const f0_v0 = (f0_r0 === "Pending" || f0_r0 === "Open" || f0_r0 === "Complete") ? f0_r0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "cohort") ? o0["cohort"] : undefined; const f0_v1 = (f0_r1 === "None" || f0_r1 === "ActiveVerified" || f0_r1 === "PartialOffDex") ? f0_r1 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "signalTs") ? o0["signalTs"] : undefined; const f0_v2 = typeof f0_r2 === "number" && Number.isSafeInteger(f0_r2) ? f0_r2 + 0 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "t0RecordedAt") ? o0["t0RecordedAt"] : undefined; const f0_v3 = typeof f0_r3 === "number" && Number.isSafeInteger(f0_r3) ? f0_r3 + 0 : undefined; if (f0_v3 === undefined) return undefined; const f0_r4 = Object.hasOwn(o0, "t0EntryOutRaw") ? o0["t0EntryOutRaw"] : undefined; const f0_v4 = typeof f0_r4 === "string" ? f0_r4 : undefined; if (f0_v4 === undefined) return undefined; const f0_r5 = Object.hasOwn(o0, "t0RtImpactBps") ? o0["t0RtImpactBps"] : undefined; const f0_v5 = typeof f0_r5 === "number" && Number.isSafeInteger(f0_r5) ? f0_r5 + 0 : undefined; if (f0_v5 === undefined) return undefined; const f0_r6 = Object.hasOwn(o0, "h15mStatus") ? o0["h15mStatus"] : undefined; const f0_v6 = (f0_r6 === "HPending" || f0_r6 === "HQuoted" || f0_r6 === "HUnroutable" || f0_r6 === "HMissed") ? f0_r6 : undefined; if (f0_v6 === undefined) return undefined; const f0_r7 = Object.hasOwn(o0, "h15mTs") ? o0["h15mTs"] : undefined; const f0_v7 = typeof f0_r7 === "number" && Number.isSafeInteger(f0_r7) ? f0_r7 + 0 : undefined; if (f0_v7 === undefined) return undefined; const f0_r8 = Object.hasOwn(o0, "h15mExitUsdcRaw") ? o0["h15mExitUsdcRaw"] : undefined; const f0_v8 = typeof f0_r8 === "number" && Number.isSafeInteger(f0_r8) ? f0_r8 + 0 : undefined; if (f0_v8 === undefined) return undefined; const f0_r9 = Object.hasOwn(o0, "h15mNetReturnBps") ? o0["h15mNetReturnBps"] : undefined; const f0_v9 = typeof f0_r9 === "number" && Number.isSafeInteger(f0_r9) ? f0_r9 + 0 : undefined; if (f0_v9 === undefined) return undefined; const f0_r10 = Object.hasOwn(o0, "h4hStatus") ? o0["h4hStatus"] : undefined; const f0_v10 = (f0_r10 === "HPending" || f0_r10 === "HQuoted" || f0_r10 === "HUnroutable" || f0_r10 === "HMissed") ? f0_r10 : undefined; if (f0_v10 === undefined) return undefined; const f0_r11 = Object.hasOwn(o0, "h4hTs") ? o0["h4hTs"] : undefined; const f0_v11 = typeof f0_r11 === "number" && Number.isSafeInteger(f0_r11) ? f0_r11 + 0 : undefined; if (f0_v11 === undefined) return undefined; const f0_r12 = Object.hasOwn(o0, "h4hExitUsdcRaw") ? o0["h4hExitUsdcRaw"] : undefined; const f0_v12 = typeof f0_r12 === "number" && Number.isSafeInteger(f0_r12) ? f0_r12 + 0 : undefined; if (f0_v12 === undefined) return undefined; const f0_r13 = Object.hasOwn(o0, "h4hNetReturnBps") ? o0["h4hNetReturnBps"] : undefined; const f0_v13 = typeof f0_r13 === "number" && Number.isSafeInteger(f0_r13) ? f0_r13 + 0 : undefined; if (f0_v13 === undefined) return undefined; const f0_r14 = Object.hasOwn(o0, "h24hStatus") ? o0["h24hStatus"] : undefined; const f0_v14 = (f0_r14 === "HPending" || f0_r14 === "HQuoted" || f0_r14 === "HUnroutable" || f0_r14 === "HMissed") ? f0_r14 : undefined; if (f0_v14 === undefined) return undefined; const f0_r15 = Object.hasOwn(o0, "h24hTs") ? o0["h24hTs"] : undefined; const f0_v15 = typeof f0_r15 === "number" && Number.isSafeInteger(f0_r15) ? f0_r15 + 0 : undefined; if (f0_v15 === undefined) return undefined; const f0_r16 = Object.hasOwn(o0, "h24hExitUsdcRaw") ? o0["h24hExitUsdcRaw"] : undefined; const f0_v16 = typeof f0_r16 === "number" && Number.isSafeInteger(f0_r16) ? f0_r16 + 0 : undefined; if (f0_v16 === undefined) return undefined; const f0_r17 = Object.hasOwn(o0, "h24hNetReturnBps") ? o0["h24hNetReturnBps"] : undefined; const f0_v17 = typeof f0_r17 === "number" && Number.isSafeInteger(f0_r17) ? f0_r17 + 0 : undefined; if (f0_v17 === undefined) return undefined; const f0_r18 = Object.hasOwn(o0, "clock") ? o0["clock"] : undefined; const f0_v18 = typeof f0_r18 === "number" && Number.isSafeInteger(f0_r18) ? f0_r18 + 0 : undefined; if (f0_v18 === undefined) return undefined; return { phase: f0_v0, cohort: f0_v1, signalTs: f0_v2, t0RecordedAt: f0_v3, t0EntryOutRaw: f0_v4, t0RtImpactBps: f0_v5, h15mStatus: f0_v6, h15mTs: f0_v7, h15mExitUsdcRaw: f0_v8, h15mNetReturnBps: f0_v9, h4hStatus: f0_v10, h4hTs: f0_v11, h4hExitUsdcRaw: f0_v12, h4hNetReturnBps: f0_v13, h24hStatus: f0_v14, h24hTs: f0_v15, h24hExitUsdcRaw: f0_v16, h24hNetReturnBps: f0_v17, clock: f0_v18 }; };
    const parsed: PitCrucibleState | undefined = parse_PitCrucibleState(x);
    return parsed !== undefined && inv(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Proof obligation: the initial state satisfies every `always` rule. */
export function initialHolds(): PitCrucibleState {
  //@ ensures inv(\result)
  return initial;
}

/** An integer result, which must be exact: past 2^53 a number is rounded, where Quint's and the proof's integers are not. */
export function exact_pitCrucible(n: number): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`an integer result is ${n}, beyond 2^53, where TypeScript cannot hold it exactly`);
  return n === 0 ? 0 : n;
}

/** Equality by structure, as Quint and the proof compare records, lists, maps and variants (none holds a set). @throws {never} */
export function equal_pitCrucible(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equal_pitCrucible(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((k) => Object.hasOwn(b, k) && equal_pitCrucible((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Whole-number division as Quint does it: towards zero. */
//@ pure
export function quotient_pitCrucible(a: number, b: number): number {
  //@ requires b !== 0
  if (b === 0) throw new RangeError(`${a} cannot be divided by zero`);
  return (a < 0 === b < 0 ? 1 : -1) * Math.floor(Math.abs(a) / Math.abs(b)) + 0;
}
