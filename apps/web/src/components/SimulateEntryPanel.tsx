"use client";

import {
  useWalletUi,
  useWalletUiSigner,
  type UiWalletAccount,
} from "@wallet-ui/react";
import { useEffect, useRef, useState } from "react";
import {
  formatBps,
  formatCompactUsd,
  formatPct,
  formatUsd,
  getApiBaseUrl,
  postCopyGuardSimulate,
  shortAddress,
  solscanTxUrl,
} from "@/lib/api";
import type {
  CopyGuardAssessment,
  CopyGuardSimulateResponse,
  CopyGuardTradeSide,
} from "@/lib/types";
import { signAndSendWithSigner } from "@/lib/wallet-sign";
import { CopyGuardBadge } from "./Badges";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL_MINT = "So11111111111111111111111111111111111111112";

type SettlementSymbol = "USDC" | "SOL";

const SETTLEMENT_OPTIONS: ReadonlyArray<{
  readonly symbol: SettlementSymbol;
  readonly mint: string;
}> = [
  { symbol: "USDC", mint: USDC_MINT },
  { symbol: "SOL", mint: SOL_MINT },
];

const AMOUNT_PRESETS = [500, 2000, 10000] as const;
const SLIPPAGE_OPTIONS = [50, 100, 200, 500] as const;

