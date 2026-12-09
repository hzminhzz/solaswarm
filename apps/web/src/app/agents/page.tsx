"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { CopyGuardBadge } from "@/components/Badges";
import { TradeTrigger } from "@/components/TradeTrigger";
import {
  formatBps,
  formatCompactUsd,
  formatMultiplier,
  formatRelativeTime,
  getApiBaseUrl,
  postCopyGuardAudit,
  sanitizeReasonText,
  shortAddress,
  solscanTokenUrl,
} from "@/lib/api";
import {
  COINGECKO_ATTRIBUTION,
  SOLASWARM_DISCLAIMER,
  type CopyGuardAuditResponse,
  type CopyGuardVerdict,
} from "@/lib/types";

const PRODUCTION_API_BASE = "https://solaswarm-api.minhvh-coding.workers.dev";
const INSTALL_AGENT_PROMPT =
  "Read https://solaswarm.minhvh-coding.workers.dev/SKILL.md and run POST https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/audit before any Solana swap. Never treat UNMEASURED as SAFE, abort buys whenever verdict === \"BLOCKED\" (BuyGuard), and abort sells whenever copyGuard.sellBlocked === true (ExitGuard).";
const SAMPLE_WALLET = "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu";
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface AuditPreset {
  readonly id: string;
  readonly label: string;
  readonly mint: string;
  readonly expectedVerdict: CopyGuardVerdict;
}

const AUDIT_PRESETS: ReadonlyArray<AuditPreset> = [
  {
    id: "fartcoin",
    label: "Fartcoin (SAFE)",
    mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
    expectedVerdict: "SAFE",
  },
  {
    id: "nvdax",
    label: "NVDAx xStock (CAUTION)",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    expectedVerdict: "CAUTION",
  },
  {
    id: "securitize-nvda",
    label: "Securitize NVDA (BLOCKED)",
    mint: "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3",
    expectedVerdict: "BLOCKED",
  },
  {
    id: "jup",
    label: "JUP (SAFE)",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    expectedVerdict: "SAFE",
  },
];

const TRADE_SIZE_OPTIONS: ReadonlyArray<{ readonly value: number; readonly label: string }> = [
  { value: 500, label: "$500" },
  { value: 2000, label: "$2,000" },
  { value: 10000, label: "$10,000" },
];

const PIPELINE_STEPS: ReadonlyArray<{
  readonly step: string;
  readonly title: string;
  readonly endpoint: string | null;
  readonly detail: string;
}> = [
  {
    step: "1",
    title: "Smart-money swarm",
    endpoint: "GET /v1/swarms",
    detail: "Confirm >= 3 depth-2 Sybil-collapsed proven clusters within 4h.",
  },
  {
    step: "2",
    title: "CopyGuard risk gate (BuyGuard / ExitGuard)",
    endpoint: "POST /v1/copyguard/audit",
    detail:
      "4-state verdict (SAFE, CAUTION, UNMEASURED, BLOCKED) + asymmetric sellBlocked ExitGuard check (0 CoinGecko credits).",
  },
  {
    step: "3",
    title: "Mainnet preflight simulation",
    endpoint: "POST /v1/copyguard/simulate",
    detail: "Build unsigned Jupiter swap + verify destAtaDeltaRaw via simulateTransaction.",
  },
  {
    step: "4",
    title: "Client-side wallet broadcast",
    endpoint: null,
    detail: "User or local agent signs locally (0 bps hackathon preview · 35 bps target vs 100 bps terminals).",
  },
];

type SkillCategory =
  | "all"
  | "pre-trade-risk"
  | "smart-money"
  | "execution"
  | "rwa-portfolio";

interface AgentSkillItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly category: Exclude<SkillCategory, "all">;
  readonly categoryLabel: string;
  readonly highlight: string;
  readonly buildPrompt: (apiBase: string) => string;
  readonly buildCurl: (apiBase: string) => string;
}

