import { Context, Effect, Layer, Ref } from "effect";
import type { Proven } from "../gen/_machine.ts";
import {
  apply as pitCrucibleApply,
  bpsDivisor,
  computeNetReturnBps,
  decodeEvent as decodePitCrucibleEvent,
  decodeState as decodePitCrucibleState,
  enabled as pitCrucibleEnabled,
  h15mMaxLag,
  h15mMinLag,
  h24hMaxLag,
  h24hMinLag,
  h4hMaxLag,
  h4hMinLag,
  initial as pitCrucibleInitial,
  inv as pitCrucibleInv,
  Machine as PitCrucibleMachine,
  machineOver as pitCrucibleMachineOver,
  maxExitUsdcRaw,
  NotAnEvent as PitCrucibleNotAnEvent,
  NotAState as PitCrucibleNotAState,
  notionalUsdcRaw,
  Rejected as PitCrucibleRejected,
  step as pitCrucibleStep,
  validHorizonResolution,
  type CrucibleCohort,
  type CruciblePhase,
  type Event as PitCrucibleEvent,
  type HorizonStatus,
  type PitCrucibleState,
} from "../gen/pitCrucible.effect.ts";

export {
  bpsDivisor,
  computeNetReturnBps,
  decodePitCrucibleEvent,
  decodePitCrucibleState,
  h15mMaxLag,
  h15mMinLag,
  h24hMaxLag,
  h24hMinLag,
  h4hMaxLag,
  h4hMinLag,
  maxExitUsdcRaw,
  notionalUsdcRaw,
  pitCrucibleApply,
  pitCrucibleEnabled,
  pitCrucibleInitial,
  pitCrucibleInv,
  PitCrucibleNotAnEvent,
  PitCrucibleNotAState,
  PitCrucibleRejected,
  pitCrucibleStep,
  validHorizonResolution,
  type CrucibleCohort,
  type CruciblePhase,
  type HorizonStatus,
  type PitCrucibleEvent,
  type PitCrucibleState,
};

const DEFAULT_MAX_OBSERVATIONS = 512;

interface PitCrucibleEntry {
  readonly machine: PitCrucibleMachine.Shape;
  readonly getLatestState: () => PitCrucibleState;
}

export interface PitCrucibleStoreShape {
  readonly get: (observationKey: string) => Effect.Effect<PitCrucibleState>;
  readonly send: <E extends PitCrucibleEvent>(
    observationKey: string,
    event: E,
  ) => Effect.Effect<Proven<PitCrucibleState, "pitCrucible", E>, PitCrucibleRejected>;
  readonly receive: (
    observationKey: string,
    raw: unknown,
  ) => Effect.Effect<
    Proven<PitCrucibleState, "pitCrucible", PitCrucibleEvent>,
    PitCrucibleNotAnEvent | PitCrucibleRejected
  >;
  readonly rehydrate: (
    observationKey: string,
    rawState: unknown,
  ) => Effect.Effect<PitCrucibleState, PitCrucibleNotAState>;
}

export class PitCrucibleStore extends Context.Service<
  PitCrucibleStore,
  PitCrucibleStoreShape
>()("@solaswarm/swarm-machine/PitCrucibleStore") {
  static makeLayer(
    maxObservations: number = DEFAULT_MAX_OBSERVATIONS,
  ): Layer.Layer<PitCrucibleStore> {
    return Layer.effect(
      PitCrucibleStore,
      Effect.gen(function* () {
        const cap = Number.isFinite(maxObservations)
          ? Math.max(1, Math.floor(maxObservations))
          : DEFAULT_MAX_OBSERVATIONS;
        const observations = yield* Ref.make(new Map<string, PitCrucibleEntry>());

        const evictExcess = (
          next: Map<string, PitCrucibleEntry>,
          protectedKey: string,
        ): void => {
          while (next.size > cap) {
            let victim: string | undefined;
            for (const [key, candidate] of next.entries()) {
              if (key === protectedKey) continue;
              if (candidate.getLatestState().phase !== "Open") {
                victim = key;
                break;
              }
            }
            if (victim === undefined) {
              for (const key of next.keys()) {
                if (key !== protectedKey) {
                  victim = key;
                  break;
                }
              }
            }
            if (victim === undefined) break;
            next.delete(victim);
          }
        };

        const createEntry = (initialState: PitCrucibleState) =>
          Effect.gen(function* () {
            let latestState: PitCrucibleState = initialState;
            const stateRef = yield* Ref.make<PitCrucibleState>(initialState);
            const createdMachine = yield* pitCrucibleMachineOver(
              () => Ref.get(stateRef),
              (next) =>
                Ref.set(stateRef, next).pipe(
                  Effect.tap(() =>
                    Effect.sync(() => {
                      latestState = next;
                    }),
                  ),
                ),
            );
            return {
              machine: createdMachine,
              getLatestState: () => latestState,
            } satisfies PitCrucibleEntry;
          });

        const upsertWithBoundedEviction = (
          observationKey: string,
          entry: PitCrucibleEntry,
        ) =>
          Ref.update(observations, (prev) => {
            const next = new Map(prev);
            next.set(observationKey, entry);
            evictExcess(next, observationKey);
            return next;
          });

        const getOrCreate = (observationKey: string) =>
          Effect.gen(function* () {
            const current = yield* Ref.get(observations);
            const existing = current.get(observationKey);
            if (existing !== undefined) {
              return existing;
            }
            const candidate = yield* createEntry(pitCrucibleInitial);
            return yield* Ref.modify(observations, (prev) => {
              const raced = prev.get(observationKey);
              if (raced !== undefined) {
                return [raced, prev] as const;
              }
              const next = new Map(prev);
              next.set(observationKey, candidate);
              evictExcess(next, observationKey);
              return [candidate, next] as const;
            });
          });

        const sendImpl = <E extends PitCrucibleEvent>(
          observationKey: string,
          event: E,
        ): Effect.Effect<Proven<PitCrucibleState, "pitCrucible", E>, PitCrucibleRejected> =>
          Effect.gen(function* () {
            const current = yield* Ref.get(observations);
            const existing = current.get(observationKey);
            if (existing === undefined) {
              if (!pitCrucibleEnabled(pitCrucibleInitial, event)) {
                return yield* Effect.fail(
                  new PitCrucibleRejected({ event, state: pitCrucibleInitial }),
                );
              }
            }
            const entry = existing ?? (yield* getOrCreate(observationKey));
            return yield* entry.machine.send(event);
          });

        return PitCrucibleStore.of({
          get: (observationKey) =>
            Effect.gen(function* () {
              const current = yield* Ref.get(observations);
              const existing = current.get(observationKey);
              if (existing === undefined) {
                return pitCrucibleInitial;
              }
              return yield* existing.machine.get();
            }),

          send: sendImpl,

          receive: (observationKey, raw) =>
            Effect.gen(function* () {
              const event = yield* decodePitCrucibleEvent(raw);
              return yield* sendImpl(observationKey, event);
            }),

          rehydrate: (observationKey, rawState) =>
            Effect.gen(function* () {
              const decoded = yield* decodePitCrucibleState(rawState);
              const entry = yield* createEntry(decoded);
              yield* upsertWithBoundedEviction(observationKey, entry);
              return decoded;
            }),
        });
      }),
    );
  }

  static readonly layer: Layer.Layer<PitCrucibleStore> =
    PitCrucibleStore.makeLayer(DEFAULT_MAX_OBSERVATIONS);
}
