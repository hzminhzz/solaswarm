// GENERATED from spec/pitCrucible/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
// gen/pitCrucible.ts for Effect code: its definitions as functions that throw nothing, a Schema for each of its types, and its state machine as typed failures and a service.
export type * from "./pitCrucible.ts";
import * as M from "./pitCrucible.ts";
import type * as T from "./pitCrucible.ts";
import type { CruciblePhase, CrucibleCohort, HorizonStatus, PitCrucibleState, Event } from "./pitCrucible.ts";
import * as adapter_runtime from "./_machine.ts";

/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const notionalUsdcRaw: number = M.notionalUsdcRaw;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const bpsDivisor: number = M.bpsDivisor;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const maxExitUsdcRaw: number = M.maxExitUsdcRaw;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const h15mMinLag: number = M.h15mMinLag;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const h15mMaxLag: number = M.h15mMaxLag;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const h4hMinLag: number = M.h4hMinLag;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const h4hMaxLag: number = M.h4hMaxLag;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const h24hMinLag: number = M.h24hMinLag;
/** Domain / Notional sizing, SafeInt bounds, and horizon lag windows (spec/pitCrucible/index.md) @throws {never} */
export const h24hMaxLag: number = M.h24hMaxLag;
/** Story: Point-in-Time Observation Opening with Zero Backdating / A new PIT crucible observation starts cleanly in Pending (spec/pitCrucible/index.md) @throws {never} */
export const initial: PitCrucibleState = M.initial;
/** Every `always` rule at once. Holds initially and after every transition. @throws {never} @throws {never} */
export function inv(current: PitCrucibleState): boolean { return M.inv(current); }
/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function computeNetReturnBps(exitUsdcRaw: number): number { return M.computeNetReturnBps(exitUsdcRaw); }
/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function validHorizonResolution(t0: number, minLag: number, maxLag: number, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean { return M.validHorizonResolution(t0, minLag, maxLag, now, status, exitUsdcRaw); }
/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function validRecordedHorizon(t0: number, minLag: number, maxLag: number, status: HorizonStatus, ts: number, exitUsdcRaw: number, clock: number): boolean { return M.validRecordedHorizon(t0, minLag, maxLag, status, ts, exitUsdcRaw, clock); }
/** Domain / Net return and horizon validation helpers (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function validHorizonNetReturn(status: HorizonStatus, exitUsdcRaw: number, netReturnBps: number): boolean { return M.validHorizonNetReturn(status, exitUsdcRaw, netReturnBps); }
/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function alwaysValidCohort(s: PitCrucibleState): boolean { return M.alwaysValidCohort(s); }
/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function alwaysZeroBackdating(s: PitCrucibleState): boolean { return M.alwaysZeroBackdating(s); }
/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function alwaysHorizonOrderAndBounds(s: PitCrucibleState): boolean { return M.alwaysHorizonOrderAndBounds(s); }
/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function alwaysNetReturnExact(s: PitCrucibleState): boolean { return M.alwaysNetReturnExact(s); }
/** Domain / Inductive safety invariants (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function alwaysCompleteHas24h(s: PitCrucibleState): boolean { return M.alwaysCompleteHas24h(s); }
/** Domain / Monotonic clock, write-once fields, and terminal immutability (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function stepWriteOnceAndImmutable(before: PitCrucibleState, after: PitCrucibleState): boolean { return M.stepWriteOnceAndImmutable(before, after); }
/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening an observation enforces cohort validity, non-backdated t0, non-empty output string, and bounded impact (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function canOpenObservation(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: number, now: number, entryOutRaw: string, t0RtImpactBps: number): boolean { return M.canOpenObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps); }
/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening an observation enforces cohort validity, non-backdated t0, non-empty output string, and bounded impact (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function openObservation(s: PitCrucibleState, cohort: CrucibleCohort, signalTs: number, now: number, entryOutRaw: string, t0RtImpactBps: number): PitCrucibleState { return M.openObservation(s, cohort, signalTs, now, entryOutRaw, t0RtImpactBps); }
/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening both ActiveVerified and PartialOffDex cohorts is reachable (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function sometimesOpenActiveVerified(s: PitCrucibleState): boolean { return M.sometimesOpenActiveVerified(s); }
/** Story: Point-in-Time Observation Opening with Zero Backdating / Opening both ActiveVerified and PartialOffDex cohorts is reachable (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function sometimesOpenPartialOffDex(s: PitCrucibleState): boolean { return M.sometimesOpenPartialOffDex(s); }
/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 15m horizon enforces Open phase, pending 15m/4h horizons, and 15m lag and exit bounds (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function canResolveHorizon15m(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean { return M.canResolveHorizon15m(s, now, status, exitUsdcRaw); }
/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 15m horizon enforces Open phase, pending 15m/4h horizons, and 15m lag and exit bounds (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function resolveHorizon15m(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): PitCrucibleState { return M.resolveHorizon15m(s, now, status, exitUsdcRaw); }
/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 4h horizon enforces Open phase, pending 4h horizon, monotonic clock, and 4h lag and exit bounds (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function canResolveHorizon4h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean { return M.canResolveHorizon4h(s, now, status, exitUsdcRaw); }
/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 4h horizon enforces Open phase, pending 4h horizon, monotonic clock, and 4h lag and exit bounds (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function resolveHorizon4h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): PitCrucibleState { return M.resolveHorizon4h(s, now, status, exitUsdcRaw); }
/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 24h horizon enforces Open phase, monotonic clock, and 24h lag and exit bounds before locking Complete (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function canResolveHorizon24h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): boolean { return M.canResolveHorizon24h(s, now, status, exitUsdcRaw); }
/** Story: Forward Horizon Resolution and Terminal Completion / Resolving the 24h horizon enforces Open phase, monotonic clock, and 24h lag and exit bounds before locking Complete (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function resolveHorizon24h(s: PitCrucibleState, now: number, status: HorizonStatus, exitUsdcRaw: number): PitCrucibleState { return M.resolveHorizon24h(s, now, status, exitUsdcRaw); }
/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function sometimesHorizonQuoted(s: PitCrucibleState): boolean { return M.sometimesHorizonQuoted(s); }
/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function sometimesHorizonUnroutable(s: PitCrucibleState): boolean { return M.sometimesHorizonUnroutable(s); }
/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function sometimesHorizonMissed(s: PitCrucibleState): boolean { return M.sometimesHorizonMissed(s); }
/** Story: Forward Horizon Resolution and Terminal Completion / Quoted, unroutable rug, missed staleness, and terminal Complete states are all reachable (spec/pitCrucible/index.md) @throws {never} @throws {never} */
export function sometimesComplete(s: PitCrucibleState): boolean { return M.sometimesComplete(s); }
/** Do the rules allow this event in this state? @throws {never} @throws {never} */
export function enabled(current: PitCrucibleState, event: Event): boolean { return M.enabled(current, event); }
/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} @throws {never} */
export function step(current: PitCrucibleState, event: Event): PitCrucibleState { return M.step(current, event); }
/** Turn an untrusted value into an event, or undefined if it is not one. Use it wherever events enter the program: the proofs assume whole numbers and plain data, and this is what makes that true. The result is a fresh copy with exactly the fields the event has, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseEvent(x: unknown): Event | undefined { return M.parseEvent(x); }
/** Turn an untrusted value, such as a state loaded from storage, into a state, or undefined if it is not one. It must have exactly the state's shape (no other fields, whole numbers within their declared bounds, sets that hold nothing twice, prototype-free maps) and satisfy every `always` rule. The result is a fresh copy, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseState(x: unknown): PitCrucibleState | undefined { return M.parseState(x); }
const snapshot_frozen_pitCrucible = new WeakSet<object>();
/** @throws {never} */
export function snapshot_pitCrucible<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_pitCrucible.has(value)) return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  snapshot_frozen_pitCrucible.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) snapshot_pitCrucible(value[i]);
  } else {
    for (const key of Object.keys(value)) snapshot_pitCrucible((value as Record<string, unknown>)[key]);
  }
  return value;
}
function snapshot_copy_pitCrucible(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== "object" || snapshot_frozen_pitCrucible.has(value)) return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  if (Array.isArray(value)) {
    const copy: unknown[] = new Array(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i++) copy[i] = snapshot_copy_pitCrucible(value[i], seen);
    Object.freeze(copy);
    snapshot_frozen_pitCrucible.add(copy);
    return copy;
  }
  const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const item = snapshot_copy_pitCrucible((value as Record<string, unknown>)[key], seen);
    if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
    else copy[key] = item;
  }
  Object.freeze(copy);
  snapshot_frozen_pitCrucible.add(copy);
  return copy;
}
/** @throws {never} */
export function snapshot_in_pitCrucible<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_pitCrucible.has(value)) return value;
  if (!Array.isArray(value)) {
    const keys = Object.keys(value);
    let flat = true;
    for (const key of keys) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== null && typeof item === "object" && !snapshot_frozen_pitCrucible.has(item)) { flat = false; break; }
    }
    if (flat) {
      const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
      for (const key of keys) {
        const item = (value as Record<string, unknown>)[key];
        if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
        else copy[key] = item;
      }
      Object.freeze(copy);
      snapshot_frozen_pitCrucible.add(copy);
      return copy as A;
    }
  }
  return snapshot_copy_pitCrucible(value, new WeakMap()) as A;
}
/** @throws {never} */
export function snapshot_cache_set_pitCrucible<S>(cache: Map<string, { readonly raw: string; readonly state: S }>, key: string, raw: string, state: S): void {
  cache.delete(key);
  cache.set(key, { raw, state });
  if (cache.size > 128) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}