function defaultSettlementForMint(mint: string): SettlementSymbol {
  return mint === USDC_MINT ? "SOL" : "USDC";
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

function ConnectedSignAction({
  account,
  disabled,
  busy,
  isBlocked,
  side,
  symbol,
  title,
  swapTxBase64,
  onSignStart,
  onSigned,
  onSignError,
}: {
  account: UiWalletAccount;
  disabled: boolean;
  busy: boolean;
  isBlocked: boolean;
  side: CopyGuardTradeSide;
  symbol: string;
  title: string;
  swapTxBase64: string | null;
  onSignStart: () => void;
  onSigned: (signature: string) => void;
  onSignError: (message: string) => void;
}) {
  const signer = useWalletUiSigner({ account });

  async function handleClick() {
    if (isBlocked) {
      onSignError("Execution is blocked by CopyGuard safety invariants.");
      return;
    }
    if (!swapTxBase64) {
      onSignError(
        "No unsigned swap transaction available. Run simulation with a connected wallet first.",
      );
      return;
    }

    onSignStart();
    try {
      const { signature } = await signAndSendWithSigner(signer, swapTxBase64);
      onSigned(signature);
    } catch (err) {
      onSignError(
        err instanceof Error
          ? err.message
          : "Wallet signature or broadcast failed.",
      );
    }
  }

  return (
    <button
      type="button"
      className="btn"
      onClick={handleClick}
      disabled={disabled}
      title={title}
    >
      {busy
        ? "Awaiting wallet..."
        : isBlocked
          ? "Blocked by CopyGuard"
          : side === "buy"
            ? `Sign & buy ${symbol}`
            : `Sign & sell ${symbol}`}
    </button>
  );
}

export function SimulateEntryPanel({
  tokenMint,
  symbol,
  initialAssessment,
}: {
  tokenMint: string;
  symbol: string;
  initialAssessment?: CopyGuardAssessment;
}) {
  const { account } = useWalletUi();
  const [side, setSide] = useState<CopyGuardTradeSide>("buy");
  const [settlement, setSettlement] = useState<SettlementSymbol>(() =>
    defaultSettlementForMint(tokenMint),
  );
  const [amountUsd, setAmountUsd] = useState<number>(2000);
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [loading, setLoading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyGuardSimulateResponse | null>(null);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [apiBase, setApiBase] = useState<string>(getApiBaseUrl);
  const requestSeqRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  useEffect(() => {
    requestSeqRef.current += 1;
    setSide("buy");
    setSettlement(defaultSettlementForMint(tokenMint));
    setLoading(false);
    setResult(null);
    setError(null);
    setTxSignature(null);
    setSignError(null);
    setCopiedCurl(false);
  }, [tokenMint]);

  function handleSideChange(nextSide: CopyGuardTradeSide) {
    if (nextSide === side) return;
    requestSeqRef.current += 1;
    setSide(nextSide);
    setLoading(false);
    setResult(null);
    setError(null);
    setSignError(null);
    setTxSignature(null);
  }

  function handleSettlementChange(nextSettlement: SettlementSymbol) {
    if (nextSettlement === settlement) return;
    requestSeqRef.current += 1;
    setSettlement(nextSettlement);
    setLoading(false);
    setResult(null);
    setError(null);
    setSignError(null);
    setTxSignature(null);
  }

  const settlementMint = settlement === "SOL" ? SOL_MINT : USDC_MINT;
  const pairLabel =
    side === "buy" ? `${settlement} -> ${symbol}` : `${symbol} -> ${settlement}`;
  const clampedAmountUsd = Math.min(
    50_000,
    Math.max(500, Math.round(Number.isFinite(amountUsd) ? amountUsd : 2000)),
  );

  const activeAssessment = result?.copyGuard ?? initialAssessment ?? null;
  const isBlocked = activeAssessment?.verdict === "BLOCKED";
  const displayError = signError ?? error;

  async function handleSimulate() {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const clamped = Math.min(50_000, Math.max(500, Math.round(amountUsd)));
    setAmountUsd(clamped);
    setLoading(true);
    setError(null);
    setSignError(null);
    setTxSignature(null);

    try {
      const response = await postCopyGuardSimulate({
        tokenMint,
        side,
        inputMint: settlementMint,
        amountUsd: clamped,
        slippageBps,
        ...(account?.address ? { userPublicKey: account.address } : {}),
      });
      if (requestSeqRef.current !== seq) {
        return;
      }
      setResult(response);
    } catch (err) {
      if (requestSeqRef.current !== seq) {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : `Failed to simulate ${side} quote.`,
      );
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }

  const swapTxBase64 = result?.simulation?.unsignedSwapTransaction ?? null;
  const canSign =
    Boolean(account) &&
    Boolean(result) &&
    result?.copyGuard.verdict !== "BLOCKED" &&
    Boolean(swapTxBase64) &&
    result?.simulation?.err === null &&
    !loading &&
    !signing;

  const signTitle = isBlocked
    ? "Disabled: CopyGuard verdict is BLOCKED"
    : !account
      ? "Connect a Solana wallet to sign"
      : !swapTxBase64
        ? "Run simulation with a connected wallet first"
        : `Sign and broadcast ${side} swap via connected wallet`;

  const deltaDisplay = result?.simulation
    ? formatDestAtaDelta(result.simulation.destAtaDeltaRaw)
    : null;

  const executionFee = result?.executionFee ?? null;
  const effectiveAmountUsd = result?.amountUsd ?? clampedAmountUsd;
  const activeFeeBps = executionFee?.platformFeeBps ?? 0;
  const standardFeeBps = executionFee?.standardFeeBps ?? 35;
  const competitorBps = executionFee?.competitorBenchmarkBps ?? 100;
  const isActiveFee =
    executionFee?.mode === "active_fee" && activeFeeBps > 0;
  const estimatedFeeUsd =
    executionFee?.estimatedFeeUsd ??
    (effectiveAmountUsd * activeFeeBps) / 10_000;
  const estimatedSavingsUsd =
    executionFee?.estimatedSavingsVs100BpsUsd ??
    (effectiveAmountUsd * Math.max(0, competitorBps - activeFeeBps)) / 10_000;

  const auditEndpoint = `${apiBase}/v1/copyguard/audit`;
  const schemaEndpoint = `${apiBase}/v1/copyguard/schema`;
  const curlSnippet = [
    `curl -sS -X POST ${auditEndpoint} \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"tokenMint":"${tokenMint}","tradeSizeUsd":${clampedAmountUsd},"inputMint":"${settlementMint}","slippageBps":${slippageBps}}'`,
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
      className="card"
      aria-label={`CopyGuard Mainnet ${side} simulation for ${pairLabel}`}
    >
      <div className="card-header">
        <div style={{ minWidth: 0 }}>
          <h2 className="card-title">
            CopyGuard Mainnet {side} &amp; gated execution ({pairLabel})
          </h2>
          <p className="card-subtitle">
            {side === "buy" ? (
              <>
                Quotes live Jupiter {settlement} {"->"} {symbol} {"->"}{" "}
                {settlement} round-trip impact and runs Solana Mainnet{" "}
                <span className="mono">simulateTransaction</span> before
                unlocking signing.
              </>
            ) : (
              <>
                Quotes live Jupiter {symbol} {"->"} {settlement} exit liquidity
                and round-trip impact, then runs Solana Mainnet{" "}
                <span className="mono">simulateTransaction</span> before
                unlocking signing.
              </>
            )}
          </p>
        </div>
        {activeAssessment ? (
          <CopyGuardBadge verdict={activeAssessment.verdict} />
        ) : null}
      </div>

      {/* Side & Settlement Segmented Controls */}
      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <div className="control-group">
          <span className="control-label">Side</span>
          <div className="tab-strip" role="group" aria-label="Trade side">
            <button
              type="button"
              className={side === "buy" ? "tab-btn tab-btn-active" : "tab-btn"}
              aria-pressed={side === "buy"}
              onClick={() => handleSideChange("buy")}
            >
              Buy
            </button>
            <button
              type="button"
              className={side === "sell" ? "tab-btn tab-btn-active" : "tab-btn"}
              aria-pressed={side === "sell"}
              onClick={() => handleSideChange("sell")}
            >
              Sell
            </button>
          </div>
        </div>

        <div className="control-group">
          <span className="control-label">Settlement</span>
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
      </div>

      {/* Controls */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 12,
          alignItems: "end",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label htmlFor={`sim-amount-${tokenMint}`} className="kpi-label">
            {side === "buy"
              ? `Buy size (${settlement} notional, $500 to $50,000)`
              : `Sell size (${symbol} USD equiv., $500 to $50,000)`}
          </label>
          <input
            id={`sim-amount-${tokenMint}`}
            type="number"
            min={500}
            max={50000}
            step={100}
            value={amountUsd}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (Number.isFinite(next)) setAmountUsd(next);
            }}
            className="input num"
          />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {AMOUNT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={
                  amountUsd === preset ? "tab-btn tab-btn-active" : "tab-btn"
                }
                onClick={() => setAmountUsd(preset)}
              >
                {formatUsd(preset)}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label htmlFor={`sim-slippage-${tokenMint}`} className="kpi-label">
            Max slippage tolerance
          </label>
          <select
            id={`sim-slippage-${tokenMint}`}
            value={slippageBps}
            onChange={(e) => setSlippageBps(Number(e.target.value))}
            className="input num"
          >
            {SLIPPAGE_OPTIONS.map((bps) => (
              <option key={bps} value={bps}>
                {bps} bps ({(bps / 100).toFixed(2)}%)
              </option>
            ))}
          </select>
          <span className="caption">
            Wallet:{" "}
            {account?.address ? (
              <span className="mono text-long">
                {shortAddress(account.address, 5, 5)}
              </span>
            ) : (
              "Not connected (dry-run quote mode)"
            )}
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSimulate}
            disabled={loading}
          >
            {loading
              ? "Simulating Mainnet..."
              : side === "buy"
                ? "Simulate Buy"
                : "Simulate Sell"}
          </button>

          {account ? (
            <ConnectedSignAction
              account={account}
              disabled={!canSign}
              busy={signing}
              isBlocked={isBlocked}
              side={side}
              symbol={symbol}
              title={signTitle}
              swapTxBase64={swapTxBase64}
              onSignStart={() => {
                setSigning(true);
                setSignError(null);
              }}
              onSigned={(signature) => {
                setSigning(false);
                setTxSignature(signature);
              }}
              onSignError={(message) => {
                setSigning(false);
                setSignError(message);
              }}
            />
          ) : (
            <button
              type="button"
              className="btn"
              disabled
              title={signTitle}
            >
              {isBlocked
                ? "Blocked by CopyGuard"
                : side === "buy"
                  ? `Sign & buy ${symbol}`
                  : `Sign & sell ${symbol}`}
            </button>
          )}
        </div>
      </div>

      {/* W009 Pre-Sign & Execution Fee Summary Strip */}
      <div
        className="meta-strip"
        style={{
          borderTop: "1px solid var(--border-subtle)",
          paddingTop: 10,
        }}
      >
        <span>
          Cluster:{" "}
          <span className="mono" style={{ color: "var(--ink)" }}>
            Solana Mainnet
          </span>
        </span>
        <span>
          Fee:{" "}
          <span className={isActiveFee ? "mono num text-amber" : "mono num text-long"}>
            {isActiveFee
              ? `${activeFeeBps} bps (${formatUsdExact(estimatedFeeUsd)})`
              : "0 bps (Hackathon preview)"}
          </span>
        </span>
        <span>
          Commercial target:{" "}
          <span className="mono num">
            {standardFeeBps} bps vs {competitorBps} bps terminals
          </span>
        </span>
        <span>
          Est. fee savings:{" "}
          <span className="mono num text-long">
            {formatUsdExact(estimatedSavingsUsd)}
          </span>{" "}
          on <span className="mono num">{formatUsd(effectiveAmountUsd)}</span>
        </span>
      </div>

      {displayError ? (
        <div className="alert-callout alert-callout-bad" role="alert">
          <strong>Simulation or execution notice</strong>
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

      {/* Simulation Output */}
      {result ? (
        <div className="drawer-panel">
          <div className="card-header">
            <span className="card-title">
              Live Mainnet {side} quote &amp; simulation ({pairLabel})
            </span>
            <div
              style={{
                display: "flex",
                gap: 10,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <CopyGuardBadge verdict={result.copyGuard.verdict} />
              <span className="mono num caption">
                {formatCompactUsd(result.amountUsd)} {settlement} ·{" "}
                {formatBps(result.slippageBps)} slippage
              </span>
            </div>
          </div>

          {result.quote ? (
            <div className="stat-strip">
              <div className="stat-cell">
                <span className="kpi-label">Est. output (raw units)</span>
                <span
                  className="stat-value"
                  title={result.quote.estimatedOutAmountRaw}
                >
                  {result.quote.estimatedOutAmountRaw}
                </span>
                <span className="kpi-sub">
                  Input raw: {result.quote.inputAmountRaw}
                </span>
              </div>

              <div className="stat-cell">
                <span className="kpi-label">Round-trip impact</span>
                <span
                  className={
                    result.quote.roundTripImpactBps !== null &&
                    result.quote.roundTripImpactBps > 250
                      ? "stat-value text-short"
                      : "stat-value text-long"
                  }
                >
                  {formatBps(result.quote.roundTripImpactBps)}
                </span>
                <span className="kpi-sub">
                  {side === "buy" ? "Buy impact:" : "Sell impact:"}{" "}
                  {result.quote.buyPriceImpactPct !== null
                    ? formatPct(result.quote.buyPriceImpactPct * 100)
                    : "n/a"}
                </span>
              </div>

              <div className="stat-cell">
                <span className="kpi-label">Route venues</span>
                <span
                  className="mono"
                  style={{ fontWeight: 600, overflowWrap: "anywhere" }}
                >
                  {result.quote.routeDexes.length > 0
                    ? result.quote.routeDexes.join(" -> ")
                    : "Direct"}
                </span>
                <span className="kpi-sub">
                  {side === "buy" ? "Exit raw:" : "Return raw:"}{" "}
                  {result.quote.exitUsdcAmountRaw ?? "n/a"}
                </span>
              </div>
            </div>
          ) : (
            <div className="alert-callout alert-callout-warn">
              No executable Jupiter route returned for this size.
            </div>
          )}

          {result.simulation && deltaDisplay ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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
                  <span className="kpi-sub">
                    Program:{" "}
                    {shortAddress(result.simulation.destTokenProgram, 6, 6)}
                  </span>
                </div>

                <div className="stat-cell">
                  <span className="kpi-label">RPC simulation status</span>
                  <span
                    className={
                      result.simulation.err === null
                        ? "stat-value text-long"
                        : "stat-value text-short"
                    }
                  >
                    {result.simulation.err === null ? "OK, no error" : "Failed"}
                  </span>
                  <span className="kpi-sub mono">
                    Valid till block {result.simulation.lastValidBlockHeight}
                  </span>
                </div>
              </div>

              {result.simulation.logsPreview.length > 0 ? (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 6 }}
                >
                  <span className="kpi-label">
                    Mainnet simulateTransaction logs preview
                  </span>
                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: 12,
                      borderRadius: 6,
                      backgroundColor: "var(--bg-canvas)",
                      border: "1px solid var(--border)",
                      fontSize: "var(--text-sm)",
                      color: "var(--ink-muted)",
                      overflowX: "auto",
                      maxHeight: 180,
                      lineHeight: 1.5,
                    }}
                  >
                    {result.simulation.logsPreview.join("\n")}
                  </pre>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="caption" style={{ margin: 0 }}>
              {result.copyGuard.verdict === "BLOCKED"
                ? "Mainnet transaction simulation skipped because CopyGuard blocked this token."
                : "Connect a Solana wallet and re-run to build and simulate a personalized Mainnet swap transaction."}
            </p>
          )}
        </div>
      ) : null}

      {/* Collapsible Agent & B2B CopyGuard API Disclosure */}
      <div
        style={{
          borderTop: "1px solid var(--border-subtle)",
          paddingTop: 12,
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
    </section>
  );
}
