"use client";

import { useTradeDrawer } from "@/components/TradeDrawerContext";
import type { CopyGuardAssessment, CopyGuardTradeSide } from "@/lib/types";

export interface TradeTriggerProps {
  readonly tokenMint: string;
  readonly symbol: string;
  readonly label?: string;
  readonly side?: CopyGuardTradeSide;
  readonly settlement?: "USDC" | "SOL";
  readonly amountUsd?: number;
  readonly tokenAmountRaw?: string;
  readonly holdingBalanceRaw?: string;
  readonly holdingBalanceUi?: number;
  readonly holdingDecimals?: number;
  readonly priceUsd?: number | null;
  readonly initialAssessment?: CopyGuardAssessment;
  readonly variant?: "inline" | "primary" | "sell";
  readonly className?: string;
  readonly disabled?: boolean;
  readonly title?: string;
}

export function TradeTrigger({
  tokenMint,
  symbol,
  label,
  side = "buy",
  settlement,
  amountUsd,
  tokenAmountRaw,
  holdingBalanceRaw,
  holdingBalanceUi,
  holdingDecimals,
  priceUsd,
  initialAssessment,
  variant = "inline",
  className,
  disabled = false,
  title,
}: TradeTriggerProps) {
  const { openTrade } = useTradeDrawer();

  const variantClass =
    variant === "primary"
      ? "btn btn-primary"
      : variant === "sell"
        ? "btn btn-short"
        : side === "sell"
          ? "btn-sell-inline"
          : "btn-buy-inline";

  const resolvedLabel = label ?? (side === "sell" ? "Sell" : "Buy");

  return (
    <button
      type="button"
      className={className ? `${variantClass} ${className}` : variantClass}
      disabled={disabled}
      title={title ?? `${resolvedLabel} ${symbol} via TradeGuard`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openTrade({
          tokenMint,
          symbol,
          side,
          settlement,
          amountUsd,
          tokenAmountRaw,
          holdingBalanceRaw,
          holdingBalanceUi,
          holdingDecimals,
          priceUsd,
          initialAssessment,
        });
      }}
    >
      {resolvedLabel}
    </button>
  );
}
