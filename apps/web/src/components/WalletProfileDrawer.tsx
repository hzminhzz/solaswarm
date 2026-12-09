"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  DirectionBadge,
  EpistemicVerdictBadge,
  OriginBadge,
  Pill,
  TierBadge,
} from "@/components/Badges";
import { useWalletDrawer } from "@/components/WalletDrawerContext";
import {
  formatBps,
  formatBpsAsPct,
  formatCompactUsd,
  formatDurationSec,
  formatPct,
  formatProfitFactor,
  formatRelativeTime,
  formatSignedUsd,
  formatTradesPerDay,
  shortAddress,
  solscanAccountUrl,
  solscanTxUrl,
} from "@/lib/api";

export function WalletProfileDrawer() {
  const {
    activeAddress,
    closeWallet,
    profile,
    loading,
    error,
    retry,
  } = useWalletDrawer();

  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [activeAddress]);

  useEffect(() => {
    if (!activeAddress) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeWallet();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeAddress, closeWallet]);

  const sortedBalances = useMemo(() => {
    if (!profile) {
      return [];
    }
    return [...profile.balances]
      .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1))
      .slice(0, 8);
  }, [profile]);

  if (!activeAddress) {
    return null;
  }

  const score = profile?.score ?? null;
  const funderLineage = profile?.funderLineage ?? null;
  const recentTrades = profile?.recentTrades.slice(0, 10) ?? [];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeAddress);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const showRejectionBox =
    score !== null &&
    (!score.proven ||
      score.rejectionReasons.length > 0 ||
      score.botSignals.length > 0);

  return (
    <>
      <div
        className="wallet-drawer-backdrop"
        onClick={closeWallet}
        aria-hidden="true"
      />
      <aside
        className="wallet-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Wallet profile"
      >
        {/* Header */}
        <header className="wallet-drawer-header">
          <div className="wallet-drawer-header-main">
            <div className="wallet-drawer-addr-row">
              <span className="wallet-drawer-addr mono" title={activeAddress}>
                {shortAddress(activeAddress, 6, 6)}
              </span>
              <button
                type="button"
                className="wallet-drawer-copy-btn"
                onClick={() => void handleCopy()}
                title="Copy full wallet address"
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <a
                href={solscanAccountUrl(activeAddress)}
                target="_blank"
                rel="noopener noreferrer"
                className="wallet-drawer-ext-link mono"
                title="Open on Solscan"
              >
                Solscan ↗
              </a>
            </div>

            <div className="wallet-drawer-badges">
              {score ? (
                <>
                  <EpistemicVerdictBadge verdict={score.epistemicVerdict} />
                  <TierBadge tier={score.tier} />
                  <OriginBadge origin={score.origin} />
                  <Pill tone={score.proven ? "good" : "bad"}>
                    {score.proven ? "Proven" : "Rejected"}
                  </Pill>
                  {score.isMarketMakerOrArb ? (
                    <Pill tone="bad">MM / arb</Pill>
                  ) : null}
                  <span
                    className="mono caption"
                    title="Legacy composite score retained for reference"
                  >
                    Score {Number.isFinite(score.skillScore) ? score.skillScore.toFixed(1) : "—"}
                  </span>
                </>
              ) : null}
            </div>

            {score?.label ? (
              <div className="wallet-drawer-label text-amber">{score.label}</div>
            ) : null}
          </div>

          <button
            type="button"
            className="wallet-drawer-close"
            onClick={closeWallet}
            aria-label="Close wallet profile drawer"
            title="Close (Esc)"
          >
            ×
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="wallet-drawer-body">
          {loading && !profile ? (
            <div className="wallet-drawer-stack">
              <div className="skeleton" style={{ height: 54 }} />
              <div className="wallet-drawer-kpi-grid">
                <div className="skeleton" style={{ height: 68 }} />
                <div className="skeleton" style={{ height: 68 }} />
                <div className="skeleton" style={{ height: 68 }} />
                <div className="skeleton" style={{ height: 68 }} />
                <div className="skeleton" style={{ height: 68 }} />
                <div className="skeleton" style={{ height: 68 }} />
              </div>
              <div className="skeleton" style={{ height: 150 }} />
              <div className="skeleton" style={{ height: 180 }} />
            </div>
          ) : error && !profile ? (
            <div className="alert-callout alert-callout-bad" style={{ gap: 10 }}>
              <strong className="text-short">Wallet profile unavailable</strong>
              <span className="caption">
                {error}
              </span>
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={retry}
                  style={{ height: 32 }}
                >
                  Retry
                </button>
              </div>
            </div>
          ) : profile && score && funderLineage ? (
            <div className="wallet-drawer-stack">
              {/* Funder Lineage Strip */}
              <section className="wallet-drawer-lineage" aria-label="Funder lineage">
                <div className="wallet-drawer-lineage-item">
                  <span className="wallet-drawer-lineage-label">Root funder (D2)</span>
                  <span className="mono wallet-drawer-lineage-val">
                    {funderLineage.rootFunderAddress ? (
                      <a
                        href={solscanAccountUrl(funderLineage.rootFunderAddress)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan"
                        title={funderLineage.rootFunderAddress}
                      >
                        {shortAddress(funderLineage.rootFunderAddress, 5, 5)} ↗
                      </a>
                    ) : (
                      <span className="text-muted">Self / origin</span>
                    )}
                  </span>
                </div>
                <div className="wallet-drawer-lineage-item">
                  <span className="wallet-drawer-lineage-label">Direct funder</span>
                  <span className="mono wallet-drawer-lineage-val">
                    {funderLineage.funderAddress ? (
                      <a
                        href={solscanAccountUrl(funderLineage.funderAddress)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan"
                        title={funderLineage.funderAddress}
                      >
                        {shortAddress(funderLineage.funderAddress, 5, 5)} ↗
                      </a>
                    ) : (
                      <span className="text-muted">Unresolved</span>
                    )}
                  </span>
                </div>
                <div className="wallet-drawer-lineage-item">
                  <span className="wallet-drawer-lineage-label">Cluster ID</span>
                  <span
                    className="mono text-amber wallet-drawer-lineage-val"
                    title={funderLineage.funderClusterId}
                  >
                    {shortAddress(funderLineage.funderClusterId, 6, 6)}
                  </span>
                </div>
              </section>

              {/* 6-KPI Mono Grid */}
              <section className="wallet-drawer-kpi-grid" aria-label="Wallet performance metrics">
                <div className="wallet-drawer-kpi">
                  <div className="kpi-label">Realized PnL</div>
                  <div
                    className={`wallet-drawer-kpi-val mono num ${
                      score.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                    }`}
                  >
                    {formatSignedUsd(score.realizedPnlUsd)}
                  </div>
                  <div className="wallet-drawer-kpi-sub">
                    {score.leakArchetype === "below_pnl_floor"
                      ? "Below $5K Floor"
                      : score.leakArchetype.replace(/_/g, " ")}
                  </div>
                </div>

                <div className="wallet-drawer-kpi">
                  <div className="kpi-label">Unrealized / RPC MTM</div>
                  <div
                    className={`wallet-drawer-kpi-val mono num ${
                      (score.verifiedHeldUnrealizedPnlUsd ?? score.unrealizedPnlUsd) >= 0
                        ? "text-long"
                        : "text-short"
                    }`}
                  >
                    {formatSignedUsd(
                      score.verifiedHeldUnrealizedPnlUsd ?? score.unrealizedPnlUsd,
                    )}
                  </div>
                  <div className="wallet-drawer-kpi-sub">
                    {score.heldBagMtmStatus === "VERIFIED"
                      ? `RPC DD ${formatBpsAsPct(score.heldBagDrawdownBps)}`
                      : score.heldBagMtmStatus === "UNMEASURED"
                        ? "RPC MTM unmeasured"
                        : score.portfolioValueUsd !== null
                          ? `Portfolio ${formatCompactUsd(score.portfolioValueUsd)}`
                          : "Open positions"}
                  </div>
                </div>

                <div className="wallet-drawer-kpi">
                  <div className="kpi-label">Win rate & Wilson LB</div>
                  <div className="wallet-drawer-kpi-val mono num">
                    {formatPct(score.winRate * 100)}
                  </div>
                  <div className="wallet-drawer-kpi-sub mono">
                    LB {formatPct(score.wilsonLowerBound * 100)}
                  </div>
                </div>

                <div className="wallet-drawer-kpi">
                  <div className="kpi-label">Profit factor</div>
                  <div className="wallet-drawer-kpi-val mono num text-cyan">
                    {formatProfitFactor(score.profitFactor)}
                  </div>
                  <div className="wallet-drawer-kpi-sub mono">
                    Anom {formatBps(score.anomalousBps)}
                  </div>
                </div>

                <div className="wallet-drawer-kpi">
                  <div className="kpi-label">Decided / 14d lots</div>
                  <div className="wallet-drawer-kpi-val mono num">
                    {score.decidedTokens}
                    {score.recentClosedLots14d != null &&
                    Number.isFinite(score.recentClosedLots14d)
                      ? ` · ${score.recentClosedLots14d} (14d)`
                      : ""}
                  </div>
                  <div className="wallet-drawer-kpi-sub mono">
                    <span className="text-long">{score.winningTokens}W</span> /{" "}
                    <span className="text-short">{score.losingTokens}L</span> · Cov{" "}
                    {formatBpsAsPct(score.ledgerCoverageBps)}
                  </div>
                </div>

                <div className="wallet-drawer-kpi">
                  <div className="kpi-label">Trades/day & hold</div>
                  <div className="wallet-drawer-kpi-val mono num">
                    {formatTradesPerDay(score.tradesPerDay)}
                  </div>
                  <div className="wallet-drawer-kpi-sub mono">
                    Avg {formatDurationSec(score.measuredHoldSec ?? score.avgHoldSec)}
                  </div>
                </div>
              </section>

              {/* Rejection / Bot Signals Box */}
              {showRejectionBox ? (
                <section
                  className={
                    score.botSignals.length > 0 || !score.proven
                      ? "alert-callout alert-callout-bad"
                      : "alert-callout alert-callout-warn"
                  }
                  aria-label="Rejection and bot signals"
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <strong
                      className={
                        score.botSignals.length > 0 || !score.proven
                          ? "text-short"
                          : "text-amber"
                      }
                    >
                      {!score.proven
                        ? "Excluded from swarm quorum"
                        : "Diagnostic risk signals"}
                    </strong>
                    <span className="mono caption">
                      {score.leakArchetype === "below_pnl_floor"
                        ? "Below $5K Floor"
                        : score.leakArchetype.replace(/_/g, " ")}
                    </span>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                    {score.botSignals.map((sig) => (
                      <Pill key={`bot-${sig}`} tone="bad">
                        {sig}
                      </Pill>
                    ))}
                    {score.rejectionReasons.map((reason) => (
                      <Pill key={`rej-${reason}`} tone="warn">
                        {reason}
                      </Pill>
                    ))}
                    {score.botSignals.length === 0 &&
                    score.rejectionReasons.length === 0 ? (
                      <span className="caption">
                        Did not meet proven smart-money gates.
                      </span>
                    ) : null}
                  </div>
                </section>
              ) : null}

              {/* Top Holdings */}
              <section className="wallet-drawer-section">
                <div className="wallet-drawer-section-head">
                  <h3 className="card-title">
                    Top holdings ({profile.balances.length})
                  </h3>
                  {score.portfolioValueUsd !== null ? (
                    <span className="mono caption">
                      Total {formatCompactUsd(score.portfolioValueUsd)}
                    </span>
                  ) : null}
                </div>

                {sortedBalances.length === 0 ? (
                  <div className="wallet-drawer-empty">
                    No open SPL balances reported.
                  </div>
                ) : (
                  <div className="wallet-drawer-list">
                    {sortedBalances.map((bal) => {
                      const pctTone =
                        bal.h24PriceChangePercentage === null
                          ? "text-muted"
                          : bal.h24PriceChangePercentage >= 0
                            ? "text-long"
                            : "text-short";
                      return (
                        <div key={bal.mint} className="wallet-drawer-row">
                          <div className="wallet-drawer-row-left">
                            <Link
                              href={`/token?mint=${encodeURIComponent(bal.mint)}`}
                              onClick={closeWallet}
                              className="wallet-drawer-token-link"
                            >
                              {bal.symbol}
                            </Link>
                            <span className="mono caption">
                              {bal.balanceUi.toLocaleString("en-US", {
                                maximumFractionDigits: 4,
                              })}
                            </span>
                          </div>
                          <div className="wallet-drawer-row-right">
                            <span className="mono num">
                              {formatCompactUsd(bal.valueUsd)}
                            </span>
                            <span
                              className={`mono num ${pctTone}`}
                              style={{ fontSize: "var(--text-sm)" }}
                            >
                              {formatPct(bal.h24PriceChangePercentage, true)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Recent Trades */}
              <section className="wallet-drawer-section">
                <div className="wallet-drawer-section-head">
                  <h3 className="card-title">
                    Recent trades ({profile.recentTrades.length})
                  </h3>
                  <span className="mono caption">
                    {profile.provenance.source}
                  </span>
                </div>

                {recentTrades.length === 0 ? (
                  <div className="wallet-drawer-empty">
                    No recent DEX trades in window.
                  </div>
                ) : (
                  <div className="wallet-drawer-list">
                    {recentTrades.map((trade, idx) => (
                      <div
                        key={`${trade.txHash}-${idx}`}
                        className="wallet-drawer-row"
                      >
                        <div className="wallet-drawer-row-left">
                          {trade.kind === "buy" || trade.kind === "sell" ? (
                            <DirectionBadge direction={trade.kind} />
                          ) : (
                            <Pill tone="neutral">Swap</Pill>
                          )}
                          {trade.tokenMint ? (
                            <Link
                              href={`/token?mint=${encodeURIComponent(trade.tokenMint)}`}
                              onClick={closeWallet}
                              className="wallet-drawer-token-link"
                            >
                              {trade.tokenSymbol ?? shortAddress(trade.tokenMint, 4, 4)}
                            </Link>
                          ) : (
                            <span className="text-muted">
                              {trade.tokenSymbol ?? "—"}
                            </span>
                          )}
                          {trade.isAnomalous ? (
                            <Pill tone="bad">Anom.</Pill>
                          ) : null}
                        </div>

                        <div className="wallet-drawer-row-right">
                          <span className="mono num">
                            {formatCompactUsd(trade.volumeInUsd)}
                          </span>
                          <span className="mono caption">
                            {formatRelativeTime(trade.blockTimestamp)} ·{" "}
                            <a
                              href={solscanTxUrl(trade.txHash)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-cyan"
                              title="View transaction on Solscan"
                            >
                              tx ↗
                            </a>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : null}
        </div>

        {/* Sticky Bottom Action Bar */}
        <footer className="wallet-drawer-footer">
          <Link
            href={`/diagnose?address=${encodeURIComponent(activeAddress)}`}
            onClick={closeWallet}
            className="btn btn-primary"
            style={{ flex: 1 }}
          >
            Full diagnostic →
          </Link>
          <Link
            href={`/wallet?address=${encodeURIComponent(activeAddress)}`}
            onClick={closeWallet}
            className="btn"
            style={{ flex: 1 }}
          >
            Wallet page →
          </Link>
        </footer>
      </aside>
    </>
  );
}
