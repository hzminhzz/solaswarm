"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatSignedUsd } from "@/lib/api";

export interface EquityCurvePoint {
  readonly label: string;
  readonly cumulativePnlUsd: number;
  readonly drawdownUsd: number;
}

type SliceRange = "30D" | "90D" | "ALL";

const SLICE_OPTIONS: ReadonlyArray<SliceRange> = ["30D", "90D", "ALL"];

const SLICE_LABELS: Record<SliceRange, string> = {
  "30D": "30d",
  "90D": "90d",
  ALL: "All",
};

function slicePoints(
  points: ReadonlyArray<EquityCurvePoint>,
  range: SliceRange,
): ReadonlyArray<EquityCurvePoint> {
  if (range === "ALL" || points.length === 0) {
    return points;
  }
  const targetCount =
    range === "30D"
      ? Math.max(10, Math.ceil(points.length * 0.3))
      : Math.max(20, Math.ceil(points.length * 0.65));
  if (targetCount >= points.length) {
    return points;
  }
  return points.slice(points.length - targetCount);
}

export function EquityCurveChart({
  points,
  height = 220,
}: {
  points: ReadonlyArray<EquityCurvePoint>;
  height?: number;
}) {
  const [range, setRange] = useState<SliceRange>("ALL");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const visiblePoints = useMemo(
    () => slicePoints(points, range),
    [points, range],
  );

  useEffect(() => {
    setHoverIdx(null);
  }, [range, points]);

  if (points.length === 0) {
    return (
      <div className="empty-state" style={{ padding: "24px 16px" }}>
        <span className="caption">
          No equity curve observations available for this wallet.
        </span>
      </div>
    );
  }

  const width = 680;
  const padLeft = 68;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 26;
  const chartW = width - padLeft - padRight;
  const chartH = Math.max(80, height - padTop - padBottom);
  const topY = padTop;
  const bottomY = padTop + chartH;

  const pnlValues = visiblePoints.map((p) => p.cumulativePnlUsd);
  const ddValues = visiblePoints.map((p) => -Math.abs(p.drawdownUsd));
  const rawMin = Math.min(0, ...pnlValues, ...ddValues);
  const rawMax = Math.max(0, ...pnlValues);
  const rawSpan =
    rawMax - rawMin || Math.max(Math.abs(rawMax), Math.abs(rawMin), 1);
  const verticalPad = rawSpan * 0.1;

  const minVal = rawMin >= 0 ? rawMin - verticalPad : rawMin;
  const maxVal = rawMax <= 0 ? rawMax + verticalPad : rawMax;
  const span = maxVal - minVal || 1;

  const xFor = (idx: number) =>
    visiblePoints.length === 1
      ? padLeft + chartW / 2
      : padLeft + (idx / (visiblePoints.length - 1)) * chartW;
  const yFor = (val: number) =>
    padTop + chartH - ((val - minVal) / span) * chartH;

  const zeroY = yFor(0);
  const showZeroLabel =
    Math.abs(zeroY - topY) >= 14 && Math.abs(zeroY - bottomY) >= 14;

  const pnlCoords = visiblePoints.map((p, idx) => ({
    x: xFor(idx),
    y: yFor(p.cumulativePnlUsd),
    ddY: yFor(-Math.abs(p.drawdownUsd)),
  }));

  const isSinglePoint = visiblePoints.length === 1;
  const firstCoord = pnlCoords[0];
  const lastCoord = pnlCoords[pnlCoords.length - 1];

  const pnlLinePath = isSinglePoint
    ? ""
    : pnlCoords
        .map(
          (pt, idx) =>
            `${idx === 0 ? "M" : "L"}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`,
        )
        .join(" ");

  const pnlAreaPath =
    !isSinglePoint && firstCoord && lastCoord
      ? `${pnlLinePath} L${lastCoord.x.toFixed(2)},${zeroY.toFixed(2)} L${firstCoord.x.toFixed(2)},${zeroY.toFixed(2)} Z`
      : "";

  const ddLinePath = isSinglePoint
    ? ""
    : pnlCoords
        .map(
          (pt, idx) =>
            `${idx === 0 ? "M" : "L"}${pt.x.toFixed(2)},${pt.ddY.toFixed(2)}`,
        )
        .join(" ");

  const ddAreaPath =
    !isSinglePoint && firstCoord && lastCoord
      ? `${ddLinePath} L${lastCoord.x.toFixed(2)},${zeroY.toFixed(2)} L${firstCoord.x.toFixed(2)},${zeroY.toFixed(2)} Z`
      : "";

  const finalPnl = visiblePoints[visiblePoints.length - 1]?.cumulativePnlUsd ?? 0;
  const strokeColor = finalPnl >= 0 ? "var(--long)" : "var(--short)";
  const fillColor =
    finalPnl >= 0 ? "rgba(22, 199, 132, 0.16)" : "rgba(234, 57, 67, 0.16)";

  const firstLabel = visiblePoints[0]?.label ?? "";
  const midLabel = visiblePoints[Math.floor(visiblePoints.length / 2)]?.label ?? "";
  const lastLabel = visiblePoints[visiblePoints.length - 1]?.label ?? "";

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visiblePoints.length
      ? hoverIdx
      : null;
  const activePoint = activeIdx !== null ? visiblePoints[activeIdx] : null;
  const activeCoord = activeIdx !== null ? pnlCoords[activeIdx] : null;

  function updateHoverFromClientX(clientX: number) {
    const svg = svgRef.current;
    if (!svg || visiblePoints.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    if (visiblePoints.length === 1) {
      setHoverIdx(0);
      return;
    }
    const clampedRatio = Math.max(
      0,
      Math.min(1, (svgX - padLeft) / Math.max(1, chartW)),
    );
    const idx = Math.round(clampedRatio * (visiblePoints.length - 1));
    setHoverIdx(idx);
  }

  function handleKeyDown(e: React.KeyboardEvent<SVGSVGElement>) {
    if (visiblePoints.length === 0) return;
    if (e.key === "Escape") {
      setHoverIdx(null);
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setHoverIdx((prev) =>
        prev === null ? 0 : Math.min(visiblePoints.length - 1, prev + 1),
      );
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setHoverIdx((prev) =>
        prev === null
          ? visiblePoints.length - 1
          : Math.max(0, prev - 1),
      );
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      setHoverIdx(0);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      setHoverIdx(visiblePoints.length - 1);
    }
  }

  const tooltipW = 178;
  const tooltipH = 58;
  const tooltipX = activeCoord
    ? activeCoord.x + 12 + tooltipW <= width - padRight
      ? activeCoord.x + 12
      : Math.max(padLeft, activeCoord.x - tooltipW - 12)
    : 0;
  const tooltipY = activeCoord
    ? Math.max(
        topY,
        Math.min(bottomY - tooltipH, activeCoord.y - tooltipH / 2),
      )
    : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <span className="mono caption">
          {visiblePoints.length} of {points.length} obs ·{" "}
          {activePoint ? (
            <>
              {activePoint.label}:{" "}
              <span
                className={
                  activePoint.cumulativePnlUsd >= 0 ? "text-long" : "text-short"
                }
              >
                {formatSignedUsd(activePoint.cumulativePnlUsd)}
              </span>
            </>
          ) : (
            <>
              End:{" "}
              <span className={finalPnl >= 0 ? "text-long" : "text-short"}>
                {formatSignedUsd(finalPnl)}
              </span>
            </>
          )}
        </span>

        <div
          role="group"
          aria-label="Equity curve horizon"
          style={{ display: "flex", gap: 4 }}
        >
          {SLICE_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              className={range === opt ? "tab-btn tab-btn-active" : "tab-btn"}
              aria-pressed={range === opt}
              onClick={() => setRange(opt)}
            >
              {SLICE_LABELS[opt]}
            </button>
          ))}
        </div>
      </div>

      <div style={{ width: "100%", overflowX: "auto" }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          style={{
            width: "100%",
            height: "auto",
            minWidth: 340,
            display: "block",
            cursor: "crosshair",
            outline: "none",
          }}
          role="img"
          tabIndex={0}
          aria-label={`Cumulative realized PnL equity curve ending at ${formatSignedUsd(finalPnl)}. Use arrow keys or hover to inspect points.`}
          onPointerMove={(e) => updateHoverFromClientX(e.clientX)}
          onPointerLeave={() => setHoverIdx(null)}
          onKeyDown={handleKeyDown}
          onBlur={() => setHoverIdx(null)}
        >
          {/* Horizontal gridlines: max, zero, min */}
          <line
            x1={padLeft}
            y1={topY}
            x2={width - padRight}
            y2={topY}
            stroke="var(--border)"
            strokeWidth={1}
          />
          <line
            x1={padLeft}
            y1={zeroY}
            x2={width - padRight}
            y2={zeroY}
            stroke="var(--border-strong)"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          <line
            x1={padLeft}
            y1={bottomY}
            x2={width - padRight}
            y2={bottomY}
            stroke="var(--border)"
            strokeWidth={1}
          />

          {/* Drawdown area under zero */}
          {ddAreaPath ? (
            <path
              d={ddAreaPath}
              fill="rgba(234, 57, 67, 0.14)"
              stroke="none"
            />
          ) : null}

          {/* Cumulative PnL series: single-point vs multi-point */}
          {isSinglePoint && firstCoord ? (
            <>
              <line
                x1={padLeft}
                y1={firstCoord.y}
                x2={width - padRight}
                y2={firstCoord.y}
                stroke={strokeColor}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <circle
                cx={firstCoord.x}
                cy={firstCoord.y}
                r={4.5}
                fill={strokeColor}
                stroke="var(--bg-surface)"
                strokeWidth={1.5}
              />
            </>
          ) : (
            <>
              {pnlAreaPath ? (
                <path d={pnlAreaPath} fill={fillColor} stroke="none" />
              ) : null}
              <path
                d={pnlLinePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {lastCoord ? (
                <circle
                  cx={lastCoord.x}
                  cy={lastCoord.y}
                  r={3.5}
                  fill={strokeColor}
                  stroke="var(--bg-surface)"
                  strokeWidth={1.5}
                />
              ) : null}
            </>
          )}

          {/* Hover crosshair + active point highlight + tooltip */}
          {activeCoord && activePoint ? (
            <g pointerEvents="none">
              <line
                x1={activeCoord.x}
                y1={topY}
                x2={activeCoord.x}
                y2={bottomY}
                stroke="var(--cyan)"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              {activePoint.drawdownUsd > 0 ? (
                <circle
                  cx={activeCoord.x}
                  cy={activeCoord.ddY}
                  r={3.5}
                  fill="var(--short)"
                  stroke="var(--bg-surface)"
                  strokeWidth={1.5}
                />
              ) : null}
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={5}
                fill={strokeColor}
                stroke="var(--ink)"
                strokeWidth={1.5}
              />
              <rect
                x={tooltipX}
                y={tooltipY}
                width={tooltipW}
                height={tooltipH}
                rx={5}
                fill="var(--bg-elevated)"
                stroke="var(--border-strong)"
                strokeWidth={1}
              />
              <text
                x={tooltipX + 10}
                y={tooltipY + 16}
                fill="var(--ink-muted)"
                fontSize={10}
                fontFamily="var(--font-mono)"
              >
                {activePoint.label}
              </text>
              <text
                x={tooltipX + 10}
                y={tooltipY + 33}
                fill={
                  activePoint.cumulativePnlUsd >= 0
                    ? "var(--long)"
                    : "var(--short)"
                }
                fontSize={11}
                fontWeight={600}
                fontFamily="var(--font-mono)"
              >
                PnL: {formatSignedUsd(activePoint.cumulativePnlUsd)}
              </text>
              <text
                x={tooltipX + 10}
                y={tooltipY + 49}
                fill={
                  activePoint.drawdownUsd > 0
                    ? "var(--short)"
                    : "var(--ink-muted)"
                }
                fontSize={10}
                fontFamily="var(--font-mono)"
              >
                DD:{" "}
                {activePoint.drawdownUsd > 0
                  ? formatSignedUsd(-Math.abs(activePoint.drawdownUsd))
                  : "$0"}
              </text>
            </g>
          ) : null}

          {/* Y-axis labels */}
          <text
            x={padLeft - 8}
            y={topY + 4}
            textAnchor="end"
            fill="var(--ink-muted)"
            fontSize={10}
            fontFamily="var(--font-mono)"
          >
            {formatSignedUsd(maxVal)}
          </text>
          {showZeroLabel ? (
            <text
              x={padLeft - 8}
              y={zeroY + 3}
              textAnchor="end"
              fill="var(--ink-dim)"
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              $0
            </text>
          ) : null}
          <text
            x={padLeft - 8}
            y={bottomY + 3}
            textAnchor="end"
            fill="var(--ink-muted)"
            fontSize={10}
            fontFamily="var(--font-mono)"
          >
            {formatSignedUsd(minVal)}
          </text>

          {/* X-axis labels */}
          {isSinglePoint ? (
            <text
              x={padLeft + chartW / 2}
              y={height - 6}
              textAnchor="middle"
              fill="var(--ink-dim)"
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              {firstLabel}
            </text>
          ) : (
            <>
              <text
                x={padLeft}
                y={height - 6}
                textAnchor="start"
                fill="var(--ink-dim)"
                fontSize={10}
                fontFamily="var(--font-mono)"
              >
                {firstLabel}
              </text>
              {visiblePoints.length > 2 ? (
                <text
                  x={padLeft + chartW / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fill="var(--ink-dim)"
                  fontSize={10}
                  fontFamily="var(--font-mono)"
                >
                  {midLabel}
                </text>
              ) : null}
              <text
                x={width - padRight}
                y={height - 6}
                textAnchor="end"
                fill="var(--ink-dim)"
                fontSize={10}
                fontFamily="var(--font-mono)"
              >
                {lastLabel}
              </text>
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
