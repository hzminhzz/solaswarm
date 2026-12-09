"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopyGuardBadge } from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import {
  fetchRwas,
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatUsd,
  getApiBaseUrl,
  shortAddress,
} from "@/lib/api";
import {
  collectHumanControls,
  humanizeReason,
  humanizeTokenProgram,
} from "@/lib/copy";
import type { RwaAssetRow, RwasResponse } from "@/lib/types";

type RwaCategoryFilter = "all" | RwaAssetRow["category"];

const CATEGORY_TABS: ReadonlyArray<{ readonly id: RwaCategoryFilter; readonly label: string }> = [
  { id: "all", label: "All assets" },
  { id: "tokenized-equity", label: "Tokenized equities" },
  { id: "tokenized-etf", label: "Tokenized ETFs" },
  { id: "commodity", label: "Commodities" },
  { id: "treasury", label: "Treasuries" },
];

const SECURITIZE_NVDA_MINT = "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";

function IssuerControls({ asset }: { asset: RwaAssetRow }) {
  const cg = asset.copyGuard;
  const controls = collectHumanControls(cg);
  const programLabel = humanizeTokenProgram(cg.tokenProgramLabel);
  const isBlocking = cg.verdict === "BLOCKED" || asset.isNegativeControl;
  const blockReason = !isBlocking
    ? null
    : cg.defaultAccountStateFrozen
      ? "KYC-locked — non-verified wallets cannot receive or swap"
      : cg.reasons[0]
        ? humanizeReason(cg.reasons[0])
        : (controls[0] ?? "Blocked by TradeGuard");

  if (controls.length === 0) {
    if (cg.verdict === "UNMEASURED") {
      return (
        <div className="meta-strip" style={{ flex: "1 1 260px" }}>
          <span className="text-muted">
            <span className="status-dot" aria-hidden="true" />
            Quote unmeasured — verify route before sizing
          </span>
          <span>{programLabel}</span>
        </div>
      );
    }
    return (
      <div className="meta-strip" style={{ flex: "1 1 260px" }}>
        <span className="text-long">
          <span className="status-dot status-dot-good" aria-hidden="true" />
          No restrictive issuer controls
        </span>
        <span>{programLabel}</span>
      </div>
    );
  }

  const countLabel = `${controls.length} issuer control${controls.length === 1 ? "" : "s"}`;

  return (
    <details className="issuer-disclosure">
      <summary>
        {blockReason ? (
          <span className="issuer-block-reason">
            <span className="status-dot status-dot-bad" aria-hidden="true" />
            {blockReason}
          </span>
        ) : null}
        <span className="meta-strip">
          <span>{countLabel}</span>
          <span>{programLabel}</span>
        </span>
        <span className="issuer-inspect">
          Inspect
          <span className="issuer-chevron" aria-hidden="true">
            ▾
          </span>
        </span>
      </summary>
      <div className="issuer-body">
        <ul className={`control-list ${blockReason ? "control-list-bad" : ""}`}>
          {controls.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function impactTone(bps: number | null): string {
  if (bps === null) return "text-muted";
  if (bps <= 120) return "text-long";
  if (bps <= 250) return "text-amber";
  return "text-short";
}

export default function RwasPage() {
  const [data, setData] = useState<RwasResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<RwaCategoryFilter>("all");
  const [apiBase, setApiBase] = useState<string>(getApiBaseUrl);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setApiBase(getApiBaseUrl());
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRwas();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tokenized asset markets.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredAssets = useMemo(() => {
    if (!data) return [];
    if (category === "all") return data.assets;
    return data.assets.filter((a) => a.category === category);
  }, [data, category]);

  const negativeControl = useMemo(
    () => data?.assets.find((a) => a.isNegativeControl) ?? null,
    [data],
  );

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 120 }} />
        <div className="grid-3">
          <div className="card skeleton" style={{ height: 220 }} />
          <div className="card skeleton" style={{ height: 220 }} />
          <div className="card skeleton" style={{ height: 220 }} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Tokenized markets unavailable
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

  const isOpen = data.marketHoursStatus === "US Equities Open";
  const blockedControls = negativeControl ? collectHumanControls(negativeControl.copyGuard) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header */}
      <section className="card" style={{ gap: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 500px" }}>
            <h1 className="hero-title">Tokenized stocks and real-world assets on Solana</h1>
            <p className="hero-sub">
              24/7 on-chain liquidity with live round-trip execution cost, automatic stock-split
              adjustments, and issuer control checks before you trade. Spreads typically widen
              outside US market hours.
            </p>
            <div className="meta-strip mono">
              <span className={isOpen ? "text-long" : "text-amber"}>
                <span
                  className={`status-dot ${isOpen ? "status-dot-good" : "status-dot-warn"}`}
                  aria-hidden="true"
                />
                {data.marketHoursStatus}
              </span>
              <span>24/7 Solana on-chain liquidity</span>
            </div>
          </div>

          <Link href="/token" className="btn btn-primary">
            Open Trade Terminal →
          </Link>
        </div>

        <div className="tab-strip" role="group" aria-label="Asset category filter">
          {CATEGORY_TABS.map((tab) => {
            const count =
              tab.id === "all"
                ? data.assets.length
                : data.assets.filter((a) => a.category === tab.id).length;
            return (
              <button
                key={tab.id}
                type="button"
                className={`tab-btn ${category === tab.id ? "tab-btn-active" : ""}`}
                aria-pressed={category === tab.id}
                onClick={() => setCategory(tab.id)}
              >
                {tab.label}
                <span className="mono num" style={{ color: "var(--ink-dim)" }}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Safety Block Example (Securitize NVDA) */}
      {negativeControl ? (
        <section className="card callout-critical">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 14,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 820, minWidth: 0 }}>
              <h2 className="title-lg">
                {negativeControl.symbol} · Securitize Tokenized NVDA{" "}
                <span className="text-muted" style={{ fontWeight: 500 }}>
                  ({negativeControl.issuer})
                </span>
              </h2>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <CopyGuardBadge verdict={negativeControl.copyGuard.verdict} />
                <div className="meta-strip">
                  <span className="text-short">Live safety check</span>
                  <span className="text-short">KYC-locked</span>
                  <span>{humanizeTokenProgram(negativeControl.copyGuard.tokenProgramLabel)}</span>
                </div>
              </div>
              <p className="text-muted" style={{ margin: 0, maxWidth: "65ch" }}>
                TradeGuard reads live on-chain mint rules instead of relying on static allowlists.
                Standard wallets cannot receive or swap KYC-locked tokens — the swap reverts
                on-chain even when aggregators quote a tight spread. TradeGuard blocks buys
                automatically before you sign.
              </p>
              {blockedControls.length > 0 ? (
                <ul className="control-list control-list-bad">
                  {blockedControls.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : null}
              <details className="issuer-disclosure" style={{ flex: "0 0 auto" }}>
                <summary>
                  <span className="issuer-inspect">
                    View on-chain technical receipt
                    <span className="issuer-chevron" aria-hidden="true">
                      ▾
                    </span>
                  </span>
                </summary>
                <div className="issuer-body">
                  <div className="meta-strip mono">
                    <span>Program: {negativeControl.copyGuard.tokenProgramLabel}</span>
                    <span>Mint: {negativeControl.mint}</span>
                    {negativeControl.copyGuard.extensionKinds.length > 0 ? (
                      <span>Extensions: {negativeControl.copyGuard.extensionKinds.join(", ")}</span>
                    ) : null}
                  </div>
                </div>
              </details>
            </div>
            <Link
              href={`/token?mint=${encodeURIComponent(negativeControl.mint)}`}
              className="text-link"
            >
              Inspect in Terminal →
            </Link>
          </div>
        </section>
      ) : null}

      {/* Curated RWA Cards */}
      <section className="grid-2">
        {filteredAssets.map((asset) => {
          const cg = asset.copyGuard;
          const changeTone =
            asset.priceChangePct24h === null
              ? "text-muted"
              : asset.priceChangePct24h >= 0
                ? "text-long"
                : "text-short";

          return (
            <article
              key={asset.mint}
              className="card"
              style={{
                gap: 12,
                borderColor: asset.isNegativeControl ? "var(--short-border)" : undefined,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  <h2 className="title-lg">
                    <Link href={`/token?mint=${encodeURIComponent(asset.mint)}`}>{asset.symbol}</Link>
                  </h2>
                  <div className="meta-strip">
                    {asset.isNegativeControl ? (
                      <span className="text-short">KYC-locked</span>
                    ) : null}
                    <span style={{ color: "var(--ink)" }}>{asset.issuer}</span>
                    <span>{asset.name}</span>
                    <span className="mono">{asset.underlyingTicker}</span>
                    <span className="mono" style={{ color: "var(--ink-dim)" }}>
                      {shortAddress(asset.mint)}
                    </span>
                  </div>
                </div>
                <CopyGuardBadge verdict={cg.verdict} compact />
              </div>

              <div className="stat-strip">
                <div className="stat-cell">
                  <div className="kpi-label">Price</div>
                  <div className="stat-value">
                    {asset.priceUsd !== null ? formatUsd(asset.priceUsd) : "—"}
                  </div>
                  <div className={`kpi-sub mono num ${changeTone}`}>
                    {asset.priceChangePct24h !== null
                      ? `${asset.priceChangePct24h >= 0 ? "+" : ""}${asset.priceChangePct24h.toFixed(2)}%`
                      : "—"}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Liquidity</div>
                  <div className="stat-value">
                    {asset.reserveInUsd !== null ? formatCompactUsd(asset.reserveInUsd) : "—"}
                  </div>
                  <div className="kpi-sub mono num">
                    Vol {asset.volume24hUsd !== null ? formatCompactUsd(asset.volume24hUsd) : "—"}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Round-trip cost</div>
                  <div className={`stat-value ${impactTone(asset.roundTripImpactBps)}`}>
                    {asset.roundTripImpactBps !== null ? formatBps(asset.roundTripImpactBps) : "—"}
                  </div>
                  <div className="kpi-sub">
                    {cg.depthClip10kImpactBps !== undefined && cg.depthClip10kImpactBps !== null
                      ? `$10K size: ${formatBps(cg.depthClip10kImpactBps)}`
                      : "Jupiter route"}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Split multiplier</div>
                  <div className="stat-value">
                    {cg.scaledUiMultiplier !== null ? formatMultiplier(cg.scaledUiMultiplier) : "1x"}
                  </div>
                  <div
                    className="kpi-sub"
                    style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                    title={asset.marketHoursStatus}
                  >
                    {asset.marketHoursStatus}
                  </div>
                </div>
              </div>

              <div className="rwa-card-foot">
                <IssuerControls asset={asset} />
                <div style={{ display: "inline-flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <TradeTrigger
                    tokenMint={asset.mint}
                    symbol={asset.symbol}
                    priceUsd={asset.priceUsd}
                    initialAssessment={asset.copyGuard}
                    label={
                      asset.copyGuard.verdict === "BLOCKED"
                        ? "Inspect block"
                        : asset.copyGuard.verdict === "UNMEASURED"
                          ? "Check quote"
                          : `Buy ${asset.symbol}`
                    }
                    variant={
                      asset.copyGuard.verdict === "BLOCKED" ||
                      asset.copyGuard.verdict === "UNMEASURED"
                        ? "inline"
                        : "primary"
                    }
                  />
                  <Link href={`/token?mint=${encodeURIComponent(asset.mint)}`} className="text-link">
                    Trade →
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Compact Agent API Disclosure */}
      <section className="card" style={{ paddingBlock: 12 }}>
        <details className="issuer-disclosure" style={{ flex: "0 0 auto", width: "100%" }}>
          <summary style={{ justifyContent: "space-between" }}>
            <span style={{ color: "var(--ink)", fontWeight: 500 }}>
              Automate pre-trade asset checks via{" "}
              <span className="mono">POST /v1/copyguard/audit</span>
            </span>
            <span className="issuer-inspect">
              Agent API
              <span className="issuer-chevron" aria-hidden="true">
                ▾
              </span>
            </span>
          </summary>

          <div className="issuer-body">
            {(() => {
              const targetMint = negativeControl?.mint ?? SECURITIZE_NVDA_MINT;
              const auditEndpoint = `${apiBase}/v1/copyguard/audit`;
              const schemaEndpoint = `${apiBase}/v1/copyguard/schema`;
              const curlCmd = [
                `curl -sS -X POST ${auditEndpoint} \\`,
                `  -H "Content-Type: application/json" \\`,
                `  -d '{"tokenMint":"${targetMint}","tradeSizeUsd":2000}'`,
              ].join("\n");

              const handleCopy = async () => {
                try {
                  await navigator.clipboard.writeText(curlCmd);
                  setCopiedCurl(true);
                  if (copyTimerRef.current) {
                    clearTimeout(copyTimerRef.current);
                  }
                  copyTimerRef.current = setTimeout(() => setCopiedCurl(false), 2000);
                } catch {
                  // Ignore clipboard errors in restricted contexts.
                }
              };

              return (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="caption">
                      Sample target: Securitize NVDA (
                      <span className="mono">{shortAddress(targetMint)}</span>)
                    </span>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        className="wallet-drawer-copy-btn"
                        onClick={() => void handleCopy()}
                      >
                        {copiedCurl ? "Copied" : "Copy curl"}
                      </button>
                      <a
                        href={schemaEndpoint}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-link mono"
                      >
                        GET /v1/copyguard/schema ↗
                      </a>
                    </div>
                  </div>

                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: 10,
                      borderRadius: 6,
                      backgroundColor: "var(--bg-canvas)",
                      border: "1px solid var(--border)",
                      fontSize: "var(--text-sm)",
                      color: "var(--ink-muted)",
                      overflowX: "auto",
                      maxWidth: "100%",
                      lineHeight: 1.5,
                    }}
                  >
                    {curlCmd}
                  </pre>

                  <div className="meta-strip">
                    <span>0 data credits per audit</span>
                    <span>Solana Mainnet RPC + Jupiter</span>
                    <span>Non-custodial</span>
                  </div>
                </>
              );
            })()}
          </div>
        </details>
      </section>

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
