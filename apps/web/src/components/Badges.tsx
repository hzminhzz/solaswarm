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

export function CopyGuardBadge({ verdict }: { verdict: CopyGuardVerdict }) {
  const tone: PillTone =
    verdict === "SAFE"
      ? "good"
      : verdict === "CAUTION"
        ? "warn"
        : verdict === "UNMEASURED"
          ? "slate"
          : "bad";
  return <Pill tone={tone}>CopyGuard {verdict}</Pill>;
}

const EPISTEMIC_VERDICT_META: Record<
  ApiEpistemicVerdict,
  { readonly label: string; readonly tone: PillTone; readonly title: string }
> = {
  ACTIVE_VERIFIED: {
    label: "Active Verified",
    tone: "good",
    title:
      "Cleared 14d currency, >=65% DEX ledger coverage, RPC held-bag MTM, concentration, and anti-bot gates.",
  },
  PARTIAL_OFF_DEX: {
    label: "Partial Off-DEX",
    tone: "cyan",
    title:
      "Transfer-blind off-DEX inventory present (<65% ledger coverage); held-bag basis partially unobservable.",
  },
  UNMEASURED: {
    label: "Unmeasured",
    tone: "slate",
    title:
      "Insufficient live 14d sample or unmeasured RPC held-bag MTM — never promoted as verified edge.",
  },
  BOT_OR_ARB: {
    label: "Bot / Arb",
    tone: "warn",
    title:
      "Flagged as market maker, atomic arb, MEV, or hyper-frequency bot — excluded from human quorum.",
  },
  FAIL: {
    label: "Fail",
    tone: "bad",
    title:
      "Failed realized edge, concentration, drawdown, or currency gates.",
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
