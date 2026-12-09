import {
  computeSellBlockedFromFlags,
  maxRoundTripImpactBps,
  minReserveCents,
} from "@solaswarm/swarm-machine";
import type { MintAudit } from "../services/solana-rpc.ts";
import type { CopyGuardAssessment, CopyGuardVerdict } from "./contracts.ts";

export interface EvaluateCopyGuardInput {
  readonly mintAudit: MintAudit;
  readonly symbol?: string | null;
  readonly poolReserveUsd?: number | null;
  readonly roundTripImpactBps?: number | null;
  readonly sellPriceImpactBps?: number | null;
  readonly depthClip10kImpactBps?: number | null;
  readonly depthClip10kNoRoute?: boolean;
  readonly noRoute?: boolean;
  readonly routeDexes?: ReadonlyArray<string>;
  readonly gtScore?: number | null;
  readonly top10HolderPct?: number | null;
  readonly tradeSizeUsd?: number;
}

const MAX_SAFE_IMPACT_BPS = 120;
const MAX_ALLOWED_IMPACT_BPS = maxRoundTripImpactBps;
const MIN_POOL_RESERVE_USD = minReserveCents / 100;
const CAUTION_DEPTH_10K_IMPACT_BPS = 750;
const BLOCK_DEPTH_10K_IMPACT_BPS = 1500;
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
  const sellPriceImpactBps =
    input.sellPriceImpactBps !== undefined &&
    input.sellPriceImpactBps !== null &&
    Number.isFinite(input.sellPriceImpactBps)
      ? Math.max(0, Math.round(input.sellPriceImpactBps))
      : null;
  const depthClip10kImpactBps =
    input.depthClip10kImpactBps !== undefined &&
    input.depthClip10kImpactBps !== null &&
    Number.isFinite(input.depthClip10kImpactBps)
      ? Math.max(0, Math.round(input.depthClip10kImpactBps))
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

  const isCuratedRwa = audit.curatedRwaAllowlisted === true;
  const isCanonicalSettlement = audit.canonicalSettlementAllowlisted === true;
  const isAllowlisted = isCuratedRwa || isCanonicalSettlement;

  const unknownDiscriminants = audit.unknownExtensionDiscriminants ?? [];
  const dormantHookAuthority = audit.dormantHookAuthority ?? null;
  const transferFeeConfigAuthority = audit.transferFeeConfigAuthority ?? null;
  const mintCloseAuthority = audit.mintCloseAuthority ?? null;
  const interestRateAuthority = audit.interestRateAuthority ?? null;
  const confidentialTransferMint = audit.confidentialTransferMint === true;
  const confidentialMintBurn = audit.confidentialMintBurn === true;
  const permissionedBurn = audit.permissionedBurn === true;
  const pendingScaledUiMultiplier = audit.pendingScaledUiMultiplier ?? null;
  const pendingScaledUiEffectiveTs = audit.pendingScaledUiEffectiveTs ?? null;

  const sellBlocked =
    computeSellBlockedFromFlags(audit.blockingToken2022Flags) || input.noRoute === true;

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
  if (pendingScaledUiMultiplier !== null) {
    issuerRestrictions.push(
      `Pending ScaledUiAmountConfig multiplier update (${Number(pendingScaledUiMultiplier.toFixed(4))}x)`,
    );
  }
  if (dormantHookAuthority !== null) {
    issuerRestrictions.push(
      "Dormant TransferHook authority active (hook program currently unset but mutable)",
    );
  }
  if (transferFeeConfigAuthority !== null) {
    issuerRestrictions.push(
      "Active transferFeeConfigAuthority (transfer fee schedule can be mutated)",
    );
  }
  if (mintCloseAuthority !== null) {
    issuerRestrictions.push("Active MintCloseAuthority (mint account can be closed at zero supply)");
  }
  if (interestRateAuthority !== null) {
    issuerRestrictions.push("Active InterestBearingConfig rateAuthority");
  }
  if (confidentialTransferMint) {
    issuerRestrictions.push("ConfidentialTransferMint extension active");
  }
  if (confidentialMintBurn) {
    issuerRestrictions.push("ConfidentialMintBurn extension active");
  }
  if (permissionedBurn) {
    issuerRestrictions.push("PermissionedBurn extension active");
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
    if (unknownDiscriminants.length > 0) {
      reasons.push(
        `Unknown Token-2022 extension discriminant(s) [${unknownDiscriminants.join(", ")}] detected (fail-closed)`,
      );
    }
    if (!isAllowlisted) {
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
      if (transferFeeConfigAuthority !== null) {
        reasons.push("Unallowlisted mutable Token-2022 transferFeeConfigAuthority");
      }
      if (mintCloseAuthority !== null) {
        reasons.push("Unallowlisted Token-2022 MintCloseAuthority");
      }
      if (confidentialMintBurn) {
        reasons.push("Unallowlisted Token-2022 ConfidentialMintBurn extension");
      }
      if (permissionedBurn) {
        reasons.push("Unallowlisted Token-2022 PermissionedBurn extension");
      }
    }
    if (reasons.length === beforeLen) {
      reasons.push(`Blocking Token-2022/safety flags active (mask=${audit.blockingToken2022Flags})`);
    }
  }

  if (input.noRoute === true) {
    blocked = true;
    reasons.push("No tradable Jupiter swap route available for this mint");
  }

  if (roundTripImpactBps !== null && roundTripImpactBps > MAX_ALLOWED_IMPACT_BPS) {
    blocked = true;
    reasons.push(
      `Round-trip impact (${roundTripImpactBps} bps at $${Math.round(tradeSizeUsd)}) exceeds ${MAX_ALLOWED_IMPACT_BPS} bps safety cap`,
    );
  }

  if (sellPriceImpactBps !== null && sellPriceImpactBps > MAX_ALLOWED_IMPACT_BPS) {
    blocked = true;
    reasons.push(
      `Exact sell impact (${sellPriceImpactBps} bps) exceeds ${MAX_ALLOWED_IMPACT_BPS} bps cap — salvage sell permitted with explicit slippage warning`,
    );
  }

  if (poolReserveUsd !== null && poolReserveUsd < MIN_POOL_RESERVE_USD) {
    blocked = true;
    reasons.push(
      `Pool reserve ($${Math.round(poolReserveUsd).toLocaleString("en-US")}) below $${MIN_POOL_RESERVE_USD.toLocaleString("en-US")} minimum liquidity floor`,
    );
  }

  if (depthClip10kImpactBps !== null && depthClip10kImpactBps > BLOCK_DEPTH_10K_IMPACT_BPS) {
    blocked = true;
    reasons.push(
      `Thin depth cliff: $10,000 round-trip impact (${depthClip10kImpactBps} bps) exceeds ${BLOCK_DEPTH_10K_IMPACT_BPS} bps cap`,
    );
  }

  if (input.depthClip10kNoRoute === true) {
    blocked = true;
    reasons.push("Thin depth cliff: no Jupiter route available at $10,000 probe size");
  }

  let caution = false;
  if (!blocked) {
    if (roundTripImpactBps !== null && roundTripImpactBps > MAX_SAFE_IMPACT_BPS) {
      caution = true;
      reasons.push(
        `Elevated round-trip impact (${roundTripImpactBps} bps > ${MAX_SAFE_IMPACT_BPS} bps threshold)`,
      );
    }
    if (sellPriceImpactBps !== null && sellPriceImpactBps > MAX_SAFE_IMPACT_BPS) {
      caution = true;
      reasons.push(
        `Elevated exact sell impact (${sellPriceImpactBps} bps > ${MAX_SAFE_IMPACT_BPS} bps threshold)`,
      );
    }
    if (depthClip10kImpactBps !== null && depthClip10kImpactBps > CAUTION_DEPTH_10K_IMPACT_BPS) {
      caution = true;
      reasons.push(
        `Thin $10,000 depth probe (${depthClip10kImpactBps} bps > ${CAUTION_DEPTH_10K_IMPACT_BPS} bps threshold)`,
      );
    }
    if (dormantHookAuthority !== null && !isAllowlisted) {
      caution = true;
      reasons.push(
        `DORMANT_TRANSFER_HOOK_AUTHORITY: TransferHook authority (${dormantHookAuthority}) is active while hook programId is unset`,
      );
    }
    if ((interestRateAuthority !== null || confidentialTransferMint) && !isAllowlisted) {
      caution = true;
      reasons.push(
        "Unallowlisted Token-2022 InterestBearingConfig or ConfidentialTransferMint extension active",
      );
    }
    if (audit.scaledUiMultiplier !== null && !isAllowlisted) {
      caution = true;
      reasons.push(
        `Unallowlisted Token-2022 ScaledUiAmountConfig multiplier (${Number(audit.scaledUiMultiplier.toFixed(4))}x) active`,
      );
    }
    if (issuerRestrictions.length > 0 && !isCanonicalSettlement) {
      caution = true;
      reasons.push(
        isCuratedRwa
          ? `Curated RWA issuer controls present (${issuerRestrictions.length})`
          : `Issuer authority restrictions present (${issuerRestrictions.length})`,
      );
    }
    if (top10HolderPct !== null && top10HolderPct > CAUTION_TOP10_PCT && !isCanonicalSettlement) {
      caution = true;
      reasons.push(`High top-10 holder concentration (${top10HolderPct.toFixed(1)}% > ${CAUTION_TOP10_PCT}%)`);
    }
    if (gtScore !== null && gtScore < CAUTION_GT_SCORE) {
      caution = true;
      reasons.push(`Low GeckoTerminal trust score (${gtScore.toFixed(0)}/100 < ${CAUTION_GT_SCORE})`);
    }
  }

  let unmeasured = false;
  if (!blocked && !caution) {
    const missingImpact = roundTripImpactBps === null && sellPriceImpactBps === null;
    const missingDepth =
      poolReserveUsd === null && depthClip10kImpactBps === null && !isAllowlisted;
    if (missingImpact) {
      unmeasured = true;
      reasons.push("Execution impact unmeasured (no live Jupiter round-trip or sell quote)");
    }
    if (missingDepth) {
      unmeasured = true;
      reasons.push("Pool depth unmeasured (no verified pool reserve or $10k depth probe)");
    }
  }

  const verdict: CopyGuardVerdict = blocked
    ? "BLOCKED"
    : caution
      ? "CAUTION"
      : unmeasured
        ? "UNMEASURED"
        : "SAFE";

  if (verdict === "SAFE" && reasons.length === 0) {
    reasons.push("Clean mint safety, sufficient liquidity, and bounded round-trip execution impact");
  }

  return {
    tokenMint: audit.mint,
    symbol: input.symbol ?? null,
    verdict,
    sellBlocked,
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
    curatedRwaAllowlisted: isCuratedRwa,
    canonicalSettlementAllowlisted: isCanonicalSettlement,
    dormantHookAuthority,
    transferFeeConfigAuthority,
    pendingScaledUiMultiplier,
    pendingScaledUiEffectiveTs,
    unknownExtensionDiscriminants: unknownDiscriminants,
    depthClip10kImpactBps,
    poolReserveUsd,
    roundTripImpactBps,
    routeDexes: input.routeDexes ?? [],
    gtScore,
    top10HolderPct,
    tradeSizeUsd,
  };
}
