/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from "cloudflare:workers";
import { isAddress } from "@solana/kit";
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
import type {
  LeaderboardWalletRow,
  StreamPriceTick,
  TapeTradeRow,
} from "./domain/contracts.ts";
import {
  CANONICAL_SETTLEMENT_BY_MINT,
  CURATED_RWA_ASSETS,
  CURATED_RWA_BY_MINT,
} from "./domain/rwa-catalog.ts";
import { buildNeonWorkerRuntimeFromConfig } from "./neon-runtime.ts";
import { makeNeonHttpSqlClient } from "./neon-sql.ts";
import {
  makeCoinGeckoCreditGateLayer,
  SwarmPersistence,
  type PersistedFormationRow,
  type SqliteStorageLike,
} from "./persistence.ts";
import {
  CANONICAL_SOL_USDC_ORCA_POOL,
  CoinGeckoClient,
  SOL_NATIVE_MINT,
  type MegafilterPool,
  type OnchainTradeRow,
} from "./services/coingecko.ts";
import { JupiterClient } from "./services/jupiter.ts";
import { SolanaRpcClient } from "./services/solana-rpc.ts";
import {
  buildCoinGeckoSetPoolsFrame,
  buildCoinGeckoSetTokensFrame,
  buildCoinGeckoSubscribeFrame,
  CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE,
  CG_CHANNEL_ONCHAIN_TRADE,
  COINGECKO_WS_UPSTREAM_HTTP_URL,
  g2TradeToOnchainTradeRow,
  g2TradeToTapeRow,
  isOriginAllowedForStream,
  isWatchlistCrucibleOrSwarmVerdict,
  LIVE_INGEST_FLUSH_MS,
  MAX_DEDUPE_TRADE_KEYS,
  MAX_RECENT_LIVE_TRADES,
  MAX_STREAM_CLIENTS,
  MAX_TRACKED_POOLS,
  MAX_TRACKED_TOKENS,
  parseCoinGeckoWsFrame,
  parseStreamClientCommand,
  shouldBroadcastG2Trade,
  STREAM_IDLE_CLOSE_MS,
  trackedPoolToMegafilterPool,
  WATCHLIST_REFRESH_INTERVAL_MS,
  type StreamServerMessage,
  type StreamTrackedPoolMeta,
} from "./services/stream-hub.ts";
import { SEARCH_BLUECHIP_MINTS, SwarmEngine } from "./services/swarm-engine.ts";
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

interface ConnectedStreamClient {
  readonly ws: WebSocket;
  readonly pinnedMints: Set<string>;
  readonly pinnedPools: Set<string>;
  readonly connectedAtMs: number;
}

type UpstreamStreamState = "idle" | "connecting" | "connected" | "reconnecting" | "unavailable";

const STREAM_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
  Vary: "Origin",
};

