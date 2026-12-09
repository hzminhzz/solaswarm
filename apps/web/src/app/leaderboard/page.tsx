"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  EpistemicVerdictBadge,
  OriginBadge,
  Pill,
  TierBadge,
  type PillTone,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchLeaderboard,
  formatBpsAsPct,
  formatCompactUsd,
  formatDurationSec,
  formatPct,
  formatProfitFactor,
  formatSignedUsd,
  shortAddress,
} from "@/lib/api";
import type {
  ApiEpistemicVerdict,
  LeaderboardResponse,
  LeaderboardWalletRow,
} from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";

type VerdictFilter = "ALL" | ApiEpistemicVerdict;
type TierFilter = "ALL" | "A" | "B";
type OriginFilter = "all" | "live";
type SortKey = "pnl" | "pf" | "wr" | "skill";

const VERDICT_TABS: ReadonlyArray<{ readonly id: VerdictFilter; readonly label: string }> = [
  { id: "ALL", label: "All" },
  { id: "ACTIVE_VERIFIED", label: "Active Verified" },
  { id: "PARTIAL_OFF_DEX", label: "Partial Off-DEX" },
  { id: "UNMEASURED", label: "Unmeasured" },
  { id: "BOT_OR_ARB", label: "Bot / Arb" },
  { id: "FAIL", label: "Fail" },
];

const SORT_OPTIONS: ReadonlyArray<{ readonly id: SortKey; readonly label: string }> = [
  { id: "pnl", label: "Realized PnL" },
  { id: "pf", label: "Profit factor" },
  { id: "wr", label: "Win rate" },
  { id: "skill", label: "Legacy score" },
];

function inferEpistemicVerdict(row: LeaderboardWalletRow): ApiEpistemicVerdict {
  if (row.epistemicVerdict) return row.epistemicVerdict;
  if (row.isMarketMakerOrArb || row.botSignals.length > 0) return "BOT_OR_ARB";
  if (row.proven) return "ACTIVE_VERIFIED";
  if (row.leakArchetype === "off_dex_inventory_taint") return "PARTIAL_OFF_DEX";
  if (row.leakArchetype === "insufficient_sample") return "UNMEASURED";
  return "FAIL";
}

function archetypeTone(archetype: LeaderboardWalletRow["leakArchetype"]): PillTone {
  switch (archetype) {
    case "clean_edge":
      return "good";
    case "market_maker_or_arb_bot":
    case "mev_or_anomalous_flow":
    case "negative_realized_pnl":
      return "bad";
    case "negative_skew_high_wr":
    case "off_dex_inventory_taint":
    case "bagholding_drag":
    case "below_pnl_floor":
    case "weak_profit_factor":
      return "warn";
    default:
      return "neutral";
  }
}

function formatArchetype(archetype: LeaderboardWalletRow["leakArchetype"]): string {
  if (archetype === "below_pnl_floor") {
    return "Below $5K Floor";
  }
  return sentenceCaseSnake(archetype);
}

// ---------------------------------------------------------------------------
// Human-readable rejection receipts
// ---------------------------------------------------------------------------

const ACRONYMS: ReadonlySet<string> = new Set([
  "dex",
  "mm",
  "mev",
  "pnl",
  "pf",
  "wr",
  "hft",
  "kyc",
  "usd",
  "lb",
  "sol",
]);

/** `off_dex_inventory_taint` -> `Off DEX inventory taint` (safe fallback for unknown codes). */
function sentenceCaseSnake(code: string): string {
  return code
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word, idx) => {
      if (ACRONYMS.has(word.toLowerCase())) return word.toUpperCase();
      const lower = word.toLowerCase();
      return idx === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ");
}

