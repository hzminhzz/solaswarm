import {
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatPct,
  sanitizeReasonText,
  shortAddress,
} from "@/lib/api";
import type { CopyGuardAssessment } from "@/lib/types";
import { CopyGuardBadge, Pill } from "./Badges";

export function CopyGuardPanel({
  assessment,
}: {
  assessment: CopyGuardAssessment;
}) {
  const calloutTone =
    assessment.verdict === "SAFE"
      ? "alert-callout alert-callout-good"
      : assessment.verdict === "CAUTION"
        ? "alert-callout alert-callout-warn"
        : "alert-callout alert-callout-bad";

  const verdictDescription =
    assessment.verdict === "SAFE"
      ? "Token passes Token-2022 safety inspection, reserve depth, and Jupiter round-trip impact thresholds."
      : assessment.verdict === "CAUTION"
        ? "Tradeable with elevated execution friction or issuer controls. Inspect restrictions before sizing."
        : "Blocked by CopyGuard invariants. Do not execute until blocking Token-2022 or liquidity conditions clear.";

  return (
    <section className="card" aria-label="CopyGuard safety assessment">
      <div className="card-header">
        <h2 className="card-title">CopyGuard safety &amp; Token-2022 gate</h2>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            fontSize: "var(--text-sm)",
          }}
        >
          <span
            className={
              assessment.tokenProgramLabel === "Token-2022" ? "mono text-cyan" : "mono text-muted"
            }
          >
            {assessment.tokenProgramLabel}
          </span>
          {assessment.curatedRwaAllowlisted ? (
            <span className="text-cyan">Curated RWA allowlist</span>
          ) : null}
          <CopyGuardBadge verdict={assessment.verdict} />
        </div>
      </div>

      <div className={calloutTone}>
        <strong>
          {assessment.symbol ? `${assessment.symbol} · ` : ""}
          Verdict: {assessment.verdict}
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
          <span className="kpi-label">Round-trip impact</span>
          <span
            className={
              assessment.roundTripImpactBps !== null &&
              assessment.roundTripImpactBps > 250
                ? "stat-value text-short"
                : assessment.roundTripImpactBps !== null &&
                    assessment.roundTripImpactBps > 120
                  ? "stat-value text-amber"
                  : "stat-value text-long"
            }
          >
            {formatBps(assessment.roundTripImpactBps)}
          </span>
          <span className="kpi-sub">
            At {formatCompactUsd(assessment.tradeSizeUsd)} clip
          </span>
        </div>

        <div className="stat-cell">
          <span className="kpi-label">Pool reserve depth</span>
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
          <span className="kpi-label">GT score / top-10</span>
          <span className="stat-value">
            {assessment.gtScore !== null ? assessment.gtScore.toFixed(0) : "—"}
          </span>
          <span className="kpi-sub">
            Top-10 holders:{" "}
            {assessment.top10HolderPct !== null
              ? formatPct(assessment.top10HolderPct)
              : "—"}
          </span>
        </div>
      </div>

      {/* Token-2022 Extensions & Risk Flags */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="kpi-label">Token-2022 extensions &amp; authority flags</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {assessment.extensionKinds.length > 0 ? (
            assessment.extensionKinds.map((ext) => (
              <Pill key={ext} tone="cyan">
                {ext}
              </Pill>
            ))
          ) : (
            <Pill tone="neutral">Standard SPL, no Token-2022 extensions</Pill>
          )}
          {assessment.defaultAccountStateFrozen ? (
            <Pill tone="bad">DefaultAccountState: frozen</Pill>
          ) : null}
          {assessment.paused ? <Pill tone="bad">Paused</Pill> : null}
          {assessment.pausable && !assessment.paused ? (
            <Pill tone="warn">Pausable, unpaused</Pill>
          ) : null}
          {assessment.nonTransferable ? (
            <Pill tone="bad">NonTransferable</Pill>
          ) : null}
          {assessment.permanentDelegate ? (
            <Pill tone="warn">
              PermanentDelegate: {shortAddress(assessment.permanentDelegate)}
            </Pill>
          ) : null}
          {assessment.transferHookProgramId ? (
            <Pill tone="bad">
              TransferHook: {shortAddress(assessment.transferHookProgramId)}
            </Pill>
          ) : null}
          {assessment.scaledUiMultiplier !== null ? (
            <Pill tone="cyan">
              ScaledUi: {formatMultiplier(assessment.scaledUiMultiplier)}
            </Pill>
          ) : null}
        </div>
      </div>

      {/* Issuer Restrictions */}
      {assessment.issuerRestrictions.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="kpi-label">Issuer &amp; compliance restrictions</span>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              color: "var(--amber)",
              fontSize: "var(--text-sm)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {assessment.issuerRestrictions.map((item) => (
              <li key={item}>{sanitizeReasonText(item)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Block / Caution Reasons */}
      {assessment.reasons.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="kpi-label">Gate reasons ({assessment.reasons.length})</span>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              color:
                assessment.verdict === "BLOCKED"
                  ? "var(--short)"
                  : assessment.verdict === "CAUTION"
                    ? "var(--amber)"
                    : "var(--ink-muted)",
              fontSize: "var(--text-sm)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {assessment.reasons.map((reason) => (
              <li key={reason}>{sanitizeReasonText(reason)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
