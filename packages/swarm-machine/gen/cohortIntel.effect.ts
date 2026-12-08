// GENERATED from spec/cohortIntel/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
// gen/cohortIntel.ts for Effect code: its definitions as functions that throw nothing, a Schema for each of its types, and its state machine as typed failures and a service.
export type * from "./cohortIntel.ts";
import * as M from "./cohortIntel.ts";
import type * as T from "./cohortIntel.ts";
import type { FreshnessStatus, CohortFlowEvent, CohortIntelState, ValidWindowSec, Event } from "./cohortIntel.ts";
import * as adapter_runtime from "./_machine.ts";

/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) @throws {never} */
export const window24hSec: number = M.window24hSec;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) @throws {never} */
export const window7dSec: number = M.window7dSec;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) @throws {never} */
export const window30dSec: number = M.window30dSec;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) @throws {never} */
export const windowAllSec: number = M.windowAllSec;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) @throws {never} */
export const minVolumeCents: number = M.minVolumeCents;
/** Domain / Entry recency window constants and flow volume bounds (spec/cohortIntel/index.md) @throws {never} */
export const maxVolumeCents: number = M.maxVolumeCents;
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Cohort intelligence starts Current at epoch zero in the 24h window (spec/cohortIntel/index.md) @throws {never} */
export const initial: CohortIntelState = M.initial;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const provenBuyRecent: CohortFlowEvent = M.provenBuyRecent;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const provenSellRecent: CohortFlowEvent = M.provenSellRecent;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const botBuyRecent: CohortFlowEvent = M.botBuyRecent;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const botSellRecent: CohortFlowEvent = M.botSellRecent;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const provenBuyStale5d: CohortFlowEvent = M.provenBuyStale5d;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const provenBuyAncient: CohortFlowEvent = M.provenBuyAncient;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const futureTradeFlow: CohortFlowEvent = M.futureTradeFlow;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const negativeTsFlow: CohortFlowEvent = M.negativeTsFlow;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const zeroVolumeFlow: CohortFlowEvent = M.zeroVolumeFlow;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const negativeVolumeFlow: CohortFlowEvent = M.negativeVolumeFlow;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/cohortIntel/index.md) @throws {never} */
export const hugeVolumeFlow: CohortFlowEvent = M.hugeVolumeFlow;
/** Every `always` rule at once. Holds initially and after every transition. @throws {never} @throws {never} */
export function inv(current: CohortIntelState): boolean { return M.inv(current); }
/** Domain / Window and cohort flow validation predicates (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function validWindowSec(w: number): w is ValidWindowSec { return M.validWindowSec(w); }
/** Domain / Window and cohort flow validation predicates (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function validFlow(f: CohortFlowEvent, w: number, now: number): boolean { return M.validFlow(f, w, now); }
/** Domain / Inductive safety invariants (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function alwaysClockAndFreshnessConsistent(s: CohortIntelState): boolean { return M.alwaysClockAndFreshnessConsistent(s); }
/** Domain / Inductive safety invariants (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function alwaysFlowCountersNonNegative(s: CohortIntelState): boolean { return M.alwaysFlowCountersNonNegative(s); }
/** Domain / Cohort isolation and monotonic snapshot clock step laws (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function stepCohortIsolation(before: CohortIntelState, via: string, after: CohortIntelState): boolean { return M.stepCohortIsolation(before, via, after); }
/** Domain / Cohort isolation and monotonic snapshot clock step laws (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function stepSnapshotClockMonotonic(before: CohortIntelState, after: CohortIntelState): boolean { return M.stepSnapshotClockMonotonic(before, after); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Advancing a snapshot moves stateUpdatedAt and clock forward and marks Behind when client lags (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function canAdvanceSnapshot(s: CohortIntelState, newStateAt: number, newNextAt: number): boolean { return M.canAdvanceSnapshot(s, newStateAt, newNextAt); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Advancing a snapshot moves stateUpdatedAt and clock forward and marks Behind when client lags (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function advanceSnapshot(s: CohortIntelState, newStateAt: number, newNextAt: number): CohortIntelState { return M.advanceSnapshot(s, newStateAt, newNextAt); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Acknowledging client sync catches up to stateUpdatedAt and sets Current or Overdue (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function canAckClientSync(s: CohortIntelState, syncedAt: number): boolean { return M.canAckClientSync(s, syncedAt); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Acknowledging client sync catches up to stateUpdatedAt and sets Current or Overdue (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function ackClientSync(s: CohortIntelState, syncedAt: number): CohortIntelState { return M.ackClientSync(s, syncedAt); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Marking overdue requires the logical clock to move past nextStateUpdateAt (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function canMarkOverdue(s: CohortIntelState, now: number): boolean { return M.canMarkOverdue(s, now); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Marking overdue requires the logical clock to move past nextStateUpdateAt (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function markOverdue(s: CohortIntelState, now: number): CohortIntelState { return M.markOverdue(s, now); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Behind and Overdue freshness states are both reachable (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function sometimesBehind(s: CohortIntelState): boolean { return M.sometimesBehind(s); }
/** Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness / Behind and Overdue freshness states are both reachable (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function sometimesOverdue(s: CohortIntelState): boolean { return M.sometimesOverdue(s); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Switching the entry recency window requires a valid window and resets all six flow counters (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function canSetRecencyWindow(s: CohortIntelState, w: number): boolean { return M.canSetRecencyWindow(s, w); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Switching the entry recency window requires a valid window and resets all six flow counters (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function setRecencyWindow(s: CohortIntelState, w: number): CohortIntelState { return M.setRecencyWindow(s, w); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Recording a cohort flow enforces monotonic clock, valid flow bounds, and strict cohort isolation (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function canRecordCohortFlow(s: CohortIntelState, flow: CohortFlowEvent, now: number): boolean { return M.canRecordCohortFlow(s, flow, now); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Recording a cohort flow enforces monotonic clock, valid flow bounds, and strict cohort isolation (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function recordCohortFlow(s: CohortIntelState, flow: CohortFlowEvent, now: number): CohortIntelState { return M.recordCohortFlow(s, flow, now); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Proven flows, bot flows, and all-time recency window aggregation are reachable (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function sometimesProvenFlow(s: CohortIntelState): boolean { return M.sometimesProvenFlow(s); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Proven flows, bot flows, and all-time recency window aggregation are reachable (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function sometimesBotFlow(s: CohortIntelState): boolean { return M.sometimesBotFlow(s); }
/** Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting / Proven flows, bot flows, and all-time recency window aggregation are reachable (spec/cohortIntel/index.md) @throws {never} @throws {never} */
export function sometimesAllTimeWindow(s: CohortIntelState): boolean { return M.sometimesAllTimeWindow(s); }
/** Do the rules allow this event in this state? @throws {never} @throws {never} */
export function enabled(current: CohortIntelState, event: Event): boolean { return M.enabled(current, event); }
/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} @throws {never} */
export function step(current: CohortIntelState, event: Event): CohortIntelState { return M.step(current, event); }
/** Turn an untrusted value into an event, or undefined if it is not one. Use it wherever events enter the program: the proofs assume whole numbers and plain data, and this is what makes that true. The result is a fresh copy with exactly the fields the event has, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseEvent(x: unknown): Event | undefined { return M.parseEvent(x); }
/** Turn an untrusted value, such as a state loaded from storage, into a state, or undefined if it is not one. It must have exactly the state's shape (no other fields, whole numbers within their declared bounds, sets that hold nothing twice, prototype-free maps) and satisfy every `always` rule. The result is a fresh copy, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseState(x: unknown): CohortIntelState | undefined { return M.parseState(x); }
const snapshot_frozen_cohortIntel = new WeakSet<object>();
/** @throws {never} */
export function snapshot_cohortIntel<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_cohortIntel.has(value)) return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  snapshot_frozen_cohortIntel.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) snapshot_cohortIntel(value[i]);
  } else {
    for (const key of Object.keys(value)) snapshot_cohortIntel((value as Record<string, unknown>)[key]);
  }
  return value;
}
function snapshot_copy_cohortIntel(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== "object" || snapshot_frozen_cohortIntel.has(value)) return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  if (Array.isArray(value)) {
    const copy: unknown[] = new Array(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i++) copy[i] = snapshot_copy_cohortIntel(value[i], seen);
    Object.freeze(copy);
    snapshot_frozen_cohortIntel.add(copy);
    return copy;
  }
  const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const item = snapshot_copy_cohortIntel((value as Record<string, unknown>)[key], seen);
    if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
    else copy[key] = item;
  }
  Object.freeze(copy);
  snapshot_frozen_cohortIntel.add(copy);
  return copy;
}
/** @throws {never} */
export function snapshot_in_cohortIntel<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_cohortIntel.has(value)) return value;
  if (!Array.isArray(value)) {
    const keys = Object.keys(value);
    let flat = true;
    for (const key of keys) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== null && typeof item === "object" && !snapshot_frozen_cohortIntel.has(item)) { flat = false; break; }
    }
    if (flat) {
      const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
      for (const key of keys) {
        const item = (value as Record<string, unknown>)[key];
        if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
        else copy[key] = item;
      }
      Object.freeze(copy);
      snapshot_frozen_cohortIntel.add(copy);
      return copy as A;
    }
  }
  return snapshot_copy_cohortIntel(value, new WeakMap()) as A;
}
/** @throws {never} */
export function snapshot_cache_set_cohortIntel<S>(cache: Map<string, { readonly raw: string; readonly state: S }>, key: string, raw: string, state: S): void {
  cache.delete(key);
  cache.set(key, { raw, state });
  if (cache.size > 128) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}
