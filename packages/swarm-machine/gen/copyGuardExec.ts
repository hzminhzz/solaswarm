// GENERATED from spec/copyGuardExec/index.md by vibestack/spec.ts. Do not edit: change the spec and run `pnpm gen`.
//@ backend dafny

/** Domain / Execution verdict, trade side, settlement asset, and state records (spec/copyGuardExec/index.md) */
export type ExecVerdict = "Safe" | "Caution" | "Unmeasured" | "Blocked";
/** Domain / Execution verdict, trade side, settlement asset, and state records (spec/copyGuardExec/index.md) */
export type TradeSide = "Buy" | "Sell";
/** Domain / Execution verdict, trade side, settlement asset, and state records (spec/copyGuardExec/index.md) */
export type SettlementAsset = "Usdc" | "Sol";
/** Domain / Execution verdict, trade side, settlement asset, and state records (spec/copyGuardExec/index.md) */
export interface CopyGuardExecState { verdict: ExecVerdict; sellBlocked: boolean; lastSide: TradeSide; lastSettlement: SettlementAsset; platformFeeBps: number; feeAccountMatched: boolean; canExecute: boolean; txBuilt: boolean; auditCount: number; b2bAuditCoingeckoCredits: number; blockedRefusalCount: number; simExecutionCount: number }

/** One variant per transition in the spec. */
export type Event =
  | { type: "configureExecutionFee"; feeBps: number; feeAccountMatched: boolean }
  | { type: "recordB2bAudit"; verdict: ExecVerdict; sellBlocked: boolean; cgCreditsUsed: number }
  | { type: "prepareGatedSwap"; side: TradeSide; settlement: SettlementAsset; verdict: ExecVerdict; sellBlocked: boolean; feeBps: number; feeAccountMatched: boolean }
  | { type: "refuseBlockedSwap"; side: TradeSide; settlement: SettlementAsset; verdict: ExecVerdict; sellBlocked: boolean };

/** Domain / Execution fee and liquidity risk constants (spec/copyGuardExec/index.md) */
export const maxPlatformFeeBps: number = 100;
/** Domain / Execution fee and liquidity risk constants (spec/copyGuardExec/index.md) */
export const maxRoundTripBps: number = 250;
/** Domain / Execution fee and liquidity risk constants (spec/copyGuardExec/index.md) */
export const maxTransferFeeBps: number = 125;
/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / CopyGuard execution starts Safe with zero fee, no built transaction, and zero counters (spec/copyGuardExec/index.md) */
export const initial: CopyGuardExecState = { verdict: "Safe", sellBlocked: false, lastSide: "Buy", lastSettlement: "Usdc", platformFeeBps: 0, feeAccountMatched: false, canExecute: false, txBuilt: false, auditCount: 0, b2bAuditCoingeckoCredits: 0, blockedRefusalCount: 0, simExecutionCount: 0 };

/** Every `always` rule at once. Holds initially and after every transition. @throws {never} */
//@ pure
export function inv(current: CopyGuardExecState): boolean {
  return alwaysFeeBoundedAndAccounted(current) && alwaysBuyBlockedNeverExecutes(current) && alwaysHardSellBlockedNeverExecutes(current) && alwaysSellBlockedImpliesBlocked(current) && alwaysB2bAuditZeroCoinGecko(current) && alwaysCountersNonNegative(current);
}

