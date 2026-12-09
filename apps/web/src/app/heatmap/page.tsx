"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ConvictionDot,
  CopyGuardBadge,
  DirectionBadge,
  PhaseBadge,
} from "@/components/Badges";
import { CohortMatrix } from "@/components/CohortMatrix";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import {
  fetchCohortMatrix,
  fetchHeatmap,
  formatCompactUsd,
  formatPct,
  formatUsd,
  shortAddress,
} from "@/lib/api";
import type {
  CohortMatrixResponse,
  CohortWindowKey,
  HeatmapResponse,
  HeatmapTokenRow,
} from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";

type ViewMode = "matrix" | "cards";
type AssetFilter = "all" | "crypto" | "rwa";
type SortKey = "conviction" | "wallets" | "volume" | "consensus";

const VIEW_MODES: ReadonlyArray<{ readonly id: ViewMode; readonly label: string }> = [
  { id: "matrix", label: "Cohort matrix" },
  { id: "cards", label: "Token cards" },
];

const RECENCY_WINDOWS: ReadonlyArray<{ readonly id: CohortWindowKey; readonly label: string }> = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "all", label: "All" },
];

const ASSET_FILTERS: ReadonlyArray<{ readonly id: AssetFilter; readonly label: string }> = [
  { id: "all", label: "All" },
  { id: "crypto", label: "Crypto" },
  { id: "rwa", label: "RWAs" },
];

const SORT_OPTIONS: ReadonlyArray<{ readonly id: SortKey; readonly label: string }> = [
  { id: "conviction", label: "Conviction" },
  { id: "wallets", label: "Smart wallets" },
  { id: "volume", label: "24h volume" },
  { id: "consensus", label: "Consensus %" },
];

function sortTokens(
  tokens: ReadonlyArray<HeatmapTokenRow>,
  sort: SortKey,
): ReadonlyArray<HeatmapTokenRow> {
  const copy = [...tokens];
  copy.sort((a, b) => {
    switch (sort) {
      case "conviction":
        return (
          b.conviction - a.conviction ||
          b.activeProvenWallets - a.activeProvenWallets ||
          b.volume24hUsd - a.volume24hUsd
        );
      case "wallets":
        return (
          b.activeProvenWallets - a.activeProvenWallets ||
          b.conviction - a.conviction ||
          b.volume24hUsd - a.volume24hUsd
        );
      case "volume":
        return b.volume24hUsd - a.volume24hUsd || b.conviction - a.conviction;
      case "consensus":
        return b.consensusPct - a.consensusPct || b.activeProvenWallets - a.activeProvenWallets;
    }
  });
  return copy;
}

