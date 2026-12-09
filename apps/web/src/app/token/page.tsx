"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CopyGuardBadge,
  DirectionBadge,
  EpistemicVerdictBadge,
  Pill,
  TierBadge,
} from "@/components/Badges";
import { CopyGuardPanel } from "@/components/CopyGuardPanel";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TokenCandleChart } from "@/components/TokenCandleChart";
import { TradeTicket } from "@/components/TradeTicket";
import { WalletTrigger } from "@/components/WalletTrigger";
import {
  fetchOverview,
  fetchRwas,
  fetchTokenDetail,
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatRelativeTime,
  formatSignedUsd,
  formatUsd,
  shortAddress,
  solscanAccountUrl,
  solscanTokenUrl,
  solscanTxUrl,
} from "@/lib/api";
import {
  collectHumanControls,
  humanizeGuardNote,
  humanizeReason,
  humanizeTokenProgram,
} from "@/lib/copy";
import type {
  CopyGuardVerdict,
  RwaAssetRow,
  TapeTradeRow,
  TokenDetailResponse,
} from "@/lib/types";
import { useTradeStream } from "@/lib/use-trade-stream";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const DEFAULT_TERMINAL_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh"; // NVDAx live tokenized equity

type MarketTab = "all" | "rwa" | "spot";
type TerminalDeckTab = "tape" | "safety" | "holders" | "flow";

interface WatchlistMarket {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  readonly group: "rwa" | "spot";
  readonly tag: string;
  readonly priceUsd: number | null;
  readonly changePct24h: number | null;
  readonly rtImpactBps: number | null;
  readonly verdict: CopyGuardVerdict | null;
  readonly isNegativeControl?: boolean;
  readonly rwaAsset?: RwaAssetRow;
}

const CORE_SPOT_MARKETS: ReadonlyArray<WatchlistMarket> = [
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    group: "spot",
    tag: "DEX Aggregator",
    priceUsd: null,
    changePct24h: null,
    rtImpactBps: null,
    verdict: "SAFE",
  },
  {
    mint: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
    symbol: "PUMP",
    name: "Pump.fun",
    group: "spot",
    tag: "Launchpad",
    priceUsd: null,
    changePct24h: null,
    rtImpactBps: null,
    verdict: "CAUTION",
  },
  {
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    symbol: "RAY",
    name: "Raydium",
    group: "spot",
    tag: "Solana AMM",
    priceUsd: null,
    changePct24h: null,
    rtImpactBps: null,
    verdict: "SAFE",
  },
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    group: "spot",
    tag: "Solana Spot",
    priceUsd: null,
    changePct24h: null,
    rtImpactBps: null,
    verdict: "SAFE",
  },
  {
    mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
    symbol: "Fartcoin",
    name: "Fartcoin",
    group: "spot",
    tag: "Solana Spot",
    priceUsd: null,
    changePct24h: null,
    rtImpactBps: null,
    verdict: "SAFE",
  },
];

function categoryShortLabel(category: RwaAssetRow["category"]): string {
  switch (category) {
    case "tokenized-equity":
      return "Equity";
    case "tokenized-etf":
      return "ETF";
    case "commodity":
      return "Commodity";
    case "treasury":
      return "Treasury";
  }
}

function verdictDotClass(verdict: CopyGuardVerdict | null): string {
  if (verdict === "SAFE") return "status-dot-good";
  if (verdict === "CAUTION") return "status-dot-warn";
  if (verdict === "BLOCKED") return "status-dot-bad";
  return "";
}

function TokenTerminalClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawMintParam = (searchParams.get("mint") ?? "").trim();
  const effectiveMint = rawMintParam.length > 0 ? rawMintParam : DEFAULT_TERMINAL_MINT;

  const [marketTab, setMarketTab] = useState<MarketTab>("all");
  const [marketFilter, setMarketFilter] = useState("");
  const [deckTab, setDeckTab] = useState<TerminalDeckTab>("tape");
  const [copiedMint, setCopiedMint] = useState(false);

  const [rwaAssets, setRwaAssets] = useState<ReadonlyArray<RwaAssetRow>>([]);
  const [marketHoursStatus, setMarketHoursStatus] = useState<string | null>(null);
  const [tapeSpotTokens, setTapeSpotTokens] = useState<ReadonlyArray<WatchlistMarket>>([]);

  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<TokenDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load live unified Markets Watchlist (all 10 RWAs + active Solana spot markets)
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetchRwas().catch(() => null),
      fetchOverview().catch(() => null),
    ]).then(([rwasRes, overviewRes]) => {
      if (cancelled) return;
      if (rwasRes) {
        setRwaAssets(rwasRes.assets);
        setMarketHoursStatus(rwasRes.marketHoursStatus);
      }
      if (overviewRes) {
        const seen = new Set<string>(CORE_SPOT_MARKETS.map((m) => m.mint));
        const extra: WatchlistMarket[] = [];
        for (const t of overviewRes.recentTape) {
          if (!t.tokenMint || seen.has(t.tokenMint)) continue;
          seen.add(t.tokenMint);
          extra.push({
            mint: t.tokenMint,
            symbol: t.tokenSymbol,
            name: t.tokenSymbol,
            group: "spot",
            tag: "Active Flow",
            priceUsd: t.priceUsd,
            changePct24h: null,
            rtImpactBps: null,
            verdict: null,
          });
          if (extra.length >= 6) break;
        }
        setTapeSpotTokens(extra);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentData = data && data.mint === effectiveMint ? data : null;
  const matchedRwa = useMemo(
    () => rwaAssets.find((a) => a.mint === effectiveMint) ?? null,
    [rwaAssets, effectiveMint],
  );

  const resolvedPoolAddress =
    currentData?.poolAddress && currentData.poolAddress !== effectiveMint
      ? currentData.poolAddress
      : currentData?.smartMoneyConcentration.activeSwarm?.poolAddress &&
          currentData.smartMoneyConcentration.activeSwarm.poolAddress !== effectiveMint
        ? currentData.smartMoneyConcentration.activeSwarm.poolAddress
        : null;

  const stream = useTradeStream({
    enabled: Boolean(BASE58_RE.test(effectiveMint) && currentData),
    mint: effectiveMint,
    poolAddress: resolvedPoolAddress,
    maxLiveTrades: 40,
  });

  // Fetch token intelligence whenever effectiveMint changes
  useEffect(() => {
    if (!BASE58_RE.test(effectiveMint)) {
      setData(null);
      setError("Invalid Solana token mint address (expected base58, 32–44 characters).");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchTokenDetail(effectiveMint)
      .then((detail) => {
        if (!cancelled) {
          setData(detail);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load token terminal data.");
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
  }, [effectiveMint, reloadSeq]);

  const allMarkets = useMemo<ReadonlyArray<WatchlistMarket>>(() => {
    const rwaRows: WatchlistMarket[] = rwaAssets.map((a) => ({
      mint: a.mint,
      symbol: a.symbol,
      name: a.name,
      group: "rwa",
      tag: a.isNegativeControl ? "KYC-Locked" : `${a.issuer} · ${categoryShortLabel(a.category)}`,
      priceUsd: a.priceUsd,
      changePct24h: a.priceChangePct24h,
      rtImpactBps: a.roundTripImpactBps,
      verdict: a.copyGuard.verdict,
      isNegativeControl: a.isNegativeControl,
      rwaAsset: a,
    }));

    const seen = new Set<string>(rwaRows.map((r) => r.mint));
    const spotRows: WatchlistMarket[] = [];
    for (const row of [...CORE_SPOT_MARKETS, ...tapeSpotTokens]) {
      if (seen.has(row.mint)) continue;
      seen.add(row.mint);
      spotRows.push(row);
    }

    return [...rwaRows, ...spotRows];
  }, [rwaAssets, tapeSpotTokens]);

  const filteredMarkets = useMemo(() => {
    const q = marketFilter.trim().toLowerCase();
    return allMarkets.filter((item) => {
      if (marketTab !== "all" && item.group !== marketTab) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        item.mint.toLowerCase().includes(q)
      );
    });
  }, [allMarkets, marketTab, marketFilter]);

  const selectMint = (mint: string) => {
    router.push(`/token?mint=${encodeURIComponent(mint)}`);
  };

  const handleMarketFilterSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = marketFilter.trim();
    if (BASE58_RE.test(trimmed)) {
      selectMint(trimmed);
      setMarketFilter("");
      return;
    }
    const first = filteredMarkets[0];
    if (first) {
      selectMint(first.mint);
    }
  };

  const handleCopyMint = async (mint: string) => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedMint(true);
      window.setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  const liveTokenPrice = stream.livePrices[effectiveMint] ?? null;
  const effectivePriceUsd =
    liveTokenPrice?.priceUsd ?? currentData?.priceUsd ?? matchedRwa?.priceUsd ?? null;

  const mergedTokenTrades = useMemo<ReadonlyArray<TapeTradeRow>>(() => {
    const base = currentData?.smartMoneyConcentration.recentSmartTrades ?? [];
    const liveForMint = stream.liveTrades.filter((t) => t.tokenMint === effectiveMint);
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
  }, [currentData, stream.liveTrades, effectiveMint]);

  const ohlcvDeltaPct = useMemo(() => {
    const bars = currentData?.ohlcv ?? [];
    if (bars.length < 2) return null;
    const first = bars[0]?.close;
    const last = bars[bars.length - 1]?.close;
    if (!first || !last || first <= 0) return null;
    return ((last - first) / first) * 100;
  }, [currentData]);

  const effectiveChangePct =
    liveTokenPrice?.priceChangePct24h ?? matchedRwa?.priceChangePct24h ?? ohlcvDeltaPct;

  const humanControls = useMemo(
    () => (currentData ? collectHumanControls(currentData.copyGuard) : []),
    [currentData],
  );

  const smartFlowSummary = useMemo(() => {
    let buyUsd = 0;
    let sellUsd = 0;
    let buyCount = 0;
    let sellCount = 0;
    const wallets = new Set<string>();
    for (const t of mergedTokenTrades) {
      wallets.add(t.walletAddress);
      if (t.kind === "buy") {
        buyUsd += t.volumeInUsd;
        buyCount += 1;
      } else {
        sellUsd += t.volumeInUsd;
        sellCount += 1;
      }
    }
    return {
      buyUsd,
      sellUsd,
      netUsd: buyUsd - sellUsd,
      buyCount,
      sellCount,
      uniqueWallets: wallets.size,
    };
  }, [mergedTokenTrades]);

  const isUsOpen = marketHoursStatus === "US Equities Open";
  const scaledMultiplier = currentData?.copyGuard.scaledUiMultiplier ?? null;
  const hasSplitMultiplier =
    scaledMultiplier !== null && Math.abs(scaledMultiplier - 1) > 1e-6;

  return (
    <div className="pro-terminal-shell">
      {/* Compact Mobile/Tablet Quick Market Strip (visible < 1280px) */}
      <div className="terminal-mobile-markets" aria-label="Quick market switch">
        <div className="terminal-mobile-markets-row">
          {allMarkets.slice(0, 12).map((m) => (
            <button
              key={m.mint}
              type="button"
              className={`terminal-chip-btn ${m.mint === effectiveMint ? "terminal-chip-btn-active" : ""}`}
              onClick={() => selectMint(m.mint)}
            >
              <span className={`status-dot ${verdictDotClass(m.verdict)}`} aria-hidden="true" />
              <span className="mono">{m.symbol}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Top Compact Terminal Ticker Bar */}
      <section className="card terminal-ticker-bar">
        <div className="terminal-ticker-identity">
          <div className="terminal-ticker-title-row">
            <h1 className="terminal-ticker-symbol">
              {currentData?.symbol ?? matchedRwa?.symbol ?? shortAddress(effectiveMint, 5, 4)}
            </h1>
            {currentData?.name || matchedRwa?.name ? (
              <span className="text-muted terminal-ticker-name">
                {currentData?.name ?? matchedRwa?.name}
              </span>
            ) : null}
            {currentData ? (
              <CopyGuardBadge verdict={currentData.copyGuard.verdict} compact />
            ) : null}
            {matchedRwa ? (
              <Pill tone="cyan">{categoryShortLabel(matchedRwa.category)}</Pill>
            ) : (
              <Pill tone="neutral">Solana Spot</Pill>
            )}
            {matchedRwa && marketHoursStatus ? (
              <span className={`caption mono ${isUsOpen ? "text-long" : "text-amber"}`}>
                <span
                  className={`status-dot ${isUsOpen ? "status-dot-good" : "status-dot-warn"}`}
                  style={{ display: "inline-block", marginRight: 6 }}
                  aria-hidden="true"
                />
                {marketHoursStatus}
              </span>
            ) : null}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
            <span className="mono">{shortAddress(effectiveMint, 6, 6)}</span>
            <button
              type="button"
              className="wallet-drawer-copy-btn"
              onClick={() => void handleCopyMint(effectiveMint)}
            >
              {copiedMint ? "Copied" : "Copy mint"}
            </button>
            <a
              href={solscanTokenUrl(effectiveMint)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-link"
            >
              Solscan ↗
            </a>
            {currentData ? (
              <span>· {humanizeTokenProgram(currentData.copyGuard.tokenProgramLabel)}</span>
            ) : null}
          </div>
        </div>

        <div className="terminal-ticker-metrics">
          <div className="terminal-ticker-price-block">
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {stream.status === "live" ? (
                <span
                  className="stream-live-pill stream-live-pill-live"
                  title="Live CoinGecko WebSocket price stream"
                >
                  <span className="stream-live-dot" aria-hidden="true" />
                  LIVE
                </span>
              ) : null}
              <span className="terminal-price-val mono num">
                {formatUsd(effectivePriceUsd)}
              </span>
            </div>
            {effectiveChangePct !== null ? (
              <span
                className={`mono num ${effectiveChangePct >= 0 ? "text-long" : "text-short"}`}
                style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                {effectiveChangePct >= 0 ? "+" : ""}
                {effectiveChangePct.toFixed(2)}%
              </span>
            ) : null}
          </div>

          <div className="terminal-ticker-kv">
            <span className="kpi-label">24h Vol</span>
            <span className="mono num" style={{ fontWeight: 600 }}>
              {formatCompactUsd(currentData?.volume24hUsd ?? matchedRwa?.volume24hUsd)}
            </span>
          </div>
          <div className="terminal-ticker-kv">
            <span className="kpi-label">Liquidity</span>
            <span className="mono num" style={{ fontWeight: 600 }}>
              {formatCompactUsd(currentData?.totalReserveInUsd ?? matchedRwa?.reserveInUsd)}
            </span>
          </div>
          <div className="terminal-ticker-kv">
            <span className="kpi-label">RT Cost</span>
            <span className="mono num" style={{ fontWeight: 600 }}>
              {formatBps(
                currentData?.copyGuard.roundTripImpactBps ?? matchedRwa?.roundTripImpactBps ?? null,
              )}
            </span>
          </div>
          <div className="terminal-ticker-kv">
            <span className="kpi-label">{hasSplitMultiplier ? "Split Adj" : "Top-10"}</span>
            <span className="mono num text-cyan" style={{ fontWeight: 600 }}>
              {hasSplitMultiplier && scaledMultiplier !== null
                ? formatMultiplier(scaledMultiplier)
                : currentData?.copyGuard.top10HolderPct !== null &&
                    currentData?.copyGuard.top10HolderPct !== undefined
                  ? `${currentData.copyGuard.top10HolderPct.toFixed(1)}%`
                  : "—"}
            </span>
          </div>
        </div>
      </section>

      {/* Main 3-Column Pro Trading Workspace */}
      <div className="pro-terminal-grid">
        {/* Left Markets Rail (Desktop >= 1280px) */}
        <aside className="card market-rail" aria-label="Solana and RWA markets">
          <div className="market-rail-head">
            <span className="card-title">Markets</span>
            <span className="caption mono">{filteredMarkets.length}</span>
          </div>

          <div className="tab-strip market-rail-tabs" role="group" aria-label="Market category">
            {(
              [
                { id: "all", label: "All" },
                { id: "rwa", label: "Stocks & RWAs" },
                { id: "spot", label: "Solana" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`tab-btn ${marketTab === t.id ? "tab-btn-active" : ""}`}
                aria-pressed={marketTab === t.id}
                onClick={() => setMarketTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleMarketFilterSubmit}>
            <input
              type="search"
              className="input mono market-rail-search"
              value={marketFilter}
              onChange={(e) => setMarketFilter(e.target.value)}
              placeholder="Filter ticker or paste mint…"
              aria-label="Filter markets or paste Solana mint address"
              spellCheck={false}
            />
          </form>

          <div className="market-rail-list" role="list">
            {filteredMarkets.map((item) => {
              const isSelected = item.mint === effectiveMint;
              const livePx = stream.livePrices[item.mint]?.priceUsd ?? item.priceUsd;
              const chg = item.changePct24h;
              return (
                <button
                  key={item.mint}
                  type="button"
                  role="listitem"
                  className={`market-row ${isSelected ? "market-row-active" : ""}`}
                  onClick={() => selectMint(item.mint)}
                >
                  <div className="market-row-left">
                    <div className="market-row-sym-line">
                      <span
                        className={`status-dot ${verdictDotClass(item.verdict)}`}
                        aria-hidden="true"
                      />
                      <span className="market-row-sym">{item.symbol}</span>
                    </div>
                    <span className="market-row-tag">{item.tag}</span>
                  </div>
                  <div className="market-row-right mono num">
                    <span className="market-row-px">
                      {livePx !== null ? formatUsd(livePx) : "—"}
                    </span>
                    <span
                      className={`market-row-sub ${
                        chg === null
                          ? "text-muted"
                          : chg >= 0
                            ? "text-long"
                            : "text-short"
                      }`}
                    >
                      {chg !== null
                        ? `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`
                        : item.rtImpactBps !== null
                          ? `${Math.round(item.rtImpactBps)} bps`
                          : item.isNegativeControl
                            ? "Blocked"
                            : "Spot"}
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredMarkets.length === 0 ? (
              <div className="caption" style={{ padding: "14px 8px", textAlign: "center" }}>
                No matching ticker. Press Enter on any Solana mint address to inspect it.
              </div>
            ) : null}
          </div>
        </aside>

        {/* Center Main Stage: Interactive Candlestick Chart + Tabbed Analytics Deck */}
        <div className="pro-terminal-center">
          {error && !currentData ? (
            <section className="card empty-state" style={{ gap: 12 }}>
              <div className="text-short" style={{ fontWeight: 600 }}>
                Unable to load market data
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
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => selectMint(DEFAULT_TERMINAL_MINT)}
                >
                  Open NVDAx
                </button>
              </div>
            </section>
          ) : loading && !currentData ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card skeleton" style={{ height: 470 }} />
              <div className="card skeleton" style={{ height: 280 }} />
            </div>
          ) : currentData ? (
            <>
              <TokenCandleChart
                mint={currentData.mint}
                symbol={currentData.symbol}
                poolAddress={resolvedPoolAddress}
                initialCandles={currentData.ohlcv}
                livePriceUsd={effectivePriceUsd}
                trades={mergedTokenTrades}
                isBlockedFrozen={currentData.copyGuard.defaultAccountStateFrozen}
                blockSummary={
                  currentData.copyGuard.reasons[0]
                    ? humanizeReason(currentData.copyGuard.reasons[0])
                    : null
                }
              />

              {/* Tabbed Bottom Analytics Deck */}
              <section className="card terminal-deck">
                <div className="terminal-deck-head">
                  <div className="tab-strip" role="tablist" aria-label="Token analytics views">
                    {(
                      [
                        { id: "tape", label: `Live Tape (${mergedTokenTrades.length})` },
                        { id: "safety", label: "Safety & Controls" },
                        { id: "holders", label: `Top Holders (${currentData.topHolders.length})` },
                        { id: "flow", label: "Smart Flow" },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={deckTab === t.id}
                        className={`tab-btn ${deckTab === t.id ? "tab-btn-active" : ""}`}
                        onClick={() => setDeckTab(t.id)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <Link href="/research" className="text-link">
                    Live Forward Audit →
                  </Link>
                </div>

                {deckTab === "tape" ? (
                  mergedTokenTrades.length === 0 ? (
                    <div className="empty-state">
                      No recent tracked fills for {currentData.symbol} in the current window.
                    </div>
                  ) : (
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Side</th>
                            <th>Wallet</th>
                            <th className="num">Size (USD)</th>
                            <th>Venue</th>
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
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  <WalletTrigger address={t.walletAddress} />
                                  <EpistemicVerdictBadge verdict={t.walletEpistemicVerdict} />
                                  {t.walletTier ? <TierBadge tier={t.walletTier} /> : null}
                                </div>
                              </td>
                              <td
                                className={`mono num ${t.kind === "buy" ? "text-long" : "text-short"}`}
                                style={{ fontWeight: 600 }}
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
                  )
                ) : null}

                {deckTab === "safety" ? (
                  <CopyGuardPanel assessment={currentData.copyGuard} embedded />
                ) : null}

                {deckTab === "holders" ? (
                  currentData.topHolders.length === 0 ? (
                    <div className="empty-state">
                      Top holder breakdown unavailable for {currentData.symbol}.
                    </div>
                  ) : (
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th className="num">Rank</th>
                            <th>Holder</th>
                            <th className="num">Supply %</th>
                            <th className="num">Value (USD)</th>
                            <th className="num">Realized PnL</th>
                            <th>Inspect</th>
                          </tr>
                        </thead>
                        <tbody>
                          {currentData.topHolders.map((h) => (
                            <tr key={`${h.rank}-${h.address}`}>
                              <td className="mono num text-muted">#{h.rank}</td>
                              <td>
                                <WalletTrigger address={h.address} />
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
                  )
                ) : null}

                {deckTab === "flow" ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div className="stat-strip">
                      <div className="stat-cell">
                        <span className="kpi-label">Tracked Buy Flow</span>
                        <span className="stat-value text-long">
                          {formatCompactUsd(smartFlowSummary.buyUsd)}
                        </span>
                        <span className="kpi-sub">{smartFlowSummary.buyCount} fills</span>
                      </div>
                      <div className="stat-cell">
                        <span className="kpi-label">Tracked Sell Flow</span>
                        <span className="stat-value text-short">
                          {formatCompactUsd(smartFlowSummary.sellUsd)}
                        </span>
                        <span className="kpi-sub">{smartFlowSummary.sellCount} fills</span>
                      </div>
                      <div className="stat-cell">
                        <span className="kpi-label">Net Tracked Flow</span>
                        <span
                          className={`stat-value ${smartFlowSummary.netUsd >= 0 ? "text-long" : "text-short"}`}
                        >
                          {formatSignedUsd(smartFlowSummary.netUsd)}
                        </span>
                        <span className="kpi-sub">
                          {smartFlowSummary.uniqueWallets} unique wallets
                        </span>
                      </div>
                      <div className="stat-cell">
                        <span className="kpi-label">Safety Status</span>
                        <span className="stat-value">
                          {currentData.copyGuard.verdict}
                        </span>
                        <span className="kpi-sub">
                          {humanizeGuardNote(currentData.copyGuard)}
                        </span>
                      </div>
                    </div>
                    <p className="caption" style={{ margin: 0 }}>
                      SolaSwarm separates verified on-chain traders from automated market makers and
                      tracks live forward performance net of real execution quotes.
                    </p>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
        </div>

        {/* Right Sticky Execution Rail */}
        <aside className="pro-terminal-rail">
          {currentData ? (
            <>
              <TradeTicket
                key={currentData.mint}
                tokenMint={currentData.mint}
                symbol={currentData.symbol}
                priceUsd={effectivePriceUsd}
                initialAssessment={currentData.copyGuard}
                showAgentDisclosure
              />

              {/* Compact Pre-Trade Safety Summary Card (links to full Safety & Controls tab) */}
              <section className="card" style={{ gap: 10 }}>
                <div className="card-header">
                  <h2 className="card-title">Pre-trade safety</h2>
                  <CopyGuardBadge verdict={currentData.copyGuard.verdict} compact />
                </div>
                <p className="caption" style={{ margin: 0, lineHeight: 1.5 }}>
                  {humanControls.length > 0
                    ? humanControls[0]
                    : "No restrictive issuer controls detected. Standard Solana execution rules apply."}
                </p>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="caption mono">
                    {humanControls.length > 0
                      ? `${humanControls.length} control${humanControls.length === 1 ? "" : "s"} inspected`
                      : "Clean mint"}
                  </span>
                  <button
                    type="button"
                    className="wallet-drawer-copy-btn"
                    onClick={() => setDeckTab("safety")}
                  >
                    Inspect full controls →
                  </button>
                </div>
              </section>
            </>
          ) : (
            <div className="card skeleton" style={{ height: 420 }} />
          )}
        </aside>
      </div>

      <ProvenanceFooter provenance={currentData?.provenance} />
    </div>
  );
}

export default function TokenPage() {
  return (
    <Suspense fallback={<div className="card skeleton" style={{ height: 520 }} />}>
      <TokenTerminalClient />
    </Suspense>
  );
}
