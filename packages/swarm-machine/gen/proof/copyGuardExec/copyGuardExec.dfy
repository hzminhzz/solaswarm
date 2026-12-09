// Generated directly from spec/copyGuardExec/index.md by vibestack/gen/dafny.ts

datatype ExecVerdict = Safe | Caution | Unmeasured | Blocked

datatype TradeSide = Buy | Sell

datatype SettlementAsset = Usdc | Sol

datatype CopyGuardExecState = CopyGuardExecState(verdict: ExecVerdict, sellBlocked: bool, lastSide: TradeSide, lastSettlement: SettlementAsset, platformFeeBps: int, feeAccountMatched: bool, canExecute: bool, txBuilt: bool, auditCount: int, b2bAuditCoingeckoCredits: int, blockedRefusalCount: int, simExecutionCount: int)

datatype Event = configureExecutionFee(feeBps: int, feeAccountMatched: bool) | recordB2bAudit(verdict: ExecVerdict, sellBlocked: bool, cgCreditsUsed: int) | prepareGatedSwap(side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool, feeBps: int, feeAccountMatched: bool) | refuseBlockedSwap(side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool)

function inv(current: CopyGuardExecState): bool
{
  (((((alwaysFeeBoundedAndAccounted(current) && alwaysBuyBlockedNeverExecutes(current)) && alwaysHardSellBlockedNeverExecutes(current)) && alwaysSellBlockedImpliesBlocked(current)) && alwaysB2bAuditZeroCoinGecko(current)) && alwaysCountersNonNegative(current))
}

function validPlatformFee(feeBps: int, feeAccountMatched: bool): bool
{
  (((feeBps >= 0) && (feeBps <= maxPlatformFeeBps)) && ((feeBps == 0) || feeAccountMatched))
}

function alwaysFeeBoundedAndAccounted(s: CopyGuardExecState): bool
{
  (((s.platformFeeBps >= 0) && (s.platformFeeBps <= maxPlatformFeeBps)) && (!((s.platformFeeBps > 0)) || s.feeAccountMatched))
}

function alwaysBuyBlockedNeverExecutes(s: CopyGuardExecState): bool
{
  (!((s.lastSide.Buy? && s.verdict.Blocked?)) || (!(s.canExecute) && !(s.txBuilt)))
}

function alwaysHardSellBlockedNeverExecutes(s: CopyGuardExecState): bool
{
  (!((s.lastSide.Sell? && s.sellBlocked)) || (!(s.canExecute) && !(s.txBuilt)))
}