/** @throws {never} */
function adapter_prove_cohortIntel<A, B extends { readonly type: string }>(state: A, event: B): adapter_runtime.Proven<A, "cohortIntel", B> { return adapter_runtime.prove("cohortIntel", state, event); }

import * as adapter_codec from "effect/Schema";

const adapter_int = adapter_codec.Int.check(adapter_codec.isBetween({ minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }));
const adapter_schema_FreshnessStatus: adapter_codec.Codec<T.FreshnessStatus> = adapter_codec.Literals(["Current","Behind","Overdue"]);
const adapter_schema_CohortFlowEvent: adapter_codec.Codec<T.CohortFlowEvent> = adapter_codec.Struct({ isProven: adapter_codec.Boolean, isBuy: adapter_codec.Boolean, volumeCents: adapter_int, tradeTs: adapter_int });
const adapter_schema_CohortIntelState: adapter_codec.Codec<T.CohortIntelState> = adapter_codec.Struct({ freshness: adapter_schema_FreshnessStatus, stateUpdatedAt: adapter_int, nextStateUpdateAt: adapter_int, clientSyncedAt: adapter_int, windowSec: adapter_int, clock: adapter_int, provenBuyCents: adapter_int, provenSellCents: adapter_int, provenFlowCount: adapter_int, botBuyCents: adapter_int, botSellCents: adapter_int, botFlowCount: adapter_int });
const adapter_schema_ValidWindowSec: adapter_codec.Codec<T.ValidWindowSec> = (adapter_int.check(adapter_codec.makeFilter((held) => validWindowSec(held))) as unknown as adapter_codec.Codec<T.ValidWindowSec>);
const adapter_schema_Event: adapter_codec.Codec<T.Event> = adapter_codec.Union([adapter_codec.Struct({ type: adapter_codec.Literal("advanceSnapshot"), newStateAt: adapter_int, newNextAt: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("ackClientSync"), syncedAt: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("markOverdue"), now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("setRecencyWindow"), w: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("recordCohortFlow"), flow: adapter_schema_CohortFlowEvent, now: adapter_int })]);
/**
 * A Schema for each type of gen/cohortIntel.ts, by the type's name: a value of that type as `parseEvent` and `parseState`
 * take one (whole numbers held exactly, sets that hold nothing twice), to decode, encode or generate. A state also
 * satisfies every `always` rule, which only `decodeState` checks.
 */
