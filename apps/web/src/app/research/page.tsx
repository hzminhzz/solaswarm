"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EpistemicVerdictBadge, Pill, type PillTone } from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { WalletTrigger } from "@/components/WalletTrigger";
import researchNote3 from "@/data/research-note-3.json";
import {
  fetchResearchCrucible,
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatRelativeTime,
  shortAddress,
  solscanTokenUrl,
} from "@/lib/api";
import type {
  CohortCrucibleSummary,
  PitCrucibleObservationRow,
  PitCrucibleResponse,
} from "@/lib/types";

type WitnessTab = "all" | "scaled" | "routable" | "depth" | "bluechips";

function hypothesisTone(status: string): PillTone {
  switch (status) {
    case "KILLED_RECALIBRATED":
      return "bad";
    case "RECALIBRATED":
      return "warn";
    case "CONFIRMED_WITH_GUARD":
      return "cyan";
    case "CONFIRMED":
    default:
      return "good";
  }
}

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
    return { label: "Unroutable", toneClass: "text-short" };
  }
  if (status === "HMissed") {
    return { label: "Missed", toneClass: "text-amber" };
  }
  return { label: "Pending", toneClass: "text-muted" };
}

function groupBadge(group: string): { readonly label: string; readonly tone: PillTone } {
  switch (group) {
    case "frozen_default":
      return { label: "Frozen default", tone: "bad" };
    case "cur0_dormant":
      return { label: "Dormant auth", tone: "warn" };
    case "fee_gt_125":
      return { label: "Fee >125 bps", tone: "bad" };
    case "expired_older_fee":
      return { label: "Expired olderFee", tone: "cyan" };
    case "curated_rwa":
      return { label: "Curated RWA", tone: "good" };
    case "unallowlisted_rwa":
      return { label: "Unallowlisted RWA", tone: "warn" };
    default:
      return { label: group.replace(/_/g, " "), tone: "neutral" };
  }
}

function signedBpsTone(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) {
    return "text-muted";
  }
  return bps >= 0 ? "text-long" : "text-short";
}

function CohortCrucibleCard({
  title,
  verdict,
  subtitle,
  cohort,
}: {
  title: string;
  verdict: "ACTIVE_VERIFIED" | "PARTIAL_OFF_DEX";
  subtitle: string;
  cohort: CohortCrucibleSummary;
}) {
  return (
    <div className="card" style={{ gap: 12 }}>
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h3 className="card-title">{title}</h3>
            <EpistemicVerdictBadge verdict={verdict} />
          </div>
          <p className="caption" style={{ margin: 0 }}>
            {subtitle}
          </p>
        </div>
        <span className="mono caption">
          {cohort.completeCount}/{cohort.count} complete · {cohort.unroutableCount} unroutable
        </span>
      </div>

      <div className="stat-strip">
        <div className="stat-cell">
          <div className="kpi-label">t+0 RT impact</div>
          <div className="stat-value mono num">
            {cohort.medianT0RtImpactBps !== null ? formatBps(cohort.medianT0RtImpactBps) : "—"}
          </div>
          <div className="kpi-sub">Median entry quote</div>
        </div>
        <div className="stat-cell">
          <div className="kpi-label">t+15m net</div>
          <div className={`stat-value mono num ${signedBpsTone(cohort.median15mNetBps)}`}>
            {cohort.median15mNetBps !== null ? formatBps(cohort.median15mNetBps, true) : "—"}
          </div>
          <div className="kpi-sub">Median net excess</div>
        </div>
        <div className="stat-cell">
          <div className="kpi-label">t+4h net</div>
          <div className={`stat-value mono num ${signedBpsTone(cohort.median4hNetBps)}`}>
            {cohort.median4hNetBps !== null ? formatBps(cohort.median4hNetBps, true) : "—"}
          </div>
          <div className="kpi-sub">Median net excess</div>
        </div>
        <div className="stat-cell">
          <div className="kpi-label">t+24h net</div>
          <div className={`stat-value mono num ${signedBpsTone(cohort.median24hNetBps)}`}>
            {cohort.median24hNetBps !== null ? formatBps(cohort.median24hNetBps, true) : "—"}
          </div>
          <div className="kpi-sub">Median net excess</div>
        </div>
      </div>
    </div>
  );
}