export default function HeatmapPage() {
  const { snapshotSeq } = useFreshness();

  const [viewMode, setViewMode] = useState<ViewMode>("matrix");
  const [recencyWindow, setRecencyWindow] = useState<CohortWindowKey>("24h");
  const [searchQuery, setSearchQuery] = useState("");
  const [assetFilter, setAssetFilter] = useState<AssetFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("conviction");
  const [reloadSeq, setReloadSeq] = useState(0);

  const [data, setData] = useState<HeatmapResponse | null>(null);
  const [heatmapLoading, setHeatmapLoading] = useState(true);
  const [heatmapError, setHeatmapError] = useState<string | null>(null);

  const [matrix, setMatrix] = useState<CohortMatrixResponse | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(true);
  const [matrixError, setMatrixError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHeatmapLoading(true);
    setHeatmapError(null);
    void fetchHeatmap()
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHeatmapError(
            err instanceof Error ? err.message : "Failed to load smart-money positioning heatmap.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setHeatmapLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadSeq, snapshotSeq]);

  useEffect(() => {
    let cancelled = false;
    setMatrixLoading(true);
    setMatrixError(null);
    void fetchCohortMatrix(recencyWindow)
      .then((res) => {
        if (!cancelled) {
          setMatrix(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setMatrixError(
            err instanceof Error ? err.message : "Failed to load cohort positioning matrix.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setMatrixLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [recencyWindow, reloadSeq, snapshotSeq]);

  const cardCounts = useMemo(() => {
    const tokens = data?.tokens ?? [];
    return {
      all: tokens.length,
      crypto: tokens.filter((t) => t.assetClass === "crypto").length,
      rwa: tokens.filter((t) => t.assetClass === "rwa").length,
    };
  }, [data]);

  const matrixCounts = useMemo(() => {
    const rows = matrix?.rows ?? [];
    return {
      all: rows.length,
      crypto: rows.filter((r) => r.assetClass === "crypto").length,
      rwa: rows.filter((r) => r.assetClass === "rwa").length,
    };
  }, [matrix]);

  const counts = viewMode === "matrix" ? matrixCounts : cardCounts;

  const visibleTokens = useMemo(() => {
    if (!data) return [];
    const filtered =
      assetFilter === "all"
        ? data.tokens
        : data.tokens.filter((t) => t.assetClass === assetFilter);
    return sortTokens(filtered, sortBy);
  }, [data, assetFilter, sortBy]);

  const isInitialLoading =
    viewMode === "matrix" ? matrixLoading && !matrix : heatmapLoading && !data;
  const activeError =
    viewMode === "matrix"
      ? !matrix
        ? matrixError
        : null
      : !data
        ? heatmapError
        : null;
  const isRefreshing = viewMode === "matrix" ? matrixLoading : heatmapLoading;

  if (isInitialLoading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 140 }} />
        <div className="cohort-summary-grid">
          <div className="card skeleton" style={{ height: 96 }} />
          <div className="card skeleton" style={{ height: 96 }} />
          <div className="card skeleton" style={{ height: 96 }} />
          <div className="card skeleton" style={{ height: 96 }} />
        </div>
        <div className="card skeleton" style={{ height: 340 }} />
      </div>
    );
  }

  if (activeError) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Positioning heatmap unavailable
        </div>
        <p className="text-muted" style={{ margin: 0 }}>
          {activeError}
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

  const accumCount = visibleTokens.filter((t) => t.direction === "Accumulation").length;
  const distribCount = visibleTokens.length - accumCount;
  const provenance =
    viewMode === "matrix"
      ? (matrix?.provenance ?? data?.provenance)
      : (data?.provenance ?? matrix?.provenance);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header & View / Filter / Recency Controls */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="hero-title">Smart-money positioning heatmap</h1>
            <p className="card-subtitle">
              {viewMode === "matrix"
                ? "Cohort positioning across skill and trust bands (Tier A/B, developing, contrarian bots and MMs) and wallet scale tiers, with clickable wallet breakdowns."
                : "Live consensus across proven Tier A/B human wallets: buy share versus sell pressure, active cluster conviction, and Token-2022 CopyGuard verdicts."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            {viewMode === "matrix" && matrix ? (
              <span className="mono" style={{ fontSize: "var(--text-sm)" }}>
                <span className="text-cyan">{matrix.rows.length} tokens</span>
                <span className="text-muted">
                  {" · "}
                  {matrix.totalFlowsInWindow.toLocaleString("en-US")} flows ({recencyWindow})
                </span>
              </span>
            ) : (
              <span className="mono" style={{ fontSize: "var(--text-sm)" }}>
                <span className="text-long">{accumCount} accumulation</span>
                <span className="text-muted">{" · "}</span>
                <span className="text-short">{distribCount} distribution</span>
              </span>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setReloadSeq((n) => n + 1)}
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Row 1: View Mode Switcher + Asset Class Filter */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* View Mode Switcher */}
          <div className="control-group">
            <span className="control-label">View:</span>
            <div className="tab-strip">
              {VIEW_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`tab-btn ${viewMode === m.id ? "tab-btn-active" : ""}`}
                  onClick={() => setViewMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Asset Class Filter Pills */}
          <div className="control-group">
            <span className="control-label">Asset class:</span>
            <div className="tab-strip">
              {ASSET_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`tab-btn ${assetFilter === f.id ? "tab-btn-active" : ""}`}
                  onClick={() => setAssetFilter(f.id)}
                >
                  {f.label} ({counts[f.id]})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Row 2: Mode-specific Controls */}
        {viewMode === "matrix" ? (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid var(--border)",
              paddingTop: 12,
            }}
          >
            {/* Entry Recency Window Tabs */}
            <div className="control-group">
              <span className="control-label">Entry recency:</span>
              <div className="tab-strip">
                {RECENCY_WINDOWS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={`tab-btn ${recencyWindow === w.id ? "tab-btn-active" : ""}`}
                    onClick={() => setRecencyWindow(w.id)}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Token Input */}
            <input
              type="search"
              className="input mono"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search token symbol, name, or mint..."
              aria-label="Search token"
              style={{ minWidth: 230, flex: "0 1 290px" }}
            />
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              alignItems: "center",
              justifyContent: "flex-end",
              borderTop: "1px solid var(--border)",
              paddingTop: 12,
            }}
          >
            {/* Sort Selector */}
            <div className="control-group">
              <span className="control-label">Sort:</span>
              <div className="tab-strip">
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`tab-btn ${sortBy === opt.id ? "tab-btn-active" : ""}`}
                    onClick={() => setSortBy(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Active View Body */}
      {viewMode === "matrix" ? (
        matrix ? (
          <CohortMatrix
            matrix={matrix}
            window={recencyWindow}
            onWindowChange={setRecencyWindow}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            assetFilter={assetFilter}
          />
        ) : null
      ) : visibleTokens.length === 0 ? (
        <section className="card empty-state">
          No tokens match the selected asset class filter.
        </section>
      ) : (
        <section className="grid-3">
          {visibleTokens.map((token) => {
            const consensusClamped = Math.max(0, Math.min(100, token.consensusPct));
            const isAccum = token.direction === "Accumulation";
            const changeTone =
              token.priceChangePct24h === null
                ? "text-muted"
                : token.priceChangePct24h >= 0
                  ? "text-long"
                  : "text-short";

            return (
              <Link
                key={token.mint}
                href={`/token?mint=${encodeURIComponent(token.mint)}`}
                className="card"
                style={{
                  textDecoration: "none",
                  gap: 12,
                  borderColor: isAccum
                    ? "rgba(22, 199, 132, 0.28)"
                    : "rgba(234, 57, 67, 0.28)",
                  transition: "border-color 140ms ease, background-color 140ms ease",
                }}
              >
                {/* Tile Header */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <span className="title-lg">{token.symbol}</span>
                      <span
                        className={token.assetClass === "rwa" ? "text-cyan" : "text-muted"}
                        style={{ fontSize: "var(--text-sm)" }}
                      >
                        {token.assetClass === "rwa" ? "RWA" : "Crypto"}
                      </span>
                      {token.swarmPhase ? <PhaseBadge phase={token.swarmPhase} /> : null}
                    </div>
                    <div
                      className="caption"
                      style={{
                        marginTop: 2,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {token.name ?? shortAddress(token.mint)}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div
                      className="mono num"
                      style={{ fontSize: "var(--text-lg)", fontWeight: 700 }}
                    >
                      {formatUsd(token.priceUsd)}
                    </div>
                    <div
                      className={`mono num ${changeTone}`}
                      style={{ fontSize: "var(--text-sm)" }}
                    >
                      {token.priceChangePct24h !== null
                        ? formatPct(token.priceChangePct24h, true)
                        : "—"}
                    </div>
                  </div>
                </div>

                {/* Badges Row */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <DirectionBadge direction={token.direction} />
                    <ConvictionDot level={token.conviction} />
                  </div>
                  <CopyGuardBadge verdict={token.copyGuardVerdict} />
                </div>

                {/* Buy vs Sell Consensus Progress Bar */}
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "var(--text-sm)",
                    }}
                  >
                    <span className="text-long mono num">
                      Buy consensus {consensusClamped.toFixed(0)}%
                    </span>
                    <span className="text-muted mono num">
                      {token.smartBuyCount}B / {token.smartSellCount}S
                    </span>
                  </div>
                  <div
                    className="progress-bar"
                    style={{
                      height: 8,
                      backgroundColor: "var(--short-soft)",
                      borderColor: "var(--border-strong)",
                    }}
                  >
                    <div
                      className="progress-fill"
                      style={{
                        width: `${consensusClamped}%`,
                        background: "var(--long)",
                      }}
                    />
                  </div>
                </div>

                {/* Bottom Metrics */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: 8,
                    borderTop: "1px solid var(--border)",
                    paddingTop: 10,
                  }}
                >
                  <div>
                    <div className="kpi-label">Proven wallets</div>
                    <div className="mono num text-cyan" style={{ fontSize: "var(--text-sm)", fontWeight: 700 }}>
                      {token.activeProvenWallets}
                    </div>
                  </div>
                  <div>
                    <div className="kpi-label">24h volume</div>
                    <div className="mono num" style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
                      {formatCompactUsd(token.volume24hUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="kpi-label">Liquidity</div>
                    <div className="mono num" style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
                      {formatCompactUsd(token.reserveInUsd)}
                    </div>
                  </div>
                </div>

                {/* Card Footer Action */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 10,
                  }}
                >
                  <span className="text-link">Inspect token →</span>
                  <TradeTrigger
                    tokenMint={token.mint}
                    symbol={token.symbol}
                    priceUsd={token.priceUsd}
                    label={
                      token.copyGuardVerdict === "BLOCKED" ||
                      token.copyGuardVerdict === "UNMEASURED"
                        ? "Inspect"
                        : "Buy"
                    }
                    variant="inline"
                  />
                </div>
              </Link>
            );
          })}
        </section>
      )}

      <ProvenanceFooter provenance={provenance} />
    </div>
  );
}
