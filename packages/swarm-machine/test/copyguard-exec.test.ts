import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import {
  canExecuteVerdict,
  copyGuardExecInv,
  CopyGuardExecStore,
  isValidCopyGuardFee,
  maxPlatformFeeBps,
  maxRoundTripBps,
  maxTransferFeeBps,
} from "../src/index.ts";

// spec/copyGuardExec/index.md, "Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing"
describe("Story: Execution Fee Configuration and Zero-CoinGecko B2B Risk Auditing", () => {
  it("enforces bounded platform fees with fee account matching and strictly zero-CoinGecko-credit B2B audits", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CopyGuardExecStore;
      const start = yield* store.get("exec-monitor");
      expect(start.verdict).toBe("Safe");
      expect(start.sellBlocked).toBe(false);
      expect(start.lastSide).toBe("Buy");
      expect(start.lastSettlement).toBe("Usdc");
      expect(start.platformFeeBps).toBe(0);
      expect(start.feeAccountMatched).toBe(false);
      expect(start.canExecute).toBe(false);
      expect(start.txBuilt).toBe(false);
      expect(start.auditCount).toBe(0);
      expect(start.b2bAuditCoingeckoCredits).toBe(0);
      expect(start.blockedRefusalCount).toBe(0);
      expect(start.simExecutionCount).toBe(0);
      expect(copyGuardExecInv(start)).toBe(true);

      // Reject non-zero fee without matched fee account
      const unmatchedFee = yield* Effect.exit(
        store.send("exec-monitor", {
          type: "configureExecutionFee",
          feeBps: 40,
          feeAccountMatched: false,
        }),
      );
      expect(Exit.isFailure(unmatchedFee)).toBe(true);

      // Reject fee above 100 bps cap or negative
      const overCapFee = yield* Effect.exit(
        store.send("exec-monitor", {
          type: "configureExecutionFee",
          feeBps: maxPlatformFeeBps + 1,
          feeAccountMatched: true,
        }),
      );
      expect(Exit.isFailure(overCapFee)).toBe(true);

      const negativeFee = yield* Effect.exit(
        store.send("exec-monitor", {
          type: "configureExecutionFee",
          feeBps: -1,
          feeAccountMatched: true,
        }),
      );
      expect(Exit.isFailure(negativeFee)).toBe(true);

      // Accept commercial 40 bps fee with matched settlement ATA
      const configured = yield* store.send("exec-monitor", {
        type: "configureExecutionFee",
        feeBps: 40,
        feeAccountMatched: true,
      });
      expect(configured.platformFeeBps).toBe(40);
      expect(configured.feeAccountMatched).toBe(true);
      expect(copyGuardExecInv(configured)).toBe(true);

      // Reject any B2B audit attempting to spend CoinGecko credits
      const nonZeroCgAudit = yield* Effect.exit(
        store.send("exec-monitor", {
          type: "recordB2bAudit",
          verdict: "Safe",
          sellBlocked: false,
          cgCreditsUsed: 1,
        }),
      );
      expect(Exit.isFailure(nonZeroCgAudit)).toBe(true);

      // Reject inconsistent audit where sellBlocked=true without verdict=Blocked
      const inconsistentSellBlockedAudit = yield* Effect.exit(
        store.send("exec-monitor", {
          type: "recordB2bAudit",
          verdict: "Safe",
          sellBlocked: true,
          cgCreditsUsed: 0,
        }),
      );
      expect(Exit.isFailure(inconsistentSellBlockedAudit)).toBe(true);

      // Accept zero-CoinGecko-credit Safe, Unmeasured, and Blocked audits
      const safeAudit = yield* store.send("exec-monitor", {
        type: "recordB2bAudit",
        verdict: "Safe",
        sellBlocked: false,
        cgCreditsUsed: 0,
      });
      expect(safeAudit.verdict).toBe("Safe");
      expect(safeAudit.sellBlocked).toBe(false);
      expect(safeAudit.canExecute).toBe(true);
      expect(safeAudit.txBuilt).toBe(false);
      expect(safeAudit.auditCount).toBe(1);
      expect(safeAudit.b2bAuditCoingeckoCredits).toBe(0);
      expect(safeAudit.blockedRefusalCount).toBe(0);

      const unmeasuredAudit = yield* store.send("exec-monitor", {
        type: "recordB2bAudit",
        verdict: "Unmeasured",
        sellBlocked: false,
        cgCreditsUsed: 0,
      });
      expect(unmeasuredAudit.verdict).toBe("Unmeasured");
      expect(unmeasuredAudit.sellBlocked).toBe(false);
      expect(unmeasuredAudit.canExecute).toBe(true);
      expect(unmeasuredAudit.txBuilt).toBe(false);
      expect(unmeasuredAudit.auditCount).toBe(2);
      expect(unmeasuredAudit.b2bAuditCoingeckoCredits).toBe(0);
      expect(unmeasuredAudit.blockedRefusalCount).toBe(0);

      const blockedAudit = yield* store.send("exec-monitor", {
        type: "recordB2bAudit",
        verdict: "Blocked",
        sellBlocked: false,
        cgCreditsUsed: 0,
      });
      expect(blockedAudit.verdict).toBe("Blocked");
      expect(blockedAudit.sellBlocked).toBe(false);
      expect(blockedAudit.canExecute).toBe(false);
      expect(blockedAudit.txBuilt).toBe(false);
      expect(blockedAudit.auditCount).toBe(3);
      expect(blockedAudit.b2bAuditCoingeckoCredits).toBe(0);
      expect(blockedAudit.blockedRefusalCount).toBe(1);

      const hardSellBlockedAudit = yield* store.send("exec-monitor", {
        type: "recordB2bAudit",
        verdict: "Blocked",
        sellBlocked: true,
        cgCreditsUsed: 0,
      });
      expect(hardSellBlockedAudit.verdict).toBe("Blocked");
      expect(hardSellBlockedAudit.sellBlocked).toBe(true);
      expect(hardSellBlockedAudit.canExecute).toBe(false);
      expect(hardSellBlockedAudit.txBuilt).toBe(false);
      expect(hardSellBlockedAudit.auditCount).toBe(4);
      expect(hardSellBlockedAudit.blockedRefusalCount).toBe(2);
      expect(copyGuardExecInv(hardSellBlockedAudit)).toBe(true);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CopyGuardExecStore.layer)));
  });

  it("matches isValidCopyGuardFee, canExecuteVerdict, and formal risk threshold constants", () => {
    expect(maxPlatformFeeBps).toBe(100);
    expect(maxRoundTripBps).toBe(250);
    expect(maxTransferFeeBps).toBe(125);

    expect(isValidCopyGuardFee(0, false)).toBe(true);
    expect(isValidCopyGuardFee(0, true)).toBe(true);
    expect(isValidCopyGuardFee(35, true)).toBe(true);
    expect(isValidCopyGuardFee(50, true)).toBe(true);
    expect(isValidCopyGuardFee(100, true)).toBe(true);
    expect(isValidCopyGuardFee(35, false)).toBe(false);
    expect(isValidCopyGuardFee(101, true)).toBe(false);
    expect(isValidCopyGuardFee(-1, true)).toBe(false);
    expect(isValidCopyGuardFee(40.5, true)).toBe(false);

    expect(canExecuteVerdict("Safe")).toBe(true);
    expect(canExecuteVerdict("Caution")).toBe(true);
    expect(canExecuteVerdict("Unmeasured")).toBe(true);
    expect(canExecuteVerdict("Blocked")).toBe(false);

    expect(canExecuteVerdict("Safe", "Buy", false)).toBe(true);
    expect(canExecuteVerdict("Unmeasured", "Buy", false)).toBe(true);
    expect(canExecuteVerdict("Blocked", "Buy", false)).toBe(false);
    expect(canExecuteVerdict("Blocked", "Buy", true)).toBe(false);

    // Salvage sell on buy-blocked mint succeeds when sellBlocked is false/omitted, fails when true
    expect(canExecuteVerdict("Blocked", "Sell", false)).toBe(true);
    expect(canExecuteVerdict("Blocked", "Sell")).toBe(true);
    expect(canExecuteVerdict("Blocked", "Sell", true)).toBe(false);
    expect(canExecuteVerdict("Unmeasured", "Sell", false)).toBe(true);
    expect(canExecuteVerdict("Safe", "Sell", true)).toBe(false);
  });
});

