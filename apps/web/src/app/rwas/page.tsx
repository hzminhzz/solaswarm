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
  sanitizeReasonText,
  shortAddress,
} from "@/lib/api";
import type { RwaAssetRow, RwasResponse } from "@/lib/types";

type RwaCategoryFilter = "all" | RwaAssetRow["category"];

const CATEGORY_TABS: ReadonlyArray<{ readonly id: RwaCategoryFilter; readonly label: string }> = [
  { id: "all", label: "All assets" },
  { id: "tokenized-equity", label: "Tokenized equities" },
  { id: "tokenized-etf", label: "Tokenized ETFs" },
  { id: "commodity", label: "Commodities" },
  { id: "treasury", label: "Treasuries" },
];

const FROZEN_BLOCK_REASON = "DefaultAccountState=Frozen: non-KYC wallets blocked";
const SECURITIZE_NVDA_MINT = "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";

interface IssuerControlSummary {
  /** De-duplicated issuer controls / restrictions (one line each). */
  readonly controls: ReadonlyArray<string>;
  /** Token-2022 extensions not already named by a control above. */
  readonly extraExtensions: ReadonlyArray<string>;
  /** Critical blocking reason surfaced even while collapsed (BLOCKED / negative control). */
  readonly blockReason: string | null;
}

function summarizeIssuerControls(asset: RwaAssetRow): IssuerControlSummary {
  const cg = asset.copyGuard;
  const controls: string[] = [];
  const seen = new Set<string>();
  const add = (text: string) => {
    const clean = sanitizeReasonText(text).trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    controls.push(clean);
  };
  const mentioned = (needle: string) =>
    controls.some((c) => c.toLowerCase().includes(needle.toLowerCase()));

  for (const restriction of cg.issuerRestrictions) add(restriction);
  if (cg.defaultAccountStateFrozen && !mentioned("defaultaccountstate")) {
    add("DefaultAccountState=Frozen");
  }
  if (cg.paused && !mentioned("paused")) add("Mint is currently paused");
  if (cg.nonTransferable && !mentioned("nontransferable")) add("NonTransferable");
  if (cg.transferFeeBps > 0 && !mentioned("transferfee")) {
    add(`TransferFee ${formatBps(cg.transferFeeBps)}`);
  }
  if (cg.dormantHookAuthority && !mentioned("hook")) {
    add(`DormantHookAuthority ${shortAddress(cg.dormantHookAuthority)}`);
  }
  if (cg.transferFeeConfigAuthority && !mentioned("feeconfig")) {
    add(`TransferFeeConfigAuthority ${shortAddress(cg.transferFeeConfigAuthority)}`);
  }

  const extraExtensions = cg.extensionKinds.filter((ext) => !mentioned(ext));

  const isBlocking = cg.verdict === "BLOCKED" || asset.isNegativeControl;
  const firstReason = cg.reasons[0];
  const blockReason = !isBlocking
    ? null
    : cg.defaultAccountStateFrozen
      ? FROZEN_BLOCK_REASON
      : firstReason !== undefined
        ? sanitizeReasonText(firstReason)
        : (controls[0] ?? "Blocked by CopyGuard");

  return { controls, extraExtensions, blockReason };
}

