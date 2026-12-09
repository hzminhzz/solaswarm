import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import {
  buildValidatedLiquidityGate,
  buildValidatedSmartWallet,
  computeBlockingToken2022Flags,
  computeDeterministicHash,
  computeSellBlockedFromFlags,
  defaultWindowSec,
  isEpistemicVerdict,
  maxAnomalousBps,
  maxHeldBagDrawdownBps,
  maxRoundTripImpactBps,
  maxTop1ConcentrationBps,
  maxTradesPerDay,
  maxWindowSec,
  minArrivalVolumeCents,
  minAvgHoldSec,
  minDecidedTokens,
  minLedgerCoverageBps,
  minProfitFactorBps,
  minRealizedPnlCents,
  minRecentClosedLots14d,
  minReserveCents,
  minWindowSec,
  SwarmFormationStore,
  TOKEN_2022_FLAG_FREEZE_AUTHORITY,
  TOKEN_2022_FLAG_FROZEN,
  TOKEN_2022_FLAG_MINT_AUTHORITY,
  TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN,
  TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY,
  TOKEN_2022_FLAG_NON_TRANSFERABLE,
  TOKEN_2022_FLAG_PAUSABLE_UNPAUSED,
  TOKEN_2022_FLAG_PAUSED,
  TOKEN_2022_FLAG_PERMANENT_DELEGATE,
  TOKEN_2022_FLAG_SPOOF_RISK,
  TOKEN_2022_FLAG_TRANSFER_FEE_EXCESSIVE,
  TOKEN_2022_FLAG_TRANSFER_HOOK,
  TOKEN_2022_FLAG_UNKNOWN_EXTENSION,
  validLiquidityGate,
  validSmartWallet,
  type LiquidityGate,
  type SmartWallet,
} from "../src/index.ts";

const TOKEN_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const POOL_ADDR = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";

const CLEAN_EPISTEMIC_DEFAULTS = {
  epistemicVerdict: "ActiveVerified" as const,
  ledgerCoverageBps: 9000,
  top1ConcentrationBps: 1800,
  recentClosedLots14d: 3,
  g2CurrencyPass: true,
  heldBagDrawdownBps: 1200,
} as const;

const CLEAN_BOT_DEFAULTS = {
  isMarketMakerOrArb: false,
  avgHoldSec: 3600,
  tradesPerDay: 8,
  ...CLEAN_EPISTEMIC_DEFAULTS,
} as const;

