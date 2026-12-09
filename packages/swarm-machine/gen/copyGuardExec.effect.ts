// GENERATED from spec/copyGuardExec/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
// gen/copyGuardExec.ts for Effect code: its definitions as functions that throw nothing, a Schema for each of its types, and its state machine as typed failures and a service.
export type * from "./copyGuardExec.ts";
import * as M from "./copyGuardExec.ts";
import type * as T from "./copyGuardExec.ts";
import type { ExecVerdict, TradeSide, SettlementAsset, CopyGuardExecState, Event } from "./copyGuardExec.ts";
import * as adapter_runtime from "./_machine.ts";

/** Domain / Execution fee and liquidity risk constants (spec/copyGuardExec/index.md) @throws {never} */
export const maxPlatformFeeBps: number = M.maxPlatformFeeBps;
/** Domain / Execution fee and liquidity risk constants (spec/copyGuardExec/index.md) @throws {never} */
export const maxRoundTripBps: number = M.maxRoundTripBps;
/** Domain / Execution fee and liquidity risk constants (spec/copyGuardExec/index.md) @throws {never} */
export const maxTransferFeeBps: number = M.maxTransferFeeBps;
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / CopyGuard execution starts Safe with zero fee, no built transaction, and zero counters (spec/copyGuardExec/index.md) @throws {never} */
export const initial: CopyGuardExecState = M.initial;
/** Every `always` rule at once. Holds initially and after every transition. @throws {never} @throws {never} */
export function inv(current: CopyGuardExecState): boolean { return M.inv(current); }
/** Domain / Fee configuration validation predicate (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function validPlatformFee(feeBps: number, feeAccountMatched: boolean): boolean { return M.validPlatformFee(feeBps, feeAccountMatched); }
/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function alwaysFeeBoundedAndAccounted(s: CopyGuardExecState): boolean { return M.alwaysFeeBoundedAndAccounted(s); }
/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function alwaysBuyBlockedNeverExecutes(s: CopyGuardExecState): boolean { return M.alwaysBuyBlockedNeverExecutes(s); }
/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function alwaysHardSellBlockedNeverExecutes(s: CopyGuardExecState): boolean { return M.alwaysHardSellBlockedNeverExecutes(s); }
/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function alwaysSellBlockedImpliesBlocked(s: CopyGuardExecState): boolean { return M.alwaysSellBlockedImpliesBlocked(s); }
/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function alwaysB2bAuditZeroCoinGecko(s: CopyGuardExecState): boolean { return M.alwaysB2bAuditZeroCoinGecko(s); }
/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function alwaysCountersNonNegative(s: CopyGuardExecState): boolean { return M.alwaysCountersNonNegative(s); }
/** Domain / Monotonic counter and justified-refusal step laws (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function stepMonotonicAuditAndExecCounters(before: CopyGuardExecState, after: CopyGuardExecState): boolean { return M.stepMonotonicAuditAndExecCounters(before, after); }
/** Domain / Monotonic counter and justified-refusal step laws (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function stepRefusalOnlyWhenBlocked(before: CopyGuardExecState, after: CopyGuardExecState): boolean { return M.stepRefusalOnlyWhenBlocked(before, after); }
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configuring execution fees enforces the 0..100 bps cap and fee account match (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function canConfigureExecutionFee(s: CopyGuardExecState, feeBps: number, feeAccountMatched: boolean): boolean { return M.canConfigureExecutionFee(s, feeBps, feeAccountMatched); }
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configuring execution fees enforces the 0..100 bps cap and fee account match (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function configureExecutionFee(s: CopyGuardExecState, feeBps: number, feeAccountMatched: boolean): CopyGuardExecState { return M.configureExecutionFee(s, feeBps, feeAccountMatched); }
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Recording a B2B audit requires zero CoinGecko credits and updates verdict and counters (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function canRecordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: boolean, cgCreditsUsed: number): boolean { return M.canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed); }
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Recording a B2B audit requires zero CoinGecko credits and updates verdict and counters (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function recordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: boolean, cgCreditsUsed: number): CopyGuardExecState { return M.recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed); }
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configured commercial fees and zero-credit B2B audits are both reachable (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function sometimesFeeConfigured(s: CopyGuardExecState): boolean { return M.sometimesFeeConfigured(s); }
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configured commercial fees and zero-credit B2B audits are both reachable (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function sometimesB2bAuditRecorded(s: CopyGuardExecState): boolean { return M.sometimesB2bAuditRecorded(s); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Preparing a gated swap enforces BuyGuard on buys, ExitGuard on sells, and valid bounded fee (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function canPrepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean, feeBps: number, feeAccountMatched: boolean): boolean { return M.canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Preparing a gated swap enforces BuyGuard on buys, ExitGuard on sells, and valid bounded fee (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function prepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean, feeBps: number, feeAccountMatched: boolean): CopyGuardExecState { return M.prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Refusing a blocked swap enforces BuyGuard or ExitGuard refusal, disables execution, and increments refusals (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function canRefuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean): boolean { return M.canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Refusing a blocked swap enforces BuyGuard or ExitGuard refusal, disables execution, and increments refusals (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function refuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean): CopyGuardExecState { return M.refuseBlockedSwap(s, side, settlement, verdict, sellBlocked); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function sometimesGatedSwapPrepared(s: CopyGuardExecState): boolean { return M.sometimesGatedSwapPrepared(s); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function sometimesBlockedSwapRefused(s: CopyGuardExecState): boolean { return M.sometimesBlockedSwapRefused(s); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function sometimesCautionSellSolPrepared(s: CopyGuardExecState): boolean { return M.sometimesCautionSellSolPrepared(s); }
/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} @throws {never} */
export function sometimesSalvageSellOnBuyBlockedPrepared(s: CopyGuardExecState): boolean { return M.sometimesSalvageSellOnBuyBlockedPrepared(s); }
/** Do the rules allow this event in this state? @throws {never} @throws {never} */
export function enabled(current: CopyGuardExecState, event: Event): boolean { return M.enabled(current, event); }
/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} @throws {never} */
export function step(current: CopyGuardExecState, event: Event): CopyGuardExecState { return M.step(current, event); }
/** Turn an untrusted value into an event, or undefined if it is not one. Use it wherever events enter the program: the proofs assume whole numbers and plain data, and this is what makes that true. The result is a fresh copy with exactly the fields the event has, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseEvent(x: unknown): Event | undefined { return M.parseEvent(x); }
/** Turn an untrusted value, such as a state loaded from storage, into a state, or undefined if it is not one. It must have exactly the state's shape (no other fields, whole numbers within their declared bounds, sets that hold nothing twice, prototype-free maps) and satisfy every `always` rule. The result is a fresh copy, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseState(x: unknown): CopyGuardExecState | undefined { return M.parseState(x); }
const snapshot_frozen_copyGuardExec = new WeakSet<object>();
/** @throws {never} */
export function snapshot_copyGuardExec<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_copyGuardExec.has(value)) return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  snapshot_frozen_copyGuardExec.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) snapshot_copyGuardExec(value[i]);
  } else {
    for (const key of Object.keys(value)) snapshot_copyGuardExec((value as Record<string, unknown>)[key]);
  }
  return value;
}
function snapshot_copy_copyGuardExec(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== "object" || snapshot_frozen_copyGuardExec.has(value)) return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  if (Array.isArray(value)) {
    const copy: unknown[] = new Array(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i++) copy[i] = snapshot_copy_copyGuardExec(value[i], seen);
    Object.freeze(copy);
    snapshot_frozen_copyGuardExec.add(copy);
    return copy;
  }
  const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const item = snapshot_copy_copyGuardExec((value as Record<string, unknown>)[key], seen);
    if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
    else copy[key] = item;
  }
  Object.freeze(copy);
  snapshot_frozen_copyGuardExec.add(copy);
  return copy;
}
/** @throws {never} */
export function snapshot_in_copyGuardExec<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_copyGuardExec.has(value)) return value;
  if (!Array.isArray(value)) {
    const keys = Object.keys(value);
    let flat = true;
    for (const key of keys) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== null && typeof item === "object" && !snapshot_frozen_copyGuardExec.has(item)) { flat = false; break; }
    }
    if (flat) {
      const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
      for (const key of keys) {
        const item = (value as Record<string, unknown>)[key];
        if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
        else copy[key] = item;
      }
      Object.freeze(copy);
      snapshot_frozen_copyGuardExec.add(copy);
      return copy as A;
    }
  }
  return snapshot_copy_copyGuardExec(value, new WeakMap()) as A;
}
/** @throws {never} */
export function snapshot_cache_set_copyGuardExec<S>(cache: Map<string, { readonly raw: string; readonly state: S }>, key: string, raw: string, state: S): void {
  cache.delete(key);
  cache.set(key, { raw, state });
  if (cache.size > 128) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}