/** Domain / Fee configuration validation predicate (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function validPlatformFee(feeBps: number, feeAccountMatched: boolean): boolean {
  return feeBps >= 0 && feeBps <= maxPlatformFeeBps && (feeBps === 0 || feeAccountMatched);
}

/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function alwaysFeeBoundedAndAccounted(s: CopyGuardExecState): boolean {
  return s.platformFeeBps >= 0 && s.platformFeeBps <= maxPlatformFeeBps && (!(s.platformFeeBps > 0) || s.feeAccountMatched);
}

/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function alwaysBuyBlockedNeverExecutes(s: CopyGuardExecState): boolean {
  return !(s.lastSide === "Buy" && s.verdict === "Blocked") || (!s.canExecute && !s.txBuilt);
}

/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function alwaysHardSellBlockedNeverExecutes(s: CopyGuardExecState): boolean {
  return !(s.lastSide === "Sell" && s.sellBlocked) || (!s.canExecute && !s.txBuilt);
}

/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function alwaysSellBlockedImpliesBlocked(s: CopyGuardExecState): boolean {
  return !s.sellBlocked || s.verdict === "Blocked";
}

/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function alwaysB2bAuditZeroCoinGecko(s: CopyGuardExecState): boolean {
  return s.b2bAuditCoingeckoCredits === 0;
}

/** Domain / Inductive safety invariants (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function alwaysCountersNonNegative(s: CopyGuardExecState): boolean {
  return s.auditCount >= 0 && s.blockedRefusalCount >= 0 && s.simExecutionCount >= 0;
}

/** Domain / Monotonic counter and justified-refusal step laws (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function stepMonotonicAuditAndExecCounters(before: CopyGuardExecState, after: CopyGuardExecState): boolean {
  return after.auditCount >= before.auditCount && after.blockedRefusalCount >= before.blockedRefusalCount && after.simExecutionCount >= before.simExecutionCount;
}

/** Domain / Monotonic counter and justified-refusal step laws (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function stepRefusalOnlyWhenBlocked(before: CopyGuardExecState, after: CopyGuardExecState): boolean {
  return !(after.blockedRefusalCount > before.blockedRefusalCount) || ((after.auditCount > before.auditCount && after.verdict === "Blocked") || (after.lastSide === "Buy" && after.verdict === "Blocked") || (after.lastSide === "Sell" && after.sellBlocked));
}

/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configuring execution fees enforces the 0..100 bps cap and fee account match (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function canConfigureExecutionFee(s: CopyGuardExecState, feeBps: number, feeAccountMatched: boolean): boolean {
  return validPlatformFee(feeBps, feeAccountMatched);
}

/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configuring execution fees enforces the 0..100 bps cap and fee account match (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function configureExecutionFee(s: CopyGuardExecState, feeBps: number, feeAccountMatched: boolean): CopyGuardExecState {
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> alwaysFeeBoundedAndAccounted(\result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> alwaysBuyBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> alwaysHardSellBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> alwaysSellBlockedImpliesBlocked(\result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> alwaysB2bAuditZeroCoinGecko(\result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> alwaysCountersNonNegative(\result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> stepMonotonicAuditAndExecCounters(s, \result)
  //@ ensures (inv(s) && canConfigureExecutionFee(s, feeBps, feeAccountMatched)) ==> stepRefusalOnlyWhenBlocked(s, \result)
  return { ...s, platformFeeBps: feeBps, feeAccountMatched: feeAccountMatched };
}

/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Recording a B2B audit requires zero CoinGecko credits and updates verdict and counters (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function canRecordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: boolean, cgCreditsUsed: number): boolean {
  return cgCreditsUsed === 0 && (!sellBlocked || verdict === "Blocked");
}

/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Recording a B2B audit requires zero CoinGecko credits and updates verdict and counters (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function recordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: boolean, cgCreditsUsed: number): CopyGuardExecState {
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> alwaysFeeBoundedAndAccounted(\result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> alwaysBuyBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> alwaysHardSellBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> alwaysSellBlockedImpliesBlocked(\result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> alwaysB2bAuditZeroCoinGecko(\result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> alwaysCountersNonNegative(\result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> stepMonotonicAuditAndExecCounters(s, \result)
  //@ ensures (inv(s) && canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)) ==> stepRefusalOnlyWhenBlocked(s, \result)
  return { ...s, verdict: verdict, sellBlocked: sellBlocked, canExecute: verdict !== "Blocked", txBuilt: false, auditCount: exact_copyGuardExec(s.auditCount + 1), b2bAuditCoingeckoCredits: exact_copyGuardExec(s.b2bAuditCoingeckoCredits + cgCreditsUsed), blockedRefusalCount: verdict === "Blocked" ? exact_copyGuardExec(s.blockedRefusalCount + 1) : s.blockedRefusalCount };
}

/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configured commercial fees and zero-credit B2B audits are both reachable (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function sometimesFeeConfigured(s: CopyGuardExecState): boolean {
  return s.platformFeeBps > 0 && s.platformFeeBps <= maxPlatformFeeBps && s.feeAccountMatched;
}

/** Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing / Configured commercial fees and zero-credit B2B audits are both reachable (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function sometimesB2bAuditRecorded(s: CopyGuardExecState): boolean {
  return s.auditCount >= 1 && s.b2bAuditCoingeckoCredits === 0;
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Preparing a gated swap enforces BuyGuard on buys, ExitGuard on sells, and valid bounded fee (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function canPrepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean, feeBps: number, feeAccountMatched: boolean): boolean {
  return ((side === "Buy" && verdict !== "Blocked") || (side === "Sell" && !sellBlocked)) && validPlatformFee(feeBps, feeAccountMatched) && (!sellBlocked || verdict === "Blocked");
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Preparing a gated swap enforces BuyGuard on buys, ExitGuard on sells, and valid bounded fee (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function prepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean, feeBps: number, feeAccountMatched: boolean): CopyGuardExecState {
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> alwaysFeeBoundedAndAccounted(\result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> alwaysBuyBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> alwaysHardSellBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> alwaysSellBlockedImpliesBlocked(\result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> alwaysB2bAuditZeroCoinGecko(\result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> alwaysCountersNonNegative(\result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> stepMonotonicAuditAndExecCounters(s, \result)
  //@ ensures (inv(s) && canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)) ==> stepRefusalOnlyWhenBlocked(s, \result)
  return { ...s, verdict: verdict, sellBlocked: sellBlocked, lastSide: side, lastSettlement: settlement, platformFeeBps: feeBps, feeAccountMatched: feeAccountMatched, canExecute: true, txBuilt: true, simExecutionCount: exact_copyGuardExec(s.simExecutionCount + 1) };
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Refusing a blocked swap enforces BuyGuard or ExitGuard refusal, disables execution, and increments refusals (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function canRefuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean): boolean {
  return ((side === "Buy" && verdict === "Blocked") || (side === "Sell" && sellBlocked)) && (!sellBlocked || verdict === "Blocked");
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Refusing a blocked swap enforces BuyGuard or ExitGuard refusal, disables execution, and increments refusals (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function refuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: boolean): CopyGuardExecState {
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> alwaysFeeBoundedAndAccounted(\result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> alwaysBuyBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> alwaysHardSellBlockedNeverExecutes(\result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> alwaysSellBlockedImpliesBlocked(\result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> alwaysB2bAuditZeroCoinGecko(\result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> alwaysCountersNonNegative(\result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> stepMonotonicAuditAndExecCounters(s, \result)
  //@ ensures (inv(s) && canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked)) ==> stepRefusalOnlyWhenBlocked(s, \result)
  return { ...s, verdict: verdict, sellBlocked: sellBlocked, lastSide: side, lastSettlement: settlement, canExecute: false, txBuilt: false, blockedRefusalCount: exact_copyGuardExec(s.blockedRefusalCount + 1) };
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function sometimesGatedSwapPrepared(s: CopyGuardExecState): boolean {
  return s.verdict !== "Blocked" && s.canExecute && s.txBuilt && s.simExecutionCount >= 1;
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function sometimesBlockedSwapRefused(s: CopyGuardExecState): boolean {
  return s.verdict === "Blocked" && !s.canExecute && !s.txBuilt && s.blockedRefusalCount >= 1;
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function sometimesCautionSellSolPrepared(s: CopyGuardExecState): boolean {
  return s.verdict === "Caution" && s.lastSide === "Sell" && s.lastSettlement === "Sol" && s.txBuilt && s.platformFeeBps === 50;
}

/** Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal / Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable (spec/copyGuardExec/index.md) @throws {never} */
//@ pure
export function sometimesSalvageSellOnBuyBlockedPrepared(s: CopyGuardExecState): boolean {
  return s.lastSide === "Sell" && s.verdict === "Blocked" && !s.sellBlocked && s.canExecute && s.txBuilt;
}