// spec/index.md, "Story: PnL-Gated Watch Opening and Independent Cluster Accumulation"
describe("Story: PnL-Gated Watch Opening and Independent Cluster Accumulation", () => {
  it("enforces ValidSmartWallet PnL/anti-bot gate, rejects negative-PnL and bot traps, and flags Sybil shared-funder clusters without inflating cluster count", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;
      const initialState = yield* store.get("token-watch");
      expect(initialState.phase).toBe("Quiet");
      expect(initialState.independentClusters).toBe(0);
      expect(initialState.wallet1Hash).toBe(0);
      expect(initialState.wallet2Hash).toBe(0);
      expect(initialState.cluster1Hash).toBe(0);
      expect(initialState.cluster2Hash).toBe(0);
      expect(computeDeterministicHash("solaswarm-seed")).toBe(
        computeDeterministicHash("solaswarm-seed"),
      );

      const negativePnlTrap = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "Panther8135NegativePnlTrapWallet1111111111111",
          funderClusterId: "funder-panther",
          decidedTokens: 40,
          realizedPnlCents: -66379916,
          profitFactorBps: 8500,
          anomalousBps: 100,
          ...CLEAN_BOT_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(negativePnlTrap)).toBe(true);

      const sub5kPnlFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "Sub5kPnlWallet111111111111111111111111111111",
          funderClusterId: "funder-sub5k",
          decidedTokens: 25,
          realizedPnlCents: minRealizedPnlCents - 1,
          profitFactorBps: 18000,
          anomalousBps: 0,
          ...CLEAN_BOT_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(sub5kPnlFail)).toBe(true);

      const lowSampleFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "LowSampleWallet11111111111111111111111111111",
          funderClusterId: "funder-low",
          decidedTokens: minDecidedTokens - 1,
          realizedPnlCents: 600000,
          profitFactorBps: 20000,
          anomalousBps: 0,
          ...CLEAN_BOT_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(lowSampleFail)).toBe(true);

      const lowPfFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "LowPfWallet111111111111111111111111111111111",
          funderClusterId: "funder-pf",
          decidedTokens: 20,
          realizedPnlCents: 600000,
          profitFactorBps: minProfitFactorBps - 1,
          anomalousBps: 0,
          ...CLEAN_BOT_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(lowPfFail)).toBe(true);

      const mevBotFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "MevSandwichBotWallet111111111111111111111111",
          funderClusterId: "funder-mev",
          decidedTokens: 50,
          realizedPnlCents: 900000,
          profitFactorBps: 22000,
          anomalousBps: maxAnomalousBps + 1,
          ...CLEAN_BOT_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(mevBotFail)).toBe(true);

      const arbBotFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "ArbBotWallet11111111111111111111111111111111",
          funderClusterId: "funder-arb",
          decidedTokens: 50,
          realizedPnlCents: 1200000,
          profitFactorBps: 22000,
          anomalousBps: 50,
          isMarketMakerOrArb: true,
          avgHoldSec: 3600,
          tradesPerDay: 8,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(arbBotFail)).toBe(true);

      const hftHoldFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "HftShortHoldWallet11111111111111111111111111",
          funderClusterId: "funder-hft",
          decidedTokens: 50,
          realizedPnlCents: 1200000,
          profitFactorBps: 22000,
          anomalousBps: 50,
          isMarketMakerOrArb: false,
          avgHoldSec: 10,
          tradesPerDay: 8,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(hftHoldFail)).toBe(true);

      const highVelocityFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "HighVelocityBot11111111111111111111111111111",
          funderClusterId: "funder-vel",
          decidedTokens: 50,
          realizedPnlCents: 1200000,
          profitFactorBps: 22000,
          anomalousBps: 50,
          isMarketMakerOrArb: false,
          avgHoldSec: 3600,
          tradesPerDay: 500,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(highVelocityFail)).toBe(true);

      const zeroTradesFail = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "ZeroTradesWallet1111111111111111111111111111",
          funderClusterId: "funder-zero-trades",
          decidedTokens: 50,
          realizedPnlCents: 1200000,
          profitFactorBps: 22000,
          anomalousBps: 50,
          isMarketMakerOrArb: false,
          avgHoldSec: 3600,
          tradesPerDay: 0,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        }),
      );
      expect(Exit.isFailure(zeroTradesFail)).toBe(true);

      // Epistemic gate checks
      expect(minLedgerCoverageBps).toBe(6500);
      expect(maxTop1ConcentrationBps).toBe(3500);
      expect(minRecentClosedLots14d).toBe(1);
      expect(maxHeldBagDrawdownBps).toBe(5000);
      expect(isEpistemicVerdict("ActiveVerified")).toBe(true);
      expect(isEpistemicVerdict("PartialOffDex")).toBe(true);
      expect(isEpistemicVerdict("BogusVerdict")).toBe(false);

      const epistemicRejectCases = [
        { epistemicVerdict: "PartialOffDex" as const },
        { epistemicVerdict: "Unmeasured" as const },
        { epistemicVerdict: "BotOrArb" as const },
        { epistemicVerdict: "Fail" as const },
        { ledgerCoverageBps: minLedgerCoverageBps - 1 },
        { ledgerCoverageBps: 10001 },
        { top1ConcentrationBps: -1 },
        { top1ConcentrationBps: maxTop1ConcentrationBps + 1 },
        { recentClosedLots14d: minRecentClosedLots14d - 1 },
        { g2CurrencyPass: false },
        { heldBagDrawdownBps: -1 },
        { heldBagDrawdownBps: maxHeldBagDrawdownBps + 1 },
      ];
      for (let i = 0; i < epistemicRejectCases.length; i++) {
        const res = yield* Effect.exit(
          buildValidatedSmartWallet({
            walletAddress: `EpistemicFailWallet${i}11111111111111111111111`,
            funderClusterId: `funder-epi-${i}`,
            decidedTokens: 25,
            realizedPnlCents: 2_000_000,
            profitFactorBps: 18000,
            anomalousBps: 50,
            ...CLEAN_BOT_DEFAULTS,
            ...epistemicRejectCases[i],
          }),
        );
        expect(Exit.isFailure(res)).toBe(true);
      }

      // Invalid verdict string and non-integer epistemic inputs produce explicit validation reasons
      const invalidVerdictAndFloats = yield* Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: "EpistemicMalformed11111111111111111111111111",
          funderClusterId: "funder-epi-malformed",
          decidedTokens: 25,
          realizedPnlCents: 2_000_000,
          profitFactorBps: 18000,
          anomalousBps: 50,
          ...CLEAN_BOT_DEFAULTS,
          epistemicVerdict: "BogusVerdict" as unknown as "ActiveVerified",
          ledgerCoverageBps: 8500.5,
          top1ConcentrationBps: Number.NaN,
          recentClosedLots14d: 1.5,
          g2CurrencyPass: "true" as unknown as boolean,
          heldBagDrawdownBps: Number.POSITIVE_INFINITY,
        }),
      );
      expect(Exit.isFailure(invalidVerdictAndFloats)).toBe(true);
      if (Exit.isFailure(invalidVerdictAndFloats)) {
        const failure = invalidVerdictAndFloats.cause.reasons[0];
        expect(failure?._tag).toBe("Fail");
        if (failure?._tag === "Fail") {
          expect(failure.error._tag).toBe("SmartWalletValidationError");
          expect(failure.error.reasons).toContain(
            "epistemicVerdict BogusVerdict is not a valid EpistemicVerdict",
          );
          expect(failure.error.reasons).toContain("ledgerCoverageBps 8500.5 must be a safe integer");
          expect(failure.error.reasons).toContain("top1ConcentrationBps NaN must be a safe integer");
          expect(failure.error.reasons).toContain("recentClosedLots14d 1.5 must be a safe integer");
          expect(failure.error.reasons).toContain(
            "g2CurrencyPass must be true (wallet failed G2 currency gate)",
          );
          expect(failure.error.reasons).toContain(
            "heldBagDrawdownBps Infinity must be a safe integer",
          );
        }
      }

      // Exact boundary passing wallets (both lower/upper epistemic bounds)
      const boundaryEpistemicPass = yield* buildValidatedSmartWallet({
        walletAddress: "EpistemicBoundaryPass11111111111111111111111",
        funderClusterId: "funder-epi-boundary",
        decidedTokens: minDecidedTokens,
        realizedPnlCents: minRealizedPnlCents,
        profitFactorBps: minProfitFactorBps,
        anomalousBps: maxAnomalousBps,
        isMarketMakerOrArb: false,
        avgHoldSec: minAvgHoldSec,
        tradesPerDay: maxTradesPerDay,
        epistemicVerdict: "ActiveVerified",
        ledgerCoverageBps: minLedgerCoverageBps,
        top1ConcentrationBps: maxTop1ConcentrationBps,
        recentClosedLots14d: minRecentClosedLots14d,
        g2CurrencyPass: true,
        heldBagDrawdownBps: maxHeldBagDrawdownBps,
      });
      expect(validSmartWallet(boundaryEpistemicPass)).toBe(true);

      const upperEpistemicPass = yield* buildValidatedSmartWallet({
        walletAddress: "EpistemicUpperPass11111111111111111111111111",
        funderClusterId: "funder-epi-upper",
        decidedTokens: minDecidedTokens,
        realizedPnlCents: minRealizedPnlCents,
        profitFactorBps: minProfitFactorBps,
        anomalousBps: 0,
        isMarketMakerOrArb: false,
        avgHoldSec: minAvgHoldSec,
        tradesPerDay: 1,
        epistemicVerdict: "ActiveVerified",
        ledgerCoverageBps: 10000,
        top1ConcentrationBps: 0,
        recentClosedLots14d: minRecentClosedLots14d,
        g2CurrencyPass: true,
        heldBagDrawdownBps: 0,
      });
      expect(validSmartWallet(upperEpistemicPass)).toBe(true);

      const rawBadWallets: ReadonlyArray<SmartWallet> = [
        {
          decidedTokens: 30,
          realizedPnlCents: 499_999,
          profitFactorBps: 15000,
          anomalousBps: 0,
          isMarketMakerOrArb: false,
          avgHoldSec: 3600,
          tradesPerDay: 8,
          walletHash: 501,
          funderClusterHash: 601,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        },
        {
          decidedTokens: 30,
          realizedPnlCents: 1_500_000,
          profitFactorBps: 15000,
          anomalousBps: 0,
          isMarketMakerOrArb: true,
          avgHoldSec: 3600,
          tradesPerDay: 8,
          walletHash: 502,
          funderClusterHash: 602,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        },
        {
          decidedTokens: 30,
          realizedPnlCents: 1_500_000,
          profitFactorBps: 15000,
          anomalousBps: 0,
          isMarketMakerOrArb: false,
          avgHoldSec: minAvgHoldSec - 290,
          tradesPerDay: 8,
          walletHash: 503,
          funderClusterHash: 603,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        },
        {
          decidedTokens: 30,
          realizedPnlCents: 1_500_000,
          profitFactorBps: 15000,
          anomalousBps: 0,
          isMarketMakerOrArb: false,
          avgHoldSec: 3600,
          tradesPerDay: maxTradesPerDay + 300,
          walletHash: 504,
          funderClusterHash: 604,
          ...CLEAN_EPISTEMIC_DEFAULTS,
        },
        {
          decidedTokens: 30,
          realizedPnlCents: 1_500_000,
          profitFactorBps: 15000,
          anomalousBps: 0,
          isMarketMakerOrArb: false,
          avgHoldSec: 3600,
          tradesPerDay: 8,
          walletHash: 505,
          funderClusterHash: 605,
          ...CLEAN_EPISTEMIC_DEFAULTS,
          epistemicVerdict: "PartialOffDex",
        },
        {
          decidedTokens: 30,
          realizedPnlCents: 1_500_000,
          profitFactorBps: 15000,
          anomalousBps: 0,
          isMarketMakerOrArb: false,
          avgHoldSec: 3600,
          tradesPerDay: 8,
          walletHash: 506,
          funderClusterHash: 606,
          ...CLEAN_EPISTEMIC_DEFAULTS,
          g2CurrencyPass: false,
        },
      ];
      for (const badWallet of rawBadWallets) {
        const rejectedOpen = yield* Effect.exit(
          store.send("token-watch", {
            type: "openWatch",
            wallet: badWallet,
            dir: "Accumulation",
            arrivalVolumeCents: 250000,
            tradeTs: 100,
            now: 100,
          }),
        );
        expect(Exit.isFailure(rejectedOpen)).toBe(true);
      }

      const w1 = yield* buildValidatedSmartWallet({
        walletAddress: "SmartWallet111111111111111111111111111111111",
        funderClusterId: "funder-alpha",
        decidedTokens: 25,
        realizedPnlCents: 18500000,
        profitFactorBps: 21000,
        anomalousBps: 150,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w2 = yield* buildValidatedSmartWallet({
        walletAddress: "SmartWallet222222222222222222222222222222222",
        funderClusterId: "funder-beta",
        decidedTokens: 18,
        realizedPnlCents: 4200000,
        profitFactorBps: 15500,
        anomalousBps: 400,
        ...CLEAN_BOT_DEFAULTS,
      });
      const sybilOfW1 = yield* buildValidatedSmartWallet({
        walletAddress: "SybilCloneOfWallet11111111111111111111111111",
        funderClusterId: "funder-alpha",
        decidedTokens: 22,
        realizedPnlCents: 5100000,
        profitFactorBps: 17000,
        anomalousBps: 50,
        ...CLEAN_BOT_DEFAULTS,
      });

      expect(validSmartWallet(w1)).toBe(true);
      expect(sybilOfW1.funderClusterHash).toBe(w1.funderClusterHash);

      const opened = yield* store.recordWalletArrival(
        "token-watch",
        w1,
        "Accumulation",
        250000,
        100,
        100,
      );
      expect(opened.kind).toBe("opened");
      expect(opened.state.phase).toBe("Watching");
      expect(opened.state.independentClusters).toBe(1);
      expect(opened.state.minArrivalVolumeCentsSeen).toBe(250000);
      expect(opened.state.wallet1Hash).toBe(w1.walletHash);
      expect(opened.state.cluster1Hash).toBe(w1.funderClusterHash);

      const second = yield* store.recordWalletArrival(
        "token-watch",
        w2,
        "Accumulation",
        150000,
        140,
        140,
      );
      expect(second.kind).toBe("qualified");
      expect(second.state.independentClusters).toBe(2);
      expect(second.state.observedArrivals).toBe(2);
      expect(second.state.minArrivalVolumeCentsSeen).toBe(150000);
      expect(second.state.wallet2Hash).toBe(w2.walletHash);
      expect(second.state.cluster2Hash).toBe(w2.funderClusterHash);

      const sybilArrival = yield* store.recordWalletArrival(
        "token-watch",
        sybilOfW1,
        "Accumulation",
        100000,
        160,
        160,
      );
      expect(sybilArrival.kind).toBe("sybil_flagged");
      expect(sybilArrival.state.independentClusters).toBe(2);
      expect(sybilArrival.state.sybilFlags).toBe(1);
      expect(sybilArrival.state.observedArrivals).toBe(3);
    }).pipe(Effect.provide(SwarmFormationStore.layer));

    await Effect.runPromise(program);
  });

  it("rejects direct A -> B -> A ping-pong via store.send(), treats DCA repeat fills as duplicate_wallet_noop, and ignores direction mismatches", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;

      const wA = yield* buildValidatedSmartWallet({
        walletAddress: "PingPongWalletA11111111111111111111111111111",
        funderClusterId: "cluster-a",
        decidedTokens: 25,
        realizedPnlCents: 18500000,
        profitFactorBps: 21000,
        anomalousBps: 150,
        ...CLEAN_BOT_DEFAULTS,
      });
      const wB = yield* buildValidatedSmartWallet({
        walletAddress: "PingPongWalletB22222222222222222222222222222",
        funderClusterId: "cluster-b",
        decidedTokens: 18,
        realizedPnlCents: 4200000,
        profitFactorBps: 15500,
        anomalousBps: 200,
        ...CLEAN_BOT_DEFAULTS,
      });
      const wC = yield* buildValidatedSmartWallet({
        walletAddress: "PingPongWalletC33333333333333333333333333333",
        funderClusterId: "cluster-c",
        decidedTokens: 32,
        realizedPnlCents: 9100000,
        profitFactorBps: 18200,
        anomalousBps: 100,
        ...CLEAN_BOT_DEFAULTS,
      });
      const wD = yield* buildValidatedSmartWallet({
        walletAddress: "PingPongWalletD44444444444444444444444444444",
        funderClusterId: "cluster-d",
        decidedTokens: 28,
        realizedPnlCents: 7500000,
        profitFactorBps: 17500,
        anomalousBps: 120,
        ...CLEAN_BOT_DEFAULTS,
      });

      // Direct store.send() A -> B -> A ping-pong must fail with Rejected
      yield* store.send("ping-pong", {
        type: "openWatch",
        wallet: wA,
        dir: "Accumulation",
        arrivalVolumeCents: 250000,
        tradeTs: 100,
        now: 100,
      });
      yield* store.send("ping-pong", {
        type: "recordQualifiedEntry",
        wallet: wB,
        arrivalVolumeCents: 150000,
        tradeTs: 140,
        now: 140,
      });
      const pingPongAttempt = yield* Effect.exit(
        store.send("ping-pong", {
          type: "recordQualifiedEntry",
          wallet: wA,
          arrivalVolumeCents: 150000,
          tradeTs: 180,
          now: 180,
        }),
      );
      expect(Exit.isFailure(pingPongAttempt)).toBe(true);
      const pingPongState = yield* store.get("ping-pong");
      expect(pingPongState.independentClusters).toBe(2);

      // Direct store.send() A -> B -> C -> D must fail with Rejected (closes 4-wallet D->C ping-pong)
      yield* store.send("ping-pong", {
        type: "recordQualifiedEntry",
        wallet: wC,
        arrivalVolumeCents: 100000,
        tradeTs: 190,
        now: 190,
      });
      const fourthWalletDirect = yield* Effect.exit(
        store.send("ping-pong", {
          type: "recordQualifiedEntry",
          wallet: wD,
          arrivalVolumeCents: 100000,
          tradeTs: 200,
          now: 200,
        }),
      );
      expect(Exit.isFailure(fourthWalletDirect)).toBe(true);
      if (Exit.isFailure(fourthWalletDirect)) {
        expect(
          fourthWalletDirect.cause.reasons[0]?._tag === "Fail" &&
            fourthWalletDirect.cause.reasons[0].error._tag,
        ).toBe("Rejected");
      }
      expect((yield* store.get("ping-pong")).independentClusters).toBe(3);

      // Repeat DCA fill from same walletHash returns duplicate_wallet_noop without poisoning sybilFlags
      yield* store.recordWalletArrival("dca-token", wA, "Accumulation", 250000, 100, 100);
      yield* store.recordWalletArrival("dca-token", wB, "Accumulation", 150000, 140, 140);

      // Direction mismatch returns direction_mismatch with state unchanged
      const mismatch = yield* store.recordWalletArrival(
        "dca-token",
        wC,
        "Distribution",
        150000,
        150,
        150,
      );
      expect(mismatch.kind).toBe("direction_mismatch");
      expect(mismatch.state.independentClusters).toBe(2);
      expect(mismatch.state.sybilFlags).toBe(0);
      expect(mismatch.state.direction).toBe("Accumulation");

      // Repeat DCA from wA does not increment sybilFlags
      const dcaRepeat = yield* store.recordWalletArrival(
        "dca-token",
        wA,
        "Accumulation",
        150000,
        160,
        160,
      );
      expect(dcaRepeat.kind).toBe("duplicate_wallet_noop");
      expect(dcaRepeat.state.independentClusters).toBe(2);
      expect(dcaRepeat.state.sybilFlags).toBe(0);
      expect(dcaRepeat.state.observedArrivals).toBe(2);

      // Third distinct cluster still allows clean promotion
      const third = yield* store.recordWalletArrival(
        "dca-token",
        wC,
        "Accumulation",
        100000,
        180,
        180,
      );
      expect(third.kind).toBe("qualified");
      expect(third.state.independentClusters).toBe(3);
      expect(third.state.sybilFlags).toBe(0);

      // Fourth distinct cluster after quorum 3 returns quorum_already_reached without mutating independentClusters
      const fourthArrival = yield* store.recordWalletArrival(
        "dca-token",
        wD,
        "Accumulation",
        100000,
        190,
        190,
      );
      expect(fourthArrival.kind).toBe("quorum_already_reached");
      expect(fourthArrival.state.independentClusters).toBe(3);
      expect(fourthArrival.state.observedArrivals).toBe(3);
      expect(fourthArrival.state.sybilFlags).toBe(0);

      const safeGate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Accumulation",
        poolReserveCents: 25000000,
        roundTripImpactBps: 80,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
        },
        entryPriceMicroUsd: 1425000,
        confirmedAt: 200,
      });
      const promoted = yield* store.promoteSwarmWithReceipt("dca-token", safeGate, 200);
      expect(promoted.state.phase).toBe("Confirmed");
      expect(promoted.state.proofWallIndex).toBe(1);
    }).pipe(Effect.provide(SwarmFormationStore.layer));

    await Effect.runPromise(program);
  });

  it("rejects dust arrivals (< $1,000), accepts out-of-order tradeTs anchoring firstEntryAt, and allows promotion despite Sybil noise", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;
      expect(minArrivalVolumeCents).toBe(100000);

      const w1 = yield* buildValidatedSmartWallet({
        walletAddress: "DustOosW111111111111111111111111111111111111",
        funderClusterId: "dust-oos-c1",
        decidedTokens: 25,
        realizedPnlCents: 18500000,
        profitFactorBps: 21000,
        anomalousBps: 150,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w2 = yield* buildValidatedSmartWallet({
        walletAddress: "DustOosW222222222222222222222222222222222222",
        funderClusterId: "dust-oos-c2",
        decidedTokens: 18,
        realizedPnlCents: 4200000,
        profitFactorBps: 15500,
        anomalousBps: 200,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w3 = yield* buildValidatedSmartWallet({
        walletAddress: "DustOosW333333333333333333333333333333333333",
        funderClusterId: "dust-oos-c3",
        decidedTokens: 32,
        realizedPnlCents: 9100000,
        profitFactorBps: 18200,
        anomalousBps: 100,
        ...CLEAN_BOT_DEFAULTS,
      });
      const sybilOfW1 = yield* buildValidatedSmartWallet({
        walletAddress: "DustOosSybil11111111111111111111111111111111",
        funderClusterId: "dust-oos-c1",
        decidedTokens: 20,
        realizedPnlCents: 3100000,
        profitFactorBps: 14000,
        anomalousBps: 100,
        ...CLEAN_BOT_DEFAULTS,
      });

      // (1) Dust ($0.01 = 1 cent, $999.99 = 99999 cents, and non-integer) rejected before opening watch
      for (const badVolume of [1, 99999, 100000.5, Number.NaN]) {
        const dustOpen = yield* Effect.exit(
          store.recordWalletArrival("dust-check", w1, "Accumulation", badVolume, 60, 100),
        );
        expect(Exit.isFailure(dustOpen)).toBe(true);
        if (Exit.isFailure(dustOpen)) {
          expect(
            dustOpen.cause.reasons[0]?._tag === "Fail" && dustOpen.cause.reasons[0].error._tag,
          ).toBe("Rejected");
        }
      }
      expect((yield* store.get("dust-check")).phase).toBe("Quiet");

      // Exact boundary $1,000.00 (100000 cents) accepted
      const exactBoundaryOpen = yield* store.recordWalletArrival(
        "dust-check",
        w1,
        "Accumulation",
        100000,
        60,
        100,
      );
      expect(exactBoundaryOpen.kind).toBe("opened");
      expect(exactBoundaryOpen.state.minArrivalVolumeCentsSeen).toBe(100000);

      // Dust from a Sybil wallet is rejected BEFORE even calling flagSybilCluster
      const dustSybil = yield* Effect.exit(
        store.recordWalletArrival("dust-check", sybilOfW1, "Accumulation", 99999, 105, 110),
      );
      expect(Exit.isFailure(dustSybil)).toBe(true);
      expect((yield* store.get("dust-check")).sybilFlags).toBe(0);
      expect((yield* store.get("dust-check")).observedArrivals).toBe(1);

      // Dust from an honest second cluster is also rejected
      const dustSecond = yield* Effect.exit(
        store.recordWalletArrival("dust-check", w2, "Accumulation", 1, 105, 110),
      );
      expect(Exit.isFailure(dustSecond)).toBe(true);
      expect((yield* store.get("dust-check")).independentClusters).toBe(1);

      // (2) Out-of-order trade (tradeTs = 10 arriving after tradeTs = 60 at monotonic now = 120)
      const oooOpen = yield* store.recordWalletArrival(
        "ooo-token",
        w1,
        "Accumulation",
        250000,
        60,
        100,
      );
      expect(oooOpen.kind).toBe("opened");
      expect(oooOpen.state.firstEntryAt).toBe(60);
      expect(oooOpen.state.lastEntryAt).toBe(60);
      expect(oooOpen.state.clock).toBe(100);

      // Future-dated tradeTs > now is rejected
      const futureTrade = yield* Effect.exit(
        store.recordWalletArrival("ooo-token", w2, "Accumulation", 100000, 150, 120),
      );
      expect(Exit.isFailure(futureTrade)).toBe(true);

      const oooSecond = yield* store.recordWalletArrival(
        "ooo-token",
        w2,
        "Accumulation",
        100000,
        10,
        120,
      );
      expect(oooSecond.kind).toBe("qualified");
      expect(oooSecond.state.independentClusters).toBe(2);
      expect(oooSecond.state.firstEntryAt).toBe(10);
      expect(oooSecond.state.lastEntryAt).toBe(60);
      expect(oooSecond.state.clock).toBe(120);
      expect(oooSecond.state.minArrivalVolumeCentsSeen).toBe(100000);

      // (3) Sybil noise flags without incrementing independentClusters and does NOT brick promotion
      yield* store.recordWalletArrival("sybil-resilient", w1, "Accumulation", 250000, 10, 10);
      const sybilNoise = yield* store.recordWalletArrival(
        "sybil-resilient",
        sybilOfW1,
        "Accumulation",
        100000,
        50,
        60,
      );
      expect(sybilNoise.kind).toBe("sybil_flagged");
      expect(sybilNoise.state.independentClusters).toBe(1);
      expect(sybilNoise.state.sybilFlags).toBe(1);
      expect(sybilNoise.state.observedArrivals).toBe(2);

      const honest2 = yield* store.recordWalletArrival(
        "sybil-resilient",
        w2,
        "Accumulation",
        100000,
        60,
        60,
      );
      expect(honest2.kind).toBe("qualified");
      expect(honest2.state.independentClusters).toBe(2);
      expect(honest2.state.sybilFlags).toBe(1);

      const honest3 = yield* store.recordWalletArrival(
        "sybil-resilient",
        w3,
        "Accumulation",
        150000,
        120,
        120,
      );
      expect(honest3.kind).toBe("qualified");
      expect(honest3.state.independentClusters).toBe(3);
      expect(honest3.state.sybilFlags).toBe(1);
      expect(honest3.state.observedArrivals).toBe(4);

      const safeGate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Accumulation",
        poolReserveCents: 25000000,
        roundTripImpactBps: 80,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
        },
        entryPriceMicroUsd: 1425000,
        confirmedAt: 120,
      });
      const promotedDespiteSybil = yield* store.promoteSwarmWithReceipt(
        "sybil-resilient",
        safeGate,
        120,
      );
      expect(promotedDespiteSybil.state.phase).toBe("Confirmed");
      expect(promotedDespiteSybil.state.proofWallIndex).toBe(1);
      expect(promotedDespiteSybil.state.independentClusters).toBe(3);
      expect(promotedDespiteSybil.state.sybilFlags).toBe(1);
    }).pipe(Effect.provide(SwarmFormationStore.layer));

    await Effect.runPromise(program);
  });
});