function alwaysSellBlockedImpliesBlocked(s: CopyGuardExecState): bool
{
  (!(s.sellBlocked) || s.verdict.Blocked?)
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

function stepRefusalOnlyWhenBlocked(before: CopyGuardExecState, after: CopyGuardExecState): bool
{
  (!((after.blockedRefusalCount > before.blockedRefusalCount)) || ((((after.auditCount > before.auditCount) && after.verdict.Blocked?) || (after.lastSide.Buy? && after.verdict.Blocked?)) || (after.lastSide.Sell? && after.sellBlocked)))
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
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysBuyBlockedNeverExecutes(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysHardSellBlockedNeverExecutes(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysSellBlockedImpliesBlocked(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysB2bAuditZeroCoinGecko(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> alwaysCountersNonNegative(configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> stepMonotonicAuditAndExecCounters(s, configureExecutionFee(s, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canConfigureExecutionFee(s, feeBps, feeAccountMatched) ==> stepRefusalOnlyWhenBlocked(s, configureExecutionFee(s, feeBps, feeAccountMatched)))
{
}

function canRecordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: bool, cgCreditsUsed: int): bool
{
  ((cgCreditsUsed == 0) && (!sellBlocked || verdict.Blocked?))
}

function recordB2bAudit(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: bool, cgCreditsUsed: int): CopyGuardExecState
{
  s.(verdict := verdict, sellBlocked := sellBlocked, canExecute := (!verdict.Blocked?), txBuilt := false, auditCount := (s.auditCount + 1), b2bAuditCoingeckoCredits := (s.b2bAuditCoingeckoCredits + cgCreditsUsed), blockedRefusalCount := (if verdict.Blocked? then (s.blockedRefusalCount + 1) else s.blockedRefusalCount))
}

lemma recordB2bAudit_ensures(s: CopyGuardExecState, verdict: ExecVerdict, sellBlocked: bool, cgCreditsUsed: int)
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> alwaysFeeBoundedAndAccounted(recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> alwaysBuyBlockedNeverExecutes(recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> alwaysHardSellBlockedNeverExecutes(recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> alwaysSellBlockedImpliesBlocked(recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> alwaysB2bAuditZeroCoinGecko(recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> alwaysCountersNonNegative(recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> stepMonotonicAuditAndExecCounters(s, recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
  ensures (inv(s) ==> canRecordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed) ==> stepRefusalOnlyWhenBlocked(s, recordB2bAudit(s, verdict, sellBlocked, cgCreditsUsed)))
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

function canPrepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool, feeBps: int, feeAccountMatched: bool): bool
{
  ((((side.Buy? && (!verdict.Blocked?)) || (side.Sell? && !sellBlocked)) && validPlatformFee(feeBps, feeAccountMatched)) && (!sellBlocked || verdict.Blocked?))
}

function prepareGatedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool, feeBps: int, feeAccountMatched: bool): CopyGuardExecState
{
  s.(verdict := verdict, sellBlocked := sellBlocked, lastSide := side, lastSettlement := settlement, platformFeeBps := feeBps, feeAccountMatched := feeAccountMatched, canExecute := true, txBuilt := true, simExecutionCount := (s.simExecutionCount + 1))
}

lemma prepareGatedSwap_ensures(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool, feeBps: int, feeAccountMatched: bool)
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> alwaysFeeBoundedAndAccounted(prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> alwaysBuyBlockedNeverExecutes(prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> alwaysHardSellBlockedNeverExecutes(prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> alwaysSellBlockedImpliesBlocked(prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> alwaysB2bAuditZeroCoinGecko(prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> alwaysCountersNonNegative(prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> stepMonotonicAuditAndExecCounters(s, prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
  ensures (inv(s) ==> canPrepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched) ==> stepRefusalOnlyWhenBlocked(s, prepareGatedSwap(s, side, settlement, verdict, sellBlocked, feeBps, feeAccountMatched)))
{
}

function canRefuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool): bool
{
  (((side.Buy? && verdict.Blocked?) || (side.Sell? && sellBlocked)) && (!sellBlocked || verdict.Blocked?))
}

function refuseBlockedSwap(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool): CopyGuardExecState
{
  s.(verdict := verdict, sellBlocked := sellBlocked, lastSide := side, lastSettlement := settlement, canExecute := false, txBuilt := false, blockedRefusalCount := (s.blockedRefusalCount + 1))
}

lemma refuseBlockedSwap_ensures(s: CopyGuardExecState, side: TradeSide, settlement: SettlementAsset, verdict: ExecVerdict, sellBlocked: bool)
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> alwaysFeeBoundedAndAccounted(refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> alwaysBuyBlockedNeverExecutes(refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> alwaysHardSellBlockedNeverExecutes(refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> alwaysSellBlockedImpliesBlocked(refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> alwaysB2bAuditZeroCoinGecko(refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> alwaysCountersNonNegative(refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> stepMonotonicAuditAndExecCounters(s, refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
  ensures (inv(s) ==> canRefuseBlockedSwap(s, side, settlement, verdict, sellBlocked) ==> stepRefusalOnlyWhenBlocked(s, refuseBlockedSwap(s, side, settlement, verdict, sellBlocked)))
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

function sometimesSalvageSellOnBuyBlockedPrepared(s: CopyGuardExecState): bool
{
  ((((s.lastSide.Sell? && s.verdict.Blocked?) && !(s.sellBlocked)) && s.canExecute) && s.txBuilt)
}

function enabled(current: CopyGuardExecState, event: Event): bool
{
  match event {
    case configureExecutionFee(i_event_feeBps, i_event_feeAccountMatched) =>
      canConfigureExecutionFee(current, i_event_feeBps, i_event_feeAccountMatched)
    case recordB2bAudit(i_event_verdict, i_event_sellBlocked, i_event_cgCreditsUsed) =>
      canRecordB2bAudit(current, i_event_verdict, i_event_sellBlocked, i_event_cgCreditsUsed)
    case prepareGatedSwap(i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked, i_event_feeBps, i_event_feeAccountMatched) =>
      canPrepareGatedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked, i_event_feeBps, i_event_feeAccountMatched)
    case refuseBlockedSwap(i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked) =>
      canRefuseBlockedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked)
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
    case recordB2bAudit(i_event_verdict, i_event_sellBlocked, i_event_cgCreditsUsed) =>
      if canRecordB2bAudit(current, i_event_verdict, i_event_sellBlocked, i_event_cgCreditsUsed) then
        recordB2bAudit(current, i_event_verdict, i_event_sellBlocked, i_event_cgCreditsUsed)
      else
        current
    case prepareGatedSwap(i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked, i_event_feeBps, i_event_feeAccountMatched) =>
      if canPrepareGatedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked, i_event_feeBps, i_event_feeAccountMatched) then
        prepareGatedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked, i_event_feeBps, i_event_feeAccountMatched)
      else
        current
    case refuseBlockedSwap(i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked) =>
      if canRefuseBlockedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked) then
        refuseBlockedSwap(current, i_event_side, i_event_settlement, i_event_verdict, i_event_sellBlocked)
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
    case recordB2bAudit(i_verdict, i_sellBlocked, i_cgCreditsUsed) => recordB2bAudit_ensures(current, i_verdict, i_sellBlocked, i_cgCreditsUsed);
    case prepareGatedSwap(i_side, i_settlement, i_verdict, i_sellBlocked, i_feeBps, i_feeAccountMatched) => prepareGatedSwap_ensures(current, i_side, i_settlement, i_verdict, i_sellBlocked, i_feeBps, i_feeAccountMatched);
    case refuseBlockedSwap(i_side, i_settlement, i_verdict, i_sellBlocked) => refuseBlockedSwap_ensures(current, i_side, i_settlement, i_verdict, i_sellBlocked);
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

const initial: CopyGuardExecState := CopyGuardExecState(Safe, false, Buy, Usdc, 0, false, false, false, 0, 0, 0, 0)
