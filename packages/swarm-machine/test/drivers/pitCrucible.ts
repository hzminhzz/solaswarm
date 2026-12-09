import { Effect } from "effect";
import { effectDriver } from "vibestack/testing/conformance";
import type { Driver, Options } from "../../gen/pitCrucible.conformance.ts";
import { PitCrucibleStore } from "../../src/pit-crucible.ts";

export const driver: Driver = effectDriver(PitCrucibleStore.layer, {
  dispatch: (key, event) =>
    Effect.flatMap(PitCrucibleStore, (store) =>
      store.send(key, event).pipe(
        Effect.as("accepted" as const),
        Effect.catchTag("Rejected", () => Effect.succeed("refused" as const)),
      ),
    ),

  observe: (key) =>
    Effect.flatMap(PitCrucibleStore, (store) => store.get(key)),

  receive: (key, raw) =>
    Effect.flatMap(PitCrucibleStore, (store) =>
      store.receive(key, raw).pipe(
        Effect.as("accepted" as const),
        Effect.catchTags({
          NotAnEvent: () => Effect.succeed("refused" as const),
          Rejected: () => Effect.succeed("refused" as const),
        }),
      ),
    ),
});

export const options: Options = {
  keys: ["crucible-a", "crucible-b"],
};
