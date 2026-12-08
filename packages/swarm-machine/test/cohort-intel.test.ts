import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import {
  COHORT_WINDOW_SECONDS,
  CohortIntelStore,
  computeFreshnessStatus,
  isWithinRecencyWindow,
  window24hSec,
  window30dSec,
  window7dSec,
  windowAllSec,
} from "../src/index.ts";

// spec/cohortIntel/index.md, "Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness"
describe("Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness", () => {
  it("transitions monotonically through Current -> Behind -> Current -> Overdue and rejects backwards timestamps", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CohortIntelStore;
      const start = yield* store.get("sol-cohort");
      expect(start.freshness).toBe("Current");
      expect(start.stateUpdatedAt).toBe(0);
      expect(start.nextStateUpdateAt).toBe(0);
      expect(start.clientSyncedAt).toBe(0);
      expect(start.windowSec).toBe(window24hSec);
      expect(start.clock).toBe(0);

      // Advance snapshot: clientSyncedAt (0) < stateUpdatedAt (1000) -> Behind
      const behind = yield* store.send("sol-cohort", {
        type: "advanceSnapshot",
        newStateAt: 1000,
        newNextAt: 1300,
      });
      expect(behind.freshness).toBe("Behind");
      expect(behind.stateUpdatedAt).toBe(1000);
      expect(behind.nextStateUpdateAt).toBe(1300);
      expect(behind.clock).toBe(1000);
      expect(behind.clientSyncedAt).toBe(0);

      // Reject backwards snapshot timestamp and invalid nextStateUpdateAt < newStateAt
      const backwardsSnapshot = yield* Effect.exit(
        store.send("sol-cohort", {
          type: "advanceSnapshot",
          newStateAt: 900,
          newNextAt: 1200,
        }),
      );
      expect(Exit.isFailure(backwardsSnapshot)).toBe(true);

      const invertedSchedule = yield* Effect.exit(
        store.send("sol-cohort", {
          type: "advanceSnapshot",
          newStateAt: 1100,
          newNextAt: 1050,
        }),
      );
      expect(Exit.isFailure(invertedSchedule)).toBe(true);

      // Reject mismatched client sync timestamp
      const staleAck = yield* Effect.exit(
        store.send("sol-cohort", {
          type: "ackClientSync",
          syncedAt: 500,
        }),
      );
      expect(Exit.isFailure(staleAck)).toBe(true);

      // Acknowledge sync -> Current
      const synced = yield* store.send("sol-cohort", {
        type: "ackClientSync",
        syncedAt: 1000,
      });
      expect(synced.freshness).toBe("Current");
      expect(synced.clientSyncedAt).toBe(1000);

      // Reject marking overdue before nextStateUpdateAt
      const earlyOverdue = yield* Effect.exit(
        store.send("sol-cohort", {
          type: "markOverdue",
          now: 1300,
        }),
      );
      expect(Exit.isFailure(earlyOverdue)).toBe(true);

      // Mark overdue past nextStateUpdateAt -> Overdue
      const overdue = yield* store.send("sol-cohort", {
        type: "markOverdue",
        now: 1450,
      });
      expect(overdue.freshness).toBe("Overdue");
      expect(overdue.clock).toBe(1450);

      // Next snapshot must not move clock backwards below 1450
      const clockRegress = yield* Effect.exit(
        store.send("sol-cohort", {
          type: "advanceSnapshot",
          newStateAt: 1400,
          newNextAt: 1700,
        }),
      );
      expect(Exit.isFailure(clockRegress)).toBe(true);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CohortIntelStore.layer)));
  });

  it("matches computeFreshnessStatus helper parity with formal freshness semantics", () => {
    expect(
      computeFreshnessStatus({
        stateUpdatedAtMs: 1_000_000,
        nextStateUpdateAtMs: 1_300_000,
        clientSyncedAtMs: 1_000_000,
        nowMs: 1_100_000,
      }),
    ).toBe("current");

    expect(
      computeFreshnessStatus({
        stateUpdatedAtMs: 1_000_000,
        nextStateUpdateAtMs: 1_300_000,
        clientSyncedAtMs: 900_000,
        nowMs: 1_100_000,
      }),
    ).toBe("behind");

    // Client behind takes precedence over overdue
    expect(
      computeFreshnessStatus({
        stateUpdatedAtMs: 1_000_000,
        nextStateUpdateAtMs: 1_300_000,
        clientSyncedAtMs: 900_000,
        nowMs: 1_500_000,
      }),
    ).toBe("behind");

    expect(
      computeFreshnessStatus({
        stateUpdatedAtMs: 1_000_000,
        nextStateUpdateAtMs: 1_300_000,
        clientSyncedAtMs: 1_000_000,
        nowMs: 1_300_001,
      }),
    ).toBe("overdue");

    // Null nextStateUpdateAtMs never marks overdue
    expect(
      computeFreshnessStatus({
        stateUpdatedAtMs: 1_000_000,
        nextStateUpdateAtMs: null,
        nowMs: 9_999_999,
      }),
    ).toBe("current");
  });
});