export default function ResearchPage() {
  const [witnessTab, setWitnessTab] = useState<WitnessTab>("all");
  const [crucible, setCrucible] = useState<PitCrucibleResponse | null>(null);
  const [crucibleLoading, setCrucibleLoading] = useState(true);
  const [crucibleError, setCrucibleError] = useState<string | null>(null);

  const loadCrucible = useCallback(async () => {
    setCrucibleLoading(true);
    setCrucibleError(null);
    try {
      const res = await fetchResearchCrucible();
      setCrucible(res);
    } catch (err) {
      setCrucibleError(
        err instanceof Error ? err.message : "Failed to load 3-day Point-in-Time Crucible.",
      );
    } finally {
      setCrucibleLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCrucible();
  }, [loadCrucible]);

  const {
    meta,
    extensionCounts,
    canonicalBluechips,
    h3cSummary,
    h3dCalibration,
    h3fSimulationReceipt,
    hypotheses,
    scaledUiWitnesses,
    trappedRoutableWitnesses,
    expiredOlderFeeWitnesses,
    depthCliffWitnesses,
  } = researchNote3;

  const fg = crucible?.summary.formalGuarantee ?? {
    engine: "Vibestack 0.4.0 (Quint + Dafny)" as const,
    dafnyObligationsProved: meta.dafnyObligationsProved,
    pitCrucibleObligations: meta.dafnyBreakdown.pitCrucible,
    mutantsKilledPct: meta.mutantsKilled.pct,
    writeOnceSqlTriggers: true,
  };

  const bar = crucible?.summary.preRegisteredBar ?? {
    minLiveEntries: 20,
    windowDays: 3,
    passMedianNetExcessBps: 150,
    killCiUpperBps: 0,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Section 1 Hero: Research Note 3 */}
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
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 540px" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <Pill tone="cyan">Research Note {meta.noteNumber}</Pill>
              <Pill tone="good">
                {meta.decodedOk}/{meta.totalMints} Mainnet mints decoded
              </Pill>
              <Pill tone="neutral">
                Epoch {meta.epoch} · Slot {meta.slot.toLocaleString("en-US")}
              </Pill>
            </div>
            <h1 className="hero-title">{meta.title}</h1>
            <p className="hero-sub">
              Empirical Solana Mainnet audit across {meta.totalMints} live SPL ({meta.splCount}) and
              Token-2022 ({meta.token2022Count}) mints, paired with Jupiter Swap v1 round-trip
              probes, Mainnet <span className="mono">simulateTransaction</span> fee receipts, and a
              formally verified 3-day Point-in-Time Crucible. Negative and recalibrated hypotheses
              are published verbatim.
            </p>
            <div className="meta-strip mono">
              <span className="text-long">
                <span className="status-dot status-dot-good" aria-hidden="true" />
                {meta.dafnyObligationsProved}/{meta.dafnyObligationsProved} Dafny obligations proved
              </span>
              <span>
                swarmMachine {meta.dafnyBreakdown.swarmMachine} · cohortIntel{" "}
                {meta.dafnyBreakdown.cohortIntel} · copyGuardExec{" "}
                {meta.dafnyBreakdown.copyGuardExec} · pitCrucible{" "}
                {meta.dafnyBreakdown.pitCrucible}
              </span>
              <span>
                Mutants killed: pitCrucible {meta.mutantsKilled.pitCrucible} · copyGuardExec{" "}
                {meta.mutantsKilled.copyGuardExec}
              </span>
              <span>Snapshot: {meta.timestamp.replace(/\.\d+Z$/, "Z")}</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <a
              href={meta.datasetPath}
              download="note3-solana-token2022-census-slot-479088156.json"
              className="btn btn-primary"
            >
              Download raw 605-mint JSON ↓
            </a>
            <Link href="/proof-wall" className="btn">
              Proof Wall →
            </Link>
          </div>
        </div>

        {/* Census Headline KPI Strip */}
        <div className="stat-strip">
          <div className="stat-cell">
            <div className="kpi-label">Live mints audited</div>
            <div className="stat-value stat-value-xl">{meta.totalMints}</div>
            <div className="kpi-sub">
              {meta.token2022Count} Token-2022 · {meta.splCount} SPL
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">TransferHook mints</div>
            <div className="stat-value stat-value-xl text-amber">
              {extensionCounts.TransferHook}
            </div>
            <div className="kpi-sub">
              {extensionCounts.TransferHookActiveProgram} active prog ·{" "}
              {extensionCounts.TransferHookDormantAuthorityOnly} dormant auth
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">ScaledUiAmount</div>
            <div className="stat-value stat-value-xl text-cyan">
              {extensionCounts.ScaledUiAmountConfig}
            </div>
            <div className="kpi-sub">
              {extensionCounts.ScaledUiNonUnity} non-1x · {extensionCounts.ScaledUiDiffGe5Pct}{" "}
              error ≥5%
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Routable T22 probes</div>
            <div className="stat-value stat-value-xl text-short">
              {h3cSummary.routableCount}/{h3cSummary.totalProbed}
            </div>
            <div className="kpi-sub">
              Includes 0 bps Frozen NVDA_SEC &amp; 8/8 &gt;125 bps fees
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Pre-Phase-A false blocks</div>
            <div className="stat-value stat-value-xl text-long">
              {canonicalBluechips.blockedPrePhaseA}/{canonicalBluechips.total}
            </div>
            <div className="kpi-sub">Canonical bluechips fixed via allowlist</div>
          </div>
        </div>
      </section>

      {/* Pre-Registered H3-A..H3-F Hypothesis Scorecard */}
      <section className="card" style={{ gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">
              Pre-registered hypothesis scorecard (H3-A through H3-F)
            </h2>
            <p className="card-subtitle">
              Every hypothesis was registered prior to running the Mainnet census. H3-A was killed
              on PUMP ($29.1M liquidity) and H3-D was recalibrated from 250 bps to 750 bps using
              healthy $50k–$500k controls.
            </p>
          </div>
          <span className="mono caption">Zero post-hoc goalpost moving</span>
        </div>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Outcome</th>
                <th>Pre-registered hypothesis &amp; Mainnet empirical finding</th>
                <th>Shipped CopyGuard / Dafny change</th>
              </tr>
            </thead>
            <tbody>
              {hypotheses.map((h) => (
                <tr key={h.id}>
                  <td className="mono" style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                    {h.id}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <Pill tone={hypothesisTone(h.status)}>{h.statusLabel}</Pill>
                  </td>
                  <td style={{ minWidth: 320 }}>
                    <div style={{ fontWeight: 600, color: "var(--ink)", marginBottom: 4 }}>
                      {h.title}
                    </div>
                    <div className="text-muted" style={{ fontSize: "var(--text-sm)", lineHeight: 1.5 }}>
                      {h.empiricalFinding}
                    </div>
                  </td>
                  <td className="text-muted" style={{ minWidth: 220, fontSize: "var(--text-sm)", lineHeight: 1.5 }}>
                    {h.policyAction}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Mainnet Witness Tables */}
      <section className="card" style={{ gap: 16 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Live Mainnet witness tables (Slot {meta.slot.toLocaleString("en-US")})</h2>
            <p className="card-subtitle">
              Reconciled programmatically from{" "}
              <span className="mono">note3-solana-token2022-census-slot-479088156.json</span> plus
              Stage 3 multi-clip &amp; fee simulation receipts.
            </p>
          </div>

          <div className="tab-strip" role="group" aria-label="Witness table filter">
            {(
              [
                { id: "all", label: "All witnesses" },
                { id: "scaled", label: `ScaledUI (${scaledUiWitnesses.length})` },
                { id: "routable", label: `Trapped-routable (${trappedRoutableWitnesses.length})` },
                { id: "depth", label: `Depth cliff (${depthCliffWitnesses.length})` },
                { id: "bluechips", label: `Bluechips & H3-F` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`tab-btn ${witnessTab === tab.id ? "tab-btn-active" : ""}`}
                aria-pressed={witnessTab === tab.id}
                onClick={() => setWitnessTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table (a): Extreme ScaledUiAmount Multipliers */}
        {witnessTab === "all" || witnessTab === "scaled" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <h3 className="card-title">
                (a) Extreme <span className="mono">ScaledUiAmount</span> multipliers (H3-B)
              </h3>
              <span className="caption mono">
                {extensionCounts.ScaledUiAmountConfig} total · {extensionCounts.ScaledUiNonUnity}{" "}
                non-unity · {extensionCounts.ScaledUiDiffGe5Pct} with ≥5% naive sizing error
              </span>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Mint</th>
                    <th className="num">Live multiplier</th>
                    <th className="num">Naive UI error</th>
                    <th className="num">Pool reserve</th>
                    <th>Allowlist</th>
                  </tr>
                </thead>
                <tbody>
                  {scaledUiWitnesses.map((row) => (
                    <tr key={row.mint}>
                      <td>
                        <Link
                          href={`/token?mint=${encodeURIComponent(row.mint)}`}
                          style={{ fontWeight: 600 }}
                        >
                          {row.symbol}
                        </Link>
                        {row.name ? <div className="caption">{row.name}</div> : null}
                      </td>
                      <td className="mono">
                        <a
                          href={solscanTokenUrl(row.mint)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-cyan"
                        >
                          {shortAddress(row.mint, 6, 4)} ↗
                        </a>
                      </td>
                      <td className="mono num text-cyan" style={{ fontWeight: 700 }}>
                        {formatMultiplier(row.multiplier)}
                      </td>
                      <td
                        className={`mono num ${
                          Math.abs(row.naiveDisplayErrorPct) >= 5 ? "text-short" : "text-amber"
                        }`}
                        style={{ fontWeight: 600 }}
                      >
                        {row.naiveDisplayErrorPct > 0 ? "+" : ""}
                        {row.naiveDisplayErrorPct.toFixed(2)}%
                      </td>
                      <td className="mono num">{formatCompactUsd(row.reserveUsd)}</td>
                      <td>
                        {row.curatedAllow ? (
                          <Pill tone="good">Curated RWA</Pill>
                        ) : (
                          <Pill tone="warn">Unallowlisted</Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* Table (b): Trapped-yet-Routable Token-2022 Witnesses + Expired olderFee */}
        {witnessTab === "all" || witnessTab === "routable" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <h3 className="card-title">
                (b) Trapped-yet-routable Token-2022 &amp; expired <span className="mono">olderFee</span>{" "}
                witnesses (H3-A / H3-C)
              </h3>
              <span className="caption mono">
                {h3cSummary.routableCount}/{h3cSummary.totalProbed} routed on Jupiter $2k ·{" "}
                {expiredOlderFeeWitnesses.length}/7 PreStocks expired olderFee fixed
              </span>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Cohort</th>
                    <th className="num">Jupiter $2k RT</th>
                    <th className="num">Transfer fee (active / older)</th>
                    <th className="num">Reserve</th>
                    <th>DEX routes &amp; on-chain trap</th>
                  </tr>
                </thead>
                <tbody>
                  {trappedRoutableWitnesses.map((row) => {
                    const badge = groupBadge(row.group);
                    return (
                      <tr key={`${row.group}-${row.mint}`}>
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
                          <Pill tone={badge.tone}>{badge.label}</Pill>
                        </td>
                        <td
                          className={`mono num ${
                            !row.jup2kRoutable
                              ? "text-short"
                              : (row.jup2kRtBps ?? 0) <= 50
                                ? "text-long"
                                : (row.jup2kRtBps ?? 0) <= 250
                                  ? "text-amber"
                                  : "text-short"
                          }`}
                          style={{ fontWeight: 700 }}
                        >
                          {row.jup2kRoutable ? formatBps(row.jup2kRtBps) : "No route"}
                        </td>
                        <td className="mono num">
                          {row.activeTransferFeeBps > 0 || row.olderTransferFeeBps > 0 ? (
                            <>
                              <span>{row.activeTransferFeeBps} bps</span>
                              {row.olderTransferFeeBps > row.activeTransferFeeBps ? (
                                <span className="caption"> (older {row.olderTransferFeeBps} bps)</span>
                              ) : null}
                            </>
                          ) : (
                            <span className="text-muted">0 bps</span>
                          )}
                        </td>
                        <td className="mono num">{formatCompactUsd(row.reserveUsd)}</td>
                        <td style={{ fontSize: "var(--text-sm)" }}>
                          <div className="mono text-muted">
                            {row.jup2kDexes.length > 0 ? row.jup2kDexes.slice(0, 3).join(", ") : "—"}
                          </div>
                          {row.defaultStateFrozen ? (
                            <div className="text-short" style={{ fontWeight: 600 }}>
                              DefaultAccountState=Frozen → reverts Custom: 60 on-chain
                            </div>
                          ) : row.symbol === "PUMP" ? (
                            <div className="text-amber">
                              Dormant TransferHook authority (programId=null) → killed H3-A, now CAUTION
                            </div>
                          ) : row.group === "expired_older_fee" ? (
                            <div className="text-cyan">
                              Expired epoch olderFee ({row.olderTransferFeeBps} bps) → active is{" "}
                              {row.activeTransferFeeBps} bps
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="alert-callout" style={{ padding: "10px 14px", gap: 8 }}>
              <div style={{ fontWeight: 600, fontSize: "var(--text-sm)" }}>
                7/7 PreStocks expired <span className="mono">olderFee</span> epoch transitions
                (fixed via epoch-aware parser at Epoch {meta.epoch})
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {expiredOlderFeeWitnesses.map((item) => (
                  <Link
                    key={item.mint}
                    href={`/token?mint=${encodeURIComponent(item.mint)}`}
                    style={{ textDecoration: "none" }}
                    title={`${item.symbol}: older ${item.olderFeeBps} bps (ep ${item.olderEpoch}) -> active ${item.activeFeeBps} bps (ep ${item.newerEpoch}), reserve ${formatCompactUsd(item.reserveUsd)}`}
                  >
                    <Pill tone="cyan">
                      {item.symbol} {item.olderFeeBps}→{item.activeFeeBps} bps (ep {item.newerEpoch})
                    </Pill>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Table (c): $2k vs $10k Depth Cliff */}
        {witnessTab === "all" || witnessTab === "depth" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <h3 className="card-title">
                (c) $2k vs $10k multi-clip depth cliff calibration (H3-D)
              </h3>
              <span className="caption mono">
                Stage 3 expanded: N_thin={h3dCalibration.expandedStage3.thinPoolsTested}, N_ctrl=
                {h3dCalibration.expandedStage3.ctrlPoolsTested}, {h3dCalibration.expandedStage3.rateLimit429Count}{" "}
                429s, p50={h3dCalibration.expandedStage3.p50LatencyMs}ms, p95=
                {h3dCalibration.expandedStage3.p95LatencyMs}ms
              </span>
            </div>

            <div className="alert-callout">
              <div style={{ fontWeight: 600 }}>
                Why H3-D was recalibrated from 250 bps → 750 bps CAUTION / 1500 bps BLOCKED
              </div>
              <div className="text-muted" style={{ fontSize: "var(--text-sm)" }}>
                In the expanded Stage 3 probe,{" "}
                <span className="mono" style={{ color: "var(--ink)" }}>
                  {h3dCalibration.expandedStage3.thinFailedAt2k}/{h3dCalibration.expandedStage3.thinPoolsTested}
                </span>{" "}
                thin (&lt;$50k) pools already failed at $2k. Sole survivor{" "}
                <span className="mono text-amber">
                  {h3dCalibration.expandedStage3.thinSurvivorAt2k}
                </span>{" "}
                (${h3dCalibration.expandedStage3.thinSurvivorReserveUsd.toLocaleString("en-US")}{" "}
                reserve, {h3dCalibration.expandedStage3.thinSurvivor2kBps} bps at $2k) blew up to{" "}
                <span className="mono text-short">
                  {h3dCalibration.expandedStage3.thinSurvivor10kBps} bps
                </span>{" "}
                at $10k ({h3dCalibration.expandedStage3.thinCatchRatePct}% catch). Meanwhile{" "}
                <span className="mono text-amber">
                  {h3dCalibration.expandedStage3.ctrlPassing2kGt250At10k}/
                  {h3dCalibration.expandedStage3.ctrlPassing2kCount}
                </span>{" "}
                healthy $50k–$500k controls passing $2k exceeded 250 bps at $10k, while{" "}
                <span className="mono text-long">
                  {h3dCalibration.expandedStage3.ctrlPassing2kGt750At10k}/
                  {h3dCalibration.expandedStage3.ctrlPassing2kCount}
                </span>{" "}
                exceeded 750 bps.
              </div>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Cohort</th>
                    <th className="num">Pool reserve</th>
                    <th className="num">$2k RT impact</th>
                    <th className="num">$10k RT impact</th>
                    <th>Calibrated gate (750 / 1500 bps)</th>
                  </tr>
                </thead>
                <tbody>
                  {depthCliffWitnesses.map((row) => {
                    const isThin = row.cohort === "thin_lt50k";
                    const q10 = row.q10kOk ? row.q10kRtBps : null;
                    const gateLabel =
                      q10 === null
                        ? "BLOCKED (no $10k route)"
                        : q10 > 1500
                          ? "BLOCKED (>1500 bps)"
                          : q10 > 750
                            ? "CAUTION (>750 bps cliff)"
                            : "PASS (≤750 bps)";
                    const gateTone: PillTone =
                      q10 === null || q10 > 1500 ? "bad" : q10 > 750 ? "warn" : "good";
                    return (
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
                          <Pill tone={isThin ? "warn" : "cyan"}>
                            {isThin ? "Thin <$50k" : "Control $50k–$500k"}
                          </Pill>
                        </td>
                        <td className="mono num">{formatCompactUsd(row.reserveUsd)}</td>
                        <td
                          className={`mono num ${
                            (row.q2kRtBps ?? 9999) <= 250 ? "text-long" : "text-short"
                          }`}
                        >
                          {row.q2kOk ? formatBps(row.q2kRtBps) : "FAIL"}
                        </td>
                        <td
                          className={`mono num ${
                            q10 === null || q10 > 1500
                              ? "text-short"
                              : q10 > 750
                                ? "text-amber"
                                : "text-long"
                          }`}
                          style={{ fontWeight: 700 }}
                        >
                          {row.q10kOk ? formatBps(q10) : "FAIL"}
                        </td>
                        <td>
                          <Pill tone={gateTone}>{gateLabel}</Pill>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* Table (d): 15/15 Canonical Bluechips + H3-F Mainnet simulateTransaction Receipt */}
        {witnessTab === "all" || witnessTab === "bluechips" ? (
          <div className="grid-2">
            <div className="card" style={{ gap: 10 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title">
                  (d) {canonicalBluechips.blockedPrePhaseA}/{canonicalBluechips.total} canonical
                  bluechips blocked pre-Phase-A (H3-E)
                </h3>
              </div>
              <p className="caption" style={{ margin: 0 }}>
                All 15 canonical stables, LSTs, and wrapped BTC mints carry issuer mint/freeze
                authorities (<span className="mono">curFlags ≠ 0</span>) and now pass via{" "}
                <span className="mono">canonicalSettlementAllowlisted</span>.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {canonicalBluechips.items.map((item) => (
                  <Link
                    key={item.mint}
                    href={`/token?mint=${encodeURIComponent(item.mint)}`}
                    style={{ textDecoration: "none" }}
                    title={`${item.symbol} (${item.tokenProgram}) · pre-Phase-A curFlags=${item.prePhaseACurFlags}`}
                  >
                    <Pill tone={item.tokenProgram === "Token-2022" ? "cyan" : "good"}>
                      {item.symbol} · {item.tokenProgram}
                    </Pill>
                  </Link>
                ))}
              </div>
            </div>

            <div className="card" style={{ gap: 10 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title">
                  (e) Mainnet <span className="mono">simulateTransaction</span> fee receipt (H3-F)
                </h3>
                <Pill tone="good">Exact 350,000 lamports</Pill>
              </div>
              <div className="stat-strip stat-strip-2">
                <div className="stat-cell">
                  <div className="kpi-label">Separate treasury wSOL ATA</div>
                  <div className="stat-value text-long">
                    {h3fSimulationReceipt.separateTreasuryTest.feeDeltaLamports.toLocaleString(
                      "en-US",
                    )}{" "}
                    lamports
                  </div>
                  <div className="kpi-sub mono">
                    {h3fSimulationReceipt.pair} ({h3fSimulationReceipt.amountSol} SOL,{" "}
                    {h3fSimulationReceipt.platformFeeBps} bps) · err: null ·{" "}
                    {h3fSimulationReceipt.separateTreasuryTest.unitsConsumed.toLocaleString("en-US")}{" "}
                    CU
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Same-user treasury (TEST_B)</div>
                  <div className="stat-value text-amber">postFeeLen: 0</div>
                  <div className="kpi-sub">
                    <span className="mono">wrapAndUnwrapSol: true</span> closed ATA → enforces{" "}
                    <span className="mono">userPublicKey !== feeAccountOwner</span>
                  </div>
                </div>
              </div>
              <p className="caption mono" style={{ margin: 0 }}>
                Treasury ATA {h3fSimulationReceipt.separateTreasuryTest.treasuryAtaPrefix} · Buyer{" "}
                {h3fSimulationReceipt.separateTreasuryTest.buyerPrefix} · Expected{" "}
                {h3fSimulationReceipt.expectedFeeLamports.toLocaleString("en-US")} === Actual{" "}
                {h3fSimulationReceipt.separateTreasuryTest.feeDeltaLamports.toLocaleString("en-US")}
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2: Live 3-Day Point-in-Time Crucible Tracker */}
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
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 540px" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <Pill tone="good">Live Point-in-Time Crucible</Pill>
              <Pill tone="cyan">GET /v1/research/crucible</Pill>
              <Pill tone="neutral">$2,000 USDC Jupiter Quotes</Pill>
            </div>
            <h2 className="hero-title" style={{ fontSize: "clamp(1.25rem, 2.2vw, 1.6rem)" }}>
              3-day live Point-in-Time alpha crucible: ACTIVE_VERIFIED vs PARTIAL_OFF_DEX
            </h2>
            <p className="hero-sub">
              Forward-only empirical test of whether epistemic wallet filtering produces positive
              executable net excess returns after real Jupiter round-trip impact at t+0, t+15m,
              t+4h, and t+24h. Every observation is write-once with zero retroactive backfill.
            </p>
            <div className="meta-strip mono">
              <span className="text-long">
                <span className="status-dot status-dot-good" aria-hidden="true" />
                {fg.engine}
              </span>
              <span>
                <span style={{ color: "var(--ink)" }}>
                  {fg.pitCrucibleObligations}/{fg.pitCrucibleObligations}
                </span>{" "}
                pitCrucible Dafny obligations ({fg.dafnyObligationsProved} total)
              </span>
              <span>
                <span style={{ color: "var(--ink)" }}>38/38 ({fg.mutantsKilledPct}%)</span> mutants
                killed
              </span>
              {fg.writeOnceSqlTriggers ? (
                <span>Write-once SQL triggers active (zero backdating)</span>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            className="btn"
            disabled={crucibleLoading}
            onClick={() => void loadCrucible()}
          >
            {crucibleLoading ? "Syncing…" : "Refresh crucible"}
          </button>
        </div>

        {/* Pre-Registered Pass / Kill Thresholds */}
        <div className="stat-strip">
          <div className="stat-cell">
            <div className="kpi-label">Live observations</div>
            <div className="stat-value stat-value-xl">
              {crucible ? crucible.summary.totalObservations : "—"}
            </div>
            <div className="kpi-sub">
              {crucible
                ? `${crucible.summary.openCount} open · ${crucible.summary.completeCount} complete`
                : "Awaiting API response"}
            </div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Min live sample bar</div>
            <div className="stat-value stat-value-xl text-cyan">N ≥ {bar.minLiveEntries}</div>
            <div className="kpi-sub">{bar.windowDays}-day prospective window</div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Pre-registered PASS bar</div>
            <div className="stat-value stat-value-xl text-long">
              &gt; {formatBps(bar.passMedianNetExcessBps, true)}
            </div>
            <div className="kpi-sub">Median net excess return</div>
          </div>
          <div className="stat-cell">
            <div className="kpi-label">Pre-registered KILL bar</div>
            <div className="stat-value stat-value-xl text-short">
              CI upper ≤ {formatBps(bar.killCiUpperBps)}
            </div>
            <div className="kpi-sub">Publish negative result &amp; kill signal</div>
          </div>
        </div>

        {/* Loading / Error / Side-by-Side Cohort Comparison */}
        {crucibleLoading && !crucible ? (
          <div className="grid-2">
            <div className="card skeleton" style={{ height: 150 }} />
            <div className="card skeleton" style={{ height: 150 }} />
          </div>
        ) : crucibleError && !crucible ? (
          <div className="alert-callout alert-callout-bad">
            <div style={{ fontWeight: 600 }} className="text-short">
              Crucible endpoint unavailable
            </div>
            <div className="text-muted">{crucibleError}</div>
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void loadCrucible()}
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
                  Crucible refresh failed — showing last loaded snapshot
                </div>
                <div className="text-muted" style={{ fontSize: "var(--text-sm)" }}>
                  {crucibleError}
                </div>
              </div>
            ) : null}

            <div className="grid-2">
              <CohortCrucibleCard
                title="ACTIVE_VERIFIED cohort"
                verdict="ACTIVE_VERIFIED"
                subtitle="Full 14d currency, ≥65% DEX ledger coverage, RPC-verified held-bag MTM."
                cohort={crucible.summary.activeVerified}
              />
              <CohortCrucibleCard
                title="PARTIAL_OFF_DEX control cohort"
                verdict="PARTIAL_OFF_DEX"
                subtitle="Transfer-blind off-DEX inventory tracked side-by-side to test basis bias."
                cohort={crucible.summary.partialOffDex}
              />
            </div>

            {crucible.summary.totalObservations === 0 || crucible.observations.length === 0 ? (
              <div className="alert-callout" style={{ gap: 6 }}>
                <div style={{ fontWeight: 600 }}>
                  0 point-in-time observations recorded yet — live forward collection active
                </div>
                <p className="text-muted" style={{ margin: 0, fontSize: "var(--text-sm)" }}>
                  By formal <span className="mono">pitCrucible</span> invariant, SolaSwarm never
                  backdates or retroactively backfills historical trades. The live Cloudflare Cron
                  records new <span className="mono">ACTIVE_VERIFIED</span> and{" "}
                  <span className="mono">PARTIAL_OFF_DEX</span> entries at detection time with live
                  $2,000 USDC Jupiter quotes, then seals write-once exit marks at t+15m, t+4h, and
                  t+24h.
                </p>
              </div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Wallet / Cohort</th>
                      <th>Token</th>
                      <th>Phase</th>
                      <th className="num">t+0 RT</th>
                      <th className="num">t+15m net</th>
                      <th className="num">t+4h net</th>
                      <th className="num">t+24h net</th>
                      <th className="num">Recorded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crucible.observations.map((obs) => {
                      const m15 = horizonStatusMeta(obs.h15mStatus, obs.h15mNetReturnBps);
                      const m4h = horizonStatusMeta(obs.h4hStatus, obs.h4hNetReturnBps);
                      const m24 = horizonStatusMeta(obs.h24hStatus, obs.h24hNetReturnBps);
                      return (
                        <tr key={obs.observationId}>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <WalletTrigger address={obs.walletAddress} />
                              <EpistemicVerdictBadge verdict={obs.epistemicVerdict} />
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
                            <Pill tone={obs.phase === "Complete" ? "good" : "cyan"}>
                              {obs.phase}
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

            <ProvenanceFooter provenance={crucible.provenance} />
          </>
        ) : null}
      </section>
    </div>
  );
}
