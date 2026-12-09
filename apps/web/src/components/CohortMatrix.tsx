"use client";

import Link from "next/link";
import { useMemo, useState, type KeyboardEvent } from "react";
import {
  CopyGuardBadge,
  OriginBadge,
  type PillTone,
} from "@/components/Badges";
import { TradeTrigger } from "@/components/TradeTrigger";
import { WalletTrigger } from "@/components/WalletTrigger";
import { formatCompactUsd, formatSignedUsd } from "@/lib/api";
import type {
  CohortDefinition,
  CohortId,
  CohortMatrixCell,
  CohortMatrixResponse,
  CohortSentiment,
  CohortWindowKey,
} from "@/lib/types";

export interface CohortMatrixProps {
  readonly matrix: CohortMatrixResponse;
  readonly window: CohortWindowKey;
  readonly onWindowChange: (w: CohortWindowKey) => void;
  readonly searchQuery: string;
  readonly onSearchChange: (q: string) => void;
  readonly assetFilter: "all" | "crypto" | "rwa";
}

interface SelectedCellKey {
  readonly mint: string;
  readonly cohortId: CohortId;
}

const WINDOW_LABELS: Record<CohortWindowKey, string> = {
  "24h": "24h window",
  "7d": "7d window",
  "30d": "30d window",
  all: "All time",
};

function formatSignedBias(biasPct: number): string {
  if (!Number.isFinite(biasPct)) {
    return "0%";
  }
  const rounded = Math.round(biasPct);
  if (rounded > 0) {
    return `+${rounded}%`;
  }
  return `${rounded}%`;
}

function sentimentLabel(sentiment: CohortSentiment): string {
  switch (sentiment) {
    case "very_bullish":
      return "Very bullish";
    case "bullish":
      return "Bullish";
    case "bearish":
      return "Bearish";
    case "very_bearish":
      return "Very bearish";
    case "neutral":
    default:
      return "Neutral";
  }
}

function sentimentTone(sentiment: CohortSentiment): PillTone {
  switch (sentiment) {
    case "very_bullish":
    case "bullish":
      return "good";
    case "bearish":
    case "very_bearish":
      return "bad";
    case "neutral":
    default:
      return "neutral";
  }
}

function toneTextClass(tone: PillTone): string {
  switch (tone) {
    case "good":
      return "text-long";
    case "bad":
      return "text-short";
    case "warn":
      return "text-amber";
    case "cyan":
      return "text-cyan";
    case "neutral":
    default:
      return "text-muted";
  }
}

function cellColorClass(cell: CohortMatrixCell | undefined): string {
  if (!cell || cell.totalUsd <= 0) {
    return "cohort-cell-neutral";
  }
  switch (cell.sentiment) {
    case "very_bullish":
      return "cohort-cell-pos-2";
    case "bullish":
      return "cohort-cell-pos-1";
    case "bearish":
      return "cohort-cell-neg-1";
    case "very_bearish":
      return "cohort-cell-neg-2";
    case "neutral":
    default:
      return "cohort-cell-neutral";
  }
}