/** Do the rules allow this event in this state? @throws {never} */
//@ pure
export function enabled(current: CopyGuardExecState, event: Event): boolean {
  if (event.type === "configureExecutionFee") return canConfigureExecutionFee(current, event.feeBps, event.feeAccountMatched);
  if (event.type === "recordB2bAudit") return canRecordB2bAudit(current, event.verdict, event.sellBlocked, event.cgCreditsUsed);
  if (event.type === "prepareGatedSwap") return canPrepareGatedSwap(current, event.side, event.settlement, event.verdict, event.sellBlocked, event.feeBps, event.feeAccountMatched);
  if (event.type === "refuseBlockedSwap") return canRefuseBlockedSwap(current, event.side, event.settlement, event.verdict, event.sellBlocked);
  return false;
}

/** Apply an event. An event the rules do not allow leaves the state unchanged. @throws {never} */
//@ pure
export function step(current: CopyGuardExecState, event: Event): CopyGuardExecState {
  //@ requires inv(current)
  //@ ensures inv(\result)
  if (event.type === "configureExecutionFee") return canConfigureExecutionFee(current, event.feeBps, event.feeAccountMatched) ? configureExecutionFee(current, event.feeBps, event.feeAccountMatched) : current;
  if (event.type === "recordB2bAudit") return canRecordB2bAudit(current, event.verdict, event.sellBlocked, event.cgCreditsUsed) ? recordB2bAudit(current, event.verdict, event.sellBlocked, event.cgCreditsUsed) : current;
  if (event.type === "prepareGatedSwap") return canPrepareGatedSwap(current, event.side, event.settlement, event.verdict, event.sellBlocked, event.feeBps, event.feeAccountMatched) ? prepareGatedSwap(current, event.side, event.settlement, event.verdict, event.sellBlocked, event.feeBps, event.feeAccountMatched) : current;
  if (event.type === "refuseBlockedSwap") return canRefuseBlockedSwap(current, event.side, event.settlement, event.verdict, event.sellBlocked) ? refuseBlockedSwap(current, event.side, event.settlement, event.verdict, event.sellBlocked) : current;
  return current;
}