const BOT_SIGNAL_LABELS: Readonly<Record<string, string>> = {
  entity_denylist_label: "Denylisted entity",
  off_dex_inventory_taint: "Off-DEX taint",
  thin_spread_market_maker: "Thin-spread MM",
  atomic_arb_bot: "Atomic arb",
  same_block_flipper: "Same-block flipper",
  hyper_frequency_bot: "Hyper-freq bot",
  hft_velocity: "HFT velocity",
  anomalous_flow_spike: "Anomalous flow",
  market_maker_or_arb: "MM / arb bot",
  market_maker_or_arb_bot: "MM / arb bot",
  mev_or_anomalous_flow: "MEV / anomalous",
  sandwich_bot: "Sandwich bot",
  wash_trading: "Wash trading",
  sybil_cluster: "Sybil cluster",
};

function hasBotSignalLabel(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(BOT_SIGNAL_LABELS, code);
}

function formatBotSignal(code: string): string {
  const key = code.trim();
  return hasBotSignalLabel(key) ? (BOT_SIGNAL_LABELS[key] ?? key) : sentenceCaseSnake(key);
}

interface ReasonTag {
  readonly label: string;
  readonly tone: PillTone;
  /** Raw internal string, preserved for hover inspection. */
  readonly raw: string;
}

/** Parses `metric(value) < threshold` style receipts. */
function parseThreshold(reason: string, metric: string): { value: number; threshold: number | null } | null {
  const re = new RegExp(`^${metric}\\(\\s*(-?[\\d.]+)\\s*\\)\\s*(?:[<>]=?\\s*(-?[\\d.]+))?`);
  const match = re.exec(reason.trim());
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const threshold = match[2] !== undefined ? Number(match[2]) : null;
  return { value, threshold: threshold !== null && Number.isFinite(threshold) ? threshold : null };
}

/**
 * Maps one raw rejection reason to a compact label, or `null` when it would
 * only repeat bot signals already rendered for the row.
 */