// spec/copyGuardExec/index.md, "Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal"
describe("Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal", () => {
  it("prepares Safe/Caution/Unmeasured buys and salvage sells, refuses Blocked buys and hard-blocked sells fail-closed, and preserves monotonic counters", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CopyGuardExecStore;

      // Reject preparing a Blocked Buy even with valid fee and sellBlocked=false
      const blockedBuyPrepare = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "prepareGatedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Blocked",
          sellBlocked: false,
          feeBps: 50,
          feeAccountMatched: true,
        }),
      );
      expect(Exit.isFailure(blockedBuyPrepare)).toBe(true);

      // Reject preparing a hard-blocked Sell (sellBlocked=true)
      const hardBlockedSellPrepare = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "prepareGatedSwap",
          side: "Sell",
          settlement: "Sol",
          verdict: "Blocked",
          sellBlocked: true,
          feeBps: 50,
          feeAccountMatched: true,
        }),
      );
      expect(Exit.isFailure(hardBlockedSellPrepare)).toBe(true);

      // Reject preparing a Safe swap with unmatched fee account
      const unmatchedPrepare = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "prepareGatedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Safe",
          sellBlocked: false,
          feeBps: 50,
          feeAccountMatched: false,
        }),
      );
      expect(Exit.isFailure(unmatchedPrepare)).toBe(true);

      // Reject inconsistent sellBlocked=true on non-Blocked verdict
      const inconsistentPrepare = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "prepareGatedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Safe",
          sellBlocked: true,
          feeBps: 40,
          feeAccountMatched: true,
        }),
      );
      expect(Exit.isFailure(inconsistentPrepare)).toBe(true);

      // Prepare a Safe USDC buy at 40 bps
      const preparedBuy = yield* store.send("swap-monitor", {
        type: "prepareGatedSwap",
        side: "Buy",
        settlement: "Usdc",
        verdict: "Safe",
        sellBlocked: false,
        feeBps: 40,
        feeAccountMatched: true,
      });
      expect(preparedBuy.verdict).toBe("Safe");
      expect(preparedBuy.sellBlocked).toBe(false);
      expect(preparedBuy.lastSide).toBe("Buy");
      expect(preparedBuy.lastSettlement).toBe("Usdc");
      expect(preparedBuy.platformFeeBps).toBe(40);
      expect(preparedBuy.feeAccountMatched).toBe(true);
      expect(preparedBuy.canExecute).toBe(true);
      expect(preparedBuy.txBuilt).toBe(true);
      expect(preparedBuy.simExecutionCount).toBe(1);

      // Prepare an Unmeasured USDC buy at 35 bps
      const preparedUnmeasuredBuy = yield* store.send("swap-monitor", {
        type: "prepareGatedSwap",
        side: "Buy",
        settlement: "Usdc",
        verdict: "Unmeasured",
        sellBlocked: false,
        feeBps: 35,
        feeAccountMatched: true,
      });
      expect(preparedUnmeasuredBuy.verdict).toBe("Unmeasured");
      expect(preparedUnmeasuredBuy.canExecute).toBe(true);
      expect(preparedUnmeasuredBuy.txBuilt).toBe(true);
      expect(preparedUnmeasuredBuy.simExecutionCount).toBe(2);

      // Prepare a Caution SOL sell at 50 bps
      const preparedSell = yield* store.send("swap-monitor", {
        type: "prepareGatedSwap",
        side: "Sell",
        settlement: "Sol",
        verdict: "Caution",
        sellBlocked: false,
        feeBps: 50,
        feeAccountMatched: true,
      });
      expect(preparedSell.verdict).toBe("Caution");
      expect(preparedSell.lastSide).toBe("Sell");
      expect(preparedSell.lastSettlement).toBe("Sol");
      expect(preparedSell.platformFeeBps).toBe(50);
      expect(preparedSell.canExecute).toBe(true);
      expect(preparedSell.txBuilt).toBe(true);
      expect(preparedSell.simExecutionCount).toBe(3);

      // Salvage sell on buy-blocked mint (verdict=Blocked, sellBlocked=false) MUST succeed
      const salvageSell = yield* store.send("swap-monitor", {
        type: "prepareGatedSwap",
        side: "Sell",
        settlement: "Sol",
        verdict: "Blocked",
        sellBlocked: false,
        feeBps: 50,
        feeAccountMatched: true,
      });
      expect(salvageSell.verdict).toBe("Blocked");
      expect(salvageSell.sellBlocked).toBe(false);
      expect(salvageSell.lastSide).toBe("Sell");
      expect(salvageSell.lastSettlement).toBe("Sol");
      expect(salvageSell.canExecute).toBe(true);
      expect(salvageSell.txBuilt).toBe(true);
      expect(salvageSell.simExecutionCount).toBe(4);
      expect(copyGuardExecInv(salvageSell)).toBe(true);

      // Reject refuseBlockedSwap when Buy verdict is not Blocked
      const nonBlockedBuyRefusal = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "refuseBlockedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Safe",
          sellBlocked: false,
        }),
      );
      expect(Exit.isFailure(nonBlockedBuyRefusal)).toBe(true);

      // Reject refuseBlockedSwap on salvageable Sell (verdict=Blocked, sellBlocked=false)
      const salvageSellRefusal = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "refuseBlockedSwap",
          side: "Sell",
          settlement: "Sol",
          verdict: "Blocked",
          sellBlocked: false,
        }),
      );
      expect(Exit.isFailure(salvageSellRefusal)).toBe(true);

      // Reject refuseBlockedSwap on Unmeasured Buy or inconsistent Sell(Safe, sellBlocked=true)
      const unmeasuredBuyRefusal = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "refuseBlockedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Unmeasured",
          sellBlocked: false,
        }),
      );
      expect(Exit.isFailure(unmeasuredBuyRefusal)).toBe(true);

      const inconsistentSellRefusal = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "refuseBlockedSwap",
          side: "Sell",
          settlement: "Sol",
          verdict: "Safe",
          sellBlocked: true,
        }),
      );
      expect(Exit.isFailure(inconsistentSellRefusal)).toBe(true);

      // Refuse a Blocked Buy: clears canExecute and txBuilt, increments blockedRefusalCount
      const refusedBuy = yield* store.send("swap-monitor", {
        type: "refuseBlockedSwap",
        side: "Buy",
        settlement: "Sol",
        verdict: "Blocked",
        sellBlocked: false,
      });
      expect(refusedBuy.verdict).toBe("Blocked");
      expect(refusedBuy.sellBlocked).toBe(false);
      expect(refusedBuy.lastSide).toBe("Buy");
      expect(refusedBuy.lastSettlement).toBe("Sol");
      expect(refusedBuy.canExecute).toBe(false);
      expect(refusedBuy.txBuilt).toBe(false);
      expect(refusedBuy.blockedRefusalCount).toBe(1);
      expect(refusedBuy.simExecutionCount).toBe(4);
      expect(copyGuardExecInv(refusedBuy)).toBe(true);

      // Refuse a hard-blocked Sell (sellBlocked=true): clears canExecute and txBuilt, increments blockedRefusalCount
      const refusedHardSell = yield* store.send("swap-monitor", {
        type: "refuseBlockedSwap",
        side: "Sell",
        settlement: "Sol",
        verdict: "Blocked",
        sellBlocked: true,
      });
      expect(refusedHardSell.verdict).toBe("Blocked");
      expect(refusedHardSell.sellBlocked).toBe(true);
      expect(refusedHardSell.lastSide).toBe("Sell");
      expect(refusedHardSell.canExecute).toBe(false);
      expect(refusedHardSell.txBuilt).toBe(false);
      expect(refusedHardSell.blockedRefusalCount).toBe(2);
      expect(refusedHardSell.simExecutionCount).toBe(4);
      expect(copyGuardExecInv(refusedHardSell)).toBe(true);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CopyGuardExecStore.layer)));
  });

  it("rejects malformed or invariant-violating states on rehydrate and accepts valid salvage-sell states", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CopyGuardExecStore;

      // Blocked Buy state claiming txBuilt=true must be rejected by decodeCopyGuardExecState
      const invalidBlockedBuy = yield* Effect.exit(
        store.rehydrate("rehydrate-monitor", {
          verdict: "Blocked",
          sellBlocked: false,
          lastSide: "Buy",
          lastSettlement: "Usdc",
          platformFeeBps: 40,
          feeAccountMatched: true,
          canExecute: false,
          txBuilt: true,
          auditCount: 1,
          b2bAuditCoingeckoCredits: 0,
          blockedRefusalCount: 1,
          simExecutionCount: 0,
        }),
      );
      expect(Exit.isFailure(invalidBlockedBuy)).toBe(true);

      // Hard-blocked Sell state claiming txBuilt=true must be rejected
      const invalidHardSell = yield* Effect.exit(
        store.rehydrate("rehydrate-monitor", {
          verdict: "Blocked",
          sellBlocked: true,
          lastSide: "Sell",
          lastSettlement: "Sol",
          platformFeeBps: 40,
          feeAccountMatched: true,
          canExecute: false,
          txBuilt: true,
          auditCount: 1,
          b2bAuditCoingeckoCredits: 0,
          blockedRefusalCount: 1,
          simExecutionCount: 0,
        }),
      );
      expect(Exit.isFailure(invalidHardSell)).toBe(true);

      // sellBlocked=true with non-Blocked verdict must be rejected
      const invalidSellBlockedVerdict = yield* Effect.exit(
        store.rehydrate("rehydrate-monitor", {
          verdict: "Safe",
          sellBlocked: true,
          lastSide: "Buy",
          lastSettlement: "Usdc",
          platformFeeBps: 40,
          feeAccountMatched: true,
          canExecute: false,
          txBuilt: false,
          auditCount: 1,
          b2bAuditCoingeckoCredits: 0,
          blockedRefusalCount: 0,
          simExecutionCount: 0,
        }),
      );
      expect(Exit.isFailure(invalidSellBlockedVerdict)).toBe(true);

      // Valid salvage-sell state (Sell + Blocked + sellBlocked=false + txBuilt=true) must rehydrate cleanly
      const validSalvageSell = yield* store.rehydrate("rehydrate-salvage", {
        verdict: "Blocked",
        sellBlocked: false,
        lastSide: "Sell",
        lastSettlement: "Sol",
        platformFeeBps: 50,
        feeAccountMatched: true,
        canExecute: true,
        txBuilt: true,
        auditCount: 1,
        b2bAuditCoingeckoCredits: 0,
        blockedRefusalCount: 1,
        simExecutionCount: 1,
      });
      expect(validSalvageSell.verdict).toBe("Blocked");
      expect(validSalvageSell.sellBlocked).toBe(false);
      expect(validSalvageSell.txBuilt).toBe(true);

      // Non-zero CoinGecko credits state must be rejected
      const invalidCredits = yield* Effect.exit(
        store.rehydrate("rehydrate-monitor", {
          verdict: "Safe",
          sellBlocked: false,
          lastSide: "Buy",
          lastSettlement: "Usdc",
          platformFeeBps: 40,
          feeAccountMatched: true,
          canExecute: true,
          txBuilt: false,
          auditCount: 1,
          b2bAuditCoingeckoCredits: 1,
          blockedRefusalCount: 0,
          simExecutionCount: 0,
        }),
      );
      expect(Exit.isFailure(invalidCredits)).toBe(true);

      // Legacy 11-field state missing sellBlocked must be rejected with NotAState
      const legacyMissingSellBlocked = yield* Effect.exit(
        store.rehydrate("rehydrate-legacy", {
          verdict: "Safe",
          lastSide: "Buy",
          lastSettlement: "Usdc",
          platformFeeBps: 40,
          feeAccountMatched: true,
          canExecute: true,
          txBuilt: false,
          auditCount: 1,
          b2bAuditCoingeckoCredits: 0,
          blockedRefusalCount: 0,
          simExecutionCount: 0,
        }),
      );
      expect(Exit.isFailure(legacyMissingSellBlocked)).toBe(true);

      // Valid Unmeasured state rehydrates cleanly
      const validUnmeasured = yield* store.rehydrate("rehydrate-unmeasured", {
        verdict: "Unmeasured",
        sellBlocked: false,
        lastSide: "Buy",
        lastSettlement: "Usdc",
        platformFeeBps: 35,
        feeAccountMatched: true,
        canExecute: true,
        txBuilt: false,
        auditCount: 1,
        b2bAuditCoingeckoCredits: 0,
        blockedRefusalCount: 0,
        simExecutionCount: 0,
      });
      expect(validUnmeasured.verdict).toBe("Unmeasured");

      // Untrusted receive accepts Unmeasured + salvage sell, rejects legacy event missing sellBlocked
      const receivedUnmeasured = yield* store.receive("receive-monitor", {
        type: "recordB2bAudit",
        verdict: "Unmeasured",
        sellBlocked: false,
        cgCreditsUsed: 0,
      });
      expect(receivedUnmeasured.verdict).toBe("Unmeasured");
      expect(receivedUnmeasured.auditCount).toBe(1);

      const receivedSalvage = yield* store.receive("receive-monitor", {
        type: "prepareGatedSwap",
        side: "Sell",
        settlement: "Sol",
        verdict: "Blocked",
        sellBlocked: false,
        feeBps: 50,
        feeAccountMatched: true,
      });
      expect(receivedSalvage.verdict).toBe("Blocked");
      expect(receivedSalvage.txBuilt).toBe(true);

      const receivedLegacyMissingSellBlocked = yield* Effect.exit(
        store.receive("receive-monitor", {
          type: "recordB2bAudit",
          verdict: "Safe",
          cgCreditsUsed: 0,
        }),
      );
      expect(Exit.isFailure(receivedLegacyMissingSellBlocked)).toBe(true);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CopyGuardExecStore.layer)));
  });
});