/** @throws {never} */
function adapter_prove_copyGuardExec<A, B extends { readonly type: string }>(state: A, event: B): adapter_runtime.Proven<A, "copyGuardExec", B> { return adapter_runtime.prove("copyGuardExec", state, event); }

import * as adapter_codec from "effect/Schema";

const adapter_int = adapter_codec.Int.check(adapter_codec.isBetween({ minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }));
const adapter_schema_ExecVerdict: adapter_codec.Codec<T.ExecVerdict> = adapter_codec.Literals(["Safe","Caution","Unmeasured","Blocked"]);
const adapter_schema_TradeSide: adapter_codec.Codec<T.TradeSide> = adapter_codec.Literals(["Buy","Sell"]);
const adapter_schema_SettlementAsset: adapter_codec.Codec<T.SettlementAsset> = adapter_codec.Literals(["Usdc","Sol"]);
const adapter_schema_CopyGuardExecState: adapter_codec.Codec<T.CopyGuardExecState> = adapter_codec.Struct({ verdict: adapter_schema_ExecVerdict, sellBlocked: adapter_codec.Boolean, lastSide: adapter_schema_TradeSide, lastSettlement: adapter_schema_SettlementAsset, platformFeeBps: adapter_int, feeAccountMatched: adapter_codec.Boolean, canExecute: adapter_codec.Boolean, txBuilt: adapter_codec.Boolean, auditCount: adapter_int, b2bAuditCoingeckoCredits: adapter_int, blockedRefusalCount: adapter_int, simExecutionCount: adapter_int });
const adapter_schema_Event: adapter_codec.Codec<T.Event> = adapter_codec.Union([adapter_codec.Struct({ type: adapter_codec.Literal("configureExecutionFee"), feeBps: adapter_int, feeAccountMatched: adapter_codec.Boolean }), adapter_codec.Struct({ type: adapter_codec.Literal("recordB2bAudit"), verdict: adapter_schema_ExecVerdict, sellBlocked: adapter_codec.Boolean, cgCreditsUsed: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("prepareGatedSwap"), side: adapter_schema_TradeSide, settlement: adapter_schema_SettlementAsset, verdict: adapter_schema_ExecVerdict, sellBlocked: adapter_codec.Boolean, feeBps: adapter_int, feeAccountMatched: adapter_codec.Boolean }), adapter_codec.Struct({ type: adapter_codec.Literal("refuseBlockedSwap"), side: adapter_schema_TradeSide, settlement: adapter_schema_SettlementAsset, verdict: adapter_schema_ExecVerdict, sellBlocked: adapter_codec.Boolean })]);
/**
 * A Schema for each type of gen/copyGuardExec.ts, by the type's name: a value of that type as `parseEvent` and `parseState`
 * take one (whole numbers held exactly, sets that hold nothing twice), to decode, encode or generate. A state also
 * satisfies every `always` rule, which only `decodeState` checks.
 */
