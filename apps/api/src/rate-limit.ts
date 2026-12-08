import { Context, Data, Effect, Layer, Ref } from "effect";

export type RateLimitTier = "general" | "expensive";

export const DEFAULT_GENERAL_MAX = 60;
export const DEFAULT_EXPENSIVE_MAX = 10;
export const DEFAULT_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 4_096;

export interface RateLimiterOptions {
  readonly generalMax?: number;
  readonly expensiveMax?: number;
  readonly windowMs?: number;
}

export class RateLimitExceededError extends Data.TaggedError("RateLimitExceededError")<{
  readonly tier: RateLimitTier;
  readonly clientIp: string;
  readonly limit: number;
  readonly windowMs: number;
  readonly retryAfterSeconds: number;
  readonly message: string;
}> {}

export interface RateLimiterShape {
  readonly check: (
    tier: RateLimitTier,
    clientIp: string,
  ) => Effect.Effect<void, RateLimitExceededError>;
}

const HEXTET_RE = /^[0-9a-fA-F]{1,4}$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function expandIpv4EmbeddedSegment(segment: string): readonly [string, string] | null {
  const match = IPV4_RE.exec(segment);
  if (!match) return null;
  const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
  const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
  return [hi, lo] as const;
}

/**
 * Normalizes IPv6 addresses to their /48 prefix (`h0:h1:h2::/48`) to prevent
 * trivial per-interface rotation bypasses, while leaving IPv4 addresses trimmed unchanged.
 */
export function normalizeIpv6To48(ip: string): string {
  const trimmed = ip.trim();
  if (trimmed.length === 0) return "local";

  let candidate = trimmed;

  // Strip optional brackets e.g. [2001:db8::1] or [2001:db8::1]:443
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx > 1) {
      candidate = candidate.slice(1, closeIdx);
    }
  }

  // Strip optional IPv6 zone index e.g. fe80::1%eth0
  const zoneIdx = candidate.indexOf("%");
  if (zoneIdx >= 0) {
    candidate = candidate.slice(0, zoneIdx);
  }

  // Pure IPv4 or non-IPv6 token (no colon) -> return trimmed unchanged
  if (!candidate.includes(":")) {
    return trimmed;
  }

  // Handle IPv4 with port like "192.0.2.1:54321"
  const colonCount = (candidate.match(/:/g) ?? []).length;
  if (colonCount === 1 && candidate.includes(".")) {
    const [host] = candidate.split(":");
    if (host && IPV4_RE.test(host)) {
      return host;
    }
    return trimmed;
  }

  const doubleColonParts = candidate.split("::");
  if (doubleColonParts.length > 2) {
    return trimmed;
  }

  const parseSide = (side: string): string[] | null => {
    if (side.length === 0) return [];
    const rawParts = side.split(":");
    const out: string[] = [];
    for (let i = 0; i < rawParts.length; i++) {
      const part = rawParts[i]!;
      if (part.includes(".")) {
        if (i !== rawParts.length - 1) return null;
        const expanded = expandIpv4EmbeddedSegment(part);
        if (!expanded) return null;
        out.push(expanded[0], expanded[1]);
      } else {
        if (!HEXET_VALID(part)) return null;
        out.push(Number.parseInt(part, 16).toString(16));
      }
    }
    return out;
  };

  let hextets: string[];
  if (doubleColonParts.length === 2) {
    const left = parseSide(doubleColonParts[0]!);
    const right = parseSide(doubleColonParts[1]!);
    if (!left || !right) return trimmed;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return trimmed;
    hextets = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  } else {
    const parsed = parseSide(doubleColonParts[0]!);
    if (!parsed || parsed.length !== 8) return trimmed;
    hextets = parsed;
  }

  return `${hextets[0]}:${hextets[1]}:${hextets[2]}::/48`;
}

function HEXET_VALID(segment: string): boolean {
  return HEXTET_RE.test(segment);
}

function readHeaderCaseInsensitive(
  headers: Readonly<Record<string, string | undefined>>,
  target: string,
): string | undefined {
  const direct = headers[target];
  if (direct !== undefined) return direct;
  const lowerTarget = target.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lowerTarget && v !== undefined) {
      return v;
    }
  }
  return undefined;
}

