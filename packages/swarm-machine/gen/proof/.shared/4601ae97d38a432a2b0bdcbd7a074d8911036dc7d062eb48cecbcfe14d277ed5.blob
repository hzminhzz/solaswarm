// Generated directly from spec/copyGuardExec/index.md by vibestack/gen/dafny.ts

datatype ExecVerdict = Safe | Caution | Blocked

datatype TradeSide = Buy | Sell

datatype SettlementAsset = Usdc | Sol

datatype CopyGuardExecState = CopyGuardExecState(verdict: ExecVerdict, lastSide: TradeSide, lastSettlement: SettlementAsset, platformFeeBps: int, feeAccountMatched: bool, canExecute: bool, txBuilt: bool, auditCount: int, b2bAuditCoingeckoCredits: int, blockedRefusalCount: int, simExecutionCount: int)

datatype Event = configureExecutionFee(feeBps: int, feeAccountMatched: bool) | recordB2bAudit(verdict: ExecVerdict, cgCreditsUsed: int) | prepareGatedSwap(side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, feeBps: int, feeAccountMatched: bool) | refuseBlockedSwap(side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict)

function inv(current: CopyGuardExecState): bool
{
  (((alwaysFeeBoundedAndAccounted(current) && alwaysBlockedNeverExecutes(current)) && alwaysB2bAuditZeroCoinGecko(current)) && alwaysCountersNonNegative(current))
}

function validPlatformFee(feeBps: int, feeAccountMatched: bool): bool
{
  (((feeBps >= 0) && (feeBps <= maxPlatformFeeBps)) && ((feeBps == 0) || feeAccountMatched))
}

function alwaysFeeBoundedAndAccounted(s: CopyGuardExecState): bool
{
  (((s.platformFeeBps >= 0) && (s.platformFeeBps <= maxPlatformFeeBps)) && (!((s.platformFeeBps > 0)) || s.feeAccountMatched))
}

function alwaysBlockedNeverExecutes(s: CopyGuardExecState): bool
{
  (!(s.verdict.Blocked?) || (!(s.canExecute) && !(s.txBuilt)))
}

function alwaysB2bAuditZeroCoinGecko(s: CopyGuardExecState): bool
{
  (s.b2bAuditCoingeckoCredits == 0)
}

function alwaysCountersNonNegative(s: CopyGuardExecState): bool
{
  (((s.auditCount >= 0) && (s.blockedRefusalCount >= 0)) && (s.simExecutionCount >= 0))
}

function stepMonotonicAuditAndExecCounters(before: CopyGuardExecState, after: CopyGuardExecState): bool
{
  (((after.auditCount >= before.auditCount) && (after.blockedRefusalCount >= before.blockedRefusalCount)) && (after.simExecutionCount >= before.simExecutionCount))
}

function canConfigureExecutionFee(s: CopyGuardExecState, feeBps: int, feeAccountMatched: bool): bool
{
  validPlatformFee(feeBps, feeAccountMatched)
}

function configureExecutionFee(s: CopyGuardExecState, feeBps: int, feeAccountMatched: bool): CopyGuardExecState
{
  s.(platformFeeBps := feeBps, feeAccountMatched := feeAccountMatched)
}

