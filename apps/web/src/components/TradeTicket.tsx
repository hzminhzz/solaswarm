"use client";

import {
  WalletUiDropdown,
  useWalletUi,
  useWalletUiSigner,
  type UiWalletAccount,
} from "@wallet-ui/react";
import { useEffect, useRef, useState } from "react";
import {
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatPct,
  getApiBaseUrl,
  postCopyGuardSimulate,
  sanitizeReasonText,
  shortAddress,
  solscanTxUrl,
} from "@/lib/api";
import type {
  CopyGuardAssessment,
  CopyGuardSimulateResponse,
  CopyGuardTradeSide,
} from "@/lib/types";
import { signAndSendWithSigner } from "@/lib/wallet-sign";
import { CopyGuardBadge, Pill } from "./Badges";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL_MINT = "So11111111111111111111111111111111111111112";

type SettlementSymbol = "USDC" | "SOL";
type ExecPhase = "idle" | "simulating" | "signing";

const SETTLEMENT_OPTIONS: ReadonlyArray<{
  readonly symbol: SettlementSymbol;
  readonly mint: string;
  readonly decimals: number;
}> = [
  { symbol: "USDC", mint: USDC_MINT, decimals: 6 },
  { symbol: "SOL", mint: SOL_MINT, decimals: 9 },
];

const USD_PRESETS = [
  { value: 100, label: "$100" },
  { value: 500, label: "$500" },
  { value: 2000, label: "$2K" },
  { value: 10000, label: "$10K" },
] as const;

const SELL_PCT_PRESETS = [25, 50, 75, 100] as const;
const SLIPPAGE_OPTIONS = [50, 100, 200, 500] as const;

export interface TradeTicketProps {
  readonly tokenMint: string;
  readonly symbol: string;
  readonly initialSide?: CopyGuardTradeSide;
  readonly initialSettlement?: "USDC" | "SOL";
  readonly initialAmountUsd?: number;
  readonly initialTokenAmountRaw?: string;
  readonly holdingBalanceRaw?: string;
  readonly holdingBalanceUi?: number;
  readonly holdingDecimals?: number;
  readonly priceUsd?: number | null;
  readonly initialAssessment?: CopyGuardAssessment;
  readonly compact?: boolean;
  readonly showAgentDisclosure?: boolean;
  readonly onResult?: (res: CopyGuardSimulateResponse | null) => void;
}

function defaultSettlementForMint(
  mint: string,
  preferred?: SettlementSymbol,
): SettlementSymbol {
  if (preferred) {
    const preferredMint = preferred === "SOL" ? SOL_MINT : USDC_MINT;
    if (preferredMint !== mint) {
      return preferred;
    }
  }
  return mint === USDC_MINT ? "SOL" : "USDC";
}

function parsePositiveBigInt(raw: string | undefined | null): bigint | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    const value = BigInt(trimmed);
    return value > BigInt(0) ? value : null;
  } catch {
    return null;
  }
}

function computeScaledRaw(totalRaw: bigint, pct: number): string {
  const scaled = (totalRaw * BigInt(pct)) / BigInt(100);
  return (scaled >= BigInt(1) ? scaled : BigInt(1)).toString();
}

function detectSellPct(
  holdingRaw: bigint | null,
  tokenAmountRaw: string | null,
): number | null {
  if (!holdingRaw || !tokenAmountRaw) return null;
  for (const pct of SELL_PCT_PRESETS) {
    if (computeScaledRaw(holdingRaw, pct) === tokenAmountRaw) {
      return pct;
    }
  }
  return null;
}