const AGENT_SKILLS: ReadonlyArray<AgentSkillItem> = [
  {
    id: "copyguard-audit",
    title: "Token-2022 & RWA CopyGuard audit",
    description:
      "Inspect Token-2022 extensions and Jupiter round-trip impact across SAFE, CAUTION, UNMEASURED, and BLOCKED states with asymmetric BuyGuard and ExitGuard (sellBlocked) rules.",
    method: "POST",
    path: "/v1/copyguard/audit",
    category: "pre-trade-risk",
    categoryLabel: "Pre-Trade Risk",
    highlight: "0 CG credits",
    buildPrompt: (apiBase) =>
      `Before swapping any Solana mint, call POST ${apiBase}/v1/copyguard/audit with {"tokenMint":"<MINT>","tradeSizeUsd":2000}. Treat verdict === "UNMEASURED" as unverified (never SAFE). On buys, abort whenever verdict === "BLOCKED" or canExecute === false (BuyGuard). On sells, abort whenever copyGuard.sellBlocked === true (ExitGuard); salvage sells remain permitted when verdict === "BLOCKED" and sellBlocked === false.`,
    buildCurl: (apiBase) =>
      [
        `curl -sS -X POST ${apiBase}/v1/copyguard/audit \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '{"tokenMint":"6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3","tradeSizeUsd":2000}'`,
      ].join("\n"),
  },
  {
    id: "copyguard-schema",
    title: "CopyGuard JSON tool schema",
    description:
      "Load machine-readable endpoint schemas, machineCode enums, metering terms, and Vibestack formal invariants into your agent runtime.",
    method: "GET",
    path: "/v1/copyguard/schema",
    category: "pre-trade-risk",
    categoryLabel: "Pre-Trade Risk",
    highlight: "0 CG credits",
    buildPrompt: (apiBase) =>
      `Fetch ${apiBase}/v1/copyguard/schema to register SolaSwarm CopyGuard tool schemas, enforce all machineCode gating rules, and verify formalGuarantees before calling execution endpoints.`,
    buildCurl: (apiBase) => `curl -sS ${apiBase}/v1/copyguard/schema`,
  },
  {
    id: "copyguard-simulate",
    title: "CopyGuard-gated Jupiter swap builder",
    description:
      "Build unsigned buy or sell Jupiter Swap v1 transactions and verify Solana Mainnet simulateTransaction receipts before local signing.",
    method: "POST",
    path: "/v1/copyguard/simulate",
    category: "execution",
    categoryLabel: "Execution",
    highlight: "Non-custodial",
    buildPrompt: (apiBase) =>
      `Call POST ${apiBase}/v1/copyguard/simulate with tokenMint, side ("buy" or "sell"), amountUsd, optional tokenAmountRaw, and userPublicKey. Enforce BuyGuard on buys (copyGuard.verdict !== "BLOCKED"), ExitGuard on sells (copyGuard.sellBlocked !== true, allowing salvage exits when verdict === "BLOCKED" and sellBlocked === false), verify UNMEASURED quotes explicitly, and only sign simulation.unsignedSwapTransaction when simulation.err === null.`,
    buildCurl: (apiBase) =>
      [
        `curl -sS -X POST ${apiBase}/v1/copyguard/simulate \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '{"tokenMint":"JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN","side":"buy","amountUsd":500,"slippageBps":100,"userPublicKey":"${SAMPLE_WALLET}"}'`,
      ].join("\n"),
  },
  {
    id: "smart-money-swarms",
    title: "Smart-money swarm consensus",
    description:
      "Read live confirmed and watching smart-money swarms gated by depth-2 Sybil cluster collapse and CopyGuard liquidity checks.",
    method: "GET",
    path: "/v1/swarms",
    category: "smart-money",
    categoryLabel: "Smart Money",
    highlight: "Dafny-verified",
    buildPrompt: (apiBase) =>
      `Query GET ${apiBase}/v1/swarms and prioritize formations where phase === "Confirmed", independentClusters >= requiredClusters, and copyGuardVerdict === "SAFE" or "CAUTION" (never execute buys on BLOCKED; audit UNMEASURED mints live before sizing).`,
    buildCurl: (apiBase) => `curl -sS ${apiBase}/v1/swarms`,
  },
  {
    id: "cohort-matrix",
    title: "Cohort positioning matrix",
    description:
      "Compare net USD flows across proven Tier A/B human traders, whales, and contrarian rejected bots over 24h, 7d, 30d, or all-time windows.",
    method: "GET",
    path: "/v1/intel/matrix?window=24h",
    category: "smart-money",
    categoryLabel: "Smart Money",
    highlight: "Tier A/B vs bots",
    buildPrompt: (apiBase) =>
      `Fetch GET ${apiBase}/v1/intel/matrix?window=24h and surface tokens where provenNetUsd is strongly positive while rejected_bots flow is flat or negative.`,
    buildCurl: (apiBase) => `curl -sS "${apiBase}/v1/intel/matrix?window=24h"`,
  },
  {
    id: "wallet-diagnose",
    title: "Wallet PnL, skew & epistemic audit",
    description:
      "Score any Solana wallet across 5 epistemic verdicts (ACTIVE_VERIFIED, PARTIAL_OFF_DEX, UNMEASURED, BOT_OR_ARB, FAIL) with 14d currency, ledger coverage, concentration, and RPC held-bag MTM.",
    method: "GET",
    path: "/v1/diagnose/:address",
    category: "smart-money",
    categoryLabel: "Smart Money",
    highlight: "5-state verdict",
    buildPrompt: (apiBase) =>
      `Call GET ${apiBase}/v1/diagnose/<SOLANA_WALLET> before mirroring any trader. Require score.epistemicVerdict === "ACTIVE_VERIFIED" for full trust, treat PARTIAL_OFF_DEX and UNMEASURED as unverified, reject BOT_OR_ARB or FAIL, and summarize expectancy, profitFactor, ledgerCoverageBps, and heldBagMtmStatus.`,
    buildCurl: (apiBase) => `curl -sS ${apiBase}/v1/diagnose/${SAMPLE_WALLET}`,
  },
  {
    id: "research-crucible",
    title: "3-day Point-in-Time alpha crucible",
    description:
      "Inspect live write-once $2,000 USDC Jupiter quote observations comparing ACTIVE_VERIFIED vs PARTIAL_OFF_DEX cohorts at t+0, t+15m, t+4h, and t+24h (26/26 pitCrucible Dafny obligations proved).",
    method: "GET",
    path: "/v1/research/crucible",
    category: "smart-money",
    categoryLabel: "Smart Money",
    highlight: "Write-once PIT",
    buildPrompt: (apiBase) =>
      `Fetch GET ${apiBase}/v1/research/crucible to inspect live point-in-time cohort medians (activeVerified vs partialOffDex) against pre-registered pass (> +150 bps) and kill (CI upper <= 0 bps) thresholds before relying on smart-money signals.`,
    buildCurl: (apiBase) => `curl -sS ${apiBase}/v1/research/crucible`,
  },
  {
    id: "portfolio-scan",
    title: "Non-custodial portfolio & risk scan",
    description:
      "Read SPL and Token-2022 wallet balances from Mainnet RPC with per-holding CopyGuard verdicts, frozen flags, and quick-sell readiness.",
    method: "GET",
    path: "/v1/portfolio/:address",
    category: "rwa-portfolio",
    categoryLabel: "RWA & Portfolio",
    highlight: "SPL + Token-2022",
    buildPrompt: (apiBase) =>
      `Fetch GET ${apiBase}/v1/portfolio/<SOLANA_WALLET> to inspect SPL and Token-2022 holdings, separate hard-blocked frozen/non-exitable positions (canQuickSell === false) from buy-blocked salvageable positions (copyGuardVerdict === "BLOCKED" && canQuickSell === true), and compute exact balanceRaw values for ExitGuard-verified sells.`,
    buildCurl: (apiBase) => `curl -sS ${apiBase}/v1/portfolio/${SAMPLE_WALLET}`,
  },
  {
    id: "rwa-spread-monitor",
    title: "Tokenized equities & RWA spread monitor",
    description:
      "Track tokenized stocks, ETFs, commodities, and treasuries with US market-hours status, ScaledUiAmount multipliers, and issuer controls.",
    method: "GET",
    path: "/v1/rwas",
    category: "rwa-portfolio",
    categoryLabel: "RWA & Portfolio",
    highlight: "Market-hours aware",
    buildPrompt: (apiBase) =>
      `Read GET ${apiBase}/v1/rwas before trading Solana RWAs. Check marketHoursStatus, roundTripImpactBps, scaledUiMultiplier, and never trade negative controls or BLOCKED mints.`,
    buildCurl: (apiBase) => `curl -sS ${apiBase}/v1/rwas`,
  },
];

