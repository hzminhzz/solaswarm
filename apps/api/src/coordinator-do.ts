/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from "cloudflare:workers";
import { SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Effect, Layer, ManagedRuntime, Redacted } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { makeAppLayer } from "./app.ts";
import {
  AppConfig,
  DEFAULT_ALARM_INTERVAL_MS,
  DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
  DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
  parseCorsOrigins,
  parseOptionalSolanaAddress,
  parseSwapPlatformFeeBps,
  type AppConfigShape,
} from "./config.ts";
import {
  makeCoinGeckoCreditGateLayer,
  SwarmPersistence,
  type SqliteStorageLike,
} from "./persistence.ts";
import { CoinGeckoClient } from "./services/coingecko.ts";
import { JupiterClient } from "./services/jupiter.ts";
import { SolanaRpcClient } from "./services/solana-rpc.ts";
import { SwarmEngine } from "./services/swarm-engine.ts";
import { SingleFlight } from "./single-flight.ts";

export interface WorkerEnv {
  readonly COORDINATOR: DurableObjectNamespace;
  readonly JUPITER_API_BASE_URL?: string;
  readonly JUPITER_MIN_SPACING_MS?: string;
  readonly CORS_ORIGIN?: string;
  readonly COINGECKO_API_KEY?: string;
  readonly SOLANA_RPC_URL?: string;
  readonly JUPITER_API_KEY?: string;
  readonly DAILY_COINGECKO_CREDIT_BUDGET?: string;
  readonly DAILY_DIAGNOSE_CREDIT_BUDGET?: string;
  readonly ALARM_INTERVAL_MS?: string;
  readonly NEON_DATABASE_URL?: string;
  readonly SWAP_PLATFORM_FEE_BPS?: string;
  readonly SWAP_FEE_ACCOUNT_USDC?: string;
  readonly SWAP_FEE_ACCOUNT_SOL?: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

export function buildWorkerConfig(env: WorkerEnv): AppConfigShape {
  const corsOrigins = parseCorsOrigins(
    env.CORS_ORIGIN ??
      "https://solaswarm.minhvh-coding.workers.dev,http://localhost:3000,http://127.0.0.1:3000",
  );
  const corsOrigin = corsOrigins.join(",");

  return {
    host: "127.0.0.1",
    port: 8787,
    corsOrigin,
    corsOrigins,
    coingeckoApiKey:
      env.COINGECKO_API_KEY && env.COINGECKO_API_KEY.trim().length > 0
        ? Redacted.make(env.COINGECKO_API_KEY.trim())
        : undefined,
    solanaRpcUrl:
      env.SOLANA_RPC_URL && env.SOLANA_RPC_URL.trim().length > 0
        ? env.SOLANA_RPC_URL.trim()
        : "https://api.mainnet-beta.solana.com",
    jupiterApiBaseUrl:
      env.JUPITER_API_BASE_URL && env.JUPITER_API_BASE_URL.trim().length > 0
        ? env.JUPITER_API_BASE_URL.trim()
        : "https://lite-api.jup.ag",
    jupiterApiKey:
      env.JUPITER_API_KEY && env.JUPITER_API_KEY.trim().length > 0
        ? Redacted.make(env.JUPITER_API_KEY.trim())
        : undefined,
    jupiterMinSpacingMs: parsePositiveInt(env.JUPITER_MIN_SPACING_MS, 1150, 0),
    dailyCoingeckoCreditBudget: parsePositiveInt(
      env.DAILY_COINGECKO_CREDIT_BUDGET,
      DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
      1,
    ),
    dailyDiagnoseCreditBudget: parsePositiveInt(
      env.DAILY_DIAGNOSE_CREDIT_BUDGET,
      DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
      1,
    ),
    alarmIntervalMs: parsePositiveInt(
      env.ALARM_INTERVAL_MS,
      DEFAULT_ALARM_INTERVAL_MS,
      10_000,
    ),
    swapPlatformFeeBps: parseSwapPlatformFeeBps(env.SWAP_PLATFORM_FEE_BPS),
    swapFeeAccountUsdc: parseOptionalSolanaAddress(env.SWAP_FEE_ACCOUNT_USDC),
    swapFeeAccountSol: parseOptionalSolanaAddress(env.SWAP_FEE_ACCOUNT_SOL),
  };
}

interface CoordinatorRuntime {
  readonly webHandler: (request: Request) => Promise<Response>;
  readonly engineRuntime: ManagedRuntime.ManagedRuntime<SwarmEngine, never>;
  readonly alarmIntervalMs: number;
}

export class SolaSwarmCoordinatorDO extends DurableObject<WorkerEnv> {
  private runtime: CoordinatorRuntime | null = null;
  private alarmScheduled = false;

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
  }

  private ensureRuntime(): CoordinatorRuntime {
    if (this.runtime !== null) {
      return this.runtime;
    }

    const cfg = buildWorkerConfig(this.env);
    const configLayer = Layer.succeed(AppConfig, cfg);
    const persistenceLayer = SwarmPersistence.doSqliteLayer(
      this.ctx.storage.sql as unknown as SqliteStorageLike,
    );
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
          SingleFlight.layer,
        ),
      ),
    );

    const memoMap = Layer.makeMemoMapUnsafe();
    const engineRuntime = ManagedRuntime.make(swarmEngineLayer, { memoMap });

    const appLayer = makeAppLayer(cfg.corsOrigins, {
      appConfig: configLayer,
      persistence: persistenceLayer,
      swarmEngine: swarmEngineLayer,
      coinGecko: coinGeckoLayer,
      jupiter: jupiterLayer,
      solanaRpc: solanaRpcLayer,
    }).pipe(Layer.provide(HttpServer.layerServices));

    const { handler } = HttpRouter.toWebHandler(appLayer, {
      memoMap,
      disableLogger: true,
    });

    this.runtime = {
      webHandler: (request) =>
        handler(request as unknown as globalThis.Request) as unknown as Promise<Response>,
      engineRuntime,
      alarmIntervalMs: cfg.alarmIntervalMs,
    };

    if (!this.alarmScheduled) {
      this.alarmScheduled = true;
      this.ctx.waitUntil(
        this.ctx.storage
          .getAlarm()
          .then((existing) => {
            if (existing === null) {
              return this.ctx.storage.setAlarm(Date.now() + cfg.alarmIntervalMs);
            }
            return undefined;
          })
          .catch(() => {
            this.alarmScheduled = false;
          }),
      );
    }

    return this.runtime;
  }

  override async alarm(): Promise<void> {
    if (this.env.NEON_DATABASE_URL && this.env.NEON_DATABASE_URL.trim().length > 0) {
      console.log("[solaswarm-do] NEON_DATABASE_URL active; retiring legacy DO alarm");
      return;
    }

    const { engineRuntime, alarmIntervalMs } = this.ensureRuntime();
    const nextAlarmAt = new Date(Date.now() + alarmIntervalMs).toISOString();
    try {
      const summary = await engineRuntime.runPromise(
        Effect.flatMap(SwarmEngine, (engine) => engine.runAlarmTick({ nextAlarmAt })),
      );
      console.log(
        `[solaswarm-do] alarm tick=${summary.tick} phase=${summary.phase} subrequests=${summary.subrequests}`,
      );
    } catch {
      console.warn("[solaswarm-do] alarm tick completed with recoverable error");
    } finally {
      try {
        await this.ctx.storage.setAlarm(Date.now() + alarmIntervalMs);
      } catch {
        this.alarmScheduled = false;
      }
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const { webHandler } = this.ensureRuntime();
    return webHandler(request);
  }
}