// spec/cohortIntel/index.md, "Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting"
describe("Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting", () => {
  it("enforces strict cohort isolation between proven smart wallets and bot flows", async () => {
    const program = Effect.gen(function* () {
      const store = yield* CohortIntelStore;

      const afterProvenBuy = yield* store.send("isolation-monitor", {
        type: "recordCohortFlow",
        flow: { isProven: true, isBuy: true, volumeCents: 250_000, tradeTs: 99_900 },
        now: 100_000,
      });
      expect(afterProvenBuy.provenBuyCents).toBe(250_000);
      expect(afterProvenBuy.provenSellCents).toBe(0);
      expect(afterProvenBuy.provenFlowCount).toBe(1);
      expect(afterProvenBuy.botBuyCents).toBe(0);
      expect(afterProvenBuy.botSellCents).toBe(0);
      expect(afterProvenBuy.botFlowCount).toBe(0);

      const afterBotSell = yield* store.send("isolation-monitor", {
        type: "recordCohortFlow",
        flow: { isProven: false, isBuy: false, volumeCents: 80_000, tradeTs: 99_950 },
        now: 100_010,
      });
      expect(afterBotSell.provenBuyCents).toBe(250_000);
      expect(afterBotSell.provenSellCents).toBe(0);
      expect(afterBotSell.provenFlowCount).toBe(1);
      expect(afterBotSell.botBuyCents).toBe(0);
      expect(afterBotSell.botSellCents).toBe(80_000);
      expect(afterBotSell.botFlowCount).toBe(1);

      const afterProvenSell = yield* store.send("isolation-monitor", {
        type: "recordCohortFlow",
        flow: { isProven: true, isBuy: false, volumeCents: 120_000, tradeTs: 100_000 },
        now: 100_020,
      });
      expect(afterProvenSell.provenBuyCents).toBe(250_000);
      expect(afterProvenSell.provenSellCents).toBe(120_000);
      expect(afterProvenSell.provenFlowCount).toBe(2);
      expect(afterProvenSell.botBuyCents).toBe(0);
      expect(afterProvenSell.botSellCents).toBe(80_000);
      expect(afterProvenSell.botFlowCount).toBe(1);

      const afterBotBuy = yield* store.send("isolation-monitor", {
        type: "recordCohortFlow",
        flow: { isProven: false, isBuy: true, volumeCents: 45_000, tradeTs: 100_015 },
        now: 100_030,
      });
      expect(afterBotBuy.provenBuyCents).toBe(250_000);
      expect(afterBotBuy.provenSellCents).toBe(120_000);
      expect(afterBotBuy.provenFlowCount).toBe(2);
      expect(afterBotBuy.botBuyCents).toBe(45_000);
      expect(afterBotBuy.botSellCents).toBe(80_000);
      expect(afterBotBuy.botFlowCount).toBe(2);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CohortIntelStore.layer)));
  });

  it("enforces entry recency window filtering (24h rejects 5d-old flow, 7d accepts it, all accepts ancient flow) and resets counters on switch", async () => {
    const now = 700_000;
    const fiveDaysAgo = now - 5 * 86_400; // 268_000 (432_000s old)
    const ancientTs = 100;

    const program = Effect.gen(function* () {
      const store = yield* CohortIntelStore;

      // Default window is 24h: 5d-old trade must be rejected
      const staleIn24h = yield* Effect.exit(
        store.send("window-monitor", {
          type: "recordCohortFlow",
          flow: { isProven: true, isBuy: true, volumeCents: 500_000, tradeTs: fiveDaysAgo },
          now,
        }),
      );
      expect(Exit.isFailure(staleIn24h)).toBe(true);

      // Invalid window must be rejected
      const invalidWindow = yield* Effect.exit(
        store.send("window-monitor", {
          type: "setRecencyWindow",
          w: 3600,
        }),
      );
      expect(Exit.isFailure(invalidWindow)).toBe(true);

      // Switch to 7d: 5d-old trade must now be accepted
      const switched7d = yield* store.send("window-monitor", {
        type: "setRecencyWindow",
        w: window7dSec,
      });
      expect(switched7d.windowSec).toBe(window7dSec);

      const acceptedIn7d = yield* store.send("window-monitor", {
        type: "recordCohortFlow",
        flow: { isProven: true, isBuy: true, volumeCents: 500_000, tradeTs: fiveDaysAgo },
        now,
      });
      expect(acceptedIn7d.provenBuyCents).toBe(500_000);
      expect(acceptedIn7d.provenFlowCount).toBe(1);

      // Ancient trade still rejected in 7d
      const ancientIn7d = yield* Effect.exit(
        store.send("window-monitor", {
          type: "recordCohortFlow",
          flow: { isProven: true, isBuy: true, volumeCents: 100_000, tradeTs: ancientTs },
          now,
        }),
      );
      expect(Exit.isFailure(ancientIn7d)).toBe(true);

      // Switch to all: counters reset to 0 and ancient trade is accepted
      const switchedAll = yield* store.send("window-monitor", {
        type: "setRecencyWindow",
        w: windowAllSec,
      });
      expect(switchedAll.windowSec).toBe(windowAllSec);
      expect(switchedAll.provenBuyCents).toBe(0);
      expect(switchedAll.provenFlowCount).toBe(0);

      const acceptedInAll = yield* store.send("window-monitor", {
        type: "recordCohortFlow",
        flow: { isProven: true, isBuy: true, volumeCents: 100_000, tradeTs: ancientTs },
        now,
      });
      expect(acceptedInAll.provenBuyCents).toBe(100_000);
      expect(acceptedInAll.provenFlowCount).toBe(1);
    });

    await Effect.runPromise(program.pipe(Effect.provide(CohortIntelStore.layer)));
  });

  it("matches isWithinRecencyWindow and COHORT_WINDOW_SECONDS helper parity", () => {
    expect(COHORT_WINDOW_SECONDS).toEqual({
      "24h": window24hSec,
      "7d": window7dSec,
      "30d": window30dSec,
      all: windowAllSec,
    });

    const nowSec = 1_750_000_000;
    const fiveDaysAgo = nowSec - 5 * 86_400;

    expect(isWithinRecencyWindow(nowSec - 120, nowSec, "24h")).toBe(true);
    expect(isWithinRecencyWindow(fiveDaysAgo, nowSec, "24h")).toBe(false);
    expect(isWithinRecencyWindow(fiveDaysAgo, nowSec, "7d")).toBe(true);
    expect(isWithinRecencyWindow(nowSec - 20 * 86_400, nowSec, "7d")).toBe(false);
    expect(isWithinRecencyWindow(nowSec - 20 * 86_400, nowSec, "30d")).toBe(true);
    expect(isWithinRecencyWindow(0, nowSec, "all")).toBe(true);
    expect(isWithinRecencyWindow(123, nowSec, "all")).toBe(true);
    expect(isWithinRecencyWindow(-1, nowSec, "all")).toBe(false);
    expect(isWithinRecencyWindow(-1, nowSec, "24h")).toBe(false);
    expect(isWithinRecencyWindow(nowSec + 299, nowSec, "24h")).toBe(true);
    expect(isWithinRecencyWindow(nowSec + 301, nowSec, "24h")).toBe(false);
  });
});