function formatRejectionReason(reason: string, renderedSignals: ReadonlySet<string>): string[] | null {
  const trimmed = reason.trim();

  const composite = /^market_maker_or_arb\((.*)\)$/.exec(trimmed);
  if (composite) {
    const inner = (composite[1] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const missing = inner.filter((sig) => !renderedSignals.has(sig));
    return missing.length > 0 ? missing.map(formatBotSignal) : null;
  }

  if (renderedSignals.has(trimmed)) return null;
  if (hasBotSignalLabel(trimmed)) return [formatBotSignal(trimmed)];

  if (trimmed === "profit_factor(unmeasured_truncated)") return ["PF unmeasured"];
  if (trimmed === "avg_hold_sec(unmeasured)") return ["Hold unmeasured"];
  if (trimmed === "trades_per_day(unmeasured)") return ["Cadence unmeasured"];
  if (trimmed === "g2_currency(unmeasured)") return ["G2 unmeasured"];
  if (trimmed === "g2_currency(failed)") return ["G2 currency failed"];
  if (trimmed === "held_bag_mtm(unmeasured)") return ["Held-bag MTM unmeasured"];

  const coverage = parseThreshold(trimmed, "ledger_coverage_bps");
  if (coverage) {
    return [
      coverage.threshold !== null
        ? `Coverage ${formatBpsAsPct(coverage.value)} (<${formatBpsAsPct(coverage.threshold)})`
        : `Low coverage (${formatBpsAsPct(coverage.value)})`,
    ];
  }

  const top1 = parseThreshold(trimmed, "top1_concentration_bps");
  if (top1) {
    return [`Top-1 conc. ${formatBpsAsPct(top1.value)}`];
  }

  const recentLots = parseThreshold(trimmed, "recent_closed_lots_14d");
  if (recentLots) {
    return [
      recentLots.threshold !== null
        ? `<${recentLots.threshold} lots/14d (${recentLots.value})`
        : `Low 14d lots (${recentLots.value})`,
    ];
  }

  const heldDd = parseThreshold(trimmed, "held_bag_drawdown_bps");
  if (heldDd) {
    return [`Held DD ${formatBpsAsPct(heldDd.value)}`];
  }

  const decided = parseThreshold(trimmed, "decided_tokens");
  if (decided) {
    return [
      decided.threshold !== null
        ? `<${decided.threshold} tokens (${decided.value})`
        : `Low sample (${decided.value})`,
    ];
  }

  const hold = parseThreshold(trimmed, "avg_hold_sec");
  if (hold) {
    return [
      hold.threshold !== null
        ? `<${formatDurationSec(hold.threshold)} hold (${formatDurationSec(hold.value)})`
        : `Short hold (${formatDurationSec(hold.value)})`,
    ];
  }

  if (trimmed.startsWith("trades_per_day(")) {
    const tpd = parseThreshold(trimmed, "trades_per_day");
    return [tpd ? `Cadence ${tpd.value.toFixed(1)}/d` : "Cadence out of band"];
  }

  if (trimmed.startsWith("realized_pnl")) {
    const pnl = parseThreshold(trimmed, "realized_pnl(?:_usd)?");
    if (pnl && pnl.value >= 0 && pnl.threshold !== null) {
      return [`PnL < ${formatCompactUsd(pnl.threshold)}`];
    }
    return ["Negative PnL"];
  }

  if (trimmed.startsWith("profit_factor")) {
    if (trimmed.includes("unmeasured")) return ["PF unmeasured"];
    const pf = parseThreshold(trimmed, "profit_factor");
    return [pf ? `Low PF (${pf.value.toFixed(2)}x)` : "Low PF"];
  }

  if (trimmed.startsWith("win_rate") || trimmed.startsWith("wilson")) return ["Low WR"];
  if (trimmed.startsWith("anomalous")) return ["Anomalous flow"];
  if (trimmed.startsWith("off_dex")) return ["Off-DEX taint"];
  if (trimmed.startsWith("sybil")) return ["Sybil cluster"];

  // Unknown receipt: keep only the leading identifier, sentence-cased.
  const ident = /^([a-z][a-z0-9_]*)/i.exec(trimmed);
  return [ident?.[1] ? sentenceCaseSnake(ident[1]) : trimmed];
}

function buildReasonTags(row: LeaderboardWalletRow): ReasonTag[] {
  const tags: ReasonTag[] = [];
  const seen = new Set<string>();
  const push = (label: string, tone: PillTone, raw: string) => {
    if (seen.has(label)) return;
    seen.add(label);
    tags.push({ label, tone, raw });
  };

  if (row.isMarketMakerOrArb) push("MM / arb bot", "bad", "is_market_maker_or_arb");

  const renderedSignals = new Set(row.botSignals.map((s) => s.trim()));
  for (const sig of row.botSignals) push(formatBotSignal(sig), "bad", sig);

  for (const reason of row.rejectionReasons) {
    const labels = formatRejectionReason(reason, renderedSignals);
    if (!labels) continue;
    for (const label of labels) push(label, "warn", reason);
  }
  return tags;
}

function sortRowsNullSafe(
  rows: ReadonlyArray<LeaderboardWalletRow>,
  sort: SortKey,
): LeaderboardWalletRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    switch (sort) {
      case "pf": {
        const pfA = a.profitFactor !== null && Number.isFinite(a.profitFactor) ? a.profitFactor : -Infinity;
        const pfB = b.profitFactor !== null && Number.isFinite(b.profitFactor) ? b.profitFactor : -Infinity;
        if (pfB !== pfA) return pfB - pfA;
        return b.realizedPnlUsd - a.realizedPnlUsd;
      }
      case "wr":
        if (b.winRate !== a.winRate) return b.winRate - a.winRate;
        return b.realizedPnlUsd - a.realizedPnlUsd;
      case "skill":
        if (b.skillScore !== a.skillScore) return b.skillScore - a.skillScore;
        return b.realizedPnlUsd - a.realizedPnlUsd;
      case "pnl":
      default:
        return b.realizedPnlUsd - a.realizedPnlUsd;
    }
  });
  return copy;
}

