"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import {
  DirectionBadge,
  EpistemicVerdictBadge,
  Pill,
  TierBadge,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import {
  fetchWalletProfile,
  formatBps,
  formatBpsAsPct,
  formatCompactUsd,
  formatDurationSec,
  formatPct,
  formatProfitFactor,
  formatRelativeTime,
  formatSignedUsd,
  formatTradesPerDay,
  formatUsd,
  shortAddress,
  solscanAccountUrl,
  solscanTxUrl,
} from "@/lib/api";
import type { WalletProfileResponse } from "@/lib/types";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const QUICK_WALLETS: ReadonlyArray<{ readonly address: string; readonly label: string }> = [
  {
    address: "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu",
    label: "Tier A Alpha Human",
  },
  {
    address: "EZopeJNmE6WQSnfRyQaxJ29psZP1KBv2WWqQzNbPZnTr",
    label: "Tier A Conviction Swing",
  },
  {
    address: "GiQtBSJ8utNu9qQ9seCUD6bye5AUH4sesSBP9hEHZFVx",
    label: "Developing Human Trader",
  },
];

function WalletProfileClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const addressParam = (searchParams.get("address") ?? "").trim();

  const [inputAddr, setInputAddr] = useState(addressParam);
  const [inputError, setInputError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<WalletProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInputAddr(addressParam);
  }, [addressParam]);

  useEffect(() => {
    if (!addressParam) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (!BASE58_RE.test(addressParam)) {
      setData(null);
      setError("Invalid Solana wallet address format (expected base58, 32–44 characters).");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchWalletProfile(addressParam)
      .then((profile) => {
        if (!cancelled) {
          setData(profile);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setData(null);
          setError(err instanceof Error ? err.message : "Failed to load wallet profile.");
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
  }, [addressParam, reloadSeq]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = inputAddr.trim();
    if (!BASE58_RE.test(trimmed)) {
      setInputError("Enter a valid Solana base58 address (32–44 characters).");
      return;
    }
    setInputError(null);
    router.push(`/wallet?address=${encodeURIComponent(trimmed)}`);
  };

  if (!addressParam) {
    return (
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 className="hero-title">Solana wallet intelligence profile</h1>
        <p className="hero-sub">
          Inspect realized-PnL scoring, depth-2 funder lineage, CoinGecko SPL holdings, and recent
          onchain DEX trades for any Solana wallet.
        </p>
        <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            type="text"
            className="input mono"
            value={inputAddr}
            onChange={(e) => {
              setInputAddr(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="Paste a Solana wallet address..."
            aria-label="Solana wallet address"
            style={{ flex: "1 1 320px", minWidth: 0 }}
          />
          <button type="submit" className="btn btn-primary">
            Inspect wallet
          </button>
        </form>
        {inputError ? <div className="text-short">{inputError}</div> : null}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className="caption">Sample wallets:</span>
          {QUICK_WALLETS.map((item) => (
            <Link
              key={item.address}
              href={`/wallet?address=${encodeURIComponent(item.address)}`}
              className="btn btn-ghost"
            >
              {item.label} ({shortAddress(item.address)})
            </Link>
          ))}
        </div>
      </section>
    );
  }

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 140 }} />
        <div className="kpi-grid">
          <div className="card skeleton" style={{ height: 92 }} />
          <div className="card skeleton" style={{ height: 92 }} />
          <div className="card skeleton" style={{ height: 92 }} />
          <div className="card skeleton" style={{ height: 92 }} />
        </div>
        <div className="card skeleton" style={{ height: 240 }} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Wallet profile unavailable
        </div>
        <p className="text-muted" style={{ margin: 0 }}>
          {error}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setReloadSeq((n) => n + 1)}
          >
            Retry
          </button>
          <Link href="/leaderboard" className="btn btn-ghost">
            Back to leaderboard
          </Link>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { score, funderLineage, balances, recentTrades } = data;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Wallet Header */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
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
            <h1 className="title-lg mono" style={{ wordBreak: "break-all" }}>
              {data.walletAddress}
            </h1>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <EpistemicVerdictBadge verdict={score.epistemicVerdict} />
              <TierBadge tier={score.tier} />
              <Pill tone={score.proven ? "good" : "bad"}>
                {score.proven ? "Proven cohort" : "Rejected from swarms"}
              </Pill>
              {score.isMarketMakerOrArb ? <Pill tone="bad">MM / arb bot</Pill> : null}
            </div>
            <div className="meta-strip">
              {score.label ? <span className="text-amber">{score.label}</span> : null}
              <span title="Legacy composite score retained for reference">
                Legacy score{" "}
                <span className="mono text-cyan">
                  {Number.isFinite(score.skillScore) ? score.skillScore.toFixed(1) : "—"}
                </span>
              </span>
              <span>
                Coverage:{" "}
                <span className="mono">{formatBpsAsPct(score.ledgerCoverageBps)}</span>
              </span>
              <span>
                Top-1 conc.:{" "}
                <span className="mono">{formatBpsAsPct(score.top1ConcentrationBps)}</span>
              </span>
              <span>
                14d lots:{" "}
                <span className="mono">
                  {score.recentClosedLots14d != null && Number.isFinite(score.recentClosedLots14d)
                    ? score.recentClosedLots14d
                    : "—"}
                </span>
              </span>
              <span>
                Archetype:{" "}
                <span className="mono">
                  {score.leakArchetype === "below_pnl_floor"
                    ? "Below $5K Floor"
                    : score.leakArchetype.replace(/_/g, " ")}
                </span>
              </span>
              <a
                href={solscanAccountUrl(data.walletAddress)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan mono"
              >
                View on Solscan ↗
              </a>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link
              href={`/diagnose?address=${encodeURIComponent(data.walletAddress)}`}
              className="btn btn-primary"
            >
              Run full diagnostic →
            </Link>
            <Link href="/leaderboard" className="btn btn-ghost">
              Leaderboard
            </Link>
          </div>
        </div>

        {/* Proven vs Rejected Banner */}
        <div className="alert-callout" style={{ padding: "10px 14px" }}>
          {score.proven ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <strong className="text-long">ACTIVE_VERIFIED human smart-money eligible</strong>
              <span className="caption">
                Cleared all Phase B epistemic gates (decided tokens ≥ 15, realized PnL ≥ $5k,
                PF ≥ 1.25x, ≥65% DEX ledger coverage, 14d closed-lot G2 currency, top-1
                concentration cap, RPC-verified held-bag MTM drawdown, hold ≥ 5m, anomalous ≤ 10%,
                zero bot/MM flags).
              </span>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <strong className="text-short">Rejected from swarm quorum eligibility</strong>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {score.botSignals.map((sig) => (
                  <Pill key={`b-${sig}`} tone="bad">
                    {sig}
                  </Pill>
                ))}
                {score.rejectionReasons.map((reason) => (
                  <Pill key={`r-${reason}`} tone="warn">
                    {reason}
                  </Pill>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Realized PnL</div>
          <div
            className={`kpi-value mono num ${
              score.realizedPnlUsd >= 0 ? "text-long" : "text-short"
            }`}
          >
            {formatSignedUsd(score.realizedPnlUsd)}
          </div>
          <div className="kpi-sub">
            {score.heldBagMtmStatus === "VERIFIED"
              ? `RPC MTM: ${formatSignedUsd(score.verifiedHeldUnrealizedPnlUsd)}`
              : `Unrealized: ${formatSignedUsd(score.unrealizedPnlUsd)} (RPC MTM unmeasured)`}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Profit factor</div>
          <div className="kpi-value mono num text-cyan">
            {formatProfitFactor(score.profitFactor)}
          </div>
          <div className="kpi-sub">
            {score.decidedTokens} decided ({score.winningTokens}W / {score.losingTokens}L)
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Win rate / Wilson 95% LB</div>
          <div className="kpi-value mono num">{formatPct(score.winRate * 100)}</div>
          <div className="kpi-sub">
            Wilson LB: {formatPct(score.wilsonLowerBound * 100)} · RPC MTM{" "}
            {score.heldBagMtmStatus === "VERIFIED"
              ? `DD ${formatBpsAsPct(score.heldBagDrawdownBps)}`
              : "unmeasured"}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Hold time & anomalous flow</div>
          <div className="kpi-value mono num">
            {formatDurationSec(score.measuredHoldSec ?? score.avgHoldSec)}
          </div>
          <div className="kpi-sub">
            Anomalous: {formatBps(score.anomalousBps)} · {formatTradesPerDay(score.tradesPerDay)}
          </div>
        </div>
      </section>

      {/* Depth-2 Funder Lineage Card */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Depth-2 funder lineage & Sybil cluster assignment</h2>
            <p className="caption" style={{ margin: "2px 0 0" }}>
              Traces SOL funding origins up to 2 hops on Solana RPC to prevent one operator from
              faking a 3-wallet swarm quorum.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="caption">
              Method: <span className="mono">{funderLineage.method}</span>
            </span>
            {funderLineage.historyTruncated ? (
              <Pill tone="warn">Mature / truncated history</Pill>
            ) : funderLineage.funderAddress !== null ? (
              <Pill tone="good">Full lineage traced</Pill>
            ) : (
              <Pill tone="neutral">Not yet traced</Pill>
            )}
          </div>
        </div>

        <div className="stat-strip">
          <div className="stat-cell">
            <div className="kpi-label">Direct funder (hop 1)</div>
            <div className="mono">
              {funderLineage.funderAddress ? (
                <a
                  href={solscanAccountUrl(funderLineage.funderAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan"
                >
                  {shortAddress(funderLineage.funderAddress, 6, 6)} ↗
                </a>
              ) : (
                <span className="text-muted">Not resolved</span>
              )}
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Root funder (hop 2)</div>
            <div className="mono">
              {funderLineage.rootFunderAddress ? (
                <a
                  href={solscanAccountUrl(funderLineage.rootFunderAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan"
                >
                  {shortAddress(funderLineage.rootFunderAddress, 6, 6)} ↗
                </a>
              ) : (
                <span className="text-muted">Self / origin</span>
              )}
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Funder cluster ID</div>
            <div className="mono text-amber" style={{ wordBreak: "break-all" }}>
              {funderLineage.funderClusterId}
            </div>
          </div>
        </div>

        {funderLineage.hopChain.length > 0 ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="caption">Hop chain:</span>
            {funderLineage.hopChain.map((hop, idx) => (
              <span
                key={`${hop}-${idx}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <a
                  href={solscanAccountUrl(hop)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mono text-cyan"
                >
                  {shortAddress(hop, 5, 5)}
                </a>
                {idx < funderLineage.hopChain.length - 1 ? (
                  <span className="text-muted">→</span>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* Current Holdings Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Current onchain holdings ({balances.length})</h2>
            <p className="caption" style={{ margin: "2px 0 0" }}>
              Native SOL and SPL token balances via CoinGecko Onchain API
            </p>
          </div>
          {score.portfolioValueUsd !== null ? (
            <span className="caption">
              Portfolio:{" "}
              <span className="mono" style={{ color: "var(--ink)" }}>
                {formatCompactUsd(score.portfolioValueUsd)}
              </span>
            </span>
          ) : null}
        </div>

        {balances.length === 0 ? (
          <div className="empty-state">No open SPL token balances reported for this wallet.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th className="num">Balance</th>
                  <th className="num">Price</th>
                  <th className="num">Value (USD)</th>
                  <th className="num">24h change</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((b) => {
                  const pctTone =
                    b.h24PriceChangePercentage === null
                      ? "text-muted"
                      : b.h24PriceChangePercentage >= 0
                        ? "text-long"
                        : "text-short";
                  return (
                    <tr key={b.mint}>
                      <td>
                        <Link
                          href={`/token?mint=${encodeURIComponent(b.mint)}`}
                          style={{ fontWeight: 600 }}
                        >
                          {b.symbol}
                        </Link>
                        <div className="mono caption">
                          {b.name ? `${b.name} · ` : ""}
                          {shortAddress(b.mint)}
                        </div>
                      </td>
                      <td className="mono num">
                        {b.balanceUi.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                      </td>
                      <td className="mono num">{formatUsd(b.priceUsd)}</td>
                      <td className="mono num">{formatCompactUsd(b.valueUsd)}</td>
                      <td className={`mono num ${pctTone}`}>
                        {formatPct(b.h24PriceChangePercentage, true)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent DEX Trades Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recent DEX trades ({recentTrades.length})</h2>
            <p className="caption" style={{ margin: "2px 0 0" }}>
              Latest onchain swap activity with anomaly detection flags
            </p>
          </div>
        </div>

        {recentTrades.length === 0 ? (
          <div className="empty-state">No recent DEX trades found in window.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Side</th>
                  <th>Token</th>
                  <th className="num">Volume (USD)</th>
                  <th>DEX</th>
                  <th>Status</th>
                  <th>Tx</th>
                  <th className="num">Time</th>
                </tr>
              </thead>
              <tbody>
                {recentTrades.map((t, idx) => (
                  <tr key={`${t.txHash}-${idx}`}>
                    <td>
                      {t.kind === "buy" || t.kind === "sell" ? (
                        <DirectionBadge direction={t.kind} />
                      ) : (
                        <Pill tone="neutral">Swap</Pill>
                      )}
                    </td>
                    <td>
                      {t.tokenMint ? (
                        <Link
                          href={`/token?mint=${encodeURIComponent(t.tokenMint)}`}
                          className={t.tokenSymbol ? undefined : "mono"}
                          style={t.tokenSymbol ? { fontWeight: 600 } : undefined}
                        >
                          {t.tokenSymbol ?? shortAddress(t.tokenMint, 4, 4)}
                        </Link>
                      ) : (
                        <span className="text-muted">{t.tokenSymbol ?? "—"}</span>
                      )}
                    </td>
                    <td className="mono num">{formatCompactUsd(t.volumeInUsd)}</td>
                    <td className="mono text-muted">
                      {t.poolDex ?? "solana-dex"}
                    </td>
                    <td>
                      {t.isAnomalous ? (
                        <Pill tone="bad">Anomalous</Pill>
                      ) : (
                        <Pill tone="good">Clean</Pill>
                      )}
                    </td>
                    <td>
                      <a
                        href={solscanTxUrl(t.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mono text-cyan"
                      >
                        {shortAddress(t.txHash)} ↗
                      </a>
                    </td>
                    <td className="mono num text-muted">
                      {formatRelativeTime(t.blockTimestamp)}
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

export default function WalletPage() {
  return (
    <Suspense fallback={<div className="card skeleton">Loading wallet profile...</div>}>
      <WalletProfileClient />
    </Suspense>
  );
}
