"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ConvictionDot,
  CopyGuardBadge,
  DirectionBadge,
  PhaseBadge,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import { fetchFeed, formatBps, formatRelativeTime, shortAddress } from "@/lib/api";
import type { FeedCardRow, FeedResponse } from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";

type FeedFilter = "all" | FeedCardRow["arc"];

const FILTER_TABS: ReadonlyArray<{ readonly id: FeedFilter; readonly label: string }> = [
  { id: "all", label: "All" },
  { id: "swarm_accumulation", label: "Accumulation" },
  { id: "smart_exit", label: "Smart exits" },
  { id: "proof_wall_resolved", label: "Proof Wall" },
  { id: "rwa_liquidity", label: "RWAs" },
];

function arcMeta(arc: FeedCardRow["arc"]): { label: string; toneClass: string } {
  switch (arc) {
    case "swarm_accumulation":
      return { label: "Swarm accumulation", toneClass: "text-long" };
    case "smart_exit":
      return { label: "Smart exit", toneClass: "text-short" };
    case "proof_wall_resolved":
      return { label: "Proof Wall resolved", toneClass: "text-cyan" };
    case "rwa_liquidity":
      return { label: "RWA liquidity", toneClass: "text-amber" };
  }
}

export default function FeedPage() {
  const { snapshotSeq } = useFreshness();
  const [data, setData] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [copyStateById, setCopyStateById] = useState<Record<string, "copied" | "failed">>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchFeed()
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load SolaFeed call cards.");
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
  }, [reloadSeq, snapshotSeq]);

  const counts = useMemo(() => {
    const cards = data?.cards ?? [];
    return {
      all: cards.length,
      swarm_accumulation: cards.filter((c) => c.arc === "swarm_accumulation").length,
      smart_exit: cards.filter((c) => c.arc === "smart_exit").length,
      proof_wall_resolved: cards.filter((c) => c.arc === "proof_wall_resolved").length,
      rwa_liquidity: cards.filter((c) => c.arc === "rwa_liquidity").length,
    };
  }, [data]);

  const visibleCards = useMemo(() => {
    if (!data) return [];
    if (filter === "all") return data.cards;
    return data.cards.filter((c) => c.arc === filter);
  }, [data, filter]);

  const handleCopyTweet = async (card: FeedCardRow) => {
    try {
      if (
        typeof navigator === "undefined" ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(card.tweetText);
      setCopyStateById((prev) => ({ ...prev, [card.id]: "copied" }));
      window.setTimeout(() => {
        setCopyStateById((prev) => {
          const next = { ...prev };
          if (next[card.id] === "copied") {
            delete next[card.id];
          }
          return next;
        });
      }, 2200);
    } catch {
      setCopyStateById((prev) => ({ ...prev, [card.id]: "failed" }));
    }
  };

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card skeleton" style={{ height: 120 }} />
        <div className="card skeleton" style={{ height: 220 }} />
        <div className="card skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card empty-state" style={{ gap: 12 }}>
        <div className="text-short" style={{ fontWeight: 600 }}>
          SolaFeed unavailable
        </div>
        <p className="text-muted" style={{ margin: 0 }}>
          {error}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setReloadSeq((n) => n + 1)}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header & Filter Tabs */}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="hero-title">SolaFeed: shareable smart-money call cards</h1>
            <p className="card-subtitle">
              Plain-language Solana briefs built from Dafny-verified Swarms, append-only Proof
              Wall outcomes, and live Token-2022 RWA CopyGuard checks.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setReloadSeq((n) => n + 1)}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh feed"}
          </button>
        </div>

        <div className="tab-strip">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tab-btn ${filter === tab.id ? "tab-btn-active" : ""}`}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label} ({counts[tab.id]})
            </button>
          ))}
        </div>
      </section>

      {/* Editorial Call Cards */}
      {visibleCards.length === 0 ? (
        <section className="card empty-state">
          No call cards match the selected story arc filter.
        </section>
      ) : (
        <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {visibleCards.map((card) => {
            const arc = arcMeta(card.arc);
            const copyStatus = copyStateById[card.id];
            const xIntentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(
              card.tweetText,
            )}`;
            const impactTone =
              card.roundTripImpactBps === null
                ? "text-muted"
                : card.roundTripImpactBps <= 120
                  ? "text-long"
                  : card.roundTripImpactBps <= 250
                    ? "text-amber"
                    : "text-short";
            const returnTone =
              card.returnBps === null
                ? "text-muted"
                : card.returnBps >= 0
                  ? "text-long"
                  : "text-short";

            return (
              <article
                key={card.id}
                className="card"
                style={{ display: "flex", flexDirection: "column", gap: 14 }}
              >
                {/* Top Story Arc + Status Badges */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span className={arc.toneClass} style={{ fontWeight: 600 }}>
                      {arc.label}
                    </span>
                    <PhaseBadge phase={card.phase} />
                    <DirectionBadge direction={card.direction} />
                    <ConvictionDot level={card.conviction} showLabel />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <CopyGuardBadge verdict={card.copyGuardVerdict} />
                    <span className="mono caption">
                      {formatRelativeTime(card.timestamp)}
                    </span>
                  </div>
                </div>

                {/* Editorial Headline & Verdict Blurb */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <h2 className="title-lg">{card.headline}</h2>
                  <p className="text-muted" style={{ margin: 0, lineHeight: 1.55 }}>
                    {card.verdictBlurb}
                  </p>
                </div>

                {/* Highlighted Crowd Contrast Bar */}
                <div
                  className="alert-callout"
                  style={{
                    borderLeft: `3px solid ${
                      card.direction === "Accumulation" ? "var(--long)" : "var(--short)"
                    }`,
                    padding: "10px 14px",
                  }}
                >
                  <div className="kpi-label" style={{ marginBottom: 2 }}>
                    Crowd contrast
                  </div>
                  <div>{card.crowdContrast}</div>
                </div>

                {/* Key Stats Strip */}
                <div className="stat-strip">
                  <div className="stat-cell">
                    <div className="kpi-label">Token</div>
                    <div className="stat-value">
                      <Link href={`/token?mint=${encodeURIComponent(card.tokenMint)}`}>
                        {card.symbol}
                      </Link>
                    </div>
                    <div className="kpi-sub mono">{shortAddress(card.tokenMint)}</div>
                  </div>
                  <div className="stat-cell">
                    <div className="kpi-label">Independent clusters</div>
                    <div className="stat-value text-cyan">{card.independentClusters}</div>
                    <div className="kpi-sub">Depth-2 Sybil deduped</div>
                  </div>
                  <div className="stat-cell">
                    <div className="kpi-label">Jupiter RT impact</div>
                    <div className={`stat-value ${impactTone}`}>
                      {card.roundTripImpactBps !== null
                        ? formatBps(card.roundTripImpactBps)
                        : "—"}
                    </div>
                    <div className="kpi-sub">Round-trip slippage</div>
                  </div>
                  <div className="stat-cell">
                    <div className="kpi-label">Signal return</div>
                    <div className={`stat-value ${returnTone}`}>
                      {card.returnBps !== null ? formatBps(card.returnBps, true) : "—"}
                    </div>
                    <div className="kpi-sub">Proof Wall mark</div>
                  </div>
                </div>

                {/* Action Footer */}
                <div
                  style={{
                    borderTop: "1px solid var(--border)",
                    paddingTop: 12,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void handleCopyTweet(card)}
                    >
                      {copyStatus === "copied" ? "Copied" : "Copy tweet"}
                    </button>
                    <a
                      href={xIntentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost"
                    >
                      Share on X
                    </a>
                    {copyStatus === "failed" ? (
                      <span className="text-amber" style={{ fontSize: "var(--text-sm)" }}>
                        Copy failed. Use Share on X instead
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <TradeTrigger
                      tokenMint={card.tokenMint}
                      symbol={card.symbol}
                      label={
                        card.copyGuardVerdict === "BLOCKED"
                          ? "Inspect block"
                          : card.copyGuardVerdict === "UNMEASURED"
                            ? "Inspect / quote"
                            : `Buy ${card.symbol}`
                      }
                      variant={
                        card.copyGuardVerdict === "BLOCKED" ||
                        card.copyGuardVerdict === "UNMEASURED"
                          ? "inline"
                          : "primary"
                      }
                    />
                    <Link
                      href={`/token?mint=${encodeURIComponent(card.tokenMint)}`}
                      className="text-link"
                    >
                      Details →
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      <ProvenanceFooter provenance={data.provenance} />
    </div>
  );
}
