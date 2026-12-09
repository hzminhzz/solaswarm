import type { ReactNode } from "react";
import type {
  ApiEpistemicVerdict,
  CopyGuardVerdict,
  DataOrigin,
  MarketRegime,
  SwarmDirection,
  SwarmPhase,
  WalletTier,
} from "@/lib/types";

export type PillTone = "good" | "warn" | "bad" | "neutral" | "cyan" | "slate";

const TONE_CLASS: Record<PillTone, string> = {
  good: "pill pill-good",
  warn: "pill pill-warn",
  bad: "pill pill-bad",
  neutral: "pill pill-neutral",
  cyan: "pill pill-cyan",
  slate: "pill pill-slate",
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

export function CopyGuardBadge({
  verdict,
  compact = false,
}: {
  verdict: CopyGuardVerdict;
  compact?: boolean;
}) {
  const tone: PillTone =
    verdict === "SAFE"
      ? "good"
      : verdict === "CAUTION"
        ? "warn"
        : verdict === "UNMEASURED"
          ? "slate"
          : "bad";
  return <Pill tone={tone}>{compact ? verdict : `TradeGuard ${verdict}`}</Pill>;
}

const EPISTEMIC_VERDICT_META: Record<
  ApiEpistemicVerdict,
  { readonly label: string; readonly tone: PillTone; readonly title: string }
> = {
  ACTIVE_VERIFIED: {
    label: "Verified",
    tone: "good",
    title: "Sustained on-chain profitability with verifiable history and open exposure.",
  },
  PARTIAL_OFF_DEX: {
    label: "Partial history",
    tone: "cyan",
    title: "Includes off-exchange deposits; cost basis is partially outside DEX history.",
  },
  UNMEASURED: {
    label: "Unverified",
    tone: "slate",
    title: "Insufficient recent on-chain sample to verify trading edge.",
  },
  BOT_OR_ARB: {
    label: "Bot / MM",
    tone: "warn",
    title: "Automated market maker, arbitrage, or high-frequency bot activity.",
  },
  FAIL: {
    label: "No edge",
    tone: "bad",
    title: "Negative realized edge, excessive concentration, or stale activity.",
  },
};

export function EpistemicVerdictBadge({
  verdict,
}: {
  verdict?: ApiEpistemicVerdict | null;
}) {
  if (!verdict) {
    return null;
  }
  const meta = EPISTEMIC_VERDICT_META[verdict];
  if (!meta) {
    return <Pill tone="slate">{String(verdict)}</Pill>;
  }
  return (
    <span title={meta.title}>
      <Pill tone={meta.tone}>{meta.label}</Pill>
    </span>
  );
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