/** @throws {never} */
function adapter_prove_pitCrucible<A, B extends { readonly type: string }>(state: A, event: B): adapter_runtime.Proven<A, "pitCrucible", B> { return adapter_runtime.prove("pitCrucible", state, event); }

import * as adapter_codec from "effect/Schema";

const adapter_int = adapter_codec.Int.check(adapter_codec.isBetween({ minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }));
const adapter_schema_CruciblePhase: adapter_codec.Codec<T.CruciblePhase> = adapter_codec.Literals(["Pending","Open","Complete"]);
const adapter_schema_CrucibleCohort: adapter_codec.Codec<T.CrucibleCohort> = adapter_codec.Literals(["None","ActiveVerified","PartialOffDex"]);
const adapter_schema_HorizonStatus: adapter_codec.Codec<T.HorizonStatus> = adapter_codec.Literals(["HPending","HQuoted","HUnroutable","HMissed"]);
const adapter_schema_PitCrucibleState: adapter_codec.Codec<T.PitCrucibleState> = adapter_codec.Struct({ phase: adapter_schema_CruciblePhase, cohort: adapter_schema_CrucibleCohort, signalTs: adapter_int, t0RecordedAt: adapter_int, t0EntryOutRaw: adapter_codec.String, t0RtImpactBps: adapter_int, h15mStatus: adapter_schema_HorizonStatus, h15mTs: adapter_int, h15mExitUsdcRaw: adapter_int, h15mNetReturnBps: adapter_int, h4hStatus: adapter_schema_HorizonStatus, h4hTs: adapter_int, h4hExitUsdcRaw: adapter_int, h4hNetReturnBps: adapter_int, h24hStatus: adapter_schema_HorizonStatus, h24hTs: adapter_int, h24hExitUsdcRaw: adapter_int, h24hNetReturnBps: adapter_int, clock: adapter_int });
const adapter_schema_Event: adapter_codec.Codec<T.Event> = adapter_codec.Union([adapter_codec.Struct({ type: adapter_codec.Literal("openObservation"), cohort: adapter_schema_CrucibleCohort, signalTs: adapter_int, now: adapter_int, entryOutRaw: adapter_codec.String, t0RtImpactBps: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("resolveHorizon15m"), now: adapter_int, status: adapter_schema_HorizonStatus, exitUsdcRaw: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("resolveHorizon4h"), now: adapter_int, status: adapter_schema_HorizonStatus, exitUsdcRaw: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("resolveHorizon24h"), now: adapter_int, status: adapter_schema_HorizonStatus, exitUsdcRaw: adapter_int })]);
/**
 * A Schema for each type of gen/pitCrucible.ts, by the type's name: a value of that type as `parseEvent` and `parseState`
 * take one (whole numbers held exactly, sets that hold nothing twice), to decode, encode or generate. A state also
 * satisfies every `always` rule, which only `decodeState` checks.
 */
