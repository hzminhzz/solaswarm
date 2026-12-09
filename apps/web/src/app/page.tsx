"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ConvictionDot,
  CopyGuardBadge,
  DirectionBadge,
  EpistemicVerdictBadge,
  OriginBadge,
  PhaseBadge,
  TierBadge,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchOverview,
  formatBps,
  formatCompactUsd,
  formatDurationSec,
  formatPct,
  formatProfitFactor,
  formatRelativeTime,
  formatSignedUsd,
  formatUsd,
  shortAddress,
  solscanTxUrl,
} from "@/lib/api";
import type { OverviewResponse } from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function regimeTone(regime: OverviewResponse["pulse"]["regime"]): { text: string; dot: string } {
  if (regime === "RISK-ON") return { text: "text-long", dot: "status-dot-good" };
  if (regime === "CHOPPY") return { text: "text-amber", dot: "status-dot-warn" };
  return { text: "text-short", dot: "status-dot-bad" };
}

export default function OverviewPage() {
  const router = useRouter();
  const { snapshotSeq } = useFreshness();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchAddress, setSearchAddress] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await fetchOverview();
      setData(overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, snapshotSeq]);

  const handleDiagnoseSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = searchAddress.trim();
    if (!BASE58_RE.test(trimmed)) {
      setSearchError("Enter a valid Solana base58 wallet address (32-44 characters).");
      return;
    }
    setSearchError(null);
    router.push(`/diagnose?address=${encodeURIComponent(trimmed)}`);
  };

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 180 }} />
        <div className="card skeleton" style={{ height: 120 }} />
        <div className="grid-2">
          <div className="card skeleton" style={{ height: 280 }} />
          <div className="card skeleton" style={{ height: 280 }} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Overview unavailable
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

  if (!data) {
    return null;
  }

  const { pulse, funnel, activeSwarms, topWallets, proofWallSummary, recentTape, diagnosticPresets } =
    data;
  const fg = proofWallSummary.formalGuarantee;
  const regime = regimeTone(pulse.regime);
  const buyShareClamped = Math.max(0, Math.min(100, pulse.buySharePct));
  const sellShareClamped = Math.max(0, 100 - buyShareClamped);
  const solChangeTone =
    pulse.sol24hChangePct === null
      ? "text-muted"
      : pulse.sol24hChangePct >= 0
        ? "text-long"
        : "text-short";

  const funnelStages = [
    {
      label: "Scanned wallets",
      value: funnel.scanned,
      sub: "Top Solana DEX traders",
      tone: "",
    },
    {
      label: "Bots & MMs removed",
      value: funnel.botsRejected,
      sub: "Wintermute, atomic arb & HFT",
      tone: "text-short",
    },
    {
      label: "Negative PnL & low sample",
      value: funnel.negativePnlRejected + funnel.insufficientSampleRejected,
      sub: `${funnel.negativePnlRejected} negative PnL · ${funnel.insufficientSampleRejected} low sample`,
      tone: "text-amber",
    },
    {
      label: "Sybil collapsed",
      value: funnel.sybilCollapsed,
      sub: "Depth-2 funder lineage deduped",
      tone: "text-amber",
    },
    {
      label: "Proven Tier A/B",
      value: funnel.provenTotal,
      sub: `Tier A ${funnel.provenTierA} · Tier B ${funnel.provenTierB}`,
      tone: "text-long",
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header: purpose, live market pulse, smart-money flow balance, wallet diagnostic */}
      <section className="card" style={{ gap: 18 }}>
        <div className="hero-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            <h1 className="hero-title">Follow proven Solana smart money, not bots</h1>
            <p className="hero-sub">
              Wallets ranked by realized PnL, Sybil clusters collapsed, every token checked by
              CopyGuard, and every confirmed call written to an append-only Proof Wall.
            </p>
            <div className="meta-strip telemetry-strip">
              <span className={regime.text}>
                <span className={`status-dot ${regime.dot}`} aria-hidden="true" />
                {pulse.regime}
              </span>
              <span>
                Conviction
                <ConvictionDot level={pulse.conviction} />
                <span style={{ color: "var(--ink)" }}>{pulse.conviction}/5</span>
              </span>
              <span>
                SOL
                <span style={{ color: "var(--ink)" }}>
                  {pulse.solPriceUsd !== null ? formatUsd(pulse.solPriceUsd) : "—"}
                </span>
                {pulse.sol24hChangePct !== null ? (
                  <span className={solChangeTone}>
                    {pulse.sol24hChangePct >= 0 ? "+" : ""}
                    {pulse.sol24hChangePct.toFixed(2)}%
                  </span>
                ) : null}
              </span>
            </div>
          </div>

          <div className="flow-balance" aria-label="Smart-money flow balance">
            <div className="flow-balance-row">
              <span>
                <span className="text-long flow-balance-big">{pulse.activeAccumulationSwarms}</span>{" "}
                accumulation swarms
              </span>
              <span style={{ textAlign: "right" }}>
                distribution swarms{" "}
                <span className="text-short flow-balance-big">{pulse.activeDistributionSwarms}</span>
              </span>
            </div>
            <div
              className="flow-bar"
              role="img"
              aria-label={`Smart buy flow ${buyShareClamped.toFixed(1)}%, sell flow ${sellShareClamped.toFixed(1)}%`}
            >
              <div className="flow-bar-buy" style={{ width: `${buyShareClamped}%` }} />
            </div>
            <div className="flow-balance-row">
              <span className="text-long">Buy flow {buyShareClamped.toFixed(1)}%</span>
              <span className="text-short">Sell flow {sellShareClamped.toFixed(1)}%</span>
            </div>
          </div>
        </div>

        <hr className="hero-divider" />

        {/* Quick wallet diagnostic + real human presets */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <form onSubmit={handleDiagnoseSubmit} className="diag-form">
            <input
              type="text"
              className="input mono"
              value={searchAddress}
              onChange={(e) => {
                setSearchAddress(e.target.value);
                if (searchError) setSearchError(null);
              }}
              placeholder="Paste any Solana wallet to check PnL edge, skew leaks and bot signals"
              aria-label="Solana wallet address for diagnostic"
              style={{ flex: "1 1 320px", height: 38 }}
            />
            <button type="submit" className="btn btn-primary" style={{ height: 38 }}>
              Diagnose wallet →
            </button>
          </form>
          {searchError ? (
            <div className="text-short" style={{ fontSize: "var(--text-sm)" }}>
              {searchError}
            </div>
          ) : null}
          {diagnosticPresets.length > 0 ? (
            <div className="preset-row">
              <span className="control-label">Try a proven wallet</span>
              {diagnosticPresets.map((preset) => (
                <Link
                  key={preset.address}
                  href={`/diagnose?address=${encodeURIComponent(preset.address)}`}
                  className="preset-link"
                  title={preset.note}
                >
                  <span className="mono">Tier {preset.tier}</span>
                  <span style={{ color: "var(--ink)" }}>{preset.label}</span>
                  <span
                    className={`mono num ${preset.realizedPnlUsd >= 0 ? "text-long" : "text-short"}`}
                  >
                    {formatSignedUsd(preset.realizedPnlUsd)}
                  </span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* Universe funnel */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">How bots and losing wallets get filtered out</h2>
            <p className="card-subtitle">
              Market-maker bots like Wintermute and high-win-rate, negative-PnL traps are rejected
              before any swarm can open.
            </p>
          </div>
          <Link href="/leaderboard" className="text-link">
            Inspect rejection receipts →
          </Link>
        </div>
        <div className="stat-strip">
          {funnelStages.map((stage) => (
            <div key={stage.label} className="stat-cell">
              <div className="kpi-label">{stage.label}</div>
              <div className={`stat-value stat-value-xl ${stage.tone}`}>{stage.value}</div>
              <div className="kpi-sub">{stage.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Core intelligence grid */}
      <section className="grid-2">
        {/* Active & confirmed swarms */}
        <div className="card" style={{ gap: 12 }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Active &amp; confirmed swarms</h2>
              <p className="card-subtitle">
                Confirmed only when 3 independent clusters agree within 4h and the token clears
                Jupiter impact and Token-2022 checks
              </p>
            </div>
            <Link href="/swarms" className="text-link">
              All swarms →
            </Link>
          </div>

          {activeSwarms.length === 0 ? (
            <div className="empty-state">No active swarm formations in the current window.</div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>State</th>
                    <th>Quorum</th>
                    <th className="num">Impact</th>
                    <th>CopyGuard</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSwarms.slice(0, 6).map((swarm) => {
                    const quorumPct = Math.min(
                      100,
                      Math.round(
                        (swarm.independentClusters / Math.max(1, swarm.requiredClusters)) * 100,
                      ),
                    );
                    return (
                      <tr key={swarm.formationKey}>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <Link
                              href={`/token?mint=${encodeURIComponent(swarm.tokenMint)}`}
                              style={{ fontWeight: 600 }}
                            >
                              {swarm.symbol}
                            </Link>
                            <OriginBadge origin={swarm.origin} />
                          </div>
                          <div className="mono caption">{shortAddress(swarm.tokenMint)}</div>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            <PhaseBadge phase={swarm.phase} />
                            <DirectionBadge direction={swarm.direction} />
                          </div>
                        </td>
                        <td style={{ minWidth: 110 }}>
                          <div className="mono num">
                            {swarm.independentClusters}/{swarm.requiredClusters} clusters
                          </div>
                          <div className="progress-bar" style={{ marginTop: 4, height: 4 }}>
                            <div className="progress-fill" style={{ width: `${quorumPct}%` }} />
                          </div>
                        </td>
                        <td className="mono num">
                          {formatBps(swarm.roundTripImpactBps)}
                          <div className="caption">{formatCompactUsd(swarm.poolReserveUsd)} liq</div>
                        </td>
                        <td>
                          <CopyGuardBadge verdict={swarm.copyGuardVerdict} />
                        </td>
                        <td className="num">
                          <TradeTrigger
                            tokenMint={swarm.tokenMint}
                            symbol={swarm.symbol}
                            priceUsd={swarm.currentPriceUsd}
                            label={
                              swarm.copyGuardVerdict === "BLOCKED" ||
                              swarm.copyGuardVerdict === "UNMEASURED"
                                ? "Inspect"
                                : "Buy"
                            }
                            variant="inline"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Top proven Solana wallets */}
        <div className="card" style={{ gap: 12 }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Top active verified Solana wallets</h2>
              <p className="card-subtitle">
                Human wallets clearing 14d currency, ≥65% ledger coverage &amp; RPC held-bag MTM
              </p>
            </div>
            <Link href="/leaderboard" className="text-link">
              Full leaderboard →
            </Link>
          </div>

          {topWallets.length === 0 ? (
            <div className="empty-state" style={{ gap: 8 }}>
              <div style={{ fontWeight: 600, color: "var(--ink)" }}>
                0 wallets currently clear every ACTIVE_VERIFIED gate
              </div>
              <p className="text-muted" style={{ margin: 0, maxWidth: 460 }}>
                Cold-start epistemic honesty: transfer-blind or stale wallets stay in{" "}
                <span className="mono">PARTIAL_OFF_DEX</span> or{" "}
                <span className="mono">UNMEASURED</span> until they clear active 14d + RPC-verified
                held-bag MTM checks.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                <Link href="/leaderboard" className="btn btn-ghost">
                  Inspect all verdicts →
                </Link>
                <Link href="/research" className="btn btn-ghost">
                  3d Crucible →
                </Link>
              </div>
            </div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Wallet</th>
                    <th>Verdict / Tier</th>
                    <th className="num">Realized PnL</th>
                    <th className="num">PF / WR</th>
                    <th className="num">Hold</th>
                  </tr>
                </thead>
                <tbody>
                  {topWallets.slice(0, 6).map((w) => (
                    <tr key={w.walletAddress}>
                      <td>
                        <WalletTrigger address={w.walletAddress} />
                        {w.label ? <div className="caption">{w.label}</div> : null}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <EpistemicVerdictBadge verdict={w.epistemicVerdict} />
                          <TierBadge tier={w.tier} />
                          <OriginBadge origin={w.origin} />
                        </div>
                      </td>
                      <td
                        className={`mono num ${w.realizedPnlUsd >= 0 ? "text-long" : "text-short"}`}
                        style={{ fontWeight: 600 }}
                      >
                        {formatSignedUsd(w.realizedPnlUsd)}
                      </td>
                      <td className="mono num">
                        <div>{formatProfitFactor(w.profitFactor)}</div>
                        <div className="caption">WR {formatPct(w.winRate * 100)}</div>
                      </td>
                      <td className="mono num text-muted">
                        {formatDurationSec(w.measuredHoldSec ?? w.avgHoldSec)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Proof Wall snapshot */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Every confirmed call stays on the record</h2>
            <p className="card-subtitle">
              Calls are committed through{" "}
              <span className="mono text-cyan">{fg.engine}</span> state-machine guards and{" "}
              <span className="mono">Neon Postgres 18 BEFORE DELETE / BEFORE UPDATE</span> triggers,
              so no result can be edited after the fact.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Link href="/research" className="btn" style={{ height: 32 }}>
              Research &amp; 3d Crucible →
            </Link>
            <Link href="/proof-wall" className="btn btn-primary" style={{ height: 32 }}>
              Open Proof Wall →
            </Link>
          </div>
        </div>
        <div className="stat-strip">
          <div className="stat-cell">
            <div className="kpi-label">Dafny proof obligations</div>
            <div className="stat-value stat-value-xl text-long">
              {fg.dafnyObligationsProved}/{fg.dafnyObligationsProved}
            </div>
            <div className="kpi-sub">All obligations proved</div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Mutants killed</div>
            <div className="stat-value stat-value-xl text-cyan">{fg.mutantsKilledPct}%</div>
            <div className="kpi-sub">
              Write-once Postgres triggers {fg.writeOnceSqlTriggers ? "active" : "off"}
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Live committed calls</div>
            <div className="stat-value stat-value-xl">{proofWallSummary.totalEntries}</div>
            <div className="kpi-sub">
              {proofWallSummary.totalEntries === 0 && (proofWallSummary.seedCount ?? 0) > 0
                ? `${proofWallSummary.seedCount} seed fixtures quarantined`
                : `${proofWallSummary.activeCount} active · ${proofWallSummary.resolvedCount} resolved`}
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Realized hit rate</div>
            <div className="stat-value stat-value-xl">
              {proofWallSummary.resolvedCount > 0 && proofWallSummary.hitRate !== null
                ? formatPct(proofWallSummary.hitRate * 100)
                : "—"}
            </div>
            <div className="kpi-sub">
              Median return:{" "}
              {proofWallSummary.medianReturnBps !== null
                ? formatBps(proofWallSummary.medianReturnBps, true)
                : "—"}
            </div>
          </div>
        </div>
      </section>

      {/* Two-way smart-money tape */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recent smart-money buys and sells</h2>
            <p className="card-subtitle">
              Accumulation buys and distribution sells from tracked Solana wallets
            </p>
          </div>
          <div className="meta-strip">
            <span className="mono num">{recentTape.length} fills</span>
            <Link href="/tape" className="text-link">
              Open full tape →
            </Link>
          </div>
        </div>

        {recentTape.length === 0 ? (
          <div className="empty-state">No recent smart-money DEX fills recorded.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Side</th>
                  <th>Token</th>
                  <th>Wallet</th>
                  <th className="num">Volume (USD)</th>
                  <th>DEX</th>
                  <th>Tx</th>
                  <th className="num">Time</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentTape.slice(0, 20).map((trade) => (
                  <tr key={trade.id}>
                    <td>
                      <DirectionBadge direction={trade.kind} />
                    </td>
                    <td>
                      <Link
                        href={`/token?mint=${encodeURIComponent(trade.tokenMint)}`}
                        style={{ fontWeight: 600 }}
                      >
                        {trade.tokenSymbol}
                      </Link>
                    </td>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <WalletTrigger address={trade.walletAddress} />
                        <EpistemicVerdictBadge verdict={trade.walletEpistemicVerdict} />
                        {trade.walletTier ? <TierBadge tier={trade.walletTier} /> : null}
                      </div>
                    </td>
                    <td
                      className={`mono num ${trade.kind === "buy" ? "text-long" : "text-short"}`}
                      style={{ fontWeight: 600 }}
                    >
                      {formatCompactUsd(trade.volumeInUsd)}
                    </td>
                    <td className="text-muted mono">{trade.poolDex ?? "solana-dex"}</td>
                    <td>
                      <a
                        href={solscanTxUrl(trade.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mono text-cyan"
                      >
                        {shortAddress(trade.txHash)} ↗
                      </a>
                    </td>
                    <td className="mono num text-muted">{formatRelativeTime(trade.blockTimestamp)}</td>
                    <td className="num">
                      <TradeTrigger
                        tokenMint={trade.tokenMint}
                        symbol={trade.tokenSymbol}
                        priceUsd={trade.priceUsd}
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
