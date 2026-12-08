"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { OriginBadge, Pill, TierBadge, type PillTone } from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchLeaderboard,
  formatBps,
  formatCompactUsd,
  formatDurationSec,
  formatPct,
  formatSignedUsd,
  shortAddress,
} from "@/lib/api";
import type { LeaderboardResponse, LeaderboardWalletRow } from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";

type TierFilter = "ALL" | "A" | "B";
type OriginFilter = "all" | "live";
type SortKey = "skill" | "pnl" | "pf" | "wr";

const SORT_OPTIONS: ReadonlyArray<{ readonly id: SortKey; readonly label: string }> = [
  { id: "skill", label: "Skill score" },
  { id: "pnl", label: "Realized PnL" },
  { id: "pf", label: "Profit factor" },
  { id: "wr", label: "Win rate" },
];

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
    case "weak_profit_factor":
      return "warn";
    default:
      return "neutral";
  }
}

function formatArchetype(archetype: LeaderboardWalletRow["leakArchetype"]): string {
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

  if (trimmed.startsWith("realized_pnl")) {
    const pnl = parseThreshold(trimmed, "realized_pnl(?:_usd)?");
    if (pnl && pnl.value >= 0 && pnl.threshold !== null) {
      return [`PnL < ${formatCompactUsd(pnl.threshold)}`];
    }
    return ["Negative PnL"];
  }

  if (trimmed.startsWith("profit_factor")) {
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

export default function LeaderboardPage() {
  const { snapshotSeq } = useFreshness();
  const [tier, setTier] = useState<TierFilter>("ALL");
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [sort, setSort] = useState<SortKey>("skill");
  const [search, setSearch] = useState("");
  const [showRejected, setShowRejected] = useState(true);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchLeaderboard({ tier, sort, includeRejected: true })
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
  }, [tier, sort, reloadSeq, snapshotSeq]);

  const query = search.trim().toLowerCase();

  const matchesFilters = useCallback(
    (row: LeaderboardWalletRow): boolean => {
      if (originFilter === "live" && row.origin !== "live") return false;
      if (!query) return true;
      return (
        row.walletAddress.toLowerCase().includes(query) ||
        (row.label?.toLowerCase().includes(query) ?? false) ||
        row.funderClusterId.toLowerCase().includes(query) ||
        (row.sourceTokenSymbol?.toLowerCase().includes(query) ?? false)
      );
    },
    [query, originFilter],
  );

  const provenFiltered = useMemo(
    () => (data ? data.proven.filter(matchesFilters) : []),
    [data, matchesFilters],
  );

  const rejectedFiltered = useMemo(
    () => (data ? data.rejected.filter(matchesFilters) : []),
    [data, matchesFilters],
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
            <h1 className="hero-title">Proven Solana smart-money leaderboard</h1>
            <p className="hero-sub" style={{ marginTop: 4 }}>
              Human wallets that earned it: ≥15 decided tokens, realized PnL ≥ $5k, profit factor
              ≥ 1.25x, hold ≥ 5m, ≤10% anomalous flow, zero market-maker or arb signals.
            </p>
          </div>
          <div className="meta-strip mono">
            <span>
              <span className="text-long" style={{ fontWeight: 600 }}>{data.funnel.provenTotal}</span>
              proven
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

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* Tier Filter */}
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

      {/* Main Proven Cohort Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Proven human cohort ({provenFiltered.length})</h2>
            <p className="card-subtitle">
              Eligible to open and confirm formal Swarm formations
            </p>
          </div>
          {loading ? <span className="mono caption">Refreshing…</span> : null}
        </div>

        {provenFiltered.length === 0 ? (
          <div className="empty-state">No proven wallets match the current filter.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Wallet</th>
                  <th>Tier</th>
                  <th className="num">Skill</th>
                  <th className="num">Realized PnL</th>
                  <th className="num">Profit factor</th>
                  <th className="num">Win rate (Wilson LB)</th>
                  <th className="num">Decided</th>
                  <th className="num">Avg hold</th>
                  <th className="num">Anomalous</th>
                  <th>Funder cluster</th>
                </tr>
              </thead>
              <tbody>
                {provenFiltered.map((w, idx) => (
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
                    <td>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <TierBadge tier={w.tier} />
                        <OriginBadge origin={w.origin} />
                      </div>
                    </td>
                    <td className="mono num text-cyan" style={{ fontWeight: 700 }}>
                      {w.skillScore.toFixed(1)}
                    </td>
                    <td
                      className={`mono num ${w.realizedPnlUsd >= 0 ? "text-long" : "text-short"}`}
                    >
                      {formatSignedUsd(w.realizedPnlUsd)}
                    </td>
                    <td className="mono num">{w.profitFactor.toFixed(2)}x</td>
                    <td className="mono num">
                      <div>{formatPct(w.winRate * 100)}</div>
                      <div className="caption">
                        LB {formatPct(w.wilsonLowerBound * 100)}
                      </div>
                    </td>
                    <td className="mono num">
                      {w.decidedTokens}
                      <div className="caption">
                        {w.winningTokens}W/{w.losingTokens}L
                      </div>
                    </td>
                    <td className="mono num">{formatDurationSec(w.avgHoldSec)}</td>
                    <td
                      className={`mono num ${
                        w.anomalousBps > 500 ? "text-amber" : "text-muted"
                      }`}
                    >
                      {formatBps(w.anomalousBps)}
                    </td>
                    <td className="mono text-muted">
                      {w.funderClusterId.length > 14
                        ? shortAddress(w.funderClusterId)
                        : w.funderClusterId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Toggleable rejected receipts */}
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
                          PF {w.profitFactor.toFixed(2)}x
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

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
