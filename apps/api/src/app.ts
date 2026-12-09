import { isAddress } from "@solana/kit";
import { SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Config, Data, Effect, Layer } from "effect";
import {
  HttpEffect,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { AppConfig } from "./config.ts";
import {
  SOLASWARM_DISCLAIMER,
  type ApiEpistemicVerdict,
  type CohortWindowKey,
  type CopyGuardAuditRequest,
  type CopyGuardSimulateRequest,
  type CopyGuardTradeSide,
  type LeaderboardResponse,
  type LeaderboardWalletRow,
  type SolaSwarmSeedSnapshot,
  type TapeResponse,
  type TokenOhlcvTimeframe,
} from "./domain/index.ts";
import {
  CreditBudgetExceededError,
  makeCoinGeckoCreditGateLayer,
  SwarmPersistence,
} from "./persistence.ts";
import {
  extractClientIp,
  RateLimiter,
  RateLimitExceededError,
  type RateLimitTier,
} from "./rate-limit.ts";
import { CoinGeckoClient } from "./services/coingecko.ts";
import { JupiterClient, SOL_NATIVE_MINT, USDC_MINT } from "./services/jupiter.ts";
import { SolanaRpcClient } from "./services/solana-rpc.ts";
import {
  SwarmEngine,
  SwarmEngineBadRequestError,
  SwarmEngineRateLimitError,
  SwarmEngineUpstreamError,
  type SwarmEngineError,
} from "./services/swarm-engine.ts";
import { SingleFlight } from "./single-flight.ts";

// ---------------------------------------------------------------------------
// Internal HTTP Error Types & Sanitization
// ---------------------------------------------------------------------------

class HttpBadRequestError extends Data.TaggedError("HttpBadRequestError")<{
  readonly message: string;
}> {}

class HttpNotFoundError extends Data.TaggedError("HttpNotFoundError")<{
  readonly message: string;
}> {}

type RouteHandledError =
  | HttpBadRequestError
  | HttpNotFoundError
  | RateLimitExceededError
  | CreditBudgetExceededError
  | SwarmEngineError;

const SENSITIVE_PATTERN =
  /CG-[A-Za-z0-9_-]{8,}|x-cg-pro-api-key|x-api-key|authorization:|bearer\s+[A-Za-z0-9._-]+|sqlite_|syntax error near|no such table|at\s+[^\s]+\s+\([^)]+:\d+:\d+\)|\/home\/|\/Users\//i;

function sanitizePublicMessage(raw: string | undefined, fallback: string): string {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }
  const singleLine = raw.replace(/\r?\n/g, " ").trim();
  if (SENSITIVE_PATTERN.test(singleLine)) {
    return fallback;
  }
  return singleLine.slice(0, 220);
}

function errorToResponse(err: RouteHandledError): HttpServerResponse.HttpServerResponse {
  switch (err._tag) {
    case "HttpBadRequestError":
    case "SwarmEngineBadRequestError":
      return HttpServerResponse.jsonUnsafe(
        {
          error: "bad_request",
          message: sanitizePublicMessage(err.message, "Invalid request parameters."),
        },
        {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        },
      );

    case "HttpNotFoundError":
      return HttpServerResponse.jsonUnsafe(
        {
          error: "not_found",
          message: sanitizePublicMessage(err.message, "Requested resource not found."),
        },
        {
          status: 404,
          headers: { "Cache-Control": "no-store" },
        },
      );

    case "RateLimitExceededError": {
      const retryAfterSeconds = Math.max(1, Math.trunc(err.retryAfterSeconds));
      return HttpServerResponse.jsonUnsafe(
        {
          error: "rate_limit_exceeded",
          message: sanitizePublicMessage(
            err.message,
            `Rate limit exceeded. Retry after ${retryAfterSeconds}s.`,
          ),
          retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(retryAfterSeconds),
          },
        },
      );
    }

    case "CreditBudgetExceededError": {
      const retryAfterSeconds = 300;
      return HttpServerResponse.jsonUnsafe(
        {
          error: "rate_limit_exceeded",
          message: "Daily market data credit budget exceeded. Please retry later.",
          retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(retryAfterSeconds),
          },
        },
      );
    }

    case "SwarmEngineRateLimitError": {
      const retryAfterSeconds = Math.max(1, Math.trunc(err.retryAfterSeconds ?? 60));
      return HttpServerResponse.jsonUnsafe(
        {
          error: "rate_limit_exceeded",
          message: "Market data rate limit or daily credit budget exceeded. Please retry later.",
          retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(retryAfterSeconds),
          },
        },
      );
    }

    case "SwarmEngineUpstreamError":
      return HttpServerResponse.jsonUnsafe(
        {
          error: "upstream_error",
          message: "Upstream market data provider temporarily unavailable.",
        },
        {
          status: err.status === 503 ? 503 : 502,
          headers: { "Cache-Control": "no-store" },
        },
      );
  }
}

