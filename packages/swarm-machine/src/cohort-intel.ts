import { Context, Effect, Layer, Ref } from "effect";
import type { Proven } from "../gen/_machine.ts";
import {
  apply as cohortIntelApply,
  decodeEvent as decodeCohortIntelEvent,
  decodeState as decodeCohortIntelState,
  enabled as cohortIntelEnabled,
  initial as cohortIntelInitial,
  inv as cohortIntelInv,
  Machine as CohortIntelMachine,
  machineOver as cohortIntelMachineOver,
  maxVolumeCents,
  minVolumeCents,
  NotAnEvent as CohortIntelNotAnEvent,
  NotAState as CohortIntelNotAState,
  Rejected as CohortIntelRejected,
  step as cohortIntelStep,
  validFlow,
  validWindowSec,
  window24hSec,
  window30dSec,
  window7dSec,
  windowAllSec,
  type CohortFlowEvent,
  type CohortIntelState,
  type Event as CohortIntelEvent,
  type FreshnessStatus,
  type ValidWindowSec,
} from "../gen/cohortIntel.effect.ts";

export {
  cohortIntelApply,
  cohortIntelEnabled,
  cohortIntelInitial,
  cohortIntelInv,
  CohortIntelNotAnEvent,
  CohortIntelNotAState,
  CohortIntelRejected,
  cohortIntelStep,
  decodeCohortIntelEvent,
  decodeCohortIntelState,
  maxVolumeCents,
  minVolumeCents,
  validFlow,
  validWindowSec,
  window24hSec,
  window30dSec,
  window7dSec,
  windowAllSec,
  type CohortFlowEvent,
  type CohortIntelEvent,
  type CohortIntelState,
  type FreshnessStatus,
  type ValidWindowSec,
};

export type CohortWindowKey = "24h" | "7d" | "30d" | "all";

export const COHORT_WINDOW_SECONDS: Readonly<Record<CohortWindowKey, number>> = {
  "24h": window24hSec,
  "7d": window7dSec,
  "30d": window30dSec,
  all: windowAllSec,
};

export function isWithinRecencyWindow(
  tradeTsSec: number,
  nowSec: number,
  window: CohortWindowKey,
): boolean {
  if (
    !Number.isFinite(tradeTsSec) ||
    !Number.isFinite(nowSec) ||
    tradeTsSec < 0 ||
    tradeTsSec > nowSec + 300
  ) {
    return false;
  }
  const windowSec = COHORT_WINDOW_SECONDS[window];
  return windowSec === 0 || nowSec - tradeTsSec <= windowSec;
}

export function computeFreshnessStatus(params: {
  readonly stateUpdatedAtMs: number;
  readonly nextStateUpdateAtMs: number | null;
  readonly clientSyncedAtMs?: number;
  readonly nowMs: number;
}): "current" | "behind" | "overdue" {
  if (
    params.clientSyncedAtMs !== undefined &&
    params.clientSyncedAtMs < params.stateUpdatedAtMs
  ) {
    return "behind";
  }
  if (params.nextStateUpdateAtMs !== null && params.nowMs > params.nextStateUpdateAtMs) {
    return "overdue";
  }
  return "current";
}

const DEFAULT_MAX_MONITORS = 256;

interface CohortMonitorEntry {
  readonly machine: CohortIntelMachine.Shape;
}

export interface CohortIntelStoreShape {
  readonly get: (monitorKey: string) => Effect.Effect<CohortIntelState>;
  readonly send: <E extends CohortIntelEvent>(
    monitorKey: string,
    event: E,
  ) => Effect.Effect<Proven<CohortIntelState, "cohortIntel", E>, CohortIntelRejected>;
  readonly receive: (
    monitorKey: string,
    raw: unknown,
  ) => Effect.Effect<
    Proven<CohortIntelState, "cohortIntel", CohortIntelEvent>,
    CohortIntelNotAnEvent | CohortIntelRejected
  >;
  readonly rehydrate: (
    monitorKey: string,
    rawState: unknown,
  ) => Effect.Effect<CohortIntelState, CohortIntelNotAState>;
}

export class CohortIntelStore extends Context.Service<
  CohortIntelStore,
  CohortIntelStoreShape
>()("@solaswarm/swarm-machine/CohortIntelStore") {
  static makeLayer(maxMonitors: number = DEFAULT_MAX_MONITORS): Layer.Layer<CohortIntelStore> {
    return Layer.effect(
      CohortIntelStore,
      Effect.gen(function* () {
        const cap = Math.max(1, maxMonitors);
        const monitors = yield* Ref.make(new Map<string, CohortMonitorEntry>());

        const upsertWithBoundedEviction = (monitorKey: string, entry: CohortMonitorEntry) =>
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
            const stateRef = yield* Ref.make<CohortIntelState>(cohortIntelInitial);
            const createdMachine = yield* cohortIntelMachineOver(
              () => Ref.get(stateRef),
              (next) => Ref.set(stateRef, next),
            );
            const entry: CohortMonitorEntry = { machine: createdMachine };
            yield* upsertWithBoundedEviction(monitorKey, entry);
            return entry;
          });

        return CohortIntelStore.of({
          get: (monitorKey) =>
            Effect.flatMap(getOrCreate(monitorKey), (entry) => entry.machine.get()),

          send: (monitorKey, event) =>
            Effect.flatMap(getOrCreate(monitorKey), (entry) => entry.machine.send(event)),

          receive: (monitorKey, raw) =>
            Effect.gen(function* () {
              const entry = yield* getOrCreate(monitorKey);
              const event = yield* decodeCohortIntelEvent(raw);
              return yield* entry.machine.send(event);
            }),

          rehydrate: (monitorKey, rawState) =>
            Effect.gen(function* () {
              const decoded = yield* decodeCohortIntelState(rawState);
              const stateRef = yield* Ref.make<CohortIntelState>(decoded);
              const createdMachine = yield* cohortIntelMachineOver(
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

  static readonly layer: Layer.Layer<CohortIntelStore> =
    CohortIntelStore.makeLayer(DEFAULT_MAX_MONITORS);
}
