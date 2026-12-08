import { maxRoundTripImpactBps, minReserveCents } from "@solaswarm/swarm-machine";
import type { MintAudit } from "../services/solana-rpc.ts";
import type { CopyGuardAssessment, CopyGuardVerdict } from "./contracts.ts";

export interface EvaluateCopyGuardInput {
  readonly mintAudit: MintAudit;
  readonly symbol?: string | null;
  readonly poolReserveUsd?: number | null;
  readonly roundTripImpactBps?: number | null;
  readonly routeDexes?: ReadonlyArray<string>;
  readonly gtScore?: number | null;
  readonly top10HolderPct?: number | null;
  readonly tradeSizeUsd?: number;
}

const MAX_SAFE_IMPACT_BPS = 120;
const MAX_ALLOWED_IMPACT_BPS = maxRoundTripImpactBps;
const MIN_POOL_RESERVE_USD = minReserveCents / 100;
const CAUTION_TOP10_PCT = 60;
const CAUTION_GT_SCORE = 50;

export function evaluateCopyGuard(input: EvaluateCopyGuardInput): CopyGuardAssessment {
  const audit = input.mintAudit;
  const poolReserveUsd =
    input.poolReserveUsd !== undefined &&
    input.poolReserveUsd !== null &&
    Number.isFinite(input.poolReserveUsd)
      ? input.poolReserveUsd
      : null;
  const roundTripImpactBps =
    input.roundTripImpactBps !== undefined &&
    input.roundTripImpactBps !== null &&
    Number.isFinite(input.roundTripImpactBps)
      ? Math.max(0, Math.round(input.roundTripImpactBps))
      : null;
  const gtScore =
    input.gtScore !== undefined && input.gtScore !== null && Number.isFinite(input.gtScore)
      ? input.gtScore
      : null;
  const top10HolderPct =
    input.top10HolderPct !== undefined &&
    input.top10HolderPct !== null &&
    Number.isFinite(input.top10HolderPct)
      ? input.top10HolderPct
      : null;
  const tradeSizeUsd =
    input.tradeSizeUsd !== undefined && Number.isFinite(input.tradeSizeUsd) && input.tradeSizeUsd > 0
      ? input.tradeSizeUsd
      : 1000;

  const issuerRestrictions: string[] = [];
  if (audit.permanentDelegate !== null) {
    issuerRestrictions.push("PermanentDelegate extension active (issuer custody/compliance control)");
  }
  if (audit.pausable) {
    issuerRestrictions.push(
      audit.paused
        ? "PausableConfig active — token transfers currently PAUSED"
        : "PausableConfig extension active (issuer can pause transfers)",
    );
  }
  if (audit.mintAuthority !== null) {
    issuerRestrictions.push("Active mintAuthority (supply can be minted)");
  }
  if (audit.freezeAuthority !== null) {
    issuerRestrictions.push("Active freezeAuthority (token accounts can be frozen)");
  }
  if (audit.scaledUiMultiplier !== null) {
    issuerRestrictions.push(
      `ScaledUiAmountConfig multiplier active (${Number(audit.scaledUiMultiplier.toFixed(4))}x display scaling)`,
    );
  }

  const reasons: string[] = [];
  let blocked = false;

  if (audit.blockingToken2022Flags !== 0) {
    blocked = true;
    const beforeLen = reasons.length;
    if (audit.defaultAccountStateFrozen) {
      reasons.push("Token-2022 DefaultAccountState is Frozen (requires issuer KYC allowlist)");
    }
    if (audit.paused) {
      reasons.push("Token-2022 mint is currently paused");
    }
    if (audit.nonTransferable) {
      reasons.push("Token-2022 mint is NonTransferable (soulbound)");
    }
    if (audit.transferHookProgramId !== null) {
      reasons.push(`Token-2022 TransferHook program active (${audit.transferHookProgramId})`);
    }
    if (Math.max(audit.transferFeeBps, audit.maxTransferFeeBps) > 125) {
      reasons.push(
        `Token-2022 transfer fee (${Math.max(audit.transferFeeBps, audit.maxTransferFeeBps)} bps) exceeds 125 bps cap`,
      );
    }
    if (!audit.curatedRwaAllowlisted) {
      if (audit.permanentDelegate !== null) {
        reasons.push("Unallowlisted Token-2022 PermanentDelegate authority");
      }
      if (audit.pausable) {
        reasons.push("Unallowlisted Token-2022 PausableConfig authority");
      }
      if (audit.freezeAuthority !== null) {
        reasons.push("Unallowlisted active freezeAuthority");
      }
      if (audit.mintAuthority !== null) {
        reasons.push("Unallowlisted active mintAuthority");
      }
    }
    if (reasons.length === beforeLen) {
      reasons.push(`Blocking Token-2022/safety flags active (mask=${audit.blockingToken2022Flags})`);
    }
  }

  if (roundTripImpactBps !== null && roundTripImpactBps > MAX_ALLOWED_IMPACT_BPS) {
    blocked = true;
    reasons.push(
      `Round-trip impact (${roundTripImpactBps} bps at $${Math.round(tradeSizeUsd)}) exceeds ${MAX_ALLOWED_IMPACT_BPS} bps safety cap`,
    );
  }

  if (poolReserveUsd !== null && poolReserveUsd < MIN_POOL_RESERVE_USD) {
    blocked = true;
    reasons.push(
      `Pool reserve ($${Math.round(poolReserveUsd).toLocaleString("en-US")}) below $${MIN_POOL_RESERVE_USD.toLocaleString("en-US")} minimum liquidity floor`,
    );
  }

  let caution = false;
  if (!blocked) {
    if (roundTripImpactBps !== null && roundTripImpactBps > MAX_SAFE_IMPACT_BPS) {
      caution = true;
      reasons.push(
        `Elevated round-trip impact (${roundTripImpactBps} bps > ${MAX_SAFE_IMPACT_BPS} bps threshold)`,
      );
    }
    if (issuerRestrictions.length > 0) {
      caution = true;
      reasons.push(
        audit.curatedRwaAllowlisted
          ? `Curated RWA issuer controls present (${issuerRestrictions.length})`
          : `Issuer authority restrictions present (${issuerRestrictions.length})`,
      );
    }
    if (top10HolderPct !== null && top10HolderPct > CAUTION_TOP10_PCT) {
      caution = true;
      reasons.push(`High top-10 holder concentration (${top10HolderPct.toFixed(1)}% > ${CAUTION_TOP10_PCT}%)`);
    }
    if (gtScore !== null && gtScore < CAUTION_GT_SCORE) {
      caution = true;
      reasons.push(`Low GeckoTerminal trust score (${gtScore.toFixed(0)}/100 < ${CAUTION_GT_SCORE})`);
    }
  }

  const verdict: CopyGuardVerdict = blocked ? "BLOCKED" : caution ? "CAUTION" : "SAFE";

  if (verdict === "SAFE" && reasons.length === 0) {
    reasons.push("Clean mint safety, sufficient liquidity, and bounded round-trip execution impact");
  }

  return {
    tokenMint: audit.mint,
    symbol: input.symbol ?? null,
    verdict,
    reasons,
    issuerRestrictions,
    tokenProgramLabel: audit.tokenProgramLabel,
    blockingToken2022Flags: audit.blockingToken2022Flags,
    extensionKinds: audit.extensionKinds,
    transferFeeBps: audit.transferFeeBps,
    maxTransferFeeBps: audit.maxTransferFeeBps,
    defaultAccountStateFrozen: audit.defaultAccountStateFrozen,
    pausable: audit.pausable,
    paused: audit.paused,
    nonTransferable: audit.nonTransferable,
    permanentDelegate: audit.permanentDelegate,
    transferHookProgramId: audit.transferHookProgramId,
    scaledUiMultiplier: audit.scaledUiMultiplier,
    curatedRwaAllowlisted: audit.curatedRwaAllowlisted,
    poolReserveUsd,
    roundTripImpactBps,
    routeDexes: input.routeDexes ?? [],
    gtScore,
    top10HolderPct,
    tradeSizeUsd,
  };
}