function handleRoute<R>(
  effect: Effect.Effect<HttpServerResponse.HttpServerResponse, RouteHandledError, R>,
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, R> {
  return effect.pipe(
    Effect.catch((err) => Effect.succeed(errorToResponse(err))),
    Effect.catchDefect(() =>
      Effect.succeed(
        HttpServerResponse.jsonUnsafe(
          {
            error: "internal_error",
            message: "An unexpected internal error occurred.",
          },
          {
            status: 500,
            headers: { "Cache-Control": "no-store" },
          },
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Security Headers & Strict Non-Wildcard CORS Middleware
// ---------------------------------------------------------------------------

const BASE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};

function sanitizeAllowedOrigins(origins: ReadonlyArray<string>): ReadonlySet<string> {
  const allowed = new Set<string>();
  for (const raw of origins) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.includes("*")) {
      continue;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries
    }
  }
  return allowed;
}

function applySecurityAndCorsHeaders(
  request: HttpServerRequest.HttpServerRequest,
  response: HttpServerResponse.HttpServerResponse,
  allowedOrigins: ReadonlySet<string>,
): HttpServerResponse.HttpServerResponse {
  const origin = request.headers["origin"];
  const isAllowed = typeof origin === "string" && allowedOrigins.has(origin);

  const headers: Record<string, string> = {
    ...BASE_SECURITY_HEADERS,
    Vary: "Origin",
  };
  if (isAllowed) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  if (response.headers["cache-control"] === undefined) {
    headers["Cache-Control"] = "no-store";
  }

  return HttpServerResponse.setHeaders(response, headers);
}

export function makeSecurityAndCorsMiddleware(corsOrigins: ReadonlyArray<string>) {
  const allowedOrigins = sanitizeAllowedOrigins(corsOrigins);

  return HttpRouter.middleware(
    (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;

        if (request.method === "OPTIONS") {
          const origin = request.headers["origin"];
          const isAllowed = typeof origin === "string" && allowedOrigins.has(origin);
          const preflightHeaders: Record<string, string> = {
            ...BASE_SECURITY_HEADERS,
            "Cache-Control": "no-store",
            Vary: "Origin",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
          };
          if (isAllowed) {
            preflightHeaders["Access-Control-Allow-Origin"] = origin;
          }
          return HttpServerResponse.empty({
            status: 204,
            headers: preflightHeaders,
          });
        }

        yield* HttpEffect.appendPreResponseHandler((req, res) => {
          const normalizedRes =
            res.status === 404 && !res.headers["content-type"]
              ? HttpServerResponse.jsonUnsafe(
                  {
                    error: "not_found",
                    message: "Route not found.",
                  },
                  {
                    status: 404,
                    headers: { "Cache-Control": "no-store" },
                  },
                )
              : res;
          return Effect.succeed(applySecurityAndCorsHeaders(req, normalizedRes, allowedOrigins));
        });

        return yield* httpEffect;
      }),
    { global: true },
  );
}

// ---------------------------------------------------------------------------
// Request Helpers (Rate Limiting, Query Parsing, Strict Validation)
// ---------------------------------------------------------------------------

function enforceRateLimit(
  request: HttpServerRequest.HttpServerRequest,
  tier: RateLimitTier,
): Effect.Effect<void, RateLimitExceededError, RateLimiter> {
  return Effect.gen(function* () {
    const limiter = yield* RateLimiter;
    const clientIp = extractClientIp(request.headers);
    yield* limiter.check(tier, clientIp);
  });
}

function parseSearchParams(request: HttpServerRequest.HttpServerRequest): URLSearchParams {
  const rawUrl = request.url;
  const qIdx = rawUrl.indexOf("?");
  return new URLSearchParams(qIdx >= 0 ? rawUrl.slice(qIdx + 1) : "");
}

function validateAddressParam(
  raw: string | undefined,
  field: string,
): Effect.Effect<string, HttpBadRequestError> {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length === 0 || !isAddress(trimmed)) {
    return Effect.fail(
      new HttpBadRequestError({
        message: `Invalid Solana address for ${field}.`,
      }),
    );
  }
  return Effect.succeed(trimmed);
}

type LeaderboardSortKey = "skill" | "pnl" | "coverage" | "pf" | "wr";
type LeaderboardVerdictFilter = "ALL" | ApiEpistemicVerdict;

const VALID_VERDICT_FILTERS: ReadonlySet<string> = new Set<LeaderboardVerdictFilter>([
  "ALL",
  "ACTIVE_VERIFIED",
  "PARTIAL_OFF_DEX",
  "UNMEASURED",
  "BOT_OR_ARB",
  "FAIL",
]);

function sortLeaderboardRows(
  rows: ReadonlyArray<LeaderboardWalletRow>,
  sort: LeaderboardSortKey,
): ReadonlyArray<LeaderboardWalletRow> {
  const copy = [...rows];
  copy.sort((a, b) => {
    switch (sort) {
      case "pnl":
        return b.realizedPnlUsd - a.realizedPnlUsd;
      case "coverage":
        if (b.ledgerCoverageBps !== a.ledgerCoverageBps) {
          return b.ledgerCoverageBps - a.ledgerCoverageBps;
        }
        return b.realizedPnlUsd - a.realizedPnlUsd;
      case "pf": {
        const pfA = a.profitFactor ?? Number.NEGATIVE_INFINITY;
        const pfB = b.profitFactor ?? Number.NEGATIVE_INFINITY;
        if (pfB !== pfA) return pfB - pfA;
        return b.realizedPnlUsd - a.realizedPnlUsd;
      }
      case "wr":
        return b.winRate - a.winRate;
      case "skill":
      default:
        if (b.skillScore !== a.skillScore) return b.skillScore - a.skillScore;
        return b.realizedPnlUsd - a.realizedPnlUsd;
    }
  });
  return copy;
}

function filterLeaderboardResponse(
  base: LeaderboardResponse,
  tier: "A" | "B" | "ALL",
  sort: LeaderboardSortKey,
  includeRejected: boolean,
  verdict: LeaderboardVerdictFilter = "ALL",
): LeaderboardResponse {
  const filteredProven = base.proven.filter((row) => {
    if (tier !== "ALL" && row.tier !== tier) return false;
    if (verdict !== "ALL" && row.epistemicVerdict !== verdict) return false;
    return true;
  });
  const filteredRejected = includeRejected
    ? base.rejected.filter((row) => verdict === "ALL" || row.epistemicVerdict === verdict)
    : [];
  const sortedProven = sortLeaderboardRows(filteredProven, sort);
  const sortedRejected = sortLeaderboardRows(filteredRejected, sort);

  return {
    proven: sortedProven,
    rejected: sortedRejected,
    funnel: base.funnel,
    provenance: {
      ...base.provenance,
      rowsShown: sortedProven.length + sortedRejected.length,
    },
  };
}

function filterTapeResponse(
  base: TapeResponse,
  limit: number,
  kind: "buy" | "sell" | undefined,
): TapeResponse {
  const byKind =
    kind !== undefined ? base.trades.filter((row) => row.kind === kind) : base.trades;
  const sliced = byKind.slice(0, limit);
  let buysCount = 0;
  let sellsCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;
  for (const row of sliced) {
    if (row.kind === "buy") {
      buysCount += 1;
      buyVolumeUsd += row.volumeInUsd;
    } else if (row.kind === "sell") {
      sellsCount += 1;
      sellVolumeUsd += row.volumeInUsd;
    }
  }
  return {
    buysCount,
    sellsCount,
    buyVolumeUsd: Math.round(buyVolumeUsd * 100) / 100,
    sellVolumeUsd: Math.round(sellVolumeUsd * 100) / 100,
    trades: sliced,
    provenance: {
      ...base.provenance,
      rowsShown: sliced.length,
    },
  };
}

function parseCopyGuardSimulateBody(
  rawBody: unknown,
): Effect.Effect<CopyGuardSimulateRequest, HttpBadRequestError> {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Effect.fail(
      new HttpBadRequestError({
        message: "Request body must be a JSON object.",
      }),
    );
  }
  const obj = rawBody as Record<string, unknown>;

  if (typeof obj.tokenMint !== "string" || !isAddress(obj.tokenMint.trim())) {
    return Effect.fail(
      new HttpBadRequestError({
        message: "tokenMint must be a valid Solana address.",
      }),
    );
  }
  const tokenMint = obj.tokenMint.trim();

  let inputMint: string | undefined;
  if (obj.inputMint !== undefined && obj.inputMint !== null) {
    if (typeof obj.inputMint !== "string" || !isAddress(obj.inputMint.trim())) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "inputMint must be a valid Solana address when provided.",
        }),
      );
    }
    const trimmedInputMint = obj.inputMint.trim();
    if (trimmedInputMint !== USDC_MINT && trimmedInputMint !== SOL_NATIVE_MINT) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "Unsupported inputMint. Only USDC and native SOL are supported.",
        }),
      );
    }
    inputMint = trimmedInputMint;
  }

  const effectiveInputMint = inputMint ?? USDC_MINT;
  if (tokenMint === effectiveInputMint) {
    return Effect.fail(
      new HttpBadRequestError({
        message: "tokenMint and inputMint must be different mints.",
      }),
    );
  }

  let side: CopyGuardTradeSide | undefined;
  if (obj.side !== undefined && obj.side !== null) {
    if (obj.side !== "buy" && obj.side !== "sell") {
      return Effect.fail(
        new HttpBadRequestError({
          message: "side must be buy or sell when provided.",
        }),
      );
    }
    side = obj.side;
  }

  let tokenAmountRaw: string | undefined;
  if (obj.tokenAmountRaw !== undefined && obj.tokenAmountRaw !== null) {
    if (typeof obj.tokenAmountRaw !== "string") {
      return Effect.fail(
        new HttpBadRequestError({
          message: "tokenAmountRaw must be a positive integer string when provided.",
        }),
      );
    }
    const trimmedAmt = obj.tokenAmountRaw.trim();
    if (!/^\d+$/.test(trimmedAmt) || BigInt(trimmedAmt) <= 0n) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "tokenAmountRaw must be a positive integer string when provided.",
        }),
      );
    }
    tokenAmountRaw = trimmedAmt;
  }

  const minAmountUsd = side === "sell" && tokenAmountRaw !== undefined ? 1 : 10;
  if (
    typeof obj.amountUsd !== "number" ||
    !Number.isFinite(obj.amountUsd) ||
    obj.amountUsd < minAmountUsd ||
    obj.amountUsd > 100_000
  ) {
    return Effect.fail(
      new HttpBadRequestError({
        message: `amountUsd must be a finite number between ${minAmountUsd} and 100000.`,
      }),
    );
  }
  const amountUsd = obj.amountUsd;

  let userPublicKey: string | undefined;
  if (obj.userPublicKey !== undefined && obj.userPublicKey !== null) {
    if (typeof obj.userPublicKey !== "string" || !isAddress(obj.userPublicKey.trim())) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "userPublicKey must be a valid Solana address when provided.",
        }),
      );
    }
    userPublicKey = obj.userPublicKey.trim();
  }

  let slippageBps: number | undefined;
  if (obj.slippageBps !== undefined && obj.slippageBps !== null) {
    if (
      typeof obj.slippageBps !== "number" ||
      !Number.isFinite(obj.slippageBps) ||
      obj.slippageBps < 1 ||
      obj.slippageBps > 2500
    ) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "slippageBps must be a finite number between 1 and 2500.",
        }),
      );
    }
    slippageBps = Math.trunc(obj.slippageBps);
  }

  return Effect.succeed({
    tokenMint,
    amountUsd,
    ...(inputMint !== undefined ? { inputMint } : {}),
    ...(userPublicKey !== undefined ? { userPublicKey } : {}),
    ...(slippageBps !== undefined ? { slippageBps } : {}),
    ...(side !== undefined ? { side } : {}),
    ...(tokenAmountRaw !== undefined ? { tokenAmountRaw } : {}),
  });
}

