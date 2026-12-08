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
import { fetchWalletProfile } from "@/lib/api";
import type { WalletProfileResponse } from "@/lib/types";
import { useFreshness } from "@/lib/use-freshness";

const MAX_CACHE_ENTRIES = 100;
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface WalletDrawerContextValue {
  readonly activeAddress: string | null;
  readonly openWallet: (address: string) => void;
  readonly closeWallet: () => void;
  readonly profile: WalletProfileResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly retry: () => void;
}

const DEFAULT_WALLET_DRAWER_VALUE: WalletDrawerContextValue = {
  activeAddress: null,
  openWallet: () => {},
  closeWallet: () => {},
  profile: null,
  loading: false,
  error: null,
  retry: () => {},
};

const WalletDrawerContext = createContext<WalletDrawerContextValue>(
  DEFAULT_WALLET_DRAWER_VALUE,
);

function getLruEntry(
  cache: Map<string, WalletProfileResponse>,
  key: string,
): WalletProfileResponse | undefined {
  const existing = cache.get(key);
  if (existing === undefined) {
    return undefined;
  }
  cache.delete(key);
  cache.set(key, existing);
  return existing;
}

function setLruEntry(
  cache: Map<string, WalletProfileResponse>,
  key: string,
  value: WalletProfileResponse,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    cache.delete(oldestKey);
  }
}

export function WalletDrawerProvider({ children }: { children: ReactNode }) {
  const { state } = useFreshness();
  const snapshotVersion = state?.stateUpdatedAtMs ?? 0;

  const [activeAddress, setActiveAddress] = useState<string | null>(null);
  const [profile, setProfile] = useState<WalletProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  const cacheRef = useRef<Map<string, WalletProfileResponse>>(new Map());
  const bypassCacheOnceRef = useRef(false);

  const openWallet = useCallback((address: string) => {
    const trimmed = address.trim();
    if (!trimmed) {
      return;
    }
    setActiveAddress(trimmed);
  }, []);

  const closeWallet = useCallback(() => {
    setActiveAddress(null);
  }, []);

  const retry = useCallback(() => {
    bypassCacheOnceRef.current = true;
    setRetrySeq((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!activeAddress) {
      setProfile(null);
      setLoading(false);
      setError(null);
      return;
    }

    if (!BASE58_RE.test(activeAddress)) {
      setProfile(null);
      setLoading(false);
      setError("Invalid Solana wallet address format (expected base58, 32–44 characters).");
      return;
    }

    const cacheKey = `${activeAddress}@${snapshotVersion}`;
    const shouldBypass = bypassCacheOnceRef.current;
    bypassCacheOnceRef.current = false;

    if (!shouldBypass) {
      const cached = getLruEntry(cacheRef.current, cacheKey);
      if (cached) {
        setProfile(cached);
        setLoading(false);
        setError(null);
        return;
      }
    }

    let cancelled = false;
    setProfile(null);
    setLoading(true);
    setError(null);

    void fetchWalletProfile(activeAddress)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setLruEntry(cacheRef.current, cacheKey, res);
        setProfile(res);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        setProfile(null);
        setError(
          err instanceof Error ? err.message : "Failed to load wallet profile.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeAddress, snapshotVersion, retrySeq]);

  const value = useMemo<WalletDrawerContextValue>(
    () => ({
      activeAddress,
      openWallet,
      closeWallet,
      profile,
      loading,
      error,
      retry,
    }),
    [activeAddress, openWallet, closeWallet, profile, loading, error, retry],
  );

  return (
    <WalletDrawerContext.Provider value={value}>
      {children}
    </WalletDrawerContext.Provider>
  );
}

export function useWalletDrawer(): WalletDrawerContextValue {
  return useContext(WalletDrawerContext);
}
