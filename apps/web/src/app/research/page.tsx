"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Pill, type PillTone } from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchResearchCrucible,
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatRelativeTime,
  shortAddress,
} from "@/lib/api";
import type {
  CohortCrucibleSummary,
  PitCrucibleObservationRow,
  PitCrucibleResponse,
} from "@/lib/types";

interface QuoteTrapWitness {
  readonly symbol: string;
  readonly mint: string;
  readonly category: string;
  readonly observedQuote: string;
  readonly reserveUsd: number | null;
  readonly riskFinding: string;
  readonly tone: PillTone;
}

interface SplitPricingWitness {
  readonly symbol: string;
  readonly name: string;
  readonly mint: string;
  readonly multiplier: number;
  readonly naiveErrorPct: number;
  readonly reserveUsd: number | null;
}

const QUOTE_TRAP_WITNESSES: ReadonlyArray<QuoteTrapWitness> = [
  {
    symbol: "NVDA (Securitize)",
    mint: "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3",
    category: "KYC-Locked Equity",
    observedQuote: "0 bps",
    reserveUsd: null,
    riskFinding:
      "Aggregator quotes near-zero spread, yet standard wallets receive frozen accounts and revert on-chain.",
    tone: "bad",
  },
  {
    symbol: "MASK",
    mint: "HuAXPyDWDaMYFKuwQHpqL1oPnj93zdzWmtvFGzCeCUa7",
    category: "High Transfer Fee",
    observedQuote: "907 bps RT",
    reserveUsd: 311_502,
    riskFinding:
      "Active 3.0% on-chain transfer tax applies automatically on every swap while still routing freely.",
    tone: "bad",
  },
  {
    symbol: "ZCAT",
    mint: "HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR",
    category: "High Transfer Fee",
    observedQuote: "827 bps RT",
    reserveUsd: 258_618,
    riskFinding:
      "Active 3.0% transfer fee compounds both entry and exit slippage beyond quoted spread.",
    tone: "bad",
  },
  {
    symbol: "SHDW",
    mint: "SHDWyBxihqiCj6YekG2GUr7wqKLeLAMK1gHZck9pL6y",
    category: "Thin Liquidity Cliff",
    observedQuote: "245 bps → 923 bps",
    reserveUsd: 7_561,
    riskFinding:
      "Small quotes look passable, then round-trip slippage spikes nearly 4× at real position size.",
    tone: "warn",
  },
  {
    symbol: "NVDAx",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    category: "Regulated Equity",
    observedQuote: "23 bps RT",
    reserveUsd: 2_301_938,
    riskFinding:
      "Deep 24/7 on-chain liquidity; issuer compliance controls and live split multiplier are disclosed pre-trade.",
    tone: "good",
  },
];

const SPLIT_PRICING_WITNESSES: ReadonlyArray<SplitPricingWitness> = [
  {
    symbol: "ANTHROPIC",
    name: "Anthropic PreStocks",
    mint: "Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw",
    multiplier: 10.0,
    naiveErrorPct: -90.0,
    reserveUsd: 780_841,
  },
  {
    symbol: "SNDK",
    name: "Sandisk Tokenized",
    mint: "SNDKbwMUQvZhnLnxLduradgLHG5KrPuKwpnrkkGRhfH",
    multiplier: 8.0,
    naiveErrorPct: -87.5,
    reserveUsd: 68_511,
  },
  {
    symbol: "SPACEX",
    name: "SpaceX PreStocks",
    mint: "PreANxuXjsy2pvisWWMNB6YaJNzr7681wJJr2rHsfTh",
    multiplier: 5.0,
    naiveErrorPct: -80.0,
    reserveUsd: 101_224,
  },
  {
    symbol: "OPNW",
    name: "OpenWorld Tokenized",
    mint: "oPNWKYTYJyEs2RbpjUXfCTxrNtiTjTcz3ipvUvBBAH2",
    multiplier: 0.1,
    naiveErrorPct: 900.0,
    reserveUsd: 45_661,
  },
  {
    symbol: "OPENAI",
    name: "OpenAI PreStocks",
    mint: "PreweJYECqtQwBtpxHL171nL2K6umo692gTm7Q3rpgF",
    multiplier: 1.4861,
    naiveErrorPct: -32.71,
    reserveUsd: 820_816,
  },
  {
    symbol: "SPYx",
    name: "S&P 500 xStock",
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    multiplier: 1.0075,
    naiveErrorPct: -0.74,
    reserveUsd: 2_748_603,
  },
];

