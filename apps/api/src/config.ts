import { isAddress } from "@solana/kit";
import { Config, ConfigProvider, Context, Effect, Layer, Redacted } from "effect";

export const DEFAULT_ALARM_INTERVAL_MS = 60_000;
export const DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET = 50_000;
export const DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET = 5_000;

export interface AppConfigShape {
  readonly host: string;
  readonly port: number;
  readonly corsOrigin: string;
  readonly corsOrigins: ReadonlyArray<string>;
  readonly coingeckoApiKey: Redacted.Redacted<string> | undefined;
  readonly solanaRpcUrl: string;
  readonly jupiterApiBaseUrl: string;
  readonly jupiterApiKey: Redacted.Redacted<string> | undefined;
  readonly jupiterMinSpacingMs: number;
  readonly dailyCoingeckoCreditBudget: number;
  readonly dailyDiagnoseCreditBudget: number;
  readonly alarmIntervalMs: number;
  readonly swapPlatformFeeBps?: number;
  readonly swapFeeAccountUsdc?: string;
  readonly swapFeeAccountSol?: string;
}

export function parseSwapPlatformFeeBps(raw: string | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return 0;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(100, Math.max(0, Math.trunc(parsed)));
}

export function parseOptionalSolanaAddress(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 && isAddress(trimmed) ? trimmed : undefined;
}

export function parseCorsOrigins(raw: string): ReadonlyArray<string> {
  const parts = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (parts.length === 0) {
    throw new Error("CORS_ORIGIN must be an explicit origin and never wildcard '*'");
  }
  const origins: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (part === "*" || part.includes("*")) {
      throw new Error("CORS_ORIGIN must be an explicit origin and never wildcard '*'");
    }
    let parsed: URL;
    try {
      parsed = new URL(part);
    } catch {
      throw new Error("CORS_ORIGIN must be a valid http(s) origin URL");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("CORS_ORIGIN must be a valid http(s) origin URL");
    }
    if (!seen.has(parsed.origin)) {
      seen.add(parsed.origin);
      origins.push(parsed.origin);
    }
  }
  return origins;
}

const validateCorsOrigins = (
  origin: string,
): Effect.Effect<ReadonlyArray<string>, Config.ConfigError> => {
  try {
    return Effect.succeed(parseCorsOrigins(origin));
  } catch (err) {
    return Effect.fail(
      new Config.ConfigError(
        new ConfigProvider.SourceError({
          message:
            err instanceof Error ? err.message : "CORS_ORIGIN must be a valid http(s) origin URL",
        }),
      ),
    );
  }
};

export class AppConfig extends Context.Service<AppConfig, AppConfigShape>()(
  "@solaswarm/api/AppConfig",
) {
  static readonly layer: Layer.Layer<AppConfig, Config.ConfigError> = Layer.effect(
    AppConfig,
    Effect.gen(function* () {
      const host = yield* Config.String("HOST").pipe(Config.withDefault("127.0.0.1"));
      const port = yield* Config.Int("PORT").pipe(Config.withDefault(8787));
      const rawCorsOrigin = yield* Config.String("CORS_ORIGIN").pipe(
        Config.withDefault("http://localhost:3000"),
      );
      const corsOrigins = yield* validateCorsOrigins(rawCorsOrigin);
      const corsOrigin = corsOrigins.join(",");
      const coingeckoApiKey = yield* Config.option(Config.Redacted("COINGECKO_API_KEY"));
      const solanaRpcUrl = yield* Config.String("SOLANA_RPC_URL").pipe(
        Config.withDefault("https://api.mainnet-beta.solana.com"),
      );
      const jupiterApiBaseUrl = yield* Config.String("JUPITER_API_BASE_URL").pipe(
        Config.withDefault("https://lite-api.jup.ag"),
      );
      const jupiterApiKey = yield* Config.option(Config.Redacted("JUPITER_API_KEY"));
      const rawJupiterMinSpacingMs = yield* Config.Int("JUPITER_MIN_SPACING_MS").pipe(
        Config.withDefault(1150),
      );
      const rawDailyCoingeckoCreditBudget = yield* Config.Int(
        "DAILY_COINGECKO_CREDIT_BUDGET",
      ).pipe(Config.withDefault(DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET));
      const rawDailyDiagnoseCreditBudget = yield* Config.Int(
        "DAILY_DIAGNOSE_CREDIT_BUDGET",
      ).pipe(Config.withDefault(DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET));
      const rawAlarmIntervalMs = yield* Config.Int("ALARM_INTERVAL_MS").pipe(
        Config.withDefault(DEFAULT_ALARM_INTERVAL_MS),
      );
      const rawSwapPlatformFeeBps = yield* Config.option(Config.String("SWAP_PLATFORM_FEE_BPS"));
      const rawSwapFeeAccountUsdc = yield* Config.option(Config.String("SWAP_FEE_ACCOUNT_USDC"));
      const rawSwapFeeAccountSol = yield* Config.option(Config.String("SWAP_FEE_ACCOUNT_SOL"));

      return AppConfig.of({
        host,
        port,
        corsOrigin,
        corsOrigins,
        coingeckoApiKey: coingeckoApiKey._tag === "Some" ? coingeckoApiKey.value : undefined,
        solanaRpcUrl,
        jupiterApiBaseUrl,
        jupiterApiKey: jupiterApiKey._tag === "Some" ? jupiterApiKey.value : undefined,
        jupiterMinSpacingMs: Math.max(0, rawJupiterMinSpacingMs),
        dailyCoingeckoCreditBudget: Math.max(1, rawDailyCoingeckoCreditBudget),
        dailyDiagnoseCreditBudget: Math.max(1, rawDailyDiagnoseCreditBudget),
        alarmIntervalMs: Math.max(10_000, rawAlarmIntervalMs),
        swapPlatformFeeBps: parseSwapPlatformFeeBps(
          rawSwapPlatformFeeBps._tag === "Some" ? rawSwapPlatformFeeBps.value : undefined,
        ),
        swapFeeAccountUsdc: parseOptionalSolanaAddress(
          rawSwapFeeAccountUsdc._tag === "Some" ? rawSwapFeeAccountUsdc.value : undefined,
        ),
        swapFeeAccountSol: parseOptionalSolanaAddress(
          rawSwapFeeAccountSol._tag === "Some" ? rawSwapFeeAccountSol.value : undefined,
        ),
      });
    }),
  );
}