export const Schemas = { FreshnessStatus: adapter_schema_FreshnessStatus, CohortFlowEvent: adapter_schema_CohortFlowEvent, CohortIntelState: adapter_schema_CohortIntelState, ValidWindowSec: adapter_schema_ValidWindowSec, Event: adapter_schema_Event };
export const StandardSchemas = { FreshnessStatus: adapter_codec.toStandardSchemaV1(adapter_schema_FreshnessStatus), CohortFlowEvent: adapter_codec.toStandardSchemaV1(adapter_schema_CohortFlowEvent), CohortIntelState: adapter_codec.toStandardSchemaV1(adapter_schema_CohortIntelState), ValidWindowSec: adapter_codec.toStandardSchemaV1(adapter_schema_ValidWindowSec), Event: adapter_codec.toStandardSchemaV1(adapter_schema_Event) } as const;
export const StandardJsonSchemas = { FreshnessStatus: adapter_codec.toStandardJSONSchemaV1(adapter_schema_FreshnessStatus), CohortFlowEvent: adapter_codec.toStandardJSONSchemaV1(adapter_schema_CohortFlowEvent), CohortIntelState: adapter_codec.toStandardJSONSchemaV1(adapter_schema_CohortIntelState), ValidWindowSec: adapter_codec.toStandardJSONSchemaV1(adapter_schema_ValidWindowSec), Event: adapter_codec.toStandardJSONSchemaV1(adapter_schema_Event) } as const;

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
export class Rejected extends Data.TaggedError("Rejected")<{ readonly event: T.Event; readonly state: T.CohortIntelState }> {}
/** An untrusted value that is not an event. */
export class NotAnEvent extends Data.TaggedError("NotAnEvent")<{ readonly input: unknown }> {}
/** An untrusted value that is not a state satisfying every `always` rule. */
export class NotAState extends Data.TaggedError("NotAState")<{ readonly input: unknown }> {}