function horizonStatusMeta(
  status: PitCrucibleObservationRow["h15mStatus"],
  bps: number | null,
): { readonly label: string; readonly toneClass: string } {
  if (status === "HQuoted") {
    return {
      label: bps !== null ? formatBps(bps, true) : "Quoted",
      toneClass: bps === null ? "text-muted" : bps >= 0 ? "text-long" : "text-short",
    };
  }
  if (status === "HUnroutable") {
    return { label: "No route", toneClass: "text-short" };
  }
  if (status === "HMissed") {
    return { label: "Missed", toneClass: "text-amber" };
  }
  return { label: "Pending", toneClass: "text-muted" };
}

function signedBpsTone(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) {
    return "text-muted";
  }
  return bps >= 0 ? "text-long" : "text-short";
}

function cohortBadgeLabel(verdict: PitCrucibleObservationRow["epistemicVerdict"]): {
  readonly label: string;
  readonly tone: PillTone;
} {
  if (verdict === "ACTIVE_VERIFIED") {
    return { label: "On-Chain Verified", tone: "good" };
  }
  return { label: "Off-Exchange Funded", tone: "cyan" };
}

function CohortAuditCard({
  title,
  badgeLabel,
  badgeTone,
  subtitle,
  cohort,
}: {
  title: string;
  badgeLabel: string;
  badgeTone: PillTone;
  subtitle: string;
  cohort: CohortCrucibleSummary;
}) {
  return (
    <div className="card" style={{ gap: 12 }}>
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h3 className="card-title">{title}</h3>
            <Pill tone={badgeTone}>{badgeLabel}</Pill>
          </div>
          <p className="caption" style={{ margin: 0 }}>
            {subtitle}
          </p>
        </div>
        <span className="mono caption">
          {cohort.completeCount}/{cohort.count} settled
          {cohort.unroutableCount > 0 ? ` · ${cohort.unroutableCount} unroutable` : ""}
        </span>
      </div>

      <div className="stat-strip">
        <div className="stat-cell">
          <div className="kpi-label">Entry cost</div>
          <div className="stat-value mono num">
            {cohort.medianT0RtImpactBps !== null ? formatBps(cohort.medianT0RtImpactBps) : "—"}
          </div>
          <div className="kpi-sub">Median quote impact</div>
        </div>
        <div className="stat-cell">
          <div className="kpi-label">15m net</div>
          <div className={`stat-value mono num ${signedBpsTone(cohort.median15mNetBps)}`}>
            {cohort.median15mNetBps !== null ? formatBps(cohort.median15mNetBps, true) : "—"}
          </div>
          <div className="kpi-sub">Median after impact</div>
        </div>
        <div className="stat-cell">
          <div className="kpi-label">4h net</div>
          <div className={`stat-value mono num ${signedBpsTone(cohort.median4hNetBps)}`}>
            {cohort.median4hNetBps !== null ? formatBps(cohort.median4hNetBps, true) : "—"}
          </div>
          <div className="kpi-sub">Median after impact</div>
        </div>
        <div className="stat-cell">
          <div className="kpi-label">24h net</div>
          <div className={`stat-value mono num ${signedBpsTone(cohort.median24hNetBps)}`}>
            {cohort.median24hNetBps !== null ? formatBps(cohort.median24hNetBps, true) : "—"}
          </div>
          <div className="kpi-sub">Median after impact</div>
        </div>
      </div>
    </div>
  );
}

