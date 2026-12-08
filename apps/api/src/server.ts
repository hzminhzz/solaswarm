import { createServer } from "node:http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { makeAppLayer } from "./app.ts";
import { AppConfig } from "./config.ts";

export * from "./app.ts";

export const ServerLive = Layer.unwrap(
  Effect.gen(function* () {
    const cfg = yield* AppConfig;
    const bindHost = cfg.host.trim() === "" || cfg.host.trim() === "0.0.0.0" ? "127.0.0.1" : cfg.host.trim();
    const configLayer = Layer.succeed(AppConfig, { ...cfg, host: bindHost });
    return HttpRouter.serve(makeAppLayer(cfg.corsOrigins, { appConfig: configLayer })).pipe(
      Layer.provide(NodeHttpServer.layer(createServer, { host: bindHost, port: cfg.port })),
    );
  }),
).pipe(Layer.provide(AppConfig.layer));

if (import.meta.main) {
  NodeRuntime.runMain(Layer.launch(ServerLive));
}
