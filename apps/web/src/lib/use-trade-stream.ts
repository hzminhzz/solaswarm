"use client";

import { useEffect, useRef, useState } from "react";
import { getStreamWsUrl } from "./api";
import type { StreamPriceTick, StreamSwarmUpdate, TapeTradeRow } from "./types";

export type TradeStreamStatus = "idle" | "connecting" | "live" | "reconnecting" | "offline";

export interface UseTradeStreamOptions {
  readonly enabled?: boolean;
  readonly mint?: string | null;
  readonly poolAddress?: string | null;
  readonly maxLiveTrades?: number;
}

export interface UseTradeStreamResult {
  readonly status: TradeStreamStatus;
  readonly upstreamState: string | null;
  readonly liveTrades: ReadonlyArray<TapeTradeRow>;
  readonly livePrices: Readonly<Record<string, StreamPriceTick>>;
  readonly swarmUpdates: Readonly<Record<string, StreamSwarmUpdate>>;
  readonly swarmUpdateSeq: number;
  readonly tickCount: number;
}

const MAX_RECONNECT_DELAY_MS = 15_000;
const HEARTBEAT_INTERVAL_MS = 25_000;

export function useTradeStream(opts: UseTradeStreamOptions = {}): UseTradeStreamResult {
  const enabled = opts.enabled ?? true;
  const mint = opts.mint?.trim() || null;
  const poolAddress = opts.poolAddress?.trim() || null;
  const maxLiveTrades = Math.max(10, Math.min(120, opts.maxLiveTrades ?? 60));

  const [status, setStatus] = useState<TradeStreamStatus>(enabled ? "connecting" : "idle");
  const [upstreamState, setUpstreamState] = useState<string | null>(null);
  const [liveTrades, setLiveTrades] = useState<ReadonlyArray<TapeTradeRow>>([]);
  const [livePrices, setLivePrices] = useState<Readonly<Record<string, StreamPriceTick>>>({});
  const [swarmUpdates, setSwarmUpdates] = useState<Readonly<Record<string, StreamSwarmUpdate>>>({});
  const [swarmUpdateSeq, setSwarmUpdateSeq] = useState(0);
  const [tickCount, setTickCount] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const attemptsRef = useRef(0);

  useEffect(() => {
    setLiveTrades([]);
    if (!enabled || typeof window === "undefined" || typeof WebSocket === "undefined") {
      setStatus("idle");
      return;
    }

    let disposed = false;

    const clearTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (heartbeatTimerRef.current !== null) {
        window.clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      clearTimers();

      const wsUrl = getStreamWsUrl({ mint, poolAddress });
      setStatus(attemptsRef.current === 0 ? "connecting" : "reconnecting");

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setStatus("offline");
        return;
      }
      wsRef.current = ws;

      ws.addEventListener("open", () => {
        if (disposed) {
          ws.close(1000, "unmount");
          return;
        }
        attemptsRef.current = 0;
        setStatus("live");
        heartbeatTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: "ping" }));
            } catch {
              // Close handler will reconnect
            }
          }
        }, HEARTBEAT_INTERVAL_MS);
      });

      ws.addEventListener("message", (event) => {
        if (disposed || typeof event.data !== "string") return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }

        const msgType = msg.type;
        if (msgType === "hello") {
          if (typeof msg.upstreamState === "string") {
            setUpstreamState(msg.upstreamState);
          }
          if (Array.isArray(msg.recentTrades) && msg.recentTrades.length > 0) {
            const incoming = msg.recentTrades as TapeTradeRow[];
            setLiveTrades((prev) => {
              const seen = new Set<string>();
              const merged: TapeTradeRow[] = [];
              for (const row of [...incoming, ...prev]) {
                const key = row.txHash || row.id;
                if (seen.has(key)) continue;
                seen.add(key);
                merged.push(row);
                if (merged.length >= maxLiveTrades) break;
              }
              return merged;
            });
          }
          if (Array.isArray(msg.latestPrices) && msg.latestPrices.length > 0) {
            const incomingPrices = msg.latestPrices as StreamPriceTick[];
            setLivePrices((prev) => {
              const next = { ...prev };
              for (const tick of incomingPrices) {
                if (tick && typeof tick.mint === "string" && typeof tick.priceUsd === "number") {
                  next[tick.mint] = tick;
                }
              }
              return next;
            });
          }
          return;
        }

        if (msgType === "status") {
          if (typeof msg.upstreamState === "string") {
            setUpstreamState(msg.upstreamState);
          }
          return;
        }

        if (msgType === "trade" && msg.data && typeof msg.data === "object") {
          const trade = msg.data as TapeTradeRow;
          setTickCount((c) => c + 1);
          setLiveTrades((prev) => {
            const key = trade.txHash || trade.id;
            const filtered = prev.filter((item) => (item.txHash || item.id) !== key);
            return [trade, ...filtered].slice(0, maxLiveTrades);
          });
          return;
        }

        if (msgType === "price" && msg.data && typeof msg.data === "object") {
          const tick = msg.data as StreamPriceTick;
          if (typeof tick.mint === "string" && typeof tick.priceUsd === "number") {
            setTickCount((c) => c + 1);
            setLivePrices((prev) => ({
              ...prev,
              [tick.mint]: tick,
            }));
          }
          return;
        }

        if (msgType === "swarm_update" && msg.data && typeof msg.data === "object") {
          const update = msg.data as StreamSwarmUpdate;
          if (typeof update.formationKey === "string") {
            setTickCount((c) => c + 1);
            setSwarmUpdates((prev) => ({
              ...prev,
              [update.formationKey]: update,
            }));
            setSwarmUpdateSeq((s) => s + 1);
          }
          return;
        }

        if (msgType === "crucible_open") {
          setTickCount((c) => c + 1);
          setSwarmUpdateSeq((s) => s + 1);
        }
      });

      ws.addEventListener("close", () => {
        clearTimers();
        if (disposed) return;
        attemptsRef.current += 1;
        const delayMs = Math.min(
          MAX_RECONNECT_DELAY_MS,
          1_500 * 2 ** Math.min(attemptsRef.current - 1, 4),
        );
        setStatus(attemptsRef.current >= 5 ? "offline" : "reconnecting");
        reconnectTimerRef.current = window.setTimeout(connect, delayMs);
      });

      ws.addEventListener("error", () => {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      });
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        try {
          ws.close(1000, "page_unmount");
        } catch {
          // Ignore
        }
      }
    };
  }, [enabled, mint, poolAddress, maxLiveTrades]);

  return {
    status,
    upstreamState,
    liveTrades,
    livePrices,
    swarmUpdates,
    swarmUpdateSeq,
    tickCount,
  };
}
