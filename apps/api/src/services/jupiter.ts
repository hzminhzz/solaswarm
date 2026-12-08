import { isAddress } from "@solana/kit";
import {
  Cache,
  Context,
  Data,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Redacted,
  Ref,
  Semaphore,
} from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AppConfig } from "../config.ts";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" as const;
export const SOL_NATIVE_MINT = "So11111111111111111111111111111111111111112" as const;
const USDC_DECIMALS_MULTIPLIER = 1_000_000;

export class JupiterNoRoutesError extends Data.TaggedError("JupiterNoRoutesError")<{
  readonly inputMint: string;
  readonly outputMint: string;
  readonly amountRaw: string;
  readonly status?: number;
  readonly message: string;
}> {}

export class JupiterRateLimitError extends Data.TaggedError("JupiterRateLimitError")<{
  readonly endpoint: string;
  readonly status: number;
  readonly attempts: number;
  readonly message: string;
}> {}

export class JupiterRequestError extends Data.TaggedError("JupiterRequestError")<{
  readonly endpoint: string;
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type JupiterError = JupiterNoRoutesError | JupiterRateLimitError | JupiterRequestError;

export interface JupiterRoutePlanLeg {
  readonly swapInfo?: {
    readonly ammKey?: string;
    readonly label?: string;
    readonly inputMint?: string;
    readonly outputMint?: string;
    readonly inAmount?: string;
    readonly outAmount?: string;
    readonly feeAmount?: string;
    readonly feeMint?: string;
  };
  readonly percent?: number;
  readonly [key: string]: unknown;
}

export interface JupiterQuoteResponse {
  readonly inputMint: string;
  readonly inAmount: string;
  readonly outputMint: string;
  readonly outAmount: string;
  readonly otherAmountThreshold?: string;
  readonly swapMode?: string;
  readonly slippageBps?: number;
  readonly priceImpactPct?: string;
  readonly routePlan?: ReadonlyArray<JupiterRoutePlanLeg>;
  readonly contextSlot?: number;
  readonly timeTaken?: number;
  readonly error?: string;
  readonly errorCode?: string;
  readonly [key: string]: unknown;
}

export interface JupiterQuoteParams {
  readonly inputMint: string;
  readonly outputMint: string;
  readonly amountRaw: bigint | string;
  readonly slippageBps?: number;
  readonly platformFeeBps?: number;
  readonly bypassCache?: boolean;
  readonly maxRetries?: number;
}

export interface JupiterBuildSwapParams {
  readonly quoteResponse: JupiterQuoteResponse;
  readonly userPublicKey: string;
  readonly feeAccount?: string;
}

export interface JupiterSwapResult {
  readonly swapTransaction: string;
  readonly lastValidBlockHeight: number;
}

export interface JupiterRoundTripImpactParams {
  readonly tokenMint: string;
  readonly usdcAmountUsd: number;
  readonly inputMint?: string;
  readonly inputAmountRaw?: bigint | string;
  readonly slippageBps?: number;
  readonly bypassCache?: boolean;
  readonly maxRetries?: number;
}

export interface JupiterRoundTripImpactResult {
  readonly tokenMint: string;
  readonly inputMint: string;
  readonly inputAmountRaw: string;
  readonly usdcAmountUsd: number;
  readonly entryOutAmountRaw: string;
  readonly exitUsdcAmountRaw: string;
  readonly roundTripImpactBps: number;
  readonly buyPriceImpactPct: number | null;
  readonly sellPriceImpactPct: number | null;
  readonly routeDexes: ReadonlyArray<string>;
  readonly buyQuote: JupiterQuoteResponse;
  readonly sellQuote: JupiterQuoteResponse;
}

export interface JupiterClientShape {
  readonly quote: (
    params: JupiterQuoteParams,
  ) => Effect.Effect<JupiterQuoteResponse, JupiterError>;
  readonly buildSwap: (
    params: JupiterBuildSwapParams,
  ) => Effect.Effect<JupiterSwapResult, JupiterRateLimitError | JupiterRequestError>;
  readonly quoteRoundTripImpact: (
    params: JupiterRoundTripImpactParams,
  ) => Effect.Effect<JupiterRoundTripImpactResult, JupiterError>;
}

interface RawSwapResponse {
  readonly swapTransaction?: unknown;
  readonly lastValidBlockHeight?: unknown;
}

const MAX_429_RETRIES = 3;
const QUOTE_CACHE_CAPACITY = 512;
const DEFAULT_SLIPPAGE_BPS = 100;

function isNoRoutesResponse(status: number, bodyText: string): boolean {
  const lower = bodyText.toLowerCase();
  return (
    status === 400 ||
    status === 404 ||
    lower.includes("no_routes") ||
    lower.includes("could not find any route") ||
    lower.includes("could_not_find_any_route") ||
    lower.includes("not tradable") ||
    lower.includes("token_not_tradable")
  );
}

function compute429BackoffMs(attempt: number, retryAfterHeader: string | undefined): number {
  const retryAfterSec = retryAfterHeader !== undefined ? Number(retryAfterHeader) : 0;
  const retryAfterMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 0;
  const exponentialMs = Math.min(16_000, 1500 * 2 ** attempt);
  const jitterMs = Math.floor(Math.random() * 250);
  return Math.max(retryAfterMs, exponentialMs + jitterMs);
}

function parseOptionalFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function computeRoundTripImpactBps(inUsdc: number, exitUsdc: number): number {
  if (!Number.isFinite(inUsdc) || inUsdc <= 0 || !Number.isFinite(exitUsdc)) {
    return 10_000;
  }
  return Math.max(0, Math.round(((inUsdc - exitUsdc) / inUsdc) * 10_000));
}

export function extractRouteDexes(
  ...quotes: ReadonlyArray<JupiterQuoteResponse>
): ReadonlyArray<string> {
  const dexes: string[] = [];
  const seen = new Set<string>();
  for (const quote of quotes) {
    const plan = Array.isArray(quote.routePlan) ? quote.routePlan : [];
    for (const leg of plan) {
      const label = typeof leg.swapInfo?.label === "string" ? leg.swapInfo.label.trim() : "";
      if (label.length > 0 && !seen.has(label)) {
        seen.add(label);
        dexes.push(label);
      }
    }
  }
  return dexes;
}

export class JupiterClient extends Context.Service<JupiterClient, JupiterClientShape>()(
  "@solaswarm/api/JupiterClient",
) {
  static readonly layerFromHttpClient: Layer.Layer<
    JupiterClient,
    never,
    AppConfig | HttpClient.HttpClient
  > = Layer.effect(
    JupiterClient,
    Effect.gen(function* () {
      const cfg = yield* AppConfig;
      const httpClient = yield* HttpClient.HttpClient;
      const semaphore = yield* Semaphore.make(1);
      const nextAllowedAtRef = yield* Ref.make(0);

      const baseUrl = cfg.jupiterApiBaseUrl.replace(/\/+$/, "");
      const minSpacingMs = cfg.jupiterMinSpacingMs;
      const jupiterApiKey = cfg.jupiterApiKey;

      const withOptionalApiKey = (req: HttpClientRequest.HttpClientRequest) => {
        if (jupiterApiKey === undefined) {
          return req;
        }
        const key = Redacted.value(jupiterApiKey).trim();
        return key.length > 0 ? HttpClientRequest.setHeader(req, "x-api-key", key) : req;
      };

      const executePaced = (
        endpoint: string,
        buildRequest: () => HttpClientRequest.HttpClientRequest,
        maxRetries?: number,
      ): Effect.Effect<
        { readonly status: number; readonly text: string },
        JupiterRateLimitError | JupiterRequestError
      > => {
        const effectiveMaxRetries =
          maxRetries === undefined
            ? MAX_429_RETRIES
            : Math.min(MAX_429_RETRIES, Math.max(0, Math.trunc(maxRetries)));
        return Effect.gen(function* () {
          for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
            const response = yield* semaphore.withPermits(1)(
              Effect.gen(function* () {
                const now = Date.now();
                const waitMs = yield* Ref.modify(nextAllowedAtRef, (nextAllowedAt) => {
                  const delay = Math.max(0, nextAllowedAt - now);
                  const scheduledNext = Math.max(now, nextAllowedAt) + minSpacingMs;
                  return [delay, scheduledNext] as const;
                });
                if (waitMs > 0) {
                  yield* Effect.sleep(Duration.millis(waitMs));
                }

                const req = withOptionalApiKey(
                  HttpClientRequest.acceptJson(buildRequest()),
                );

                const res = yield* httpClient.execute(req).pipe(
                  Effect.mapError(
                    (cause) =>
                      new JupiterRequestError({
                        endpoint,
                        message: `Jupiter HTTP transport failure on ${endpoint}`,
                        cause,
                      }),
                  ),
                );

                const text = yield* res.text.pipe(
                  Effect.mapError(
                    (cause) =>
                      new JupiterRequestError({
                        endpoint,
                        status: res.status,
                        message: `Failed to read Jupiter response body on ${endpoint}`,
                        cause,
                      }),
                  ),
                );

                return {
                  status: res.status,
                  retryAfter: res.headers["retry-after"],
                  text,
                };
              }),
            );

            if (response.status === 429) {
              if (attempt >= effectiveMaxRetries) {
                return yield* Effect.fail(
                  new JupiterRateLimitError({
                    endpoint,
                    status: 429,
                    attempts: attempt + 1,
                    message: `Jupiter rate-limited (HTTP 429) after ${attempt + 1} attempts on ${endpoint}`,
                  }),
                );
              }
              const backoffMs = compute429BackoffMs(attempt, response.retryAfter);
              yield* Ref.update(nextAllowedAtRef, (prev) => Math.max(prev, Date.now() + backoffMs));
              yield* Effect.sleep(Duration.millis(backoffMs));
              continue;
            }

            return { status: response.status, text: response.text };
          }

          return yield* Effect.fail(
            new JupiterRateLimitError({
              endpoint,
              status: 429,
              attempts: effectiveMaxRetries + 1,
              message: `Jupiter exhausted 429 retries on ${endpoint}`,
            }),
          );
        });
      };

      const fetchQuoteUncached = (
        inputMint: string,
        outputMint: string,
        amountRaw: string,
        slippageBps: number,
        platformFeeBps: number = 0,
        maxRetries?: number,
      ): Effect.Effect<JupiterQuoteResponse, JupiterError> =>
        Effect.gen(function* () {
          const feeBps = Number.isFinite(platformFeeBps)
            ? Math.min(100, Math.max(0, Math.trunc(platformFeeBps)))
            : 0;
          const qs = new URLSearchParams({
            inputMint,
            outputMint,
            amount: amountRaw,
            slippageBps: String(slippageBps),
          });
          if (feeBps > 0) {
            qs.set("platformFeeBps", String(feeBps));
          }
          const endpoint = `/swap/v1/quote?${qs.toString()}`;
          const url = `${baseUrl}${endpoint}`;

          const { status, text } = yield* executePaced(
            endpoint,
            () => HttpClientRequest.get(url),
            maxRetries,
          );

          if (status < 200 || status >= 300) {
            const snippet = text.slice(0, 300);
            if (isNoRoutesResponse(status, snippet)) {
              return yield* Effect.fail(
                new JupiterNoRoutesError({
                  inputMint,
                  outputMint,
                  amountRaw,
                  status,
                  message: `Jupiter no routes (HTTP ${status}): ${snippet}`,
                }),
              );
            }
            return yield* Effect.fail(
              new JupiterRequestError({
                endpoint,
                status,
                message: `Jupiter quote failed (HTTP ${status}): ${snippet}`,
              }),
            );
          }

          const parsed = yield* Effect.try({
            try: () => JSON.parse(text) as JupiterQuoteResponse,
            catch: (cause) =>
              new JupiterRequestError({
                endpoint,
                status,
                message: "Invalid JSON in Jupiter quote response",
                cause,
              }),
          });

          if (
            !parsed ||
            typeof parsed !== "object" ||
            typeof parsed.outAmount !== "string" ||
            parsed.outAmount.length === 0 ||
            typeof parsed.error === "string" ||
            parsed.errorCode === "COULD_NOT_FIND_ANY_ROUTE"
          ) {
            return yield* Effect.fail(
              new JupiterNoRoutesError({
                inputMint,
                outputMint,
                amountRaw,
                status,
                message:
                  parsed?.error ?? parsed?.errorCode ?? "Jupiter returned quote without outAmount",
              }),
            );
          }

          return parsed;
        });

      const quoteCache = yield* Cache.makeWith(
        (key: string) => {
          const [inputMint, outputMint, amountRaw, slippageStr, feeBpsStr] = key.split("|");
          return fetchQuoteUncached(
            inputMint ?? "",
            outputMint ?? "",
            amountRaw ?? "0",
            Number(slippageStr ?? DEFAULT_SLIPPAGE_BPS),
            Number(feeBpsStr ?? 0),
          );
        },
        {
          capacity: QUOTE_CACHE_CAPACITY,
          timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.seconds(60)),
        },
      );

      const quote: JupiterClientShape["quote"] = (params) => {
        const inputMint = params.inputMint.trim();
        const outputMint = params.outputMint.trim();
        if (!isAddress(inputMint) || !isAddress(outputMint)) {
          return Effect.fail(
            new JupiterRequestError({
              endpoint: "/swap/v1/quote",
              message: "Invalid Solana base58 mint address in Jupiter quote request",
            }),
          );
        }
        const amountStr =
          typeof params.amountRaw === "bigint" ? params.amountRaw.toString() : params.amountRaw.trim();
        if (!/^\d+$/.test(amountStr) || BigInt(amountStr) <= 0n) {
          return Effect.fail(
            new JupiterRequestError({
              endpoint: "/swap/v1/quote",
              message: "Jupiter quote amountRaw must be a positive integer string",
            }),
          );
        }
        const slippageBps = Math.max(0, Math.trunc(params.slippageBps ?? DEFAULT_SLIPPAGE_BPS));
        const feeBps =
          params.platformFeeBps !== undefined && Number.isFinite(params.platformFeeBps)
            ? Math.min(100, Math.max(0, Math.trunc(params.platformFeeBps)))
            : 0;
        if (params.bypassCache === true) {
          return fetchQuoteUncached(
            inputMint,
            outputMint,
            amountStr,
            slippageBps,
            feeBps,
            params.maxRetries,
          );
        }
        const cacheKey = `${inputMint}|${outputMint}|${amountStr}|${slippageBps}|${feeBps}`;
        if (params.maxRetries === undefined) {
          return Cache.get(quoteCache, cacheKey);
        }
        return Effect.gen(function* () {
          const cached = yield* Cache.getSuccess(quoteCache, cacheKey);
          if (Option.isSome(cached)) {
            return cached.value;
          }
          const fetched = yield* fetchQuoteUncached(
            inputMint,
            outputMint,
            amountStr,
            slippageBps,
            feeBps,
            params.maxRetries,
          );
          yield* Cache.set(quoteCache, cacheKey, fetched);
          return fetched;
        });
      };

      const buildSwap: JupiterClientShape["buildSwap"] = ({
        quoteResponse,
        userPublicKey,
        feeAccount,
      }) =>
        Effect.gen(function* () {
          const validUserKey = userPublicKey.trim();
          if (!isAddress(validUserKey)) {
            return yield* Effect.fail(
              new JupiterRequestError({
                endpoint: "/swap/v1/swap",
                message: "Invalid Solana userPublicKey address",
              }),
            );
          }

          const trimmedFeeAccount = feeAccount?.trim();
          const validFeeAccount =
            trimmedFeeAccount !== undefined &&
            trimmedFeeAccount.length > 0 &&
            isAddress(trimmedFeeAccount)
              ? trimmedFeeAccount
              : undefined;

          const endpoint = "/swap/v1/swap";
          const url = `${baseUrl}${endpoint}`;
          const payload = {
            quoteResponse,
            userPublicKey: validUserKey,
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            ...(validFeeAccount !== undefined ? { feeAccount: validFeeAccount } : {}),
          };

          const { status, text } = yield* executePaced(endpoint, () =>
            HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(url), payload),
          );

          if (status < 200 || status >= 300) {
            return yield* Effect.fail(
              new JupiterRequestError({
                endpoint,
                status,
                message: `Jupiter swap build failed (HTTP ${status}): ${text.slice(0, 300)}`,
              }),
            );
          }

          const parsed = yield* Effect.try({
            try: () => JSON.parse(text) as RawSwapResponse,
            catch: (cause) =>
              new JupiterRequestError({
                endpoint,
                status,
                message: "Invalid JSON in Jupiter swap build response",
                cause,
              }),
          });

          if (typeof parsed.swapTransaction !== "string" || parsed.swapTransaction.length === 0) {
            return yield* Effect.fail(
              new JupiterRequestError({
                endpoint,
                status,
                message: "Jupiter swap build response missing swapTransaction",
              }),
            );
          }

          const lastValidBlockHeight =
            typeof parsed.lastValidBlockHeight === "number" &&
            Number.isFinite(parsed.lastValidBlockHeight)
              ? parsed.lastValidBlockHeight
              : 0;

          return {
            swapTransaction: parsed.swapTransaction,
            lastValidBlockHeight,
          };
        });

      const quoteRoundTripImpact: JupiterClientShape["quoteRoundTripImpact"] = (params) =>
        Effect.gen(function* () {
          const { tokenMint, usdcAmountUsd, slippageBps, bypassCache, maxRetries } = params;
          const validTokenMint = tokenMint.trim();
          if (!isAddress(validTokenMint)) {
            return yield* Effect.fail(
              new JupiterRequestError({
                endpoint: "/swap/v1/quote",
                message: "Invalid Solana base58 tokenMint for round-trip impact quote",
              }),
            );
          }

          const legInputMint = (params.inputMint ?? USDC_MINT).trim();
          if (!isAddress(legInputMint)) {
            return yield* Effect.fail(
              new JupiterRequestError({
                endpoint: "/swap/v1/quote",
                message: "Invalid Solana base58 inputMint for round-trip impact quote",
              }),
            );
          }

          let inRaw: bigint;
          if (params.inputAmountRaw !== undefined) {
            const rawStr =
              typeof params.inputAmountRaw === "bigint"
                ? params.inputAmountRaw.toString()
                : params.inputAmountRaw.trim();
            if (!/^\d+$/.test(rawStr) || BigInt(rawStr) <= 0n) {
              return yield* Effect.fail(
                new JupiterRequestError({
                  endpoint: "/swap/v1/quote",
                  message: "inputAmountRaw must be a positive integer string or bigint",
                }),
              );
            }
            inRaw = BigInt(rawStr);
          } else {
            if (!Number.isFinite(usdcAmountUsd) || usdcAmountUsd <= 0) {
              return yield* Effect.fail(
                new JupiterRequestError({
                  endpoint: "/swap/v1/quote",
                  message: "usdcAmountUsd must be a positive finite number",
                }),
              );
            }
            const rounded = Math.round(usdcAmountUsd * USDC_DECIMALS_MULTIPLIER);
            if (rounded <= 0) {
              return yield* Effect.fail(
                new JupiterRequestError({
                  endpoint: "/swap/v1/quote",
                  message: "usdcAmountUsd rounds to zero raw USDC units",
                }),
              );
            }
            inRaw = BigInt(rounded);
          }

          const inRawStr = inRaw.toString();

          const buyQuote = yield* quote({
            inputMint: legInputMint,
            outputMint: validTokenMint,
            amountRaw: inRawStr,
            ...(slippageBps !== undefined ? { slippageBps } : {}),
            ...(bypassCache !== undefined ? { bypassCache } : {}),
            ...(maxRetries !== undefined ? { maxRetries } : {}),
          });

          const sellQuote = yield* quote({
            inputMint: validTokenMint,
            outputMint: legInputMint,
            amountRaw: buyQuote.outAmount,
            ...(slippageBps !== undefined ? { slippageBps } : {}),
            ...(bypassCache !== undefined ? { bypassCache } : {}),
            ...(maxRetries !== undefined ? { maxRetries } : {}),
          });

          const exitRaw = Number(sellQuote.outAmount);
          const roundTripImpactBps = computeRoundTripImpactBps(Number(inRaw), exitRaw);

          return {
            tokenMint: validTokenMint,
            inputMint: legInputMint,
            inputAmountRaw: inRawStr,
            usdcAmountUsd,
            entryOutAmountRaw: buyQuote.outAmount,
            exitUsdcAmountRaw: sellQuote.outAmount,
            roundTripImpactBps,
            buyPriceImpactPct: parseOptionalFiniteNumber(buyQuote.priceImpactPct),
            sellPriceImpactPct: parseOptionalFiniteNumber(sellQuote.priceImpactPct),
            routeDexes: extractRouteDexes(buyQuote, sellQuote),
            buyQuote,
            sellQuote,
          };
        });

      return JupiterClient.of({
        quote,
        buildSwap,
        quoteRoundTripImpact,
      });
    }),
  );

  static readonly layer: Layer.Layer<JupiterClient, never, AppConfig> =
    JupiterClient.layerFromHttpClient.pipe(Layer.provide(FetchHttpClient.layer));
}