lemma configureExecutionFee_ensures(s: CopyGuardExecState, feeBps: int, feeAccountMatched: bool)
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysFeeBoundedAndAccounted(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysBlockedNeverExecutes(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysB2bAuditZeroCoinGecko(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysCountersNonNegative(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> stepMonotonicAuditAndExecCounters(s, configureExecutionFee(s, feeBps, feeAccountMatched)))
{
}

function canRecordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, cgCreditsUsed: int): bool
{
  (cgCreditsUsed == 0)
}

function recordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, cgCreditsUsed: int): CopyGuardExecState
{
  s.(verdict := verdict, canExecute := (!verdict.Blocked?), txBuilt := false, auditCount := (s.auditCount + 1), b2bAuditCoingeckoCredits := (s.b2bAuditCoingeckoCredits + cgCreditsUsed), blockedRefusalCount := (if verdict.Blocked? then (s.blockedRefusalCount + 1) else s.blockedRefusalCount))
}

lemma recordB2bAudit_ensures(s: CopyGuardExecState, verdict: ExecVerdict, cgCreditsUsed: int)
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, cgCreditsUsed) ==> alwaysFeeBoundedAndAccounted(recordB2bAudit(s, verdict, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, cgCreditsUsed) ==> alwaysBlockedNeverExecutes(recordB2bAudit(s, verdict, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, cgCreditsUsed) ==> alwaysB2bAuditZeroCoinGecko(recordB2bAudit(s, verdict, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, cgCreditsUsed) ==> alwaysCountersNonNegative(recordB2bAudit(s, verdict, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, cgCreditsUsed) ==> stepMonotonicAuditAndExecCounters(s, recordB2bAudit(s, verdict, cgCreditsUsed)))
{
}

function sometimesFeeConfigured(s: CopyGuardExecState): bool
{
  (((s.platformFeeBps > 0) && (s.platformFeeBps <= maxPlatformFeeBps)) && s.feeAccountMatched)
}

function sometimesB2bAuditRecorded(s: CopyGuardExecState): bool
{
  ((s.auditCount >= 1) && (s.b2bAuditCoingeckoCredits == 0))
}

function canPrepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, feeBps: int, feeAccountMatched: bool): bool
{
  ((!verdict.Blocked?) && validPlatformFee(feeBps, feeAccountMatched))
}

function prepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, feeBps: int, feeAccountMatched: bool): CopyGuardExecState
{
  s.(verdict := verdict, lastSide := side, lastSettlement := settlement, platformFeeBps := feeBps, feeAccountMatched := feeAccountMatched, canExecute := true, txBuilt := true, simExecutionCount := (s.simExecutionCount + 1))
}

lemma prepareGatedSwap_ensures(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, feeBps: int, feeAccountMatched: bool)
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched) ==> alwaysFeeBoundedAndAccounted(prepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched) ==> alwaysBlockedNeverExecutes(prepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched) ==> alwaysB2bAuditZeroCoinGecko(prepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched) ==> alwaysCountersNonNegative(prepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched) ==> stepMonotonicAuditAndExecCounters(s, prepareGatedSwap(s, side, settlement, verdict, feeBps, feeAccountMatched)))
{
}

function canRefuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict): bool
{
  verdict.Blocked?
}

function refuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict): CopyGuardExecState
{
  s.(verdict := Blocked, lastSide := side, lastSettlement := settlement, canExecute := false, txBuilt := false, blockedRefusalCount := (s.blockedRefusalCount + 1))
}

lemma refuseBlockedSwap_ensures(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict)
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict) ==> alwaysFeeBoundedAndAccounted(refuseBlockedSwap(s, side, settlement, verdict)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict) ==> alwaysBlockedNeverExecutes(refuseBlockedSwap(s, side, settlement, verdict)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict) ==> alwaysB2bAuditZeroCoinGecko(refuseBlockedSwap(s, side, settlement, verdict)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict) ==> alwaysCountersNonNegative(refuseBlockedSwap(s, side, settlement, verdict)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict) ==> stepMonotonicAuditAndExecCounters(s, refuseBlockedSwap(s, side, settlement, verdict)))
{
}

function sometimesGatedSwapPrepared(s: CopyGuardExecState): bool
{
  ((((!s.verdict.Blocked?) && s.canExecute) && s.txBuilt) && (s.simExecutionCount >= 1))
}

function sometimesBlockedSwapRefused(s: CopyGuardExecState): bool
{
  (((s.verdict.Blocked? && !(s.canExecute)) && !(s.txBuilt)) && (s.blockedRefusalCount >= 1))
}

