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
  postCopyGuardSimulate,
  shortAddress,
  solscanTxUrl,
} from "@/lib/api";
import type {
  CopyGuardAssessment,
  CopyGuardSimulateResponse,
} from "@/lib/types";
import { signAndSendWithSigner } from "@/lib/wallet-sign";
import { CopyGuardBadge } from "./Badges";

const AMOUNT_PRESETS = [500, 2000, 10000] as const;
const SLIPPAGE_OPTIONS = [50, 100, 200, 500] as const;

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
    return { text: trimmed || "—", toneClass: "text-muted" };
  }
}

function ConnectedSignAction({
  account,
  disabled,
  busy,
  isBlocked,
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
        ? "Awaiting wallet…"
        : isBlocked
          ? "Blocked by CopyGuard"
          : "Sign & execute swap"}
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
  const [amountUsd, setAmountUsd] = useState<number>(2000);
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [loading, setLoading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyGuardSimulateResponse | null>(null);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const activeMintRef = useRef(tokenMint);

  useEffect(() => {
    activeMintRef.current = tokenMint;
    setResult(null);
    setError(null);
    setTxSignature(null);
    setSignError(null);
  }, [tokenMint]);

  const activeAssessment = result?.copyGuard ?? initialAssessment ?? null;
  const isBlocked = activeAssessment?.verdict === "BLOCKED";
  const displayError = signError ?? error;

  async function handleSimulate() {
    const requestMint = tokenMint;
    const clamped = Math.min(50_000, Math.max(500, Math.round(amountUsd)));
    setAmountUsd(clamped);
    setLoading(true);
    setError(null);
    setSignError(null);
    setTxSignature(null);

    try {
      const response = await postCopyGuardSimulate({
        tokenMint: requestMint,
        amountUsd: clamped,
        slippageBps,
        ...(account?.address ? { userPublicKey: account.address } : {}),
      });
      if (activeMintRef.current !== requestMint) {
        return;
      }
      setResult(response);
    } catch (err) {
      if (activeMintRef.current !== requestMint) {
        return;
      }
      setError(
        err instanceof Error ? err.message : "Failed to simulate entry quote.",
      );
    } finally {
      if (activeMintRef.current === requestMint) {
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
        : "Sign and broadcast via connected wallet";

  const deltaDisplay = result?.simulation
    ? formatDestAtaDelta(result.simulation.destAtaDeltaRaw)
    : null;

  return (
    <section className="card" aria-label={`Simulate USDC entry into ${symbol}`}>
      <div className="card-header">
        <div>
          <h2 className="card-title">
            CopyGuard Mainnet simulation &amp; gated entry ({symbol})
          </h2>
          <p className="card-subtitle">
            Quotes live Jupiter USDC → {symbol} → USDC round-trip impact and
            runs Solana Mainnet <span className="mono">simulateTransaction</span>{" "}
            before unlocking signing.
          </p>
        </div>
        {activeAssessment ? (
          <CopyGuardBadge verdict={activeAssessment.verdict} />
        ) : null}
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
            Entry size (USDC, $500 to $50,000)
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
            {loading ? "Simulating Mainnet…" : "Run CopyGuard simulation"}
          </button>

          {account ? (
            <ConnectedSignAction
              account={account}
              disabled={!canSign}
              busy={signing}
              isBlocked={isBlocked}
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
              {isBlocked ? "Blocked by CopyGuard" : "Sign & execute swap"}
            </button>
          )}
        </div>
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
              Live Mainnet quote &amp; simulation result
            </span>
            <div
              style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
            >
              <CopyGuardBadge verdict={result.copyGuard.verdict} />
              <span className="mono caption">
                {formatCompactUsd(result.amountUsd)} USDC ·{" "}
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
                  Buy impact:{" "}
                  {result.quote.buyPriceImpactPct !== null
                    ? formatPct(result.quote.buyPriceImpactPct * 100)
                    : "—"}
                </span>
              </div>

              <div className="stat-cell">
                <span className="kpi-label">Route venues</span>
                <span
                  className="mono"
                  style={{ fontWeight: 600, overflowWrap: "anywhere" }}
                >
                  {result.quote.routeDexes.length > 0
                    ? result.quote.routeDexes.join(" → ")
                    : "Direct"}
                </span>
                <span className="kpi-sub">
                  Exit raw: {result.quote.exitUsdcAmountRaw ?? "n/a"}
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
                      : "—"}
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
    </section>
  );
}