function parseCopyGuardAuditBody(
  rawBody: unknown,
): Effect.Effect<CopyGuardAuditRequest, HttpBadRequestError> {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Effect.fail(
      new HttpBadRequestError({
        message: "Request body must be a JSON object.",
      }),
    );
  }
  const obj = rawBody as Record<string, unknown>;

  if (typeof obj.tokenMint !== "string" || !isAddress(obj.tokenMint.trim())) {
    return Effect.fail(
      new HttpBadRequestError({
        message: "tokenMint must be a valid Solana address.",
      }),
    );
  }
  const tokenMint = obj.tokenMint.trim();

  let tradeSizeUsd: number | undefined;
  if (obj.tradeSizeUsd !== undefined && obj.tradeSizeUsd !== null) {
    if (
      typeof obj.tradeSizeUsd !== "number" ||
      !Number.isFinite(obj.tradeSizeUsd) ||
      obj.tradeSizeUsd < 10 ||
      obj.tradeSizeUsd > 100_000
    ) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "tradeSizeUsd must be a finite number between 10 and 100000.",
        }),
      );
    }
    tradeSizeUsd = obj.tradeSizeUsd;
  }

  let inputMint: string | undefined;
  if (obj.inputMint !== undefined && obj.inputMint !== null) {
    if (typeof obj.inputMint !== "string" || !isAddress(obj.inputMint.trim())) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "inputMint must be a valid Solana address when provided.",
        }),
      );
    }
    const trimmedInputMint = obj.inputMint.trim();
    if (trimmedInputMint !== USDC_MINT && trimmedInputMint !== SOL_NATIVE_MINT) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "Unsupported inputMint. Only USDC and native SOL are supported.",
        }),
      );
    }
    inputMint = trimmedInputMint;
  }

  const effectiveInputMint = inputMint ?? USDC_MINT;
  if (tokenMint === effectiveInputMint) {
    return Effect.fail(
      new HttpBadRequestError({
        message: "tokenMint and inputMint must be different mints.",
      }),
    );
  }

  let slippageBps: number | undefined;
  if (obj.slippageBps !== undefined && obj.slippageBps !== null) {
    if (
      typeof obj.slippageBps !== "number" ||
      !Number.isFinite(obj.slippageBps) ||
      obj.slippageBps < 1 ||
      obj.slippageBps > 2500
    ) {
      return Effect.fail(
        new HttpBadRequestError({
          message: "slippageBps must be a finite number between 1 and 2500.",
        }),
      );
    }
    slippageBps = Math.trunc(obj.slippageBps);
  }

  return Effect.succeed({
    tokenMint,
    ...(tradeSizeUsd !== undefined ? { tradeSizeUsd } : {}),
    ...(inputMint !== undefined ? { inputMint } : {}),
    ...(slippageBps !== undefined ? { slippageBps } : {}),
  });
}

