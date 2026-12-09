"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { ActivityHeatmap } from "@/components/ActivityHeatmap";
import {
  DirectionBadge,
  EpistemicVerdictBadge,
  Pill,
  TierBadge,
} from "@/components/Badges";
import { EquityCurveChart } from "@/components/EquityCurveChart";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import {
  fetchDiagnostic,
  fetchOverview,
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
import type { DiagnosticResponse, OverviewResponse } from "@/lib/types";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const RECENT_STORAGE_KEY = "solaswarm_recent_diagnosed_wallets_v1";
const MAX_RECENT_WALLETS = 6;

type DetailTab = "skill" | "history" | "holdings";
type HistorySubTab = "recent" | "wins" | "losses";

const FALLBACK_PRESETS: OverviewResponse["diagnosticPresets"] = [
  {
    address: "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu",
    label: "Tier A Alpha Human",
    note: "Proven TRUMP trader with live spot holdings",
    tier: "A",
    realizedPnlUsd: 30_942_493.32,
  },
  {
    address: "EZopeJNmE6WQSnfRyQaxJ29psZP1KBv2WWqQzNbPZnTr",
    label: "Tier A Conviction Swing",
    note: "Fartcoin swing trader (live diagnostic sample)",
    tier: "A",
    realizedPnlUsd: 7_947_661.54,
  },
  {
    address: "GiQtBSJ8utNu9qQ9seCUD6bye5AUH4sesSBP9hEHZFVx",
    label: "Developing Human Trader",
    note: "Non-bot human wallet (insufficient sample)",
    tier: "C",
    realizedPnlUsd: 40_562_033.88,
  },
];

let cachedPresets: OverviewResponse["diagnosticPresets"] | null = null;
let presetsPromise: Promise<OverviewResponse["diagnosticPresets"] | null> | null = null;

function loadDiagnosticPresetsOnce(): Promise<OverviewResponse["diagnosticPresets"] | null> {
  if (cachedPresets) {
    return Promise.resolve(cachedPresets);
  }
  if (!presetsPromise) {
    presetsPromise = fetchOverview()
      .then((ov) => {
        if (ov.diagnosticPresets.length > 0) {
          cachedPresets = ov.diagnosticPresets;
          return cachedPresets;
        }
        cachedPresets = FALLBACK_PRESETS;
        return null;
      })
      .catch(() => {
        presetsPromise = null;
        return null;
      });
  }
  return presetsPromise;
}

function readRecentWallets(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && BASE58_RE.test(item))
      .slice(0, MAX_RECENT_WALLETS);
  } catch {
    return [];
  }
}

function saveRecentWallet(address: string): string[] {
  if (!BASE58_RE.test(address)) return readRecentWallets();
  const prev = readRecentWallets().filter((a) => a !== address);
  const next = [address, ...prev].slice(0, MAX_RECENT_WALLETS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota or private-browsing storage errors.
    }
  }
  return next;
}

function verdictMeta(verdict: DiagnosticResponse["verdict"]): {
  label: string;
  tone: "good" | "warn" | "bad" | "neutral" | "cyan";
} {
  switch (verdict) {
    case "PROVEN_EDGE":
      return { label: "Proven edge", tone: "good" };
    case "BOT_OR_MM_FILTERED":
      return { label: "Bot / MM filtered", tone: "bad" };
    case "NEGATIVE_SKEW_LEAK":
      return { label: "Negative-skew leak", tone: "bad" };
    case "DEVELOPING":
      return { label: "Developing edge", tone: "cyan" };
    case "SMALL_SAMPLE":
      return { label: "Small sample", tone: "warn" };
  }
}

function resolveArchetypeLabel(
  archetype: DiagnosticResponse["score"]["leakArchetype"],
  apiLabel: string,
): string {
  if (archetype === "below_pnl_floor") {
    return "Below $5K Floor";
  }
  return apiLabel;
}

function tokenStatusMeta(status: "WIN" | "LOSS" | "OPEN" | "FLAT"): {
  label: string;
  tone: "good" | "bad" | "cyan" | "neutral";
} {
  switch (status) {
    case "WIN":
      return { label: "Win", tone: "good" };
    case "LOSS":
      return { label: "Loss", tone: "bad" };
    case "OPEN":
      return { label: "Open", tone: "cyan" };
    case "FLAT":
      return { label: "Flat", tone: "neutral" };
  }
}

function DiagnoseClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const addressParam = (searchParams.get("address") ?? "").trim();

  const [inputAddr, setInputAddr] = useState(addressParam);
  const [inputError, setInputError] = useState<string | null>(null);
  const [presets, setPresets] = useState<OverviewResponse["diagnosticPresets"]>(
    () => cachedPresets ?? FALLBACK_PRESETS,
  );
  const [recentWallets, setRecentWallets] = useState<string[]>([]);

  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<DiagnosticResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<DetailTab>("skill");
  const [historyTab, setHistoryTab] = useState<HistorySubTab>("recent");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    setRecentWallets(readRecentWallets());
    if (cachedPresets) {
      setPresets(cachedPresets);
      return;
    }
    let active = true;
    void loadDiagnosticPresetsOnce().then((loaded) => {
      if (active && loaded && loaded.length > 0) {
        setPresets(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setInputAddr(addressParam);
  }, [addressParam]);

  // Asymptotic loading progress bar: climbs smoothly toward 92% while loading, snaps to 100% when done
  useEffect(() => {
    if (!loading) return;
    setProgress(14);
    const id = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 92) return 92;
        const remaining = 92 - prev;
        return Math.min(92, prev + Math.max(0.8, remaining * 0.14));
      });
    }, 180);
    return () => window.clearInterval(id);
  }, [loading]);

  useEffect(() => {
    if (!addressParam) {
      setData(null);
      setError(null);
      setLoading(false);
      setProgress(0);
      return;
    }
    if (!BASE58_RE.test(addressParam)) {
      setData(null);
      setError("Invalid Solana wallet address (expected base58, 32–44 characters).");
      setLoading(false);
      setProgress(0);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setCopyStatus("idle");
    void fetchDiagnostic(addressParam)
      .then((report) => {
        if (!cancelled) {
          setProgress(100);
          setData(report);
          setRecentWallets(saveRecentWallet(addressParam));
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setData(null);
          setProgress(0);
          setError(err instanceof Error ? err.message : "Failed to diagnose wallet.");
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
      setInputError("Enter a valid Solana base58 wallet address (32–44 characters).");
      return;
    }
    setInputError(null);
    router.push(`/diagnose?address=${encodeURIComponent(trimmed)}`);
  };

  const handleCopyShareLink = async () => {
    if (typeof window === "undefined" || !data) return;
    const shareUrl = `${window.location.origin}/diagnose?address=${encodeURIComponent(
      data.walletAddress,
    )}`;
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopyStatus("copied");
      window.setTimeout(() => setCopyStatus("idle"), 2200);
    } catch {
      setCopyStatus("failed");
    }
  };

  const vMeta = data ? verdictMeta(data.verdict) : null;
  const xIntentUrl = data
    ? `https://x.com/intent/tweet?text=${encodeURIComponent(
        `Diagnosed Solana wallet ${shortAddress(data.walletAddress, 6, 4)} on @SolaSwarm: ${data.score.epistemicVerdict ?? `Tier ${data.score.tier}`} (${vMeta?.label ?? data.verdict}) | Realized PnL ${formatSignedUsd(data.score.realizedPnlUsd)} | WR ${formatPct(data.score.winRate * 100)} | PF ${formatProfitFactor(data.score.profitFactor)}`,
      )}`
    : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Top Search Bar + 3 Real Human Presets + Recent History */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <h1 className="hero-title">Solana wallet trading diagnostic & edge scorecard</h1>
          <p className="hero-sub" style={{ marginTop: 6 }}>
            Audit any Solana wallet for realized edge, negative-skew high-WR leaks, market-maker /
            arb bot fingerprints, equity curve drawdown, UTC activity rhythm, and peer benchmarks
            against the proven Tier A/B cohort.
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            type="text"
            className="input mono"
            value={inputAddr}
            onChange={(e) => {
              setInputAddr(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="Enter any Solana wallet address..."
            aria-label="Solana wallet address to diagnose"
            style={{ flex: "1 1 320px", minWidth: 0 }}
          />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Diagnosing..." : "Diagnose wallet"}
          </button>
        </form>
        {inputError ? <div className="text-short">{inputError}</div> : null}

        {/* 3 Real Human Presets */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span className="caption">Real Solana presets:</span>
          {presets.slice(0, 3).map((preset) => (
            <Link
              key={preset.address}
              href={`/diagnose?address=${encodeURIComponent(preset.address)}`}
              className="btn btn-ghost"
              style={{ padding: "4px 10px", display: "inline-flex", gap: 6 }}
              title={preset.note}
            >
              <TierBadge tier={preset.tier} />
              <span>{preset.label}</span>
              <span
                className={`mono num ${preset.realizedPnlUsd >= 0 ? "text-long" : "text-short"}`}
              >
                {formatSignedUsd(preset.realizedPnlUsd)}
              </span>
            </Link>
          ))}
        </div>

        {/* Recent Diagnosed History (Public Addresses Only) */}
        {recentWallets.length > 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <span className="caption">Recently diagnosed:</span>
            {recentWallets.map((addr) => (
              <Link
                key={addr}
                href={`/diagnose?address=${encodeURIComponent(addr)}`}
                className="btn btn-ghost mono"
                style={{ padding: "2px 8px" }}
              >
                {shortAddress(addr, 5, 4)}
              </Link>
            ))}
          </div>
        ) : null}
      </section>

      {/* Asymptotic Loading Progress Bar */}
      {loading ? (
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 8,
              fontSize: "var(--text-sm)",
            }}
          >
            <span style={{ minWidth: 0 }}>
              Analyzing onchain PnL, bot signals, equity curve & peer benchmark for{" "}
              <span className="mono text-cyan">{shortAddress(addressParam, 6, 6)}</span>...
            </span>
            <span className="mono num text-cyan">{Math.round(progress)}%</span>
          </div>
          <div className="progress-bar" style={{ height: 10 }}>
            <div
              className="progress-fill"
              style={{
                width: `${Math.min(100, Math.round(progress))}%`,
                transition: "width 180ms ease-out",
              }}
            />
          </div>
          <div className="caption">
            Fetching CoinGecko Onchain wallet PnL, DEX swap history, SPL holdings, and running
            anti-bot & negative-skew diagnostics.
          </div>
        </section>
      ) : null}

      {/* Error State */}
      {error && !loading ? (
        <section className="card empty-state" style={{ gap: 12 }}>
          <div className="text-short" style={{ fontWeight: 600 }}>
            Diagnostic unavailable
          </div>
          <p className="text-muted" style={{ margin: 0 }}>
            {error}
          </p>
          {addressParam ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setReloadSeq((n) => n + 1)}
            >
              Retry diagnostic
            </button>
          ) : null}
        </section>
      ) : null}

      {/* Full Wallet Diagnostic Report */}
      {data && !loading ? (
        <>
          {/* Report Header */}
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="title-lg mono">
                    {shortAddress(data.walletAddress, 6, 6)}
                  </span>
                  <EpistemicVerdictBadge verdict={data.score.epistemicVerdict} />
                  <TierBadge tier={data.score.tier} />
                  {vMeta ? <Pill tone={vMeta.tone}>{vMeta.label}</Pill> : null}
                </div>
                <div className="meta-strip">
                  <span>
                    {resolveArchetypeLabel(data.score.leakArchetype, data.archetypeLabel)}
                  </span>
                  <span>
                    Diagnosed {formatRelativeTime(data.diagnosedAt)}
                    {data.cached ? " (cached)" : ""}
                  </span>
                  <Link
                    href={`/wallet?address=${encodeURIComponent(data.walletAddress)}`}
                    className="text-cyan"
                  >
                    Open full wallet profile →
                  </Link>
                  <a
                    href={solscanAccountUrl(data.walletAddress)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mono"
                  >
                    Solscan ↗
                  </a>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-end",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => void handleCopyShareLink()}
                  >
                    {copyStatus === "copied" ? "Copied!" : "Copy share link"}
                  </button>
                  {xIntentUrl ? (
                    <a
                      href={xIntentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost"
                    >
                      Share on X
                    </a>
                  ) : null}
                </div>
                {copyStatus === "failed" ? (
                  <span className="text-amber" style={{ fontSize: "var(--text-sm)" }}>
                    Copy failed. Copy the URL from the address bar
                  </span>
                ) : null}
              </div>
            </div>

            {/* Epistemic Ledger Audit Strip */}
            <div className="stat-strip">
              <div className="stat-cell">
                <div className="kpi-label">Ledger coverage</div>
                <div
                  className={`stat-value mono num ${
                    data.score.ledgerCoverageBps == null ||
                    !Number.isFinite(data.score.ledgerCoverageBps)
                      ? "text-muted"
                      : data.score.ledgerCoverageBps >= 7500
                        ? "text-long"
                        : "text-amber"
                  }`}
                >
                  {formatBpsAsPct(data.score.ledgerCoverageBps)}
                </div>
                <div className="kpi-sub">
                  {data.score.epistemicVerdict === "PARTIAL_OFF_DEX" ||
                  (data.score.ledgerCoverageBps != null &&
                    Number.isFinite(data.score.ledgerCoverageBps) &&
                    data.score.ledgerCoverageBps < 7500)
                    ? "Transfer-blind off-DEX inventory warning"
                    : "DEX-matched cost basis"}
                </div>
              </div>
              <div className="stat-cell">
                <div className="kpi-label">Top-1 concentration</div>
                <div
                  className={`stat-value mono num ${
                    data.score.top1ConcentrationBps == null ||
                    !Number.isFinite(data.score.top1ConcentrationBps)
                      ? "text-muted"
                      : data.score.top1ConcentrationBps > 5000
                        ? "text-short"
                        : data.score.top1ConcentrationBps > 3500
                          ? "text-amber"
                          : "text-long"
                  }`}
                >
                  {formatBpsAsPct(data.score.top1ConcentrationBps)}
                </div>
                <div className="kpi-sub">Largest single-token PnL share</div>
              </div>
              <div className="stat-cell">
                <div className="kpi-label">14d closed lots &amp; G2</div>
                <div className="stat-value mono num">
                  {data.score.recentClosedLots14d != null &&
                  Number.isFinite(data.score.recentClosedLots14d)
                    ? data.score.recentClosedLots14d
                    : "—"}
                </div>
                <div className="kpi-sub">
                  G2 currency:{" "}
                  <span
                    className={`mono ${
                      data.score.g2CurrencyStatus === "PASS"
                        ? "text-long"
                        : data.score.g2CurrencyStatus === "FAIL"
                          ? "text-short"
                          : "text-muted"
                    }`}
                  >
                    {data.score.g2CurrencyStatus ?? "UNMEASURED"}
                  </span>
                </div>
              </div>
              <div className="stat-cell">
                <div className="kpi-label">RPC held-bag MTM</div>
                <div
                  className={`stat-value mono num ${
                    data.score.heldBagMtmStatus === "VERIFIED"
                      ? (data.score.heldBagDrawdownBps ?? 0) >= 2500
                        ? "text-short"
                        : "text-long"
                      : "text-muted"
                  }`}
                >
                  {data.score.heldBagMtmStatus === "VERIFIED"
                    ? formatBpsAsPct(data.score.heldBagDrawdownBps)
                    : "Unmeasured"}
                </div>
                <div className="kpi-sub">
                  {data.score.heldBagMtmStatus === "VERIFIED"
                    ? `RPC MTM ${formatSignedUsd(data.score.verifiedHeldUnrealizedPnlUsd)}`
                    : data.score.unpricedHeldCostUsd && data.score.unpricedHeldCostUsd > 0
                      ? `Unpriced cost ${formatCompactUsd(data.score.unpricedHeldCostUsd)}`
                      : "RPC MTM not verified"}
                </div>
              </div>
            </div>

            {data.score.epistemicVerdict === "PARTIAL_OFF_DEX" ||
            data.score.heldBagMtmStatus === "UNMEASURED" ? (
              <div className="alert-callout alert-callout-warn" style={{ padding: "10px 14px", gap: 6 }}>
                {data.score.epistemicVerdict === "PARTIAL_OFF_DEX" ? (
                  <div>
                    <strong className="text-amber">Transfer-blind off-DEX inventory detected: </strong>
                    <span className="text-muted" style={{ fontSize: "var(--text-sm)" }}>
                      A material share of sold tokens arrived via wallet transfers or CEX withdrawals
                      rather than observed DEX buys; realized PnL and held-bag drawdown cannot be
                      verified as pure on-chain DEX alpha.
                    </span>
                  </div>
                ) : null}
                {data.score.heldBagMtmStatus === "UNMEASURED" ? (
                  <div>
                    <strong className="text-amber">RPC held-bag mark-to-market is UNMEASURED: </strong>
                    <span className="text-muted" style={{ fontSize: "var(--text-sm)" }}>
                      Open token bags could not be fully mark-to-market priced against Mainnet RPC +
                      Jupiter; unrealized drawdown may be understated.
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* SolaSwarm Insight Callout */}
            <div className="alert-callout" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="title-lg">{data.insight.headline}</div>
              {data.insight.chips.length > 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {data.insight.chips.map((chip) => (
                    <Pill key={chip.label} tone={chip.tone}>
                      {chip.label}
                    </Pill>
                  ))}
                </div>
              ) : null}
              {data.insight.subInsights.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
                  {data.insight.subInsights.map((line) => (
                    <li key={line} className="text-muted">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </section>

          {/* 4 KPI Blocks */}
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">Realized PnL</div>
              <div
                className={`kpi-value mono num ${
                  data.score.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                }`}
              >
                {formatSignedUsd(data.score.realizedPnlUsd)}
              </div>
              <div
                className="kpi-sub"
                title="Legacy composite score retained only for historical reference"
              >
                Legacy score:{" "}
                {Number.isFinite(data.score.skillScore)
                  ? data.score.skillScore.toFixed(1)
                  : "—"}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Unrealized PnL</div>
              <div
                className={`kpi-value mono num ${
                  (data.score.verifiedHeldUnrealizedPnlUsd ?? data.score.unrealizedPnlUsd) >= 0
                    ? "text-long"
                    : "text-short"
                }`}
              >
                {formatSignedUsd(
                  data.score.verifiedHeldUnrealizedPnlUsd ?? data.score.unrealizedPnlUsd,
                )}
              </div>
              <div className="kpi-sub">
                {data.score.heldBagMtmStatus === "VERIFIED"
                  ? "RPC-verified held MTM"
                  : `Missing tail loss: ${formatCompactUsd(data.score.missingTailLossUsd)}`}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Skill: WR / record / PF</div>
              <div className="kpi-value mono num text-cyan">
                {formatPct(data.score.winRate * 100)} · {formatProfitFactor(data.score.profitFactor)}
              </div>
              <div className="kpi-sub">
                {data.score.winningTokens}W / {data.score.losingTokens}L ({data.score.decidedTokens}{" "}
                decided · Wilson LB {formatPct(data.score.wilsonLowerBound * 100)})
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Execution & hygiene</div>
              <div className="kpi-value mono num">
                {formatDurationSec(data.score.measuredHoldSec ?? data.score.avgHoldSec)}
              </div>
              <div className="kpi-sub">
                {formatTradesPerDay(data.score.tradesPerDay)} · off-DEX taint{" "}
                {formatPct(data.score.offDexTaintPct * 100)}
              </div>
            </div>
          </section>

          {/* HyprSwarm Diagnostic Parity: Expectancy, Streaks & Win Rate by Position Size */}
          <section className="grid-3">
            {/* Expectancy KPI Card */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h2 className="card-title">Expectancy per decided token</h2>
                <Pill tone={data.expectancy.expectancyUsd >= 0 ? "good" : "bad"}>
                  {data.expectancy.payoffRatio !== null &&
                  Number.isFinite(data.expectancy.payoffRatio)
                    ? `${data.expectancy.payoffRatio.toFixed(2)}x payoff`
                    : "Payoff —"}
                </Pill>
              </div>
              <div
                className={`kpi-value mono num ${
                  data.expectancy.expectancyUsd >= 0 ? "text-long" : "text-short"
                }`}
              >
                {formatSignedUsd(data.expectancy.expectancyUsd)}
              </div>
              <div className="stat-strip stat-strip-2" style={{ marginTop: "auto" }}>
                <div className="stat-cell">
                  <div className="kpi-label">Avg win</div>
                  <div className="stat-value text-long">
                    {formatSignedUsd(data.expectancy.avgWinUsd)}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Avg loss</div>
                  <div className="stat-value text-short">
                    {Math.abs(data.expectancy.avgLossUsd) > 0
                      ? formatSignedUsd(-Math.abs(data.expectancy.avgLossUsd))
                      : "$0.00"}
                  </div>
                </div>
              </div>
            </div>

            {/* Capital & Risk Streaks Card */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h2 className="card-title">Capital & risk streaks</h2>
                <Pill
                  tone={
                    data.streaks.currentStreak > 0
                      ? "good"
                      : data.streaks.currentStreak < 0
                        ? "bad"
                        : "neutral"
                  }
                >
                  Now:{" "}
                  {data.streaks.currentStreak > 0
                    ? `${data.streaks.currentStreak}W`
                    : data.streaks.currentStreak < 0
                      ? `${Math.abs(data.streaks.currentStreak)}L`
                      : "0"}
                </Pill>
              </div>
              <div
                className="stat-strip"
                style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: "auto" }}
              >
                <div className="stat-cell">
                  <div className="kpi-label">Best win</div>
                  <div className="stat-value text-long">{data.streaks.bestWinStreak}W</div>
                  <div className="kpi-sub">Consecutive</div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Worst loss</div>
                  <div className="stat-value text-short">{data.streaks.worstLossStreak}L</div>
                  <div className="kpi-sub">Consecutive</div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Current</div>
                  <div
                    className={`stat-value ${
                      data.streaks.currentStreak > 0
                        ? "text-long"
                        : data.streaks.currentStreak < 0
                          ? "text-short"
                          : "text-muted"
                    }`}
                  >
                    {data.streaks.currentStreak > 0
                      ? `${data.streaks.currentStreak}W`
                      : data.streaks.currentStreak < 0
                        ? `${Math.abs(data.streaks.currentStreak)}L`
                        : "0"}
                  </div>
                  <div className="kpi-sub">Active run</div>
                </div>
              </div>
            </div>

            {/* Win Rate by Position Size Card */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h2 className="card-title">Win rate by position size</h2>
                <span className="caption">Decided buckets</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {data.winRateBySize.map((bucket) => {
                  const wrPct = Math.max(0, Math.min(100, bucket.winRate * 100));
                  return (
                    <div
                      key={bucket.bucket}
                      style={{ display: "flex", flexDirection: "column", gap: 4 }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: "var(--text-sm)",
                          gap: 8,
                        }}
                      >
                        <span className="mono" style={{ fontWeight: 600 }}>
                          {bucket.bucket}{" "}
                          <span className="text-muted" style={{ fontWeight: 400 }}>
                            ({bucket.decided})
                          </span>
                        </span>
                        <span style={{ display: "inline-flex", gap: 8 }} className="mono num">
                          <span className="text-cyan">
                            {bucket.decided > 0 ? formatPct(wrPct) : "—"}
                          </span>
                          <span
                            className={
                              bucket.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                            }
                          >
                            {formatSignedUsd(bucket.realizedPnlUsd)}
                          </span>
                        </span>
                      </div>
                      <div className="progress-bar" style={{ height: 6 }}>
                        <div
                          className="progress-fill"
                          style={{
                            width: `${bucket.decided > 0 ? wrPct : 0}%`,
                            background:
                              wrPct >= 50
                                ? "var(--long)"
                                : wrPct >= 35
                                  ? "var(--amber)"
                                  : "var(--short)",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Equity Curve Chart */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Cumulative realized equity curve & drawdown</h2>
                <p className="caption" style={{ margin: "2px 0 0" }}>
                  Ordered token-by-token realized PnL progression
                </p>
              </div>
            </div>
            <EquityCurveChart points={data.equityCurve} />
          </section>

          {/* Edge Scorecard & Peer Benchmark + Activity Heatmap */}
          <section className="grid-2">
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Edge scorecard: you vs ACTIVE_VERIFIED cohort</h2>
                  <p className="caption" style={{ margin: "2px 0 0" }}>
                    {data.peerComparison.cohortSize > 0
                      ? `Benchmarked against ${data.peerComparison.cohortSize} active verified Solana human wallets`
                      : "0 wallets currently clear ACTIVE_VERIFIED gates — peer cohort medians unmeasured"}
                  </p>
                </div>
              </div>

              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th className="num">This wallet</th>
                      <th className="num">Verified cohort median</th>
                      <th className="num">Edge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const hasPeerCohort = data.peerComparison.cohortSize > 0;
                      const peerPf =
                        hasPeerCohort &&
                        data.peerComparison.cohortMedianProfitFactor !== null &&
                        Number.isFinite(data.peerComparison.cohortMedianProfitFactor)
                          ? data.peerComparison.cohortMedianProfitFactor
                          : null;
                      const walletPf =
                        data.score.profitFactor !== null &&
                        Number.isFinite(data.score.profitFactor)
                          ? data.score.profitFactor
                          : null;
                      const holdSec = data.score.measuredHoldSec ?? data.score.avgHoldSec;
                      return (
                        <>
                          <tr>
                            <td>Win rate</td>
                            <td className="mono num">{formatPct(data.score.winRate * 100)}</td>
                            <td className="mono num text-muted">
                              {hasPeerCohort
                                ? formatPct(data.peerComparison.cohortMedianWinRate * 100)
                                : "—"}
                            </td>
                            <td
                              className={`mono num ${
                                !hasPeerCohort
                                  ? "text-muted"
                                  : data.score.winRate >= data.peerComparison.cohortMedianWinRate
                                    ? "text-long"
                                    : "text-short"
                              }`}
                            >
                              {hasPeerCohort
                                ? formatPct(
                                    (data.score.winRate -
                                      data.peerComparison.cohortMedianWinRate) *
                                      100,
                                    true,
                                  )
                                : "Awaiting cohort"}
                            </td>
                          </tr>
                          <tr>
                            <td>Profit factor</td>
                            <td className="mono num">{formatProfitFactor(walletPf)}</td>
                            <td className="mono num text-muted">
                              {formatProfitFactor(peerPf)}
                            </td>
                            <td
                              className={`mono num ${
                                walletPf === null || peerPf === null
                                  ? "text-muted"
                                  : walletPf >= peerPf
                                    ? "text-long"
                                    : "text-short"
                              }`}
                            >
                              {walletPf !== null && peerPf !== null
                                ? `${walletPf >= peerPf ? "+" : ""}${(walletPf - peerPf).toFixed(2)}x`
                                : hasPeerCohort
                                  ? "—"
                                  : "Awaiting cohort"}
                            </td>
                          </tr>
                          <tr>
                            <td>Realized PnL</td>
                            <td
                              className={`mono num ${
                                data.score.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                              }`}
                            >
                              {formatSignedUsd(data.score.realizedPnlUsd)}
                            </td>
                            <td className="mono num text-muted">
                              {hasPeerCohort
                                ? formatSignedUsd(data.peerComparison.cohortMedianRealizedPnlUsd)
                                : "—"}
                            </td>
                            <td
                              className={`mono num ${
                                !hasPeerCohort
                                  ? "text-muted"
                                  : data.score.realizedPnlUsd >=
                                      data.peerComparison.cohortMedianRealizedPnlUsd
                                    ? "text-long"
                                    : "text-short"
                              }`}
                            >
                              {!hasPeerCohort
                                ? "Awaiting cohort"
                                : data.score.realizedPnlUsd >=
                                    data.peerComparison.cohortMedianRealizedPnlUsd
                                  ? "Above median"
                                  : "Below median"}
                            </td>
                          </tr>
                          <tr>
                            <td>Avg hold time</td>
                            <td className="mono num">{formatDurationSec(holdSec)}</td>
                            <td className="mono num text-muted">
                              {hasPeerCohort
                                ? formatDurationSec(data.peerComparison.cohortMedianHoldSec)
                                : "—"}
                            </td>
                            {holdSec === null || !Number.isFinite(holdSec) ? (
                              <td className="mono num text-muted">Unmeasured</td>
                            ) : (
                              <td
                                className={`mono num ${
                                  holdSec >= 300 ? "text-long" : "text-short"
                                }`}
                              >
                                {holdSec >= 300 ? "Human cadence" : "Sub-5m bot risk"}
                              </td>
                            )}
                          </tr>
                        </>
                      );
                    })()}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">UTC trade activity heatmap (7×24)</h2>
                  <p className="caption" style={{ margin: "2px 0 0" }}>
                    Human sleep cycles show diurnal gaps; 24/7 flat bands flag automated bots
                  </p>
                </div>
              </div>
              <ActivityHeatmap cells={data.activityHeatmap} />
            </div>
          </section>

          {/* Tab Strip: Per-Token Skill | Trade History | Open Holdings */}
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="tab-strip">
              <button
                type="button"
                className={`tab-btn ${activeTab === "skill" ? "tab-btn-active" : ""}`}
                onClick={() => setActiveTab("skill")}
              >
                Overview: per-token skill ({data.perTokenSkill.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "history" ? "tab-btn-active" : ""}`}
                onClick={() => setActiveTab("history")}
              >
                Trade history ({data.tradeHistory.recent.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "holdings" ? "tab-btn-active" : ""}`}
                onClick={() => setActiveTab("holdings")}
              >
                Open holdings ({data.holdings.length})
              </button>
            </div>

            {activeTab === "skill" ? (
              data.perTokenSkill.length === 0 ? (
                <div className="empty-state">No per-token realized skill records found.</div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Token</th>
                        <th>Class</th>
                        <th className="num">Buys / sells</th>
                        <th className="num">Volume (USD)</th>
                        <th className="num">Realized PnL</th>
                        <th className="num">Unrealized PnL</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.perTokenSkill.map((row) => (
                        <tr key={row.mint}>
                          <td>
                            <Link
                              href={`/token?mint=${encodeURIComponent(row.mint)}`}
                              style={{ fontWeight: 600 }}
                            >
                              {row.symbol}
                            </Link>
                            <div className="mono caption">
                              {shortAddress(row.mint)}
                            </div>
                          </td>
                          <td>
                            {row.assetClass === "rwa" ? (
                              <span className="text-cyan">RWA</span>
                            ) : row.assetClass === "stable" ? (
                              <span className="text-muted">Stable</span>
                            ) : (
                              <span className="text-muted">Crypto</span>
                            )}
                          </td>
                          <td className="mono num">
                            {row.buys} / {row.sells}
                          </td>
                          <td className="mono num">{formatCompactUsd(row.volumeUsd)}</td>
                          <td
                            className={`mono num ${
                              row.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                            }`}
                          >
                            {formatSignedUsd(row.realizedPnlUsd)}
                          </td>
                          <td
                            className={`mono num ${
                              row.unrealizedPnlUsd >= 0 ? "text-long" : "text-short"
                            }`}
                          >
                            {formatSignedUsd(row.unrealizedPnlUsd)}
                          </td>
                          <td>
                            {(() => {
                              const statusMeta = tokenStatusMeta(row.status);
                              return <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>;
                            })()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}

            {activeTab === "history" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="tab-strip">
                  <button
                    type="button"
                    className={`tab-btn ${historyTab === "recent" ? "tab-btn-active" : ""}`}
                    onClick={() => setHistoryTab("recent")}
                  >
                    Recent ({data.tradeHistory.recent.length})
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${historyTab === "wins" ? "tab-btn-active" : ""}`}
                    onClick={() => setHistoryTab("wins")}
                  >
                    Biggest wins ({data.tradeHistory.biggestWins.length})
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${historyTab === "losses" ? "tab-btn-active" : ""}`}
                    onClick={() => setHistoryTab("losses")}
                  >
                    Biggest losses ({data.tradeHistory.biggestLosses.length})
                  </button>
                </div>

                {historyTab === "recent" ? (
                  data.tradeHistory.recent.length === 0 ? (
                    <div className="empty-state">No recent trades recorded.</div>
                  ) : (
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Side</th>
                            <th>Token</th>
                            <th className="num">Volume (USD)</th>
                            <th>DEX</th>
                            <th>Flag</th>
                            <th>Tx</th>
                            <th className="num">Time</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.tradeHistory.recent.map((t, idx) => (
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
                  )
                ) : null}

                {historyTab === "wins" ? (
                  data.tradeHistory.biggestWins.length === 0 ? (
                    <div className="empty-state">No winning tokens recorded.</div>
                  ) : (
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Token</th>
                            <th className="num">Realized profit</th>
                            <th className="num">Volume (USD)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.tradeHistory.biggestWins.map((w) => (
                            <tr key={w.mint}>
                              <td>
                                <Link
                                  href={`/token?mint=${encodeURIComponent(w.mint)}`}
                                  style={{ fontWeight: 600 }}
                                >
                                  {w.symbol}
                                </Link>
                                <div className="mono caption">
                                  {shortAddress(w.mint)}
                                </div>
                              </td>
                              <td className="mono num text-long">
                                {formatSignedUsd(w.realizedPnlUsd)}
                              </td>
                              <td className="mono num">{formatCompactUsd(w.volumeUsd)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : null}

                {historyTab === "losses" ? (
                  data.tradeHistory.biggestLosses.length === 0 ? (
                    <div className="empty-state">No losing tokens recorded.</div>
                  ) : (
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Token</th>
                            <th className="num">Realized loss</th>
                            <th className="num">Volume (USD)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.tradeHistory.biggestLosses.map((l) => (
                            <tr key={l.mint}>
                              <td>
                                <Link
                                  href={`/token?mint=${encodeURIComponent(l.mint)}`}
                                  style={{ fontWeight: 600 }}
                                >
                                  {l.symbol}
                                </Link>
                                <div className="mono caption">
                                  {shortAddress(l.mint)}
                                </div>
                              </td>
                              <td className="mono num text-short">
                                {formatSignedUsd(l.realizedPnlUsd)}
                              </td>
                              <td className="mono num">{formatCompactUsd(l.volumeUsd)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : null}
              </div>
            ) : null}

            {activeTab === "holdings" ? (
              data.holdings.length === 0 ? (
                <div className="empty-state">No open SPL token holdings reported.</div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Token</th>
                        <th className="num">Balance</th>
                        <th className="num">Value (USD)</th>
                        <th className="num">24h change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.holdings.map((h) => {
                        const pctTone =
                          h.h24PriceChangePercentage === null
                            ? "text-muted"
                            : h.h24PriceChangePercentage >= 0
                              ? "text-long"
                              : "text-short";
                        return (
                          <tr key={h.mint}>
                            <td>
                              <Link
                                href={`/token?mint=${encodeURIComponent(h.mint)}`}
                                style={{ fontWeight: 600 }}
                              >
                                {h.symbol}
                              </Link>
                              <div className="mono caption">
                                {shortAddress(h.mint)}
                              </div>
                            </td>
                            <td className="mono num">
                              {h.balanceUi.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                            </td>
                            <td className="mono num">{formatCompactUsd(h.valueUsd)}</td>
                            <td className={`mono num ${pctTone}`}>
                              {formatPct(h.h24PriceChangePercentage, true)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}
          </section>

          <ProvenanceFooter provenance={data.provenance} />
        </>
      ) : null}
    </div>
  );
}

export default function DiagnosePage() {
  return (
    <Suspense fallback={<div className="card skeleton">Loading wallet diagnostic...</div>}>
      <DiagnoseClient />
    </Suspense>
  );
}
