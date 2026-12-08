"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { fetchIntelligenceState } from "./api";
import type { IntelligenceStateResponse } from "./types";

export type FreshnessStatus = "current" | "behind" | "overdue";

export interface FreshnessContextValue {
  readonly state: IntelligenceStateResponse | null;
  readonly snapshotSeq: number;
  readonly status: FreshnessStatus;
  readonly nextSyncLabel: string;
  readonly loading: boolean;
  readonly error: boolean;
  readonly refreshNow: () => void;
}

const POLL_INTERVAL_MS = 30_000;
const COUNTDOWN_TICK_MS = 1_000;

const DEFAULT_FRESHNESS_VALUE: FreshnessContextValue = {
  state: null,
  snapshotSeq: 0,
  status: "current",
  nextSyncLabel: "—",
  loading: false,
  error: false,
  refreshNow: () => {},
};

const FreshnessContext = createContext<FreshnessContextValue>(
  DEFAULT_FRESHNESS_VALUE,
);

function formatCountdownLabel(
  nextUpdateAtMs: number | null,
  nowMs: number | null,
): string {
  if (nextUpdateAtMs === null || nowMs === null || !Number.isFinite(nextUpdateAtMs)) {
    return "—";
  }
  const diffSec = Math.ceil((nextUpdateAtMs - nowMs) / 1000);
  if (diffSec <= 0) {
    return "due";
  }
  if (diffSec >= 3600) {
    const hours = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function computeStatus(
  state: IntelligenceStateResponse | null,
  nowMs: number | null,
): FreshnessStatus {
  if (!state) {
    return "behind";
  }
  if (state.freshness === "overdue") {
    return "overdue";
  }
  if (nowMs !== null && state.nextStateUpdateAtMs !== null) {
    const lagMs = nowMs - state.nextStateUpdateAtMs;
    const overdueThresholdMs = Math.max(state.alarmIntervalMs, 60_000);
    if (lagMs > overdueThresholdMs) {
      return "overdue";
    }
    if (lagMs > 15_000) {
      return "behind";
    }
  }
  return state.freshness;
}

export function FreshnessProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<IntelligenceStateResponse | null>(null);
  const [snapshotSeq, setSnapshotSeq] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);

  const inFlightRef = useRef(false);
  const lastUpdatedAtMsRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const pollState = useCallback(async (force = false) => {
    if (inFlightRef.current) {
      return;
    }
    if (!force && typeof document !== "undefined" && document.hidden) {
      return;
    }
    inFlightRef.current = true;
    setLoading(true);
    try {
      const next = await fetchIntelligenceState();
      if (!mountedRef.current) {
        return;
      }
      setState(next);
      setError(false);
      setNowMs(Date.now());
      const prevTs = lastUpdatedAtMsRef.current;
      if (prevTs === null) {
        lastUpdatedAtMsRef.current = next.stateUpdatedAtMs;
      } else if (next.stateUpdatedAtMs > prevTs) {
        lastUpdatedAtMsRef.current = next.stateUpdatedAtMs;
        setSnapshotSeq((seq) => seq + 1);
      }
    } catch {
      // Keep last known intelligence state on transient network failure.
      if (mountedRef.current) {
        setError(true);
        setNowMs(Date.now());
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const refreshNow = useCallback(() => {
    void pollState(true);
  }, [pollState]);

  useEffect(() => {
    mountedRef.current = true;
    setNowMs(Date.now());
    void pollState(true);

    const pollTimer = window.setInterval(() => {
      if (!document.hidden) {
        void pollState(false);
      }
    }, POLL_INTERVAL_MS);

    const countdownTimer = window.setInterval(() => {
      if (!document.hidden) {
        setNowMs(Date.now());
      }
    }, COUNTDOWN_TICK_MS);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        setNowMs(Date.now());
        void pollState(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      mountedRef.current = false;
      window.clearInterval(pollTimer);
      window.clearInterval(countdownTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [pollState]);

  const status = useMemo(() => computeStatus(state, nowMs), [state, nowMs]);

  const nextSyncLabel = useMemo(
    () => formatCountdownLabel(state?.nextStateUpdateAtMs ?? null, nowMs),
    [state?.nextStateUpdateAtMs, nowMs],
  );

  const value = useMemo<FreshnessContextValue>(
    () => ({
      state,
      snapshotSeq,
      status,
      nextSyncLabel,
      loading,
      error,
      refreshNow,
    }),
    [state, snapshotSeq, status, nextSyncLabel, loading, error, refreshNow],
  );

  return (
    <FreshnessContext.Provider value={value}>
      {children}
    </FreshnessContext.Provider>
  );
}

export function useFreshness(): FreshnessContextValue {
  return useContext(FreshnessContext);
}
