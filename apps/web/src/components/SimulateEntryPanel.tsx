"use client";

import type { CopyGuardAssessment } from "@/lib/types";
import { TradeTicket } from "./TradeTicket";

export function SimulateEntryPanel({
  tokenMint,
  symbol,
  initialAssessment,
}: {
  tokenMint: string;
  symbol: string;
  initialAssessment?: CopyGuardAssessment;
}) {
  return (
    <TradeTicket
      tokenMint={tokenMint}
      symbol={symbol}
      initialAssessment={initialAssessment}
      showAgentDisclosure
    />
  );
}
