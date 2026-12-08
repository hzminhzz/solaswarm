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
          cgCreditsUsed: 1,
        }),
      );
      expect(Exit.isFailure(nonZeroCgAudit)).toBe(true);

      // Accept zero-CoinGecko-credit Safe and Blocked audits
      const safeAudit = yield* store.send("exec-monitor", {
        type: "recordB2bAudit",
        verdict: "Safe",
        cgCreditsUsed: 0,
      });
      expect(safeAudit.verdict).toBe("Safe");
      expect(safeAudit.canExecute).toBe(true);
      expect(safeAudit.txBuilt).toBe(false);
      expect(safeAudit.auditCount).toBe(1);
      expect(safeAudit.b2bAuditCoingeckoCredits).toBe(0);
      expect(safeAudit.blockedRefusalCount).toBe(0);

      const blockedAudit = yield* store.send("exec-monitor", {
        type: "recordB2bAudit",
        verdict: "Blocked",
        cgCreditsUsed: 0,
      });
      expect(blockedAudit.verdict).toBe("Blocked");
      expect(blockedAudit.canExecute).toBe(false);
      expect(blockedAudit.txBuilt).toBe(false);
      expect(blockedAudit.auditCount).toBe(2);
      expect(blockedAudit.b2bAuditCoingeckoCredits).toBe(0);
      expect(blockedAudit.blockedRefusalCount).toBe(1);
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
    expect(canExecuteVerdict("Blocked")).toBe(false);
  });
});

// spec/copyGuardExec/index.md, "Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal"
describe("Story: CopyGuard Gated Swap Preparation and Blocked Swap Refusal", () => {
  it("prepares Safe/Caution gated swaps, refuses Blocked swaps fail-closed, and preserves monotonic counters", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CopyGuardExecStore;

      // Reject preparing a Blocked swap even with valid fee
      const blockedPrepare = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "prepareGatedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Blocked",
          feeBps: 50,
          feeAccountMatched: true,
        }),
      );
      expect(Exit.isFailure(blockedPrepare)).toBe(true);

      // Reject preparing a Safe swap with unmatched fee account
      const unmatchedPrepare = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "prepareGatedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Safe",
          feeBps: 50,
          feeAccountMatched: false,
        }),
      );
      expect(Exit.isFailure(unmatchedPrepare)).toBe(true);

      // Prepare a Safe USDC buy at 40 bps
      const preparedBuy = yield* store.send("swap-monitor", {
        type: "prepareGatedSwap",
        side: "Buy",
        settlement: "Usdc",
        verdict: "Safe",
        feeBps: 40,
        feeAccountMatched: true,
      });
      expect(preparedBuy.verdict).toBe("Safe");
      expect(preparedBuy.lastSide).toBe("Buy");
      expect(preparedBuy.lastSettlement).toBe("Usdc");
      expect(preparedBuy.platformFeeBps).toBe(40);
      expect(preparedBuy.feeAccountMatched).toBe(true);
      expect(preparedBuy.canExecute).toBe(true);
      expect(preparedBuy.txBuilt).toBe(true);
      expect(preparedBuy.simExecutionCount).toBe(1);

      // Prepare a Caution SOL sell at 50 bps
      const preparedSell = yield* store.send("swap-monitor", {
        type: "prepareGatedSwap",
        side: "Sell",
        settlement: "Sol",
        verdict: "Caution",
        feeBps: 50,
        feeAccountMatched: true,
      });
      expect(preparedSell.verdict).toBe("Caution");
      expect(preparedSell.lastSide).toBe("Sell");
      expect(preparedSell.lastSettlement).toBe("Sol");
      expect(preparedSell.platformFeeBps).toBe(50);
      expect(preparedSell.canExecute).toBe(true);
      expect(preparedSell.txBuilt).toBe(true);
      expect(preparedSell.simExecutionCount).toBe(2);

      // Reject refuseBlockedSwap when verdict is not Blocked
      const nonBlockedRefusal = yield* Effect.exit(
        store.send("swap-monitor", {
          type: "refuseBlockedSwap",
          side: "Buy",
          settlement: "Usdc",
          verdict: "Safe",
        }),
      );
      expect(Exit.isFailure(nonBlockedRefusal)).toBe(true);

      // Refuse a Blocked swap: clears canExecute and txBuilt, increments blockedRefusalCount
      const refused = yield* store.send("swap-monitor", {
        type: "refuseBlockedSwap",
        side: "Buy",
        settlement: "Sol",
        verdict: "Blocked",
      });
      expect(refused.verdict).toBe("Blocked");
      expect(refused.lastSide).toBe("Buy");
      expect(refused.lastSettlement).toBe("Sol");
      expect(refused.canExecute).toBe(false);
      expect(refused.txBuilt).toBe(false);
      expect(refused.blockedRefusalCount).toBe(1);
      expect(refused.simExecutionCount).toBe(2);
      expect(copyGuardExecInv(refused)).toBe(true);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CopyGuardExecStore.layer)));
  });

  it("rejects malformed or invariant-violating states on rehydrate", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CopyGuardExecStore;

      // Blocked state claiming txBuilt=true must be rejected by decodeCopyGuardExecState
      const invalidBlocked = yield* Effect.exit(
        store.rehydrate("rehydrate-monitor", {
          verdict: "Blocked",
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
      expect(Exit.isFailure(invalidBlocked)).toBe(true);

      // Non-zero CoinGecko credits state must be rejected
      const invalidCredits = yield* Effect.exit(
        store.rehydrate("rehydrate-monitor", {
          verdict: "Safe",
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
    });

    await Effect.runPromise(program.pipe(Effect.provide(CopyGuardExecStore.layer)));
  });
});