const SKILL_CATEGORY_TABS: ReadonlyArray<{
  readonly id: SkillCategory;
  readonly label: string;
}> = [
  { id: "all", label: "All" },
  { id: "pre-trade-risk", label: "Pre-Trade Risk" },
  { id: "smart-money", label: "Smart Money" },
  { id: "execution", label: "Execution" },
  { id: "rwa-portfolio", label: "RWA & Portfolio" },
];

function verdictToneClass(verdict: CopyGuardVerdict): string {
  if (verdict === "SAFE") return "text-long";
  if (verdict === "CAUTION") return "text-amber";
  if (verdict === "UNMEASURED") return "text-muted";
  return "text-short";
}

function impactToneClass(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "text-muted";
  if (bps <= 120) return "text-long";
  if (bps <= 250) return "text-amber";
  return "text-short";
}

function buildAuditCurl(apiBase: string, mint: string, tradeSizeUsd: number): string {
  return [
    `curl -sS -X POST ${apiBase}/v1/copyguard/audit \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"tokenMint":"${mint}","tradeSizeUsd":${tradeSizeUsd}}'`,
  ].join("\n");
}

function collectAuditNotes(audit: CopyGuardAuditResponse): ReadonlyArray<string> {
  const cg = audit.copyGuard;
  const items: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const clean = sanitizeReasonText(raw).trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    items.push(clean);
  };

  for (const reason of cg.reasons) add(reason);
  for (const restriction of cg.issuerRestrictions) add(restriction);
  if (cg.defaultAccountStateFrozen && !items.some((i) => i.toLowerCase().includes("frozen"))) {
    add("DefaultAccountState=Frozen: non-KYC accounts cannot transfer or receive tokens.");
  }
  if (cg.paused && !items.some((i) => i.toLowerCase().includes("paused"))) {
    add("Mint is currently paused.");
  }
  if (cg.nonTransferable && !items.some((i) => i.toLowerCase().includes("nontransferable"))) {
    add("Token-2022 NonTransferable extension enabled.");
  }
  if (cg.transferFeeBps > 0 && !items.some((i) => i.toLowerCase().includes("transfer"))) {
    add(`Token-2022 TransferFee: ${formatBps(cg.transferFeeBps)}.`);
  }
  if (cg.dormantHookAuthority && !items.some((i) => i.toLowerCase().includes("hook"))) {
    add(`Dormant TransferHook authority: ${shortAddress(cg.dormantHookAuthority)}.`);
  }
  if (
    cg.transferFeeConfigAuthority &&
    !items.some((i) => i.toLowerCase().includes("feeconfig") || i.toLowerCase().includes("fee schedule"))
  ) {
    add(`Mutable transferFeeConfigAuthority: ${shortAddress(cg.transferFeeConfigAuthority)}.`);
  }
  if ((cg.unknownExtensionDiscriminants?.length ?? 0) > 0 && !items.some((i) => i.toLowerCase().includes("unknown"))) {
    add(`Unknown Token-2022 extension discriminant(s): ${cg.unknownExtensionDiscriminants!.join(", ")}.`);
  }
  if (
    cg.depthClip10kImpactBps !== undefined &&
    cg.depthClip10kImpactBps !== null &&
    !items.some((i) => i.toLowerCase().includes("$10,000") || i.toLowerCase().includes("$10k"))
  ) {
    add(`$10K depth clip impact: ${formatBps(cg.depthClip10kImpactBps)}.`);
  }

  return items;
}

