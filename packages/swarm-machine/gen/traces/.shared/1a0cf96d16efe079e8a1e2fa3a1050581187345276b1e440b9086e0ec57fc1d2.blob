module copyGuardExec { // # SolaSwarm CopyGuard Execution & B2B Audit Machine

// SolaSwarm enforces execution safety and monetization invariants for Solana copy-trade
// routing and B2B pre-trade risk auditing behind four formal guarantees:
// **Bounded & Accounted Platform Execution Fees** capping swap fees at `100` bps
// (`maxPlatformFeeBps`, aligned with the Axiom/GMGN ceiling while targeting `35..50` bps
// commercially) and requiring a verified settlement fee account whenever any non-zero fee
// is charged, **Asymmetric Fail-Closed Execution** ensuring BuyGuard blocks entry on
// `Blocked` verdicts while ExitGuard hard-blocks salvage sells only when a mint is
// physically non-exitable (`sellBlocked == true`), **Zero-CoinGecko-Credit B2B Auditing**
// enforcing that B2B audit calls consume strictly `0` CoinGecko credits, and
// **Monotonic Non-Negative Audit, Refusal, and Simulation Counters**. All fee and
// impact bounds are whole basis points and all counters are whole non-negative integers.

// ## Domain

// ### Execution verdict, trade side, settlement asset, and state records

// A CopyGuard execution monitor tracks the latest safety `verdict` (`Safe`, `Caution`,
// `Unmeasured`, or `Blocked`), whether ExitGuard hard-blocks salvage sells (`sellBlocked`,
// set only when a mint is physically non-exitable via `DefaultAccountState=Frozen`,
// `Paused`, `NonTransferable`, `NoRoute`, or `SimRevert`), the most recently evaluated
// `lastSide` (`Buy` or `Sell`) and `lastSettlement` (`Usdc` or `Sol`), the configured
// `platformFeeBps` and whether the fee destination ATA matches the settlement mint
// (`feeAccountMatched`), execution gating flags (`canExecute` and `txBuilt`), and
// cumulative counters for B2B audits (`auditCount`), CoinGecko credits spent by B2B audits
// (`b2bAuditCoingeckoCredits`), blocked swap refusals (`blockedRefusalCount`), and
// simulated gated executions (`simExecutionCount`).

// ```quint
type ExecVerdict =
  | Safe
  | Caution
  | Unmeasured
  | Blocked

type TradeSide =
  | Buy
  | Sell

type SettlementAsset =
  | Usdc
  | Sol

type CopyGuardExecState = {
  verdict: ExecVerdict,
  sellBlocked: bool,
  lastSide: TradeSide,
  lastSettlement: SettlementAsset,
  platformFeeBps: int,
  feeAccountMatched: bool,
  canExecute: bool,
  txBuilt: bool,
  auditCount: int,
  b2bAuditCoingeckoCredits: int,
  blockedRefusalCount: int,
  simExecutionCount: int,
}
// ```

// ### Execution fee and liquidity risk constants

// Platform execution fees are hard-capped at `100` bps (`maxPlatformFeeBps`, with
// commercial presets targeting `35..50` bps). CopyGuard liquidity and Token-2022 risk
// thresholds cap executable round-trip impact at `250` bps (`maxRoundTripBps`) and
// acceptable Token-2022 transfer fees at `125` bps (`maxTransferFeeBps`).

// ```quint
pure val maxPlatformFeeBps = 100
pure val maxRoundTripBps = 250
pure val maxTransferFeeBps = 125
// ```

// ### Fee configuration validation predicate

// `validPlatformFee` accepts only non-negative platform fees within `0..maxPlatformFeeBps`
// and requires `feeAccountMatched` whenever `feeBps` is strictly positive.

// ```quint
pure def validPlatformFee(feeBps: int, feeAccountMatched: bool): bool =
  feeBps >= 0 and
  feeBps <= maxPlatformFeeBps and
  (feeBps == 0 or feeAccountMatched)
// ```

// ### Inductive safety invariants

// Every reachable state keeps `platformFeeBps` within `0..maxPlatformFeeBps` with a
// matched fee account whenever `platformFeeBps > 0`, guarantees that a `Buy` under a
// `Blocked` verdict never leaves `canExecute` or `txBuilt` enabled, guarantees that a
// `Sell` under `sellBlocked == true` never leaves `canExecute` or `txBuilt` enabled,
// ensures `sellBlocked` implies `verdict == Blocked`, keeps `b2bAuditCoingeckoCredits`
// strictly equal to `0`, and keeps `auditCount`, `blockedRefusalCount`, and
// `simExecutionCount` non-negative.

// ```quint
pure def alwaysFeeBoundedAndAccounted(s: CopyGuardExecState): bool =
  s.platformFeeBps >= 0 and
  s.platformFeeBps <= maxPlatformFeeBps and
  (s.platformFeeBps > 0 implies s.feeAccountMatched)

pure def alwaysBuyBlockedNeverExecutes(s: CopyGuardExecState): bool =
  (s.lastSide == Buy and s.verdict == Blocked) implies (not(s.canExecute) and not(s.txBuilt))

pure def alwaysHardSellBlockedNeverExecutes(s: CopyGuardExecState): bool =
  (s.lastSide == Sell and s.sellBlocked) implies (not(s.canExecute) and not(s.txBuilt))

pure def alwaysSellBlockedImpliesBlocked(s: CopyGuardExecState): bool =
  s.sellBlocked implies s.verdict == Blocked

pure def alwaysB2bAuditZeroCoinGecko(s: CopyGuardExecState): bool =
  s.b2bAuditCoingeckoCredits == 0

pure def alwaysCountersNonNegative(s: CopyGuardExecState): bool =
  s.auditCount >= 0 and
  s.blockedRefusalCount >= 0 and
  s.simExecutionCount >= 0
// ```

// ### Monotonic counter and justified-refusal step laws

// Across every transition, `auditCount`, `blockedRefusalCount`, and `simExecutionCount`
// are monotonically non-decreasing, and `blockedRefusalCount` only increases when a B2B
// audit records a `Blocked` verdict, BuyGuard refuses a `Blocked` `Buy`, or ExitGuard
// refuses a hard-blocked (`sellBlocked == true`) `Sell` (never on an executable `Buy` or
// a salvageable `Sell`).

// ```quint
pure def stepMonotonicAuditAndExecCounters(
  before: CopyGuardExecState,
  after: CopyGuardExecState,
): bool =
  after.auditCount >= before.auditCount and
  after.blockedRefusalCount >= before.blockedRefusalCount and
  after.simExecutionCount >= before.simExecutionCount

pure def stepRefusalOnlyWhenBlocked(
  before: CopyGuardExecState,
  after: CopyGuardExecState,
): bool =
  (after.blockedRefusalCount > before.blockedRefusalCount) implies (
    (after.auditCount > before.auditCount and after.verdict == Blocked) or
    (after.lastSide == Buy and after.verdict == Blocked) or
    (after.lastSide == Sell and after.sellBlocked)
  )
// ```

// ## Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing

// > As an operator configuring CopyGuard execution fees and serving B2B pre-trade risk
// > audits, I want platform fees bounded at `0..100` bps with verified fee-account
// > matching and every B2B audit guaranteed to spend strictly `0` CoinGecko credits.

// ### CopyGuard execution starts Safe with zero fee, no built transaction, and zero counters

// ```quint
pure val initial: CopyGuardExecState = {
  verdict: Safe,
  sellBlocked: false,
  lastSide: Buy,
  lastSettlement: Usdc,
  platformFeeBps: 0,
  feeAccountMatched: false,
  canExecute: false,
  txBuilt: false,
  auditCount: 0,
  b2bAuditCoingeckoCredits: 0,
  blockedRefusalCount: 0,
  simExecutionCount: 0,
}
// ```

// ### Configuring execution fees enforces the 0..100 bps cap and fee account match

// ```quint
pure def canConfigureExecutionFee(
  s: CopyGuardExecState,
  feeBps: int,
  feeAccountMatched: bool,
): bool =
  validPlatformFee(feeBps, feeAccountMatched)

pure def configureExecutionFee(
  s: CopyGuardExecState,
  feeBps: int,
  feeAccountMatched: bool,
): CopyGuardExecState = {
  ...s,
  platformFeeBps: feeBps,
  feeAccountMatched: feeAccountMatched,
}
// ```

// ### Recording a B2B audit requires zero CoinGecko credits and updates verdict and counters

// ```quint
pure def canRecordB2bAudit(
  s: CopyGuardExecState,
  verdict: ExecVerdict,
  sellBlocked: bool,
  cgCreditsUsed: int,
): bool =
  cgCreditsUsed == 0 and
  (sellBlocked implies verdict == Blocked)

pure def recordB2bAudit(
  s: CopyGuardExecState,
  verdict: ExecVerdict,
  sellBlocked: bool,
  cgCreditsUsed: int,
): CopyGuardExecState = {
  ...s,
  verdict: verdict,
  sellBlocked: sellBlocked,
  canExecute: verdict != Blocked,
  txBuilt: false,
  auditCount: s.auditCount + 1,
  b2bAuditCoingeckoCredits: s.b2bAuditCoingeckoCredits + cgCreditsUsed,
  blockedRefusalCount: if (verdict == Blocked) s.blockedRefusalCount + 1 else s.blockedRefusalCount,
}
// ```

// ### Configured commercial fees and zero-credit B2B audits are both reachable

// ```quint
pure def sometimesFeeConfigured(s: CopyGuardExecState): bool =
  s.platformFeeBps > 0 and
  s.platformFeeBps <= maxPlatformFeeBps and
  s.feeAccountMatched

pure def sometimesB2bAuditRecorded(s: CopyGuardExecState): bool =
  s.auditCount >= 1 and
  s.b2bAuditCoingeckoCredits == 0
// ```

// ## Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal

// > As a copy-trader routing swaps through CopyGuard, I want non-`Blocked` buys and
// > salvageable (`not(sellBlocked)`) sells with valid platform fees to prepare executable
// > transactions while `Blocked` buys and hard-blocked (`sellBlocked == true`) sells fail
// > closed with no transaction built and an incremented refusal counter.

// ### Preparing a gated swap enforces BuyGuard on buys, ExitGuard on sells, and valid bounded fee

// ```quint
pure def canPrepareGatedSwap(
  s: CopyGuardExecState,
  side: TradeSide,
  settlement: SettlementAsset,
  verdict: ExecVerdict,
  sellBlocked: bool,
  feeBps: int,
  feeAccountMatched: bool,
): bool =
  ((side == Buy and verdict != Blocked) or (side == Sell and not(sellBlocked))) and
  validPlatformFee(feeBps, feeAccountMatched) and
  (sellBlocked implies verdict == Blocked)

pure def prepareGatedSwap(
  s: CopyGuardExecState,
  side: TradeSide,
  settlement: SettlementAsset,
  verdict: ExecVerdict,
  sellBlocked: bool,
  feeBps: int,
  feeAccountMatched: bool,
): CopyGuardExecState = {
  ...s,
  verdict: verdict,
  sellBlocked: sellBlocked,
  lastSide: side,
  lastSettlement: settlement,
  platformFeeBps: feeBps,
  feeAccountMatched: feeAccountMatched,
  canExecute: true,
  txBuilt: true,
  simExecutionCount: s.simExecutionCount + 1,
}
// ```

// ### Refusing a blocked swap enforces BuyGuard or ExitGuard refusal, disables execution, and increments refusals

// ```quint
pure def canRefuseBlockedSwap(
  s: CopyGuardExecState,
  side: TradeSide,
  settlement: SettlementAsset,
  verdict: ExecVerdict,
  sellBlocked: bool,
): bool =
  ((side == Buy and verdict == Blocked) or (side == Sell and sellBlocked)) and
  (sellBlocked implies verdict == Blocked)

pure def refuseBlockedSwap(
  s: CopyGuardExecState,
  side: TradeSide,
  settlement: SettlementAsset,
  verdict: ExecVerdict,
  sellBlocked: bool,
): CopyGuardExecState = {
  ...s,
  verdict: verdict,
  sellBlocked: sellBlocked,
  lastSide: side,
  lastSettlement: settlement,
  canExecute: false,
  txBuilt: false,
  blockedRefusalCount: s.blockedRefusalCount + 1,
}
// ```

// ### Prepared gated swaps, blocked refusals, Caution SOL sells, and salvage sells are reachable

// ```quint
pure def sometimesGatedSwapPrepared(s: CopyGuardExecState): bool =
  s.verdict != Blocked and
  s.canExecute and
  s.txBuilt and
  s.simExecutionCount >= 1

pure def sometimesBlockedSwapRefused(s: CopyGuardExecState): bool =
  s.verdict == Blocked and
  not(s.canExecute) and
  not(s.txBuilt) and
  s.blockedRefusalCount >= 1

pure def sometimesCautionSellSolPrepared(s: CopyGuardExecState): bool =
  s.verdict == Caution and
  s.lastSide == Sell and
  s.lastSettlement == Sol and
  s.txBuilt and
  s.platformFeeBps == 50

pure def sometimesSalvageSellOnBuyBlockedPrepared(s: CopyGuardExecState): bool =
  s.lastSide == Sell and
  s.verdict == Blocked and
  not(s.sellBlocked) and
  s.canExecute and
  s.txBuilt
// ```

// ## Domain: Simulation Bounds and Witnesses

// ### Simulator parameter domains and deterministic reachability witnesses

// Simulation domains live only in `<param>Values` and deterministic `eval_witness_*`
// paths, covering valid and out-of-range platform fees, matched and unmatched fee
// accounts, zero and non-zero CoinGecko credit inputs, hard sell-block flags, and all
// verdict, side, and settlement combinations so every guard branch passes in some state
// and refuses in another.

// ```quint
pure val feeBpsValues = Set(-1, 0, 35, 40, 50, 100, 101)
pure val feeAccountMatchedValues = Set(false, true)
pure val verdictValues = Set(Safe, Caution, Unmeasured, Blocked)
pure val sellBlockedValues = Set(false, true)
pure val cgCreditsUsedValues = Set(-1, 0, 1, 5)
pure val sideValues = Set(Buy, Sell)
pure val settlementValues = Set(Usdc, Sol)

                                                
                                      
                                      
 

                                                   
                                     
                                        
 

                                                    
                                      
                                                         
 

                                                     
                                        
                                                   
 

                                                         
                                        
                                                            
 

                                                                  
                                        
                                                            
 
// ```

}
