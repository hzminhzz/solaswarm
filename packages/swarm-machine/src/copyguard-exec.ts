import { Context, Effect, Layer, Ref } from "effect";
import type { Proven } from "../gen/_machine.ts";
import {
  apply as copyGuardExecApply,
  decodeEvent as decodeCopyGuardExecEvent,
  decodeState as decodeCopyGuardExecState,
  enabled as copyGuardExecEnabled,
  initial as copyGuardExecInitial,
  inv as copyGuardExecInv,
  Machine as CopyGuardExecMachine,
  machineOver as copyGuardExecMachineOver,
  maxPlatformFeeBps,
  maxRoundTripBps,
  maxTransferFeeBps,
  NotAnEvent as CopyGuardExecNotAnEvent,
  NotAState as CopyGuardExecNotAState,
  Rejected as CopyGuardExecRejected,
  step as copyGuardExecStep,
  validPlatformFee,
  type CopyGuardExecState,
  type Event as CopyGuardExecEvent,
  type ExecVerdict,
  type SettlementAsset,
  type TradeSide,
} from "../gen/copyGuardExec.effect.ts";

export {
  copyGuardExecApply,
  copyGuardExecEnabled,
  copyGuardExecInitial,
  copyGuardExecInv,
  CopyGuardExecNotAnEvent,
  CopyGuardExecNotAState,
  CopyGuardExecRejected,
  copyGuardExecStep,
  decodeCopyGuardExecEvent,
  decodeCopyGuardExecState,
  maxPlatformFeeBps,
  maxRoundTripBps,
  maxTransferFeeBps,
  validPlatformFee,
  type CopyGuardExecEvent,
  type CopyGuardExecState,
  type ExecVerdict,
  type SettlementAsset,
  type TradeSide,
};

export function isValidCopyGuardFee(
  feeBps: number,
  feeAccountMatched: boolean,
): boolean {
  if (!Number.isSafeInteger(feeBps)) {
    return false;
  }
  return validPlatformFee(feeBps, feeAccountMatched);
}

export function canExecuteVerdict(
  verdict: ExecVerdict,
  side?: TradeSide,
  sellBlocked?: boolean,
): boolean {
  if (side === "Sell") {
    return sellBlocked !== true;
  }
  return verdict !== "Blocked";
}

const DEFAULT_MAX_MONITORS = 256;

interface CopyGuardMonitorEntry {
  readonly machine: CopyGuardExecMachine.Shape;
}

export interface CopyGuardExecStoreShape {
  readonly get: (monitorKey: string) => Effect.Effect<CopyGuardExecState>;
  readonly send: <E extends CopyGuardExecEvent>(
    monitorKey: string,
    event: E,
  ) => Effect.Effect<Proven<CopyGuardExecState, "copyGuardExec", E>, CopyGuardExecRejected>;
  readonly receive: (
    monitorKey: string,
    raw: unknown,
  ) => Effect.Effect<
    Proven<CopyGuardExecState, "copyGuardExec", CopyGuardExecEvent>,
    CopyGuardExecNotAnEvent | CopyGuardExecRejected
  >;
  readonly rehydrate: (
    monitorKey: string,
    rawState: unknown,
  ) => Effect.Effect<CopyGuardExecState, CopyGuardExecNotAState>;
}

export class CopyGuardExecStore extends Context.Service<
  CopyGuardExecStore,
  CopyGuardExecStoreShape
>()("@solaswarm/swarm-machine/CopyGuardExecStore") {
  static makeLayer(
    maxMonitors: number = DEFAULT_MAX_MONITORS,
  ): Layer.Layer<CopyGuardExecStore> {
    return Layer.effect(
      CopyGuardExecStore,
      Effect.gen(function* () {
        const cap = Math.max(1, maxMonitors);
        const monitors = yield* Ref.make(new Map<string, CopyGuardMonitorEntry>());

        const upsertWithBoundedEviction = (
          monitorKey: string,
          entry: CopyGuardMonitorEntry,
        ) =>
          Ref.update(monitors, (prev) => {
            const next = new Map(prev);
            next.set(monitorKey, entry);
            while (next.size > cap) {
              let victim: string | undefined;
              for (const key of next.keys()) {
                if (key !== monitorKey) {
                  victim = key;
                  break;
                }
              }
              if (victim === undefined) break;
              next.delete(victim);
            }
            return next;
          });

        const getOrCreate = (monitorKey: string) =>
          Effect.gen(function* () {
            const current = yield* Ref.get(monitors);
            const existing = current.get(monitorKey);
            if (existing !== undefined) {
              return existing;
            }
            const stateRef = yield* Ref.make<CopyGuardExecState>(copyGuardExecInitial);
            const createdMachine = yield* copyGuardExecMachineOver(
              () => Ref.get(stateRef),
              (next) => Ref.set(stateRef, next),
            );
            const entry: CopyGuardMonitorEntry = { machine: createdMachine };
            yield* upsertWithBoundedEviction(monitorKey, entry);
            return entry;
          });

        return CopyGuardExecStore.of({
          get: (monitorKey) =>
            Effect.flatMap(getOrCreate(monitorKey), (entry) => entry.machine.get()),

          send: (monitorKey, event) =>
            Effect.flatMap(getOrCreate(monitorKey), (entry) => entry.machine.send(event)),

          receive: (monitorKey, raw) =>
            Effect.gen(function* () {
              const entry = yield* getOrCreate(monitorKey);
              const event = yield* decodeCopyGuardExecEvent(raw);
              return yield* entry.machine.send(event);
            }),

          rehydrate: (monitorKey, rawState) =>
            Effect.gen(function* () {
              const decoded = yield* decodeCopyGuardExecState(rawState);
              const stateRef = yield* Ref.make<CopyGuardExecState>(decoded);
              const createdMachine = yield* copyGuardExecMachineOver(
                () => Ref.get(stateRef),
                (next) => Ref.set(stateRef, next),
              );
              yield* upsertWithBoundedEviction(monitorKey, { machine: createdMachine });
              return decoded;
            }),
        });
      }),
    );
  }

  static readonly layer: Layer.Layer<CopyGuardExecStore> =
    CopyGuardExecStore.makeLayer(DEFAULT_MAX_MONITORS);
}
