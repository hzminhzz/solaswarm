// GENERATED from spec/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
// gen/index.ts for Effect code: its definitions as functions that throw nothing, a Schema for each of its types, and its state machine as typed failures and a service.
export type * from "./index.ts";
import * as M from "./index.ts";
import type * as T from "./index.ts";
import type { SwarmPhase, SwarmDirection, EpistemicVerdict, SmartWallet, LiquidityGate, SwarmFormation, ValidSmartWallet, ValidLiquidityGate, Event } from "./index.ts";
import * as adapter_runtime from "./_machine.ts";

/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minDecidedTokens: number = M.minDecidedTokens;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minRealizedPnlCents: number = M.minRealizedPnlCents;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minProfitFactorBps: number = M.minProfitFactorBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxAnomalousBps: number = M.maxAnomalousBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minAvgHoldSec: number = M.minAvgHoldSec;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minTradesPerDay: number = M.minTradesPerDay;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxTradesPerDay: number = M.maxTradesPerDay;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minLedgerCoverageBps: number = M.minLedgerCoverageBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxTop1ConcentrationBps: number = M.maxTop1ConcentrationBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minRecentClosedLots14d: number = M.minRecentClosedLots14d;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxHeldBagDrawdownBps: number = M.maxHeldBagDrawdownBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minArrivalVolumeCents: number = M.minArrivalVolumeCents;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minClusters: number = M.minClusters;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minWindowSec: number = M.minWindowSec;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxWindowSec: number = M.maxWindowSec;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const defaultWindowSec: number = M.defaultWindowSec;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minReserveCents: number = M.minReserveCents;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxRoundTripImpactBps: number = M.maxRoundTripImpactBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxHash: number = M.maxHash;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const minOutcomeReturnBps: number = M.minOutcomeReturnBps;
/** Domain / Policy thresholds and bounds (spec/index.md) @throws {never} */
export const maxOutcomeReturnBps: number = M.maxOutcomeReturnBps;
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / A new token formation starts cleanly in Quiet (spec/index.md) @throws {never} */
export const initial: SwarmFormation = M.initial;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const walletA: SmartWallet = M.walletA;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const walletB: SmartWallet = M.walletB;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const walletC: SmartWallet = M.walletC;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const sybilOfA: SmartWallet = M.sybilOfA;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const duplicateWalletA: SmartWallet = M.duplicateWalletA;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const negativePnlWallet: SmartWallet = M.negativePnlWallet;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const arbBotWallet: SmartWallet = M.arbBotWallet;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const partialOffDexWallet: SmartWallet = M.partialOffDexWallet;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const unmeasuredWallet: SmartWallet = M.unmeasuredWallet;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const safeLiquidityGate: LiquidityGate = M.safeLiquidityGate;
/** Domain: Simulation Bounds and Witnesses / Simulator parameter domains and deterministic reachability witnesses (spec/index.md) @throws {never} */
export const frozenToken2022Gate: LiquidityGate = M.frozenToken2022Gate;
/** Every `always` rule at once. Holds initially and after every transition. @throws {never} @throws {never} */
export function inv(current: SwarmFormation): boolean { return M.inv(current); }
/** Domain / Validated smart wallet and liquidity gate checks (spec/index.md) @throws {never} @throws {never} */
export function validSmartWallet(w: SmartWallet): w is ValidSmartWallet { return M.validSmartWallet(w); }
/** Domain / Validated smart wallet and liquidity gate checks (spec/index.md) @throws {never} @throws {never} */
export function validLiquidityGate(g: LiquidityGate): g is ValidLiquidityGate { return M.validLiquidityGate(g); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysQuietClean(s: SwarmFormation): boolean { return M.alwaysQuietClean(s); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysPnLGatedWallets(s: SwarmFormation): boolean { return M.alwaysPnLGatedWallets(s); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysClusterCountersConsistent(s: SwarmFormation): boolean { return M.alwaysClusterCountersConsistent(s); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysProofWallIndexConsistent(s: SwarmFormation): boolean { return M.alwaysProofWallIndexConsistent(s); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysProofWallLiquidityAndToken2022(s: SwarmFormation): boolean { return M.alwaysProofWallLiquidityAndToken2022(s); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysOutcomeConsistency(s: SwarmFormation): boolean { return M.alwaysOutcomeConsistency(s); }
/** Domain / Inductive safety invariants (spec/index.md) @throws {never} @throws {never} */
export function alwaysClockAndWindowValid(s: SwarmFormation): boolean { return M.alwaysClockAndWindowValid(s); }
/** Domain / Monotonic clock, write-once Proof Wall, and terminal immutability (spec/index.md) @throws {never} @throws {never} */
export function stepClockMonotonic(before: SwarmFormation, after: SwarmFormation): boolean { return M.stepClockMonotonic(before, after); }
/** Domain / Monotonic clock, write-once Proof Wall, and terminal immutability (spec/index.md) @throws {never} @throws {never} */
export function stepTerminalImmutable(before: SwarmFormation, after: SwarmFormation): boolean { return M.stepTerminalImmutable(before, after); }
/** Domain / Monotonic clock, write-once Proof Wall, and terminal immutability (spec/index.md) @throws {never} @throws {never} */
export function stepProofWallWriteOnce(before: SwarmFormation, after: SwarmFormation): boolean { return M.stepProofWallWriteOnce(before, after); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Opening a watch requires a valid PnL-gated smart wallet, minimum arrival volume, and in-window trade timestamp (spec/index.md) @throws {never} @throws {never} */
export function canOpenWatch(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: number, tradeTs: number, now: number): boolean { return M.canOpenWatch(s, wallet, arrivalVolumeCents, tradeTs, now); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Opening a watch requires a valid PnL-gated smart wallet, minimum arrival volume, and in-window trade timestamp (spec/index.md) @throws {never} @throws {never} */
export function openWatch(s: SwarmFormation, wallet: SmartWallet, dir: SwarmDirection, arrivalVolumeCents: number, tradeTs: number, now: number): SwarmFormation { return M.openWatch(s, wallet, dir, arrivalVolumeCents, tradeTs, now); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Recording an independent entry requires below-quorum count, minimum volume, distinct wallet/cluster, and active window (spec/index.md) @throws {never} @throws {never} */
export function canRecordQualifiedEntry(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: number, tradeTs: number, now: number): boolean { return M.canRecordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Recording an independent entry requires below-quorum count, minimum volume, distinct wallet/cluster, and active window (spec/index.md) @throws {never} @throws {never} */
export function recordQualifiedEntry(s: SwarmFormation, wallet: SmartWallet, arrivalVolumeCents: number, tradeTs: number, now: number): SwarmFormation { return M.recordQualifiedEntry(s, wallet, arrivalVolumeCents, tradeTs, now); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Flagging a Sybil or duplicate cluster never inflates independent cluster counts (spec/index.md) @throws {never} @throws {never} */
export function canFlagSybilCluster(s: SwarmFormation, now: number): boolean { return M.canFlagSybilCluster(s, now); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Flagging a Sybil or duplicate cluster never inflates independent cluster counts (spec/index.md) @throws {never} @throws {never} */
export function flagSybilCluster(s: SwarmFormation, now: number): SwarmFormation { return M.flagSybilCluster(s, now); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Flagging a Sybil or duplicate cluster never inflates independent cluster counts (spec/index.md) @throws {never} @throws {never} */
export function stepEntryRules(before: SwarmFormation, via: string, after: SwarmFormation): boolean { return M.stepEntryRules(before, via, after); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable (spec/index.md) @throws {never} @throws {never} */
export function sometimesWatching(s: SwarmFormation): boolean { return M.sometimesWatching(s); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable (spec/index.md) @throws {never} @throws {never} */
export function sometimesSybilFlagged(s: SwarmFormation): boolean { return M.sometimesSybilFlagged(s); }
/** Story: PnL-Gated Watch Opening and Independent Cluster Accumulation / Multi-cluster watching, out-of-order arrivals, and Sybil flagging are reachable (spec/index.md) @throws {never} @throws {never} */
export function sometimesOutOfOrderArrivalAccepted(s: SwarmFormation): boolean { return M.sometimesOutOfOrderArrivalAccepted(s); }
/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} @throws {never} */
export function canPromoteSwarm(s: SwarmFormation, gate: LiquidityGate, now: number): boolean { return M.canPromoteSwarm(s, gate, now); }
/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} @throws {never} */
export function promoteSwarm(s: SwarmFormation, gate: LiquidityGate, now: number): SwarmFormation { return M.promoteSwarm(s, gate, now); }
/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} @throws {never} */
export function stepPromoteWritesProofWall(before: SwarmFormation, via: string, after: SwarmFormation): boolean { return M.stepPromoteWritesProofWall(before, via, after); }
/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} @throws {never} */
export function sometimesConfirmed(s: SwarmFormation): boolean { return M.sometimesConfirmed(s); }
/** Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall / Promoting a swarm requires cluster quorum, valid liquidity/Token-2022 gate, and unexpired window (spec/index.md) @throws {never} @throws {never} */
export function sometimesConfirmedDespiteSybilNoise(s: SwarmFormation): boolean { return M.sometimesConfirmedDespiteSybilNoise(s); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Invalidating an unconfirmed watch leaves the Proof Wall untouched (spec/index.md) @throws {never} @throws {never} */
export function canInvalidateSwarm(s: SwarmFormation, now: number): boolean { return M.canInvalidateSwarm(s, now); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Invalidating an unconfirmed watch leaves the Proof Wall untouched (spec/index.md) @throws {never} @throws {never} */
export function invalidateSwarm(s: SwarmFormation, now: number): SwarmFormation { return M.invalidateSwarm(s, now); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Closing a confirmed swarm records realized return and locks Exhausted (spec/index.md) @throws {never} @throws {never} */
export function canCloseSwarmOutcome(s: SwarmFormation, outcomeReturnBps: number, now: number): boolean { return M.canCloseSwarmOutcome(s, outcomeReturnBps, now); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Closing a confirmed swarm records realized return and locks Exhausted (spec/index.md) @throws {never} @throws {never} */
export function closeSwarmOutcome(s: SwarmFormation, outcomeReturnBps: number, now: number): SwarmFormation { return M.closeSwarmOutcome(s, outcomeReturnBps, now); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Halting a confirmed swarm on pause or liquidity rug retains Proof Wall entry and records realized outcome (spec/index.md) @throws {never} @throws {never} */
export function canHaltSwarm(s: SwarmFormation, outcomeReturnBps: number, now: number): boolean { return M.canHaltSwarm(s, outcomeReturnBps, now); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / Halting a confirmed swarm on pause or liquidity rug retains Proof Wall entry and records realized outcome (spec/index.md) @throws {never} @throws {never} */
export function haltSwarm(s: SwarmFormation, outcomeReturnBps: number, now: number): SwarmFormation { return M.haltSwarm(s, outcomeReturnBps, now); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / All terminal outcomes are reachable (spec/index.md) @throws {never} @throws {never} */
export function sometimesInvalidatedBeforeConfirm(s: SwarmFormation): boolean { return M.sometimesInvalidatedBeforeConfirm(s); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / All terminal outcomes are reachable (spec/index.md) @throws {never} @throws {never} */
export function sometimesExhausted(s: SwarmFormation): boolean { return M.sometimesExhausted(s); }
/** Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting / All terminal outcomes are reachable (spec/index.md) @throws {never} @throws {never} */
export function sometimesHaltedAfterConfirm(s: SwarmFormation): boolean { return M.sometimesHaltedAfterConfirm(s); }
/** Do the rules allow this event in this state? @throws {never} @throws {never} */
export function enabled(current: SwarmFormation, event: Event): boolean { return M.enabled(current, event); }
/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} @throws {never} */
export function step(current: SwarmFormation, event: Event): SwarmFormation { return M.step(current, event); }
/** Turn an untrusted value into an event, or undefined if it is not one. Use it wherever events enter the program: the proofs assume whole numbers and plain data, and this is what makes that true. The result is a fresh copy with exactly the fields the event has, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseEvent(x: unknown): Event | undefined { return M.parseEvent(x); }
/** Turn an untrusted value, such as a state loaded from storage, into a state, or undefined if it is not one. It must have exactly the state's shape (no other fields, whole numbers within their declared bounds, sets that hold nothing twice, prototype-free maps) and satisfy every `always` rule. The result is a fresh copy, so nothing the caller keeps can change it afterwards. @throws {never} @throws {never} */
export function parseState(x: unknown): SwarmFormation | undefined { return M.parseState(x); }
const snapshot_frozen_index = new WeakSet<object>();
/** @throws {never} */
export function snapshot_index<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_index.has(value)) return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  snapshot_frozen_index.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) snapshot_index(value[i]);
  } else {
    for (const key of Object.keys(value)) snapshot_index((value as Record<string, unknown>)[key]);
  }
  return value;
}
function snapshot_copy_index(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== "object" || snapshot_frozen_index.has(value)) return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  if (Array.isArray(value)) {
    const copy: unknown[] = new Array(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i++) copy[i] = snapshot_copy_index(value[i], seen);
    Object.freeze(copy);
    snapshot_frozen_index.add(copy);
    return copy;
  }
  const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const item = snapshot_copy_index((value as Record<string, unknown>)[key], seen);
    if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
    else copy[key] = item;
  }
  Object.freeze(copy);
  snapshot_frozen_index.add(copy);
  return copy;
}
/** @throws {never} */
export function snapshot_in_index<A>(value: A): A {
  if (value === null || typeof value !== "object" || snapshot_frozen_index.has(value)) return value;
  if (!Array.isArray(value)) {
    const keys = Object.keys(value);
    let flat = true;
    for (const key of keys) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== null && typeof item === "object" && !snapshot_frozen_index.has(item)) { flat = false; break; }
    }
    if (flat) {
      const copy: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
      for (const key of keys) {
        const item = (value as Record<string, unknown>)[key];
        if (key === "__proto__") Object.defineProperty(copy, key, { value: item, enumerable: true, configurable: true, writable: true });
        else copy[key] = item;
      }
      Object.freeze(copy);
      snapshot_frozen_index.add(copy);
      return copy as A;
    }
  }
  return snapshot_copy_index(value, new WeakMap()) as A;
}
/** @throws {never} */
export function snapshot_cache_set_index<S>(cache: Map<string, { readonly raw: string; readonly state: S }>, key: string, raw: string, state: S): void {
  cache.delete(key);
  cache.set(key, { raw, state });
  if (cache.size > 128) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}
/** @throws {never} */
function adapter_prove_index<A, B extends { readonly type: string }>(state: A, event: B): adapter_runtime.Proven<A, "index", B> { return adapter_runtime.prove("index", state, event); }

import * as adapter_codec from "effect/Schema";

const adapter_int = adapter_codec.Int.check(adapter_codec.isBetween({ minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }));
const adapter_schema_SwarmPhase: adapter_codec.Codec<T.SwarmPhase> = adapter_codec.Literals(["Quiet","Watching","Confirmed","Exhausted","Invalidated"]);
const adapter_schema_SwarmDirection: adapter_codec.Codec<T.SwarmDirection> = adapter_codec.Literals(["Accumulation","Distribution"]);
const adapter_schema_EpistemicVerdict: adapter_codec.Codec<T.EpistemicVerdict> = adapter_codec.Literals(["ActiveVerified","PartialOffDex","Unmeasured","BotOrArb","Fail"]);
const adapter_schema_SmartWallet: adapter_codec.Codec<T.SmartWallet> = adapter_codec.Struct({ decidedTokens: adapter_int, realizedPnlCents: adapter_int, profitFactorBps: adapter_int, anomalousBps: adapter_int, isMarketMakerOrArb: adapter_codec.Boolean, avgHoldSec: adapter_int, tradesPerDay: adapter_int, walletHash: adapter_int, funderClusterHash: adapter_int, epistemicVerdict: adapter_schema_EpistemicVerdict, ledgerCoverageBps: adapter_int, top1ConcentrationBps: adapter_int, recentClosedLots14d: adapter_int, g2CurrencyPass: adapter_codec.Boolean, heldBagDrawdownBps: adapter_int });
const adapter_schema_LiquidityGate: adapter_codec.Codec<T.LiquidityGate> = adapter_codec.Struct({ poolReserveCents: adapter_int, roundTripImpactBps: adapter_int, blockingToken2022Flags: adapter_int, entryPriceMicroUsd: adapter_int, signalHash: adapter_int });
const adapter_schema_SwarmFormation: adapter_codec.Codec<T.SwarmFormation> = adapter_codec.Struct({ phase: adapter_schema_SwarmPhase, direction: adapter_schema_SwarmDirection, observedArrivals: adapter_int, independentClusters: adapter_int, sybilFlags: adapter_int, wallet1Hash: adapter_int, wallet2Hash: adapter_int, cluster1Hash: adapter_int, cluster2Hash: adapter_int, lastWalletHash: adapter_int, lastClusterHash: adapter_int, minDecidedTokensSeen: adapter_int, minRealizedPnlCentsSeen: adapter_int, minProfitFactorBpsSeen: adapter_int, maxAnomalousBpsSeen: adapter_int, minArrivalVolumeCentsSeen: adapter_int, firstEntryAt: adapter_int, lastEntryAt: adapter_int, windowSec: adapter_int, poolReserveCents: adapter_int, roundTripImpactBps: adapter_int, blockingToken2022Flags: adapter_int, entryPriceMicroUsd: adapter_int, confirmedAt: adapter_int, signalHash: adapter_int, proofWallIndex: adapter_int, proofWallCount: adapter_int, outcomeReturnBps: adapter_int, outcomeRecorded: adapter_codec.Boolean, clock: adapter_int });
const adapter_schema_ValidSmartWallet: adapter_codec.Codec<T.ValidSmartWallet> = (adapter_schema_SmartWallet.check(adapter_codec.makeFilter((held) => validSmartWallet(held))) as unknown as adapter_codec.Codec<T.ValidSmartWallet>);
const adapter_schema_ValidLiquidityGate: adapter_codec.Codec<T.ValidLiquidityGate> = (adapter_schema_LiquidityGate.check(adapter_codec.makeFilter((held) => validLiquidityGate(held))) as unknown as adapter_codec.Codec<T.ValidLiquidityGate>);
const adapter_schema_Event: adapter_codec.Codec<T.Event> = adapter_codec.Union([adapter_codec.Struct({ type: adapter_codec.Literal("openWatch"), wallet: adapter_schema_SmartWallet, dir: adapter_schema_SwarmDirection, arrivalVolumeCents: adapter_int, tradeTs: adapter_int, now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("recordQualifiedEntry"), wallet: adapter_schema_SmartWallet, arrivalVolumeCents: adapter_int, tradeTs: adapter_int, now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("flagSybilCluster"), now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("promoteSwarm"), gate: adapter_schema_LiquidityGate, now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("invalidateSwarm"), now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("closeSwarmOutcome"), outcomeReturnBps: adapter_int, now: adapter_int }), adapter_codec.Struct({ type: adapter_codec.Literal("haltSwarm"), outcomeReturnBps: adapter_int, now: adapter_int })]);
/**
 * A Schema for each type of gen/index.ts, by the type's name: a value of that type as `parseEvent` and `parseState`
 * take one (whole numbers held exactly, sets that hold nothing twice), to decode, encode or generate. A state also
 * satisfies every `always` rule, which only `decodeState` checks.
 */
export const Schemas = { SwarmPhase: adapter_schema_SwarmPhase, SwarmDirection: adapter_schema_SwarmDirection, EpistemicVerdict: adapter_schema_EpistemicVerdict, SmartWallet: adapter_schema_SmartWallet, LiquidityGate: adapter_schema_LiquidityGate, SwarmFormation: adapter_schema_SwarmFormation, ValidSmartWallet: adapter_schema_ValidSmartWallet, ValidLiquidityGate: adapter_schema_ValidLiquidityGate, Event: adapter_schema_Event };
export const StandardSchemas = { SwarmPhase: adapter_codec.toStandardSchemaV1(adapter_schema_SwarmPhase), SwarmDirection: adapter_codec.toStandardSchemaV1(adapter_schema_SwarmDirection), EpistemicVerdict: adapter_codec.toStandardSchemaV1(adapter_schema_EpistemicVerdict), SmartWallet: adapter_codec.toStandardSchemaV1(adapter_schema_SmartWallet), LiquidityGate: adapter_codec.toStandardSchemaV1(adapter_schema_LiquidityGate), SwarmFormation: adapter_codec.toStandardSchemaV1(adapter_schema_SwarmFormation), ValidSmartWallet: adapter_codec.toStandardSchemaV1(adapter_schema_ValidSmartWallet), ValidLiquidityGate: adapter_codec.toStandardSchemaV1(adapter_schema_ValidLiquidityGate), Event: adapter_codec.toStandardSchemaV1(adapter_schema_Event) } as const;
export const StandardJsonSchemas = { SwarmPhase: adapter_codec.toStandardJSONSchemaV1(adapter_schema_SwarmPhase), SwarmDirection: adapter_codec.toStandardJSONSchemaV1(adapter_schema_SwarmDirection), EpistemicVerdict: adapter_codec.toStandardJSONSchemaV1(adapter_schema_EpistemicVerdict), SmartWallet: adapter_codec.toStandardJSONSchemaV1(adapter_schema_SmartWallet), LiquidityGate: adapter_codec.toStandardJSONSchemaV1(adapter_schema_LiquidityGate), SwarmFormation: adapter_codec.toStandardJSONSchemaV1(adapter_schema_SwarmFormation), ValidSmartWallet: adapter_codec.toStandardJSONSchemaV1(adapter_schema_ValidSmartWallet), ValidLiquidityGate: adapter_codec.toStandardJSONSchemaV1(adapter_schema_ValidLiquidityGate), Event: adapter_codec.toStandardJSONSchemaV1(adapter_schema_Event) } as const;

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
export class Rejected extends Data.TaggedError("Rejected")<{ readonly event: T.Event; readonly state: T.SwarmFormation }> {}
/** An untrusted value that is not an event. */
export class NotAnEvent extends Data.TaggedError("NotAnEvent")<{ readonly input: unknown }> {}
/** An untrusted value that is not a state satisfying every `always` rule. */
export class NotAState extends Data.TaggedError("NotAState")<{ readonly input: unknown }> {}

/** `parseEvent`, failing where it returns undefined. */
export function decodeEvent(input: unknown): Effect.Effect<T.Event, NotAnEvent> {
  return Effect.suspend(() => {
    const event = parseEvent(input);
    return event === undefined ? Effect.fail(new NotAnEvent({ input })) : Effect.succeed(snapshot_index(event));
  });
}

/** `parseState`, failing where it returns undefined. */
export function decodeState(input: unknown): Effect.Effect<T.SwarmFormation, NotAState> {
  return Effect.suspend(() => {
    const parsed = parseState(input);
    return parsed === undefined ? Effect.fail(new NotAState({ input })) : Effect.succeed(snapshot_index(parsed));
  });
}

/** `step`, failing where `enabled` refuses the event instead of leaving the state unchanged. What it returns proves the event was accepted. */
export function apply<E extends T.Event>(current: T.SwarmFormation, event: E): Effect.Effect<adapter_runtime.Proven<T.SwarmFormation, "index", E>, Rejected> {
  return Effect.suspend(() => {
    if (!enabled(current, event)) return Effect.fail(new Rejected({ event, state: current }));
    return Effect.succeed(adapter_prove_index(step(current, event), event));
  });
}

/** The state, and the one way to change it: an event the rules allow, applied before the next is looked at. */
export namespace Machine {
  export interface Shape {
    /** The state the Machine was made with, or the last one an event sent to it led to; then each one an event sent to it leads to. */
    readonly changes: Stream.Stream<T.SwarmFormation>;
    /** The state as it is kept now. */
    get(): Effect.Effect<T.SwarmFormation>;
    /** An event already parsed. An optional source check runs under the writer immediately before saving. A value from outside goes through `receive`. */
    send<E extends T.Event>(event: E, isCurrent?: (state: T.SwarmFormation) => boolean): Effect.Effect<adapter_runtime.Proven<T.SwarmFormation, "index", E>, Rejected>;
    receive(input: unknown): Effect.Effect<adapter_runtime.Proven<T.SwarmFormation, "index", T.Event>, NotAnEvent | Rejected>;
  }
}
export class Machine extends Context.Service<Machine, Machine.Shape>()("@solaswarm/swarm-machine/spec/index.md#Machine") {}

function snapshot_machine_index<E>(load: () => Effect.Effect<T.SwarmFormation, E>, keep: (next: T.SwarmFormation) => Effect.Effect<void>, peek: () => Effect.Effect<T.SwarmFormation, E>): Effect.Effect<Machine.Shape, E> {
  return Effect.gen(function* () {
    const shown = yield* SubscriptionRef.make(snapshot_in_index(yield* load()));
    function send<E2 extends T.Event>(event: E2, isCurrent?: (state: T.SwarmFormation) => boolean): Effect.Effect<adapter_runtime.Proven<T.SwarmFormation, "index", E2>, Rejected> {
      const input = snapshot_in_index({ event });
      return Effect.uninterruptible(
        SubscriptionRef.modifyEffect(shown, () => Effect.gen(function* () {
          const current = snapshot_in_index(yield* Effect.orDie(load()));
          if (!enabled(current, input.event)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
          const next = snapshot_index(step(current, input.event));
          const nextState = next;
          const save = Effect.gen(function* () {
            if (isCurrent && !isCurrent(current)) return yield* Effect.fail(new Rejected({ ...input, state: current }));
            yield* keep(nextState);
          });
          yield* isCurrent ? Effect.provideService(save, PreventSchedulerYield, true) : save;
          return [snapshot_index(adapter_prove_index(next, input.event)), nextState] as const;
        })),
      );
    }
    return {
      changes: SubscriptionRef.changes(shown),
      get: () => Effect.map(Effect.orDie(peek()), (s) => snapshot_in_index(s)),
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
export function machineOver<E>(load: () => Effect.Effect<T.SwarmFormation, E>, keep: (next: T.SwarmFormation) => Effect.Effect<void>): Effect.Effect<Machine.Shape, E> {
  return snapshot_machine_index(load, keep, load);
}

/** A Machine in memory, from `initial` or a state `decodeState` returned. */
export function machine(start: T.SwarmFormation = initial): Layer.Layer<Machine> {
  return Layer.effect(Machine, Effect.gen(function* () {
    const kept = yield* Ref.make(start === initial ? snapshot_index(start) : snapshot_in_index(start));
    return yield* machineOver(() => Ref.get(kept), (next) => Ref.set(kept, next));
  }));
}

const snapshot_cache_index = new WeakMap<object, Map<string, { readonly raw: string; readonly state: T.SwarmFormation }>>();

/**
 * A Machine kept in the KeyValueStore under `key`, as JSON: each event is applied to what is stored there when it
 * is sent, read through `decodeState`, or to `start` where nothing is, so that a state another page or program
 * stored since is stepped from, never written over. What is stored and is not a state fails the layer with NotAState,
 * and a later `send` dies on it, so that it is never written over either. Each state an event leads to is stored
 * before `send` returns: where the store does not take it, `send` dies and the state stays as it was.
 */
export function stored(key: string, start: T.SwarmFormation = initial) {
  return Layer.effect(Machine, Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const fallback = start === initial ? snapshot_index(start) : snapshot_in_index(start);
    let entries = snapshot_cache_index.get(store);
    if (entries === undefined) {
      entries = new Map();
      snapshot_cache_index.set(store, entries);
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
          snapshot_cache_set_index(cache, key, found, cached.state);
          return { raw: found as string | undefined, state: cached.state };
        }
        cache.delete(key);
        const parsed = yield* Effect.try({ try: () => JSON.parse(found) as unknown, catch: () => new NotAState({ input: found }) });
        const decoded = yield* decodeState(parsed);
        snapshot_cache_set_index(cache, key, found, decoded);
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
    function keep(next: T.SwarmFormation) {
      return Effect.gen(function* () {
        const cached = cache.get(key);
        if (loadedRaw !== undefined && cached !== undefined && cached.raw === loadedRaw && Object.is(cached.state, next)) return;
        const raw = JSON.stringify(next);
        if (loadedRaw !== undefined && loadedRaw === raw) {
          snapshot_cache_set_index(cache, key, raw, next);
          return;
        }
        yield* Effect.orDie(store.set(key, raw));
        loadedRaw = raw;
        snapshot_cache_set_index(cache, key, raw, next);
      });
    }
    return yield* snapshot_machine_index(load, keep, peek);
  }));
}