export default function ResearchPage() {
  const [crucible, setCrucible] = useState<PitCrucibleResponse | null>(null);
  const [crucibleLoading, setCrucibleLoading] = useState(true);
  const [crucibleError, setCrucibleError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setCrucibleLoading(true);
    setCrucibleError(null);
    try {
      const res = await fetchResearchCrucible();
      setCrucible(res);
    } catch (err) {
      setCrucibleError(
        err instanceof Error ? err.message : "Failed to load live forward audit.",
      );
    } finally {
      setCrucibleLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Editorial Masthead */}
      <section className="card" style={{ gap: 16 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 520px" }}>
            <h1 className="hero-title">SolaSwarm Research</h1>
            <p className="hero-sub">
              Empirical notes on Solana execution risk, tokenized stock pricing, and live on-chain
              trader performance. We publish what holds up — and what fails — while keeping
              proprietary scoring weights and calibration thresholds internal.
            </p>
          </div>
          <Link href="/token" className="btn btn-primary">
            Open Trade Terminal →
          </Link>
        </div>

        <div className="stat-strip">
          <div className="stat-cell">
            <div className="kpi-label">Mainnet assets audited</div>
            <div className="stat-value stat-value-xl">605</div>
            <div className="kpi-sub">Active Solana spot &amp; tokenized equities</div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Restricted mints still quoted</div>
            <div className="stat-value stat-value-xl text-short">31 of 32</div>
            <div className="kpi-sub">Routing alone does not verify execution safety</div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Live forward-tracked trades</div>
            <div className="stat-value stat-value-xl text-cyan">
              {crucible ? crucible.summary.totalObservations : "—"}
            </div>
            <div className="kpi-sub">
              {crucible
                ? `${crucible.summary.openCount} open · ${crucible.summary.completeCount} settled · write-once`
                : "Write-once forward ledger"}
            </div>
          </div>
        </div>
      </section>

      {/* Dispatch 1: Why a Tight DEX Quote Doesn't Mean a Token Is Safe to Swap */}
      <section className="card" style={{ gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 className="title-lg">
                Why a tight DEX quote doesn&apos;t mean a token is safe to swap
              </h2>
              <Pill tone="bad">Empirical Finding</Pill>
            </div>
            <p className="hero-sub" style={{ maxWidth: "74ch" }}>
              Across 605 live Solana tokens, aggregator routing alone failed to separate executable
              markets from on-chain traps. Thirty-one of 32 restricted mints still returned live
              swap quotes — including KYC-locked tokenized stocks quoting near-zero spread while
              reverting on-chain for standard wallets, active transfer fees above 2.5%, and thin
              pools whose slippage spikes sharply at real position size.
            </p>
          </div>
        </div>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Asset</th>
                <th>Category</th>
                <th className="num">Quoted Impact</th>
                <th className="num">Liquidity</th>
                <th>Observed On-Chain Risk</th>
                <th className="num">Terminal</th>
              </tr>
            </thead>
            <tbody>
              {QUOTE_TRAP_WITNESSES.map((row) => (
                <tr key={row.mint}>
                  <td>
                    <Link
                      href={`/token?mint=${encodeURIComponent(row.mint)}`}
                      style={{ fontWeight: 600 }}
                    >
                      {row.symbol}
                    </Link>
                    <div className="mono caption">{shortAddress(row.mint, 6, 4)}</div>
                  </td>
                  <td>
                    <Pill tone={row.tone}>{row.category}</Pill>
                  </td>
                  <td className="mono num" style={{ fontWeight: 600 }}>
                    {row.observedQuote}
                  </td>
                  <td className="mono num">{formatCompactUsd(row.reserveUsd)}</td>
                  <td className="text-muted" style={{ minWidth: 260, lineHeight: 1.45 }}>
                    {row.riskFinding}
                  </td>
                  <td className="num">
                    <Link
                      href={`/token?mint=${encodeURIComponent(row.mint)}`}
                      className="text-link"
                    >
                      Inspect →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dispatch 2: The Hidden Pricing Error in Tokenized Stocks */}
      <section className="card" style={{ gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 className="title-lg">The silent pricing bug in tokenized stocks</h2>
              <Pill tone="cyan">Empirical Finding</Pill>
            </div>
            <p className="hero-sub" style={{ maxWidth: "74ch" }}>
              Many tokenized equities and pre-IPO assets on Solana apply on-chain stock-split and
              dividend multipliers. Wallets, bots, and dashboards that read raw token units misstate
              real holdings and quote sizes by 2× to 10× — silently distorting entries, exits, and
              reported PnL.
            </p>
          </div>
        </div>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Asset</th>
                <th className="num">Active Multiplier</th>
                <th className="num">Naive Display Error</th>
                <th className="num">Liquidity</th>
                <th className="num">Terminal</th>
              </tr>
            </thead>
            <tbody>
              {SPLIT_PRICING_WITNESSES.map((row) => (
                <tr key={row.mint}>
                  <td>
                    <Link
                      href={`/token?mint=${encodeURIComponent(row.mint)}`}
                      style={{ fontWeight: 600 }}
                    >
                      {row.symbol}
                    </Link>
                    <div className="caption">{row.name}</div>
                  </td>
                  <td className="mono num text-cyan" style={{ fontWeight: 700 }}>
                    {formatMultiplier(row.multiplier)}
                  </td>
                  <td
                    className={`mono num ${
                      Math.abs(row.naiveErrorPct) >= 5 ? "text-short" : "text-amber"
                    }`}
                    style={{ fontWeight: 600 }}
                  >
                    {row.naiveErrorPct > 0 ? "+" : ""}
                    {row.naiveErrorPct.toFixed(2)}%
                  </td>
                  <td className="mono num">{formatCompactUsd(row.reserveUsd)}</td>
                  <td className="num">
                    <Link
                      href={`/token?mint=${encodeURIComponent(row.mint)}`}
                      className="text-link"
                    >
                      Trade →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dispatch 3: Live Forward Audit */}
      <section className="card" style={{ gap: 16 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: "1 1 520px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 className="title-lg">
                Live forward audit: do profitable wallets beat Solana execution costs?
              </h2>
              <Pill tone="good">Live Audit</Pill>
            </div>
            <p className="hero-sub" style={{ maxWidth: "74ch" }}>
              Historical wallet leaderboards hide survivorship bias, off-exchange deposits, and real
              swap friction. Rather than cherry-picking past winners, SolaSwarm records live entries
              forward-only at detection time against real executable quotes and seals outcomes
              immutably at 15m, 4h, and 24h — wins and losses alike.
            </p>
          </div>

          <button
            type="button"
            className="btn"
            disabled={crucibleLoading}
            onClick={() => void loadAudit()}
          >
            {crucibleLoading ? "Syncing…" : "Refresh"}
          </button>
        </div>

        {crucibleLoading && !crucible ? (
          <div className="grid-2">
            <div className="card skeleton" style={{ height: 150 }} />
            <div className="card skeleton" style={{ height: 150 }} />
          </div>
        ) : crucibleError && !crucible ? (
          <div className="alert-callout alert-callout-bad">
            <div style={{ fontWeight: 600 }} className="text-short">
              Live forward audit unavailable
            </div>
            <div className="text-muted">{crucibleError}</div>
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void loadAudit()}
              >
                Retry
              </button>
            </div>
          </div>
        ) : crucible ? (
          <>
            {crucibleError ? (
              <div className="alert-callout alert-callout-warn" role="alert">
                <div style={{ fontWeight: 600 }} className="text-amber">
                  Refresh failed — showing last loaded snapshot
                </div>
                <div className="text-muted" style={{ fontSize: "var(--text-sm)" }}>
                  {crucibleError}
                </div>
              </div>
            ) : null}

            <div className="grid-2">
              <CohortAuditCard
                title="On-Chain Verified"
                badgeLabel="Primary Cohort"
                badgeTone="good"
                subtitle="Wallets with clean, observable on-chain history and active recent trading."
                cohort={crucible.summary.activeVerified}
              />
              <CohortAuditCard
                title="Off-Exchange Funded"
                badgeLabel="Control Group"
                badgeTone="cyan"
                subtitle="Wallets with substantial off-DEX transfers tracked alongside as a control."
                cohort={crucible.summary.partialOffDex}
              />
            </div>

            {crucible.summary.totalObservations === 0 || crucible.observations.length === 0 ? (
              <div className="alert-callout" style={{ gap: 6 }}>
                <div style={{ fontWeight: 600 }}>
                  Live forward collection active — awaiting first settled observations
                </div>
                <p className="text-muted" style={{ margin: 0, fontSize: "var(--text-sm)" }}>
                  Observations are recorded forward-only at detection time against live executable
                  quotes and sealed at 15m, 4h, and 24h with zero retroactive backfilling.
                </p>
              </div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Wallet &amp; Cohort</th>
                      <th>Asset</th>
                      <th>Status</th>
                      <th className="num">Entry cost</th>
                      <th className="num">15m net</th>
                      <th className="num">4h net</th>
                      <th className="num">24h net</th>
                      <th className="num">Logged</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crucible.observations.map((obs) => {
                      const m15 = horizonStatusMeta(obs.h15mStatus, obs.h15mNetReturnBps);
                      const m4h = horizonStatusMeta(obs.h4hStatus, obs.h4hNetReturnBps);
                      const m24 = horizonStatusMeta(obs.h24hStatus, obs.h24hNetReturnBps);
                      const badge = cohortBadgeLabel(obs.epistemicVerdict);
                      return (
                        <tr key={obs.observationId}>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <WalletTrigger address={obs.walletAddress} />
                              <Pill tone={badge.tone}>{badge.label}</Pill>
                            </div>
                          </td>
                          <td>
                            <Link
                              href={`/token?mint=${encodeURIComponent(obs.tokenMint)}`}
                              style={{ fontWeight: 600 }}
                            >
                              {obs.tokenSymbol}
                            </Link>
                            <div className="mono caption">{shortAddress(obs.tokenMint)}</div>
                          </td>
                          <td>
                            <Pill tone={obs.phase === "Complete" ? "good" : "neutral"}>
                              {obs.phase === "Complete" ? "Settled" : "Open"}
                            </Pill>
                          </td>
                          <td className="mono num">{formatBps(obs.t0RtImpactBps)}</td>
                          <td className={`mono num ${m15.toneClass}`} style={{ fontWeight: 600 }}>
                            {m15.label}
                          </td>
                          <td className={`mono num ${m4h.toneClass}`} style={{ fontWeight: 600 }}>
                            {m4h.label}
                          </td>
                          <td className={`mono num ${m24.toneClass}`} style={{ fontWeight: 600 }}>
                            {m24.label}
                          </td>
                          <td className="mono num text-muted">
                            {formatRelativeTime(obs.t0RecordedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* Compact Methodology & Proprietary Boundary */}
      <section className="card" style={{ gap: 12 }}>
        <h2 className="card-title">How we verify</h2>
        <div className="grid-3">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontWeight: 600, color: "var(--ink)" }}>Write-once integrity</div>
            <p className="caption" style={{ margin: 0, lineHeight: 1.55 }}>
              Every forward observation is timestamp-locked at detection against live swap quotes
              and cannot be edited, deleted, or backdated after the fact.
            </p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontWeight: 600, color: "var(--ink)" }}>Formally verified safety</div>
            <p className="caption" style={{ margin: 0, lineHeight: 1.55 }}>
              Pre-trade execution safety rules are mathematically verified before deployment and
              enforced automatically prior to transaction signing.
            </p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontWeight: 600, color: "var(--ink)" }}>Internal calibration</div>
            <p className="caption" style={{ margin: 0, lineHeight: 1.55 }}>
              Exact wallet scoring weights, cohort eligibility cutoffs, and liquidity cliff
              parameters are calibrated internally to prevent gaming and preserve signal integrity.
            </p>
          </div>
        </div>
      </section>

      <ProvenanceFooter provenance={crucible?.provenance} />
    </div>
  );
}
