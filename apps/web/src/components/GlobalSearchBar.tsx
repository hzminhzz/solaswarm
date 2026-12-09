"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopyGuardBadge, EpistemicVerdictBadge, Pill, TierBadge } from "@/components/Badges";
import {
  fetchSearch,
  formatCompactUsd,
  formatSignedUsd,
  formatUsd,
  shortAddress,
} from "@/lib/api";
import type { SearchResponse } from "@/lib/types";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const QUICK_SEARCH_ITEMS: ReadonlyArray<{
  readonly label: string;
  readonly sub: string;
  readonly href: string;
}> = [
  {
    label: "JUP",
    sub: "Jupiter governance",
    href: "/token?mint=JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  },
  {
    label: "NVDAx",
    sub: "NVIDIA xStock (Token-2022 RWA)",
    href: "/token?mint=Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  },
  {
    label: "PUMP",
    sub: "Solana memecoin launchpad",
    href: "/token?mint=pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
  },
  {
    label: "BONK",
    sub: "Solana liquid bluechip",
    href: "/token?mint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  },
  {
    label: "TSLAx",
    sub: "Tesla xStock (Token-2022 RWA)",
    href: "/token?mint=XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
  },
];

interface PaletteAction {
  readonly key: string;
  readonly href: string;
}

export function GlobalSearchBar() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const closePalette = useCallback(() => {
    setOpen(false);
    setActiveIndex(0);
  }, []);

  const openPalette = useCallback(() => {
    setOpen(true);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl+K or `/` (outside inputs) opens search; Escape closes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) {
          closePalette();
        } else {
          openPalette();
        }
        return;
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        closePalette();
        return;
      }
      if (e.key === "/" && !open && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (
          tag === "input" ||
          tag === "textarea" ||
          tag === "select" ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        openPalette();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, openPalette, closePalette]);

  // Close dropdown on click outside
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closePalette();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [open, closePalette]);

  // Debounced live /v1/search query
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setResult(null);
      setError(null);
      setLoading(false);
      setActiveIndex(0);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void fetchSearch(trimmed, { limit: 8, signal: controller.signal })
        .then((res) => {
          if (!controller.signal.aborted) {
            setResult(res);
            setActiveIndex(0);
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : "Search request failed.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        });
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const trimmedQuery = query.trim();
  const isRawAddress = BASE58_RE.test(trimmedQuery);
  const matchingResult =
    result && result.query.toLowerCase() === trimmedQuery.toLowerCase() ? result : null;

  const actions = useMemo<ReadonlyArray<PaletteAction>>(() => {
    if (trimmedQuery.length === 0) {
      return QUICK_SEARCH_ITEMS.map((item) => ({
        key: `quick:${item.label}`,
        href: item.href,
      }));
    }
    const list: PaletteAction[] = [];
    for (const tok of matchingResult?.tokens ?? []) {
      list.push({
        key: `tok:${tok.mint}`,
        href: `/token?mint=${encodeURIComponent(tok.mint)}`,
      });
    }
    for (const w of matchingResult?.wallets ?? []) {
      list.push({
        key: `wal:${w.walletAddress}`,
        href: `/diagnose?address=${encodeURIComponent(w.walletAddress)}`,
      });
    }
    if (isRawAddress) {
      const hasToken = (matchingResult?.tokens ?? []).some((t) => t.mint === trimmedQuery);
      const hasWallet = (matchingResult?.wallets ?? []).some((w) => w.walletAddress === trimmedQuery);
      if (!hasToken) {
        list.push({
          key: `direct-tok:${trimmedQuery}`,
          href: `/token?mint=${encodeURIComponent(trimmedQuery)}`,
        });
      }
      if (!hasWallet) {
        list.push({
          key: `direct-wal:${trimmedQuery}`,
          href: `/diagnose?address=${encodeURIComponent(trimmedQuery)}`,
        });
      }
    }
    return list;
  }, [trimmedQuery, matchingResult, isRawAddress]);

  const navigateTo = useCallback(
    (href: string) => {
      closePalette();
      setQuery("");
      router.push(href);
    },
    [closePalette, router],
  );

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (actions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % actions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) => (idx - 1 + actions.length) % actions.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = actions[activeIndex] ?? actions[0];
      if (chosen) {
        navigateTo(chosen.href);
      }
    }
  };

  let runningIdx = 0;

  return (
    <div ref={containerRef} className="global-search-wrap">
      <button
        type="button"
        className="global-search-trigger"
        onClick={openPalette}
        aria-label="Search tokens, RWAs, mints, or wallets (shortcut / or Cmd+K)"
        aria-expanded={open}
      >
        <span className="global-search-icon" aria-hidden="true">
          ⌕
        </span>
        <span className="global-search-placeholder">Search</span>
        <kbd className="global-search-kbd">/</kbd>
      </button>

      {open ? (
        <div
          className="global-search-popover"
          role="dialog"
          aria-label="Global token and wallet search"
        >
          <div className="global-search-input-row">
            <span className="global-search-icon" aria-hidden="true">
              ⌕
            </span>
            <input
              ref={inputRef}
              type="search"
              className="global-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Symbol (JUP, NVDAx, PUMP), name, mint, or wallet…"
              aria-label="Search Solana tokens, RWAs, mints, or wallets"
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
            />
            {loading ? (
              <span className="caption mono">Searching…</span>
            ) : (
              <kbd className="global-search-kbd">ESC</kbd>
            )}
          </div>

          <div className="global-search-body">
            {error ? (
              <div className="global-search-empty text-short">{error}</div>
            ) : trimmedQuery.length === 0 ? (
              <div className="global-search-section">
                <div className="global-search-section-label">Quick jump</div>
                {QUICK_SEARCH_ITEMS.map((item) => {
                  const idx = runningIdx++;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      className={`global-search-item ${isActive ? "global-search-item-active" : ""}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => navigateTo(item.href)}
                    >
                      <div className="global-search-item-main">
                        <span className="mono" style={{ fontWeight: 700 }}>
                          {item.label}
                        </span>
                        <span className="caption">{item.sub}</span>
                      </div>
                      <span className="caption text-cyan">Inspect →</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                {matchingResult && matchingResult.tokens.length > 0 ? (
                  <div className="global-search-section">
                    <div className="global-search-section-label">
                      Tokens &amp; RWAs ({matchingResult.tokens.length})
                      {matchingResult.usedCoinGeckoFallback ? " · + CoinGecko" : ""}
                    </div>
                    {matchingResult.tokens.map((tok) => {
                      const idx = runningIdx++;
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={tok.mint}
                          type="button"
                          className={`global-search-item ${isActive ? "global-search-item-active" : ""}`}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() =>
                            navigateTo(`/token?mint=${encodeURIComponent(tok.mint)}`)
                          }
                        >
                          <div className="global-search-item-main">
                            <span style={{ fontWeight: 700 }}>{tok.symbol}</span>
                            {tok.name && tok.name !== tok.symbol ? (
                              <span className="caption global-search-truncate">{tok.name}</span>
                            ) : null}
                            {tok.assetClass === "rwa" ? <Pill tone="cyan">RWA</Pill> : null}
                            {tok.copyGuardVerdict ? (
                              <CopyGuardBadge verdict={tok.copyGuardVerdict} />
                            ) : null}
                            <span className="mono caption">{shortAddress(tok.mint, 4, 4)}</span>
                          </div>
                          <div className="global-search-item-meta mono num">
                            <span>{formatUsd(tok.priceUsd)}</span>
                            {tok.reserveInUsd ? (
                              <span className="caption">
                                {formatCompactUsd(tok.reserveInUsd)} liq
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {matchingResult && matchingResult.wallets.length > 0 ? (
                  <div className="global-search-section">
                    <div className="global-search-section-label">
                      Tracked wallets ({matchingResult.wallets.length})
                    </div>
                    {matchingResult.wallets.map((w) => {
                      const idx = runningIdx++;
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={w.walletAddress}
                          type="button"
                          className={`global-search-item ${isActive ? "global-search-item-active" : ""}`}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() =>
                            navigateTo(`/diagnose?address=${encodeURIComponent(w.walletAddress)}`)
                          }
                        >
                          <div className="global-search-item-main">
                            <span className="mono" style={{ fontWeight: 600 }}>
                              {shortAddress(w.walletAddress, 6, 4)}
                            </span>
                            <EpistemicVerdictBadge verdict={w.epistemicVerdict} />
                            <TierBadge tier={w.tier} />
                            {w.label ? (
                              <span className="caption global-search-truncate">{w.label}</span>
                            ) : null}
                          </div>
                          <div
                            className={`global-search-item-meta mono num ${
                              w.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                            }`}
                          >
                            {formatSignedUsd(w.realizedPnlUsd)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {isRawAddress ? (
                  <div className="global-search-section">
                    <div className="global-search-section-label">Direct Solana address</div>
                    {!(matchingResult?.tokens ?? []).some((t) => t.mint === trimmedQuery)
                      ? (() => {
                          const idx = runningIdx++;
                          const isActive = idx === activeIndex;
                          return (
                            <button
                              key="direct-token"
                              type="button"
                              className={`global-search-item ${isActive ? "global-search-item-active" : ""}`}
                              onMouseEnter={() => setActiveIndex(idx)}
                              onClick={() =>
                                navigateTo(`/token?mint=${encodeURIComponent(trimmedQuery)}`)
                              }
                            >
                              <div className="global-search-item-main">
                                <span>Inspect as Solana token mint</span>
                                <span className="mono caption">
                                  {shortAddress(trimmedQuery, 6, 6)}
                                </span>
                              </div>
                              <span className="caption text-cyan">/token →</span>
                            </button>
                          );
                        })()
                      : null}
                    {!(matchingResult?.wallets ?? []).some((w) => w.walletAddress === trimmedQuery)
                      ? (() => {
                          const idx = runningIdx++;
                          const isActive = idx === activeIndex;
                          return (
                            <button
                              key="direct-wallet"
                              type="button"
                              className={`global-search-item ${isActive ? "global-search-item-active" : ""}`}
                              onMouseEnter={() => setActiveIndex(idx)}
                              onClick={() =>
                                navigateTo(`/diagnose?address=${encodeURIComponent(trimmedQuery)}`)
                              }
                            >
                              <div className="global-search-item-main">
                                <span>Diagnose Solana wallet</span>
                                <span className="mono caption">
                                  {shortAddress(trimmedQuery, 6, 6)}
                                </span>
                              </div>
                              <span className="caption text-cyan">/diagnose →</span>
                            </button>
                          );
                        })()
                      : null}
                  </div>
                ) : null}

                {!loading &&
                matchingResult &&
                matchingResult.tokens.length === 0 &&
                matchingResult.wallets.length === 0 &&
                !isRawAddress ? (
                  <div className="global-search-empty text-muted">
                    No matching Solana tokens or tracked wallets for &ldquo;{trimmedQuery}&rdquo;.
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
