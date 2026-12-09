import { Context, Deferred, Effect, Layer } from "effect";

export interface SingleFlightShape {
  readonly coalesce: <A, E, R>(
    key: string,
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>;
}

export function makeSharedSingleFlight(): SingleFlightShape {
  const inFlight = new Map<string, Deferred.Deferred<unknown, unknown>>();

  const coalesce: SingleFlightShape["coalesce"] = <A, E, R>(
    key: string,
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> =>
    Effect.gen(function* () {
      const existing = inFlight.get(key);
      if (existing !== undefined) {
        return yield* Deferred.await(existing as Deferred.Deferred<A, E>);
      }
      const candidate = yield* Deferred.make<A, E>();
      const raced = inFlight.get(key);
      if (raced !== undefined) {
        return yield* Deferred.await(raced as Deferred.Deferred<A, E>);
      }
      inFlight.set(key, candidate as Deferred.Deferred<unknown, unknown>);

      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(restore(effect));
          yield* Deferred.done(candidate, exit);
          return yield* exit;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (inFlight.get(key) === (candidate as Deferred.Deferred<unknown, unknown>)) {
                inFlight.delete(key);
              }
            }),
          ),
        ),
      );
    });

  return SingleFlight.of({ coalesce });
}

export class SingleFlight extends Context.Service<SingleFlight, SingleFlightShape>()(
  "@solaswarm/api/SingleFlight",
) {
  static readonly layer: Layer.Layer<SingleFlight> = Layer.sync(
    SingleFlight,
    () => makeSharedSingleFlight(),
  );
}