/**
 * Extracts a bounded client IP token preferring Cloudflare's verified `cf-connecting-ip`,
 * then `x-forwarded-for` first hop, then `x-real-ip`, else `"local"`, normalized via `/48` for IPv6.
 */
export function extractClientIp(
  headers: Readonly<Record<string, string | undefined>>,
): string {
  const cfIp = readHeaderCaseInsensitive(headers, "cf-connecting-ip");
  if (typeof cfIp === "string" && cfIp.trim().length > 0) {
    return normalizeIpv6To48(cfIp).slice(0, 64);
  }

  const xff = readHeaderCaseInsensitive(headers, "x-forwarded-for");
  if (typeof xff === "string" && xff.trim().length > 0) {
    const first = xff.split(",")[0]?.trim() ?? "";
    if (first.length > 0) {
      return normalizeIpv6To48(first).slice(0, 64);
    }
  }

  const realIp = readHeaderCaseInsensitive(headers, "x-real-ip");
  if (typeof realIp === "string" && realIp.trim().length > 0) {
    return normalizeIpv6To48(realIp).slice(0, 64);
  }

  return "local";
}

export class RateLimiter extends Context.Service<RateLimiter, RateLimiterShape>()(
  "@solaswarm/api/RateLimiter",
) {
  static makeLayer(options?: RateLimiterOptions): Layer.Layer<RateLimiter> {
    const generalMax = Math.max(1, Math.trunc(options?.generalMax ?? DEFAULT_GENERAL_MAX));
    const expensiveMax = Math.max(1, Math.trunc(options?.expensiveMax ?? DEFAULT_EXPENSIVE_MAX));
    const windowMs = Math.max(100, Math.trunc(options?.windowMs ?? DEFAULT_WINDOW_MS));

    return Layer.effect(
      RateLimiter,
      Effect.gen(function* () {
        const bucketsRef = yield* Ref.make(new Map<string, number[]>());

        const check: RateLimiterShape["check"] = (tier, rawClientIp) =>
          Effect.gen(function* () {
            const clientIp =
              rawClientIp.trim().length > 0
                ? normalizeIpv6To48(rawClientIp).slice(0, 64)
                : "local";
            const limit = tier === "expensive" ? expensiveMax : generalMax;
            const key = `${tier}:${clientIp}`;
            const now = Date.now();
            const cutoff = now - windowMs;

            type CheckOutcome =
              | { readonly allowed: true }
              | { readonly allowed: false; readonly retryAfterSeconds: number };

            const outcome = yield* Ref.modify(
              bucketsRef,
              (prev): readonly [CheckOutcome, Map<string, number[]>] => {
                const next = new Map(prev);

                if (next.size >= MAX_TRACKED_KEYS) {
                  for (const [k, stamps] of next) {
                    const kept = stamps.filter((ts) => ts > cutoff);
                    if (kept.length === 0) {
                      next.delete(k);
                    } else {
                      next.set(k, kept);
                    }
                  }
                  while (next.size >= MAX_TRACKED_KEYS) {
                    const oldestKey = next.keys().next().value;
                    if (oldestKey === undefined) break;
                    next.delete(oldestKey);
                  }
                }

                const existing = next.get(key) ?? [];
                const active = existing.filter((ts) => ts > cutoff);

                if (active.length >= limit) {
                  const oldestInWindow = active[0] ?? now;
                  const retryAfterMs = Math.max(1_000, oldestInWindow + windowMs - now);
                  const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1_000));
                  next.set(key, active);
                  return [
                    { allowed: false as const, retryAfterSeconds },
                    next,
                  ] as const;
                }

                active.push(now);
                next.delete(key);
                next.set(key, active);
                return [{ allowed: true as const }, next] as const;
              },
            );

            if (!outcome.allowed) {
              return yield* Effect.fail(
                new RateLimitExceededError({
                  tier,
                  clientIp,
                  limit,
                  windowMs,
                  retryAfterSeconds: outcome.retryAfterSeconds,
                  message: `Rate limit exceeded for ${tier} tier (${limit} requests per ${Math.round(windowMs / 1000)}s). Retry after ${outcome.retryAfterSeconds}s.`,
                }),
              );
            }
          });

        return RateLimiter.of({ check });
      }),
    );
  }

  static readonly layer: Layer.Layer<RateLimiter> = RateLimiter.makeLayer();
}
