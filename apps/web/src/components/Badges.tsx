import type { ReactNode } from "react";
import type {
  CopyGuardVerdict,
  DataOrigin,
  MarketRegime,
  SwarmDirection,
  SwarmPhase,
  WalletTier,
} from "@/lib/types";

export type PillTone = "good" | "warn" | "bad" | "neutral" | "cyan";

const TONE_CLASS: Record<PillTone, string> = {
  good: "pill pill-good",
  warn: "pill pill-warn",
  bad: "pill pill-bad",
  neutral: "pill pill-neutral",
  cyan: "pill pill-cyan",
};

export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: PillTone;
}) {
  return <span className={TONE_CLASS[tone]}>{children}</span>;
}

export function DirectionBadge({
  direction,
}: {
  direction: SwarmDirection | "buy" | "sell";
}) {
  const isBull = direction === "Accumulation" || direction === "buy";
  // Trade sides are compact verdict tokens; swarm directions read as words.
  const label = direction === "buy" ? "BUY" : direction === "sell" ? "SELL" : direction;
  return <Pill tone={isBull ? "good" : "bad"}>{isBull ? "▲" : "▼"} {label}</Pill>;
}

const CONVICTION_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Very low",
  2: "Low",
  3: "Moderate",
  4: "High",
  5: "Extreme",
};

export function ConvictionDot({
  level,
  showLabel = false,
}: {
  level: 1 | 2 | 3 | 4 | 5;
  showLabel?: boolean;
}) {
  return (
    <span
      className="conviction-dots"
      title={`Conviction ${level}/5 (${CONVICTION_LABELS[level]})`}
      aria-label={`Conviction ${level} out of 5, ${CONVICTION_LABELS[level]}`}
    >
      {([1, 2, 3, 4, 5] as const).map((dot) => (
        <span
          key={dot}
          className={
            dot <= level
              ? "conviction-dot conviction-dot-filled"
              : "conviction-dot"
          }
        />
      ))}
      {showLabel ? (
        <span className="mono caption" style={{ marginLeft: 4 }}>
          {level}/5 · {CONVICTION_LABELS[level]}
        </span>
      ) : null}
    </span>
  );
}

export function TierBadge({ tier }: { tier: WalletTier }) {
  const tone: PillTone =
    tier === "A"
      ? "good"
      : tier === "B"
        ? "cyan"
        : tier === "C"
          ? "warn"
          : "bad";
  return <Pill tone={tone}>TIER {tier}</Pill>;
}

export function CopyGuardBadge({ verdict }: { verdict: CopyGuardVerdict }) {
  const tone: PillTone =
    verdict === "SAFE" ? "good" : verdict === "CAUTION" ? "warn" : "bad";
  return <Pill tone={tone}>CopyGuard {verdict}</Pill>;
}

export function RegimeBadge({ regime }: { regime: MarketRegime }) {
  const tone: PillTone =
    regime === "RISK-ON" ? "good" : regime === "CHOPPY" ? "warn" : "bad";
  return <Pill tone={tone}>{regime}</Pill>;
}

export function PhaseBadge({ phase }: { phase: SwarmPhase }) {
  const tone: PillTone =
    phase === "Confirmed"
      ? "good"
      : phase === "Watching"
        ? "cyan"
        : phase === "Exhausted"
          ? "warn"
          : phase === "Invalidated"
            ? "bad"
            : "neutral";
  return <Pill tone={tone}>{phase.toUpperCase()}</Pill>;
}

/**
 * Quiet inline data-origin indicator. Live rows get a tiny emerald dot;
 * seed-baseline rows get a muted caption so they never shout down a column.
 */
export function OriginBadge({ origin }: { origin?: DataOrigin }) {
  if (origin === "live") {
    return (
      <span className="origin-tag origin-tag-live" title="Live mainnet-ingested data">
        <span className="origin-dot" aria-hidden="true" />
        Live
      </span>
    );
  }
  if (origin === "seed") {
    return (
      <span className="origin-tag" title="Seed baseline dataset (pre-ingested reference data)">
        Baseline
      </span>
    );
  }
  return null;
}
