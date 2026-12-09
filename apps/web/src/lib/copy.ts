import { formatBps, formatMultiplier, sanitizeReasonText } from "./api";
import type { CopyGuardAssessment, CopyGuardVerdict } from "./types";

/**
 * Translate raw Solana token program identifiers into plain trader-facing labels.
 */
export function humanizeTokenProgram(label: string | null | undefined): string {
  if (!label) return "Standard SPL";
  const norm = label.trim().toLowerCase();
  if (norm === "token-2022" || norm === "token2022" || norm === "spl-token-2022") {
    return "Programmable mint";
  }
  return "Standard SPL";
}

/**
 * Translate verdict into clean TradeGuard display copy.
 */
export function humanizeVerdictLabel(
  verdict: CopyGuardVerdict,
  opts?: { readonly prefix?: boolean },
): string {
  if (opts?.prefix) {
    return `TradeGuard ${verdict}`;
  }
  return verdict;
}

/**
 * Translate raw on-chain reason strings and issuer control labels into crisp,
 * readable trader English without leaking raw RPC struct jargon.
 */
export function humanizeReason(raw: string): string {
  const clean = sanitizeReasonText(raw).trim();
  if (!clean) return "";

  const lower = clean.toLowerCase();

  if (lower.includes("defaultaccountstate") && lower.includes("frozen")) {
    return "KYC-locked mint — new accounts start frozen and cannot swap without issuer approval.";
  }
  if (lower.includes("permanentdelegate")) {
    return "Issuer custody control — the issuer can reassign or burn tokens for compliance.";
  }
  if (lower.includes("pausableconfig") || lower.includes("can pause")) {
    return "Issuer pause switch — transfers can be temporarily halted by the issuer.";
  }
  if (lower.includes("currently paused") || lower.includes("mint is paused")) {
    return "Transfers are currently paused by the issuer.";
  }
  if (lower.includes("nontransferable") || lower.includes("non-transferable")) {
    return "Non-transferable — tokens are locked to the receiving wallet.";
  }
  if (lower.includes("dormant") && lower.includes("hook")) {
    return "Dormant transfer hook — inactive now, though the issuer retains authority to enable one.";
  }
  if (lower.includes("transferhook")) {
    return "Custom transfer hook — runs third-party program logic on every transfer.";
  }
  if (
    lower.includes("transferfeeconfigauthority") ||
    lower.includes("feeconfigauth") ||
    lower.includes("fee schedule")
  ) {
    return "Issuer can modify on-chain transfer fees.";
  }
  if (lower.includes("transferfee") || lower.includes("transfer fee")) {
    const bpsMatch = clean.match(/(\d+(?:\.\d+)?)\s*bps/i);
    if (bpsMatch) {
      return `On-chain transfer fee (${bpsMatch[1]} bps) deducted automatically on transfer.`;
    }
    return "On-chain transfer fee applies on token transfers.";
  }
  if (lower.includes("freezeauthority") || lower.includes("freeze authority")) {
    return "Issuer can freeze individual token accounts.";
  }
  if (lower.includes("mintauthority") || lower.includes("mint authority")) {
    return "Issuer can mint additional token supply.";
  }
  if (lower.includes("scaleduiamount")) {
    const multMatch = clean.match(/(\d+(?:\.\d+)?x)/i);
    if (multMatch) {
      return `On-chain split / dividend multiplier configured (${multMatch[1]} active scaling).`;
    }
    return "On-chain split / dividend multiplier configured — balances adjust automatically.";
  }
  if (lower.includes("curated rwa issuer controls present")) {
    return "Regulated issuer controls present (standard for tokenized equities and RWAs).";
  }
  if (lower.includes("unknown") && lower.includes("extension")) {
    return "Unrecognized programmable mint extension detected — blocked until audited.";
  }

  return clean
    .replace(/\bCopyGuard\b/g, "TradeGuard")
    .replace(/\bBuyGuard\b/g, "TradeGuard")
    .replace(/\bExitGuard\b/g, "exit protection")
    .replace(/\bToken-2022\b/g, "programmable mint")
    .replace(/\bScaledUiAmount\b/g, "split multiplier");
}

/**
 * Compact one-line status note for dense watchlist rows and overview tables.
 */
export function humanizeGuardNote(
  assessment: Pick<
    CopyGuardAssessment,
    | "defaultAccountStateFrozen"
    | "paused"
    | "nonTransferable"
    | "scaledUiMultiplier"
    | "transferFeeBps"
    | "tokenProgramLabel"
  >,
): string {
  if (assessment.defaultAccountStateFrozen) {
    return "KYC-locked";
  }
  if (assessment.paused) {
    return "Transfers paused";
  }
  if (assessment.nonTransferable) {
    return "Non-transferable";
  }
  if (
    assessment.scaledUiMultiplier !== null &&
    Math.abs(assessment.scaledUiMultiplier - 1) > 1e-6
  ) {
    return `${formatMultiplier(assessment.scaledUiMultiplier)} split adj`;
  }
  if (assessment.transferFeeBps > 0) {
    return `${formatBps(assessment.transferFeeBps)} fee`;
  }
  return humanizeTokenProgram(assessment.tokenProgramLabel);
}

/**
 * De-duplicated list of plain-English controls for a TradeGuard assessment.
 */
export function collectHumanControls(assessment: CopyGuardAssessment): ReadonlyArray<string> {
  const items: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string) => {
    const text = humanizeReason(raw);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) return;
    seen.add(key);
    items.push(text);
  };

  if (assessment.defaultAccountStateFrozen) {
    push("DefaultAccountState=Frozen");
  }
  if (assessment.paused) {
    push("Mint is paused");
  }
  if (assessment.nonTransferable) {
    push("NonTransferable");
  }
  if (assessment.transferFeeBps > 0) {
    push(`TransferFee ${formatBps(assessment.transferFeeBps)}`);
  }
  if (assessment.transferHookProgramId) {
    push("TransferHook");
  }
  if (assessment.dormantHookAuthority) {
    push("Dormant TransferHook authority");
  }
  if (assessment.transferFeeConfigAuthority) {
    push("TransferFeeConfigAuthority");
  }
  for (const r of assessment.issuerRestrictions) {
    push(r);
  }
  for (const r of assessment.reasons) {
    push(r);
  }

  return items;
}
