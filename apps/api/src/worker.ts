/// <reference types="@cloudflare/workers-types" />
import { Effect } from "effect";
import {
  buildWorkerConfig,
  SolaSwarmCoordinatorDO,
  type WorkerEnv,
} from "./coordinator-do.ts";
import {
  buildNeonWorkerRuntimeFromConfig,
  ISOLATE_RATE_LIMITER,
  type NeonWorkerRuntime,
} from "./neon-runtime.ts";
import { makeNeonHttpSqlClient, type NeonSqlClient } from "./neon-sql.ts";
import { acquireNeonWorkerLock, releaseNeonWorkerLock } from "./persistence.ts";
import { extractClientIp } from "./rate-limit.ts";
import { SwarmEngine } from "./services/swarm-engine.ts";

export { SolaSwarmCoordinatorDO };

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
  return buildNeonWorkerRuntimeFromConfig(
    cfg,
    env.NEON_DATABASE_URL!.trim(),
    flushCreditsImmediately,
    existingSqlClient,
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/v1/stream/trades" || url.pathname === "/v1/stream/status") {
      if (request.method !== "OPTIONS") {
        const headersObj: Record<string, string | undefined> = {};
        request.headers.forEach((value, key) => {
          headersObj[key] = value;
        });
        const clientIp = extractClientIp(headersObj);
        const rlExit = await Effect.runPromiseExit(ISOLATE_RATE_LIMITER.check("general", clientIp));
        if (rlExit._tag === "Failure") {
          return new Response(
            JSON.stringify({
              error: "rate_limit_exceeded",
              message: "Rate limit exceeded on live stream endpoint.",
              retryAfterSeconds: 60,
            }),
            {
              status: 429,
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
                "Retry-After": "60",
              },
            },
          );
        }
      }
      const id = env.COORDINATOR.idFromName("global");
      const stub = env.COORDINATOR.get(id);
      return stub.fetch(request);
    }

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