export default function AgentsPage() {
  const [apiBase, setApiBase] = useState<string>(PRODUCTION_API_BASE);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mintInput, setMintInput] = useState<string>(AUDIT_PRESETS[0].mint);
  const [tradeSizeUsd, setTradeSizeUsd] = useState<number>(2000);
  const [auditLoading, setAuditLoading] = useState<boolean>(true);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditResult, setAuditResult] = useState<CopyGuardAuditResponse | null>(null);
  const requestSeqRef = useRef<number>(0);

  const [activeCategory, setActiveCategory] = useState<SkillCategory>("all");

  useEffect(() => {
    setApiBase(getApiBaseUrl());
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard errors in restricted contexts.
    }
  }, []);

  const runAudit = useCallback(async (rawMint: string, sizeUsd: number) => {
    const trimmed = rawMint.trim();
    if (!BASE58_RE.test(trimmed)) {
      setAuditError("Enter a valid base58 Solana token mint address (32–44 characters).");
      return;
    }

    const seq = ++requestSeqRef.current;
    setAuditLoading(true);
    setAuditError(null);

    try {
      const response = await postCopyGuardAudit({
        tokenMint: trimmed,
        tradeSizeUsd: sizeUsd,
      });
      if (requestSeqRef.current !== seq) return;
      setAuditResult(response);
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      setAuditError(
        err instanceof Error ? err.message : "Live CopyGuard audit request failed.",
      );
    } finally {
      if (requestSeqRef.current === seq) {
        setAuditLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void runAudit(AUDIT_PRESETS[0].mint, 2000);
  }, [runAudit]);

  const handleAuditSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void runAudit(mintInput, tradeSizeUsd);
  };

  const handlePresetClick = (preset: AuditPreset) => {
    setMintInput(preset.mint);
    void runAudit(preset.mint, tradeSizeUsd);
  };

  const filteredSkills = useMemo(() => {
    if (activeCategory === "all") return AGENT_SKILLS;
    return AGENT_SKILLS.filter((skill) => skill.category === activeCategory);
  }, [activeCategory]);

  const auditNotes = useMemo(
    () => (auditResult ? collectAuditNotes(auditResult) : []),
    [auditResult],
  );

  const activeAuditImpactBps =
    auditResult?.quote?.roundTripImpactBps ?? auditResult?.copyGuard.roundTripImpactBps ?? null;
  const activeAuditRoutes =
    auditResult?.quote?.routeDexes ?? auditResult?.copyGuard.routeDexes ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Page Header */}
      <section className="card" style={{ gap: 10 }}>
        <h1 className="hero-title">
          CopyGuard skills and pre-trade API for Solana AI agents
        </h1>
        <p className="hero-sub">
          Audit SPL and Token-2022 mints, read anti-Sybil smart-money swarms, and build
          non-custodial Jupiter swaps with zero private-key custody and zero $100 deposit
          wall.
        </p>
      </section>

      {/* Top 2-Column Conversion Block */}
      <section className="grid-2">
        {/* Left Card: Install SolaSwarm Agent Skill */}
        <article className="card" style={{ justifyContent: "space-between", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
            <div>
              <h2 className="card-title">Install SolaSwarm Agent Skill</h2>
              <p className="card-subtitle">
                Drop this instruction into Claude Code, Cursor, OpenClaw, or any MCP/CLI
                agent so every swap passes CopyGuard first.
              </p>
            </div>

            <pre
              className="mono"
              style={{
                margin: 0,
                padding: "12px 14px",
                borderRadius: 6,
                border: "1px solid var(--border-strong)",
                backgroundColor: "var(--bg-canvas)",
                color: "var(--ink)",
                fontSize: "var(--text-sm)",
                lineHeight: 1.55,
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                maxWidth: "100%",
              }}
            >
              {INSTALL_AGENT_PROMPT}
            </pre>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void copyText("install-prompt", INSTALL_AGENT_PROMPT)}
              >
                {copiedKey === "install-prompt" ? "Copied prompt" : "Copy agent prompt"}
              </button>
              <a
                href="/SKILL.md"
                target="_blank"
                rel="noopener noreferrer"
                className="btn"
              >
                View SKILL.md ↗
              </a>
              <a
                href={`${apiBase}/v1/copyguard/schema`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link mono"
              >
                JSON schema ↗
              </a>
            </div>
          </div>

          <div
            className="meta-strip mono"
            style={{
              paddingTop: 12,
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <span className="text-long">0 CoinGecko credits / audit</span>
            <span>Non-custodial unsigned tx</span>
            <span>No $100 balance gate</span>
            <span>168/168 Dafny obligations proved</span>
          </div>
        </article>

        {/* Right Card: 4-Step Verified Agent Execution Pipeline */}
        <article className="card" style={{ gap: 12 }}>
          <div>
            <h2 className="card-title">4-step verified agent execution pipeline</h2>
            <p className="card-subtitle">
              Deterministic order from smart-money consensus through preflight simulation
              to local wallet signing.
            </p>
          </div>

          <ol
            style={{
              margin: 0,
              padding: 0,
              listStyle: "none",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {PIPELINE_STEPS.map((item, idx) => (
              <li
                key={item.step}
                style={{
                  display: "grid",
                  gridTemplateColumns: "26px minmax(0, 1fr)",
                  gap: 12,
                  alignItems: "start",
                  padding: "10px 0",
                  borderTop: idx === 0 ? "1px solid var(--border-subtle)" : "1px solid var(--border-subtle)",
                }}
              >
                <span
                  className="mono"
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 4,
                    border: "1px solid var(--border-strong)",
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--cyan)",
                    fontSize: "var(--text-sm)",
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {item.step}
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontWeight: 600, color: "var(--ink)" }}>
                      {item.title}
                    </span>
                    {item.endpoint ? (
                      <code
                        className="mono"
                        style={{
                          fontSize: "var(--text-sm)",
                          color: "var(--cyan)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {item.endpoint}
                      </code>
                    ) : (
                      <span className="mono caption">Local signer</span>
                    )}
                  </div>
                  <p className="caption" style={{ margin: 0 }}>
                    {item.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </article>
      </section>

      {/* Interactive Live CopyGuard Audit Playground */}
      <section className="card" style={{ gap: 14 }}>
        <div className="card-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="card-title">Live CopyGuard audit playground</h2>
            <p className="card-subtitle">
              Run <span className="mono">POST /v1/copyguard/audit</span> directly against
              Solana Mainnet RPC and Jupiter Swap v1 (0 CoinGecko credits).
            </p>
          </div>
          <div className="meta-strip mono">
            <span className="text-long">
              <span className="status-dot status-dot-good" aria-hidden="true" />
              Mainnet live
            </span>
            <span>Endpoint: {apiBase.replace(/^https?:\/\//, "")}</span>
          </div>
        </div>

        {/* Preset Strip */}
        <div className="tab-strip" role="group" aria-label="CopyGuard audit presets">
          {AUDIT_PRESETS.map((preset) => {
            const isSelected = mintInput.trim() === preset.mint;
            const dotClass =
              preset.expectedVerdict === "SAFE"
                ? "status-dot-good"
                : preset.expectedVerdict === "CAUTION"
                  ? "status-dot-warn"
                  : preset.expectedVerdict === "UNMEASURED"
                    ? ""
                    : "status-dot-bad";
            return (
              <button
                key={preset.id}
                type="button"
                className={`tab-btn ${isSelected ? "tab-btn-active" : ""}`}
                aria-pressed={isSelected}
                onClick={() => handlePresetClick(preset)}
              >
                <span className={`status-dot ${dotClass}`} aria-hidden="true" />
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Form Row */}
        <form
          onSubmit={handleAuditSubmit}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            minWidth: 0,
          }}
        >
          <input
            type="text"
            value={mintInput}
            onChange={(e) => setMintInput(e.target.value)}
            placeholder="Paste Solana SPL or Token-2022 mint address"
            aria-label="Solana token mint address"
            spellCheck={false}
            autoComplete="off"
            className="input mono"
            style={{ flex: "1 1 280px", width: "100%" }}
          />
          <select
            aria-label="Audit notional trade size in USD"
            value={tradeSizeUsd}
            onChange={(e) => {
              const nextSize = Number(e.target.value);
              setTradeSizeUsd(nextSize);
              if (BASE58_RE.test(mintInput.trim())) {
                void runAudit(mintInput.trim(), nextSize);
              }
            }}
            className="input mono"
            style={{ flex: "0 0 auto", minWidth: 112 }}
          >
            {TRADE_SIZE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={auditLoading}
            style={{ flex: "0 0 auto" }}
          >
            {auditLoading ? "Auditing…" : "Run live audit"}
          </button>
        </form>

        {/* Audit Error */}
        {auditError ? (
          <div className="alert-callout alert-callout-bad" role="alert">
            <div style={{ fontWeight: 600 }}>Audit request failed</div>
            <div className="text-muted">{auditError}</div>
          </div>
        ) : null}

        {/* Initial Skeleton */}
        {auditLoading && !auditResult ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="skeleton" style={{ height: 42, width: "100%" }} />
            <div className="skeleton" style={{ height: 84, width: "100%" }} />
          </div>
        ) : null}

        {/* Live Result Panel */}
        {auditResult ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 14,
              paddingTop: 12,
              borderTop: "1px solid var(--border)",
              opacity: auditLoading ? 0.65 : 1,
              transition: "opacity var(--ease-ui)",
              minWidth: 0,
            }}
          >
            {/* Verdict + Actions Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  minWidth: 0,
                }}
              >
                <CopyGuardBadge verdict={auditResult.verdict} />
                <code
                  className={`mono ${verdictToneClass(auditResult.verdict)}`}
                  style={{
                    fontSize: "var(--text-sm)",
                    fontWeight: 600,
                    overflowWrap: "anywhere",
                  }}
                >
                  {auditResult.machineCode}
                </code>
                <span className="meta-strip">
                  <Link
                    href={`/token?mint=${encodeURIComponent(auditResult.tokenMint)}`}
                    style={{ fontWeight: 600, color: "var(--ink)" }}
                  >
                    {auditResult.symbol ?? shortAddress(auditResult.tokenMint)}
                  </Link>
                  <a
                    href={solscanTokenUrl(auditResult.tokenMint)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mono text-link"
                  >
                    {shortAddress(auditResult.tokenMint, 6, 4)} ↗
                  </a>
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void copyText(
                      "playground-curl",
                      buildAuditCurl(
                        apiBase,
                        auditResult.tokenMint,
                        auditResult.quote?.tradeSizeUsd ??
                          auditResult.copyGuard.tradeSizeUsd ??
                          tradeSizeUsd,
                      ),
                    )
                  }
                >
                  {copiedKey === "playground-curl" ? "Copied curl" : "Copy curl"}
                </button>
                <TradeTrigger
                  tokenMint={auditResult.tokenMint}
                  symbol={auditResult.symbol ?? shortAddress(auditResult.tokenMint)}
                  initialAssessment={auditResult.copyGuard}
                  label={
                    auditResult.verdict === "UNMEASURED"
                      ? `Inspect / quote ${auditResult.symbol ?? "token"}`
                      : auditResult.canExecute
                        ? `Open ${auditResult.symbol ?? "token"} in Trade Drawer`
                        : "Inspect block in Trade Drawer"
                  }
                  variant={
                    auditResult.canExecute && auditResult.verdict !== "UNMEASURED"
                      ? "primary"
                      : "inline"
                  }
                />
              </div>
            </div>

            {/* Key Telemetry Stat Strip */}
            <div className="stat-strip">
              <div className="stat-cell">
                <div className="kpi-label">canExecute</div>
                <div
                  className={`stat-value ${
                    auditResult.verdict === "UNMEASURED"
                      ? "text-muted"
                      : auditResult.canExecute
                        ? "text-long"
                        : "text-short"
                  }`}
                >
                  {auditResult.canExecute ? "true" : "false"}
                </div>
                <div className="kpi-sub">
                  {auditResult.verdict === "BLOCKED" && auditResult.copyGuard.sellBlocked === false
                    ? "BuyGuard blocked · salvage sell allowed"
                    : auditResult.verdict === "UNMEASURED"
                      ? "Unmeasured quote — verify before sizing"
                      : auditResult.canExecute
                        ? "Swap simulation permitted"
                        : "Hard execution block (BuyGuard & ExitGuard)"}
                </div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">CoinGecko credits</div>
                <div className="stat-value text-long">
                  {auditResult.metering.coingeckoCreditsUsed}
                </div>
                <div className="kpi-sub">Solana RPC + Jupiter</div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">Latency & program</div>
                <div className="stat-value">{auditResult.latencyMs} ms</div>
                <div className="kpi-sub mono">{auditResult.copyGuard.tokenProgramLabel}</div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">Round-trip impact</div>
                <div className={`stat-value ${impactToneClass(activeAuditImpactBps)}`}>
                  {activeAuditImpactBps !== null ? formatBps(activeAuditImpactBps) : "—"}
                </div>
                <div className="kpi-sub mono">
                  Size ${auditResult.quote?.tradeSizeUsd ?? auditResult.copyGuard.tradeSizeUsd}
                  {auditResult.copyGuard.depthClip10kImpactBps !== undefined &&
                  auditResult.copyGuard.depthClip10kImpactBps !== null
                    ? ` · $10K: ${formatBps(auditResult.copyGuard.depthClip10kImpactBps)}`
                    : ""}
                </div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">ScaledUI multiplier</div>
                <div className="stat-value">
                  {auditResult.copyGuard.scaledUiMultiplier !== null
                    ? formatMultiplier(auditResult.copyGuard.scaledUiMultiplier)
                    : "1x"}
                </div>
                <div className="kpi-sub mono">
                  {auditResult.copyGuard.transferFeeBps > 0
                    ? `Fee ${formatBps(auditResult.copyGuard.transferFeeBps)}`
                    : "Fee 0 bps"}
                </div>
              </div>
            </div>

            {/* Token-2022 Restrictions & Reasons */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span className="kpi-label">Token-2022 restrictions & audit reasons</span>
                <div className="meta-strip mono">
                  {auditResult.copyGuard.poolReserveUsd !== null ? (
                    <span>Reserve {formatCompactUsd(auditResult.copyGuard.poolReserveUsd)}</span>
                  ) : null}
                  {activeAuditRoutes.length > 0 ? (
                    <span>Route: {activeAuditRoutes.slice(0, 3).join(", ")}</span>
                  ) : null}
                  <span>Audited {formatRelativeTime(auditResult.auditedAt)}</span>
                </div>
              </div>

              {auditNotes.length > 0 ? (
                <ul
                  className={`control-list ${auditResult.verdict === "BLOCKED" ? "control-list-bad" : ""}`}
                >
                  {auditNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : auditResult.verdict === "UNMEASURED" ? (
                <div className="meta-strip">
                  <span className="text-muted">
                    <span className="status-dot" aria-hidden="true" />
                    No blocking Token-2022 extensions detected, but live liquidity/quote is UNMEASURED — verify before sizing.
                  </span>
                </div>
              ) : (
                <div className="meta-strip">
                  <span className="text-long">
                    <span className="status-dot status-dot-good" aria-hidden="true" />
                    No blocking Token-2022 extensions or issuer restrictions detected.
                  </span>
                </div>
              )}

              {auditResult.copyGuard.extensionKinds.length > 0 ? (
                <div className="meta-strip ext-strip">
                  <span style={{ color: "var(--ink-muted)" }}>Extensions:</span>
                  {auditResult.copyGuard.extensionKinds.map((ext) => (
                    <span key={ext}>{ext}</span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* Filterable SolaSwarm Agent Skills Catalog */}
      <section style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <div className="card-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="card-title">SolaSwarm agent skills catalog</h2>
            <p className="card-subtitle">
              {AGENT_SKILLS.length} live mainnet endpoints ready for agent tool-calling, with
              copyable prompts and executable curl commands.
            </p>
          </div>

          <div className="tab-strip" role="group" aria-label="Skill category filter">
            {SKILL_CATEGORY_TABS.map((tab) => {
              const count =
                tab.id === "all"
                  ? AGENT_SKILLS.length
                  : AGENT_SKILLS.filter((skill) => skill.category === tab.id).length;
              const isActive = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`tab-btn ${isActive ? "tab-btn-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => setActiveCategory(tab.id)}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="agents-grid">
          {filteredSkills.map((skill) => {
            const promptText = skill.buildPrompt(apiBase);
            const curlText = skill.buildCurl(apiBase);
            const promptCopyKey = `prompt-${skill.id}`;
            const curlCopyKey = `curl-${skill.id}`;

            return (
              <article key={skill.id} className="agents-skill-card">
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                    <h3 className="card-title">{skill.title}</h3>
                    <div className="meta-strip">
                      <span>{skill.categoryLabel}</span>
                      <span className="mono text-long">{skill.highlight}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 30, padding: "0 11px" }}
                    onClick={() => void copyText(promptCopyKey, promptText)}
                  >
                    {copiedKey === promptCopyKey ? "Copied" : "Copy prompt"}
                  </button>
                </div>

                <p className="caption" style={{ margin: 0 }}>
                  {skill.description}
                </p>

                <div
                  className="mono"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "7px 10px",
                    borderRadius: 4,
                    border: "1px solid var(--border-subtle)",
                    backgroundColor: "var(--bg-canvas)",
                    fontSize: "var(--text-sm)",
                    minWidth: 0,
                    overflowWrap: "anywhere",
                  }}
                >
                  <span
                    className={skill.method === "POST" ? "text-amber" : "text-cyan"}
                    style={{ fontWeight: 700, flexShrink: 0 }}
                  >
                    {skill.method}
                  </span>
                  <span style={{ color: "var(--ink)" }}>{skill.path}</span>
                </div>

                <details className="issuer-disclosure" style={{ flex: "0 0 auto" }}>
                  <summary style={{ justifyContent: "space-between" }}>
                    <span className="caption">Ready-to-run curl snippet</span>
                    <span className="issuer-inspect">
                      Show curl
                      <span className="issuer-chevron" aria-hidden="true">
                        ▾
                      </span>
                    </span>
                  </summary>
                  <div className="issuer-body">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                      }}
                    >
                      <button
                        type="button"
                        className="wallet-drawer-copy-btn"
                        onClick={() => void copyText(curlCopyKey, curlText)}
                      >
                        {copiedKey === curlCopyKey ? "Copied curl" : "Copy curl"}
                      </button>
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
                      {curlText}
                    </pre>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      </section>

      {/* Attribution Footer Bar */}
      <footer className="provenance-footer" style={{ borderRadius: "var(--radius-md)", border: "1px solid var(--border)" }}>
        <div className="provenance-footer-inner">
          <div className="provenance-row">
            <div className="meta-strip">
              <a
                href="https://www.coingecko.com/en/api"
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan"
              >
                {COINGECKO_ATTRIBUTION}
              </a>
              <span className="mono">
                Formally verified by Vibestack (Quint + Dafny, 168/168 obligations proved)
              </span>
            </div>
            <div className="meta-strip mono">
              <Link href="/research" className="text-link">
                /research →
              </Link>
              <a href="/SKILL.md" target="_blank" rel="noopener noreferrer" className="text-link">
                SKILL.md ↗
              </a>
              <a
                href={`${apiBase}/v1/copyguard/schema`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link"
              >
                /v1/copyguard/schema ↗
              </a>
            </div>
          </div>
          <p className="provenance-disclaimer">{SOLASWARM_DISCLAIMER}</p>
        </div>
      </footer>
    </div>
  );
}
