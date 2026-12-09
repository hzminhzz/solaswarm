"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CopyGuardBadge, Pill } from "@/components/Badges";
import { useTradeDrawer } from "@/components/TradeDrawerContext";
import { TradeTicket } from "@/components/TradeTicket";
import {
  formatBps,
  formatMultiplier,
  shortAddress,
} from "@/lib/api";
import { collectHumanControls, humanizeTokenProgram } from "@/lib/copy";
import type { CopyGuardSimulateResponse } from "@/lib/types";

export function TradeDrawer() {
  const { activeTrade, sessionId, closeTrade } = useTradeDrawer();
  const [copiedMint, setCopiedMint] = useState(false);
  const [latestResult, setLatestResult] =
    useState<CopyGuardSimulateResponse | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopiedMint(false);
    setLatestResult(null);
  }, [sessionId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeTrade) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeTrade();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeTrade, closeTrade]);

  if (!activeTrade) {
    return null;
  }

  const assessment =
    latestResult?.copyGuard ?? activeTrade.initialAssessment ?? null;
  const isHardSellBlocked = assessment
    ? assessment.sellBlocked === true ||
      (assessment.sellBlocked === undefined &&
        (assessment.defaultAccountStateFrozen ||
          assessment.paused ||
          assessment.nonTransferable))
    : false;

  async function handleCopyMint() {
    if (!activeTrade) return;
    try {
      await navigator.clipboard.writeText(activeTrade.tokenMint);
      setCopiedMint(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      setCopiedMint(false);
    }
  }

  return (
    <>
      <div
        className="wallet-drawer-backdrop"
        onClick={closeTrade}
        aria-hidden="true"
      />
      <aside
        className="wallet-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Trade ${activeTrade.symbol}`}
      >
        <header className="wallet-drawer-header">
          <div className="wallet-drawer-header-main">
            <div className="wallet-drawer-addr-row">
              <span className="wallet-drawer-addr">{activeTrade.symbol}</span>
              <span
                className="mono caption"
                title={activeTrade.tokenMint}
              >
                {shortAddress(activeTrade.tokenMint, 5, 5)}
              </span>
              <button
                type="button"
                className="wallet-drawer-copy-btn"
                onClick={() => void handleCopyMint()}
                title="Copy token mint address"
              >
                {copiedMint ? "Copied" : "Copy"}
              </button>
              <Link
                href={`/token?mint=${encodeURIComponent(activeTrade.tokenMint)}`}
                onClick={closeTrade}
                className="wallet-drawer-ext-link mono"
              >
                Open Trade Terminal ↗
              </Link>
            </div>
          </div>

          <button
            type="button"
            className="wallet-drawer-close"
            onClick={closeTrade}
            aria-label="Close trade drawer"
            title="Close (Esc)"
          >
            ×
          </button>
        </header>

        <div className="wallet-drawer-body">
          <div className="wallet-drawer-stack">
            <TradeTicket
              key={`${activeTrade.tokenMint}-${sessionId}`}
              tokenMint={activeTrade.tokenMint}
              symbol={activeTrade.symbol}
              initialSide={activeTrade.side}
              initialSettlement={activeTrade.settlement}
              initialAmountUsd={activeTrade.amountUsd}
              initialTokenAmountRaw={activeTrade.tokenAmountRaw}
              holdingBalanceRaw={activeTrade.holdingBalanceRaw}
              holdingBalanceUi={activeTrade.holdingBalanceUi}
              holdingDecimals={activeTrade.holdingDecimals}
              priceUsd={activeTrade.priceUsd}
              initialAssessment={activeTrade.initialAssessment}
              compact
              onResult={setLatestResult}
            />

            {assessment ? (
              <section
                className="card"
                aria-label="TradeGuard safety summary"
              >
                <div className="card-header">
                  <h3 className="card-title">TradeGuard safety check</h3>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {assessment.verdict === "BLOCKED" && assessment.sellBlocked === false ? (
                      <Pill tone="warn">Exit allowed</Pill>
                    ) : isHardSellBlocked ? (
                      <Pill tone="bad">Transfers locked</Pill>
                    ) : null}
                    <CopyGuardBadge verdict={assessment.verdict} compact />
                  </div>
                </div>

                <div className="wallet-drawer-kpi-grid">
                  <div className="wallet-drawer-kpi">
                    <span className="kpi-label">Mint type</span>
                    <span style={{ fontWeight: 600 }}>
                      {humanizeTokenProgram(assessment.tokenProgramLabel)}
                    </span>
                  </div>
                  <div className="wallet-drawer-kpi">
                    <span className="kpi-label">Transfer fee</span>
                    <span
                      className={
                        assessment.transferFeeBps > 0
                          ? "mono num text-amber"
                          : "mono num text-long"
                      }
                      style={{ fontWeight: 600 }}
                    >
                      {formatBps(assessment.transferFeeBps)}
                    </span>
                  </div>
                  <div className="wallet-drawer-kpi">
                    <span className="kpi-label">Split multiplier</span>
                    <span className="mono num" style={{ fontWeight: 600 }}>
                      {assessment.scaledUiMultiplier !== null
                        ? formatMultiplier(assessment.scaledUiMultiplier)
                        : "1x"}
                    </span>
                  </div>
                  <div className="wallet-drawer-kpi">
                    <span className="kpi-label">$10K depth impact</span>
                    <span className="mono num" style={{ fontWeight: 600 }}>
                      {assessment.depthClip10kImpactBps !== undefined &&
                      assessment.depthClip10kImpactBps !== null
                        ? formatBps(assessment.depthClip10kImpactBps)
                        : "—"}
                    </span>
                  </div>
                </div>

                {collectHumanControls(assessment).length > 0 ? (
                  <ul
                    className={
                      assessment.verdict === "BLOCKED"
                        ? "control-list control-list-bad"
                        : "control-list"
                    }
                  >
                    {collectHumanControls(assessment).map((item, idx) => (
                      <li key={`ctrl-${idx}`}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <span className="caption text-long">
                    No restrictive issuer controls detected.
                  </span>
                )}
              </section>
            ) : null}
          </div>
        </div>
      </aside>
    </>
  );
}