export const Schemas = { ExecVerdict: adapter_schema_ExecVerdict, TradeSide: adapter_schema_TradeSide, SettlementAsset: adapter_schema_SettlementAsset, CopyGuardExecState: adapter_schema_CopyGuardExecState, Event: adapter_schema_Event };
export const StandardSchemas = { ExecVerdict: adapter_codec.toStandardSchemaV1(adapter_schema_ExecVerdict), TradeSide: adapter_codec.toStandardSchemaV1(adapter_schema_TradeSide), SettlementAsset: adapter_codec.toStandardSchemaV1(adapter_schema_SettlementAsset), CopyGuardExecState: adapter_codec.toStandardSchemaV1(adapter_schema_CopyGuardExecState), Event: adapter_codec.toStandardSchemaV1(adapter_schema_Event) } as const;
export const StandardJsonSchemas = { ExecVerdict: adapter_codec.toStandardJSONSchemaV1(adapter_schema_ExecVerdict), TradeSide: adapter_codec.toStandardJSONSchemaV1(adapter_schema_TradeSide), SettlementAsset: adapter_codec.toStandardJSONSchemaV1(adapter_schema_SettlementAsset), CopyGuardExecState: adapter_codec.toStandardJSONSchemaV1(adapter_schema_CopyGuardExecState), Event: adapter_codec.toStandardJSONSchemaV1(adapter_schema_Event) } as const;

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
export class Rejected extends Data.TaggedError("Rejected")<{ readonly event: T.Event; readonly state: T.CopyGuardExecState }> {}
/** An untrusted value that is not an event. */
export class NotAnEvent extends Data.TaggedError("NotAnEvent")<{ readonly input: unknown }> {}
/** An untrusted value that is not a state satisfying every `always` rule. */
export class NotAState extends Data.TaggedError("NotAState")<{ readonly input: unknown }> {}

