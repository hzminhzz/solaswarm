"use client";

import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineData,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchTokenOhlcv, formatCompactUsd, formatUsd } from "@/lib/api";
import type { TapeTradeRow, TokenOhlcvBar, TokenOhlcvTimeframe } from "@/lib/types";

const TIMEFRAMES: ReadonlyArray<{ readonly id: TokenOhlcvTimeframe; readonly label: string }> = [
  { id: "1m", label: "1m" },
  { id: "5m", label: "5m" },
  { id: "15m", label: "15m" },
  { id: "1h", label: "1h" },
  { id: "4h", label: "4h" },
  { id: "1d", label: "1D" },
];

const SESSION_OHLCV_CACHE = new Map<string, ReadonlyArray<TokenOhlcvBar>>();

export interface TokenCandleChartProps {
  readonly mint: string;
  readonly symbol: string;
  readonly poolAddress: string | null;
  readonly initialCandles: ReadonlyArray<TokenOhlcvBar>;
  readonly livePriceUsd: number | null;
  readonly trades: ReadonlyArray<TapeTradeRow>;
  readonly isBlockedFrozen?: boolean;
  readonly blockSummary?: string | null;
}

function normalizeCandles(raw: ReadonlyArray<TokenOhlcvBar>): TokenOhlcvBar[] {
  const byTs = new Map<number, TokenOhlcvBar>();
  for (const bar of raw) {
    if (
      !Number.isFinite(bar.ts) ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close)
    ) {
      continue;
    }
    const tsSec = bar.ts > 1_000_000_000_000 ? Math.floor(bar.ts / 1000) : Math.floor(bar.ts);
    if (tsSec <= 0) continue;
    byTs.set(tsSec, {
      ts: tsSec,
      open: bar.open,
      high: Math.max(bar.open, bar.high, bar.low, bar.close),
      low: Math.min(bar.open, bar.high, bar.low, bar.close),
      close: bar.close,
      volume: Number.isFinite(bar.volume) && bar.volume >= 0 ? bar.volume : 0,
    });
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

function computePricePrecision(candles: ReadonlyArray<TokenOhlcvBar>): {
  readonly precision: number;
  readonly minMove: number;
} {
  const sample = candles[candles.length - 1]?.close ?? candles[0]?.close ?? 1;
  const abs = Math.abs(sample);
  if (abs === 0 || !Number.isFinite(abs)) return { precision: 4, minMove: 0.0001 };
  if (abs >= 100) return { precision: 2, minMove: 0.01 };
  if (abs >= 1) return { precision: 3, minMove: 0.001 };
  if (abs >= 0.01) return { precision: 4, minMove: 0.0001 };
  if (abs >= 0.0001) return { precision: 6, minMove: 0.000001 };
  return { precision: 8, minMove: 0.00000001 };
}

function computeEma(candles: ReadonlyArray<TokenOhlcvBar>, period: number): LineData<Time>[] {
  if (candles.length === 0) return [];
  const k = 2 / (period + 1);
  let ema = candles[0]!.close;
  const out: LineData<Time>[] = [];
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i]!;
    ema = i === 0 ? c.close : c.close * k + ema * (1 - k);
    out.push({ time: c.ts as UTCTimestamp, value: ema });
  }
  return out;
}