export const Schemas = { CruciblePhase: adapter_schema_CruciblePhase, CrucibleCohort: adapter_schema_CrucibleCohort, HorizonStatus: adapter_schema_HorizonStatus, PitCrucibleState: adapter_schema_PitCrucibleState, Event: adapter_schema_Event };
export const StandardSchemas = { CruciblePhase: adapter_codec.toStandardSchemaV1(adapter_schema_CruciblePhase), CrucibleCohort: adapter_codec.toStandardSchemaV1(adapter_schema_CrucibleCohort), HorizonStatus: adapter_codec.toStandardSchemaV1(adapter_schema_HorizonStatus), PitCrucibleState: adapter_codec.toStandardSchemaV1(adapter_schema_PitCrucibleState), Event: adapter_codec.toStandardSchemaV1(adapter_schema_Event) } as const;
export const StandardJsonSchemas = { CruciblePhase: adapter_codec.toStandardJSONSchemaV1(adapter_schema_CruciblePhase), CrucibleCohort: adapter_codec.toStandardJSONSchemaV1(adapter_schema_CrucibleCohort), HorizonStatus: adapter_codec.toStandardJSONSchemaV1(adapter_schema_HorizonStatus), PitCrucibleState: adapter_codec.toStandardJSONSchemaV1(adapter_schema_PitCrucibleState), Event: adapter_codec.toStandardJSONSchemaV1(adapter_schema_Event) } as const;