/** `parseEvent`, failing where it returns undefined. */
export function decodeEvent(input: unknown): Effect.Effect<T.Event, NotAnEvent> {
  return Effect.suspend(() => {
    const event = parseEvent(input);
    return event === undefined ? Effect.fail(new NotAnEvent({ input })) : Effect.succeed(snapshot_copyGuardExec(event));
  });
}

/** `parseState`, failing where it returns undefined. */
export function decodeState(input: unknown): Effect.Effect<T.CopyGuardExecState, NotAState> {
  return Effect.suspend(() => {
    const parsed = parseState(input);
    return parsed === undefined ? Effect.fail(new NotAState({ input })) : Effect.succeed(snapshot_copyGuardExec(parsed));
  });
}

/** `step`, failing where `enabled` refuses the event instead of leaving the state unchanged. What it returns proves the event was accepted. */
export function apply<E extends T.Event>(current: T.CopyGuardExecState, event: E): Effect.Effect<adapter_runtime.Proven<T.CopyGuardExecState, "copyGuardExec", E>, Rejected> {
  return Effect.suspend(() => {
    if (!enabled(current, event)) return Effect.fail(new Rejected({ event, state: current }));
    return Effect.succeed(adapter_prove_copyGuardExec(step(current, event), event));
  });
}

/** The state, and the one way to change it: an event the rules allow, applied before the next is looked at. */
export namespace Machine {
  export interface Shape {
    /** The state the Machine was made with, or the last one an event sent to it led to; then each one an event sent to it leads to. */
    readonly changes: Stream.Stream<T.CopyGuardExecState>;
    /** The state as it is kept now. */
    get(): Effect.Effect<T.CopyGuardExecState>;
    /** An event already parsed. An optional source check runs under the writer immediately before saving. A value from outside goes through `receive`. */
    send<E extends T.Event>(event: E, isCurrent?: (state: T.CopyGuardExecState) => boolean): Effect.Effect<adapter_runtime.Proven<T.CopyGuardExecState, "copyGuardExec", E>, Rejected>;
    receive(input: unknown): Effect.Effect<adapter_runtime.Proven<T.CopyGuardExecState, "copyGuardExec", T.Event>, NotAnEvent | Rejected>;
  }
}
export class Machine extends Context.Service<Machine, Machine.Shape>()("@solaswarm/swarm-machine/spec/copyGuardExec/index.md#Machine") {}