function buildSmartFlowMarkers(
  candles: ReadonlyArray<TokenOhlcvBar>,
  trades: ReadonlyArray<TapeTradeRow>,
): SeriesMarker<Time>[] {
  if (candles.length === 0 || trades.length === 0) return [];
  const firstTs = candles[0]!.ts;
  const lastTs = candles[candles.length - 1]!.ts;
  const stepSec =
    candles.length >= 2 ? Math.max(60, candles[candles.length - 1]!.ts - candles[candles.length - 2]!.ts) : 3600;

  const grouped = new Map<number, { buyUsd: number; sellUsd: number }>();
  for (const t of trades) {
    const ms = Date.parse(t.blockTimestamp);
    if (!Number.isFinite(ms)) continue;
    const tradeSec = Math.floor(ms / 1000);
    if (tradeSec < firstTs - stepSec || tradeSec > lastTs + stepSec) continue;

    // Snap trade timestamp to closest candle open time <= tradeSec (or nearest bar)
    let matchedTs = candles[0]!.ts;
    for (let i = 0; i < candles.length; i += 1) {
      if (candles[i]!.ts <= tradeSec) {
        matchedTs = candles[i]!.ts;
      } else {
        break;
      }
    }
    const prev = grouped.get(matchedTs) ?? { buyUsd: 0, sellUsd: 0 };
    if (t.kind === "buy") {
      prev.buyUsd += t.volumeInUsd;
    } else {
      prev.sellUsd += t.volumeInUsd;
    }
    grouped.set(matchedTs, prev);
  }

  const markers: SeriesMarker<Time>[] = [];
  for (const [ts, flow] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    const isNetBuy = flow.buyUsd >= flow.sellUsd;
    markers.push({
      time: ts as UTCTimestamp,
      position: isNetBuy ? "belowBar" : "aboveBar",
      color: isNetBuy ? "#16C784" : "#EA3943",
      shape: isNetBuy ? "arrowUp" : "arrowDown",
      text: isNetBuy ? `B ${formatCompactUsd(flow.buyUsd)}` : `S ${formatCompactUsd(flow.sellUsd)}`,
    });
  }
  return markers.slice(-16);
}