import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import type * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import { PreventSchedulerYield } from "effect/References";

/** The rules do not allow this event in this state. */
export class Rejected extends Data.TaggedError("Rejected")<{ readonly event: T.Event; readonly state: T.PitCrucibleState }> {}
/** An untrusted value that is not an event. */
export class NotAnEvent extends Data.TaggedError("NotAnEvent")<{ readonly input: unknown }> {}
/** An untrusted value that is not a state satisfying every `always` rule. */
export class NotAState extends Data.TaggedError("NotAState")<{ readonly input: unknown }> {}

/** `parseEvent`, failing where it returns undefined. */
export function decodeEvent(input: unknown): Effect.Effect<T.Event, NotAnEvent> {
  return Effect.suspend(() => {
    const event = parseEvent(input);
    return event === undefined ? Effect.fail(new NotAnEvent({ input })) : Effect.succeed(snapshot_pitCrucible(event));
  });
}

/** `parseState`, failing where it returns undefined. */
export function decodeState(input: unknown): Effect.Effect<T.PitCrucibleState, NotAState> {
  return Effect.suspend(() => {
    const parsed = parseState(input);
    return parsed === undefined ? Effect.fail(new NotAState({ input })) : Effect.succeed(snapshot_pitCrucible(parsed));
  });
}

/** `step`, failing where `enabled` refuses the event instead of leaving the state unchanged. What it returns proves the event was accepted. */
export function apply<E extends T.Event>(current: T.PitCrucibleState, event: E): Effect.Effect<adapter_runtime.Proven<T.PitCrucibleState, "pitCrucible", E>, Rejected> {
  return Effect.suspend(() => {
    if (!enabled(current, event)) return Effect.fail(new Rejected({ event, state: current }));
    return Effect.succeed(adapter_prove_pitCrucible(step(current, event), event));
  });
}

/** The state, and the one way to change it: an event the rules allow, applied before the next is looked at. */
export namespace Machine {
  export interface Shape {
    /** The state the Machine was made with, or the last one an event sent to it led to; then each one an event sent to it leads to. */
    readonly changes: Stream.Stream<T.PitCrucibleState>;
    /** The state as it is kept now. */
    get(): Effect.Effect<T.PitCrucibleState>;
    /** An event already parsed. An optional source check runs under the writer immediately before saving. A value from outside goes through `receive`. */
    send<E extends T.Event>(event: E, isCurrent?: (state: T.PitCrucibleState) => boolean): Effect.Effect<adapter_runtime.Proven<T.PitCrucibleState, "pitCrucible", E>, Rejected>;
    receive(input: unknown): Effect.Effect<adapter_runtime.Proven<T.PitCrucibleState, "pitCrucible", T.Event>, NotAnEvent | Rejected>;
  }
}
export class Machine extends Context.Service<Machine, Machine.Shape>()("@solaswarm/swarm-machine/spec/pitCrucible/index.md#Machine") {}