function clampAmount(val: number, min: number, max = 50_000): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function formatUsdExact(val: number): string {
  if (!Number.isFinite(val)) {
    return "$0.00";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

function formatRawWithDecimals(
  raw: string,
  decimals: number,
  maxFractionDigits: number,
): string {
  const parsed = parsePositiveBigInt(raw);
  if (parsed === null) {
    return raw.trim() === "0" ? "0" : raw;
  }
  if (decimals <= 0) {
    return parsed.toLocaleString("en-US");
  }
  const divisor = BigInt(10) ** BigInt(decimals);
  const whole = parsed / divisor;
  const remainder = parsed % divisor;
  const wholeStr = whole.toLocaleString("en-US");
  if (remainder === BigInt(0) || maxFractionDigits <= 0) {
    return wholeStr;
  }
  const fracFull = remainder.toString().padStart(decimals, "0");
  const fracSliced = fracFull.slice(0, maxFractionDigits).replace(/0+$/, "");
  if (fracSliced.length === 0) {
    return whole === BigInt(0) ? `<0.${"0".repeat(Math.max(0, maxFractionDigits - 1))}1` : wholeStr;
  }
  return `${wholeStr}.${fracSliced}`;
}

function isHardSellBlockedAssessment(
  assessment: CopyGuardAssessment | null | undefined,
): boolean {
  if (!assessment) return false;
  if (assessment.sellBlocked !== undefined) {
    return assessment.sellBlocked === true;
  }
  return (
    assessment.defaultAccountStateFrozen ||
    assessment.paused ||
    assessment.nonTransferable
  );
}

function scaleBigIntByMultiplier(raw: bigint, multiplier: number): {
  readonly scaledRaw: bigint;
  readonly extraDecimals: number;
} {
  const extraDecimals = 6;
  const factor = BigInt(Math.max(1, Math.round(multiplier * 10 ** extraDecimals)));
  return {
    scaledRaw: raw * factor,
    extraDecimals,
  };
}

function formatEstimatedReceive({
  raw,
  side,
  settlement,
  symbol,
  holdingDecimals,
  scaledUiMultiplier,
}: {
  raw: string;
  side: CopyGuardTradeSide;
  settlement: SettlementSymbol;
  symbol: string;
  holdingDecimals?: number;
  scaledUiMultiplier?: number | null;
}): string {
  if (side === "sell") {
    const decimals = settlement === "SOL" ? 9 : 6;
    const maxFrac = settlement === "SOL" ? 4 : 2;
    return `${formatRawWithDecimals(raw, decimals, maxFrac)} ${settlement}`;
  }
  const multiplier =
    scaledUiMultiplier !== null &&
    scaledUiMultiplier !== undefined &&
    Number.isFinite(scaledUiMultiplier) &&
    scaledUiMultiplier > 0
      ? scaledUiMultiplier
      : 1;
  const isScaled = Math.abs(multiplier - 1) > 1e-6;
  const parsed = parsePositiveBigInt(raw);

  if (
    holdingDecimals !== undefined &&
    Number.isInteger(holdingDecimals) &&
    holdingDecimals >= 0 &&
    holdingDecimals <= 18
  ) {
    const maxFrac = holdingDecimals >= 6 ? 4 : 2;
    if (!isScaled || parsed === null) {
      return `${formatRawWithDecimals(raw, holdingDecimals, maxFrac)} ${symbol}`;
    }
    const { scaledRaw, extraDecimals } = scaleBigIntByMultiplier(parsed, multiplier);
    return `${formatRawWithDecimals(scaledRaw.toString(), holdingDecimals + extraDecimals, maxFrac)} ${symbol}`;
  }
  if (parsed !== null) {
    if (isScaled) {
      const { scaledRaw, extraDecimals } = scaleBigIntByMultiplier(parsed, multiplier);
      return `${formatRawWithDecimals(scaledRaw.toString(), extraDecimals, 2)} raw`;
    }
    return `${parsed.toLocaleString("en-US")} raw`;
  }
  return raw;
}

function formatDestAtaDelta(raw: string): { text: string; toneClass: string } {
  const trimmed = raw.trim();
  try {
    const val = BigInt(trimmed);
    if (val > BigInt(0)) {
      return { text: `+${trimmed}`, toneClass: "text-long" };
    }
    if (val < BigInt(0)) {
      return { text: trimmed, toneClass: "text-short" };
    }
    return { text: "0", toneClass: "text-muted" };
  } catch {
    return { text: trimmed || "n/a", toneClass: "text-muted" };
  }
}

function ConnectedTradeButton({
  account,
  side,
  symbol,
  tokenMint,
  settlementMint,
  amountUsd,
  tokenAmountRaw,
  slippageBps,
  isBlocked,
  simulationFailed,
  execPhase,
  onPhaseChange,
  onSimulated,
  onSigned,
  onError,
  onResetSimulation,
}: {
  account: UiWalletAccount;
  side: CopyGuardTradeSide;
  symbol: string;
  tokenMint: string;
  settlementMint: string;
  amountUsd: number;
  tokenAmountRaw: string | null;
  slippageBps: number;
  isBlocked: boolean;
  simulationFailed: boolean;
  execPhase: ExecPhase;
  onPhaseChange: (phase: ExecPhase) => void;
  onSimulated: (res: CopyGuardSimulateResponse) => void;
  onSigned: (signature: string) => void;
  onError: (message: string) => void;
  onResetSimulation: () => void;
}) {
  const signer = useWalletUiSigner({ account });
  const busy = execPhase !== "idle";

  async function handleExecute() {
    if (busy) return;
    if (isBlocked) {
      onError(
        side === "buy"
          ? "Buy execution is blocked by CopyGuard BuyGuard invariants."
          : "Sell execution is hard-blocked by CopyGuard ExitGuard invariants.",
      );
      return;
    }
    if (simulationFailed) {
      onError("Signing disabled because Mainnet simulation failed. Adjust parameters or re-simulate.");
      return;
    }

    onPhaseChange("simulating");
    try {
      const res = await postCopyGuardSimulate({
        tokenMint,
        side,
        inputMint: settlementMint,
        amountUsd,
        slippageBps,
        userPublicKey: account.address,
        ...(side === "sell" && tokenAmountRaw ? { tokenAmountRaw } : {}),
      });
      onSimulated(res);

      const responseBlocked =
        res.canExecute === false ||
        (side === "buy"
          ? res.copyGuard.verdict === "BLOCKED"
          : isHardSellBlockedAssessment(res.copyGuard));
      if (responseBlocked) {
        onError(
          res.copyGuard.reasons[0]
            ? sanitizeReasonText(res.copyGuard.reasons[0])
            : side === "buy"
              ? "Buy blocked by CopyGuard safety invariants."
              : "Sell hard-blocked by CopyGuard ExitGuard invariants.",
        );
        onPhaseChange("idle");
        return;
      }

      if (!res.simulation) {
        onError("Mainnet simulation did not return a transaction for this route.");
        onPhaseChange("idle");
        return;
      }

      if (res.simulation.err != null) {
        onError("Mainnet simulation failed. Signing and broadcast disabled — inspect logs below.");
        onPhaseChange("idle");
        return;
      }

      if (!res.simulation.unsignedSwapTransaction) {
        onError("No unsigned swap transaction returned by simulator.");
        onPhaseChange("idle");
        return;
      }

      onPhaseChange("signing");
      const { signature } = await signAndSendWithSigner(
        signer,
        res.simulation.unsignedSwapTransaction,
      );
      onSigned(signature);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : "Simulation or wallet broadcast failed.",
      );
    } finally {
      onPhaseChange("idle");
    }
  }

  const label =
    execPhase === "simulating"
      ? "Simulating Mainnet..."
      : execPhase === "signing"
        ? "Awaiting wallet..."
        : simulationFailed
          ? "Simulation failed — signing disabled"
          : side === "buy"
            ? `Buy ${symbol}`
            : `Sell ${symbol}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
      <button
        type="button"
        className={
          simulationFailed
            ? "btn"
            : side === "buy"
              ? "btn btn-primary"
              : "btn btn-short"
        }
        style={{ width: "100%", height: 40 }}
        disabled={busy || isBlocked || simulationFailed}
        onClick={() => void handleExecute()}
        title={
          simulationFailed
            ? "Signing and broadcast disabled because Mainnet simulation returned an error"
            : `Simulate on Solana Mainnet and ${side} ${symbol} via connected wallet`
        }
      >
        {label}
      </button>
      {simulationFailed ? (
        <button
          type="button"
          className="btn btn-ghost"
          style={{ width: "100%", height: 32 }}
          onClick={onResetSimulation}
        >
          Clear failed simulation &amp; refresh quote
        </button>
      ) : null}
    </div>
  );
}

export function TradeTicket({
  tokenMint,
  symbol,
  initialSide = "buy",
  initialSettlement,
  initialAmountUsd,
  initialTokenAmountRaw,
  holdingBalanceRaw,
  holdingBalanceUi,
  holdingDecimals,
  priceUsd,
  initialAssessment,
  compact = false,
  showAgentDisclosure = false,
  onResult,
}: TradeTicketProps) {
  const { account } = useWalletUi();
  const holdingTotalRaw = parsePositiveBigInt(holdingBalanceRaw);
  const holdingValueUsd =
    holdingBalanceUi !== undefined &&
    Number.isFinite(holdingBalanceUi) &&
    holdingBalanceUi > 0 &&
    priceUsd !== null &&
    priceUsd !== undefined &&
    Number.isFinite(priceUsd) &&
    priceUsd > 0
      ? holdingBalanceUi * priceUsd
      : null;

  const initialHasSellRaw =
    initialSide === "sell" &&
    Boolean(parsePositiveBigInt(initialTokenAmountRaw) ?? (holdingTotalRaw && initialAmountUsd === undefined ? holdingTotalRaw : null));

  const initRawStr =
    initialSide === "sell"
      ? parsePositiveBigInt(initialTokenAmountRaw)?.toString() ??
        (holdingTotalRaw && initialAmountUsd === undefined
          ? holdingTotalRaw.toString()
          : null)
      : null;

  const initSellPct =
    initialSide === "sell" ? detectSellPct(holdingTotalRaw, initRawStr) : null;

  const initAmount = (() => {
    if (initialAmountUsd !== undefined && Number.isFinite(initialAmountUsd)) {
      return clampAmount(initialAmountUsd, initialHasSellRaw ? 1 : 10);
    }
    if (initialSide === "sell" && holdingValueUsd !== null && initSellPct !== null) {
      return clampAmount((holdingValueUsd * initSellPct) / 100, 1);
    }
    return 500;
  })();

  const [side, setSide] = useState<CopyGuardTradeSide>(initialSide);
  const [settlement, setSettlement] = useState<SettlementSymbol>(() =>
    defaultSettlementForMint(tokenMint, initialSettlement),
  );
  const [amountUsd, setAmountUsd] = useState<number>(initAmount);
  const [tokenAmountRaw, setTokenAmountRaw] = useState<string | null>(initRawStr);
  const [selectedSellPct, setSelectedSellPct] = useState<number | null>(initSellPct);
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [quoting, setQuoting] = useState(false);
  const [execPhase, setExecPhase] = useState<ExecPhase>("idle");
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyGuardSimulateResponse | null>(null);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [apiBase, setApiBase] = useState<string>(getApiBaseUrl);

  const requestSeqRef = useRef(0);
  const isFirstQuoteForMintRef = useRef(true);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    setApiBase(getApiBaseUrl());
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Reset when switching tokenMint
  const prevMintRef = useRef(tokenMint);
  useEffect(() => {
    if (prevMintRef.current === tokenMint) {
      return;
    }
    prevMintRef.current = tokenMint;
    requestSeqRef.current += 1;
    isFirstQuoteForMintRef.current = true;
    const nextHoldingRaw = parsePositiveBigInt(holdingBalanceRaw);
    const nextRawStr =
      initialSide === "sell"
        ? parsePositiveBigInt(initialTokenAmountRaw)?.toString() ??
          (nextHoldingRaw && initialAmountUsd === undefined
            ? nextHoldingRaw.toString()
            : null)
        : null;
    const nextSellPct =
      initialSide === "sell" ? detectSellPct(nextHoldingRaw, nextRawStr) : null;
    const nextAmount =
      initialAmountUsd !== undefined && Number.isFinite(initialAmountUsd)
        ? clampAmount(initialAmountUsd, nextRawStr ? 1 : 10)
        : initialSide === "sell" && holdingValueUsd !== null && nextSellPct !== null
          ? clampAmount((holdingValueUsd * nextSellPct) / 100, 1)
          : 500;

    setSide(initialSide);
    setSettlement(defaultSettlementForMint(tokenMint, initialSettlement));
    setAmountUsd(nextAmount);
    setTokenAmountRaw(nextRawStr);
    setSelectedSellPct(nextSellPct);
    setQuoting(false);
    setExecPhase("idle");
    setQuoteError(null);
    setExecError(null);
    setResult(null);
    setTxSignature(null);
    setCopiedCurl(false);
    onResultRef.current?.(null);
  }, [
    tokenMint,
    initialSide,
    initialSettlement,
    initialAmountUsd,
    initialTokenAmountRaw,
    holdingBalanceRaw,
    holdingValueUsd,
  ]);

  const settlementMint = settlement === "SOL" ? SOL_MINT : USDC_MINT;
  const minAmountUsd = side === "sell" && tokenAmountRaw ? 1 : 10;
  const effectiveAmountUsd = clampAmount(amountUsd, minAmountUsd, 50_000);
  const activeSellTokenRaw = side === "sell" ? tokenAmountRaw : null;

  // Auto-quote in dry-run mode on mount and debounced 350ms on parameter changes
  useEffect(() => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    const delayMs = isFirstQuoteForMintRef.current ? 0 : 350;
    isFirstQuoteForMintRef.current = false;

    const timer = setTimeout(() => {
      setQuoting(true);
      setQuoteError(null);

      void postCopyGuardSimulate({
        tokenMint,
        side,
        inputMint: settlementMint,
        amountUsd: effectiveAmountUsd,
        slippageBps,
        ...(activeSellTokenRaw ? { tokenAmountRaw: activeSellTokenRaw } : {}),
      })
        .then((response) => {
          if (requestSeqRef.current !== seq) return;
          setResult(response);
          onResultRef.current?.(response);
        })
        .catch((err: unknown) => {
          if (requestSeqRef.current !== seq) return;
          setQuoteError(
            err instanceof Error
              ? err.message
              : `Failed to fetch live ${side} quote.`,
          );
        })
        .finally(() => {
          if (requestSeqRef.current === seq) {
            setQuoting(false);
          }
        });
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [
    tokenMint,
    side,
    settlementMint,
    effectiveAmountUsd,
    activeSellTokenRaw,
    slippageBps,
    refreshSeq,
  ]);

  function clearStaleSimulation() {
    setResult((prev) => (prev?.simulation ? { ...prev, simulation: null } : prev));
  }

  function handleSideChange(nextSide: CopyGuardTradeSide) {
    if (nextSide === side) return;
    setSide(nextSide);
    setExecError(null);
    setTxSignature(null);
    clearStaleSimulation();
    if (nextSide === "buy") {
      setTokenAmountRaw(null);
      setSelectedSellPct(null);
      setAmountUsd((prev) => clampAmount(prev, 10));
    } else if (holdingTotalRaw) {
      const nextRaw = computeScaledRaw(holdingTotalRaw, 100);
      setTokenAmountRaw(nextRaw);
      setSelectedSellPct(100);
      if (holdingValueUsd !== null) {
        setAmountUsd(clampAmount(holdingValueUsd, 1));
      }
    }
  }

  function handleSettlementChange(nextSettlement: SettlementSymbol) {
    if (nextSettlement === settlement) return;
    setSettlement(nextSettlement);
    setExecError(null);
    setTxSignature(null);
    clearStaleSimulation();
  }

  function handleSellPctClick(pct: number) {
    if (!holdingTotalRaw) return;
    const nextRaw = computeScaledRaw(holdingTotalRaw, pct);
    setTokenAmountRaw(nextRaw);
    setSelectedSellPct(pct);
    setExecError(null);
    setTxSignature(null);
    clearStaleSimulation();
    const baseUsd =
      holdingValueUsd !== null
        ? holdingValueUsd
        : initialAmountUsd ?? (amountUsd > 0 ? amountUsd : 500);
    setAmountUsd(clampAmount((baseUsd * pct) / 100, 1));
  }

  function handleManualAmountChange(nextVal: number) {
    if (!Number.isFinite(nextVal)) return;
    setAmountUsd(nextVal);
    setSelectedSellPct(null);
    setTokenAmountRaw(null);
    setExecError(null);
    setTxSignature(null);
    clearStaleSimulation();
  }

  function handleRefreshQuote() {
    isFirstQuoteForMintRef.current = true;
    setRefreshSeq((n) => n + 1);
  }

  const pairLabel =
    side === "buy" ? `${settlement} -> ${symbol}` : `${symbol} -> ${settlement}`;

  const activeAssessment = result?.copyGuard ?? initialAssessment ?? null;
  const resultMatchesSide = result !== null && (result.side ?? side) === side;
  const isBuyBlocked = activeAssessment?.verdict === "BLOCKED";
  const isSellHardBlocked = isHardSellBlockedAssessment(activeAssessment);
  const isBlocked =
    (resultMatchesSide && result.canExecute === false) ||
    (side === "buy" ? isBuyBlocked : isSellHardBlocked);
  const isSalvageSell =
    side === "sell" &&
    activeAssessment?.verdict === "BLOCKED" &&
    !isSellHardBlocked &&
    !(resultMatchesSide && result.canExecute === false);
  const isUnmeasured = activeAssessment?.verdict === "UNMEASURED";
  const simulationFailed = Boolean(
    result?.simulation && result.simulation.err != null,
  );
  const scaledUiMultiplier = activeAssessment?.scaledUiMultiplier ?? null;
  const hasNonUnitScaledUi =
    scaledUiMultiplier !== null && Math.abs(scaledUiMultiplier - 1) > 1e-6;
  const blockReason = isBlocked
    ? activeAssessment?.reasons[0]
      ? sanitizeReasonText(activeAssessment.reasons[0])
      : activeAssessment?.issuerRestrictions[0]
        ? sanitizeReasonText(activeAssessment.issuerRestrictions[0])
        : side === "buy"
          ? "Blocked by CopyGuard BuyGuard Token-2022 or liquidity safety gate."
          : "Hard-blocked by CopyGuard ExitGuard (frozen, paused, or non-transferable mint)."
    : null;
  const salvageCautionReason = isSalvageSell
    ? activeAssessment?.reasons[0]
      ? sanitizeReasonText(activeAssessment.reasons[0])
      : activeAssessment?.issuerRestrictions[0]
        ? sanitizeReasonText(activeAssessment.issuerRestrictions[0])
        : "BuyGuard blocked new entries due to elevated slippage, thin liquidity, or authority risk."
    : null;

  const displayError = execError ?? quoteError;

  const executionFee = result?.executionFee ?? null;
  const feeBasisUsd = result?.amountUsd ?? effectiveAmountUsd;
  const activeFeeBps = executionFee?.platformFeeBps ?? 0;
  const standardFeeBps = executionFee?.standardFeeBps ?? 35;
  const competitorBps = executionFee?.competitorBenchmarkBps ?? 100;
  const isActiveFee =
    executionFee?.mode === "active_fee" && activeFeeBps > 0;
  const estimatedFeeUsd =
    executionFee?.estimatedFeeUsd ?? (feeBasisUsd * activeFeeBps) / 10_000;
  const estimatedSavingsUsd =
    executionFee?.estimatedSavingsVs100BpsUsd ??
    (feeBasisUsd * Math.max(0, competitorBps - activeFeeBps)) / 10_000;

  const quote = result?.quote ?? null;
  const impactBps = quote?.roundTripImpactBps ?? null;
  const impactTone =
    impactBps === null
      ? "text-muted"
      : impactBps > 250
        ? "text-short"
        : impactBps > 100
          ? "text-amber"
          : "text-long";

  const routePreview =
    quote && quote.routeDexes.length > 0
      ? quote.routeDexes.slice(0, 3).join(" -> ")
      : quote
        ? "Direct"
        : "—";

  const estReceiveText = quote
    ? formatEstimatedReceive({
        raw: quote.estimatedOutAmountRaw,
        side,
        settlement,
        symbol,
        holdingDecimals,
        scaledUiMultiplier,
      })
    : "—";

  const sideImpactPct =
    side === "sell"
      ? (quote?.sellPriceImpactPct ?? null)
      : (quote?.buyPriceImpactPct ?? null);

  const deltaDisplay = result?.simulation
    ? formatDestAtaDelta(result.simulation.destAtaDeltaRaw)
    : null;

  const auditEndpoint = `${apiBase}/v1/copyguard/audit`;
  const schemaEndpoint = `${apiBase}/v1/copyguard/schema`;
  const curlSnippet = [
    `curl -sS -X POST ${auditEndpoint} \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"tokenMint":"${tokenMint}","tradeSizeUsd":${effectiveAmountUsd},"inputMint":"${settlementMint}","slippageBps":${slippageBps}}'`,
  ].join("\n");

  async function handleCopyCurl() {
    try {
      await navigator.clipboard.writeText(curlSnippet);
      setCopiedCurl(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopiedCurl(false), 2000);
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  }

  return (
    <section
      className={compact ? "card trade-ticket trade-ticket-compact" : "card trade-ticket"}
      aria-label={`Trade ticket for ${pairLabel}`}
    >
      {/* Header: pair + CopyGuard verdict */}
      <div className="card-header">
        <div style={{ minWidth: 0 }}>
          <h2 className="card-title mono" style={{ overflowWrap: "anywhere" }}>
            {pairLabel}
          </h2>
          {!compact ? (
            <p className="card-subtitle">
              Live Jupiter quote &amp; CopyGuard Mainnet gated execution.
            </p>
          ) : null}
        </div>
        {activeAssessment ? (
          <CopyGuardBadge verdict={activeAssessment.verdict} />
        ) : quoting ? (
          <span className="caption mono">Checking…</span>
        ) : null}
      </div>

      {/* Buy | Sell segmented toggle + USDC | SOL settlement toggle */}
      <div className="trade-toggle-row">
        <div
          className="tab-strip trade-side-strip"
          role="group"
          aria-label="Trade side"
        >
          <button
            type="button"
            className={
              side === "buy" ? "tab-btn trade-side-buy-active" : "tab-btn"
            }
            aria-pressed={side === "buy"}
            onClick={() => handleSideChange("buy")}
          >
            Buy
          </button>
          <button
            type="button"
            className={
              side === "sell" ? "tab-btn trade-side-sell-active" : "tab-btn"
            }
            aria-pressed={side === "sell"}
            onClick={() => handleSideChange("sell")}
          >
            Sell
          </button>
        </div>

        <div
          className="tab-strip"
          role="group"
          aria-label="Settlement currency"
        >
          {SETTLEMENT_OPTIONS.map((opt) => {
            const disabledOption = opt.mint === tokenMint;
            return (
              <button
                key={opt.symbol}
                type="button"
                className={
                  settlement === opt.symbol
                    ? "tab-btn tab-btn-active"
                    : "tab-btn"
                }
                aria-pressed={settlement === opt.symbol}
                disabled={disabledOption}
                title={
                  disabledOption
                    ? `Cannot pair ${opt.symbol} against itself`
                    : `Settle in ${opt.symbol}`
                }
                onClick={() => handleSettlementChange(opt.symbol)}
              >
                {opt.symbol}
              </button>
            );
          })}
        </div>
      </div>

      {/* Size input + presets */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <label htmlFor={`trade-amount-${tokenMint}`} className="kpi-label">
            {side === "buy"
              ? `Buy size (${settlement} notional USD)`
              : `Sell size (${symbol} USD equiv.)`}
          </label>
          {side === "sell" && holdingBalanceUi !== undefined ? (
            <span className="caption mono">
              Balance:{" "}
              {holdingBalanceUi.toLocaleString("en-US", {
                maximumFractionDigits: 4,
              })}{" "}
              {symbol}
              {holdingValueUsd !== null ? ` (${formatCompactUsd(holdingValueUsd)})` : ""}
            </span>
          ) : null}
        </div>

        <input
          id={`trade-amount-${tokenMint}`}
          type="number"
          min={minAmountUsd}
          max={50000}
          step={side === "buy" ? 50 : 10}
          value={amountUsd}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Number.isFinite(next)) {
              handleManualAmountChange(next);
            }
          }}
          className="input num"
          style={{ width: "100%" }}
        />

        {side === "sell" && holdingTotalRaw ? (
          <div className="trade-preset-row" role="group" aria-label="Sell balance percentage">
            {SELL_PCT_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                className={
                  selectedSellPct === pct
                    ? "tab-btn trade-side-sell-active"
                    : "tab-btn"
                }
                aria-pressed={selectedSellPct === pct}
                onClick={() => handleSellPctClick(pct)}
              >
                {pct}%
              </button>
            ))}
          </div>
        ) : (
          <div className="trade-preset-row" role="group" aria-label="Quick order size">
            {USD_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                className={
                  amountUsd === preset.value && !selectedSellPct
                    ? "tab-btn tab-btn-active"
                    : "tab-btn"
                }
                aria-pressed={amountUsd === preset.value && !selectedSellPct}
                onClick={() => handleManualAmountChange(preset.value)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Inline live quote strip */}
      <div
        className="trade-quote-box"
        aria-live="polite"
        style={{ opacity: quoting && quote ? 0.72 : 1 }}
      >
        <div className="trade-quote-row">
          <span
            className="kpi-label"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
          >
            <span>Est. receive</span>
            {side === "buy" && hasNonUnitScaledUi && scaledUiMultiplier !== null ? (
              <Pill tone="cyan">
                ScaledUI {formatMultiplier(scaledUiMultiplier)}
              </Pill>
            ) : null}
          </span>
          <span
            className="mono num"
            style={{ fontWeight: 600, color: "var(--ink)", textAlign: "right" }}
            title={quote?.estimatedOutAmountRaw}
          >
            {quoting && !quote ? "Quoting live route…" : estReceiveText}
          </span>
        </div>
        <div className="trade-quote-row">
          <span className="kpi-label">RT impact</span>
          <span className={`mono num ${impactTone}`} style={{ fontWeight: 600 }}>
            {impactBps !== null ? formatBps(impactBps) : "—"}
          </span>
        </div>
        <div className="trade-quote-row">
          <span className="kpi-label">Route</span>
          <span
            className="mono caption"
            style={{
              color: "var(--ink-muted)",
              textAlign: "right",
              overflowWrap: "anywhere",
            }}
          >
            {routePreview}
          </span>
        </div>
      </div>

      {/* Salvage-sell / UNMEASURED caution banners */}
      {isSalvageSell ? (
        <div className="alert-callout alert-callout-warn" role="status">
          <strong>Salvage sell active · BuyGuard blocked</strong>
          <span className="caption">
            New buys are blocked by CopyGuard, but ExitGuard permits salvage exits (
            <span className="mono">sellBlocked: false</span>). Expect elevated slippage or
            issuer risk: {salvageCautionReason}
          </span>
        </div>
      ) : null}

      {isUnmeasured ? (
        <div className="alert-callout" role="status">
          <strong>CopyGuard UNMEASURED</strong>
          <span className="caption">
            Liquidity or round-trip impact was not measured during screening. Verify the
            live quote and Mainnet simulation receipt before signing.
          </span>
        </div>
      ) : null}

      {/* Primary Execution CTA */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        {isBlocked ? (
          <>
            <button
              type="button"
              className="btn"
              disabled
              style={{ width: "100%", height: 40 }}
              title={
                side === "buy"
                  ? "Buy execution disabled because CopyGuard verdict is BLOCKED"
                  : "Sell execution disabled because ExitGuard sellBlocked is true"
              }
            >
              {side === "buy" ? "Buy blocked by CopyGuard" : "Sell blocked by ExitGuard"}
            </button>
            {blockReason ? (
              <div className="issuer-block-reason">
                <span className="status-dot status-dot-bad" aria-hidden="true" />
                <span>{blockReason}</span>
              </div>
            ) : null}
          </>
        ) : account ? (
          <ConnectedTradeButton
            account={account}
            side={side}
            symbol={symbol}
            tokenMint={tokenMint}
            settlementMint={settlementMint}
            amountUsd={effectiveAmountUsd}
            tokenAmountRaw={activeSellTokenRaw}
            slippageBps={slippageBps}
            isBlocked={isBlocked}
            simulationFailed={simulationFailed}
            execPhase={execPhase}
            onPhaseChange={(phase) => {
              if (phase === "simulating") {
                requestSeqRef.current += 1;
                setExecError(null);
                setTxSignature(null);
              }
              setExecPhase(phase);
            }}
            onSimulated={(res) => {
              setResult(res);
              onResultRef.current?.(res);
            }}
            onSigned={(signature) => {
              setTxSignature(signature);
            }}
            onError={(message) => {
              setExecError(message);
            }}
            onResetSimulation={() => {
              setExecError(null);
              setTxSignature(null);
              clearStaleSimulation();
              handleRefreshQuote();
            }}
          />
        ) : (
          <>
            <div
              className={
                side === "buy"
                  ? "trade-connect-slot trade-connect-slot-buy"
                  : "trade-connect-slot trade-connect-slot-sell"
              }
            >
              <WalletUiDropdown />
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span className="caption">
                Connect Solana wallet to {side} {symbol} · Live dry-run quote active
              </span>
              <button
                type="button"
                className="wallet-drawer-copy-btn"
                onClick={handleRefreshQuote}
                disabled={quoting}
              >
                {quoting ? "Refreshing…" : "Refresh quote"}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Compact execution strip */}
      <div className="trade-exec-strip">
        <div className="trade-exec-slippage">
          <label htmlFor={`trade-slippage-${tokenMint}`} className="caption">
            Slippage
          </label>
          <select
            id={`trade-slippage-${tokenMint}`}
            value={slippageBps}
            onChange={(e) => {
              setSlippageBps(Number(e.target.value));
              setExecError(null);
              setTxSignature(null);
              clearStaleSimulation();
            }}
            className="input num trade-slippage-select"
          >
            {SLIPPAGE_OPTIONS.map((bps) => (
              <option key={bps} value={bps}>
                {bps} bps
              </option>
            ))}
          </select>
        </div>

        <div className="meta-strip">
          <span>
            Fee:{" "}
            <span
              className={
                isActiveFee ? "mono num text-amber" : "mono num text-long"
              }
            >
              {isActiveFee
                ? `${activeFeeBps} bps (${formatUsdExact(estimatedFeeUsd)})`
                : `0 bps preview (${standardFeeBps} bps target vs ${competitorBps} bps GMGN)`}
            </span>
          </span>
          <span>
            Est. savings:{" "}
            <span className="mono num text-long">
              {formatUsdExact(estimatedSavingsUsd)}
            </span>
          </span>
          <span>
            Cluster: <span className="mono">Solana Mainnet</span>
          </span>
        </div>
      </div>

      {displayError ? (
        <div className="alert-callout alert-callout-bad" role="alert">
          <strong>Execution notice</strong>
          <span>{displayError}</span>
        </div>
      ) : null}

      {txSignature ? (
        <div className="alert-callout alert-callout-good">
          <strong>Transaction broadcast confirmed</strong>
          <a
            href={solscanTxUrl(txSignature)}
            target="_blank"
            rel="noopener noreferrer"
            className="mono text-cyan"
          >
            View on Solscan: {shortAddress(txSignature, 10, 10)} ↗
          </a>
        </div>
      ) : null}

      {/* Mainnet simulation receipt & logs disclosure */}
      {result?.simulation && deltaDisplay ? (
        <div
          style={{
            borderTop: "1px solid var(--border-subtle)",
            paddingTop: 10,
            minWidth: 0,
          }}
        >
          <details
            className="issuer-disclosure"
            style={{ flex: "0 0 auto", width: "100%" }}
            open={result.simulation.err != null}
          >
            <summary style={{ justifyContent: "space-between" }}>
              <span style={{ color: "var(--ink)", fontWeight: 500 }}>
                Mainnet simulation receipt &amp; logs
              </span>
              <span className="issuer-inspect">
                <span
                  className={
                    result.simulation.err == null
                      ? "mono text-long"
                      : "mono text-short"
                  }
                >
                  {result.simulation.err == null ? "OK" : "Failed"}
                </span>
                <span className="issuer-chevron" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>

            <div className="issuer-body">
              <div className="stat-strip">
                <div className="stat-cell">
                  <span className="kpi-label">destAtaDeltaRaw</span>
                  <span
                    className={`stat-value ${deltaDisplay.toneClass}`}
                    title={deltaDisplay.text}
                  >
                    {deltaDisplay.text}
                  </span>
                  <span className="kpi-sub mono">
                    ATA: {shortAddress(result.simulation.destAta, 6, 6)}
                  </span>
                </div>

                <div className="stat-cell">
                  <span className="kpi-label">Compute units</span>
                  <span className="stat-value">
                    {result.simulation.unitsConsumed !== null
                      ? result.simulation.unitsConsumed.toLocaleString("en-US")
                      : "n/a"}
                  </span>
                  <span className="kpi-sub mono">
                    Valid till {result.simulation.lastValidBlockHeight}
                  </span>
                </div>
              </div>

              <div className="meta-strip">
                {quote && sideImpactPct !== null ? (
                  <span>
                    {side === "buy" ? "Buy impact:" : "Sell impact:"}{" "}
                    <span className="mono num">
                      {formatPct(sideImpactPct * 100)}
                    </span>
                  </span>
                ) : null}
                <span>
                  Program:{" "}
                  <span className="mono">
                    {shortAddress(result.simulation.destTokenProgram, 6, 6)}
                  </span>
                </span>
              </div>

              {result.simulation.logsPreview.length > 0 ? (
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: 10,
                    borderRadius: 6,
                    backgroundColor: "var(--bg-canvas)",
                    border: "1px solid var(--border)",
                    fontSize: "var(--text-sm)",
                    color: "var(--ink-muted)",
                    overflowX: "auto",
                    maxHeight: 160,
                    lineHeight: 1.5,
                  }}
                >
                  {result.simulation.logsPreview.join("\n")}
                </pre>
              ) : null}
            </div>
          </details>
        </div>
      ) : null}

      {/* Optional Agent & B2B CopyGuard API Disclosure */}
      {showAgentDisclosure ? (
        <div
          style={{
            borderTop: "1px solid var(--border-subtle)",
            paddingTop: 10,
            minWidth: 0,
          }}
        >
          <details
            className="issuer-disclosure"
            style={{ flex: "0 0 auto", width: "100%" }}
          >
            <summary style={{ justifyContent: "space-between" }}>
              <span style={{ color: "var(--ink)", fontWeight: 500 }}>
                Agent &amp; B2B CopyGuard API
              </span>
              <span className="issuer-inspect">
                <span className="mono">POST /v1/copyguard/audit</span>
                <span className="issuer-chevron" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>

            <div className="issuer-body">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span
                  className="mono caption"
                  style={{ overflowWrap: "anywhere" }}
                >
                  POST {auditEndpoint}
                </span>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    className="wallet-drawer-copy-btn"
                    onClick={() => void handleCopyCurl()}
                  >
                    {copiedCurl ? "Copied" : "Copy curl"}
                  </button>
                  <a
                    href={schemaEndpoint}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link"
                  >
                    Agent JSON schema ↗
                  </a>
                </div>
              </div>

              <pre
                className="mono"
                style={{
                  margin: 0,
                  padding: 10,
                  borderRadius: 6,
                  backgroundColor: "var(--bg-canvas)",
                  border: "1px solid var(--border)",
                  fontSize: "var(--text-sm)",
                  color: "var(--ink-muted)",
                  overflowX: "auto",
                  maxWidth: "100%",
                  lineHeight: 1.5,
                }}
              >
                {curlSnippet}
              </pre>

              <div className="meta-strip">
                <span>Pure Solana RPC + Jupiter Swap v1 (0 CoinGecko credits)</span>
                <span>Dafny-verified copyGuardExec</span>
                <span>x402-ready ($0.005/call planned)</span>
              </div>
            </div>
          </details>
        </div>
      ) : null}
    </section>
  );
}
