import { Effect } from "effect";
import { effectDriver } from "vibestack/testing/conformance";
import type { Driver, Options } from "../../gen/index.conformance.ts";
import { SwarmFormationStore } from "../../src/index.ts";

export const driver: Driver = effectDriver(SwarmFormationStore.layer, {
  dispatch: (key, event) =>
    Effect.gen(function* () {
      const store = yield* SwarmFormationStore;
      if (event.type === "promoteSwarm") {
        return yield* store.promoteSwarmWithReceipt(key, event.gate, event.now).pipe(
          Effect.as("accepted" as const),
          Effect.catchTag("Rejected", () => Effect.succeed("refused" as const)),
        );
      }
      return yield* store.send(key, event).pipe(
        Effect.as("accepted" as const),
        Effect.catchTag("Rejected", () => Effect.succeed("refused" as const)),
      );
    }),

  observe: (key) =>
    Effect.flatMap(SwarmFormationStore, (store) => store.get(key)),

  observeReceipts: (key) =>
    Effect.flatMap(SwarmFormationStore, (store) => store.lastReceipts(key)),

  receive: (key, raw) =>
    Effect.flatMap(SwarmFormationStore, (store) =>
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
  keys: ["token-a", "token-b"],
  receipts: {
    promoteSwarm: ["proof_wall_commit"],
  },
};
