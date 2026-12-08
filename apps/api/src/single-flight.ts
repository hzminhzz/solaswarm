import { Context, Deferred, Effect, Layer, Ref } from "effect";

export interface SingleFlightShape {
  readonly coalesce: <A, E, R>(
    key: string,
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>;
}

export class SingleFlight extends Context.Service<SingleFlight, SingleFlightShape>()(
  "@solaswarm/api/SingleFlight",
) {
  static readonly layer: Layer.Layer<SingleFlight> = Layer.effect(
    SingleFlight,
    Effect.gen(function* () {
      const inFlightRef = yield* Ref.make(
        new Map<string, Deferred.Deferred<unknown, unknown>>(),
      );

      const coalesce: SingleFlightShape["coalesce"] = <A, E, R>(
        key: string,
        effect: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E, R> =>
        Effect.gen(function* () {
          const candidate = yield* Deferred.make<A, E>();

          const registration = yield* Ref.modify(
            inFlightRef,
            (
              prev,
            ): readonly [
              { readonly isLeader: true } | { readonly isLeader: false; readonly existing: Deferred.Deferred<unknown, unknown> },
              Map<string, Deferred.Deferred<unknown, unknown>>,
            ] => {
              const existing = prev.get(key);
              if (existing !== undefined) {
                return [{ isLeader: false as const, existing }, prev] as const;
              }
              const next = new Map(prev);
              next.set(key, candidate as Deferred.Deferred<unknown, unknown>);
              return [{ isLeader: true as const }, next] as const;
            },
          );

          if (!registration.isLeader) {
            return yield* Deferred.await(
              registration.existing as Deferred.Deferred<A, E>,
            );
          }

          return yield* Effect.uninterruptibleMask((restore) =>
            Effect.gen(function* () {
              const exit = yield* Effect.exit(restore(effect));
              yield* Deferred.done(candidate, exit);
              return yield* exit;
            }).pipe(
              Effect.ensuring(
                Ref.update(inFlightRef, (prev) => {
                  if (prev.get(key) !== (candidate as Deferred.Deferred<unknown, unknown>)) {
                    return prev;
                  }
                  const next = new Map(prev);
                  next.delete(key);
                  return next;
                }),
              ),
            ),
          );
        });

      return SingleFlight.of({ coalesce });
    }),
  );
}