// spec/index.md, "Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall"
describe("Story: Executable-Liquidity & Token-2022 Promotion to Immutable Proof Wall", () => {
  it("blocks promotion on frozen/pausable/permanent-delegate/high-fee Token-2022, allows allowlisted RWA, and issues proof_wall_commit receipts on valid promotion", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;

      const frozenMask = computeBlockingToken2022Flags({
        defaultAccountStateFrozen: true,
        paused: true,
        nonTransferable: false,
        transferHookProgramId: null,
        transferFeeBps: 0,
      });
      expect(frozenMask).toBe(TOKEN_2022_FLAG_FROZEN | TOKEN_2022_FLAG_PAUSED);

      const permissionlessStrictMask = computeBlockingToken2022Flags({
        defaultAccountStateFrozen: false,
        paused: false,
        pausable: true,
        nonTransferable: false,
        transferHookProgramId: null,
        transferFeeBps: 150,
        permanentDelegate: "Delegate11111111111111111111111111111111111",
        freezeAuthority: "FreezeAuth111111111111111111111111111111111",
        mintAuthority: "MintAuth11111111111111111111111111111111111",
      });
      expect(permissionlessStrictMask).toBe(
        TOKEN_2022_FLAG_TRANSFER_FEE_EXCESSIVE |
          TOKEN_2022_FLAG_PERMANENT_DELEGATE |
          TOKEN_2022_FLAG_PAUSABLE_UNPAUSED |
          TOKEN_2022_FLAG_FREEZE_AUTHORITY |
          TOKEN_2022_FLAG_MINT_AUTHORITY,
      );

      // Permissionless mint with permanentDelegate rejected
      const permDelegateFail = yield* Effect.exit(
        buildValidatedLiquidityGate({
          tokenMint: TOKEN_MINT,
          poolAddress: POOL_ADDR,
          direction: "Accumulation",
          poolReserveCents: 25000000,
          roundTripImpactBps: 50,
          token2022: {
            defaultAccountStateFrozen: false,
            paused: false,
            nonTransferable: false,
            transferHookProgramId: null,
            transferFeeBps: 0,
            permanentDelegate: "Delegate11111111111111111111111111111111111",
          },
          entryPriceMicroUsd: 1200000,
        }),
      );
      expect(Exit.isFailure(permDelegateFail)).toBe(true);

      // Permissionless mint with pausable: true rejected
      const pausableFail = yield* Effect.exit(
        buildValidatedLiquidityGate({
          tokenMint: TOKEN_MINT,
          poolAddress: POOL_ADDR,
          direction: "Accumulation",
          poolReserveCents: 25000000,
          roundTripImpactBps: 50,
          token2022: {
            defaultAccountStateFrozen: false,
            paused: false,
            pausable: true,
            nonTransferable: false,
            transferHookProgramId: null,
            transferFeeBps: 0,
          },
          entryPriceMicroUsd: 1200000,
        }),
      );
      expect(Exit.isFailure(pausableFail)).toBe(true);

      // Permissionless mint with transferFeeBps: 150 (> 125 one-way => > 250 round-trip) rejected
      const highFeeFail = yield* Effect.exit(
        buildValidatedLiquidityGate({
          tokenMint: TOKEN_MINT,
          poolAddress: POOL_ADDR,
          direction: "Accumulation",
          poolReserveCents: 25000000,
          roundTripImpactBps: 50,
          token2022: {
            defaultAccountStateFrozen: false,
            paused: false,
            nonTransferable: false,
            transferHookProgramId: null,
            transferFeeBps: 150,
          },
          entryPriceMicroUsd: 1200000,
        }),
      );
      expect(Exit.isFailure(highFeeFail)).toBe(true);

      // Curated RWA allowlisted mint with paused: false and defaultAccountStateFrozen: false passes
      const curatedRwaGate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Accumulation",
        poolReserveCents: 25000000,
        roundTripImpactBps: 50,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          pausable: true,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
          permanentDelegate: "CuratedRwaDelegate1111111111111111111111111",
          freezeAuthority: "CuratedRwaFreeze111111111111111111111111111",
          mintAuthority: "CuratedRwaMint11111111111111111111111111111",
          curatedRwaAllowlisted: true,
        },
        entryPriceMicroUsd: 1200000,
      });
      expect(validLiquidityGate(curatedRwaGate)).toBe(true);

      const frozenGateFail = yield* Effect.exit(
        buildValidatedLiquidityGate({
          tokenMint: TOKEN_MINT,
          poolAddress: POOL_ADDR,
          direction: "Accumulation",
          poolReserveCents: 20000000,
          roundTripImpactBps: 50,
          token2022: {
            defaultAccountStateFrozen: true,
            paused: false,
            nonTransferable: false,
            transferHookProgramId: null,
            transferFeeBps: 0,
            curatedRwaAllowlisted: true,
          },
          entryPriceMicroUsd: 1200000,
        }),
      );
      expect(Exit.isFailure(frozenGateFail)).toBe(true);

      const thinPoolFail = yield* Effect.exit(
        buildValidatedLiquidityGate({
          tokenMint: TOKEN_MINT,
          poolAddress: POOL_ADDR,
          direction: "Accumulation",
          poolReserveCents: minReserveCents - 1,
          roundTripImpactBps: 50,
          token2022: {
            defaultAccountStateFrozen: false,
            paused: false,
            nonTransferable: false,
            transferHookProgramId: null,
            transferFeeBps: 0,
          },
          entryPriceMicroUsd: 1200000,
        }),
      );
      expect(Exit.isFailure(thinPoolFail)).toBe(true);

      const highImpactFail = yield* Effect.exit(
        buildValidatedLiquidityGate({
          tokenMint: TOKEN_MINT,
          poolAddress: POOL_ADDR,
          direction: "Accumulation",
          poolReserveCents: 25000000,
          roundTripImpactBps: maxRoundTripImpactBps + 1,
          token2022: {
            defaultAccountStateFrozen: false,
            paused: false,
            nonTransferable: false,
            transferHookProgramId: null,
            transferFeeBps: 0,
          },
          entryPriceMicroUsd: 1200000,
        }),
      );
      expect(Exit.isFailure(highImpactFail)).toBe(true);

      const safeGate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Accumulation",
        poolReserveCents: 25000000,
        roundTripImpactBps: 85,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
        },
        entryPriceMicroUsd: 1425000,
        confirmedAt: 220,
      });
      expect(validLiquidityGate(safeGate)).toBe(true);

      const w1 = yield* buildValidatedSmartWallet({
        walletAddress: "PromoteW111111111111111111111111111111111111",
        funderClusterId: "cluster-1",
        decidedTokens: 20,
        realizedPnlCents: 10000000,
        profitFactorBps: 18000,
        anomalousBps: 50,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w2 = yield* buildValidatedSmartWallet({
        walletAddress: "PromoteW222222222222222222222222222222222222",
        funderClusterId: "cluster-2",
        decidedTokens: 22,
        realizedPnlCents: 8000000,
        profitFactorBps: 16500,
        anomalousBps: 100,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w3 = yield* buildValidatedSmartWallet({
        walletAddress: "PromoteW333333333333333333333333333333333333",
        funderClusterId: "cluster-3",
        decidedTokens: 30,
        realizedPnlCents: 12000000,
        profitFactorBps: 21000,
        anomalousBps: 200,
        ...CLEAN_BOT_DEFAULTS,
      });

      yield* store.recordWalletArrival("token-promote", w1, "Accumulation", 250000, 100, 100);
      yield* store.recordWalletArrival("token-promote", w2, "Accumulation", 150000, 140, 140);

      const prematurePromote = yield* Effect.exit(
        store.promoteSwarmWithReceipt("token-promote", safeGate, 150),
      );
      expect(Exit.isFailure(prematurePromote)).toBe(true);

      yield* store.recordWalletArrival("token-promote", w3, "Accumulation", 100000, 180, 180);

      const expiredPromote = yield* Effect.exit(
        store.promoteSwarmWithReceipt("token-promote", safeGate, 100 + defaultWindowSec + 1),
      );
      expect(Exit.isFailure(expiredPromote)).toBe(true);

      const rawFrozenGate: LiquidityGate = {
        poolReserveCents: 25000000,
        roundTripImpactBps: 85,
        blockingToken2022Flags: TOKEN_2022_FLAG_FROZEN,
        entryPriceMicroUsd: 1425000,
        signalHash: 9999,
      };
      const frozenPromote = yield* Effect.exit(
        store.promoteSwarmWithReceipt("token-promote", rawFrozenGate, 200),
      );
      expect(Exit.isFailure(frozenPromote)).toBe(true);

      const promoted = yield* store.promoteSwarmWithReceipt("token-promote", safeGate, 220);
      expect(promoted.state.phase).toBe("Confirmed");
      expect(promoted.state.proofWallIndex).toBe(1);
      expect(promoted.state.proofWallCount).toBe(1);
      expect(promoted.state.entryPriceMicroUsd).toBe(safeGate.entryPriceMicroUsd);
      expect(promoted.receipt.spec).toBe("index");
      expect(promoted.receipt.effect).toBe("proof_wall_commit");
      expect(promoted.receipt.step).toBe("promoteSwarm");

      const wall = yield* store.getProofWall();
      expect(wall.length).toBe(1);
      expect(wall[0]?.signalHash).toBe(safeGate.signalHash);
      expect(wall[0]?.entryPriceMicroUsd).toBe(1425000);
    }).pipe(Effect.provide(SwarmFormationStore.layer));

    await Effect.runPromise(program);
  });

  it("computes Token-2022 extension bitmasks (1024/2048/4096), canonicalSettlementAllowlisted, revoked zero-pubkey authorities, and computeSellBlockedFromFlags", () => {
    const REVOKED = "11111111111111111111111111111111";

    expect(TOKEN_2022_FLAG_UNKNOWN_EXTENSION).toBe(1024);
    expect(TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY).toBe(2048);
    expect(TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN).toBe(4096);

    // Revoked 11111111111111111111111111111111 authorities do not trigger 64/2048/4096
    const revokedMask = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      nonTransferable: false,
      transferHookProgramId: null,
      transferFeeBps: 0,
      permanentDelegate: REVOKED,
      transferFeeConfigAuthority: REVOKED,
      mintCloseAuthority: REVOKED,
      unknownExtensionDiscriminants: [],
      confidentialMintBurn: false,
      permissionedBurn: false,
    });
    expect(revokedMask).toBe(0);

    // Permissionless mint with new 1024/2048/4096 flags set
    const newFlagsMask = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      nonTransferable: false,
      transferHookProgramId: null,
      transferFeeBps: 0,
      unknownExtensionDiscriminants: [42],
      transferFeeConfigAuthority: "FeeCfgAuth111111111111111111111111111111111",
      mintCloseAuthority: "CloseAuth1111111111111111111111111111111111",
    });
    expect(newFlagsMask).toBe(
      TOKEN_2022_FLAG_UNKNOWN_EXTENSION |
        TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY |
        TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN,
    );

    // confidentialMintBurn and permissionedBurn each trigger 4096 when not allowlisted
    expect(
      computeBlockingToken2022Flags({
        defaultAccountStateFrozen: false,
        paused: false,
        nonTransferable: false,
        transferHookProgramId: null,
        transferFeeBps: 0,
        confidentialMintBurn: true,
      }),
    ).toBe(TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN);

    expect(
      computeBlockingToken2022Flags({
        defaultAccountStateFrozen: false,
        paused: false,
        nonTransferable: false,
        transferHookProgramId: null,
        transferFeeBps: 0,
        permissionedBurn: true,
      }),
    ).toBe(TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN);

    // canonicalSettlementAllowlisted exempts issuer authority bits (64..512, 2048, 4096)
    const canonicalAllowlistedClean = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      pausable: true,
      nonTransferable: false,
      transferHookProgramId: null,
      transferFeeBps: 0,
      permanentDelegate: "IssuerDelegate11111111111111111111111111111",
      freezeAuthority: "IssuerFreeze1111111111111111111111111111111",
      mintAuthority: "IssuerMint111111111111111111111111111111111",
      transferFeeConfigAuthority: "IssuerFeeCfg1111111111111111111111111111111",
      mintCloseAuthority: "IssuerClose11111111111111111111111111111111",
      confidentialMintBurn: true,
      permissionedBurn: true,
      canonicalSettlementAllowlisted: true,
    });
    expect(canonicalAllowlistedClean).toBe(0);

    // Unknown extension (1024) and always-blocking bits (1..32) are NEVER bypassed by allowlists
    const allowlistedWithUnknownExt = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      nonTransferable: false,
      transferHookProgramId: null,
      transferFeeBps: 0,
      unknownExtensionDiscriminants: [999],
      canonicalSettlementAllowlisted: true,
      curatedRwaAllowlisted: true,
    });
    expect(allowlistedWithUnknownExt).toBe(TOKEN_2022_FLAG_UNKNOWN_EXTENSION);

    // curatedRwaAllowlisted alone exempts 2048/4096 while still blocking 1024 (including discriminant 0)
    const curatedRwaWithNewFlags = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      nonTransferable: false,
      transferHookProgramId: null,
      transferFeeBps: 0,
      transferFeeConfigAuthority: "RwaFeeCfg1111111111111111111111111111111111",
      mintCloseAuthority: "RwaClose11111111111111111111111111111111111",
      confidentialMintBurn: true,
      permissionedBurn: true,
      unknownExtensionDiscriminants: [0],
      curatedRwaAllowlisted: true,
    });
    expect(curatedRwaWithNewFlags).toBe(TOKEN_2022_FLAG_UNKNOWN_EXTENSION);

    // canonicalSettlementAllowlisted alone still blocks always-blocking bits (1..32, 1024)
    const canonicalWithAlwaysBlocking = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: true,
      paused: true,
      nonTransferable: true,
      transferHookProgramId: "HookProg11111111111111111111111111111111111",
      transferFeeBps: 150,
      spoofRisk: true,
      unknownExtensionDiscriminants: [7],
      canonicalSettlementAllowlisted: true,
    });
    expect(canonicalWithAlwaysBlocking).toBe(
      TOKEN_2022_FLAG_FROZEN |
        TOKEN_2022_FLAG_PAUSED |
        TOKEN_2022_FLAG_NON_TRANSFERABLE |
        TOKEN_2022_FLAG_TRANSFER_HOOK |
        TOKEN_2022_FLAG_TRANSFER_FEE_EXCESSIVE |
        TOKEN_2022_FLAG_SPOOF_RISK |
        TOKEN_2022_FLAG_UNKNOWN_EXTENSION,
    );

    // Whitespace-only authorities and whitespace-padded revoked zero pubkeys do not set flags
    const whitespaceRevokedMask = computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      nonTransferable: false,
      transferHookProgramId: "   ",
      transferFeeBps: 0,
      permanentDelegate: `  ${REVOKED}  `,
      freezeAuthority: "   ",
      mintAuthority: "   ",
      transferFeeConfigAuthority: ` ${REVOKED} `,
      mintCloseAuthority: "   ",
    });
    expect(whitespaceRevokedMask).toBe(0);

    // computeSellBlockedFromFlags only triggers on Frozen(1), Paused(2), NonTransferable(4)
    expect(computeSellBlockedFromFlags(0)).toBe(false);
    expect(computeSellBlockedFromFlags(TOKEN_2022_FLAG_FROZEN)).toBe(true);
    expect(computeSellBlockedFromFlags(TOKEN_2022_FLAG_PAUSED)).toBe(true);
    expect(computeSellBlockedFromFlags(TOKEN_2022_FLAG_NON_TRANSFERABLE)).toBe(true);
    expect(
      computeSellBlockedFromFlags(
        TOKEN_2022_FLAG_TRANSFER_HOOK |
          TOKEN_2022_FLAG_TRANSFER_FEE_EXCESSIVE |
          TOKEN_2022_FLAG_SPOOF_RISK |
          TOKEN_2022_FLAG_PERMANENT_DELEGATE |
          TOKEN_2022_FLAG_PAUSABLE_UNPAUSED |
          TOKEN_2022_FLAG_FREEZE_AUTHORITY |
          TOKEN_2022_FLAG_MINT_AUTHORITY |
          TOKEN_2022_FLAG_UNKNOWN_EXTENSION |
          TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY |
          TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN,
      ),
    ).toBe(false);
    expect(
      computeSellBlockedFromFlags(
        TOKEN_2022_FLAG_UNKNOWN_EXTENSION | TOKEN_2022_FLAG_NON_TRANSFERABLE,
      ),
    ).toBe(true);
  });

  it("supports 4h default convergence window (9000s span promotes, defaultWindowSec+1 rejects) and rehydrates legacy 1800s formations", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;

      expect(minWindowSec).toBe(300);
      expect(defaultWindowSec).toBe(14400);
      expect(maxWindowSec).toBe(86400);

      const w1 = yield* buildValidatedSmartWallet({
        walletAddress: "Win4hW11111111111111111111111111111111111111",
        funderClusterId: "win4h-cluster-1",
        decidedTokens: 20,
        realizedPnlCents: 10000000,
        profitFactorBps: 18000,
        anomalousBps: 50,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w2 = yield* buildValidatedSmartWallet({
        walletAddress: "Win4hW22222222222222222222222222222222222222",
        funderClusterId: "win4h-cluster-2",
        decidedTokens: 22,
        realizedPnlCents: 8000000,
        profitFactorBps: 16500,
        anomalousBps: 100,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w3 = yield* buildValidatedSmartWallet({
        walletAddress: "Win4hW33333333333333333333333333333333333333",
        funderClusterId: "win4h-cluster-3",
        decidedTokens: 30,
        realizedPnlCents: 12000000,
        profitFactorBps: 21000,
        anomalousBps: 200,
        ...CLEAN_BOT_DEFAULTS,
      });

      const firstEntryAt = 1000;
      const safeGate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Accumulation",
        poolReserveCents: 25000000,
        roundTripImpactBps: 85,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
        },
        entryPriceMicroUsd: 1425000,
        confirmedAt: firstEntryAt + 9000,
      });

      // (a) 3-cluster formation spanning 9000s (2.5h, inside defaultWindowSec = 14400)
      yield* store.recordWalletArrival(
        "token-window-4h",
        w1,
        "Accumulation",
        250000,
        firstEntryAt,
        firstEntryAt,
      );
      const watchSnap = yield* store.snapshotFormation("token-window-4h");
      expect(watchSnap).not.toBeNull();
      expect(watchSnap?.state.windowSec).toBe(14400);

      yield* store.recordWalletArrival(
        "token-window-4h",
        w2,
        "Accumulation",
        150000,
        firstEntryAt + 4500,
        firstEntryAt + 4500,
      );
      yield* store.recordWalletArrival(
        "token-window-4h",
        w3,
        "Accumulation",
        100000,
        firstEntryAt + 9000,
        firstEntryAt + 9000,
      );

      // (b) Promotion at firstEntryAt + defaultWindowSec + 1 is rejected
      const expiredPromote = yield* Effect.exit(
        store.promoteSwarmWithReceipt(
          "token-window-4h",
          safeGate,
          firstEntryAt + defaultWindowSec + 1,
        ),
      );
      expect(Exit.isFailure(expiredPromote)).toBe(true);
      if (Exit.isFailure(expiredPromote)) {
        expect(
          expiredPromote.cause.reasons[0]?._tag === "Fail" &&
            expiredPromote.cause.reasons[0].error._tag,
        ).toBe("Rejected");
      }

      // Promotion at 9000s span succeeds cleanly
      const promoted = yield* store.promoteSwarmWithReceipt(
        "token-window-4h",
        safeGate,
        firstEntryAt + 9000,
      );
      expect(promoted.state.phase).toBe("Confirmed");
      expect(promoted.state.proofWallIndex).toBe(1);
      expect(promoted.state.windowSec).toBe(defaultWindowSec);
      expect(promoted.state.confirmedAt - promoted.state.firstEntryAt).toBe(9000);

      // (c) Rehydrating a legacy windowSec = 1800 formation still succeeds (minWindowSec <= 1800 <= maxWindowSec)
      const legacyState = {
        ...watchSnap!.state,
        windowSec: 1800,
      };
      const rehydratedLegacy = yield* store.rehydrateFormation(
        "token-legacy-1800",
        legacyState,
        watchSnap!.seenWalletHashes,
        watchSnap!.seenClusterHashes,
      );
      expect(rehydratedLegacy.phase).toBe("Watching");
      expect(rehydratedLegacy.windowSec).toBe(1800);
      expect(rehydratedLegacy.windowSec).toBeGreaterThanOrEqual(minWindowSec);
      expect(rehydratedLegacy.windowSec).toBeLessThanOrEqual(maxWindowSec);
    }).pipe(Effect.provide(SwarmFormationStore.layer));

    await Effect.runPromise(program);
  });
});