/** `parseEvent`, failing where it returns undefined. */
export function decodeEvent(input: unknown): Effect.Effect<T.Event, NotAnEvent> {
  return Effect.suspend(() => {
    const event = parseEvent(input);
    return event === undefined ? Effect.fail(new NotAnEvent({ input })) : Effect.succeed(snapshot_cohortIntel(event));
  });
}

/** `parseState`, failing where it returns undefined. */
export function decodeState(input: unknown): Effect.Effect<T.CohortIntelState, NotAState> {
  return Effect.suspend(() => {
    const parsed = parseState(input);
    return parsed === undefined ? Effect.fail(new NotAState({ input })) : Effect.succeed(snapshot_cohortIntel(parsed));
  });
}

/** `step`, failing where `enabled` refuses the event instead of leaving the state unchanged. What it returns proves the event was accepted. */
export function apply<E extends T.Event>(current: T.CohortIntelState, event: E): Effect.Effect<adapter_runtime.Proven<T.CohortIntelState, "cohortIntel", E>, Rejected> {
  return Effect.suspend(() => {
    if (!enabled(current, event)) return Effect.fail(new Rejected({ event, state: current }));
    return Effect.succeed(adapter_prove_cohortIntel(step(current, event), event));
  });
}

/** The state, and the one way to change it: an event the rules allow, applied before the next is looked at. */
export namespace Machine {
  export interface Shape {
    /** The state the Machine was made with, or the last one an event sent to it led to; then each one an event sent to it leads to. */
    readonly changes: Stream.Stream<T.CohortIntelState>;
    /** The state as it is kept now. */
    get(): Effect.Effect<T.CohortIntelState>;
    /** An event already parsed. An optional source check runs under the writer immediately before saving. A value from outside goes through `receive`. */
    send<E extends T.Event>(event: E, isCurrent?: (state: T.CohortIntelState) => boolean): Effect.Effect<adapter_runtime.Proven<T.CohortIntelState, "cohortIntel", E>, Rejected>;
    receive(input: unknown): Effect.Effect<adapter_runtime.Proven<T.CohortIntelState, "cohortIntel", T.Event>, NotAnEvent | Rejected>;
  }
}
export class Machine extends Context.Service<Machine, Machine.Shape>()("@solaswarm/swarm-machine/spec/cohortIntel/index.md#Machine") {}