/**
 * Turn an untrusted value into an event, or undefined if it is not one. Use it wherever events enter the program:
 * the proofs assume whole numbers and plain data, and this is what makes that true. The result is a fresh copy
 * with exactly the fields the event has, so nothing the caller keeps can change it afterwards. @throws {never}
 */
//@ skip
export function parseEvent(x: unknown): Event | undefined {
  try {
    if (typeof x !== "object" || x === null || Array.isArray(x)) return undefined;
    const raw = x as Record<string, unknown>;
    const type = Object.hasOwn(raw, "type") ? raw.type : undefined;
    if (type === "configureExecutionFee") { const r0 = Object.hasOwn(raw, "feeBps") ? raw["feeBps"] : undefined; const p0 = typeof r0 === "number" && Number.isSafeInteger(r0) ? r0 + 0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "feeAccountMatched") ? raw["feeAccountMatched"] : undefined; const p1 = typeof r1 === "boolean" ? r1 : undefined; if (p1 === undefined) return undefined; return { type: "configureExecutionFee", feeBps: p0, feeAccountMatched: p1 }; }
    if (type === "recordB2bAudit") { const r0 = Object.hasOwn(raw, "verdict") ? raw["verdict"] : undefined; const p0 = (r0 === "Safe" || r0 === "Caution" || r0 === "Unmeasured" || r0 === "Blocked") ? r0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "sellBlocked") ? raw["sellBlocked"] : undefined; const p1 = typeof r1 === "boolean" ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "cgCreditsUsed") ? raw["cgCreditsUsed"] : undefined; const p2 = typeof r2 === "number" && Number.isSafeInteger(r2) ? r2 + 0 : undefined; if (p2 === undefined) return undefined; return { type: "recordB2bAudit", verdict: p0, sellBlocked: p1, cgCreditsUsed: p2 }; }
    if (type === "prepareGatedSwap") { const r0 = Object.hasOwn(raw, "side") ? raw["side"] : undefined; const p0 = (r0 === "Buy" || r0 === "Sell") ? r0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "settlement") ? raw["settlement"] : undefined; const p1 = (r1 === "Usdc" || r1 === "Sol") ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "verdict") ? raw["verdict"] : undefined; const p2 = (r2 === "Safe" || r2 === "Caution" || r2 === "Unmeasured" || r2 === "Blocked") ? r2 : undefined; if (p2 === undefined) return undefined; const r3 = Object.hasOwn(raw, "sellBlocked") ? raw["sellBlocked"] : undefined; const p3 = typeof r3 === "boolean" ? r3 : undefined; if (p3 === undefined) return undefined; const r4 = Object.hasOwn(raw, "feeBps") ? raw["feeBps"] : undefined; const p4 = typeof r4 === "number" && Number.isSafeInteger(r4) ? r4 + 0 : undefined; if (p4 === undefined) return undefined; const r5 = Object.hasOwn(raw, "feeAccountMatched") ? raw["feeAccountMatched"] : undefined; const p5 = typeof r5 === "boolean" ? r5 : undefined; if (p5 === undefined) return undefined; return { type: "prepareGatedSwap", side: p0, settlement: p1, verdict: p2, sellBlocked: p3, feeBps: p4, feeAccountMatched: p5 }; }
    if (type === "refuseBlockedSwap") { const r0 = Object.hasOwn(raw, "side") ? raw["side"] : undefined; const p0 = (r0 === "Buy" || r0 === "Sell") ? r0 : undefined; if (p0 === undefined) return undefined; const r1 = Object.hasOwn(raw, "settlement") ? raw["settlement"] : undefined; const p1 = (r1 === "Usdc" || r1 === "Sol") ? r1 : undefined; if (p1 === undefined) return undefined; const r2 = Object.hasOwn(raw, "verdict") ? raw["verdict"] : undefined; const p2 = (r2 === "Safe" || r2 === "Caution" || r2 === "Unmeasured" || r2 === "Blocked") ? r2 : undefined; if (p2 === undefined) return undefined; const r3 = Object.hasOwn(raw, "sellBlocked") ? raw["sellBlocked"] : undefined; const p3 = typeof r3 === "boolean" ? r3 : undefined; if (p3 === undefined) return undefined; return { type: "refuseBlockedSwap", side: p0, settlement: p1, verdict: p2, sellBlocked: p3 }; }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Turn an untrusted value, such as a state loaded from storage, into a state, or undefined if it is not one. It must
 * have exactly the state's shape (no other fields, whole numbers within their declared bounds, sets that hold nothing
 * twice, prototype-free maps) and satisfy every `always` rule. The result is a fresh copy, so nothing the caller
 * keeps can change it afterwards. @throws {never}
 */
