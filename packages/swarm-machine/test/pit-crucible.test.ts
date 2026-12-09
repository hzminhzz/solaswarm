import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import {
  bpsDivisor,
  computeNetReturnBps,
  h15mMaxLag,
  h15mMinLag,
  h24hMaxLag,
  h24hMinLag,
  h4hMaxLag,
  h4hMinLag,
  maxExitUsdcRaw,
  notionalUsdcRaw,
  pitCrucibleApply,
  pitCrucibleEnabled,
  pitCrucibleInitial,
  pitCrucibleInv,
  pitCrucibleStep,
  PitCrucibleStore,
  validHorizonResolution,
} from "../src/index.ts";

const MEME_9DEC_RAW = "200000000000000000"; // 2e17 > Number.MAX_SAFE_INTEGER (9.007e15)

// spec/pitCrucible/index.md, "Story: Point-in-Time Observation Opening with Zero Backdating"
describe("Story: Point-in-Time Observation Opening with Zero Backdating", () => {
  it("opens ActiveVerified and PartialOffDex observations preserving >2^53 string entryOutRaw and rejects backdating, None cohort, empty output, and out-of-range impact", async () => {
    const program = Effect.gen(function* () {
      const store = yield* PitCrucibleStore;

      expect(notionalUsdcRaw).toBe(2_000_000_000);
      expect(bpsDivisor).toBe(200_000);
      expect(maxExitUsdcRaw).toBe(2_000_000_000_000);
      expect(h15mMinLag).toBe(900);
      expect(h15mMaxLag).toBe(3600);
      expect(h4hMinLag).toBe(14400);
      expect(h4hMaxLag).toBe(21600);
      expect(h24hMinLag).toBe(86400);
      expect(h24hMaxLag).toBe(100800);

      const start = yield* store.get("obs-meme");
      expect(start).toEqual(pitCrucibleInitial);
      expect(start.phase).toBe("Pending");
      expect(start.cohort).toBe("None");
      expect(start.t0EntryOutRaw).toBe("");
      expect(pitCrucibleInv(start)).toBe(true);

      // Reject backdated t0 (now < signalTs)
      const backdated = yield* Effect.exit(
        store.send("obs-meme", {
          type: "openObservation",
          cohort: "ActiveVerified",
          signalTs: 1_765_000_100,
          now: 1_765_000_099,
          entryOutRaw: MEME_9DEC_RAW,
          t0RtImpactBps: 85,
        }),
      );
      expect(Exit.isFailure(backdated)).toBe(true);

      // Reject non-positive signalTs
      const zeroSignalTs = yield* Effect.exit(
        store.send("obs-meme", {
          type: "openObservation",
          cohort: "ActiveVerified",
          signalTs: 0,
          now: 1_765_000_100,
          entryOutRaw: MEME_9DEC_RAW,
          t0RtImpactBps: 85,
        }),
      );
      expect(Exit.isFailure(zeroSignalTs)).toBe(true);

      // Reject None cohort
      const noneCohort = yield* Effect.exit(
        store.send("obs-meme", {
          type: "openObservation",
          cohort: "None",
          signalTs: 1_765_000_100,
          now: 1_765_000_100,
          entryOutRaw: MEME_9DEC_RAW,
          t0RtImpactBps: 85,
        }),
      );
      expect(Exit.isFailure(noneCohort)).toBe(true);

      // Reject empty entryOutRaw
      const emptyEntryOut = yield* Effect.exit(
        store.send("obs-meme", {
          type: "openObservation",
          cohort: "ActiveVerified",
          signalTs: 1_765_000_100,
          now: 1_765_000_100,
          entryOutRaw: "",
          t0RtImpactBps: 85,
        }),
      );
      expect(Exit.isFailure(emptyEntryOut)).toBe(true);

      // Reject out-of-range t0RtImpactBps (<0 or >10000)
      for (const badImpact of [-1, 10001]) {
        const badImpactExit = yield* Effect.exit(
          store.send("obs-meme", {
            type: "openObservation",
            cohort: "ActiveVerified",
            signalTs: 1_765_000_100,
            now: 1_765_000_100,
            entryOutRaw: MEME_9DEC_RAW,
            t0RtImpactBps: badImpact,
          }),
        );
        expect(Exit.isFailure(badImpactExit)).toBe(true);
      }

      // Open valid 9-decimal meme coin observation with >2^53 entryOutRaw
      expect(BigInt(MEME_9DEC_RAW) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
      const opened = yield* store.send("obs-meme", {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: 1_765_000_100,
        now: 1_765_000_105,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 95,
      });
      expect(opened.phase).toBe("Open");
      expect(opened.cohort).toBe("ActiveVerified");
      expect(opened.signalTs).toBe(1_765_000_100);
      expect(opened.t0RecordedAt).toBe(1_765_000_105);
      expect(opened.t0EntryOutRaw).toBe(MEME_9DEC_RAW);
      expect(opened.t0RtImpactBps).toBe(95);
      expect(opened.clock).toBe(1_765_000_105);
      expect(pitCrucibleInv(opened)).toBe(true);

      // Re-opening an already Open observation fails (write-once t0)
      const reopen = yield* Effect.exit(
        store.send("obs-meme", {
          type: "openObservation",
          cohort: "PartialOffDex",
          signalTs: 1_765_000_200,
          now: 1_765_000_200,
          entryOutRaw: "999",
          t0RtImpactBps: 50,
        }),
      );
      expect(Exit.isFailure(reopen)).toBe(true);

      // Open PartialOffDex cohort cleanly
      const partialOpened = yield* store.send("obs-partial", {
        type: "openObservation",
        cohort: "PartialOffDex",
        signalTs: 1_765_000_100,
        now: 1_765_000_100,
        entryOutRaw: "987654321000",
        t0RtImpactBps: 120,
      });
      expect(partialOpened.phase).toBe("Open");
      expect(partialOpened.cohort).toBe("PartialOffDex");
      expect(pitCrucibleInv(partialOpened)).toBe(true);
    }).pipe(Effect.provide(PitCrucibleStore.layer));

    await Effect.runPromise(program);
  });
});

// spec/pitCrucible/index.md, "Story: Forward Horizon Resolution and Terminal Completion"
describe("Story: Forward Horizon Resolution and Terminal Completion", () => {
  it("computes overflow-free net returns, handles HUnroutable (-10000 bps) rugs and HMissed staleness, enforces horizon order, and locks Complete immutably", async () => {
    const program = Effect.gen(function* () {
      const store = yield* PitCrucibleStore;
      const t0 = 1_765_000_000;

      // Exact overflow-free computeNetReturnBps checks
      expect(computeNetReturnBps(2_000_000_000)).toBe(0);
      expect(computeNetReturnBps(2_500_000_000)).toBe(2500);
      expect(computeNetReturnBps(1_500_000_000)).toBe(-2500);
      expect(computeNetReturnBps(maxExitUsdcRaw)).toBe(9_990_000);
      expect(Number.isSafeInteger(maxExitUsdcRaw)).toBe(true);

      // 1. Full 15m -> 4h -> 24h Quoted + Rug + Missed lifecycle + Terminal immutability
      yield* store.send("obs-full", {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: t0,
        now: t0,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 75,
      });

      // Reject 15m before minLag and above maxLag when HQuoted
      const tooEarly15m = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon15m",
          now: t0 + h15mMinLag - 1,
          status: "HQuoted",
          exitUsdcRaw: 2_200_000_000,
        }),
      );
      expect(Exit.isFailure(tooEarly15m)).toBe(true);

      const tooLateQuoted15m = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon15m",
          now: t0 + h15mMaxLag + 1,
          status: "HQuoted",
          exitUsdcRaw: 2_200_000_000,
        }),
      );
      expect(Exit.isFailure(tooLateQuoted15m)).toBe(true);

      // Reject HQuoted with 0 or > maxExitUsdcRaw
      for (const badExit of [0, -1, maxExitUsdcRaw + 1]) {
        const badExitRes = yield* Effect.exit(
          store.send("obs-full", {
            type: "resolveHorizon15m",
            now: t0 + h15mMinLag,
            status: "HQuoted",
            exitUsdcRaw: badExit,
          }),
        );
        expect(Exit.isFailure(badExitRes)).toBe(true);
      }

      // Reject HMissed inside [minLag, maxLag]
      const prematureMissed15m = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon15m",
          now: t0 + h15mMaxLag,
          status: "HMissed",
          exitUsdcRaw: 0,
        }),
      );
      expect(Exit.isFailure(prematureMissed15m)).toBe(true);

      // Accept valid 15m HQuoted (+2500 bps)
      const h15 = yield* store.send("obs-full", {
        type: "resolveHorizon15m",
        now: t0 + 1200,
        status: "HQuoted",
        exitUsdcRaw: 2_500_000_000,
      });
      expect(h15.phase).toBe("Open");
      expect(h15.h15mStatus).toBe("HQuoted");
      expect(h15.h15mTs).toBe(t0 + 1200);
      expect(h15.h15mExitUsdcRaw).toBe(2_500_000_000);
      expect(h15.h15mNetReturnBps).toBe(2500);
      expect(pitCrucibleInv(h15)).toBe(true);

      // Reject duplicate 15m resolution
      const dup15m = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon15m",
          now: t0 + 1500,
          status: "HQuoted",
          exitUsdcRaw: 2_600_000_000,
        }),
      );
      expect(Exit.isFailure(dup15m)).toBe(true);

      // Reject HUnroutable with non-zero exitUsdcRaw
      const nonZeroRug4h = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon4h",
          now: t0 + h4hMinLag,
          status: "HUnroutable",
          exitUsdcRaw: 100,
        }),
      );
      expect(Exit.isFailure(nonZeroRug4h)).toBe(true);

      // Accept 4h HUnroutable rug (-10000 bps)
      const h4 = yield* store.send("obs-full", {
        type: "resolveHorizon4h",
        now: t0 + 15000,
        status: "HUnroutable",
        exitUsdcRaw: 0,
      });
      expect(h4.phase).toBe("Open");
      expect(h4.h4hStatus).toBe("HUnroutable");
      expect(h4.h4hTs).toBe(t0 + 15000);
      expect(h4.h4hExitUsdcRaw).toBe(0);
      expect(h4.h4hNetReturnBps).toBe(-10000);
      expect(pitCrucibleInv(h4)).toBe(true);

      // Accept 24h HMissed (stale past h24hMaxLag) -> locks Complete
      const h24 = yield* store.send("obs-full", {
        type: "resolveHorizon24h",
        now: t0 + h24hMaxLag + 60,
        status: "HMissed",
        exitUsdcRaw: 0,
      });
      expect(h24.phase).toBe("Complete");
      expect(h24.h24hStatus).toBe("HMissed");
      expect(h24.h24hTs).toBe(t0 + h24hMaxLag + 60);
      expect(h24.h24hExitUsdcRaw).toBe(0);
      expect(h24.h24hNetReturnBps).toBe(0);
      expect(pitCrucibleInv(h24)).toBe(true);

      // Terminal Complete state rejects EVERY further transition
      const postComplete15 = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon15m",
          now: t0 + h24hMaxLag + 120,
          status: "HMissed",
          exitUsdcRaw: 0,
        }),
      );
      const postComplete4h = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon4h",
          now: t0 + h24hMaxLag + 120,
          status: "HMissed",
          exitUsdcRaw: 0,
        }),
      );
      const postComplete24h = yield* Effect.exit(
        store.send("obs-full", {
          type: "resolveHorizon24h",
          now: t0 + h24hMaxLag + 120,
          status: "HMissed",
          exitUsdcRaw: 0,
        }),
      );
      expect(Exit.isFailure(postComplete15)).toBe(true);
      expect(Exit.isFailure(postComplete4h)).toBe(true);
      expect(Exit.isFailure(postComplete24h)).toBe(true);

      // 2. Out-of-order rejection: resolving 4h first blocks resolving 15m afterwards
      yield* store.send("obs-order", {
        type: "openObservation",
        cohort: "PartialOffDex",
        signalTs: t0,
        now: t0,
        entryOutRaw: "50000000000000000",
        t0RtImpactBps: 45,
      });
      const jumped4h = yield* store.send("obs-order", {
        type: "resolveHorizon4h",
        now: t0 + h4hMinLag,
        status: "HQuoted",
        exitUsdcRaw: 1_500_000_000,
      });
      expect(jumped4h.h4hNetReturnBps).toBe(-2500);

      const outOfOrder15m = yield* Effect.exit(
        store.send("obs-order", {
          type: "resolveHorizon15m",
          now: t0 + h4hMinLag + 100,
          status: "HMissed",
          exitUsdcRaw: 0,
        }),
      );
      expect(Exit.isFailure(outOfOrder15m)).toBe(true);

      // 3. Monotonic clock rejection: late 15m HMissed at t0+20000 blocks 4h at t0+15000 (< clock)
      yield* store.send("obs-clock", {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: t0,
        now: t0,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 60,
      });
      const lateMissed15m = yield* store.send("obs-clock", {
        type: "resolveHorizon15m",
        now: t0 + 20_000,
        status: "HMissed",
        exitUsdcRaw: 0,
      });
      expect(lateMissed15m.clock).toBe(t0 + 20_000);

      const backwards4h = yield* Effect.exit(
        store.send("obs-clock", {
          type: "resolveHorizon4h",
          now: t0 + 15_000,
          status: "HQuoted",
          exitUsdcRaw: 2_100_000_000,
        }),
      );
      expect(Exit.isFailure(backwards4h)).toBe(true);

      // 4h at t0+20500 (>= clock and <= t0+21600) succeeds
      const forward4h = yield* store.send("obs-clock", {
        type: "resolveHorizon4h",
        now: t0 + 20_500,
        status: "HQuoted",
        exitUsdcRaw: 2_100_000_000,
      });
      expect(forward4h.h4hNetReturnBps).toBe(500);

      // 4. Rehydration, receive malformed events, and pure step/apply helpers
      const rehydrated = yield* store.rehydrate("obs-rehydrated", h24);
      expect(rehydrated).toEqual(h24);

      const corruptRehydrate = yield* Effect.exit(
        store.rehydrate("obs-corrupt", {
          ...h24,
          h24hStatus: "HPending", // violates alwaysCompleteHas24h
        }),
      );
      expect(Exit.isFailure(corruptRehydrate)).toBe(true);
      if (Exit.isFailure(corruptRehydrate)) {
        expect(
          corruptRehydrate.cause.reasons[0]?._tag === "Fail" &&
            corruptRehydrate.cause.reasons[0].error._tag,
        ).toBe("NotAState");
      }

      const malformedReceive = yield* Effect.exit(
        store.receive("obs-malformed", { type: "bogusEvent" }),
      );
      expect(Exit.isFailure(malformedReceive)).toBe(true);
      if (Exit.isFailure(malformedReceive)) {
        expect(
          malformedReceive.cause.reasons[0]?._tag === "Fail" &&
            malformedReceive.cause.reasons[0].error._tag,
        ).toBe("NotAnEvent");
      }

      // Direct pure step/apply/enabled checks
      const openEvt = {
        type: "openObservation" as const,
        cohort: "ActiveVerified" as const,
        signalTs: t0,
        now: t0,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 50,
      };
      expect(pitCrucibleEnabled(pitCrucibleInitial, openEvt)).toBe(true);
      const stepped = pitCrucibleStep(pitCrucibleInitial, openEvt);
      expect(stepped.phase).toBe("Open");
      const applied = yield* pitCrucibleApply(pitCrucibleInitial, openEvt);
      expect(applied).toEqual(stepped);
      expect(validHorizonResolution(t0, h15mMinLag, h15mMaxLag, t0 + 900, "HQuoted", 2_000_000_000)).toBe(true);
      expect(validHorizonResolution(t0, h15mMinLag, h15mMaxLag, t0 + 899, "HQuoted", 2_000_000_000)).toBe(false);

      // Truncation-toward-zero negative return checks
      expect(computeNetReturnBps(1)).toBe(-9999);
      expect(computeNetReturnBps(1_999_999_999)).toBe(0);

      // SafeInt boundary timestamps never throw RangeError
      const maxTsState = pitCrucibleStep(pitCrucibleInitial, {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: Number.MAX_SAFE_INTEGER,
        now: Number.MAX_SAFE_INTEGER,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 50,
      });
      expect(maxTsState.phase).toBe("Open");
      expect(
        pitCrucibleEnabled(maxTsState, {
          type: "resolveHorizon15m",
          now: Number.MAX_SAFE_INTEGER,
          status: "HQuoted",
          exitUsdcRaw: 2_000_000_000,
        }),
      ).toBe(false);
      expect(
        pitCrucibleEnabled(maxTsState, {
          type: "resolveHorizon15m",
          now: Number.MIN_SAFE_INTEGER,
          status: "HQuoted",
          exitUsdcRaw: 2_000_000_000,
        }),
      ).toBe(false);
      expect(
        validHorizonResolution(
          Number.MAX_SAFE_INTEGER,
          h15mMinLag,
          h15mMaxLag,
          Number.MAX_SAFE_INTEGER,
          "HQuoted",
          2_000_000_000,
        ),
      ).toBe(false);
      expect(
        validHorizonResolution(
          1000,
          h15mMinLag,
          h15mMaxLag,
          Number.MIN_SAFE_INTEGER,
          "HQuoted",
          2_000_000_000,
        ),
      ).toBe(false);
    }).pipe(Effect.provide(PitCrucibleStore.layer));

    await Effect.runPromise(program);
  });

  it("never evicts active Open observations on read-only get(), malformed receive(), or rejected send(), and prefers evicting Complete over Open", async () => {
    const t0 = 1_765_000_000;

    // 1. Cap=1: unknown get(), malformed receive(), and rejected send() must leave live Open obs intact
    const cap1Program = Effect.gen(function* () {
      const store = yield* PitCrucibleStore;
      yield* store.send("live-open", {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: t0,
        now: t0,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 50,
      });

      const unknownState = yield* store.get("unknown-probe");
      expect(unknownState).toEqual(pitCrucibleInitial);

      const bogusRecv = yield* Effect.exit(store.receive("attacker-1", { type: "bogus" }));
      expect(Exit.isFailure(bogusRecv)).toBe(true);

      const rejectedSend = yield* Effect.exit(
        store.send("attacker-2", {
          type: "resolveHorizon15m",
          now: t0 + h15mMinLag,
          status: "HQuoted",
          exitUsdcRaw: 2_000_000_000,
        }),
      );
      expect(Exit.isFailure(rejectedSend)).toBe(true);

      const stillOpen = yield* store.get("live-open");
      expect(stillOpen.phase).toBe("Open");
      expect(stillOpen.t0EntryOutRaw).toBe(MEME_9DEC_RAW);
    }).pipe(Effect.provide(PitCrucibleStore.makeLayer(1)));

    await Effect.runPromise(cap1Program);

    // 2. Cap=2: inserting a 3rd observation prefers evicting Complete over active Open
    const cap2Program = Effect.gen(function* () {
      const store = yield* PitCrucibleStore;
      yield* store.send("active-open", {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: t0,
        now: t0,
        entryOutRaw: MEME_9DEC_RAW,
        t0RtImpactBps: 50,
      });
      yield* store.send("done-complete", {
        type: "openObservation",
        cohort: "PartialOffDex",
        signalTs: t0,
        now: t0,
        entryOutRaw: "123456",
        t0RtImpactBps: 50,
      });
      yield* store.send("done-complete", {
        type: "resolveHorizon24h",
        now: t0 + h24hMinLag,
        status: "HQuoted",
        exitUsdcRaw: 2_200_000_000,
      });

      // Adding a 3rd observation should evict "done-complete", NOT "active-open"
      yield* store.send("new-open", {
        type: "openObservation",
        cohort: "ActiveVerified",
        signalTs: t0 + 10,
        now: t0 + 10,
        entryOutRaw: "999999",
        t0RtImpactBps: 40,
      });

      expect((yield* store.get("active-open")).phase).toBe("Open");
      expect((yield* store.get("new-open")).phase).toBe("Open");
      expect((yield* store.get("done-complete")).phase).toBe("Pending");
    }).pipe(Effect.provide(PitCrucibleStore.makeLayer(2)));

    await Effect.runPromise(cap2Program);
  });
});