function snapshot_machine_copyGuardExec<E>(load: () => Effect.Effect<T.CopyGuardExecState, E>, keep: (next: T.CopyGuardExecState) => Effect.Effect<void>, peek: () => Effect.Effect<T.CopyGuardExecState, E>): Effect.Effect<Machine.Shape, E> {
  return Effect.gen(function* () {
    const shown = yield* SubscriptionRef.make(snapshot_in_copyGuardExec(yield* load()));
    function send<E2 extends T.Event>(event: E2, isCurrent?: (state: T.CopyGuardExecState) => boolean): Effect.Effect<adapter_runtime.Proven<T.CopyGuardExecState, "copyGuardExec", E2>, Rejected> {
      const input = snapshot_in_copyGuardExec({ event });
      return Effect.uninterruptible(
        SubscriptionRef.modifyEffect(shown, () => Effect.gen(function* () {
          const current = snapshot_in_copyGuardExec(yield* Effect.orDie(load()));
          if (!enabled(current, input.event)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
          const next = snapshot_copyGuardExec(step(current, input.event));
          const nextState = next;
          const save = Effect.gen(function* () {
            if (isCurrent && !isCurrent(current)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
            yield* keep(nextState);
          });
          yield* isCurrent ? Effect.provideService(save, PreventSchedulerYield, true) : save;
          return [snapshot_copyGuardExec(adapter_prove_copyGuardExec(next, input.event)), nextState] as const;
        })),
      );
    }
    return {
      changes: SubscriptionRef.changes(shown),
      get: () => Effect.map(Effect.orDie(peek()), (s) => snapshot_in_copyGuardExec(s)),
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
export function machineOver<E>(load: () => Effect.Effect<T.CopyGuardExecState, E>, keep: (next: T.CopyGuardExecState) => Effect.Effect<void>): Effect.Effect<Machine.Shape, E> {
  return snapshot_machine_copyGuardExec(load, keep, load);
}

/** A Machine in memory, from `initial` or a state `decodeState` returned. */
export function machine(start: T.CopyGuardExecState = initial): Layer.Layer<Machine> {
  return Layer.effect(Machine, Effect.gen(function* () {
    const kept = yield* Ref.make(start === initial ? snapshot_copyGuardExec(start) : snapshot_in_copyGuardExec(start));
    return yield* machineOver(() => Ref.get(kept), (next) => Ref.set(kept, next));
  }));
}

const snapshot_cache_copyGuardExec = new WeakMap<object, Map<string, { readonly raw: string; readonly state: T.CopyGuardExecState }>>();

/**
 * A Machine kept in the KeyValueStore under `key`, as JSON: each event is applied to what is stored there when it
 * is sent, read through `decodeState`, or to `start` where nothing is, so that a state another page or program
 * stored since is stepped from, never written over. What is stored and is not a state fails the layer with NotAState,
 * and a later `send` dies on it, so that it is never written over either. Each state an event leads to is stored
 * before `send` returns: where the store does not take it, `send` dies and the state stays as it was.
 */
export function stored(key: string, start: T.CopyGuardExecState = initial) {
  return Layer.effect(Machine, Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const fallback = start === initial ? snapshot_copyGuardExec(start) : snapshot_in_copyGuardExec(start);
    let entries = snapshot_cache_copyGuardExec.get(store);
    if (entries === undefined) {
      entries = new Map();
      snapshot_cache_copyGuardExec.set(store, entries);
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
          snapshot_cache_set_copyGuardExec(cache, key, found, cached.state);
          return { raw: found as string | undefined, state: cached.state };
        }
        cache.delete(key);
        const parsed = yield* Effect.try({ try: () => JSON.parse(found) as unknown, catch: () => new NotAState({ input: found }) });
        const decoded = yield* decodeState(parsed);
        snapshot_cache_set_copyGuardExec(cache, key, found, decoded);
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
    function keep(next: T.CopyGuardExecState) {
      return Effect.gen(function* () {
        const cached = cache.get(key);
        if (loadedRaw !== undefined && cached !== undefined && cached.raw === loadedRaw && Object.is(cached.state, next)) return;
        const raw = JSON.stringify(next);
        if (loadedRaw !== undefined && loadedRaw === raw) {
          snapshot_cache_set_copyGuardExec(cache, key, raw, next);
          return;
        }
        yield* Effect.orDie(store.set(key, raw));
        loadedRaw = raw;
        snapshot_cache_set_copyGuardExec(cache, key, raw, next);
      });
    }
    return yield* snapshot_machine_copyGuardExec(load, keep, peek);
  }));
}
