import { Effect } from "effect";
import { effectDriver } from "vibestack/testing/conformance";
import type { Driver, Options } from "../../gen/copyGuardExec.conformance.ts";
import { CopyGuardExecStore } from "../../src/copyguard-exec.ts";

export const driver: Driver = effectDriver(CopyGuardExecStore.layer, {
  dispatch: (key, event) =>
    Effect.flatMap(CopyGuardExecStore, (store) =>
      store.send(key, event).pipe(
        Effect.as("accepted" as const),
        Effect.catchTag("Rejected", () => Effect.succeed("refused" as const)),
      ),
    ),

  observe: (key) =>
    Effect.flatMap(CopyGuardExecStore, (store) => store.get(key)),

  receive: (key, raw) =>
    Effect.flatMap(CopyGuardExecStore, (store) =>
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
  keys: ["copyguard-a", "copyguard-b"],
};