function snapshot_machine_pitCrucible<E>(load: () => Effect.Effect<T.PitCrucibleState, E>, keep: (next: T.PitCrucibleState) => Effect.Effect<void>, peek: () => Effect.Effect<T.PitCrucibleState, E>): Effect.Effect<Machine.Shape, E> {
  return Effect.gen(function* () {
    const shown = yield* SubscriptionRef.make(snapshot_in_pitCrucible(yield* load()));
    function send<E2 extends T.Event>(event: E2, isCurrent?: (state: T.PitCrucibleState) => boolean): Effect.Effect<adapter_runtime.Proven<T.PitCrucibleState, "pitCrucible", E2>, Rejected> {
      const input = snapshot_in_pitCrucible({ event });
      return Effect.uninterruptible(
        SubscriptionRef.modifyEffect(shown, () => Effect.gen(function* () {
          const current = snapshot_in_pitCrucible(yield* Effect.orDie(load()));
          if (!enabled(current, input.event)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
          const next = snapshot_pitCrucible(step(current, input.event));
          const nextState = next;
          const save = Effect.gen(function* () {
            if (isCurrent && !isCurrent(current)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
            yield* keep(nextState);
          });
          yield* isCurrent ? Effect.provideService(save, PreventSchedulerYield, true) : save;
          return [snapshot_pitCrucible(adapter_prove_pitCrucible(next, input.event)), nextState] as const;
        })),
      );
    }
    return {
      changes: SubscriptionRef.changes(shown),
      get: () => Effect.map(Effect.orDie(peek()), (s) => snapshot_in_pitCrucible(s)),
      send,
      receive: (input: unknown) => Effect.flatMap(decodeEvent(input), (event) => send(event)),
    };
  });
}

/**
 * A Machine over a state kept elsewhere: `load` reads it and `keep` writes it. Each event is applied to what `load`
 * reads when it is sent, so that a state another writer kept since is stepped from, never written over, and the state
 * it leads to goes to `keep` before `send` returns. It fails as the first `load` does; where a later `load` fails
 * or `keep` dies, `send` dies and the state stays as it was. It never shares a state with its callers.
 */
export function machineOver<E>(load: () => Effect.Effect<T.PitCrucibleState, E>, keep: (next: T.PitCrucibleState) => Effect.Effect<void>): Effect.Effect<Machine.Shape, E> {
  return snapshot_machine_pitCrucible(load, keep, load);
}

/** A Machine in memory, from `initial` or a state `decodeState` returned. */
export function machine(start: T.PitCrucibleState = initial): Layer.Layer<Machine> {
  return Layer.effect(Machine, Effect.gen(function* () {
    const kept = yield* Ref.make(start === initial ? snapshot_pitCrucible(start) : snapshot_in_pitCrucible(start));
    return yield* machineOver(() => Ref.get(kept), (next) => Ref.set(kept, next));
  }));
}

const snapshot_cache_pitCrucible = new WeakMap<object, Map<string, { readonly raw: string; readonly state: T.PitCrucibleState }>>();

/**
 * A Machine kept in the KeyValueStore under `key`, as JSON: each event is applied to what is stored there when it
 * is sent, read through `decodeState`, or to `start` where nothing is, so that a state another page or program
 * stored since is stepped from, never written over. What is stored and is not a state fails the layer with NotAState,
 * and a later `send` dies on it, so that it is never written over either. Each state an event leads to is stored
 * before `send` returns: where the store does not take it, `send` dies and the state stays as it was.
 */
export function stored(key: string, start: T.PitCrucibleState = initial) {
  return Layer.effect(Machine, Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const fallback = start === initial ? snapshot_pitCrucible(start) : snapshot_in_pitCrucible(start);
    let entries = snapshot_cache_pitCrucible.get(store);
    if (entries === undefined) {
      entries = new Map();
      snapshot_cache_pitCrucible.set(store, entries);
    }
    const cache = entries;
    let loadedRaw: string | undefined = undefined;
    function readEntry() {
      return Effect.gen(function* () {
        const found = yield* store.get(key);
        if (found === undefined) {
          cache.delete(key);
          return { raw: undefined as string | undefined, state: fallback };
        }
        const cached = cache.get(key);
        if (cached !== undefined && cached.raw === found) {
          snapshot_cache_set_pitCrucible(cache, key, found, cached.state);
          return { raw: found as string | undefined, state: cached.state };
        }
        cache.delete(key);
        const parsed = yield* Effect.try({ try: () => JSON.parse(found) as unknown, catch: () => new NotAState({ input: found }) });
        const decoded = yield* decodeState(parsed);
        snapshot_cache_set_pitCrucible(cache, key, found, decoded);
        return { raw: found as string | undefined, state: decoded };
      });
    }
    function load() {
      return Effect.map(readEntry(), (entry) => {
        loadedRaw = entry.raw;
        return entry.state;
      });
    }
    function peek() {
      return Effect.map(readEntry(), (entry) => entry.state);
    }
    function keep(next: T.PitCrucibleState) {
      return Effect.gen(function* () {
        const cached = cache.get(key);
        if (loadedRaw !== undefined && cached !== undefined && cached.raw === loadedRaw && Object.is(cached.state, next)) return;
        const raw = JSON.stringify(next);
        if (loadedRaw !== undefined && loadedRaw === raw) {
          snapshot_cache_set_pitCrucible(cache, key, raw, next);
          return;
        }
        yield* Effect.orDie(store.set(key, raw));
        loadedRaw = raw;
        snapshot_cache_set_pitCrucible(cache, key, raw, next);
      });
    }
    return yield* snapshot_machine_pitCrucible(load, keep, peek);
  }));
}