const COPYGUARD_SCHEMA_DOCUMENT = {
  schemaVersion: "1.0.0",
  service: "solaswarm-copyguard",
  description:
    "Pre-trade Solana SPL / Token-2022 risk auditing and gated Jupiter v1 swap simulation for AI trading agents, wallets, and B2B execution routers.",
  formalGuarantees: {
    engine: "Vibestack 0.4.0 (Quint + Dafny)",
    dafnyObligationsProved: 168,
    breakdown: {
      swarmMachine: 86,
      cohortIntel: 22,
      copyGuardExec: 34,
      pitCrucible: 26,
    },
    invariants: [
      "alwaysFeeBoundedAndAccounted: 0 <= platformFeeBps <= 100 and platformFeeBps > 0 requires a settlement-matched fee ATA",
      "alwaysBuyBlockedNeverExecutes: BuyGuard BLOCKED verdict always enforces canExecute=false and never builds a buy swap transaction",
      "alwaysHardSellBlockedNeverExecutes: ExitGuard sellBlocked=true (Frozen/Paused/NonTransferable/NoRoute/SimRevert) enforces canExecute=false on sells while permitting salvage sells on high-impact or buy-blocked holdings",
      "stepRefusalOnlyWhenBlocked: blockedRefusalCount increments only on Blocked audits, BuyGuard-refused buys, or ExitGuard-refused hard-blocked sells",
      "alwaysB2bAuditZeroCoinGecko: POST /v1/copyguard/audit consumes strictly 0 CoinGecko credits",
      "stepMonotonicAuditAndExecCounters: audit, refusal, and execution counters are strictly monotonic",
    ],
  },
  metering: {
    protocol: "x402-ready / usage-metered",
    tier: "hackathon_preview_free",
    auditPlannedUnitPriceUsd: 0.005,
    auditCoingeckoCreditsUsed: 0,
    executionFeeStandardBps: 35,
    executionFeeCompetitorBenchmarkBps: 100,
    executionFeeCapBps: 100,
  },
  endpoints: {
    audit: {
      method: "POST",
      path: "/v1/copyguard/audit",
      summary:
        "Fast, zero-CoinGecko pre-trade risk gate using Solana RPC mint inspection and Jupiter round-trip impact quotes.",
      coingeckoCreditsUsed: 0,
      requestSchema: {
        type: "object",
        required: ["tokenMint"],
        properties: {
          tokenMint: { type: "string", description: "Base58 Solana SPL or Token-2022 mint address." },
          tradeSizeUsd: {
            type: "number",
            minimum: 10,
            maximum: 100000,
            default: 2000,
            description: "Notional USD size for Jupiter round-trip liquidity impact test.",
          },
          inputMint: {
            type: "string",
            enum: [USDC_MINT, SOL_NATIVE_MINT],
            default: USDC_MINT,
            description: "Settlement asset mint (USDC or native SOL).",
          },
          slippageBps: {
            type: "integer",
            minimum: 1,
            maximum: 2500,
            default: 100,
            description: "Max slippage tolerance in basis points.",
          },
        },
      },
      responseFields: {
        verdict: ["SAFE", "CAUTION", "UNMEASURED", "BLOCKED"],
        canExecute: "boolean (strictly false when verdict === BLOCKED)",
        machineCode: [
          "PASS_SAFE",
          "PASS_CAUTION_ALLOWLISTED_RWA",
          "PASS_CAUTION_WARN",
          "CAUTION_DORMANT_HOOK",
          "PASS_UNMEASURED_DEPTH",
          "BLOCK_FROZEN_DEFAULT",
          "BLOCK_PAUSED_OR_NON_TRANSFERABLE",
          "BLOCK_TRANSFER_FEE_EXCEEDED",
          "BLOCK_MUTABLE_FEE_AUTHORITY",
          "BLOCK_UNKNOWN_EXTENSION",
          "BLOCK_UNALLOWLISTED_AUTHORITY",
          "BLOCK_THIN_DEPTH_CLIFF",
          "BLOCK_LIQUIDITY_OR_SLIPPAGE",
          "BLOCK_NO_ROUTE",
        ],
      },
    },
    simulate: {
      method: "POST",
      path: "/v1/copyguard/simulate",
      summary:
        "CopyGuard pre-trade safety gate + optional unsigned Jupiter v1 buy/sell swap build and Solana simulateTransaction preflight.",
      requestSchema: {
        type: "object",
        required: ["tokenMint", "amountUsd"],
        properties: {
          tokenMint: { type: "string", description: "Base58 Solana SPL or Token-2022 mint address." },
          inputMint: {
            type: "string",
            enum: [USDC_MINT, SOL_NATIVE_MINT],
            default: USDC_MINT,
            description: "Settlement asset mint (USDC or native SOL).",
          },
          amountUsd: {
            type: "number",
            minimum: 10,
            maximum: 100000,
            description: "Trade size in USD.",
          },
          side: {
            type: "string",
            enum: ["buy", "sell"],
            default: "buy",
            description: "Trade direction: buy (settlement -> token) or sell (token -> settlement).",
          },
          tokenAmountRaw: {
            type: "string",
            pattern: "^[0-9]+$",
            description: "Optional exact raw token base units to sell when side === sell.",
          },
          userPublicKey: {
            type: "string",
            description: "Optional base58 wallet public key to build and simulate unsigned swap transaction.",
          },
          slippageBps: {
            type: "integer",
            minimum: 1,
            maximum: 2500,
            default: 100,
          },
        },
      },
      responseFields: {
        side: ["buy", "sell"],
        executionFee: {
          platformFeeBps: "integer 0..100 (fails closed to 0 when settlement ATA is not configured)",
          standardFeeBps: 35,
          competitorBenchmarkBps: 100,
          mode: ["hackathon_preview_0bps", "active_fee"],
        },
        simulation: "object | null (strictly null when copyGuard.verdict === BLOCKED)",
      },
    },
    portfolio: {
      method: "GET",
      path: "/v1/portfolio/:address",
      summary:
        "Canonical Solana wallet portfolio merging on-chain SOL, SPL, and Token-2022 balances with CoinGecko pricing and CopyGuard quick-sell eligibility.",
      pathParams: {
        address: {
          type: "string",
          description: "Base58 Solana wallet public key.",
        },
      },
      responseFields: {
        walletAddress: "string",
        solBalance: "number",
        solValueUsd: "number | null",
        totalValueUsd: "number",
        holdingsCount: "integer",
        token2022Count: "integer",
        safeCount: "integer",
        cautionCount: "integer",
        blockedCount: "integer",
        holdings:
          "PortfolioHoldingRow[] (copyGuardVerdict, frozen, transferFeeBps, canQuickSell, isSettlementAsset)",
      },
    },
  },
  disclaimer: SOLASWARM_DISCLAIMER,
} as const;

