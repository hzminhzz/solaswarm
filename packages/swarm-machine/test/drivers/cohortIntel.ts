import { Effect } from "effect";
import { effectDriver } from "vibestack/testing/conformance";
import type { Driver, Options } from "../../gen/cohortIntel.conformance.ts";
import { CohortIntelStore } from "../../src/cohort-intel.ts";

export const driver: Driver = effectDriver(CohortIntelStore.layer, {
  dispatch: (key, event) =>
    Effect.flatMap(CohortIntelStore, (store) =>
      store.send(key, event).pipe(
        Effect.as("accepted" as const),
        Effect.catchTag("Rejected", () => Effect.succeed("refused" as const)),
      ),
    ),

  observe: (key) =>
    Effect.flatMap(CohortIntelStore, (store) => store.get(key)),

  receive: (key, raw) =>
    Effect.flatMap(CohortIntelStore, (store) =>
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
  keys: ["cohort-a", "cohort-b"],
};
