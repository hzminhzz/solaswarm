"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CopyGuardBadge,
  DirectionBadge,
  OriginBadge,
  PhaseBadge,
  Pill,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchSwarms,
  formatBps,
  formatCompactUsd,
  formatRelativeTime,
  formatUsd,
  shortAddress,
} from "@/lib/api";
import type { SwarmFormationRow, SwarmsResponse } from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";
import { useTradeStream } from "@/lib/use-trade-stream";

type SwarmFilter = "all" | "active" | "confirmed" | "resolved";

function formatEntryMicroUsd(microUsd: number): string {
  if (!Number.isFinite(microUsd) || microUsd <= 0) return "—";
  return formatUsd(microUsd / 1_000_000);
}

export default function SwarmsPage() {
  const { snapshotSeq } = useFreshness();
  const stream = useTradeStream({ enabled: true, maxLiveTrades: 30 });
  const [data, setData] = useState<SwarmsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<SwarmFilter>("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchSwarms();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load swarm formations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, snapshotSeq, stream.swarmUpdateSeq]);

  const allSwarms = useMemo<ReadonlyArray<SwarmFormationRow>>(() => {
    if (!data) return [];
    const byKey = new Map<string, SwarmFormationRow>();
    const enrich = (s: SwarmFormationRow): SwarmFormationRow => {
      const liveTick = stream.livePrices[s.tokenMint];
      const liveSwarm = stream.swarmUpdates[s.formationKey];
      if (!liveTick && !liveSwarm) return s;
      return {
        ...s,
        ...(liveSwarm
          ? {
              phase: liveSwarm.phase,
              independentClusters: liveSwarm.independentClusters,
              updatedAt: liveSwarm.updatedAt,
            }
          : {}),
        currentPriceUsd: liveTick?.priceUsd ?? liveSwarm?.currentPriceUsd ?? s.currentPriceUsd,
      };
    };
    for (const s of data.active) byKey.set(s.formationKey, enrich(s));
    for (const s of data.recent) {
      if (!byKey.has(s.formationKey)) byKey.set(s.formationKey, enrich(s));
    }
    return Array.from(byKey.values());
  }, [data, stream.livePrices, stream.swarmUpdates]);

  const filteredSwarms = useMemo(() => {
    switch (filter) {
      case "active":
        return allSwarms.filter((s) => s.phase === "Watching" || s.phase === "Confirmed");
      case "confirmed":
        return allSwarms.filter((s) => s.phase === "Confirmed");
      case "resolved":
        return allSwarms.filter((s) => s.phase === "Exhausted" || s.phase === "Invalidated");
      default:
        return allSwarms;
    }
  }, [allSwarms, filter]);

  const counts = useMemo(
    () => ({
      all: allSwarms.length,
      active: allSwarms.filter((s) => s.phase === "Watching" || s.phase === "Confirmed").length,
      confirmed: allSwarms.filter((s) => s.phase === "Confirmed").length,
      resolved: allSwarms.filter((s) => s.phase === "Exhausted" || s.phase === "Invalidated")
        .length,
    }),
    [allSwarms],
  );

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 110 }} />
        <div className="grid-2">
          <div className="card skeleton" style={{ height: 260 }} />
          <div className="card skeleton" style={{ height: 260 }} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Swarms unavailable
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <section className="card">
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <h1 className="hero-title">Swarms: independent proven wallets moving together</h1>
            <p className="hero-sub" style={{ marginTop: 4 }}>
              A swarm confirms only when ≥3 independent funder clusters of proven Tier A/B wallets
              converge within 4h with zero Sybil flags, ≥$50k pool depth, ≤250 bps Jupiter
              round-trip impact, and clean Token-2022 extensions.
            </p>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span
              className={`stream-live-pill ${
                stream.status === "live"
                  ? "stream-live-pill-live"
                  : stream.status === "reconnecting" || stream.status === "connecting"
                    ? "stream-live-pill-reconnecting"
                    : "stream-live-pill-offline"
              }`}
              title="Real-time price & swarm convergence stream"
            >
              <span className="stream-live-dot" aria-hidden="true" />
              {stream.status === "live"
                ? "LIVE WS"
                : stream.status === "connecting" || stream.status === "reconnecting"
                  ? "Connecting WS…"
                  : "WS Offline"}
            </span>
            <Link href="/proof-wall" className="text-link">
              Proof Wall receipts →
            </Link>
          </div>
        </div>

        <div className="tab-strip" role="group" aria-label="Swarm phase filter">
          {(
            [
              { id: "all", label: `All (${counts.all})` },
              { id: "active", label: `Active (${counts.active})` },
              { id: "confirmed", label: `Confirmed (${counts.confirmed})` },
              { id: "resolved", label: `Resolved / Invalidated (${counts.resolved})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tab-btn ${filter === tab.id ? "tab-btn-active" : ""}`}
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {filteredSwarms.length === 0 ? (
        <div className="card empty-state">
          No swarm formations match the selected filter.
        </div>
      ) : (
        <div className="grid-2">
          {filteredSwarms.map((swarm) => {
            const quorumPct = Math.min(
              100,
              Math.round((swarm.independentClusters / Math.max(1, swarm.requiredClusters)) * 100),
            );
            const entryPriceUsd =
              swarm.entryPriceMicroUsd > 0 ? swarm.entryPriceMicroUsd / 1_000_000 : null;
            const liveReturnBps =
              swarm.outcomeRecorded
                ? swarm.outcomeReturnBps
                : entryPriceUsd && swarm.currentPriceUsd && entryPriceUsd > 0
                  ? Math.round(
                      ((swarm.currentPriceUsd - entryPriceUsd) / entryPriceUsd) *
                        10_000 *
                        (swarm.direction === "Distribution" ? -1 : 1),
                    )
                  : null;

            return (
              <article
                key={swarm.formationKey}
                className="card"
                style={{ display: "flex", flexDirection: "column", gap: 14 }}
              >
                {/* Header */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <h2 className="title-lg">
                        <Link href={`/token?mint=${encodeURIComponent(swarm.tokenMint)}`}>
                          {swarm.symbol}
                        </Link>
                      </h2>
                      <PhaseBadge phase={swarm.phase} />
                      <DirectionBadge direction={swarm.direction} />
                    </div>
                    <div className="meta-strip" style={{ marginTop: 4 }}>
                      {swarm.name ? <span>{swarm.name}</span> : null}
                      <span className="mono">{shortAddress(swarm.tokenMint)}</span>
                      {swarm.dexId ? <span className="mono">{swarm.dexId}</span> : null}
                      {swarm.origin ? (
                        <span>
                          <OriginBadge origin={swarm.origin} />
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                    <CopyGuardBadge verdict={swarm.copyGuardVerdict} />
                    {swarm.sybilFlags > 0 ? (
                      <Pill tone="bad">Sybil flags {swarm.sybilFlags}</Pill>
                    ) : (
                      <span className="mono caption">0 Sybil flags</span>
                    )}
                  </div>
                </div>

                {/* Independent funder-cluster quorum */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                      fontSize: "var(--text-sm)",
                    }}
                  >
                    <span className="text-muted">Independent funder-cluster quorum</span>
                    <span className="mono num">
                      {swarm.independentClusters} / {swarm.requiredClusters} clusters (
                      {swarm.observedArrivals} arrivals)
                    </span>
                  </div>
                  <div className="progress-bar" style={{ height: 4 }}>
                    <div
                      className="progress-fill"
                      style={{
                        width: `${quorumPct}%`,
                        background:
                          swarm.sybilFlags > 0
                            ? "var(--short, #ef4444)"
                            : quorumPct >= 100
                              ? "var(--long, #22c55e)"
                              : "var(--cyan, #06b6d4)",
                      }}
                    />
                  </div>
                </div>

                {/* Key metrics */}
                <div className="stat-strip stat-strip-2">
                  <div className="stat-cell">
                    <div className="kpi-label">Current price</div>
                    <div className="stat-value">
                      {swarm.currentPriceUsd !== null ? formatUsd(swarm.currentPriceUsd) : "—"}
                    </div>
                    <div className="kpi-sub">
                      Entry {formatEntryMicroUsd(swarm.entryPriceMicroUsd)} ·{" "}
                      {swarm.proofWallIndex > 0
                        ? `Proof Wall #${swarm.proofWallIndex}`
                        : "Pre-confirmation watch"}
                    </div>
                  </div>
                  <div className="stat-cell">
                    <div className="kpi-label">
                      {swarm.outcomeRecorded ? "Realized return" : "Live return"}
                    </div>
                    <div
                      className={`stat-value ${
                        liveReturnBps === null
                          ? "text-muted"
                          : liveReturnBps >= 0
                            ? "text-long"
                            : "text-short"
                      }`}
                    >
                      {liveReturnBps !== null ? formatBps(liveReturnBps, true) : "—"}
                    </div>
                    <div className="kpi-sub">
                      Updated {formatRelativeTime(swarm.updatedAt)}
                    </div>
                  </div>
                  <div className="stat-cell">
                    <div className="kpi-label">Jupiter round-trip impact</div>
                    <div
                      className={`stat-value ${
                        swarm.roundTripImpactBps <= 120
                          ? "text-long"
                          : swarm.roundTripImpactBps <= 250
                            ? "text-amber"
                            : "text-short"
                      }`}
                    >
                      {formatBps(swarm.roundTripImpactBps)}
                    </div>
                    <div className="kpi-sub">Max gate: 250 bps</div>
                  </div>
                  <div className="stat-cell">
                    <div className="kpi-label">Pool reserve depth</div>
                    <div className="stat-value">{formatCompactUsd(swarm.poolReserveUsd)}</div>
                    <div className="kpi-sub">
                      Token-2022 flags: {swarm.blockingToken2022Flags}
                    </div>
                  </div>
                </div>

                {/* Participating wallets */}
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 12,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="kpi-label">
                      Participating proven wallets ({swarm.walletAddresses.length})
                    </span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <TradeTrigger
                        tokenMint={swarm.tokenMint}
                        symbol={swarm.symbol}
                        priceUsd={swarm.currentPriceUsd}
                        label={
                          swarm.copyGuardVerdict === "BLOCKED"
                            ? "Inspect block"
                            : swarm.copyGuardVerdict === "UNMEASURED"
                              ? "Inspect / quote"
                              : `Buy ${swarm.symbol}`
                        }
                        variant={
                          swarm.copyGuardVerdict === "BLOCKED" ||
                          swarm.copyGuardVerdict === "UNMEASURED"
                            ? "inline"
                            : "primary"
                        }
                      />
                      <Link
                        href={`/token?mint=${encodeURIComponent(swarm.tokenMint)}`}
                        className="text-link"
                      >
                        Inspect →
                      </Link>
                    </div>
                  </div>
                  <div className="wallet-list">
                    {swarm.walletAddresses.length === 0 ? (
                      <span className="text-muted">No wallets listed.</span>
                    ) : (
                      swarm.walletAddresses.map((addr) => (
                        <WalletTrigger key={addr} address={addr} />
                      ))
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
