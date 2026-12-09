"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  DirectionBadge,
  EpistemicVerdictBadge,
  Pill,
  TierBadge,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchTape,
  formatCompactUsd,
  formatRelativeTime,
  formatUsd,
  shortAddress,
  solscanTxUrl,
} from "@/lib/api";
import type { TapeResponse, TapeTradeRow } from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";
import { useTradeStream } from "@/lib/use-trade-stream";

type SideFilter = "all" | "buy" | "sell";

interface GroupedTapeRow extends TapeTradeRow {
  readonly burstCount: number;
  readonly totalVolumeUsd: number;
}

function groupConsecutiveBursts(
  trades: ReadonlyArray<TapeTradeRow>,
): ReadonlyArray<GroupedTapeRow> {
  const result: GroupedTapeRow[] = [];
  for (const trade of trades) {
    const prev = result[result.length - 1];
    if (
      prev &&
      prev.walletAddress === trade.walletAddress &&
      prev.tokenMint === trade.tokenMint &&
      prev.kind === trade.kind
    ) {
      result[result.length - 1] = {
        ...prev,
        burstCount: prev.burstCount + 1,
        totalVolumeUsd: prev.totalVolumeUsd + trade.volumeInUsd,
        isAnomalous: prev.isAnomalous || trade.isAnomalous,
      };
    } else {
      result.push({
        ...trade,
        burstCount: 1,
        totalVolumeUsd: trade.volumeInUsd,
      });
    }
  }
  return result;
}