// ---------------------------------------------------------------------------
// 11 Locked Routes (ZERO /v1/rpc-relay)
// ---------------------------------------------------------------------------

const SolaSwarmRoutes = HttpRouter.addAll([
  // 1. GET /v1/health
  HttpRouter.route("GET", "/v1/health", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getHealth();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }),
    ),
  ),

  // 2. GET /v1/overview
  HttpRouter.route("GET", "/v1/overview", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getOverview();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=45" },
        });
      }),
    ),
  ),

  // 3. GET /v1/leaderboard
  HttpRouter.route("GET", "/v1/leaderboard", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const params = parseSearchParams(request);

        const rawTier = (params.get("tier") ?? "ALL").toUpperCase();
        if (rawTier !== "A" && rawTier !== "B" && rawTier !== "ALL") {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "tier query parameter must be one of A, B, or ALL.",
            }),
          );
        }

        const rawSort = (params.get("sort") ?? "skill").toLowerCase();
        if (
          rawSort !== "skill" &&
          rawSort !== "pnl" &&
          rawSort !== "coverage" &&
          rawSort !== "pf" &&
          rawSort !== "wr"
        ) {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "sort query parameter must be one of skill, pnl, coverage, pf, or wr.",
            }),
          );
        }

        const rawVerdict = (params.get("verdict") ?? "ALL").trim().toUpperCase();
        if (!VALID_VERDICT_FILTERS.has(rawVerdict)) {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message:
                "verdict query parameter must be one of ALL, ACTIVE_VERIFIED, PARTIAL_OFF_DEX, UNMEASURED, BOT_OR_ARB, or FAIL.",
            }),
          );
        }

        const rawIncludeRejected = (params.get("includeRejected") ?? "true").toLowerCase();
        if (rawIncludeRejected !== "true" && rawIncludeRejected !== "false") {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "includeRejected query parameter must be true or false.",
            }),
          );
        }

        const engine = yield* SwarmEngine;
        const base = yield* engine.getLeaderboard();
        const filtered = filterLeaderboardResponse(
          base,
          rawTier,
          rawSort,
          rawIncludeRejected === "true",
          rawVerdict as LeaderboardVerdictFilter,
        );
        return HttpServerResponse.jsonUnsafe(filtered, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 4. GET /v1/swarms
  HttpRouter.route("GET", "/v1/swarms", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getSwarms();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 5. GET /v1/proof-wall
  HttpRouter.route("GET", "/v1/proof-wall", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getProofWall();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 6. GET /v1/tape
  HttpRouter.route("GET", "/v1/tape", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const params = parseSearchParams(request);

        let limit = 50;
        const rawLimit = params.get("limit");
        if (rawLimit !== null && rawLimit.trim().length > 0) {
          const parsed = Number(rawLimit);
          if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
            return yield* Effect.fail(
              new HttpBadRequestError({
                message: "limit query parameter must be an integer between 1 and 200.",
              }),
            );
          }
          limit = parsed;
        }

        let kind: "buy" | "sell" | undefined;
        const rawKind = params.get("kind");
        if (rawKind !== null && rawKind.trim().length > 0) {
          const lower = rawKind.trim().toLowerCase();
          if (lower !== "buy" && lower !== "sell") {
            return yield* Effect.fail(
              new HttpBadRequestError({
                message: "kind query parameter must be buy or sell.",
              }),
            );
          }
          kind = lower;
        }

        const engine = yield* SwarmEngine;
        const base = yield* engine.getTape();
        const filtered = filterTapeResponse(base, limit, kind);
        return HttpServerResponse.jsonUnsafe(filtered, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 7. GET /v1/rwas
  HttpRouter.route("GET", "/v1/rwas", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getRwas();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 8. GET /v1/token/:mint
  HttpRouter.route("GET", "/v1/token/:mint", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const routeParams = yield* HttpRouter.params;
        const mint = yield* validateAddressParam(routeParams.mint, "mint");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getTokenDetail(mint);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 22. GET /v1/token/:mint/ohlcv
  HttpRouter.route("GET", "/v1/token/:mint/ohlcv", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const routeParams = yield* HttpRouter.params;
        const mint = yield* validateAddressParam(routeParams.mint, "mint");
        const params = parseSearchParams(request);
        const rawTf = (params.get("tf") ?? "1h").trim().toLowerCase();
        const validTfs = new Set<TokenOhlcvTimeframe>(["1m", "5m", "15m", "1h", "4h", "1d"]);
        if (!validTfs.has(rawTf as TokenOhlcvTimeframe)) {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "tf query parameter must be one of 1m, 5m, 15m, 1h, 4h, or 1d.",
            }),
          );
        }
        const rawPool = params.get("pool")?.trim() ?? "";
        if (rawPool.length > 0 && !isAddress(rawPool)) {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "Invalid Solana address for pool.",
            }),
          );
        }
        const engine = yield* SwarmEngine;
        const body = yield* engine.getTokenOhlcv(
          mint,
          rawTf as TokenOhlcvTimeframe,
          rawPool.length > 0 ? rawPool : null,
        );
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 9. GET /v1/wallet/:address
  HttpRouter.route("GET", "/v1/wallet/:address", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const routeParams = yield* HttpRouter.params;
        const address = yield* validateAddressParam(routeParams.address, "address");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getWalletProfile(address);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 10. GET /v1/diagnose/:address
  HttpRouter.route("GET", "/v1/diagnose/:address", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "expensive");
        const routeParams = yield* HttpRouter.params;
        const address = yield* validateAddressParam(routeParams.address, "address");
        const engine = yield* SwarmEngine;
        const body = yield* engine.diagnoseWallet(address);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }),
    ),
  ),

  // 11. POST /v1/copyguard/simulate
  HttpRouter.route("POST", "/v1/copyguard/simulate", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "expensive");
        const rawJson = yield* request.json.pipe(
          Effect.mapError(
            () =>
              new HttpBadRequestError({
                message: "Request body must be valid JSON.",
              }),
          ),
        );
        const payload = yield* parseCopyGuardSimulateBody(rawJson);
        const engine = yield* SwarmEngine;
        const body = yield* engine.simulateCopyGuard(payload);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }),
    ),
  ),

  // 12. GET /v1/heatmap
  HttpRouter.route("GET", "/v1/heatmap", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getHeatmap();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=45" },
        });
      }),
    ),
  ),

  // 13. GET /v1/feed
  HttpRouter.route("GET", "/v1/feed", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getFeed();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=45" },
        });
      }),
    ),
  ),

  // 14. GET /v1/state
  HttpRouter.route("GET", "/v1/state", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getIntelligenceState();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }),
    ),
  ),

  // 15. GET /v1/intel/matrix
  HttpRouter.route("GET", "/v1/intel/matrix", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const params = parseSearchParams(request);
        const rawWindow = (params.get("window") ?? "24h").trim().toLowerCase();
        if (
          rawWindow !== "24h" &&
          rawWindow !== "7d" &&
          rawWindow !== "30d" &&
          rawWindow !== "all"
        ) {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "window query parameter must be one of 24h, 7d, 30d, or all.",
            }),
          );
        }
        const windowKey: CohortWindowKey = rawWindow;
        const engine = yield* SwarmEngine;
        const body = yield* engine.getCohortMatrix(windowKey);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=30" },
        });
      }),
    ),
  ),

  // 16. POST /v1/copyguard/audit
  HttpRouter.route("POST", "/v1/copyguard/audit", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "expensive");
        const rawJson = yield* request.json.pipe(
          Effect.mapError(
            () =>
              new HttpBadRequestError({
                message: "Request body must be valid JSON.",
              }),
          ),
        );
        const payload = yield* parseCopyGuardAuditBody(rawJson);
        const engine = yield* SwarmEngine;
        const body = yield* engine.auditCopyGuard(payload);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }),
    ),
  ),

  // 17. GET /v1/copyguard/schema
  HttpRouter.route("GET", "/v1/copyguard/schema", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        return HttpServerResponse.jsonUnsafe(COPYGUARD_SCHEMA_DOCUMENT, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=300" },
        });
      }),
    ),
  ),

  // 18. GET /v1/portfolio/:address
  HttpRouter.route("GET", "/v1/portfolio/:address", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const routeParams = yield* HttpRouter.params;
        const address = yield* validateAddressParam(routeParams.address, "address");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getPortfolio(address);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 19. GET /v1/research/crucible
  HttpRouter.route("GET", "/v1/research/crucible", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const engine = yield* SwarmEngine;
        const body = yield* engine.getPitCrucible();
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 20. GET /v1/search
  HttpRouter.route("GET", "/v1/search", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        const params = parseSearchParams(request);
        const rawQ = (params.get("q") ?? "").trim();
        if (rawQ.length === 0 || rawQ.length > 64) {
          return yield* Effect.fail(
            new HttpBadRequestError({
              message: "q query parameter must be between 1 and 64 characters.",
            }),
          );
        }
        let limit = 10;
        const rawLimit = params.get("limit");
        if (rawLimit !== null && rawLimit.trim().length > 0) {
          const parsed = Number(rawLimit);
          if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
            return yield* Effect.fail(
              new HttpBadRequestError({
                message: "limit query parameter must be an integer between 1 and 20.",
              }),
            );
          }
          limit = parsed;
        }
        const engine = yield* SwarmEngine;
        const body = yield* engine.search(rawQ, limit);
        return HttpServerResponse.jsonUnsafe(body, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=15" },
        });
      }),
    ),
  ),

  // 21. GET /v1/stream/trades (non-WebSocket fallback; Cloudflare Worker routes WS upgrades to SolaSwarmCoordinatorDO)
  HttpRouter.route("GET", "/v1/stream/trades", (request) =>
    handleRoute(
      Effect.gen(function* () {
        yield* enforceRateLimit(request, "general");
        return HttpServerResponse.jsonUnsafe(
          {
            error: "upgrade_required",
            message: "WebSocket upgrade required on /v1/stream/trades.",
          },
          {
            status: 426,
            headers: {
              "Cache-Control": "no-store",
              Upgrade: "websocket",
            },
          },
        );
      }),
    ),
  ),
]);

