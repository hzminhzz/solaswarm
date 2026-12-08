"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { CopyGuardAssessment, CopyGuardTradeSide } from "@/lib/types";

export interface TradeDrawerRequest {
  readonly tokenMint: string;
  readonly symbol: string;
  readonly side?: CopyGuardTradeSide;
  readonly settlement?: "USDC" | "SOL";
  readonly amountUsd?: number;
  readonly tokenAmountRaw?: string;
  readonly holdingBalanceRaw?: string;
  readonly holdingBalanceUi?: number;
  readonly holdingDecimals?: number;
  readonly priceUsd?: number | null;
  readonly initialAssessment?: CopyGuardAssessment;
}

export interface TradeDrawerContextValue {
  readonly activeTrade: TradeDrawerRequest | null;
  readonly sessionId: number;
  readonly openTrade: (req: TradeDrawerRequest) => void;
  readonly closeTrade: () => void;
}

const DEFAULT_TRADE_DRAWER_VALUE: TradeDrawerContextValue = {
  activeTrade: null,
  sessionId: 0,
  openTrade: () => {},
  closeTrade: () => {},
};

const TradeDrawerContext = createContext<TradeDrawerContextValue>(
  DEFAULT_TRADE_DRAWER_VALUE,
);

export function TradeDrawerProvider({ children }: { children: ReactNode }) {
  const [activeTrade, setActiveTrade] = useState<TradeDrawerRequest | null>(
    null,
  );
  const [sessionId, setSessionId] = useState(0);

  const openTrade = useCallback((req: TradeDrawerRequest) => {
    const trimmedMint = req.tokenMint.trim();
    if (!trimmedMint) {
      return;
    }
    setActiveTrade({
      ...req,
      tokenMint: trimmedMint,
      symbol: req.symbol.trim() || trimmedMint.slice(0, 6),
    });
    setSessionId((n) => n + 1);
  }, []);

  const closeTrade = useCallback(() => {
    setActiveTrade(null);
  }, []);

  const value = useMemo<TradeDrawerContextValue>(
    () => ({
      activeTrade,
      sessionId,
      openTrade,
      closeTrade,
    }),
    [activeTrade, sessionId, openTrade, closeTrade],
  );

  return (
    <TradeDrawerContext.Provider value={value}>
      {children}
    </TradeDrawerContext.Provider>
  );
}

export function useTradeDrawer(): TradeDrawerContextValue {
  return useContext(TradeDrawerContext);
}