function snapshot_machine_cohortIntel<E>(load: () => Effect.Effect<T.CohortIntelState, E>, keep: (next: T.CohortIntelState) => Effect.Effect<void>, peek: () => Effect.Effect<T.CohortIntelState, E>): Effect.Effect<Machine.Shape, E> {
  return Effect.gen(function* () {
    const shown = yield* SubscriptionRef.make(snapshot_in_cohortIntel(yield* load()));
    function send<E2 extends T.Event>(event: E2, isCurrent?: (state: T.CohortIntelState) => boolean): Effect.Effect<adapter_runtime.Proven<T.CohortIntelState, "cohortIntel", E2>, Rejected> {
      const input = snapshot_in_cohortIntel({ event });
      return Effect.uninterruptible(
        SubscriptionRef.modifyEffect(shown, () => Effect.gen(function* () {
          const current = snapshot_in_cohortIntel(yield* Effect.orDie(load()));
          if (!enabled(current, input.event)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
          const next = snapshot_cohortIntel(step(current, input.event));
          const nextState = next;
          const save = Effect.gen(function* () {
            if (isCurrent && !isCurrent(current)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
            yield* keep(nextState);
          });
          yield* isCurrent ? Effect.provideService(save, PreventSchedulerYield, true) : save;
          return [snapshot_cohortIntel(adapter_prove_cohortIntel(next, input.event)), nextState] as const;
        })),
      );
    }
    return {
      changes: SubscriptionRef.changes(shown),
      get: () => Effect.map(Effect.orDie(peek()), (s) => snapshot_in_cohortIntel(s)),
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
export function machineOver<E>(load: () => Effect.Effect<T.CohortIntelState, E>, keep: (next: T.CohortIntelState) => Effect.Effect<void>): Effect.Effect<Machine.Shape, E> {
  return snapshot_machine_cohortIntel(load, keep, load);
}

/** A Machine in memory, from `initial` or a state `decodeState` returned. */
export function machine(start: T.CohortIntelState = initial): Layer.Layer<Machine> {
  return Layer.effect(Machine, Effect.gen(function* () {
    const kept = yield* Ref.make(start === initial ? snapshot_cohortIntel(start) : snapshot_in_cohortIntel(start));
    return yield* machineOver(() => Ref.get(kept), (next) => Ref.set(kept, next));
  }));
}

const snapshot_cache_cohortIntel = new WeakMap<object, Map<string, { readonly raw: string; readonly state: T.CohortIntelState }>>();

/**
 * A Machine kept in the KeyValueStore under `key`, as JSON: each event is applied to what is stored there when it
 * is sent, read through `decodeState`, or to `start` where nothing is, so that a state another page or program
 * stored since is stepped from, never written over. What is stored and is not a state fails the layer with NotAState,
 * and a later `send` dies on it, so that it is never written over either. Each state an event leads to is stored
 * before `send` returns: where the store does not take it, `send` dies and the state stays as it was.
 */
export function stored(key: string, start: T.CohortIntelState = initial) {
  return Layer.effect(Machine, Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const fallback = start === initial ? snapshot_cohortIntel(start) : snapshot_in_cohortIntel(start);
    let entries = snapshot_cache_cohortIntel.get(store);
    if (entries === undefined) {
      entries = new Map();
      snapshot_cache_cohortIntel.set(store, entries);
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
          snapshot_cache_set_cohortIntel(cache, key, found, cached.state);
          return { raw: found as string | undefined, state: cached.state };
        }
        cache.delete(key);
        const parsed = yield* Effect.try({ try: () => JSON.parse(found) as unknown, catch: () => new NotAState({ input: found }) });
        const decoded = yield* decodeState(parsed);
        snapshot_cache_set_cohortIntel(cache, key, found, decoded);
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
    function keep(next: T.CohortIntelState) {
      return Effect.gen(function* () {
        const cached = cache.get(key);
        if (loadedRaw !== undefined && cached !== undefined && cached.raw === loadedRaw && Object.is(cached.state, next)) return;
        const raw = JSON.stringify(next);
        if (loadedRaw !== undefined && loadedRaw === raw) {
          snapshot_cache_set_cohortIntel(cache, key, raw, next);
          return;
        }
        yield* Effect.orDie(store.set(key, raw));
        loadedRaw = raw;
        snapshot_cache_set_cohortIntel(cache, key, raw, next);
      });
    }
    return yield* snapshot_machine_cohortIntel(load, keep, peek);
  }));
}