// ---------------------------------------------------------------------------
// App Layer & Web Handler Composition
// ---------------------------------------------------------------------------

export interface AppLayerOverrides {
  readonly appConfig?: Layer.Layer<AppConfig, Config.ConfigError>;
  readonly persistence?: Layer.Layer<SwarmPersistence>;
  readonly swarmEngine?: Layer.Layer<SwarmEngine>;
  readonly rateLimiter?: Layer.Layer<RateLimiter>;
  readonly singleFlight?: Layer.Layer<SingleFlight>;
  readonly coinGecko?: Layer.Layer<CoinGeckoClient>;
  readonly jupiter?: Layer.Layer<JupiterClient>;
  readonly solanaRpc?: Layer.Layer<SolanaRpcClient>;
  readonly seedOverride?: SolaSwarmSeedSnapshot;
}

export function makeAppLayer(
  corsOrigins: ReadonlyArray<string>,
  overrides?: AppLayerOverrides,
) {
  const configLayer = overrides?.appConfig ?? AppConfig.layer;
  const persistenceLayer = overrides?.persistence ?? SwarmPersistence.memoryLayer;
  const creditGateLayer = makeCoinGeckoCreditGateLayer().pipe(
    Layer.provide(Layer.mergeAll(persistenceLayer, configLayer)),
  );

  const coinGeckoLayer =
    overrides?.coinGecko ??
    CoinGeckoClient.layer.pipe(
      Layer.provide(Layer.mergeAll(configLayer, creditGateLayer)),
    );
  const jupiterLayer =
    overrides?.jupiter ?? JupiterClient.layer.pipe(Layer.provide(configLayer));
  const solanaRpcLayer =
    overrides?.solanaRpc ?? SolanaRpcClient.layer.pipe(Layer.provide(configLayer));

  const swarmStoreLayer = SwarmFormationStore.layer;
  const singleFlightLayer = overrides?.singleFlight ?? SingleFlight.layer;

  const swarmEngineLayer =
    overrides?.swarmEngine ??
    SwarmEngine.makeLayer(overrides?.seedOverride).pipe(
      Layer.provide(
        Layer.mergeAll(
          configLayer,
          coinGeckoLayer,
          jupiterLayer,
          solanaRpcLayer,
          swarmStoreLayer,
          persistenceLayer,
          singleFlightLayer,
        ),
      ),
    );

  const rateLimiterLayer = overrides?.rateLimiter ?? RateLimiter.layer;

  const servicesLayer = Layer.mergeAll(swarmEngineLayer, rateLimiterLayer);

  const routesWithServices = SolaSwarmRoutes.pipe(
    HttpRouter.provideRequest(servicesLayer),
    Layer.provide(servicesLayer),
  );

  return Layer.mergeAll(
    routesWithServices,
    makeSecurityAndCorsMiddleware(corsOrigins),
  );
}

export function createWebHandler(
  corsOrigins: ReadonlyArray<string>,
  overrides?: AppLayerOverrides,
) {
  const appLayer = makeAppLayer(corsOrigins, overrides).pipe(
    Layer.provide(HttpServer.layerServices),
  );
  return HttpRouter.toWebHandler(appLayer, { disableLogger: true });
}
