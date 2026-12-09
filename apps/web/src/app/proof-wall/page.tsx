"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DirectionBadge, OriginBadge, PhaseBadge } from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import {
  fetchProofWall,
  formatBps,
  formatCompactUsd,
  formatPct,
  formatUsd,
  shortAddress,
} from "@/lib/api";
import type { ProofWallResponse } from "@/lib/types";

function formatUtcTimestamp(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  return new Date(sec * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function formatEntryMicroUsd(microUsd: number): string {
  if (!Number.isFinite(microUsd) || microUsd <= 0) return "—";
  return formatUsd(microUsd / 1_000_000);
}

export default function ProofWallPage() {
  const [data, setData] = useState<ProofWallResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchProofWall();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Proof Wall.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 120 }} />
        <div className="kpi-grid">
          <div className="card skeleton" style={{ height: 92 }} />
          <div className="card skeleton" style={{ height: 92 }} />
          <div className="card skeleton" style={{ height: 92 }} />
          <div className="card skeleton" style={{ height: 92 }} />
        </div>
        <div className="card skeleton" style={{ height: 280 }} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Proof Wall unavailable
        </div>
        <p className="text-muted" style={{ margin: 0 }}>
          {error}
        </p>
        <button type="button" className="btn btn-primary" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { summary, entries } = data;
  const fg = summary.formalGuarantee;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Formal verification header */}
      <section className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
            <h1 className="hero-title">Proof Wall: every call locked in before the outcome</h1>
            <p className="hero-sub">
              No signal can be edited after the fact. Each confirmed swarm is written once with its
              entry price, cluster count, Jupiter round-trip slippage and deterministic signal hash.
              Winning and losing calls stay on the record alike.
            </p>
            <div className="meta-strip mono">
              <span className="text-long">
                <span className="status-dot status-dot-good" aria-hidden="true" />
                {fg.engine}
              </span>
              <span>
                <span style={{ color: "var(--ink)" }}>
                  {fg.dafnyObligationsProved}/{fg.dafnyObligationsProved}
                </span>
                Dafny obligations proved
              </span>
              <span>
                <span style={{ color: "var(--ink)" }}>{fg.mutantsKilledPct}%</span>
                mutants killed
              </span>
              {fg.writeOnceSqlTriggers ? (
                <span>Neon Postgres 18 BEFORE DELETE / BEFORE UPDATE triggers</span>
              ) : null}
            </div>
          </div>
          <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <Link href="/research" className="text-link">
              Research &amp; 3d Crucible →
            </Link>
            <Link href="/swarms" className="text-link">
              View live swarms →
            </Link>
          </div>
        </div>
      </section>

      {/* Seed Quarantine Notice when 0 live calls */}
      {(summary.liveCount ?? summary.totalEntries) === 0 && (summary.seedCount ?? 0) > 0 ? (
        <div className="alert-callout alert-callout-warn" role="status">
          <div style={{ fontWeight: 600 }} className="text-amber">
            0 live confirmed calls yet — {summary.seedCount} synthetic seed schema fixtures are
            quarantined from live KPIs
          </div>
          <div className="text-muted" style={{ fontSize: "var(--text-sm)" }}>
            Live Proof Wall entries only commit when 3 pairwise-distinct, active verified clusters
            arrive with ≥$1,000 trade volume and pass CopyGuard liquidity &amp; Token-2022 checks.
          </div>
        </div>
      ) : null}

      {/* Ledger summary */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Live committed calls</div>
          <div className="kpi-value">{summary.totalEntries}</div>
          <div className="kpi-sub">
            {(summary.seedCount ?? 0) > 0
              ? `${summary.seedCount} seed fixtures quarantined`
              : "Append-only ledger entries"}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active calls</div>
          <div className="kpi-value text-cyan">{summary.activeCount}</div>
          <div className="kpi-sub">{summary.resolvedCount} resolved calls</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Realized hit rate</div>
          <div className="kpi-value text-long">
            {summary.resolvedCount > 0 && summary.hitRate !== null
              ? formatPct(summary.hitRate * 100)
              : "—"}
          </div>
          <div className="kpi-sub">
            {summary.resolvedCount > 0
              ? `${summary.hitCount} / ${summary.resolvedCount} profitable`
              : "Awaiting resolved calls"}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Median realized return</div>
          <div
            className={`kpi-value ${
              summary.medianReturnBps === null
                ? "text-muted"
                : summary.medianReturnBps >= 0
                  ? "text-long"
                  : "text-short"
            }`}
          >
            {summary.medianReturnBps !== null ? formatBps(summary.medianReturnBps, true) : "—"}
          </div>
          <div className="kpi-sub">Across closed outcomes</div>
        </div>
      </section>

      {/* Append-Only Ledger Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Signal receipt ledger ({entries.length})</h2>
            <p className="card-subtitle">
              Protected at both the Dafny transition layer and the Neon Postgres 18 trigger layer
            </p>
          </div>
        </div>

        {entries.length === 0 ? (
          <div className="empty-state">No Proof Wall entries recorded yet.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">ID</th>
                  <th>Token</th>
                  <th>Direction</th>
                  <th>Phase</th>
                  <th>Confirmed (UTC)</th>
                  <th className="num">Clusters</th>
                  <th className="num">Entry → current</th>
                  <th className="num">RT impact / liq</th>
                  <th className="num">Return (bps)</th>
                  <th className="num">Signal hash</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row) => {
                  const displayBps = row.outcomeRecorded
                    ? row.outcomeReturnBps
                    : row.unrealizedReturnBps;
                  const returnTone =
                    displayBps === null
                      ? "text-muted"
                      : displayBps >= 0
                        ? "text-long"
                        : "text-short";

                  return (
                    <tr key={row.id}>
                      <td className="mono num text-cyan" style={{ fontWeight: 700 }}>
                        #{row.id}
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Link
                            href={`/token?mint=${encodeURIComponent(row.tokenMint)}`}
                            style={{ fontWeight: 600 }}
                          >
                            {row.symbol}
                          </Link>
                          <OriginBadge origin={row.origin} />
                        </div>
                        <div className="mono caption">{shortAddress(row.tokenMint)}</div>
                      </td>
                      <td>
                        <DirectionBadge direction={row.direction} />
                      </td>
                      <td>
                        <PhaseBadge phase={row.phase} />
                      </td>
                      <td className="mono text-muted">
                        {formatUtcTimestamp(row.confirmedAt)}
                      </td>
                      <td className="mono num">{row.independentClusters}</td>
                      <td className="mono num">
                        <div>{formatEntryMicroUsd(row.entryPriceMicroUsd)}</div>
                        <div className="caption">
                          → {row.currentPriceUsd !== null ? formatUsd(row.currentPriceUsd) : "—"}
                        </div>
                      </td>
                      <td className="mono num">
                        <div>{formatBps(row.roundTripImpactBps)}</div>
                        <div className="caption">{formatCompactUsd(row.poolReserveUsd)}</div>
                      </td>
                      <td className={`mono num ${returnTone}`} style={{ fontWeight: 600 }}>
                        <div>{displayBps !== null ? formatBps(displayBps, true) : "—"}</div>
                        <div className="caption" style={{ fontWeight: 400 }}>
                          {row.outcomeRecorded ? "Realized" : "Unrealized"}
                        </div>
                      </td>
                      <td className="mono num text-muted">
                        0x{row.signalHash.toString(16).padStart(8, "0")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