export default function TapePage() {
  const { snapshotSeq } = useFreshness();
  const stream = useTradeStream({ enabled: true, maxLiveTrades: 80 });
  const [data, setData] = useState<TapeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [sideFilter, setSideFilter] = useState<SideFilter>("all");
  const [provenOnly, setProvenOnly] = useState(false);
  const [groupBursts, setGroupBursts] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchTape({ limit: 100 })
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load smart-money tape.");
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
  }, [reloadSeq, snapshotSeq]);

  const mergedTrades = useMemo<ReadonlyArray<TapeTradeRow>>(() => {
    const httpTrades = data?.trades ?? [];
    if (stream.liveTrades.length === 0) return httpTrades;
    const seen = new Set<string>();
    const combined: TapeTradeRow[] = [];
    for (const t of [...stream.liveTrades, ...httpTrades]) {
      const key = `${t.txHash}:${t.tokenMint}:${t.kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(t);
      if (combined.length >= 140) break;
    }
    return combined;
  }, [data, stream.liveTrades]);

  const cohortTrades = useMemo(() => {
    return provenOnly ? mergedTrades.filter((t) => t.walletProven) : mergedTrades;
  }, [mergedTrades, provenOnly]);

  const flowSummary = useMemo(() => {
    if (!data && mergedTrades.length === 0) {
      return { buysCount: 0, sellsCount: 0, buyVolumeUsd: 0, sellVolumeUsd: 0, buySharePct: 50 };
    }
    if (!provenOnly && stream.liveTrades.length === 0 && data) {
      const totalVol = data.buyVolumeUsd + data.sellVolumeUsd;
      const buySharePct = totalVol > 0 ? (data.buyVolumeUsd / totalVol) * 100 : 50;
      return {
        buysCount: data.buysCount,
        sellsCount: data.sellsCount,
        buyVolumeUsd: data.buyVolumeUsd,
        sellVolumeUsd: data.sellVolumeUsd,
        buySharePct,
      };
    }
    let buysCount = 0;
    let sellsCount = 0;
    let buyVolumeUsd = 0;
    let sellVolumeUsd = 0;
    for (const t of cohortTrades) {
      if (t.kind === "buy") {
        buysCount += 1;
        buyVolumeUsd += t.volumeInUsd;
      } else {
        sellsCount += 1;
        sellVolumeUsd += t.volumeInUsd;
      }
    }
    const totalVol = buyVolumeUsd + sellVolumeUsd;
    const buySharePct = totalVol > 0 ? (buyVolumeUsd / totalVol) * 100 : 50;
    return { buysCount, sellsCount, buyVolumeUsd, sellVolumeUsd, buySharePct };
  }, [data, provenOnly, cohortTrades, mergedTrades.length, stream.liveTrades.length]);

  const displayedRows = useMemo<ReadonlyArray<GroupedTapeRow>>(() => {
    const sideFiltered =
      sideFilter === "all"
        ? cohortTrades
        : cohortTrades.filter((t) => t.kind === sideFilter);

    if (groupBursts) {
      return groupConsecutiveBursts(sideFiltered);
    }
    return sideFiltered.map((t) => ({
      ...t,
      burstCount: 1,
      totalVolumeUsd: t.volumeInUsd,
    }));
  }, [cohortTrades, sideFilter, groupBursts]);

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 140 }} />
        <div className="card skeleton" style={{ height: 360 }} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Smart-money tape unavailable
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

  const buyShareClamped = Math.max(0, Math.min(100, flowSummary.buySharePct));
  const sellShareClamped = Math.max(0, 100 - buyShareClamped);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header & Top Two-Way Flow Summary Strip */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="hero-title">Live two-way smart-money tape</h1>
            <p className="card-subtitle">
              Solana DEX accumulation buys and distribution sells across tracked human cohorts,
              with consecutive bursts grouped.
            </p>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span
              className={`stream-live-pill ${
                stream.status === "live"
                  ? "stream-live-pill-live"
                  : stream.status === "reconnecting" || stream.status === "connecting"
                    ? "stream-live-pill-reconnecting"
                    : "stream-live-pill-offline"
              }`}
              title={`CoinGecko OnchainTrade WS fan-out (${stream.upstreamState ?? stream.status})`}
            >
              <span className="stream-live-dot" aria-hidden="true" />
              {stream.status === "live"
                ? stream.tickCount > 0
                  ? `LIVE WS · ${stream.tickCount}`
                  : "LIVE WS"
                : stream.status === "connecting" || stream.status === "reconnecting"
                  ? "Connecting WS…"
                  : "WS Offline"}
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setReloadSeq((n) => n + 1)}
              disabled={loading}
            >
              {loading ? "Refreshing..." : "Refresh tape"}
            </button>
          </div>
        </div>

        {/* Flow Summary Strip */}
        <div className="stat-strip">
          <div className="stat-cell">
            <div className="kpi-label">Smart-money buys</div>
            <div className="stat-value stat-value-xl text-long">
              {formatCompactUsd(flowSummary.buyVolumeUsd)}
            </div>
            <div className="kpi-sub">
              {flowSummary.buysCount} fills ({buyShareClamped.toFixed(1)}% of volume)
            </div>
          </div>

          <div className="stat-cell">
            <div className="kpi-label">Smart-money sells</div>
            <div className="stat-value stat-value-xl text-short">
              {formatCompactUsd(flowSummary.sellVolumeUsd)}
            </div>
            <div className="kpi-sub">
              {flowSummary.sellsCount} fills ({sellShareClamped.toFixed(1)}% of volume)
            </div>
          </div>

          <div className="stat-cell" style={{ gap: 8, justifyContent: "center" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                fontSize: "var(--text-sm)",
              }}
            >
              <span className="kpi-label">Two-way buy share</span>
              <span className="mono num text-cyan">
                {flowSummary.buysCount + flowSummary.sellsCount} total fills
              </span>
            </div>
            <div
              className="progress-bar"
              style={{
                height: 10,
                backgroundColor: "var(--short-soft)",
                borderColor: "var(--border-strong)",
              }}
            >
              <div
                className="progress-fill"
                style={{
                  width: `${buyShareClamped}%`,
                  background: "var(--long)",
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "var(--text-sm)",
              }}
            >
              <span className="text-long mono num">Buys {buyShareClamped.toFixed(1)}%</span>
              <span className="text-short mono num">Sells {sellShareClamped.toFixed(1)}%</span>
            </div>
          </div>
        </div>

        {/* Filter & Toggle Controls */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid var(--border)",
            paddingTop: 12,
          }}
        >
          <div className="tab-strip">
            {(
              [
                { id: "all", label: `All (${cohortTrades.length})` },
                { id: "buy", label: `Buys (${flowSummary.buysCount})` },
                { id: "sell", label: `Sells (${flowSummary.sellsCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`tab-btn ${sideFilter === tab.id ? "tab-btn-active" : ""}`}
                onClick={() => setSideFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className={`tab-btn ${provenOnly ? "tab-btn-active" : ""}`}
              style={{
                border: "1px solid var(--border-strong)",
                borderRadius: "var(--radius-sm)",
              }}
              onClick={() => setProvenOnly((prev) => !prev)}
            >
              {provenOnly ? "✓ Proven cohort only" : "Proven cohort only"}
            </button>
            <button
              type="button"
              className={`tab-btn ${groupBursts ? "tab-btn-active" : ""}`}
              style={{
                border: "1px solid var(--border-strong)",
                borderRadius: "var(--radius-sm)",
              }}
              onClick={() => setGroupBursts((prev) => !prev)}
            >
              {groupBursts ? "✓ Group bursts" : "Group bursts"}
            </button>
          </div>
        </div>
      </section>

      {/* Tape Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Execution tape ({displayedRows.length}{" "}
              {groupBursts ? "grouped rows" : "fills"})
            </h2>
            <p className="card-subtitle">
              {groupBursts
                ? "Consecutive fills by the same wallet on the same token and side are grouped under ×N burst badges."
                : "Showing individual onchain DEX fills."}
            </p>
          </div>
          {loading ? <span className="caption">Updating…</span> : null}
        </div>

        {displayedRows.length === 0 ? (
          <div className="empty-state" style={{ gap: 8 }}>
            {provenOnly ? (
              <>
                <div style={{ fontWeight: 600, color: "var(--ink)" }}>
                  0 tape fills from ACTIVE_VERIFIED / proven wallets in this window
                </div>
                <p className="text-muted" style={{ margin: 0, maxWidth: 520 }}>
                  Cold-start epistemic honesty: wallets that have not yet cleared active 14d
                  currency, ≥65% ledger coverage, and RPC held-bag MTM checks are excluded when
                  &quot;Proven cohort only&quot; is enabled.
                </p>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setProvenOnly(false)}
                >
                  Show all tracked wallet fills
                </button>
              </>
            ) : (
              <div>No tape fills match the current filters.</div>
            )}
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Side</th>
                  <th>Token</th>
                  <th>Wallet</th>
                  <th className="num">Volume (USD)</th>
                  <th className="num">Exec price</th>
                  <th>DEX</th>
                  <th>Tx</th>
                  <th className="num">Time</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {displayedRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <DirectionBadge direction={row.kind} />
                        {row.burstCount > 1 ? (
                          <Pill tone="cyan">×{row.burstCount}</Pill>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <Link
                        href={`/token?mint=${encodeURIComponent(row.tokenMint)}`}
                        style={{ fontWeight: 600 }}
                      >
                        {row.tokenSymbol}
                      </Link>
                      <div className="mono caption">{shortAddress(row.tokenMint)}</div>
                    </td>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <WalletTrigger address={row.walletAddress} />
                        <EpistemicVerdictBadge verdict={row.walletEpistemicVerdict} />
                        {row.walletTier ? <TierBadge tier={row.walletTier} /> : null}
                        {!row.walletEpistemicVerdict && row.walletProven ? (
                          <Pill tone="good">Proven</Pill>
                        ) : null}
                      </div>
                    </td>
                    <td
                      className={`mono num ${row.kind === "buy" ? "text-long" : "text-short"}`}
                      style={{ fontWeight: 600 }}
                    >
                      {formatCompactUsd(row.totalVolumeUsd)}
                    </td>
                    <td className="mono num text-muted">{formatUsd(row.priceUsd)}</td>
                    <td className="mono text-muted">{row.poolDex ?? "solana-dex"}</td>
                    <td>
                      <a
                        href={solscanTxUrl(row.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mono text-cyan"
                      >
                        {shortAddress(row.txHash)} ↗
                      </a>
                    </td>
                    <td className="mono num text-muted">
                      {formatRelativeTime(row.blockTimestamp)}
                    </td>
                    <td className="num">
                      <TradeTrigger
                        tokenMint={row.tokenMint}
                        symbol={row.tokenSymbol}
                        priceUsd={row.priceUsd}
                        label="Buy"
                        variant="inline"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
