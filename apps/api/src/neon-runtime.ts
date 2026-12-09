/// <reference types="@cloudflare/workers-types" />
import { SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Effect, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { makeAppLayer } from "./app.ts";
import { AppConfig, type AppConfigShape } from "./config.ts";
import { makeNeonHttpSqlClient, type NeonSqlClient } from "./neon-sql.ts";
import { makeCoinGeckoCreditGateLayer, makeNeonPersistenceRuntime } from "./persistence.ts";
import { makeSharedRateLimiter, RateLimiter } from "./rate-limit.ts";
import { CoinGeckoClient } from "./services/coingecko.ts";
import { JupiterClient } from "./services/jupiter.ts";
import { SolanaRpcClient } from "./services/solana-rpc.ts";
import { SwarmEngine } from "./services/swarm-engine.ts";
import { makeSharedSingleFlight, SingleFlight } from "./single-flight.ts";

export interface NeonWorkerRuntime {
  readonly handler: (request: Request) => Promise<Response>;
  readonly engineRuntime: ManagedRuntime.ManagedRuntime<SwarmEngine, never>;
  readonly flushPendingCredits: () => Effect.Effect<void>;
  readonly flushPendingWrites: () => Effect.Effect<void>;
  readonly sqlClient: NeonSqlClient;
  readonly alarmIntervalMs: number;
  readonly dispose: () => Promise<void>;
}

// Module-level isolate singletons so 15s Neon read-cache refreshes do NOT wipe rate-limit or single-flight state
export const ISOLATE_RATE_LIMITER = makeSharedRateLimiter();
export const ISOLATE_RATE_LIMITER_LAYER = Layer.succeed(RateLimiter, ISOLATE_RATE_LIMITER);
export const ISOLATE_SINGLE_FLIGHT_LAYER = Layer.succeed(SingleFlight, makeSharedSingleFlight());

export function buildNeonWorkerRuntimeFromConfig(
  cfg: AppConfigShape,
  neonDatabaseUrl: string,
  flushCreditsImmediately: boolean,
  existingSqlClient?: NeonSqlClient,
): NeonWorkerRuntime {
  const sqlClient = existingSqlClient ?? makeNeonHttpSqlClient(neonDatabaseUrl.trim());
  const neonPersistence = makeNeonPersistenceRuntime(sqlClient, {
    flushCreditsImmediately,
  });

  const configLayer = Layer.succeed(AppConfig, cfg);
  const persistenceLayer = neonPersistence.layer;
  const creditGateLayer = makeCoinGeckoCreditGateLayer().pipe(
    Layer.provide(Layer.mergeAll(persistenceLayer, configLayer)),
  );
  const coinGeckoLayer = CoinGeckoClient.layer.pipe(
    Layer.provide(Layer.mergeAll(configLayer, creditGateLayer)),
  );
  const jupiterLayer = JupiterClient.layer.pipe(Layer.provide(configLayer));
  const solanaRpcLayer = SolanaRpcClient.layer.pipe(Layer.provide(configLayer));

  const swarmEngineLayer = SwarmEngine.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        configLayer,
        coinGeckoLayer,
        jupiterLayer,
        solanaRpcLayer,
        SwarmFormationStore.layer,
        persistenceLayer,
        ISOLATE_SINGLE_FLIGHT_LAYER,
      ),
    ),
  );

  const memoMap = Layer.makeMemoMapUnsafe();
  const engineRuntime = ManagedRuntime.make(swarmEngineLayer, { memoMap });

  const appLayer = makeAppLayer(cfg.corsOrigins, {
    appConfig: configLayer,
    persistence: persistenceLayer,
    swarmEngine: swarmEngineLayer,
    rateLimiter: ISOLATE_RATE_LIMITER_LAYER,
    singleFlight: ISOLATE_SINGLE_FLIGHT_LAYER,
    coinGecko: coinGeckoLayer,
    jupiter: jupiterLayer,
    solanaRpc: solanaRpcLayer,
  }).pipe(Layer.provide(HttpServer.layerServices));

  const { handler: rawHandler, dispose: disposeWebHandler } = HttpRouter.toWebHandler(appLayer, {
    memoMap,
    disableLogger: true,
  });

  const handler = (request: Request): Promise<Response> =>
    rawHandler(request as unknown as globalThis.Request) as unknown as Promise<Response>;

  const dispose = async (): Promise<void> => {
    await Promise.allSettled([disposeWebHandler(), engineRuntime.dispose()]);
  };

  return {
    handler,
    engineRuntime,
    flushPendingCredits: neonPersistence.flushPendingCredits,
    flushPendingWrites: neonPersistence.flushPendingWrites,
    sqlClient,
    alarmIntervalMs: cfg.alarmIntervalMs,
    dispose,
  };
}
