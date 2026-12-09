import {
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatPct,
  shortAddress,
} from "@/lib/api";
import {
  collectHumanControls,
  humanizeTokenProgram,
} from "@/lib/copy";
import type { CopyGuardAssessment } from "@/lib/types";
import { CopyGuardBadge, Pill } from "./Badges";

export function CopyGuardPanel({
  assessment,
  embedded = false,
}: {
  assessment: CopyGuardAssessment;
  embedded?: boolean;
}) {
  const isHardSellBlocked =
    assessment.sellBlocked === true ||
    (assessment.sellBlocked === undefined &&
      (assessment.defaultAccountStateFrozen ||
        assessment.paused ||
        assessment.nonTransferable));
  const isSalvageSellAllowed =
    assessment.verdict === "BLOCKED" && assessment.sellBlocked === false;
  const hasNonUnitScaledUi =
    assessment.scaledUiMultiplier !== null &&
    Math.abs(assessment.scaledUiMultiplier - 1) > 1e-6;

  const calloutTone =
    assessment.verdict === "SAFE"
      ? "alert-callout alert-callout-good"
      : assessment.verdict === "CAUTION"
        ? "alert-callout alert-callout-warn"
        : assessment.verdict === "UNMEASURED"
          ? "alert-callout"
          : "alert-callout alert-callout-bad";

  const verdictDescription =
    assessment.verdict === "SAFE"
      ? "Passes on-chain mint inspection, liquidity depth, and round-trip execution cost checks."
      : assessment.verdict === "CAUTION"
        ? "Tradeable with issuer controls or elevated slippage. Review controls below before sizing."
        : assessment.verdict === "UNMEASURED"
          ? "On-chain mint checks completed, but live pool liquidity or swap depth could not be measured. Verify quotes before trading."
          : isSalvageSellAllowed
            ? "New buys are blocked due to on-chain risk or liquidity limits. Existing holders can still exit."
            : "Blocked on both entry and exit because the mint restricts transfers on-chain.";

  const humanControls = collectHumanControls(assessment);
  const programLabel = humanizeTokenProgram(assessment.tokenProgramLabel);

  const inner = (
    <>
      <div className="card-header">
        <h2 className="card-title">TradeGuard pre-trade safety check</h2>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            fontSize: "var(--text-sm)",
          }}
        >
          <span className="caption">{programLabel}</span>
          {assessment.curatedRwaAllowlisted ? (
            <span className="text-cyan">Verified issuer</span>
          ) : null}
          {assessment.canonicalSettlementAllowlisted ? (
            <span className="text-cyan">Settlement asset</span>
          ) : null}
          {isSalvageSellAllowed ? (
            <Pill tone="warn">Exit allowed</Pill>
          ) : isHardSellBlocked ? (
            <Pill tone="bad">Transfers locked</Pill>
          ) : null}
          <CopyGuardBadge verdict={assessment.verdict} compact />
        </div>
      </div>

      <div className={calloutTone}>
        <strong>
          {assessment.symbol ? `${assessment.symbol} · ` : ""}
          {assessment.verdict}
        </strong>
        <span className="caption">{verdictDescription}</span>
      </div>

      <div className="stat-strip">
        <div className="stat-cell">
          <span className="kpi-label">Transfer fee</span>
          <span
            className={
              assessment.transferFeeBps > 50 ? "stat-value text-amber" : "stat-value"
            }
          >
            {formatBps(assessment.transferFeeBps)}
          </span>
          <span className="kpi-sub">
            Max cap: {formatBps(assessment.maxTransferFeeBps)}
          </span>
        </div>

        <div className="stat-cell">
          <span className="kpi-label">Round-trip cost</span>
          <span
            className={
              assessment.roundTripImpactBps === null
                ? "stat-value text-muted"
                : assessment.roundTripImpactBps > 250
                  ? "stat-value text-short"
                  : assessment.roundTripImpactBps > 120
                    ? "stat-value text-amber"
                    : "stat-value text-long"
            }
          >
            {formatBps(assessment.roundTripImpactBps)}
          </span>
          <span className="kpi-sub">
            At {formatCompactUsd(assessment.tradeSizeUsd)} size
            {assessment.depthClip10kImpactBps !== undefined &&
            assessment.depthClip10kImpactBps !== null
              ? ` · $10K: ${formatBps(assessment.depthClip10kImpactBps)}`
              : ""}
          </span>
        </div>

        <div className="stat-cell">
          <span className="kpi-label">Pool liquidity</span>
          <span className="stat-value">
            {formatCompactUsd(assessment.poolReserveUsd)}
          </span>
          <span className="kpi-sub">
            {assessment.routeDexes.length > 0
              ? assessment.routeDexes.slice(0, 3).join(", ")
              : "No active DEX route"}
          </span>
        </div>

        <div className="stat-cell">
          <span className="kpi-label">
            {hasNonUnitScaledUi ? "Split multiplier" : "Top-10 / GT score"}
          </span>
          <span className="stat-value">
            {hasNonUnitScaledUi && assessment.scaledUiMultiplier !== null
              ? formatMultiplier(assessment.scaledUiMultiplier)
              : assessment.gtScore !== null
                ? assessment.gtScore.toFixed(0)
                : "—"}
          </span>
          <span className="kpi-sub">
            Top-10 holders:{" "}
            {assessment.top10HolderPct !== null
              ? formatPct(assessment.top10HolderPct)
              : "—"}
          </span>
        </div>
      </div>

      {/* Plain-English Asset & Issuer Controls */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="kpi-label">Asset &amp; issuer controls</span>
        {humanControls.length === 0 ? (
          <div className="meta-strip">
            <span className="text-long">
              <span className="status-dot status-dot-good" aria-hidden="true" />
              No restrictive issuer controls detected on-chain.
            </span>
          </div>
        ) : (
          <ul
            className={`control-list ${assessment.verdict === "BLOCKED" ? "control-list-bad" : ""}`}
          >
            {humanControls.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Collapsible On-Chain Technical Mint Receipt for Engineers & Auditors */}
      <details className="issuer-disclosure" style={{ flex: "0 0 auto", width: "100%" }}>
        <summary style={{ justifyContent: "space-between" }}>
          <span style={{ color: "var(--ink-muted)", fontWeight: 500 }}>
            Technical mint receipt
          </span>
          <span className="issuer-inspect">
            Inspect raw flags
            <span className="issuer-chevron" aria-hidden="true">
              ▾
            </span>
          </span>
        </summary>
        <div className="issuer-body">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <Pill tone={assessment.tokenProgramLabel === "Token-2022" ? "cyan" : "neutral"}>
              Program: {assessment.tokenProgramLabel}
            </Pill>
            {assessment.extensionKinds.map((ext) => (
              <Pill key={ext} tone="neutral">
                {ext}
              </Pill>
            ))}
            {assessment.permanentDelegate ? (
              <Pill tone="warn">
                Delegate: {shortAddress(assessment.permanentDelegate)}
              </Pill>
            ) : null}
            {assessment.transferHookProgramId ? (
              <Pill tone="bad">
                Hook: {shortAddress(assessment.transferHookProgramId)}
              </Pill>
            ) : null}
            {assessment.dormantHookAuthority ? (
              <Pill tone="warn">
                HookAuth: {shortAddress(assessment.dormantHookAuthority)}
              </Pill>
            ) : null}
            {assessment.transferFeeConfigAuthority ? (
              <Pill tone="warn">
                FeeAuth: {shortAddress(assessment.transferFeeConfigAuthority)}
              </Pill>
            ) : null}
            {(assessment.unknownExtensionDiscriminants?.length ?? 0) > 0 ? (
              <Pill tone="bad">
                UnknownExt: {assessment.unknownExtensionDiscriminants!.join(", ")}
              </Pill>
            ) : null}
            {assessment.pendingScaledUiMultiplier !== undefined &&
            assessment.pendingScaledUiMultiplier !== null &&
            Math.abs(
              assessment.pendingScaledUiMultiplier - (assessment.scaledUiMultiplier ?? 1),
            ) > 1e-6 ? (
              <Pill tone="warn">
                Pending multiplier: {formatMultiplier(assessment.pendingScaledUiMultiplier)}
              </Pill>
            ) : null}
          </div>
        </div>
      </details>
    </>
  );

  if (embedded) {
    return (
      <div
        style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}
        aria-label="TradeGuard safety assessment"
      >
        {inner}
      </div>
    );
  }

  return (
    <section className="card" aria-label="TradeGuard safety assessment">
      {inner}
    </section>
  );
}