export function TokenCandleChart({
  mint,
  symbol,
  poolAddress,
  initialCandles,
  livePriceUsd,
  trades,
  isBlockedFrozen = false,
  blockSummary = null,
}: TokenCandleChartProps) {
  const [timeframe, setTimeframe] = useState<TokenOhlcvTimeframe>("1h");
  const [candles, setCandles] = useState<ReadonlyArray<TokenOhlcvBar>>(() =>
    normalizeCandles(initialCandles),
  );
  const [loadingTf, setLoadingTf] = useState(false);
  const [tfError, setTfError] = useState<string | null>(null);
  const [showEma, setShowEma] = useState(true);
  const [showSmartFlow, setShowSmartFlow] = useState(true);
  const [hoveredBar, setHoveredBar] = useState<TokenOhlcvBar | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const latestBarRef = useRef<TokenOhlcvBar | null>(null);
  const candlesByTsRef = useRef<Map<number, TokenOhlcvBar>>(new Map());

  // Reset timeframe & hydrate immediately on mint or initialCandles update
  useEffect(() => {
    const norm = normalizeCandles(initialCandles);
    setTimeframe("1h");
    setCandles(norm);
    setTfError(null);
    setLoadingTf(false);
    setHoveredBar(null);
    if (norm.length > 0) {
      SESSION_OHLCV_CACHE.set(`${mint}:1h`, norm);
    }
  }, [mint, initialCandles]);

  // Fetch non-default timeframes on demand via GET /v1/token/:mint/ohlcv
  useEffect(() => {
    if (timeframe === "1h") {
      const cached = SESSION_OHLCV_CACHE.get(`${mint}:1h`) ?? normalizeCandles(initialCandles);
      setCandles(cached);
      setLoadingTf(false);
      setTfError(null);
      return;
    }

    const cacheKey = `${mint}:${timeframe}`;
    const cached = SESSION_OHLCV_CACHE.get(cacheKey);
    if (cached) {
      setCandles(cached);
      setLoadingTf(false);
      setTfError(null);
      return;
    }

    const controller = new AbortController();
    setLoadingTf(true);
    setTfError(null);
    void fetchTokenOhlcv(mint, timeframe, poolAddress, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const norm = normalizeCandles(res.candles);
        SESSION_OHLCV_CACHE.set(cacheKey, norm);
        setCandles(norm);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setTfError(err instanceof Error ? err.message : "Unable to load timeframe candles.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingTf(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [mint, timeframe, poolAddress, initialCandles]);

  const sortedCandles = useMemo(() => normalizeCandles(candles), [candles]);
  const markers = useMemo(
    () => (showSmartFlow ? buildSmartFlowMarkers(sortedCandles, trades) : []),
    [showSmartFlow, sortedCandles, trades],
  );

  // Create and manage the Lightweight Charts v5 canvas instance
  useEffect(() => {
    const el = containerRef.current;
    if (!el || sortedCandles.length === 0) {
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        candleSeriesRef.current = null;
        volumeSeriesRef.current = null;
        emaSeriesRef.current = null;
        markersPluginRef.current = null;
      }
      return;
    }

    const precisionCfg = computePricePrecision(sortedCandles);
    const chart = createChart(el, {
      width: el.clientWidth || 720,
      height: el.clientHeight || 420,
      layout: {
        background: { type: ColorType.Solid, color: "#080B0F" },
        textColor: "#8D9AAB",
        fontFamily: "var(--font-mono), ui-monospace, monospace",
        fontSize: 12,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(31, 40, 52, 0.55)" },
        horzLines: { color: "rgba(31, 40, 52, 0.55)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "rgba(56, 189, 248, 0.45)",
          labelBackgroundColor: "#131922",
        },
        horzLine: {
          color: "rgba(56, 189, 248, 0.45)",
          labelBackgroundColor: "#131922",
        },
      },
      rightPriceScale: {
        borderColor: "#1F2834",
        scaleMargins: { top: 0.1, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "#1F2834",
        timeVisible: timeframe !== "1d",
        secondsVisible: false,
        rightOffset: 6,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#16C784",
      downColor: "#EA3943",
      wickUpColor: "#16C784",
      wickDownColor: "#EA3943",
      borderVisible: false,
      priceFormat: {
        type: "price",
        precision: precisionCfg.precision,
        minMove: precisionCfg.minMove,
      },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    const emaSeries = chart.addSeries(LineSeries, {
      color: "rgba(56, 189, 248, 0.85)",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const candleData: CandlestickData<Time>[] = [];
    const volumeData: HistogramData<Time>[] = [];
    const lookup = new Map<number, TokenOhlcvBar>();
    for (const b of sortedCandles) {
      lookup.set(b.ts, b);
      const t = b.ts as UTCTimestamp;
      candleData.push({
        time: t,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      });
      volumeData.push({
        time: t,
        value: b.volume,
        color: b.close >= b.open ? "rgba(22, 199, 132, 0.28)" : "rgba(234, 57, 67, 0.28)",
      });
    }
    candlesByTsRef.current = lookup;
    latestBarRef.current = sortedCandles[sortedCandles.length - 1] ?? null;

    candleSeries.setData(candleData);
    volumeSeries.setData(volumeData);
    if (showEma) {
      emaSeries.setData(computeEma(sortedCandles, 20));
    }

    const markersPlugin = createSeriesMarkers(candleSeries, markers);
    chart.timeScale().fitContent();

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== "number") {
        setHoveredBar(null);
        return;
      }
      const match = candlesByTsRef.current.get(param.time) ?? null;
      setHoveredBar(match);
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    emaSeriesRef.current = emaSeries;
    markersPluginRef.current = markersPlugin;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !chartRef.current) return;
      const w = Math.floor(entry.contentRect.width);
      const h = Math.floor(entry.contentRect.height);
      if (w > 0 && h > 0) {
        chartRef.current.applyOptions({ width: w, height: h });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      markersPlugin.detach();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      emaSeriesRef.current = null;
      markersPluginRef.current = null;
    };
  }, [sortedCandles, timeframe]);

  // Toggle EMA 20 cleanly without tearing down the chart
  useEffect(() => {
    const emaSeries = emaSeriesRef.current;
    if (!emaSeries) return;
    if (showEma && sortedCandles.length > 0) {
      emaSeries.setData(computeEma(sortedCandles, 20));
    } else {
      emaSeries.setData([]);
    }
  }, [showEma, sortedCandles]);

  // Toggle smart-flow markers cleanly
  useEffect(() => {
    if (!markersPluginRef.current) return;
    markersPluginRef.current.setMarkers(markers);
  }, [markers]);

  // Live WebSocket price tick updates the forming rightmost candle
  useEffect(() => {
    if (
      livePriceUsd === null ||
      !Number.isFinite(livePriceUsd) ||
      livePriceUsd <= 0 ||
      !candleSeriesRef.current ||
      !latestBarRef.current
    ) {
      return;
    }
    const prev = latestBarRef.current;
    const updated: TokenOhlcvBar = {
      ...prev,
      high: Math.max(prev.high, livePriceUsd),
      low: Math.min(prev.low, livePriceUsd),
      close: livePriceUsd,
    };
    latestBarRef.current = updated;
    candlesByTsRef.current.set(updated.ts, updated);
    candleSeriesRef.current.update({
      time: updated.ts as UTCTimestamp,
      open: updated.open,
      high: updated.high,
      low: updated.low,
      close: updated.close,
    });
  }, [livePriceUsd]);

  const activeBar = hoveredBar ?? sortedCandles[sortedCandles.length - 1] ?? null;
  const barChangePct =
    activeBar && activeBar.open > 0
      ? ((activeBar.close - activeBar.open) / activeBar.open) * 100
      : null;

  return (
    <section className="card chart-shell" aria-label={`${symbol} candlestick chart`}>
      <div className="chart-toolbar">
        <div className="tab-strip" role="group" aria-label="Chart timeframe">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              type="button"
              className={`tab-btn ${timeframe === tf.id ? "tab-btn-active" : ""}`}
              aria-pressed={timeframe === tf.id}
              onClick={() => setTimeframe(tf.id)}
            >
              {tf.label}
            </button>
          ))}
        </div>

        <div className="chart-toolbar-right">
          <button
            type="button"
            className={`tab-btn chart-toggle-btn ${showEma ? "tab-btn-active" : ""}`}
            aria-pressed={showEma}
            onClick={() => setShowEma((v) => !v)}
          >
            EMA 20
          </button>
          <button
            type="button"
            className={`tab-btn chart-toggle-btn ${showSmartFlow ? "tab-btn-active" : ""}`}
            aria-pressed={showSmartFlow}
            onClick={() => setShowSmartFlow((v) => !v)}
          >
            Smart Flow
          </button>
          {loadingTf ? <span className="caption mono">Loading…</span> : null}
        </div>
      </div>

      {sortedCandles.length > 0 ? (
        <div className="chart-stage">
          {activeBar ? (
            <div className="chart-legend mono num" aria-live="off">
              <span className="chart-legend-sym">{symbol}</span>
              <span>
                O <strong>{formatUsd(activeBar.open)}</strong>
              </span>
              <span>
                H <strong>{formatUsd(activeBar.high)}</strong>
              </span>
              <span>
                L <strong>{formatUsd(activeBar.low)}</strong>
              </span>
              <span>
                C{" "}
                <strong className={activeBar.close >= activeBar.open ? "text-long" : "text-short"}>
                  {formatUsd(activeBar.close)}
                </strong>
              </span>
              {barChangePct !== null ? (
                <span className={barChangePct >= 0 ? "text-long" : "text-short"}>
                  {barChangePct >= 0 ? "+" : ""}
                  {barChangePct.toFixed(2)}%
                </span>
              ) : null}
              <span>
                Vol <strong>{formatCompactUsd(activeBar.volume)}</strong>
              </span>
            </div>
          ) : null}

          <div ref={containerRef} className="chart-canvas-host" />
        </div>
      ) : (
        <div className="chart-empty-stage">
          <div style={{ fontWeight: 600, color: isBlockedFrozen ? "var(--short)" : "var(--ink)" }}>
            {isBlockedFrozen
              ? `${symbol} is KYC-locked — no open public DEX chart`
              : tfError
                ? "Chart data temporarily unavailable"
                : `No public pool candles for ${symbol} on ${timeframe}`}
          </div>
          <p className="caption" style={{ margin: 0, maxWidth: "56ch" }}>
            {isBlockedFrozen
              ? (blockSummary ??
                "New wallets receive frozen accounts on this mint, so public swaps revert on-chain. TradeGuard blocks buys before execution.")
              : tfError
                ? tfError
                : "Switch timeframe or choose another liquid Solana token or tokenized equity from the Markets list."}
          </p>
        </div>
      )}
    </section>
  );
}