export function CohortMatrix({
  matrix,
  window: recencyWindow,
  onWindowChange,
  searchQuery,
  onSearchChange,
  assetFilter,
}: CohortMatrixProps) {
  const [selectedCell, setSelectedCell] = useState<SelectedCellKey | null>(null);

  const { skillCohorts, scaleCohorts, orderedCohorts, cohortById } = useMemo(() => {
    const skill: CohortDefinition[] = [];
    const scale: CohortDefinition[] = [];
    const map = new Map<CohortId, CohortDefinition>();
    for (const cohort of matrix.cohorts) {
      map.set(cohort.id, cohort);
      if (cohort.band === "skill") {
        skill.push(cohort);
      } else {
        scale.push(cohort);
      }
    }
    return {
      skillCohorts: skill,
      scaleCohorts: scale,
      orderedCohorts: [...skill, ...scale],
      cohortById: map,
    };
  }, [matrix.cohorts]);

  const filteredRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return matrix.rows.filter((row) => {
      if (assetFilter !== "all" && row.assetClass !== assetFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        row.symbol.toLowerCase().includes(query) ||
        (row.name?.toLowerCase().includes(query) ?? false) ||
        row.mint.toLowerCase().includes(query)
      );
    });
  }, [matrix.rows, assetFilter, searchQuery]);

  const selectedBreakdown = useMemo(() => {
    if (!selectedCell) {
      return null;
    }
    const row = matrix.rows.find((r) => r.mint === selectedCell.mint);
    if (!row) {
      return null;
    }
    const cell = row.cells[selectedCell.cohortId];
    const cohort = cohortById.get(selectedCell.cohortId);
    if (!cell || cell.totalUsd <= 0 || !cohort) {
      return null;
    }
    return { row, cell, cohort };
  }, [selectedCell, matrix.rows, cohortById]);

  const toggleCell = (mint: string, cohortId: CohortId, cell: CohortMatrixCell | undefined) => {
    if (!cell || cell.totalUsd <= 0) {
      return;
    }
    setSelectedCell((prev) =>
      prev && prev.mint === mint && prev.cohortId === cohortId
        ? null
        : { mint, cohortId },
    );
  };

  const handleCellKeyDown = (
    event: KeyboardEvent<HTMLTableCellElement>,
    mint: string,
    cohortId: CohortId,
    cell: CohortMatrixCell | undefined,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleCell(mint, cohortId, cell);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Cohort Summary Strip */}
      <section className="cohort-summary-grid" aria-label="Cohort summary cards">
        {matrix.summaries.map((summary) => {
          const { cohort } = summary;
          const totalFlow = summary.buyUsd + summary.sellUsd;
          const netTone =
            summary.netUsd > 0
              ? "text-long"
              : summary.netUsd < 0
                ? "text-short"
                : "text-muted";

          return (
            <div
              key={cohort.id}
              className="kpi-card cohort-summary-card"
              title={cohort.description}
            >
              <div className="cohort-summary-head">
                <span className="cohort-summary-name">{cohort.shortLabel}</span>
                <span
                  className={
                    cohort.isContrarian
                      ? "cohort-summary-band cohort-summary-band-contrarian"
                      : "cohort-summary-band"
                  }
                >
                  {cohort.isContrarian ? "Contrarian" : cohort.band === "skill" ? "Skill" : "Scale"}
                </span>
              </div>

              <div className={`stat-value ${netTone}`}>
                {totalFlow > 0 ? formatSignedUsd(summary.netUsd) : "$0"}
              </div>

              <div className="cohort-summary-foot">
                <span className="mono num text-muted">
                  {summary.activeWalletsInWindow}/{summary.totalWallets} active
                </span>
                <span
                  className={`sentiment-text ${toneTextClass(
                    totalFlow > 0 ? sentimentTone(summary.sentiment) : "neutral",
                  )}`}
                >
                  {totalFlow > 0
                    ? `${sentimentLabel(summary.sentiment)} ${formatSignedBias(summary.biasPct)}`
                    : "Neutral 0%"}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Selected Cell Breakdown Bar */}
      {selectedBreakdown ? (
        <section
          className="drawer-panel"
          aria-label={`${selectedBreakdown.row.symbol} ${selectedBreakdown.cohort.label} breakdown`}
        >
          <div className="card-header">
            <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <h2 className="title-lg">
                {selectedBreakdown.row.symbol}{" "}
                <span className="text-muted" style={{ fontWeight: 500 }}>
                  ×
                </span>{" "}
                {selectedBreakdown.cohort.label}
              </h2>
              <div className="meta-strip">
                <span className={toneTextClass(sentimentTone(selectedBreakdown.cell.sentiment))}>
                  {sentimentLabel(selectedBreakdown.cell.sentiment)}{" "}
                  {formatSignedBias(selectedBreakdown.cell.biasPct)}
                </span>
                {selectedBreakdown.cohort.isContrarian ? (
                  <span className="text-amber">Contrarian cohort</span>
                ) : null}
                <span>{WINDOW_LABELS[recencyWindow]}</span>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <TradeTrigger
                tokenMint={selectedBreakdown.row.mint}
                symbol={selectedBreakdown.row.symbol}
                priceUsd={selectedBreakdown.row.priceUsd}
                label={
                  selectedBreakdown.row.copyGuardVerdict === "BLOCKED"
                    ? `Inspect block`
                    : selectedBreakdown.row.copyGuardVerdict === "UNMEASURED"
                      ? `Inspect / quote`
                      : `Buy ${selectedBreakdown.row.symbol}`
                }
                variant={
                  selectedBreakdown.row.copyGuardVerdict === "BLOCKED" ||
                  selectedBreakdown.row.copyGuardVerdict === "UNMEASURED"
                    ? "inline"
                    : "primary"
                }
              />
              <Link
                href={`/token?mint=${encodeURIComponent(selectedBreakdown.row.mint)}`}
                className="text-link"
              >
                Inspect token →
              </Link>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 30, padding: "0 10px" }}
                onClick={() => setSelectedCell(null)}
                aria-label="Close cell breakdown"
              >
                Close ×
              </button>
            </div>
          </div>

          <div className="stat-strip">
            <div className="stat-cell">
              <div className="kpi-label">Buy USD</div>
              <div className="stat-value text-long">
                {formatCompactUsd(selectedBreakdown.cell.buyUsd)}
              </div>
            </div>
            <div className="stat-cell">
              <div className="kpi-label">Sell USD</div>
              <div className="stat-value text-short">
                {formatCompactUsd(selectedBreakdown.cell.sellUsd)}
              </div>
            </div>
            <div className="stat-cell">
              <div className="kpi-label">Net USD</div>
              <div
                className={`stat-value ${
                  selectedBreakdown.cell.netUsd > 0
                    ? "text-long"
                    : selectedBreakdown.cell.netUsd < 0
                      ? "text-short"
                      : "text-muted"
                }`}
              >
                {formatSignedUsd(selectedBreakdown.cell.netUsd)}
              </div>
            </div>
            <div className="stat-cell">
              <div className="kpi-label">Active wallets</div>
              <div className="stat-value">{selectedBreakdown.cell.walletCount}</div>
            </div>
            <div className="stat-cell">
              <div className="kpi-label">Independent clusters</div>
              <div className="stat-value text-cyan">{selectedBreakdown.cell.clusterCount}</div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div className="wallet-list" style={{ alignItems: "center" }}>
              <span className="kpi-label">Top wallets</span>
              {selectedBreakdown.cell.topWallets.length === 0 ? (
                <span className="text-muted">No wallets attributed in this cell.</span>
              ) : (
                selectedBreakdown.cell.topWallets.map((addr) => (
                  <WalletTrigger key={addr} address={addr} />
                ))
              )}
            </div>
            <span className="caption">Click a wallet to open its profile</span>
          </div>
        </section>
      ) : null}

      {/* 2D Cohort Positioning Matrix Table */}
      {filteredRows.length === 0 ? (
        <section className="card empty-state" style={{ gap: 10 }}>
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>
            No cohort flows recorded in the {WINDOW_LABELS[recencyWindow]}
          </div>
          <p className="text-muted" style={{ margin: 0, maxWidth: 560 }}>
            SolaSwarm does not fabricate placeholder flows when 0 wallets currently satisfy active
            14-day + RPC-verified held-bag MTM gates in the selected window.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {searchQuery.trim().length > 0 ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onSearchChange("")}
              >
                Clear search
              </button>
            ) : null}
            {recencyWindow !== "all" ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onWindowChange("all")}
              >
                Expand to all time
              </button>
            ) : null}
            <Link href="/leaderboard" className="btn btn-ghost">
              Inspect wallet verdicts →
            </Link>
            <Link href="/research" className="btn btn-ghost">
              3d Crucible →
            </Link>
          </div>
        </section>
      ) : (
        <div className="cohort-matrix-wrap">
          <table
            className="cohort-matrix-table"
            role="table"
            aria-label="Cohort positioning by token"
          >
            <thead>
              <tr>
                <th
                  rowSpan={2}
                  className="cohort-matrix-sticky"
                  style={{ textAlign: "left", verticalAlign: "bottom" }}
                >
                  Token / 24h vol
                </th>
                {skillCohorts.length > 0 ? (
                  <th
                    colSpan={skillCohorts.length}
                    className="cohort-matrix-band-header"
                  >
                    Skill &amp; trust
                  </th>
                ) : null}
                {scaleCohorts.length > 0 ? (
                  <th
                    colSpan={scaleCohorts.length}
                    className="cohort-matrix-band-header"
                  >
                    Wallet scale
                  </th>
                ) : null}
              </tr>
              <tr>
                {orderedCohorts.map((cohort) => (
                  <th
                    key={cohort.id}
                    title={cohort.description}
                    style={{
                      textAlign: "right",
                      borderLeft: "1px solid var(--border)",
                      color: cohort.isContrarian ? "var(--amber)" : undefined,
                    }}
                  >
                    {cohort.shortLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => (
                <tr key={row.mint}>
                  <td className="cohort-matrix-sticky">
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        minWidth: 175,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "baseline",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <Link
                          href={`/token?mint=${encodeURIComponent(row.mint)}`}
                          style={{
                            fontWeight: 700,
                            color: "var(--ink)",
                          }}
                          title={row.name ? `${row.name} (${row.mint})` : row.mint}
                        >
                          {row.symbol}
                        </Link>
                        <span className="mono num caption">
                          {formatCompactUsd(row.volume24hUsd)}
                        </span>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "wrap",
                            minWidth: 0,
                          }}
                        >
                          <CopyGuardBadge verdict={row.copyGuardVerdict} />
                          <OriginBadge origin={row.origin} />
                        </div>
                        <TradeTrigger
                          tokenMint={row.mint}
                          symbol={row.symbol}
                          priceUsd={row.priceUsd}
                          label={
                            row.copyGuardVerdict === "BLOCKED" ||
                            row.copyGuardVerdict === "UNMEASURED"
                              ? "Inspect"
                              : "Buy"
                          }
                          variant="inline"
                        />
                      </div>
                    </div>
                  </td>

                  {orderedCohorts.map((cohort) => {
                    const cell = row.cells[cohort.id];
                    const hasFlow = Boolean(cell && cell.totalUsd > 0);
                    const isSelected = Boolean(
                      selectedBreakdown &&
                        selectedBreakdown.row.mint === row.mint &&
                        selectedBreakdown.cohort.id === cohort.id,
                    );
                    const colorClass = cellColorClass(cell);
                    const className = [
                      "cohort-matrix-cell",
                      colorClass,
                      isSelected ? "cohort-cell-selected" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");

                    if (!hasFlow || !cell) {
                      return (
                        <td
                          key={cohort.id}
                          className={className}
                          style={{ cursor: "default", textAlign: "center" }}
                          title={`${row.symbol} · ${cohort.label}: no recorded flow in ${WINDOW_LABELS[recencyWindow]}`}
                        >
                          —
                        </td>
                      );
                    }

                    return (
                      <td
                        key={cohort.id}
                        className={className}
                        tabIndex={0}
                        aria-selected={isSelected}
                        onClick={() => toggleCell(row.mint, cohort.id, cell)}
                        onKeyDown={(e) => handleCellKeyDown(e, row.mint, cohort.id, cell)}
                        title={`${row.symbol} · ${cohort.label}: ${formatSignedBias(cell.biasPct)} bias (${formatCompactUsd(cell.totalUsd)} total, ${cell.walletCount} wallets). Click for breakdown.`}
                      >
                        <div className="cohort-cell-bias">{formatSignedBias(cell.biasPct)}</div>
                        <div className="cohort-cell-usd">{formatCompactUsd(cell.totalUsd)}</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Compact matrix legend */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
        className="caption mono"
      >
        <span>
          Showing {filteredRows.length}/{matrix.rows.length} tokens ·{" "}
          {matrix.totalFlowsInWindow.toLocaleString("en-US")} flows ({WINDOW_LABELS[recencyWindow]})
        </span>
        <span>Click an active cell to see the buy/sell split &amp; top wallets</span>
      </div>
    </div>
  );
}