function parseJsonValue<T>(raw: unknown): T | null {
  if (raw !== null && raw !== undefined && typeof raw === "object") {
    return raw as T;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return null;
}

export class SolaSwarmCoordinatorDO extends DurableObject<WorkerEnv> {
  private runtime: CoordinatorRuntime | null = null;
  private alarmScheduled = false;

  // Live CoinGecko WebSocket fan-out state (opens ONLY while >= 1 client connected, closes 60s after last disconnects)
  private readonly streamClients = new Map<WebSocket, ConnectedStreamClient>();
  private upstreamWs: WebSocket | null = null;
  private upstreamState: UpstreamStreamState = "idle";
  private upstreamTradeConfirmed = false;
  private upstreamPriceConfirmed = false;
  private upstreamReconnectAttempts = 0;
  private upstreamReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private upstreamConnectInFlight: Promise<void> | null = null;
  private idleCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private idleCloseAtMs: number | null = null;
  private lastCatalogRefreshMs = 0;
  private catalogRefreshInFlight: Promise<void> | null = null;

  private readonly baseTrackedPools = new Map<string, StreamTrackedPoolMeta>();
  private readonly poolMetaByPool = new Map<string, StreamTrackedPoolMeta>();
  private readonly baseTrackedTokens = new Set<string>();
  private readonly tokenSymbolByMint = new Map<string, string>();
  private readonly watchlistWallets = new Map<string, LeaderboardWalletRow>();
  private readonly latestPriceByMint = new Map<string, StreamPriceTick>();
  private readonly recentLiveTrades: TapeTradeRow[] = [];
  private readonly seenTradeKeys = new Set<string>();
  private readonly pendingIngestByPool = new Map<
    string,
    { readonly poolMeta: StreamTrackedPoolMeta; readonly trades: OnchainTradeRow[] }
  >();
  private ingestFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private ingestFlushInFlight = false;

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
    this.seedKnownTokenSymbols();
  }

  private setBoundedMapEntry<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
    if (!map.has(key) && map.size >= maxSize) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) {
        map.delete(oldest);
      }
    }
    map.set(key, value);
  }

  private seedKnownTokenSymbols(): void {
    this.tokenSymbolByMint.set(SOL_NATIVE_MINT, "SOL");
    for (const [mint, def] of CANONICAL_SETTLEMENT_BY_MINT.entries()) {
      this.tokenSymbolByMint.set(mint, def.symbol);
    }
    for (const rwa of CURATED_RWA_ASSETS) {
      this.tokenSymbolByMint.set(rwa.mint, rwa.symbol);
    }
    for (const entry of SEARCH_BLUECHIP_MINTS) {
      this.tokenSymbolByMint.set(entry.mint, entry.symbol);
    }
  }

  private resolveKnownSymbol(mint: string): string | null {
    return (
      this.tokenSymbolByMint.get(mint) ??
      CURATED_RWA_BY_MINT.get(mint)?.symbol ??
      CANONICAL_SETTLEMENT_BY_MINT.get(mint)?.symbol ??
      null
    );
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

  private buildResponseHeaders(
    request: Request,
    allowedOrigins: ReadonlyArray<string>,
    extra?: Readonly<Record<string, string>>,
  ): Record<string, string> {
    const origin = request.headers.get("Origin");
    const headers: Record<string, string> = {
      ...STREAM_SECURITY_HEADERS,
      ...(extra ?? {}),
    };
    if (origin && allowedOrigins.includes(origin.trim())) {
      headers["Access-Control-Allow-Origin"] = origin.trim();
    }
    return headers;
  }

  private getEffectiveTrackedPools(): ReadonlyArray<string> {
    const pools: string[] = [];
    const seen = new Set<string>();
    // Prioritize dynamic client-pinned pools first, then top base hot/swarm pools
    for (const client of this.streamClients.values()) {
      for (const pool of client.pinnedPools) {
        if (isAddress(pool) && !seen.has(pool)) {
          seen.add(pool);
          pools.push(pool);
          if (pools.length >= MAX_TRACKED_POOLS) return pools;
        }
      }
    }
    for (const pool of this.baseTrackedPools.keys()) {
      if (isAddress(pool) && !seen.has(pool)) {
        seen.add(pool);
        pools.push(pool);
        if (pools.length >= MAX_TRACKED_POOLS) return pools;
      }
    }
    if (pools.length === 0) {
      pools.push(CANONICAL_SOL_USDC_ORCA_POOL);
    }
    return pools;
  }

  private getEffectiveTrackedTokens(): ReadonlyArray<string> {
    const tokens: string[] = [];
    const seen = new Set<string>();
    for (const client of this.streamClients.values()) {
      for (const mint of client.pinnedMints) {
        if (isAddress(mint) && !seen.has(mint)) {
          seen.add(mint);
          tokens.push(mint);
          if (tokens.length >= MAX_TRACKED_TOKENS) return tokens;
        }
      }
    }
    for (const mint of this.baseTrackedTokens) {
      if (isAddress(mint) && !seen.has(mint)) {
        seen.add(mint);
        tokens.push(mint);
        if (tokens.length >= MAX_TRACKED_TOKENS) return tokens;
      }
    }
    if (!seen.has(SOL_NATIVE_MINT) && tokens.length < MAX_TRACKED_TOKENS) {
      tokens.push(SOL_NATIVE_MINT);
    }
    return tokens;
  }

  private async refreshStreamCatalog(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastCatalogRefreshMs < WATCHLIST_REFRESH_INTERVAL_MS) {
      return;
    }
    if (this.catalogRefreshInFlight !== null) {
      return this.catalogRefreshInFlight;
    }

    const work = (async () => {
      try {
        this.baseTrackedPools.clear();
        this.baseTrackedTokens.clear();

        // Always seed SOL, canonical settlements, RWAs, and bluechips for accurate symbols & live G1 prices
        this.seedKnownTokenSymbols();
        this.baseTrackedTokens.add(SOL_NATIVE_MINT);
        for (const rwa of CURATED_RWA_ASSETS.slice(0, 6)) {
          this.baseTrackedTokens.add(rwa.mint);
        }

        const neonUrl = this.env.NEON_DATABASE_URL?.trim();
        if (neonUrl && neonUrl.length > 0) {
          const sql = makeNeonHttpSqlClient(neonUrl);
          const results = await sql.transaction([
            {
              query:
                "SELECT value_json FROM coordinator_meta WHERE meta_key = 'hot_pools' LIMIT 1",
            },
            {
              query:
                "SELECT payload_json FROM swarm_formations ORDER BY updated_at DESC LIMIT 12",
            },
            {
              query:
                "SELECT wallet_address, payload_json FROM wallets WHERE origin = 'live' AND epistemic_verdict IN ('ACTIVE_VERIFIED', 'PARTIAL_OFF_DEX') ORDER BY CASE WHEN epistemic_verdict = 'ACTIVE_VERIFIED' THEN 0 ELSE 1 END ASC, updated_at DESC LIMIT 250",
            },
          ]);

          // 1. Active swarms first so live swarm prices/swaps always stream
          for (const raw of results[1] ?? []) {
            const pf = parseJsonValue<PersistedFormationRow>(raw.payload_json);
            if (!pf || !isAddress(pf.tokenMint)) continue;
            this.baseTrackedTokens.add(pf.tokenMint);
            this.tokenSymbolByMint.set(pf.tokenMint, pf.symbol);
            if (isAddress(pf.poolAddress) && pf.poolAddress !== pf.tokenMint) {
              const meta: StreamTrackedPoolMeta = {
                poolAddress: pf.poolAddress,
                tokenMint: pf.tokenMint,
                tokenSymbol: pf.symbol,
                tokenName: pf.name,
                dexId: pf.dexId,
                reserveInUsd: pf.state.poolReserveCents / 100,
                baseTokenPriceUsd: pf.currentPriceUsd,
              };
              this.baseTrackedPools.set(pf.poolAddress, meta);
              this.poolMetaByPool.set(pf.poolAddress, meta);
            }
          }

          // 2. Top hot pools from coordinator_meta
          const hotPoolsRaw = results[0]?.[0]?.value_json;
          const hotPools = parseJsonValue<ReadonlyArray<MegafilterPool>>(hotPoolsRaw) ?? [];
          for (const pool of hotPools) {
            if (!pool || !isAddress(pool.baseTokenMint)) continue;
            const sym = pool.baseTokenSymbol ?? pool.baseTokenMint.slice(0, 6);
            this.tokenSymbolByMint.set(pool.baseTokenMint, sym);
            if (this.baseTrackedTokens.size < MAX_TRACKED_TOKENS - 4) {
              this.baseTrackedTokens.add(pool.baseTokenMint);
            }
            if (
              isAddress(pool.poolAddress) &&
              !this.baseTrackedPools.has(pool.poolAddress) &&
              this.baseTrackedPools.size < MAX_TRACKED_POOLS - 2
            ) {
              const meta: StreamTrackedPoolMeta = {
                poolAddress: pool.poolAddress,
                tokenMint: pool.baseTokenMint,
                tokenSymbol: sym,
                tokenName: pool.baseTokenName,
                dexId: pool.dexId,
                reserveInUsd: pool.reserveInUsd,
                baseTokenPriceUsd: pool.baseTokenPriceUsd,
              };
              this.baseTrackedPools.set(pool.poolAddress, meta);
              this.poolMetaByPool.set(pool.poolAddress, meta);
            }
          }

          // 3. Watchlist wallets (ACTIVE_VERIFIED + PARTIAL_OFF_DEX)
          this.watchlistWallets.clear();
          for (const raw of results[2] ?? []) {
            const w = parseJsonValue<LeaderboardWalletRow>(raw.payload_json);
            const addr =
              typeof raw.wallet_address === "string" && raw.wallet_address.length > 0
                ? raw.wallet_address
                : w?.walletAddress;
            if (!w || !addr) continue;
            this.watchlistWallets.set(addr, { ...w, walletAddress: addr });
          }
        } else {
          // Local / DO SQLite fallback
          const { engineRuntime } = this.ensureRuntime();
          const [swarmsRes, lbRes] = await Promise.all([
            engineRuntime.runPromise(Effect.flatMap(SwarmEngine, (e) => e.getSwarms())),
            engineRuntime.runPromise(Effect.flatMap(SwarmEngine, (e) => e.getLeaderboard())),
          ]);
          for (const sw of [...swarmsRes.active, ...swarmsRes.recent].slice(0, 8)) {
            if (!isAddress(sw.tokenMint)) continue;
            this.baseTrackedTokens.add(sw.tokenMint);
            this.tokenSymbolByMint.set(sw.tokenMint, sw.symbol);
            if (isAddress(sw.poolAddress) && sw.poolAddress !== sw.tokenMint) {
              const meta: StreamTrackedPoolMeta = {
                poolAddress: sw.poolAddress,
                tokenMint: sw.tokenMint,
                tokenSymbol: sw.symbol,
                tokenName: sw.name,
                dexId: sw.dexId,
                reserveInUsd: sw.poolReserveUsd,
                baseTokenPriceUsd: sw.currentPriceUsd,
              };
              this.baseTrackedPools.set(sw.poolAddress, meta);
              this.poolMetaByPool.set(sw.poolAddress, meta);
            }
          }
          this.watchlistWallets.clear();
          const allLbWallets = [...lbRes.proven, ...lbRes.rejected];
          const hasLiveLbWallets =
            lbRes.provenance.liveCount > 0 || allLbWallets.some((w) => w.origin === "live");
          for (const w of allLbWallets) {
            if (hasLiveLbWallets && w.origin !== "live") continue;
            if (isWatchlistCrucibleOrSwarmVerdict(w.epistemicVerdict)) {
              this.watchlistWallets.set(w.walletAddress, w);
            }
          }
        }

        // Always keep SOL/USDC Orca pool as guaranteed live liquidity baseline if pool list is sparse
        if (this.baseTrackedPools.size < MAX_TRACKED_POOLS - 2) {
          const solOrca: StreamTrackedPoolMeta = {
            poolAddress: CANONICAL_SOL_USDC_ORCA_POOL,
            tokenMint: SOL_NATIVE_MINT,
            tokenSymbol: "SOL",
            tokenName: "Solana",
            dexId: "orca",
            reserveInUsd: 50_000_000,
            baseTokenPriceUsd: this.latestPriceByMint.get(SOL_NATIVE_MINT)?.priceUsd ?? null,
          };
          if (!this.baseTrackedPools.has(CANONICAL_SOL_USDC_ORCA_POOL)) {
            this.baseTrackedPools.set(CANONICAL_SOL_USDC_ORCA_POOL, solOrca);
          }
          if (!this.poolMetaByPool.has(CANONICAL_SOL_USDC_ORCA_POOL)) {
            this.poolMetaByPool.set(CANONICAL_SOL_USDC_ORCA_POOL, solOrca);
          }
        }

        // Retroactively upgrade any placeholder mint-prefix symbols in poolMetaByPool once catalog learns the real symbol
        for (const [poolAddr, meta] of this.poolMetaByPool.entries()) {
          if (meta.tokenSymbol === meta.tokenMint.slice(0, 6)) {
            const knownSym = this.resolveKnownSymbol(meta.tokenMint);
            if (knownSym && knownSym !== meta.tokenSymbol) {
              this.poolMetaByPool.set(poolAddr, { ...meta, tokenSymbol: knownSym });
            }
          }
        }

        this.lastCatalogRefreshMs = Date.now();
      } catch (err) {
        console.warn(
          "[solaswarm-stream] catalog refresh warning:",
          err instanceof Error ? err.message : "unknown",
        );
      } finally {
        this.catalogRefreshInFlight = null;
      }
    })();

    this.catalogRefreshInFlight = work;
    return work;
  }

  private broadcastMessage(msg: StreamServerMessage): void {
    if (this.streamClients.size === 0) return;
    const serialized = JSON.stringify(msg);
    const dead: WebSocket[] = [];
    for (const ws of this.streamClients.keys()) {
      try {
        ws.send(serialized);
      } catch {
        dead.push(ws);
      }
    }
    for (const ws of dead) {
      this.removeStreamClient(ws);
    }
  }

  private broadcastStatus(): void {
    const publicState: "connecting" | "connected" | "reconnecting" | "unavailable" =
      this.upstreamState === "idle" ? "connecting" : this.upstreamState;
    this.broadcastMessage({
      type: "status",
      upstreamState: publicState,
      trackedPoolsCount: this.getEffectiveTrackedPools().length,
      trackedTokensCount: this.getEffectiveTrackedTokens().length,
      connectedClients: this.streamClients.size,
    });
  }

  private sendUpstreamSubscriptions(): void {
    const ws = this.upstreamWs;
    if (!ws) return;
    try {
      if (this.upstreamTradeConfirmed) {
        ws.send(buildCoinGeckoSetPoolsFrame(this.getEffectiveTrackedPools()));
      }
      if (this.upstreamPriceConfirmed) {
        ws.send(buildCoinGeckoSetTokensFrame(this.getEffectiveTrackedTokens()));
      }
    } catch {
      // Upstream closed mid-send; close listener handles reconnect if clients remain.
    }
  }

  private cancelIdleShutdown(): void {
    if (this.idleCloseTimer !== null) {
      clearTimeout(this.idleCloseTimer);
      this.idleCloseTimer = null;
    }
    this.idleCloseAtMs = null;
  }

  private scheduleIdleShutdownIfNoClients(): void {
    if (this.streamClients.size > 0) return;
    if (this.upstreamWs === null && this.upstreamReconnectTimer === null) return;
    if (this.idleCloseTimer !== null) return;

    this.idleCloseAtMs = Date.now() + STREAM_IDLE_CLOSE_MS;
    this.idleCloseTimer = setTimeout(() => {
      this.idleCloseTimer = null;
      if (this.streamClients.size === 0) {
        this.closeUpstreamNow("idle_60s_zero_clients");
      }
    }, STREAM_IDLE_CLOSE_MS);

    // Also set a DO alarm safety net for the 60s idle shutdown
    if (this.env.NEON_DATABASE_URL && this.env.NEON_DATABASE_URL.trim().length > 0) {
      const targetAt = this.idleCloseAtMs;
      this.ctx.waitUntil(this.ctx.storage.setAlarm(targetAt).catch(() => undefined));
    }
  }

  private closeUpstreamNow(reason: string): void {
    this.cancelIdleShutdown();
    if (this.upstreamReconnectTimer !== null) {
      clearTimeout(this.upstreamReconnectTimer);
      this.upstreamReconnectTimer = null;
    }
    this.upstreamTradeConfirmed = false;
    this.upstreamPriceConfirmed = false;
    this.upstreamReconnectAttempts = 0;

    const ws = this.upstreamWs;
    this.upstreamWs = null;
    this.upstreamState = "idle";
    if (ws !== null) {
      try {
        ws.close(1000, reason);
      } catch {
        // Ignore already-closed socket
      }
    }
  }

  private scheduleUpstreamReconnect(): void {
    if (this.streamClients.size === 0) {
      this.closeUpstreamNow("zero_clients");
      return;
    }
    if (this.upstreamReconnectTimer !== null) return;

    const delayMs = Math.min(30_000, 2_000 * 2 ** Math.min(this.upstreamReconnectAttempts, 4));
    this.upstreamReconnectAttempts += 1;
    this.upstreamState = "reconnecting";
    this.broadcastStatus();

    this.upstreamReconnectTimer = setTimeout(() => {
      this.upstreamReconnectTimer = null;
      if (this.streamClients.size > 0) {
        this.ctx.waitUntil(this.ensureUpstreamConnected());
      }
    }, delayMs);
  }

  private async ensureUpstreamConnected(): Promise<void> {
    if (this.streamClients.size === 0) return;
    if (
      this.upstreamWs !== null &&
      (this.upstreamState === "connecting" || this.upstreamState === "connected")
    ) {
      return;
    }
    if (this.upstreamConnectInFlight !== null) {
      return this.upstreamConnectInFlight;
    }

    const work = (async () => {
      const apiKey = this.env.COINGECKO_API_KEY?.trim();
      if (!apiKey || apiKey.length === 0) {
        this.upstreamState = "unavailable";
        this.broadcastStatus();
        return;
      }

      this.cancelIdleShutdown();
      if (this.upstreamReconnectTimer !== null) {
        clearTimeout(this.upstreamReconnectTimer);
        this.upstreamReconnectTimer = null;
      }

      await this.refreshStreamCatalog(false);
      if (this.streamClients.size === 0) {
        this.upstreamState = "idle";
        return;
      }

      this.upstreamState = "connecting";
      this.upstreamTradeConfirmed = false;
      this.upstreamPriceConfirmed = false;

      try {
        const resp = await fetch(COINGECKO_WS_UPSTREAM_HTTP_URL, {
          headers: {
            Upgrade: "websocket",
            "x-cg-pro-api-key": apiKey,
          },
        });
        const cfResp = resp as unknown as {
          readonly webSocket?: WebSocket | null;
          readonly status: number;
        };
        const ws = cfResp.webSocket ?? null;
        if (!ws) {
          console.warn(`[solaswarm-stream] upstream upgrade failed (status=${cfResp.status})`);
          this.scheduleUpstreamReconnect();
          return;
        }

        (ws as unknown as { accept(): void }).accept();

        // If all clients disconnected while the upstream WS handshake was in flight,
        // close immediately so we never leak an orphaned upstream connection at 0 clients.
        if (this.streamClients.size === 0) {
          try {
            ws.close(1000, "zero_clients_during_connect");
          } catch {
            // Ignore already-closed socket
          }
          this.upstreamState = "idle";
          return;
        }

        this.upstreamWs = ws;
        this.upstreamState = "connected";
        this.upstreamReconnectAttempts = 0;

        ws.addEventListener("message", (event: MessageEvent) => {
          const raw = typeof event.data === "string" ? event.data : "";
          if (raw.length > 0) {
            this.handleUpstreamFrame(raw);
          }
        });

        ws.addEventListener("close", () => {
          if (this.upstreamWs === ws) {
            this.upstreamWs = null;
            this.upstreamTradeConfirmed = false;
            this.upstreamPriceConfirmed = false;
            if (this.streamClients.size > 0) {
              this.scheduleUpstreamReconnect();
            } else {
              this.upstreamState = "idle";
            }
          }
        });

        ws.addEventListener("error", () => {
          if (this.upstreamWs === ws) {
            try {
              ws.close(1011, "upstream_error");
            } catch {
              // Ignore
            }
          }
        });

        ws.send(buildCoinGeckoSubscribeFrame(CG_CHANNEL_ONCHAIN_TRADE));
        ws.send(buildCoinGeckoSubscribeFrame(CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE));
        this.broadcastStatus();
      } catch (err) {
        console.warn(
          "[solaswarm-stream] upstream connect error:",
          err instanceof Error ? err.message : "unknown",
        );
        this.scheduleUpstreamReconnect();
      }
    })();

    this.upstreamConnectInFlight = work;
    try {
      await work;
    } finally {
      if (this.upstreamConnectInFlight === work) {
        this.upstreamConnectInFlight = null;
      }
    }
  }

  private handleUpstreamFrame(rawText: string): void {
    const parsed = parseCoinGeckoWsFrame(rawText);

    if (parsed.kind === "confirm_subscription") {
      if (parsed.channel === CG_CHANNEL_ONCHAIN_TRADE) {
        this.upstreamTradeConfirmed = true;
        this.sendUpstreamSubscriptions();
      } else if (parsed.channel === CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE) {
        this.upstreamPriceConfirmed = true;
        this.sendUpstreamSubscriptions();
      }
      return;
    }

    if (parsed.kind === "disconnect") {
      if (this.upstreamWs !== null) {
        try {
          this.upstreamWs.close(1012, "upstream_disconnect");
        } catch {
          // Ignore
        }
      }
      return;
    }

    if (parsed.kind === "g1_price") {
      const symbol = this.resolveKnownSymbol(parsed.tokenMint);
      const tick: StreamPriceTick = {
        mint: parsed.tokenMint,
        symbol,
        priceUsd: parsed.priceUsd,
        priceChangePct24h: parsed.priceChangePct24h,
        marketCapUsd: parsed.marketCapUsd,
        volume24hUsd: parsed.volume24hUsd,
        reserveInUsd: parsed.reserveInUsd,
        poolAddress: parsed.poolAddress,
        ts: parsed.tsMs,
      };
      this.setBoundedMapEntry(this.latestPriceByMint, parsed.tokenMint, tick, 128);

      // If a client pinned this mint and G1 reveals its top poolAddress, auto-subscribe G2 on that pool
      if (parsed.poolAddress && isAddress(parsed.poolAddress) && parsed.poolAddress !== parsed.tokenMint) {
        let addedClientPool = false;
        let isPinnedMint = false;
        for (const client of this.streamClients.values()) {
          if (client.pinnedMints.has(parsed.tokenMint)) {
            isPinnedMint = true;
            if (!client.pinnedPools.has(parsed.poolAddress) && client.pinnedPools.size < 6) {
              client.pinnedPools.add(parsed.poolAddress);
              addedClientPool = true;
            }
          }
        }
        const existingPool = this.poolMetaByPool.get(parsed.poolAddress);
        if (existingPool) {
          this.poolMetaByPool.set(parsed.poolAddress, {
            ...existingPool,
            baseTokenPriceUsd: parsed.priceUsd,
            reserveInUsd: parsed.reserveInUsd ?? existingPool.reserveInUsd,
            ...(isPinnedMint ? { pinnedByClient: true } : {}),
          });
        } else if (isPinnedMint) {
          this.setBoundedMapEntry(
            this.poolMetaByPool,
            parsed.poolAddress,
            {
              poolAddress: parsed.poolAddress,
              tokenMint: parsed.tokenMint,
              tokenSymbol: symbol ?? parsed.tokenMint.slice(0, 6),
              tokenName: null,
              dexId: null,
              reserveInUsd: parsed.reserveInUsd ?? 0,
              baseTokenPriceUsd: parsed.priceUsd,
              pinnedByClient: true,
            },
            128,
          );
        }
        if (addedClientPool) {
          this.sendUpstreamSubscriptions();
        }
      }

      this.broadcastMessage({ type: "price", data: tick });
      return;
    }

    if (parsed.kind === "g2_trade") {
      const dedupeKey = `${parsed.txHash}:${parsed.poolAddress}:${parsed.side}`;
      if (this.seenTradeKeys.has(dedupeKey)) {
        return;
      }
      this.seenTradeKeys.add(dedupeKey);
      if (this.seenTradeKeys.size > MAX_DEDUPE_TRADE_KEYS) {
        const oldest = this.seenTradeKeys.values().next().value;
        if (oldest !== undefined) this.seenTradeKeys.delete(oldest);
      }

      const poolMeta = this.poolMetaByPool.get(parsed.poolAddress);
      if (!poolMeta) {
        return;
      }
      const wallet = this.watchlistWallets.get(parsed.txFromAddress);
      if (!shouldBroadcastG2Trade(parsed, poolMeta, wallet)) {
        return;
      }

      const tapeRow = g2TradeToTapeRow(parsed, poolMeta, wallet);
      this.recentLiveTrades.unshift(tapeRow);
      if (this.recentLiveTrades.length > MAX_RECENT_LIVE_TRADES) {
        this.recentLiveTrades.length = MAX_RECENT_LIVE_TRADES;
      }

      this.broadcastMessage({ type: "trade", data: tapeRow });

      // Route live ACTIVE_VERIFIED / PARTIAL_OFF_DEX fills into Swarm + 3-day PIT Crucible
      if (
        wallet !== undefined &&
        isWatchlistCrucibleOrSwarmVerdict(wallet.epistemicVerdict) &&
        poolMeta.tokenMint !== SOL_NATIVE_MINT &&
        parsed.volumeInUsd >= 50
      ) {
        const onchainTrade = g2TradeToOnchainTradeRow(parsed, poolMeta);
        const existingBatch = this.pendingIngestByPool.get(parsed.poolAddress);
        if (existingBatch) {
          if (existingBatch.trades.length < 20) {
            existingBatch.trades.push(onchainTrade);
          }
        } else {
          this.pendingIngestByPool.set(parsed.poolAddress, {
            poolMeta,
            trades: [onchainTrade],
          });
        }
        this.scheduleWatchlistIngestionFlush();
      }
    }
  }

  private scheduleWatchlistIngestionFlush(): void {
    if (this.ingestFlushTimer !== null) return;
    this.ingestFlushTimer = setTimeout(() => {
      this.ingestFlushTimer = null;
      this.ctx.waitUntil(this.flushPendingWatchlistIngestion());
    }, LIVE_INGEST_FLUSH_MS);
  }

  private async flushPendingWatchlistIngestion(): Promise<void> {
    if (this.ingestFlushInFlight || this.pendingIngestByPool.size === 0) return;
    this.ingestFlushInFlight = true;

    const batches = [...this.pendingIngestByPool.values()];
    this.pendingIngestByPool.clear();

    try {
      const neonUrl = this.env.NEON_DATABASE_URL?.trim();
      if (neonUrl && neonUrl.length > 0) {
        const cfg = buildWorkerConfig(this.env);
        const neonRt = buildNeonWorkerRuntimeFromConfig(cfg, neonUrl, false, undefined, {
          includeWebHandler: false,
        });
        try {
          for (const batch of batches) {
            const res = await neonRt.engineRuntime.runPromise(
              Effect.flatMap(SwarmEngine, (engine) =>
                engine.ingestLiveStreamTrades(
                  trackedPoolToMegafilterPool(batch.poolMeta),
                  batch.trades,
                ),
              ),
            );
            this.broadcastIngestOutcomes(batch.poolMeta, res);
          }
          await Effect.runPromise(neonRt.flushPendingWrites());
        } finally {
          await neonRt.dispose().catch(() => undefined);
        }
      } else {
        const { engineRuntime } = this.ensureRuntime();
        for (const batch of batches) {
          const res = await engineRuntime.runPromise(
            Effect.flatMap(SwarmEngine, (engine) =>
              engine.ingestLiveStreamTrades(
                trackedPoolToMegafilterPool(batch.poolMeta),
                batch.trades,
              ),
            ),
          );
          this.broadcastIngestOutcomes(batch.poolMeta, res);
        }
      }
    } catch (err) {
      console.warn(
        "[solaswarm-stream] watchlist ingest warning:",
        err instanceof Error ? err.message : "unknown",
      );
    } finally {
      this.ingestFlushInFlight = false;
      if (this.pendingIngestByPool.size > 0) {
        this.scheduleWatchlistIngestionFlush();
      }
    }
  }

  private broadcastIngestOutcomes(
    poolMeta: StreamTrackedPoolMeta,
    res: {
      readonly acceptedTapeRows: number;
      readonly mutatedSwarms: ReadonlyArray<{
        readonly formationKey: string;
        readonly tokenMint: string;
        readonly symbol: string;
        readonly phase: "Quiet" | "Watching" | "Confirmed" | "Exhausted" | "Invalidated";
        readonly direction: "Accumulation" | "Distribution";
        readonly independentClusters: number;
        readonly requiredClusters: number;
        readonly currentPriceUsd: number | null;
        readonly updatedAt: string;
      }>;
      readonly crucibleOpened: number;
    },
  ): void {
    for (const sw of res.mutatedSwarms) {
      this.broadcastMessage({
        type: "swarm_update",
        data: {
          formationKey: sw.formationKey,
          tokenMint: sw.tokenMint,
          symbol: sw.symbol,
          phase: sw.phase,
          direction: sw.direction,
          independentClusters: sw.independentClusters,
          requiredClusters: sw.requiredClusters,
          currentPriceUsd: sw.currentPriceUsd,
          updatedAt: sw.updatedAt,
        },
      });
    }
    if (res.crucibleOpened > 0) {
      this.broadcastMessage({
        type: "crucible_open",
        data: {
          count: res.crucibleOpened,
          tokenMint: poolMeta.tokenMint,
          symbol: poolMeta.tokenSymbol,
          ts: Date.now(),
        },
      });
    }
  }

  private registerClientSubscriptions(
    client: ConnectedStreamClient,
    mint: string | undefined,
    poolAddress: string | undefined,
  ): boolean {
    let changed = false;
    if (mint && isAddress(mint) && !client.pinnedMints.has(mint) && client.pinnedMints.size < 10) {
      client.pinnedMints.add(mint);
      changed = true;
    }
    if (
      poolAddress &&
      isAddress(poolAddress) &&
      poolAddress !== mint &&
      !client.pinnedPools.has(poolAddress) &&
      client.pinnedPools.size < 6
    ) {
      client.pinnedPools.add(poolAddress);
      if (!this.poolMetaByPool.has(poolAddress) && mint && isAddress(mint)) {
        this.setBoundedMapEntry(
          this.poolMetaByPool,
          poolAddress,
          {
            poolAddress,
            tokenMint: mint,
            tokenSymbol: this.resolveKnownSymbol(mint) ?? mint.slice(0, 6),
            tokenName: null,
            dexId: null,
            reserveInUsd: 0,
            baseTokenPriceUsd: this.latestPriceByMint.get(mint)?.priceUsd ?? null,
            pinnedByClient: true,
          },
          128,
        );
      }
      changed = true;
    }
    return changed;
  }

  private removeStreamClient(ws: WebSocket): void {
    const removed = this.streamClients.get(ws);
    if (!removed) return;
    this.streamClients.delete(ws);
    try {
      ws.close(1000, "closed");
    } catch {
      // Ignore already-closed
    }
    if (this.streamClients.size === 0) {
      this.scheduleIdleShutdownIfNoClients();
    } else if (removed.pinnedMints.size > 0 || removed.pinnedPools.size > 0) {
      this.sendUpstreamSubscriptions();
    }
  }

  private async handleStreamStatus(request: Request): Promise<Response> {
    const cfg = buildWorkerConfig(this.env);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: this.buildResponseHeaders(request, cfg.corsOrigins, {
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        }),
      });
    }
    const body = {
      connectedClients: this.streamClients.size,
      upstreamState: this.upstreamState,
      trackedPoolsCount: this.getEffectiveTrackedPools().length,
      trackedTokensCount: this.getEffectiveTrackedTokens().length,
      watchlistWalletsCount: this.watchlistWallets.size,
      recentLiveTradesCount: this.recentLiveTrades.length,
      idleCloseScheduled: this.idleCloseAtMs !== null,
      idleCloseInMs:
        this.idleCloseAtMs !== null ? Math.max(0, this.idleCloseAtMs - Date.now()) : null,
      idleCloseWindowMs: STREAM_IDLE_CLOSE_MS,
    };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: this.buildResponseHeaders(request, cfg.corsOrigins, {
        "Content-Type": "application/json",
      }),
    });
  }

  private async handleStreamWebSocket(request: Request): Promise<Response> {
    const cfg = buildWorkerConfig(this.env);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: this.buildResponseHeaders(request, cfg.corsOrigins, {
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        }),
      });
    }

    const origin = request.headers.get("Origin");
    if (!isOriginAllowedForStream(origin, cfg.corsOrigins)) {
      return new Response(
        JSON.stringify({
          error: "forbidden",
          message: "Origin not allowed for live trade stream.",
        }),
        {
          status: 403,
          headers: this.buildResponseHeaders(request, cfg.corsOrigins, {
            "Content-Type": "application/json",
          }),
        },
      );
    }

    const upgrade = request.headers.get("Upgrade");
    if (!upgrade || upgrade.toLowerCase() !== "websocket") {
      return new Response(
        JSON.stringify({
          error: "upgrade_required",
          message: "WebSocket upgrade required on /v1/stream/trades.",
        }),
        {
          status: 426,
          headers: this.buildResponseHeaders(request, cfg.corsOrigins, {
            "Content-Type": "application/json",
            Upgrade: "websocket",
          }),
        },
      );
    }

    if (this.streamClients.size >= MAX_STREAM_CLIENTS) {
      return new Response(
        JSON.stringify({
          error: "capacity_exceeded",
          message: "Live trade stream client capacity reached. Please retry shortly.",
        }),
        {
          status: 503,
          headers: this.buildResponseHeaders(request, cfg.corsOrigins, {
            "Content-Type": "application/json",
          }),
        },
      );
    }

    const url = new URL(request.url);
    const reqMint = url.searchParams.get("mint")?.trim() || undefined;
    const reqPool = url.searchParams.get("pool")?.trim() || undefined;

    const pair = new WebSocketPair();
    const clientWs = pair[0];
    const serverWs = pair[1];
    (serverWs as unknown as { accept(): void }).accept();

    const clientEntry: ConnectedStreamClient = {
      ws: serverWs,
      pinnedMints: new Set<string>(),
      pinnedPools: new Set<string>(),
      connectedAtMs: Date.now(),
    };
    this.registerClientSubscriptions(clientEntry, reqMint, reqPool);
    this.streamClients.set(serverWs, clientEntry);
    this.cancelIdleShutdown();

    serverWs.addEventListener("message", (event: MessageEvent) => {
      const raw = typeof event.data === "string" ? event.data : "";
      const cmd = parseStreamClientCommand(raw);
      if (!cmd) return;
      if (cmd.type === "ping") {
        try {
          serverWs.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        } catch {
          this.removeStreamClient(serverWs);
        }
        return;
      }
      if (cmd.type === "subscribe") {
        const changed = this.registerClientSubscriptions(clientEntry, cmd.mint, cmd.poolAddress);
        if (changed) {
          this.sendUpstreamSubscriptions();
        }
      }
    });

    serverWs.addEventListener("close", () => {
      this.removeStreamClient(serverWs);
    });

    serverWs.addEventListener("error", () => {
      this.removeStreamClient(serverWs);
    });

    // Ensure shared upstream CoinGecko WebSocket is opened/updated asynchronously
    this.ctx.waitUntil(
      this.ensureUpstreamConnected().then(() => {
        if (this.streamClients.has(serverWs) && this.upstreamWs !== null) {
          this.sendUpstreamSubscriptions();
        }
      }),
    );

    const hello: StreamServerMessage = {
      type: "hello",
      connectedAt: new Date().toISOString(),
      upstreamState: this.upstreamState === "idle" ? "connecting" : this.upstreamState,
      trackedPoolsCount: this.getEffectiveTrackedPools().length,
      trackedTokensCount: this.getEffectiveTrackedTokens().length,
      recentTrades: this.recentLiveTrades.slice(0, 25),
      latestPrices: [...this.latestPriceByMint.values()].slice(0, 25),
    };
    try {
      serverWs.send(JSON.stringify(hello));
    } catch {
      this.removeStreamClient(serverWs);
    }

    return new Response(null, {
      status: 101,
      webSocket: clientWs,
    } as unknown as ResponseInit);
  }

  override async alarm(): Promise<void> {
    if (this.env.NEON_DATABASE_URL && this.env.NEON_DATABASE_URL.trim().length > 0) {
      if (this.streamClients.size === 0 && (this.upstreamWs !== null || this.idleCloseAtMs !== null)) {
        this.closeUpstreamNow("idle_60s_alarm");
      }
      return;
    }

    if (
      this.streamClients.size === 0 &&
      this.idleCloseAtMs !== null &&
      Date.now() >= this.idleCloseAtMs
    ) {
      this.closeUpstreamNow("idle_60s_alarm");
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
    const url = new URL(request.url);
    if (url.pathname === "/v1/stream/trades") {
      return this.handleStreamWebSocket(request);
    }
    if (url.pathname === "/v1/stream/status") {
      return this.handleStreamStatus(request);
    }
    const { webHandler } = this.ensureRuntime();
    return webHandler(request);
  }
}