//@ skip
export function parseState(x: unknown): CopyGuardExecState | undefined {
  try {
    const parse_CopyGuardExecState = (v: unknown): CopyGuardExecState | undefined => { if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined; const o0 = v as Record<string, unknown>; if (Object.keys(o0).length !== 12) return undefined; const f0_r0 = Object.hasOwn(o0, "verdict") ? o0["verdict"] : undefined; const f0_v0 = (f0_r0 === "Safe" || f0_r0 === "Caution" || f0_r0 === "Unmeasured" || f0_r0 === "Blocked") ? f0_r0 : undefined; if (f0_v0 === undefined) return undefined; const f0_r1 = Object.hasOwn(o0, "sellBlocked") ? o0["sellBlocked"] : undefined; const f0_v1 = typeof f0_r1 === "boolean" ? f0_r1 : undefined; if (f0_v1 === undefined) return undefined; const f0_r2 = Object.hasOwn(o0, "lastSide") ? o0["lastSide"] : undefined; const f0_v2 = (f0_r2 === "Buy" || f0_r2 === "Sell") ? f0_r2 : undefined; if (f0_v2 === undefined) return undefined; const f0_r3 = Object.hasOwn(o0, "lastSettlement") ? o0["lastSettlement"] : undefined; const f0_v3 = (f0_r3 === "Usdc" || f0_r3 === "Sol") ? f0_r3 : undefined; if (f0_v3 === undefined) return undefined; const f0_r4 = Object.hasOwn(o0, "platformFeeBps") ? o0["platformFeeBps"] : undefined; const f0_v4 = typeof f0_r4 === "number" && Number.isSafeInteger(f0_r4) ? f0_r4 + 0 : undefined; if (f0_v4 === undefined) return undefined; const f0_r5 = Object.hasOwn(o0, "feeAccountMatched") ? o0["feeAccountMatched"] : undefined; const f0_v5 = typeof f0_r5 === "boolean" ? f0_r5 : undefined; if (f0_v5 === undefined) return undefined; const f0_r6 = Object.hasOwn(o0, "canExecute") ? o0["canExecute"] : undefined; const f0_v6 = typeof f0_r6 === "boolean" ? f0_r6 : undefined; if (f0_v6 === undefined) return undefined; const f0_r7 = Object.hasOwn(o0, "txBuilt") ? o0["txBuilt"] : undefined; const f0_v7 = typeof f0_r7 === "boolean" ? f0_r7 : undefined; if (f0_v7 === undefined) return undefined; const f0_r8 = Object.hasOwn(o0, "auditCount") ? o0["auditCount"] : undefined; const f0_v8 = typeof f0_r8 === "number" && Number.isSafeInteger(f0_r8) ? f0_r8 + 0 : undefined; if (f0_v8 === undefined) return undefined; const f0_r9 = Object.hasOwn(o0, "b2bAuditCoingeckoCredits") ? o0["b2bAuditCoingeckoCredits"] : undefined; const f0_v9 = typeof f0_r9 === "number" && Number.isSafeInteger(f0_r9) ? f0_r9 + 0 : undefined; if (f0_v9 === undefined) return undefined; const f0_r10 = Object.hasOwn(o0, "blockedRefusalCount") ? o0["blockedRefusalCount"] : undefined; const f0_v10 = typeof f0_r10 === "number" && Number.isSafeInteger(f0_r10) ? f0_r10 + 0 : undefined; if (f0_v10 === undefined) return undefined; const f0_r11 = Object.hasOwn(o0, "simExecutionCount") ? o0["simExecutionCount"] : undefined; const f0_v11 = typeof f0_r11 === "number" && Number.isSafeInteger(f0_r11) ? f0_r11 + 0 : undefined; if (f0_v11 === undefined) return undefined; return { verdict: f0_v0, sellBlocked: f0_v1, lastSide: f0_v2, lastSettlement: f0_v3, platformFeeBps: f0_v4, feeAccountMatched: f0_v5, canExecute: f0_v6, txBuilt: f0_v7, auditCount: f0_v8, b2bAuditCoingeckoCredits: f0_v9, blockedRefusalCount: f0_v10, simExecutionCount: f0_v11 }; };
    const parsed: CopyGuardExecState | undefined = parse_CopyGuardExecState(x);
    return parsed !== undefined && inv(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Proof obligation: the initial state satisfies every `always` rule. */
export function initialHolds(): CopyGuardExecState {
  //@ ensures inv(\result)
  return initial;
}

/** An integer result, which must be exact: past 2^53 a number is rounded, where Quint's and the proof's integers are not. */
export function exact_copyGuardExec(n: number): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`an integer result is ${n}, beyond 2^53, where TypeScript cannot hold it exactly`);
  return n === 0 ? 0 : n;
}