export default function LeaderboardPage() {
  const { snapshotSeq } = useFreshness();
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [tier, setTier] = useState<TierFilter>("ALL");
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [sort, setSort] = useState<SortKey>("pnl");
  const [search, setSearch] = useState("");
  const [showRejected, setShowRejected] = useState(true);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const tierApplies = verdictFilter === "ALL" || verdictFilter === "ACTIVE_VERIFIED";
  const effectiveTier: TierFilter = tierApplies ? tier : "ALL";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchLeaderboard({
      tier: effectiveTier,
      verdict: verdictFilter,
      sort,
      includeRejected: true,
    })
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load smart-money leaderboard.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveTier, verdictFilter, sort, reloadSeq, snapshotSeq]);

  const query = search.trim().toLowerCase();

  const matchesFilters = useCallback(
    (row: LeaderboardWalletRow): boolean => {
      if (originFilter === "live" && row.origin !== "live") return false;
      if (verdictFilter !== "ALL" && inferEpistemicVerdict(row) !== verdictFilter) {
        return false;
      }
      if (!query) return true;
      return (
        row.walletAddress.toLowerCase().includes(query) ||
        (row.label?.toLowerCase().includes(query) ?? false) ||
        row.funderClusterId.toLowerCase().includes(query) ||
        (row.sourceTokenSymbol?.toLowerCase().includes(query) ?? false)
      );
    },
    [query, originFilter, verdictFilter],
  );

  const allDeduplicated = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    const combined: LeaderboardWalletRow[] = [];
    for (const row of [...data.proven, ...data.rejected]) {
      if (!seen.has(row.walletAddress)) {
        seen.add(row.walletAddress);
        combined.push(row);
      }
    }
    return combined;
  }, [data]);

  const primaryFiltered = useMemo(() => {
    if (!data) return [];
    const base =
      verdictFilter === "ALL"
        ? data.proven.filter(matchesFilters)
        : allDeduplicated.filter(matchesFilters);
    return sortRowsNullSafe(base, sort);
  }, [data, verdictFilter, allDeduplicated, matchesFilters, sort]);

  const rejectedFiltered = useMemo(
    () => (data ? sortRowsNullSafe(data.rejected.filter(matchesFilters), sort) : []),
    [data, matchesFilters, sort],
  );

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 130 }} />
        <div className="card skeleton" style={{ height: 340 }} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Leaderboard unavailable
        </div>
        <p className="text-muted" style={{ margin: 0 }}>
          {error}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setReloadSeq((n) => n + 1)}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header & Controls */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div style={{ minWidth: 0 }}>
            <h1 className="hero-title">Epistemic Solana smart-money leaderboard</h1>
            <p className="hero-sub" style={{ marginTop: 4 }}>
              Wallets audited against 5 epistemic verdict states: 14d currency (closed lots), ≥65%
              DEX ledger coverage, top-1 concentration caps, RPC-verified held-bag mark-to-market
              drawdown, and zero market-maker or arb signals.
            </p>
          </div>
          <div className="meta-strip mono">
            <span>
              <span className="text-long" style={{ fontWeight: 600 }}>{data.funnel.provenTotal}</span>
              active verified
            </span>
            <span>
              <span className="text-short" style={{ fontWeight: 600 }}>{data.funnel.botsRejected}</span>
              bots removed
            </span>
            <span>
              <span className="text-amber" style={{ fontWeight: 600 }}>
                {data.funnel.negativePnlRejected}
              </span>
              negative PnL
            </span>
            <span>
              <span style={{ color: "var(--ink)", fontWeight: 600 }}>
                {data.funnel.insufficientSampleRejected}
              </span>
              small sample
            </span>
          </div>
        </div>

        {/* Epistemic Verdict Filter Tabs */}
        <div className="control-group">
          <span className="control-label">Verdict</span>
          <div className="tab-strip" role="group" aria-label="Epistemic verdict filter">
            {VERDICT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`tab-btn ${verdictFilter === tab.id ? "tab-btn-active" : ""}`}
                aria-pressed={verdictFilter === tab.id}
                onClick={() => setVerdictFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* Tier Filter (applies to ACTIVE_VERIFIED / ALL proven table) */}
          {tierApplies ? (
            <div className="control-group">
              <span className="control-label">Tier</span>
              <div className="tab-strip" role="group" aria-label="Tier filter">
                {(["ALL", "A", "B"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`tab-btn ${tier === t ? "tab-btn-active" : ""}`}
                    aria-pressed={tier === t}
                    onClick={() => setTier(t)}
                  >
                    {t === "ALL" ? "All proven" : `Tier ${t}`}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Origin Filter */}
          <div className="control-group">
            <span className="control-label">Origin</span>
            <div className="tab-strip" role="group" aria-label="Data origin filter">
              {(["all", "live"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  className={`tab-btn ${originFilter === o ? "tab-btn-active" : ""}`}
                  aria-pressed={originFilter === o}
                  onClick={() => setOriginFilter(o)}
                >
                  {o === "all" ? (
                    "All"
                  ) : (
                    <>
                      <span className="origin-dot" aria-hidden="true" />
                      Live
                    </>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Sort Selector */}
          <div className="control-group">
            <span className="control-label">Sort</span>
            <div className="tab-strip" role="group" aria-label="Sort order">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`tab-btn ${sort === opt.id ? "tab-btn-active" : ""}`}
                  aria-pressed={sort === opt.id}
                  onClick={() => setSort(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search Box */}
          <input
            type="search"
            className="input mono"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter address, label, cluster..."
            aria-label="Filter wallets"
            style={{ minWidth: 0, flex: "1 1 220px", maxWidth: 300 }}
          />
        </div>
      </section>

      {/* Main Epistemic Cohort Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              {verdictFilter === "ALL"
                ? `Active verified cohort (${primaryFiltered.length})`
                : `${VERDICT_TABS.find((t) => t.id === verdictFilter)?.label ?? verdictFilter} wallets (${primaryFiltered.length})`}
            </h2>
            <p className="card-subtitle">
              {verdictFilter === "ALL" || verdictFilter === "ACTIVE_VERIFIED"
                ? "Eligible to open and confirm formal Swarm formations — ranked transparently by ledger receipts (legacy skill score demoted to tooltip)"
                : "Filtered across all scanned wallets by epistemic verdict state"}
            </p>
          </div>
          {loading ? <span className="mono caption">Refreshing…</span> : null}
        </div>

        {primaryFiltered.length === 0 ? (
          <div className="empty-state" style={{ gap: 10 }}>
            {verdictFilter === "ACTIVE_VERIFIED" || verdictFilter === "ALL" ? (
              <>
                <div style={{ fontWeight: 600, color: "var(--ink)" }}>
                  0 wallets currently satisfy every ACTIVE_VERIFIED gate
                </div>
                <p className="text-muted" style={{ margin: 0, maxWidth: 620 }}>
                  Strict cold-start honesty: SolaSwarm refuses to promote transfer-blind or stale
                  wallets into ACTIVE_VERIFIED until they clear 14-day closed-lot currency, ≥65%
                  DEX ledger coverage, concentration caps, and RPC-verified held-bag mark-to-market
                  checks.
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setVerdictFilter("PARTIAL_OFF_DEX")}
                  >
                    Inspect PARTIAL_OFF_DEX cohort
                  </button>
                  <Link href="/research" className="btn">
                    View 3d Crucible →
                  </Link>
                </div>
              </>
            ) : (
              <div>No wallets match the current verdict and search filter.</div>
            )}
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Wallet</th>
                  <th>Epistemic verdict</th>
                  <th className="num">Realized PnL</th>
                  <th className="num">PF / WR</th>
                  <th className="num">Ledger cov.</th>
                  <th className="num">Top-1 conc.</th>
                  <th className="num">14d lots</th>
                  <th className="num">RPC held DD</th>
                  <th className="num">Hold</th>
                  <th>Funder cluster</th>
                </tr>
              </thead>
              <tbody>
                {primaryFiltered.map((w, idx) => {
                  const verdict = inferEpistemicVerdict(w);
                  const legacyTooltip = `Legacy skill score: ${
                    Number.isFinite(w.skillScore) ? w.skillScore.toFixed(1) : "—"
                  }`;
                  const reasonTags = verdict !== "ACTIVE_VERIFIED" ? buildReasonTags(w) : [];
                  const hasCoverage =
                    w.ledgerCoverageBps != null && Number.isFinite(w.ledgerCoverageBps);
                  const hasTop1 =
                    w.top1ConcentrationBps != null && Number.isFinite(w.top1ConcentrationBps);
                  const hasRecentLots =
                    w.recentClosedLots14d != null && Number.isFinite(w.recentClosedLots14d);
                  const heldDdLabel =
                    w.heldBagMtmStatus === "UNMEASURED"
                      ? "Unmeasured"
                      : w.heldBagDrawdownBps != null && Number.isFinite(w.heldBagDrawdownBps)
                        ? formatBpsAsPct(w.heldBagDrawdownBps)
                        : "—";
                  const heldDdTone =
                    w.heldBagMtmStatus === "UNMEASURED" ||
                    w.heldBagDrawdownBps == null ||
                    !Number.isFinite(w.heldBagDrawdownBps)
                      ? "text-muted"
                      : w.heldBagDrawdownBps >= 2500
                        ? "text-short"
                        : w.heldBagDrawdownBps >= 1000
                          ? "text-amber"
                          : "text-long";
                  return (
                    <tr key={w.walletAddress}>
                      <td className="mono num text-muted">{idx + 1}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <WalletTrigger address={w.walletAddress} />
                          <Link
                            href={`/diagnose?address=${encodeURIComponent(w.walletAddress)}`}
                            className="text-link"
                          >
                            Diagnose
                          </Link>
                        </div>
                        {w.label || w.sourceTokenSymbol ? (
                          <div className="caption" style={{ marginTop: 2 }}>
                            {[w.label, w.sourceTokenSymbol ? `via ${w.sourceTokenSymbol}` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        ) : null}
                      </td>
                      <td title={legacyTooltip}>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <EpistemicVerdictBadge verdict={verdict} />
                          <TierBadge tier={w.tier} />
                          <OriginBadge origin={w.origin} />
                        </div>
                        {reasonTags.length > 0 ? (
                          <div
                            className="caption"
                            style={{ marginTop: 4, display: "flex", gap: 4, flexWrap: "wrap" }}
                            title={reasonTags.map((t) => t.raw).join("; ")}
                          >
                            {reasonTags.slice(0, 2).map((tag) => (
                              <span key={`${tag.tone}-${tag.label}`} title={tag.raw}>
                                {tag.label}
                              </span>
                            ))}
                            {reasonTags.length > 2 ? (
                              <span className="mono">+{reasonTags.length - 2}</span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td
                        className={`mono num ${w.realizedPnlUsd >= 0 ? "text-long" : "text-short"}`}
                      >
                        {formatSignedUsd(w.realizedPnlUsd)}
                      </td>
                      <td className="mono num">
                        <div>{formatProfitFactor(w.profitFactor)}</div>
                        <div className="caption">
                          WR {formatPct(w.winRate * 100)} · LB {formatPct(w.wilsonLowerBound * 100)}
                        </div>
                      </td>
                      <td
                        className={`mono num ${
                          !hasCoverage
                            ? "text-muted"
                            : (w.ledgerCoverageBps ?? 0) >= 7500
                              ? "text-long"
                              : "text-amber"
                        }`}
                      >
                        {formatBpsAsPct(w.ledgerCoverageBps)}
                      </td>
                      <td
                        className={`mono num ${
                          !hasTop1
                            ? "text-muted"
                            : (w.top1ConcentrationBps ?? 0) > 5000
                              ? "text-short"
                              : (w.top1ConcentrationBps ?? 0) > 3500
                                ? "text-amber"
                                : "text-muted"
                        }`}
                      >
                        {formatBpsAsPct(w.top1ConcentrationBps)}
                      </td>
                      <td className="mono num">
                        <div>{hasRecentLots ? w.recentClosedLots14d : "—"}</div>
                        {w.g2CurrencyStatus ? (
                          <div
                            className={`caption ${
                              w.g2CurrencyStatus === "PASS"
                                ? "text-long"
                                : w.g2CurrencyStatus === "FAIL"
                                  ? "text-short"
                                  : "text-muted"
                            }`}
                          >
                            G2 {w.g2CurrencyStatus}
                          </div>
                        ) : null}
                      </td>
                      <td className={`mono num ${heldDdTone}`}>
                        <div>{heldDdLabel}</div>
                        {w.heldBagMtmStatus ? (
                          <div className="caption">
                            {w.heldBagMtmStatus === "VERIFIED" ? "RPC MTM" : "No MTM"}
                          </div>
                        ) : null}
                      </td>
                      <td className="mono num">
                        {formatDurationSec(w.measuredHoldSec ?? w.avgHoldSec)}
                      </td>
                      <td className="mono text-muted">
                        {w.funderClusterId.length > 14
                          ? shortAddress(w.funderClusterId)
                          : w.funderClusterId}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Toggleable rejected receipts (shown when viewing ALL so non-verified reasons remain inspectable) */}
      {verdictFilter === "ALL" ? (
      <section className="card">
        <div className="card-header" style={{ marginBottom: showRejected ? 12 : 0 }}>
          <div>
            <h2 className="card-title">
              Why we rejected them: anti-bot &amp; negative-skew receipts ({rejectedFiltered.length})
            </h2>
            <p className="card-subtitle">
              Market makers (e.g. Wintermute), atomic arb bots, off-DEX tainted inventory desks,
              and high-win-rate negative-PnL traps explicitly barred from Swarm quorum.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={showRejected}
            onClick={() => setShowRejected((prev) => !prev)}
          >
            {showRejected ? "Hide receipts ▲" : "Show receipts ▼"}
          </button>
        </div>

        {showRejected ? (
          rejectedFiltered.length === 0 ? (
            <div className="empty-state">No rejected wallets match the current filter.</div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Wallet</th>
                    <th>Archetype &amp; tier</th>
                    <th className="num">Realized PnL</th>
                    <th className="num">WR / PF</th>
                    <th className="num">Off-DEX taint</th>
                    <th>Bot signals &amp; rejection reasons</th>
                  </tr>
                </thead>
                <tbody>
                  {rejectedFiltered.map((w) => (
                    <tr key={w.walletAddress}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <WalletTrigger address={w.walletAddress} />
                          <Link
                            href={`/diagnose?address=${encodeURIComponent(w.walletAddress)}`}
                            className="text-link"
                          >
                            Diagnose
                          </Link>
                        </div>
                        {w.label ? (
                          <div className="text-amber" style={{ fontSize: "var(--text-sm)", marginTop: 2 }}>
                            {w.label}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <EpistemicVerdictBadge verdict={inferEpistemicVerdict(w)} />
                          <TierBadge tier={w.tier} />
                          <OriginBadge origin={w.origin} />
                          <Pill tone={archetypeTone(w.leakArchetype)}>
                            {formatArchetype(w.leakArchetype)}
                          </Pill>
                        </div>
                      </td>
                      <td
                        className={`mono num ${w.realizedPnlUsd >= 0 ? "text-long" : "text-short"}`}
                      >
                        {formatSignedUsd(w.realizedPnlUsd)}
                      </td>
                      <td className="mono num">
                        <div>{formatPct(w.winRate * 100)}</div>
                        <div className="caption">
                          PF {formatProfitFactor(w.profitFactor)}
                        </div>
                      </td>
                      <td
                        className={`mono num ${
                          w.offDexTaintPct >= 0.25 ? "text-short" : "text-muted"
                        }`}
                      >
                        {formatPct(w.offDexTaintPct * 100)}
                      </td>
                      <td>
                        <div className="tag-stack">
                          {buildReasonTags(w).map((tag) => (
                            <span key={`${tag.tone}-${tag.label}`} title={tag.raw}>
                              <Pill tone={tag.tone}>{tag.label}</Pill>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </section>
      ) : null}

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
