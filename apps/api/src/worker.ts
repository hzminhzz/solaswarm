/// <reference types="@cloudflare/workers-types" />
import { SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Effect, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { makeAppLayer } from "./app.ts";
import { AppConfig } from "./config.ts";
import {
  buildWorkerConfig,
  SolaSwarmCoordinatorDO,
  type WorkerEnv,
} from "./coordinator-do.ts";
import { makeNeonHttpSqlClient } from "./neon-sql.ts";
import {
  acquireNeonWorkerLock,
  makeCoinGeckoCreditGateLayer,
  makeNeonPersistenceRuntime,
  releaseNeonWorkerLock,
} from "./persistence.ts";
import { makeSharedRateLimiter, RateLimiter } from "./rate-limit.ts";
import { CoinGeckoClient } from "./services/coingecko.ts";
import { JupiterClient } from "./services/jupiter.ts";
import { SolanaRpcClient } from "./services/solana-rpc.ts";
import { SwarmEngine } from "./services/swarm-engine.ts";
import { makeSharedSingleFlight, SingleFlight } from "./single-flight.ts";

export { SolaSwarmCoordinatorDO };

// Module-level Worker isolate singletons so 15s Neon read-cache refreshes do NOT wipe rate-limit or single-flight state
const ISOLATE_RATE_LIMITER_LAYER = Layer.succeed(RateLimiter, makeSharedRateLimiter());
const ISOLATE_SINGLE_FLIGHT_LAYER = Layer.succeed(SingleFlight, makeSharedSingleFlight());

type NeonSqlClient = ReturnType<typeof makeNeonHttpSqlClient>;

interface NeonWorkerRuntime {
  readonly handler: (request: Request) => Promise<Response>;
  readonly engineRuntime: ManagedRuntime.ManagedRuntime<SwarmEngine, never>;
  readonly flushPendingCredits: () => Effect.Effect<void>;
  readonly flushPendingWrites: () => Effect.Effect<void>;
  readonly sqlClient: NeonSqlClient;
  readonly alarmIntervalMs: number;
  readonly dispose: () => Promise<void>;
}

const READ_CACHE_TTL_MS = 15_000;
const CRON_LOCK_NAME = "cron_tick";
const CRON_LOCK_TTL_MS = 55_000;

function buildEnvFingerprint(neonUrl: string, corsOrigin: string | undefined): string {
  try {
    const parsed = new URL(neonUrl);
    return `${parsed.hostname}:${parsed.pathname}:${corsOrigin ?? ""}`;
  } catch {
    return `invalid:${corsOrigin ?? ""}`;
  }
}

let cachedReadRuntime: {
  readonly runtime: NeonWorkerRuntime;
  readonly createdAtMs: number;
  readonly envFingerprint: string;
} | null = null;

function invalidateCachedReadRuntime(ctx?: ExecutionContext): void {
  const prev = cachedReadRuntime;
  cachedReadRuntime = null;
  if (prev !== null) {
    const cleanup = prev.runtime.dispose().catch(() => undefined);
    if (ctx) {
      ctx.waitUntil(cleanup);
    } else {
      void cleanup;
    }
  }
}

function buildNeonWorkerRuntime(
  env: WorkerEnv,
  flushCreditsImmediately: boolean,
  existingSqlClient?: NeonSqlClient,
): NeonWorkerRuntime {
  const cfg = buildWorkerConfig(env);
  const sqlClient = existingSqlClient ?? makeNeonHttpSqlClient(env.NEON_DATABASE_URL!.trim());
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

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    if (!env.NEON_DATABASE_URL || env.NEON_DATABASE_URL.trim().length === 0) {
      const id = env.COORDINATOR.idFromName("global");
      const stub = env.COORDINATOR.get(id);
      return stub.fetch(request);
    }

    const now = Date.now();
    const neonUrl = env.NEON_DATABASE_URL.trim();
    const envFingerprint = buildEnvFingerprint(neonUrl, env.CORS_ORIGIN);

    let entry = cachedReadRuntime;
    if (
      entry === null ||
      entry.envFingerprint !== envFingerprint ||
      now - entry.createdAtMs >= READ_CACHE_TTL_MS
    ) {
      const prev = entry;
      const fresh = buildNeonWorkerRuntime(env, true);
      entry = {
        runtime: fresh,
        createdAtMs: now,
        envFingerprint,
      };
      cachedReadRuntime = entry;
      if (prev !== null) {
        ctx.waitUntil(prev.runtime.dispose().catch(() => undefined));
      }
    }

    try {
      return await entry.runtime.handler(request);
    } catch (err) {
      if (cachedReadRuntime === entry) {
        cachedReadRuntime = null;
        ctx.waitUntil(entry.runtime.dispose().catch(() => undefined));
      }
      throw err;
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: WorkerEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    const neonUrl = env.NEON_DATABASE_URL?.trim();
    if (!neonUrl) {
      console.warn("[solaswarm-cron] NEON_DATABASE_URL not configured; skipping cron tick");
      return;
    }

    const sqlClient = makeNeonHttpSqlClient(neonUrl);
    const holder = crypto.randomUUID();
    const acquired = await acquireNeonWorkerLock(
      sqlClient,
      CRON_LOCK_NAME,
      holder,
      CRON_LOCK_TTL_MS,
    );
    if (!acquired) {
      console.log("[solaswarm-cron] lock held by another worker; skipping");
      return;
    }

    try {
      const cronRuntime = buildNeonWorkerRuntime(env, false, sqlClient);
      try {
        const nextAlarmAt = new Date(Date.now() + cronRuntime.alarmIntervalMs).toISOString();
        const first = await cronRuntime.engineRuntime.runPromise(
          Effect.flatMap(SwarmEngine, (engine) => engine.runAlarmTick({ nextAlarmAt })),
        );
        console.log(
          `[solaswarm-cron] tick=${first.tick} phase=${first.phase} subrequests=${first.subrequests}`,
        );

        if (first.phase === 0) {
          const second = await cronRuntime.engineRuntime.runPromise(
            Effect.flatMap(SwarmEngine, (engine) => engine.runAlarmTick({ nextAlarmAt })),
          );
          console.log(
            `[solaswarm-cron] paired tick=${second.tick} phase=${second.phase} subrequests=${second.subrequests}`,
          );
        }
      } catch (err) {
        console.warn(
          "[solaswarm-cron] cron tick error:",
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        await Effect.runPromise(cronRuntime.flushPendingWrites()).catch((err) =>
          console.warn(
            "[solaswarm-cron] flush error:",
            err instanceof Error ? err.message : String(err),
          ),
        );
        invalidateCachedReadRuntime(ctx);
        await cronRuntime.dispose().catch(() => undefined);
      }
    } finally {
      await releaseNeonWorkerLock(sqlClient, CRON_LOCK_NAME, holder).catch(() => undefined);
    }
  },
} satisfies ExportedHandler<WorkerEnv>;