function IssuerControls({ asset }: { asset: RwaAssetRow }) {
  const cg = asset.copyGuard;
  const { controls, extraExtensions, blockReason } = summarizeIssuerControls(asset);
  const hasDetail = controls.length > 0 || extraExtensions.length > 0;

  if (!hasDetail) {
    if (cg.verdict === "UNMEASURED") {
      return (
        <div className="meta-strip" style={{ flex: "1 1 260px" }}>
          <span className="text-muted">
            <span className="status-dot" aria-hidden="true" />
            Quote unmeasured — verify route before sizing
          </span>
          <span>{cg.tokenProgramLabel}</span>
        </div>
      );
    }
    return (
      <div className="meta-strip" style={{ flex: "1 1 260px" }}>
        <span className="text-long">
          <span className="status-dot status-dot-good" aria-hidden="true" />
          No issuer controls
        </span>
        <span>{cg.tokenProgramLabel}</span>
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
          <span>{cg.tokenProgramLabel}</span>
          {extraExtensions.length > 0 ? (
            <span>
              {extraExtensions.length} ext{extraExtensions.length === 1 ? "" : "s"}
            </span>
          ) : null}
        </span>
        <span className="issuer-inspect">
          Inspect
          <span className="issuer-chevron" aria-hidden="true">
            ▾
          </span>
        </span>
      </summary>
      <div className="issuer-body">
        {controls.length > 0 ? (
          <ul className={`control-list ${blockReason ? "control-list-bad" : ""}`}>
            {controls.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : null}
        {extraExtensions.length > 0 ? (
          <div className="meta-strip ext-strip">
            {extraExtensions.map((ext) => (
              <span key={ext}>{ext}</span>
            ))}
          </div>
        ) : null}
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
      setError(err instanceof Error ? err.message : "Failed to load Solana RWA catalog.");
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
          RWA catalog unavailable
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Market-Hours Header */}
      <section className="card" style={{ gap: 14 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <h1 className="hero-title">Tokenized stocks and RWAs, checked before you trade</h1>
          <p className="hero-sub">
            Live liquidity, Jupiter round-trip impact, <span className="mono">ScaledUiAmount</span>{" "}
            multipliers, and Token-2022 issuer controls such as{" "}
            <span className="mono">DefaultAccountState</span>,{" "}
            <span className="mono">PermanentDelegate</span> and{" "}
            <span className="mono">TransferHook</span>. Spreads can widen after the NYSE/NASDAQ close.
          </p>
          <div className="meta-strip mono">
            <span className={isOpen ? "text-long" : "text-amber"}>
              <span
                className={`status-dot ${isOpen ? "status-dot-good" : "status-dot-warn"}`}
                aria-hidden="true"
              />
              {data.marketHoursStatus}
            </span>
            <span>24/7 Solana onchain liquidity</span>
          </div>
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

      {/* Highlighted Negative Control Callout (Securitize NVDA) */}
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
                {negativeControl.symbol} · {negativeControl.name}{" "}
                <span className="text-muted" style={{ fontWeight: 500 }}>
                  ({negativeControl.issuer})
                </span>
              </h2>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <CopyGuardBadge verdict={negativeControl.copyGuard.verdict} />
                <div className="meta-strip mono">
                  <span className="text-short">Live negative control</span>
                  {negativeControl.copyGuard.defaultAccountStateFrozen ? (
                    <span className="text-short">DefaultAccountState=Frozen</span>
                  ) : null}
                  <span>{negativeControl.copyGuard.tokenProgramLabel}</span>
                </div>
              </div>
              <p className="text-muted" style={{ margin: 0, maxWidth: "65ch" }}>
                CopyGuard reads real mainnet Token-2022 mint extensions instead of a hardcoded
                allowlist. Non-KYC wallets cannot receive or swap frozen-default mints, so CopyGuard
                blocks promotion and warns before execution.
              </p>
              {negativeControl.copyGuard.reasons.length > 0 ? (
                <ul className="control-list control-list-bad">
                  {negativeControl.copyGuard.reasons.map((r) => (
                    <li key={r}>{sanitizeReasonText(r)}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            <Link
              href={`/token?mint=${encodeURIComponent(negativeControl.mint)}`}
              className="text-link"
            >
              Inspect frozen control →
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
                      <span className="text-short">Negative control</span>
                    ) : null}
                    <span style={{ color: "var(--ink)" }}>{asset.issuer}</span>
                    <span>{asset.name}</span>
                    <span className="mono">{asset.underlyingTicker}</span>
                    <span className="mono" style={{ color: "var(--ink-dim)" }}>
                      {shortAddress(asset.mint)}
                    </span>
                  </div>
                </div>
                <CopyGuardBadge verdict={cg.verdict} />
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
                  <div className="kpi-label">Pool reserve</div>
                  <div className="stat-value">
                    {asset.reserveInUsd !== null ? formatCompactUsd(asset.reserveInUsd) : "—"}
                  </div>
                  <div className="kpi-sub mono num">
                    Vol {asset.volume24hUsd !== null ? formatCompactUsd(asset.volume24hUsd) : "—"}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">Round-trip impact</div>
                  <div className={`stat-value ${impactTone(asset.roundTripImpactBps)}`}>
                    {asset.roundTripImpactBps !== null ? formatBps(asset.roundTripImpactBps) : "—"}
                  </div>
                  <div className="kpi-sub">
                    {cg.depthClip10kImpactBps !== undefined && cg.depthClip10kImpactBps !== null
                      ? `$10K clip: ${formatBps(cg.depthClip10kImpactBps)}`
                      : "Jupiter quote"}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="kpi-label">ScaledUI multiplier</div>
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

              {/* Issuer controls: one collapsible disclosure row */}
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
                          ? "Inspect / quote"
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
                    Details →
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Compact Agent CopyGuard Audit Disclosure */}
      <section className="card" style={{ paddingBlock: 12 }}>
        <details
          className="issuer-disclosure"
          style={{ flex: "0 0 auto", width: "100%" }}
        >
          <summary style={{ justifyContent: "space-between" }}>
            <span style={{ color: "var(--ink)", fontWeight: 500 }}>
              Automate Token-2022 RWA checks via{" "}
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
                    <span>0 CoinGecko credits</span>
                    <span>Solana Mainnet RPC + Jupiter</span>
                    <span>x402-ready ($0.005/call planned)</span>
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