function sometimesCautionSellSolPrepared(s: CopyGuardExecState): bool
{
  ((((s.verdict.Caution? && s.lastSide.Sell?) && s.lastSettlement.Sol?) && s.txBuilt) && (s.platformFeeBps == 50))
}

function enabled(current: CopyGuardExecState, event: Event): bool
{
  match event {
    case configureExecutionFee(i_event_feeBps, i_event_feeAccountMatched) =>
      canConfigureExecutionFee(current, i_event_feeBps, i_event_feeAccountMatched)
    case recordB2bAudit(i_event_verdict, i_event_cgCreditsUsed) =>
      canRecordB2bAudit(current, i_event_verdict, i_event_cgCreditsUsed)
    case prepareGatedSwap(i_event_side, i_event_settlement, i_event_verdict, i_event_feeBps, i_event_feeAccountMatched) =>
      canPrepareGatedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_feeBps, i_event_feeAccountMatched)
    case refuseBlockedSwap(i_event_side, i_event_settlement, i_event_verdict) =>
      canRefuseBlockedSwap(current, i_event_side, i_event_settlement, i_event_verdict)
  }
}

function step(current: CopyGuardExecState, event: Event): CopyGuardExecState
  requires inv(current)
{
  match event {
    case configureExecutionFee(i_event_feeBps, i_event_feeAccountMatched) =>
      if canConfigureExecutionFee(current, i_event_feeBps, i_event_feeAccountMatched) then
        configureExecutionFee(current, i_event_feeBps, i_event_feeAccountMatched)
      else
        current
    case recordB2bAudit(i_event_verdict, i_event_cgCreditsUsed) =>
      if canRecordB2bAudit(current, i_event_verdict, i_event_cgCreditsUsed) then
        recordB2bAudit(current, i_event_verdict, i_event_cgCreditsUsed)
      else
        current
    case prepareGatedSwap(i_event_side, i_event_settlement, i_event_verdict, i_event_feeBps, i_event_feeAccountMatched) =>
      if canPrepareGatedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_feeBps, i_event_feeAccountMatched) then
        prepareGatedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_feeBps, i_event_feeAccountMatched)
      else
        current
    case refuseBlockedSwap(i_event_side, i_event_settlement, i_event_verdict) =>
      if canRefuseBlockedSwap(current, i_event_side, i_event_settlement, i_event_verdict) then
        refuseBlockedSwap(current, i_event_side, i_event_settlement, i_event_verdict)
      else
        current
  }
}

lemma step_ensures(current: CopyGuardExecState, event: Event)
  requires inv(current)
  ensures inv(step(current, event))
{
  hide *;
  reveal step, inv;
  match event {
    case configureExecutionFee(i_feeBps, i_feeAccountMatched) => configureExecutionFee_ensures(current, i_feeBps, i_feeAccountMatched);
    case recordB2bAudit(i_verdict, i_cgCreditsUsed) => recordB2bAudit_ensures(current, i_verdict, i_cgCreditsUsed);
    case prepareGatedSwap(i_side, i_settlement, i_verdict, i_feeBps, i_feeAccountMatched) => prepareGatedSwap_ensures(current, i_side, i_settlement, i_verdict, i_feeBps, i_feeAccountMatched);
    case refuseBlockedSwap(i_side, i_settlement, i_verdict) => refuseBlockedSwap_ensures(current, i_side, i_settlement, i_verdict);
  }
}

function initialHolds(): CopyGuardExecState
{
  initial
}

lemma initialHolds_ensures()
  ensures inv(initialHolds())
{
}

const maxPlatformFeeBps: int := 100

const maxRoundTripBps: int := 250

const maxTransferFeeBps: int := 125

const initial: CopyGuardExecState := CopyGuardExecState(Safe, Buy, Usdc, 0, false, false, false, 0, 0, 0, 0)
