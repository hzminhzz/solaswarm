"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CopyGuardBadge,
  DirectionBadge,
  EpistemicVerdictBadge,
  PhaseBadge,
  TierBadge,
} from "@/components/Badges";
import { CopyGuardPanel } from "@/components/CopyGuardPanel";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { Sparkline } from "@/components/Sparkline";
import { TradeTicket } from "@/components/TradeTicket";
import { TradeTrigger } from "@/components/TradeTrigger";
import {
  fetchTokenDetail,
  formatBps,
  formatCompactUsd,
  formatRelativeTime,
  formatSignedUsd,
  formatUsd,
  shortAddress,
  solscanAccountUrl,
  solscanTokenUrl,
  solscanTxUrl,
} from "@/lib/api";
import type { TapeTradeRow, TokenDetailResponse } from "@/lib/types";
import { useTradeStream } from "@/lib/use-trade-stream";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const HOT_TOKENS: ReadonlyArray<{
  readonly mint: string;
  readonly symbol: string;
  readonly note: string;
}> = [
  {
    mint: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
    symbol: "PUMP",
    note: "Solana memecoin launchpad",
  },
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    note: "Jupiter governance",
  },
  {
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    symbol: "RAY",
    note: "Raydium DEX",
  },
  {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    symbol: "NVDAx",
    note: "NVIDIA xStock (Token-2022)",
  },
  {
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    symbol: "TSLAx",
    note: "Tesla xStock (Token-2022)",
  },
  {
    mint: "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3",
    symbol: "NVDA (Securitize)",
    note: "Frozen negative control",
  },
];

function safeExternalUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function dedupeWebsites(
  websites: ReadonlyArray<string>,
): ReadonlyArray<{ readonly href: string; readonly label: string }> {
  const seen = new Set<string>();
  const unique: Array<{ href: string; host: string; path: string }> = [];

  for (const raw of websites) {
    const safe = safeExternalUrl(raw);
    if (!safe) continue;
    try {
      const parsed = new URL(safe);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      const cleanPath = parsed.pathname.replace(/\/+$/, "");
      const normKey = `${host}${cleanPath}${parsed.search}`;
      if (seen.has(normKey)) continue;
      seen.add(normKey);
      unique.push({ href: safe, host, path: cleanPath });
      if (unique.length >= 2) break;
    } catch {
      continue;
    }
  }

  const usedLabels = new Set<string>();
  return unique.map((item, idx) => {
    let label = idx === 0 ? "Website" : item.host;
    if (usedLabels.has(label)) {
      label = item.path ? `${item.host}${item.path}` : item.host;
    }
    usedLabels.add(label);
    return { href: item.href, label };
  });
}

function TokenDetailClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mintParam = (searchParams.get("mint") ?? "").trim();

  const [inputMint, setInputMint] = useState(mintParam);
  const [inputError, setInputError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<TokenDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentData = data && data.mint === mintParam ? data : null;
  const resolvedPoolAddress =
    currentData?.poolAddress && currentData.poolAddress !== mintParam
      ? currentData.poolAddress
      : currentData?.smartMoneyConcentration.activeSwarm?.poolAddress &&
          currentData.smartMoneyConcentration.activeSwarm.poolAddress !== mintParam
        ? currentData.smartMoneyConcentration.activeSwarm.poolAddress
        : null;

  const stream = useTradeStream({
    enabled: Boolean(mintParam && BASE58_RE.test(mintParam) && currentData),
    mint: mintParam || null,
    poolAddress: resolvedPoolAddress,
    maxLiveTrades: 40,
  });

  useEffect(() => {
    setInputMint(mintParam);
  }, [mintParam]);

  useEffect(() => {
    if (!mintParam) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (!BASE58_RE.test(mintParam)) {
      setData(null);
      setError("Invalid Solana token mint address (expected base58, 32–44 characters).");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setData((prev) => (prev && prev.mint === mintParam ? prev : null));
    setLoading(true);
    setError(null);
    void fetchTokenDetail(mintParam)
      .then((detail) => {
        if (!cancelled) {
          setData(detail);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setData(null);
          setError(err instanceof Error ? err.message : "Failed to load token intelligence.");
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
  }, [mintParam, reloadSeq]);

  const handleSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = inputMint.trim();
    if (!BASE58_RE.test(trimmed)) {
      setInputError("Enter a valid Solana mint address (base58, 32–44 characters).");
      return;
    }
    setInputError(null);
    router.push(`/token?mint=${encodeURIComponent(trimmed)}`);
  };

  const closePrices = useMemo(
    () => (currentData ? currentData.ohlcv.map((bar) => bar.close).filter((v) => Number.isFinite(v)) : []),
    [currentData],
  );

  const liveTokenPrice = mintParam ? stream.livePrices[mintParam] ?? null : null;
  const effectivePriceUsd = liveTokenPrice?.priceUsd ?? currentData?.priceUsd ?? null;

  const mergedTokenTrades = useMemo<ReadonlyArray<TapeTradeRow>>(() => {
    const base = currentData?.smartMoneyConcentration.recentSmartTrades ?? [];
    const liveForMint = stream.liveTrades.filter((t) => t.tokenMint === mintParam);
    if (liveForMint.length === 0) return base;
    const seen = new Set<string>();
    const out: TapeTradeRow[] = [];
    for (const row of [...liveForMint, ...base]) {
      const key = `${row.txHash}:${row.kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(row);
      if (out.length >= 30) break;
    }
    return out;
  }, [currentData, stream.liveTrades, mintParam]);

  if (!mintParam) {
    return (
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <h1 className="hero-title">Trade &amp; inspect any Solana token with CopyGuard</h1>
          <p className="card-subtitle">
            Inspect any SPL or Token-2022 mint for issuer extensions, Jupiter round-trip impact,
            Mainnet swap simulation, smart-money concentration, and CoinGecko top holders.
          </p>
        </div>

        <form onSubmit={handleSearch} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            type="text"
            className="input mono"
            value={inputMint}
            onChange={(e) => {
              setInputMint(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="Paste a Solana SPL or Token-2022 mint address..."
            aria-label="Solana token mint address"
            style={{ flex: "1 1 320px" }}
          />
          <button type="submit" className="btn btn-primary">
            Inspect token
          </button>
        </form>
        {inputError ? (
          <div className="text-short" style={{ fontSize: "var(--text-sm)" }}>
            {inputError}
          </div>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="kpi-label">Hot tokens &amp; RWA controls</div>
          <div
            className="stat-strip"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))" }}
          >
            {HOT_TOKENS.map((t) => {
              const isFrozenControl =
                t.mint === "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";
              return (
                <div
                  key={t.mint}
                  className="stat-cell"
                  style={{ justifyContent: "space-between", gap: 12 }}
                >
                  <Link
                    href={`/token?mint=${encodeURIComponent(t.mint)}`}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      textDecoration: "none",
                      minWidth: 0,
                    }}
                  >
                    <div className="title-lg">{t.symbol}</div>
                    <div className="caption">{t.note}</div>
                    <div className="mono caption">{shortAddress(t.mint, 6, 6)}</div>
                  </Link>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <TradeTrigger
                      tokenMint={t.mint}
                      symbol={t.symbol}
                      variant={isFrozenControl ? "inline" : "primary"}
                      label={isFrozenControl ? "Inspect block" : `Buy ${t.symbol}`}
                    />
                    <Link
                      href={`/token?mint=${encodeURIComponent(t.mint)}`}
                      className="text-link"
                    >
                      Details →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  if ((loading || (!currentData && !error)) && !currentData) {
    return (
      <div className="token-terminal-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <div className="card skeleton" style={{ height: 180 }} />
          <div className="card skeleton" style={{ height: 260 }} />
          <div className="card skeleton" style={{ height: 220 }} />
        </div>
        <aside className="token-terminal-rail">
          <div className="card skeleton" style={{ height: 340 }} />
          <div className="card skeleton" style={{ height: 240 }} />
        </aside>
      </div>
    );
  }

  if (error && !currentData) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          Token inspection failed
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
          <Link href="/token" className="btn btn-ghost">
            Pick another token
          </Link>
        </div>
      </div>
    );
  }

  if (!currentData || !data) return null;

  const { copyGuard, smartMoneyConcentration, topHolders } = currentData;
  const activeSwarm = smartMoneyConcentration.activeSwarm;
  const firstClose = closePrices[0] ?? null;
  const lastClose = closePrices.length > 0 ? closePrices[closePrices.length - 1] : null;
  const ohlcvDeltaPct =
    firstClose && lastClose && firstClose > 0
      ? ((lastClose - firstClose) / firstClose) * 100
      : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="token-terminal-grid">
        {/* Left Column: Token Header, Smart-Money Swarm & Trades, Top Holders */}
        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          {/* Token Header + OHLCV Sparkline */}
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 16,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h1 className="hero-title">{data.symbol}</h1>
                  {data.name ? <span className="text-muted">{data.name}</span> : null}
                  <CopyGuardBadge verdict={copyGuard.verdict} />
                  <span
                    className={
                      copyGuard.tokenProgramLabel === "Token-2022"
                        ? "mono text-cyan"
                        : "mono text-muted"
                    }
                    style={{ fontSize: "var(--text-sm)" }}
                  >
                    {copyGuard.tokenProgramLabel}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="mono caption" style={{ overflowWrap: "anywhere" }}>
                    {data.mint}
                  </span>
                  <a
                    href={solscanTokenUrl(data.mint)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link"
                  >
                    Solscan ↗
                  </a>
                  {dedupeWebsites(data.websites).map((site) => (
                    <a
                      key={site.href}
                      href={site.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="caption"
                    >
                      {site.label} ↗
                    </a>
                  ))}
                </div>
              </div>

              {/* OHLCV Sparkline Block */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ textAlign: "right" }}>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {stream.status === "live" ? (
                      <span
                        className="stream-live-pill stream-live-pill-live"
                        title="Real-time CoinGecko OnchainSimpleTokenPrice WebSocket"
                      >
                        <span className="stream-live-dot" aria-hidden="true" />
                        LIVE
                      </span>
                    ) : null}
                    <div className="kpi-value">{formatUsd(effectivePriceUsd)}</div>
                  </div>
                  {liveTokenPrice?.priceChangePct24h !== null &&
                  liveTokenPrice?.priceChangePct24h !== undefined ? (
                    <div
                      className={`mono num ${liveTokenPrice.priceChangePct24h >= 0 ? "text-long" : "text-short"}`}
                      style={{ fontSize: "var(--text-sm)" }}
                    >
                      {liveTokenPrice.priceChangePct24h >= 0 ? "+" : ""}
                      {liveTokenPrice.priceChangePct24h.toFixed(2)}% (24h live)
                    </div>
                  ) : ohlcvDeltaPct !== null ? (
                    <div
                      className={`mono num ${ohlcvDeltaPct >= 0 ? "text-long" : "text-short"}`}
                      style={{ fontSize: "var(--text-sm)" }}
                    >
                      {ohlcvDeltaPct >= 0 ? "+" : ""}
                      {ohlcvDeltaPct.toFixed(2)}% (OHLCV window)
                    </div>
                  ) : null}
                </div>
                <Sparkline data={closePrices} width={160} height={44} />
              </div>
            </div>

            {/* Token KPI Strip */}
            <div className="stat-strip">
              <div className="stat-cell">
                <div className="kpi-label">24h volume</div>
                <div className="stat-value">{formatCompactUsd(data.volume24hUsd)}</div>
                <div className="kpi-sub">Onchain DEX volume</div>
              </div>
              <div className="stat-cell">
                <div className="kpi-label">Total pool reserve</div>
                <div className="stat-value">{formatCompactUsd(data.totalReserveInUsd)}</div>
                <div className="kpi-sub">
                  RT impact:{" "}
                  {copyGuard.roundTripImpactBps !== null
                    ? formatBps(copyGuard.roundTripImpactBps)
                    : "—"}
                </div>
              </div>
              <div className="stat-cell">
                <div className="kpi-label">FDV / market cap</div>
                <div className="stat-value">
                  {formatCompactUsd(data.fdvUsd ?? data.marketCapUsd)}
                </div>
                <div className="kpi-sub">
                  MCap: {formatCompactUsd(data.marketCapUsd)}
                </div>
              </div>
              <div className="stat-cell">
                <div className="kpi-label">CoinGecko GT score</div>
                <div className="stat-value text-cyan">
                  {data.gtScore !== null ? `${data.gtScore.toFixed(1)} / 100` : "—"}
                </div>
                <div className="kpi-sub">
                  Top-10 holders:{" "}
                  {copyGuard.top10HolderPct !== null
                    ? `${copyGuard.top10HolderPct.toFixed(1)}%`
                    : "—"}
                </div>
              </div>
            </div>
          </section>

          {/* Active Smart-Money Swarm & Recent Smart Trades */}
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="card-title">Active smart-money Swarm &amp; recent smart trades</h2>
                <p className="card-subtitle">
                  Formal Swarm formation status and tracked human wallet fills on {data.symbol}
                </p>
              </div>
              <Link href="/research" className="btn btn-ghost">
                Research &amp; Crucible →
              </Link>
            </div>

            {activeSwarm ? (
              <div
                className="alert-callout"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <PhaseBadge phase={activeSwarm.phase} />
                    <DirectionBadge direction={activeSwarm.direction} />
                    <span className="mono text-cyan">
                      {activeSwarm.independentClusters}/{activeSwarm.requiredClusters} independent
                      clusters
                    </span>
                    {activeSwarm.proofWallIndex > 0 ? (
                      <span className="text-long">Proof Wall #{activeSwarm.proofWallIndex}</span>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {activeSwarm.walletAddresses.map((addr) => (
                      <Link
                        key={addr}
                        href={`/wallet?address=${encodeURIComponent(addr)}`}
                        className="text-link mono"
                      >
                        {shortAddress(addr)}
                      </Link>
                    ))}
                  </div>
                </div>
                <div className="mono num" style={{ textAlign: "right" }}>
                  <div className="caption">RT impact at confirm</div>
                  <div style={{ fontWeight: 700 }}>{formatBps(activeSwarm.roundTripImpactBps)}</div>
                </div>
              </div>
            ) : (
              <div className="caption">
                No active confirmed Swarm formation for {data.symbol} in the current window.
              </div>
            )}

            {mergedTokenTrades.length === 0 ? (
              <div className="empty-state">No recent tracked smart-money fills for this token.</div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Side</th>
                      <th>Wallet</th>
                      <th className="num">Volume (USD)</th>
                      <th>DEX</th>
                      <th>Tx</th>
                      <th className="num">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mergedTokenTrades.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <DirectionBadge direction={t.kind} />
                        </td>
                        <td>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Link
                              href={`/wallet?address=${encodeURIComponent(t.walletAddress)}`}
                              className="mono"
                            >
                              {shortAddress(t.walletAddress)}
                            </Link>
                            <EpistemicVerdictBadge verdict={t.walletEpistemicVerdict} />
                            {t.walletTier ? <TierBadge tier={t.walletTier} /> : null}
                          </div>
                        </td>
                        <td
                          className={`mono num ${t.kind === "buy" ? "text-long" : "text-short"}`}
                        >
                          {formatCompactUsd(t.volumeInUsd)}
                        </td>
                        <td className="mono text-muted">{t.poolDex ?? "solana-dex"}</td>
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

          {/* CoinGecko Top Holders Table */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">CoinGecko top holders ({topHolders.length})</h2>
                <p className="card-subtitle">Largest onchain holders and supply concentration</p>
              </div>
            </div>

            {topHolders.length === 0 ? (
              <div className="empty-state">Top holder breakdown unavailable for this mint.</div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="num">Rank</th>
                      <th>Holder address</th>
                      <th className="num">Supply %</th>
                      <th className="num">Value (USD)</th>
                      <th className="num">Realized PnL</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topHolders.map((h) => (
                      <tr key={`${h.rank}-${h.address}`}>
                        <td className="mono num text-muted">#{h.rank}</td>
                        <td>
                          <Link
                            href={`/wallet?address=${encodeURIComponent(h.address)}`}
                            className="mono"
                            style={{ fontWeight: 600 }}
                          >
                            {shortAddress(h.address, 6, 6)}
                          </Link>
                          {h.label ? <div className="caption">{h.label}</div> : null}
                        </td>
                        <td className="mono num">
                          {h.percentage !== null ? `${h.percentage.toFixed(2)}%` : "—"}
                        </td>
                        <td className="mono num">{formatCompactUsd(h.valueUsd)}</td>
                        <td
                          className={`mono num ${
                            h.realizedPnlUsd === null
                              ? "text-muted"
                              : h.realizedPnlUsd >= 0
                                ? "text-long"
                                : "text-short"
                          }`}
                        >
                          {formatSignedUsd(h.realizedPnlUsd)}
                        </td>
                        <td>
                          <div style={{ display: "inline-flex", gap: 12 }}>
                            <Link
                              href={`/diagnose?address=${encodeURIComponent(h.address)}`}
                              className="text-link"
                            >
                              Diagnose
                            </Link>
                            <a
                              href={solscanAccountUrl(h.address)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-link"
                            >
                              Solscan ↗
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Rail: TradeTicket above the fold + CopyGuardPanel */}
        <aside className="token-terminal-rail">
          <TradeTicket
            key={data.mint}
            tokenMint={data.mint}
            symbol={data.symbol}
            priceUsd={effectivePriceUsd}
            initialAssessment={copyGuard}
            showAgentDisclosure
          />
          <CopyGuardPanel assessment={copyGuard} />
        </aside>
      </div>

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}

export default function TokenPage() {
  return (
    <Suspense fallback={<div className="card skeleton">Loading token intelligence...</div>}>
      <TokenDetailClient />
    </Suspense>
  );
}