// spec/index.md, "Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting"
describe("Story: Terminal Invalidation, Exhaustion, and Post-Confirm Halt Accounting", () => {
  it("leaves Proof Wall untouched on pre-confirm invalidation, locks write-once fields on Exhausted/Halted outcomes, rejects post-terminal edits, and supports rehydrateFormation", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;

      const w1 = yield* buildValidatedSmartWallet({
        walletAddress: "TermW111111111111111111111111111111111111111",
        funderClusterId: "term-c1",
        decidedTokens: 16,
        realizedPnlCents: 500000,
        profitFactorBps: 13000,
        anomalousBps: 0,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w2 = yield* buildValidatedSmartWallet({
        walletAddress: "TermW222222222222222222222222222222222222222",
        funderClusterId: "term-c2",
        decidedTokens: 19,
        realizedPnlCents: 900000,
        profitFactorBps: 14500,
        anomalousBps: 50,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w3 = yield* buildValidatedSmartWallet({
        walletAddress: "TermW333333333333333333333333333333333333333",
        funderClusterId: "term-c3",
        decidedTokens: 25,
        realizedPnlCents: 1500000,
        profitFactorBps: 16000,
        anomalousBps: 75,
        ...CLEAN_BOT_DEFAULTS,
      });
      const gate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Distribution",
        poolReserveCents: 30000000,
        roundTripImpactBps: 60,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
        },
        entryPriceMicroUsd: 2500000,
        confirmedAt: 150,
      });

      yield* store.recordWalletArrival("pre-confirm-invalid", w1, "Accumulation", 250000, 10, 10);
      const invalidated = yield* store.send("pre-confirm-invalid", {
        type: "invalidateSwarm",
        now: 1900,
      });
      expect(invalidated.phase).toBe("Invalidated");
      expect(invalidated.proofWallIndex).toBe(0);
      expect(invalidated.outcomeRecorded).toBe(false);

      yield* store.recordWalletArrival("exhaust-swarm", w1, "Distribution", 250000, 10, 10);
      yield* store.recordWalletArrival("exhaust-swarm", w2, "Distribution", 150000, 50, 50);
      yield* store.recordWalletArrival("exhaust-swarm", w3, "Distribution", 100000, 90, 90);
      const confirmed = yield* store.promoteSwarmWithReceipt("exhaust-swarm", gate, 150);

      // Out-of-range outcomeReturnBps (-10001 and 1000001) must fail closeSwarmOutcome with Rejected
      for (const badReturnBps of [-10001, 1000001]) {
        const outOfRangeClose = yield* Effect.exit(
          store.send("exhaust-swarm", {
            type: "closeSwarmOutcome",
            outcomeReturnBps: badReturnBps,
            now: 1850,
          }),
        );
        expect(Exit.isFailure(outOfRangeClose)).toBe(true);
        if (Exit.isFailure(outOfRangeClose)) {
          expect(
            outOfRangeClose.cause.reasons[0]?._tag === "Fail" &&
              outOfRangeClose.cause.reasons[0].error._tag,
          ).toBe("Rejected");
        }
      }

      const exhausted = yield* store.send("exhaust-swarm", {
        type: "closeSwarmOutcome",
        outcomeReturnBps: 2450,
        now: 1900,
      });
      expect(exhausted.phase).toBe("Exhausted");
      expect(exhausted.entryPriceMicroUsd).toBe(confirmed.state.entryPriceMicroUsd);
      expect(exhausted.confirmedAt).toBe(confirmed.state.confirmedAt);
      expect(exhausted.signalHash).toBe(confirmed.state.signalHash);
      expect(exhausted.outcomeRecorded).toBe(true);
      expect(exhausted.outcomeReturnBps).toBe(2450);

      const postExhaustEdit = yield* Effect.exit(
        store.send("exhaust-swarm", {
          type: "haltSwarm",
          outcomeReturnBps: -5000,
          now: 2000,
        }),
      );
      expect(Exit.isFailure(postExhaustEdit)).toBe(true);

      yield* store.recordWalletArrival("halt-swarm", w1, "Distribution", 250000, 10, 10);
      yield* store.recordWalletArrival("halt-swarm", w2, "Distribution", 150000, 50, 50);
      yield* store.recordWalletArrival("halt-swarm", w3, "Distribution", 100000, 90, 90);
      const confirmedHalt = yield* store.promoteSwarmWithReceipt("halt-swarm", gate, 150);
      const halted = yield* store.send("halt-swarm", {
        type: "haltSwarm",
        outcomeReturnBps: -4200,
        now: 1900,
      });
      expect(halted.phase).toBe("Invalidated");
      expect(halted.proofWallIndex).toBe(1);
      expect(halted.entryPriceMicroUsd).toBe(confirmedHalt.state.entryPriceMicroUsd);
      expect(halted.outcomeRecorded).toBe(true);
      expect(halted.outcomeReturnBps).toBe(-4200);

      const wall = yield* store.getProofWall();
      expect(wall.length).toBe(2);
      expect(wall[0]?.phase).toBe("Exhausted");
      expect(wall[0]?.outcomeReturnBps).toBe(2450);
      expect(wall[1]?.phase).toBe("Invalidated");
      expect(wall[1]?.outcomeReturnBps).toBe(-4200);

      // Snapshot & listFormations
      expect(yield* store.snapshotFormation("nonexistent-key")).toBeNull();
      const exhaustSnap = yield* store.snapshotFormation("exhaust-swarm");
      expect(exhaustSnap).not.toBeNull();
      expect(exhaustSnap?.state.phase).toBe("Exhausted");
      expect(exhaustSnap?.seenWalletHashes.length).toBe(3);
      expect(exhaustSnap?.seenClusterHashes.length).toBe(3);

      const listed = yield* store.listFormations();
      expect(listed.length).toBe(3);

      // Rehydrate valid state into a new key and reject corrupted state with NotAState
      const rehydrated = yield* store.rehydrateFormation(
        "rehydrated-swarm",
        exhaustSnap!.state,
        exhaustSnap!.seenWalletHashes,
        exhaustSnap!.seenClusterHashes,
      );
      expect(rehydrated.phase).toBe("Exhausted");
      expect(rehydrated.proofWallIndex).toBe(1);
      expect(rehydrated.outcomeReturnBps).toBe(2450);

      const corrupted = yield* Effect.exit(
        store.rehydrateFormation(
          "corrupted-swarm",
          {
            ...exhaustSnap!.state,
            phase: "Confirmed",
            independentClusters: 1, // violates alwaysClusterCountersConsistent!
          },
          [],
          [],
        ),
      );
      expect(Exit.isFailure(corrupted)).toBe(true);
      if (Exit.isFailure(corrupted)) {
        expect(corrupted.cause.reasons[0]?._tag === "Fail" && corrupted.cause.reasons[0].error._tag).toBe(
          "NotAState",
        );
      }
    }).pipe(Effect.provide(SwarmFormationStore.layer));

    await Effect.runPromise(program);
  });

  it("never evicts Confirmed, Exhausted, or proofWallIndex > 0 formations during bounded LRU eviction", async () => {
    const program = Effect.gen(function* () {
      const store = yield* SwarmFormationStore;

      const w1 = yield* buildValidatedSmartWallet({
        walletAddress: "EvictW11111111111111111111111111111111111111",
        funderClusterId: "evict-c1",
        decidedTokens: 20,
        realizedPnlCents: 1000000,
        profitFactorBps: 16000,
        anomalousBps: 50,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w2 = yield* buildValidatedSmartWallet({
        walletAddress: "EvictW22222222222222222222222222222222222222",
        funderClusterId: "evict-c2",
        decidedTokens: 21,
        realizedPnlCents: 1100000,
        profitFactorBps: 16500,
        anomalousBps: 60,
        ...CLEAN_BOT_DEFAULTS,
      });
      const w3 = yield* buildValidatedSmartWallet({
        walletAddress: "EvictW33333333333333333333333333333333333333",
        funderClusterId: "evict-c3",
        decidedTokens: 22,
        realizedPnlCents: 1200000,
        profitFactorBps: 17000,
        anomalousBps: 70,
        ...CLEAN_BOT_DEFAULTS,
      });
      const gate = yield* buildValidatedLiquidityGate({
        tokenMint: TOKEN_MINT,
        poolAddress: POOL_ADDR,
        direction: "Accumulation",
        poolReserveCents: 25000000,
        roundTripImpactBps: 80,
        token2022: {
          defaultAccountStateFrozen: false,
          paused: false,
          nonTransferable: false,
          transferHookProgramId: null,
          transferFeeBps: 0,
        },
        entryPriceMicroUsd: 1500000,
        confirmedAt: 200,
      });

      // Promote key-confirmed so it sits at head of map (oldest entry)
      yield* store.recordWalletArrival("key-confirmed", w1, "Accumulation", 250000, 100, 100);
      yield* store.recordWalletArrival("key-confirmed", w2, "Accumulation", 150000, 120, 120);
      yield* store.recordWalletArrival("key-confirmed", w3, "Accumulation", 100000, 140, 140);
      yield* store.promoteSwarmWithReceipt("key-confirmed", gate, 200);

      // Add a Watching key (fills cap=2)
      yield* store.recordWalletArrival("key-watching", w1, "Accumulation", 250000, 210, 210);

      // Adding a 3rd key must evict key-watching, NOT key-confirmed
      yield* store.recordWalletArrival("key-watching-2", w1, "Accumulation", 250000, 220, 220);
      expect((yield* store.snapshotFormation("key-confirmed"))?.state.phase).toBe("Confirmed");
      expect(yield* store.snapshotFormation("key-watching")).toBeNull();
      expect((yield* store.snapshotFormation("key-watching-2"))?.state.phase).toBe("Watching");

      // Promote key-watching-2 and close to Exhausted; now both entries are protected
      yield* store.recordWalletArrival("key-watching-2", w2, "Accumulation", 150000, 230, 230);
      yield* store.recordWalletArrival("key-watching-2", w3, "Accumulation", 100000, 240, 240);
      yield* store.promoteSwarmWithReceipt("key-watching-2", gate, 250);
      yield* store.send("key-watching-2", {
        type: "closeSwarmOutcome",
        outcomeReturnBps: 1500,
        now: 300,
      });

      // Adding another key when all existing keys are protected must keep both protected keys intact
      yield* store.recordWalletArrival("key-extra", w1, "Accumulation", 250000, 310, 310);
      expect((yield* store.snapshotFormation("key-confirmed"))?.state.phase).toBe("Confirmed");
      expect((yield* store.snapshotFormation("key-watching-2"))?.state.phase).toBe("Exhausted");
      expect((yield* store.snapshotFormation("key-extra"))?.state.phase).toBe("Watching");
    }).pipe(Effect.provide(SwarmFormationStore.makeLayer(2)));

    await Effect.runPromise(program);
  });
});
