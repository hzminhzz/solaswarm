import http from "node:http";
import { buildValidatedSmartWallet } from "@solaswarm/swarm-machine";
import { Effect, Exit, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { AppConfig, type AppConfigShape } from "../src/config.ts";
import { orderDecidedTokens } from "../src/domain/diagnostics.ts";
import {
  BASE_AND_ROUTING_MINTS,
  classifyWalletBehavior,
  clusterWalletsByFunder,
  isBaseOrRoutingAsset,
  KNOWN_SOLANA_CEX_ADDRESSES,
  scoreSmartWallet,
  toMachineEpistemicVerdict,
} from "../src/domain/scoring.ts";
import type { OnchainTradesPage, WalletPnlResult } from "../src/services/coingecko.ts";
import {
  extractFirstFunderFromParsedTransaction,
  SolanaRpcClient,
  SPL_TOKEN_PROGRAM_ADDRESS,
  type FirstFunderResult,
  type WalletTokenAccountRow,
} from "../src/services/solana-rpc.ts";

const TEST_NOW_SEC = Math.floor(Date.parse("2026-12-08T18:00:00Z") / 1000);
const VERIFIED_EMPTY_RPC_OPTS = { rpcHeldBalances: [] as ReadonlyArray<WalletTokenAccountRow>, nowSec: TEST_NOW_SEC };

function makeTokenStats(wins: number, winUsd: number, losses: number, lossUsd: number) {
  const stats = [];
  for (let i = 0; i < wins; i++) {
    stats.push({
      network: "solana",
      address: `WinMint${i}`,
      name: `Win ${i}`,
      symbol: `W${i}`,
      decimals: 6,
      realizedPnlUsd: winUsd,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 1,
      averageSellPriceUsd: 1.5,
      totalBuyCount: 2,
      totalSellCount: 2,
      totalBuyTokenAmount: 1000,
      totalSellTokenAmount: 1000,
      totalBuyUsd: 1000,
      totalSellUsd: 1000 + winUsd,
    });
  }
  for (let i = 0; i < losses; i++) {
    const buyUsd = lossUsd + 1000;
    stats.push({
      network: "solana",
      address: `LossMint${i}`,
      name: `Loss ${i}`,
      symbol: `L${i}`,
      decimals: 6,
      realizedPnlUsd: -lossUsd,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: buyUsd / 1000,
      averageSellPriceUsd: 1,
      totalBuyCount: 2,
      totalSellCount: 2,
      totalBuyTokenAmount: 1000,
      totalSellTokenAmount: 1000,
      totalBuyUsd: buyUsd,
      totalSellUsd: 1000,
    });
  }
  return stats;
}

function makeSwingTrades(
  total: number,
  anomalous: number,
  holdSec = 7200,
  opts?: { readonly sellVolumeUsd?: number; readonly buyVolumeUsd?: number; readonly baseIso?: string },
): OnchainTradesPage {
  const baseMs = Date.parse(opts?.baseIso ?? "2026-12-03T10:00:00Z");
  const buyVol = opts?.buyVolumeUsd ?? 1500;
  const sellVol = opts?.sellVolumeUsd ?? 2100;
  return {
    nextCursor: null,
    trades: Array.from({ length: total }, (_, idx) => {
      const pairIdx = Math.floor(idx / 2);
      const isBuy = idx % 2 === 0;
      const offsetSec = pairIdx * (holdSec + 3600) + (isBuy ? 0 : holdSec);
      return {
        id: `t${idx}`,
        poolAddress: `pool${pairIdx % 5}`,
        poolDex: "orca",
        blockNumber: 478500000 + offsetSec * 2,
        blockTimestamp: new Date(baseMs + offsetSec * 1000).toISOString(),
        txHash: `sig${idx}`,
        txFromAddress: "Wallet11111111111111111111111111111111111111",
        kind: isBuy ? ("buy" as const) : ("sell" as const),
        fromTokenAddress: isBuy ? "SOL" : `TokenMint${pairIdx % 5}`,
        toTokenAddress: isBuy ? `TokenMint${pairIdx % 5}` : "SOL",
        fromTokenAmount: 10,
        toTokenAmount: 10,
        priceFromInUsd: isBuy ? buyVol / 10 : sellVol / 10,
        priceToInUsd: isBuy ? buyVol / 10 : sellVol / 10,
        volumeInUsd: isBuy ? buyVol : sellVol,
        isAnomalous: idx < anomalous,
      };
    }),
  };
}

describe("PnL-gated smart-money scoring, anti-bot defense, and Sybil funder clustering", () => {
  it("blocks HyprSwarm negative-skew high-WR trap (0xPanther8135: 85.3% WR, -$663,799.16 PnL) from Proven status", async () => {
    const pantherPnl: WalletPnlResult = {
      walletAddress: "Panther8135TrapWallet11111111111111111111111",
      totalRealizedPnlUsd: -663799.16,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 34,
      tokenStats: makeTokenStats(29, 12000, 5, 202359.832),
    };
    const score = scoreSmartWallet(pantherPnl, makeSwingTrades(40, 0), undefined, null, VERIFIED_EMPTY_RPC_OPTS);

    expect(score.winRate).toBeCloseTo(29 / 34, 3);
    expect(score.realizedPnlUsd).toBeLessThan(0);
    expect(score.proven).toBe(false);
    expect(score.epistemicVerdict).toBe("FAIL");
    expect(score.skillScore).toBeLessThanOrEqual(1499);
    expect(score.leakArchetype).toBe("negative_skew_high_wr");

    const boundaryExit = await Effect.runPromise(
      Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: score.walletAddress,
          funderClusterId: `wallet:${score.walletAddress}`,
          decidedTokens: score.decidedTokens,
          realizedPnlCents: score.realizedPnlCents,
          profitFactorBps: score.profitFactorBps,
          anomalousBps: score.anomalousBps,
          isMarketMakerOrArb: score.isMarketMakerOrArb,
          avgHoldSec: score.avgHoldSec ?? -1,
          tradesPerDay: score.tradesPerDay ?? -1,
          epistemicVerdict: toMachineEpistemicVerdict(score.epistemicVerdict),
          ledgerCoverageBps: score.ledgerCoverageBps,
          top1ConcentrationBps: score.top1ConcentrationBps,
          recentClosedLots14d: score.recentClosedLots14d,
          g2CurrencyPass: score.g2CurrencyPass,
          heldBagDrawdownBps: score.heldBagDrawdownBps ?? -1,
        }),
      ),
    );
    expect(Exit.isFailure(boundaryExit)).toBe(true);
  });

  it("rejects high-anomalous MEV/wash wallets and low-sample wallets, while passing qualified PnL-gated human wallets into ValidSmartWallet", async () => {
    const mevScore = scoreSmartWallet(
      {
        walletAddress: "MevBotWallet11111111111111111111111111111111",
        totalRealizedPnlUsd: 95000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 10000, 5, 11000),
      },
      makeSwingTrades(20, 4),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(mevScore.anomalousBps).toBe(2000);
    expect(mevScore.proven).toBe(false);
    expect(mevScore.epistemicVerdict).toBe("FAIL");
    expect(mevScore.leakArchetype).toBe("mev_or_anomalous_flow");

    const lowSampleScore = scoreSmartWallet(
      {
        walletAddress: "SmallSampleWallet111111111111111111111111111",
        totalRealizedPnlUsd: 50000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 10,
        tokenStats: makeTokenStats(8, 8000, 2, 7000),
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(lowSampleScore.proven).toBe(false);
    expect(lowSampleScore.epistemicVerdict).toBe("UNMEASURED");
    expect(lowSampleScore.leakArchetype).toBe("insufficient_sample");

    const eliteScore = scoreSmartWallet(
      {
        walletAddress: "EliteSmartWallet1111111111111111111111111111",
        totalRealizedPnlUsd: 185000,
        totalUnrealizedPnlUsd: 24000,
        totalTokens: 25,
        tokenStats: makeTokenStats(18, 15000, 7, 12142.85),
      },
      makeSwingTrades(40, 1),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(eliteScore.proven).toBe(true);
    expect(eliteScore.epistemicVerdict).toBe("ACTIVE_VERIFIED");
    expect(eliteScore.isMarketMakerOrArb).toBe(false);
    expect(eliteScore.avgHoldSec).toBe(7200);
    expect(eliteScore.measuredHoldSec).toBe(7200);
    expect(eliteScore.leakArchetype).toBe("clean_edge");
    expect(eliteScore.tier === "A" || eliteScore.tier === "B").toBe(true);

    const validated = await Effect.runPromise(
      buildValidatedSmartWallet({
        walletAddress: eliteScore.walletAddress,
        funderClusterId: "funder:Root111",
        decidedTokens: eliteScore.decidedTokens,
        realizedPnlCents: eliteScore.realizedPnlCents,
        profitFactorBps: eliteScore.profitFactorBps,
        anomalousBps: eliteScore.anomalousBps,
        isMarketMakerOrArb: eliteScore.isMarketMakerOrArb,
        avgHoldSec: eliteScore.avgHoldSec!,
        tradesPerDay: eliteScore.tradesPerDay!,
        epistemicVerdict: toMachineEpistemicVerdict(eliteScore.epistemicVerdict),
        ledgerCoverageBps: eliteScore.ledgerCoverageBps,
        top1ConcentrationBps: eliteScore.top1ConcentrationBps,
        recentClosedLots14d: eliteScore.recentClosedLots14d,
        g2CurrencyPass: eliteScore.g2CurrencyPass,
        heldBagDrawdownBps: eliteScore.heldBagDrawdownBps!,
      }),
    );
    // Exact matched-lot sum: 18 * $15,000 - 7 * $12,142.85 = $185,000.05
    expect(validated.realizedPnlCents).toBe(18500005);
  });

  it("applies algebraic tail-loss correction and returns profitFactor=null (UNMEASURED, NEVER 2.0) when truncated with zero visible loss", () => {
    // 500 total tokens, only top 25 winners returned ($250k gross profit, $0 visible loss),
    // but wallet-wide totalRealizedPnlUsd is only $25k => $225k hidden tail losses!
    const truncatedWallet: WalletPnlResult = {
      walletAddress: "TruncatedTailLossWallet111111111111111111111",
      totalRealizedPnlUsd: 25_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 500,
      tokenStats: makeTokenStats(25, 10_000, 0, 0),
    };
    const score = scoreSmartWallet(
      truncatedWallet,
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );

    expect(score.missingTailLossUsd).toBeCloseTo(225_000, 2);
    expect(score.profitFactor).not.toBeNull();
    expect(score.profitFactor!).toBeCloseTo(250_000 / 225_000, 4);
    expect(score.profitFactor!).toBeLessThan(1.25);
    expect(score.proven).toBe(false);
    expect(score.epistemicVerdict).toBe("FAIL");
    expect(score.leakArchetype).toBe("weak_profit_factor");

    // When truncated with zero algebraic missing loss (effectiveGrossLossUsd === 0),
    // NEVER fabricate profitFactor=2.0 -> return null and fail closed to UNMEASURED.
    const truncatedNoLoss: WalletPnlResult = {
      walletAddress: "TruncatedNoLossWallet11111111111111111111111",
      totalRealizedPnlUsd: 260_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 60,
      tokenStats: makeTokenStats(25, 10_000, 0, 0),
    };
    const unmeasuredScore = scoreSmartWallet(
      truncatedNoLoss,
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(unmeasuredScore.missingTailLossUsd).toBe(0);
    expect(unmeasuredScore.profitFactor).toBeNull();
    expect(unmeasuredScore.epistemicVerdict).toBe("UNMEASURED");
    expect(unmeasuredScore.proven).toBe(false);
  });

  it("rejects Wintermute label, thin-spread MM, atomic arb bots, same-block flippers, and HFT velocity as BOT_OR_ARB while routing low coverage to PARTIAL_OFF_DEX (never bot)", async () => {
    const basePnl: WalletPnlResult = {
      walletAddress: "MfDuWeqSHEqTFVYZ7LoexgAK9dxk7cy4DFJWjWMGVWa",
      totalRealizedPnlUsd: 400_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 20,
      tokenStats: makeTokenStats(16, 30_000, 4, 20_000),
    };

    // 1. Entity label denylist (Wintermute)
    const wintermuteLabeled = scoreSmartWallet(
      basePnl,
      makeSwingTrades(20, 0),
      undefined,
      "Wintermute Market Maker",
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(wintermuteLabeled.isMarketMakerOrArb).toBe(true);
    expect(wintermuteLabeled.epistemicVerdict).toBe("BOT_OR_ARB");
    expect(wintermuteLabeled.botSignals).toContain("entity_denylist_label");
    expect(wintermuteLabeled.proven).toBe(false);
    expect(wintermuteLabeled.leakArchetype).toBe("market_maker_or_arb_bot");

    const wmExit = await Effect.runPromise(
      Effect.exit(
        buildValidatedSmartWallet({
          walletAddress: wintermuteLabeled.walletAddress,
          funderClusterId: `wallet:${wintermuteLabeled.walletAddress}`,
          decidedTokens: wintermuteLabeled.decidedTokens,
          realizedPnlCents: wintermuteLabeled.realizedPnlCents,
          profitFactorBps: wintermuteLabeled.profitFactorBps,
          anomalousBps: wintermuteLabeled.anomalousBps,
          isMarketMakerOrArb: wintermuteLabeled.isMarketMakerOrArb,
          avgHoldSec: wintermuteLabeled.avgHoldSec ?? -1,
          tradesPerDay: wintermuteLabeled.tradesPerDay ?? -1,
          epistemicVerdict: toMachineEpistemicVerdict(wintermuteLabeled.epistemicVerdict),
          ledgerCoverageBps: wintermuteLabeled.ledgerCoverageBps,
          top1ConcentrationBps: wintermuteLabeled.top1ConcentrationBps,
          recentClosedLots14d: wintermuteLabeled.recentClosedLots14d,
          g2CurrencyPass: wintermuteLabeled.g2CurrencyPass,
          heldBagDrawdownBps: wintermuteLabeled.heldBagDrawdownBps ?? -1,
        }),
      ),
    );
    expect(Exit.isFailure(wmExit)).toBe(true);

    // 2. Partial off-DEX inventory (ledgerCoverageBps < 6500) -> PARTIAL_OFF_DEX, NOT BOT_OR_ARB!
    const partialOffDexStats = makeTokenStats(16, 20_000, 4, 10_000).map((s, idx) =>
      idx < 10
        ? { ...s, totalBuyTokenAmount: 1000, totalSellTokenAmount: 4000, totalBuyUsd: 1000, totalSellUsd: 21_000, realizedPnlUsd: 20_000 }
        : s,
    );
    const offDexScore = scoreSmartWallet(
      { ...basePnl, tokenStats: partialOffDexStats, totalRealizedPnlUsd: 280_000 },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(offDexScore.ledgerCoverageBps).toBeLessThan(6500);
    expect(offDexScore.offDexTaintPct).toBeGreaterThan(0.35);
    expect(offDexScore.epistemicVerdict).toBe("PARTIAL_OFF_DEX");
    expect(offDexScore.isMarketMakerOrArb).toBe(false);
    expect(offDexScore.botSignals).not.toContain("off_dex_inventory_taint");
    expect(offDexScore.proven).toBe(false);

    // 3. Thin-spread / hyper-turnover MM
    const mmStats = makeTokenStats(16, 1000, 4, 500).map((s, idx) =>
      idx === 0 ? { ...s, totalBuyCount: 3000, totalSellCount: 2500 } : s,
    );
    const thinMmScore = scoreSmartWallet(
      { ...basePnl, tokenStats: mmStats, totalRealizedPnlUsd: 14_000 },
      makeSwingTrades(20, 0),
    );
    expect(thinMmScore.botSignals).toContain("thin_spread_market_maker");
    expect(thinMmScore.isMarketMakerOrArb).toBe(true);
    expect(thinMmScore.proven).toBe(false);

    // 4. Atomic arb bot (same txHash has both buy & sell > 5% of trades)
    const atomicTrades: OnchainTradesPage = {
      nextCursor: null,
      trades: [
        ...makeSwingTrades(16, 0).trades,
        {
          id: "arb1",
          poolAddress: "poolA",
          poolDex: "orca",
          blockNumber: 500000100,
          blockTimestamp: "2026-12-07T12:00:00Z",
          txHash: "atomicTxHash1",
          txFromAddress: basePnl.walletAddress,
          kind: "buy",
          fromTokenAddress: "SOL",
          toTokenAddress: "ARBTOKEN",
          fromTokenAmount: 10,
          toTokenAmount: 100,
          priceFromInUsd: 200,
          priceToInUsd: 20,
          volumeInUsd: 2000,
          isAnomalous: false,
        },
        {
          id: "arb2",
          poolAddress: "poolB",
          poolDex: "raydium",
          blockNumber: 500000100,
          blockTimestamp: "2026-12-07T12:00:00Z",
          txHash: "atomicTxHash1",
          txFromAddress: basePnl.walletAddress,
          kind: "sell",
          fromTokenAddress: "ARBTOKEN",
          toTokenAddress: "SOL",
          fromTokenAmount: 100,
          toTokenAmount: 10.1,
          priceFromInUsd: 20.2,
          priceToInUsd: 200,
          volumeInUsd: 2020,
          isAnomalous: false,
        },
      ],
    };
    const atomicScore = scoreSmartWallet(basePnl, atomicTrades);
    expect(atomicScore.botSignals).toContain("atomic_arb_bot");
    expect(atomicScore.isMarketMakerOrArb).toBe(true);
    expect(atomicScore.proven).toBe(false);

    // 5. Same-block / <=5s rapid flipper (> 10%)
    const flipperScore = scoreSmartWallet(basePnl, makeSwingTrades(20, 0, 2));
    expect(flipperScore.botSignals).toContain("same_block_flipper");
    expect(flipperScore.avgHoldSec).toBeLessThan(300);
    expect(flipperScore.isMarketMakerOrArb).toBe(true);
    expect(flipperScore.proven).toBe(false);

    // 6. HFT velocity (> 200 trades/day)
    const hftBehavior = classifyWalletBehavior(basePnl, makeSwingTrades(220, 0, 100));
    // Ensure timestamps span <= 1 day for HFT check
    const denseBaseMs = Date.parse("2026-12-07T00:00:00Z");
    const denseTrades: OnchainTradesPage = {
      nextCursor: null,
      trades: Array.from({ length: 240 }, (_, i) => ({
        id: `hft${i}`,
        poolAddress: "pool1",
        poolDex: "orca",
        blockNumber: 480000000 + i * 10,
        blockTimestamp: new Date(denseBaseMs + i * 300_000).toISOString(),
        txHash: `hftsig${i}`,
        txFromAddress: basePnl.walletAddress,
        kind: "buy" as const,
        fromTokenAddress: "SOL",
        toTokenAddress: `Mint${i}`,
        fromTokenAmount: 1,
        toTokenAmount: 10,
        priceFromInUsd: 200,
        priceToInUsd: 20,
        volumeInUsd: 200,
        isAnomalous: false,
      })),
    };
    const hftScore = scoreSmartWallet(basePnl, denseTrades);
    expect(hftBehavior.avgHoldSec).toBe(100);
    expect(hftScore.tradesPerDay).toBeGreaterThan(200);
    expect(hftScore.botSignals).toContain("hft_velocity");
    expect(hftScore.proven).toBe(false);
  });

  it("collapses depth-2 shared root funders, exempts CEX hot wallets, and clusters mature SPL counterparties & tight co-arrivals", () => {
    const binance2 = [...KNOWN_SOLANA_CEX_ADDRESSES][0]!;
    const funderResults: FirstFunderResult[] = [
      {
        walletAddress: "W1",
        funderAddress: "RelayA",
        rootFunderAddress: "PrivateMasterRoot111",
        hopChain: ["RelayA", "PrivateMasterRoot111"],
        fundingSignature: "sig1",
        fundingBlockTime: 1700000000,
        fundingLamports: "1000000000",
        historyTruncated: false,
        signaturesScanned: 42,
        method: "system_instruction",
      },
      {
        walletAddress: "W2",
        funderAddress: "RelayB",
        rootFunderAddress: "PrivateMasterRoot111",
        hopChain: ["RelayB", "PrivateMasterRoot111"],
        fundingSignature: "sig2",
        fundingBlockTime: 1700000100,
        fundingLamports: "1000000000",
        historyTruncated: false,
        signaturesScanned: 30,
        method: "system_instruction",
      },
      {
        walletAddress: "W3",
        funderAddress: binance2,
        rootFunderAddress: binance2,
        hopChain: [binance2],
        fundingSignature: "sig3",
        fundingBlockTime: 1700000200,
        fundingLamports: "5000000000",
        historyTruncated: false,
        signaturesScanned: 80,
        method: "system_instruction",
      },
      {
        walletAddress: "W4",
        funderAddress: binance2,
        rootFunderAddress: binance2,
        hopChain: [binance2],
        fundingSignature: "sig4",
        fundingBlockTime: 1700000300,
        fundingLamports: "5000000000",
        historyTruncated: false,
        signaturesScanned: 90,
        method: "system_instruction",
      },
      {
        walletAddress: "MatureA",
        funderAddress: null,
        rootFunderAddress: null,
        hopChain: [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: true,
        signaturesScanned: 3000,
        method: "truncated_mature",
      },
      {
        walletAddress: "MatureB",
        funderAddress: null,
        rootFunderAddress: null,
        hopChain: [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: true,
        signaturesScanned: 3000,
        method: "truncated_mature",
      },
      {
        walletAddress: "CoArrive1",
        funderAddress: null,
        rootFunderAddress: null,
        hopChain: [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: true,
        signaturesScanned: 3000,
        method: "truncated_mature",
      },
      {
        walletAddress: "CoArrive2",
        funderAddress: null,
        rootFunderAddress: null,
        hopChain: [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: true,
        signaturesScanned: 3000,
        method: "truncated_mature",
      },
    ];

    const summary = clusterWalletsByFunder(funderResults, new Map(), {
      sharedCounterparties: new Map([
        ["MatureA", new Set(["PrivateSplMiddleman999", binance2])],
        ["MatureB", new Set(["PrivateSplMiddleman999"])],
      ]),
      arrivalSnapshots: new Map([
        ["CoArrive1", { ts: 1_765_000_000, volumeUsd: 10_000 }],
        ["CoArrive2", { ts: 1_765_000_010, volumeUsd: 10_300 }],
      ]),
    });

    // 8 wallets -> W1+W2 (1), W3 (1), W4 (1), MatureA+MatureB (1), CoArrive1+CoArrive2 (1) = 5 clusters, 3 Sybils
    expect(summary.independentClusterCount).toBe(5);
    expect(summary.sybilFlaggedCount).toBe(3);
    expect(summary.assignments[0]?.funderClusterId).toBe("funder:PrivateMasterRoot111");
    expect(summary.assignments[1]?.funderClusterId).toBe("funder:PrivateMasterRoot111");
    expect(summary.assignments[1]?.sybilDuplicateCluster).toBe(true);
    expect(summary.assignments[2]?.sharedCexFunder).toBe(true);
    expect(summary.assignments[3]?.sybilDuplicateCluster).toBe(false);
    expect(summary.assignments[4]?.funderClusterId).toBe("counterparty:PrivateSplMiddleman999");
    expect(summary.assignments[5]?.funderClusterId).toBe("counterparty:PrivateSplMiddleman999");
    expect(summary.assignments[5]?.sybilDuplicateCluster).toBe(true);
    expect(summary.assignments[6]?.funderClusterId).toBe("coarrival:CoArrive1");
    expect(summary.assignments[7]?.funderClusterId).toBe("coarrival:CoArrive1");
    expect(summary.assignments[7]?.sybilDuplicateCluster).toBe(true);
  });

  it("extracts first SOL funder from both System Program transfer instructions and balance-delta fallback", () => {
    const sysResult = extractFirstFunderFromParsedTransaction(
      {
        transaction: {
          message: {
            instructions: [
              {
                program: "system",
                parsed: {
                  type: "transfer",
                  info: {
                    source: "RootFunderAAA",
                    destination: "TargetWalletBBB",
                    lamports: 250000000,
                  },
                },
              },
            ],
          },
        },
        meta: {},
      },
      "TargetWalletBBB",
    );
    expect(sysResult.funderAddress).toBe("RootFunderAAA");
    expect(sysResult.method).toBe("system_instruction");

    const deltaResult = extractFirstFunderFromParsedTransaction(
      {
        transaction: {
          message: {
            instructions: [],
            accountKeys: [{ pubkey: "DeltaFunderCCC" }, { pubkey: "TargetWalletBBB" }],
          },
        },
        meta: {
          preBalances: [5000000000, 0],
          postBalances: [3999995000, 1000000000],
        },
      },
      "TargetWalletBBB",
    );
    expect(deltaResult.funderAddress).toBe("DeltaFunderCCC");
    expect(deltaResult.method).toBe("balance_delta");
    expect(deltaResult.fundingLamports).toBe("1000000000");
  });

  it("exempts base/quote/LST off-DEX sales from off_dex_inventory_taint while catching non-base memecoin deployer dumps", () => {
    expect(BASE_AND_ROUTING_MINTS.has("So11111111111111111111111111111111111111112")).toBe(true);
    expect(isBaseOrRoutingAsset("J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", "JitoSOL")).toBe(
      true,
    );
    expect(isBaseOrRoutingAsset("", "jupSOL")).toBe(true);
    expect(isBaseOrRoutingAsset("FakeUsdcSpoofMint1111111111111111111111111", "USDC")).toBe(false);
    expect(isBaseOrRoutingAsset("BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85", "BNSOL")).toBe(
      true,
    );
    expect(isBaseOrRoutingAsset("MemeDeployMint1111111111111111111111111111", "MEME")).toBe(false);

    const baseOffDexAssets = [
      {
        address: "So11111111111111111111111111111111111111112",
        name: "Wrapped SOL",
        symbol: "SOL",
      },
      {
        address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        name: "USD Coin",
        symbol: "USDC",
      },
      {
        address: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
        name: "Jito Staked SOL",
        symbol: "JitoSOL",
      },
      {
        address: "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",
        name: "Jupiter Staked SOL",
        symbol: "JupSOL",
      },
      {
        address: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
        name: "Global Dollar",
        symbol: "USDG",
      },
      {
        address: "kySo1nETpsZE2NWe5vj2C64mPSciH1SppmHb4XieQ7B",
        name: "Kyros Restaked SOL",
        symbol: "kySOL",
      },
    ].map((asset) => ({
      network: "solana",
      address: asset.address,
      name: asset.name,
      symbol: asset.symbol,
      decimals: 6,
      realizedPnlUsd: 60_000,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 0,
      averageSellPriceUsd: 1,
      totalBuyCount: 0,
      totalSellCount: 5,
      totalBuyTokenAmount: 0,
      totalSellTokenAmount: 60_000,
      totalBuyUsd: 0,
      totalSellUsd: 60_000,
    }));

    const humanWithBaseOffDexSales = scoreSmartWallet(
      {
        walletAddress: "HumanWithLstSales111111111111111111111111111",
        totalRealizedPnlUsd: 460_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 26,
        tokenStats: [...makeTokenStats(15, 10_000, 5, 10_000), ...baseOffDexAssets],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(humanWithBaseOffDexSales.offDexTaintPct).toBe(0);
    expect(humanWithBaseOffDexSales.ledgerCoverageBps).toBe(10_000);
    expect(humanWithBaseOffDexSales.botSignals).not.toContain("off_dex_inventory_taint");
    expect(humanWithBaseOffDexSales.isMarketMakerOrArb).toBe(false);
    expect(humanWithBaseOffDexSales.epistemicVerdict).toBe("ACTIVE_VERIFIED");
    expect(humanWithBaseOffDexSales.proven).toBe(true);

    // Non-base memecoin deployer dump (> 35% of non-base gross profit) routes to PARTIAL_OFF_DEX (NEVER BOT_OR_ARB)
    const memecoinDeployerDump = {
      network: "solana",
      address: "RugMemeDeployerMint1111111111111111111111111",
      name: "RugMeme",
      symbol: "RUGM",
      decimals: 6,
      realizedPnlUsd: 100_000,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 0,
      averageSellPriceUsd: 0.1,
      totalBuyCount: 0,
      totalSellCount: 12,
      totalBuyTokenAmount: 0,
      totalSellTokenAmount: 1_000_000,
      totalBuyUsd: 0,
      totalSellUsd: 100_000,
    };
    const deployerScore = scoreSmartWallet(
      {
        walletAddress: "MemeDeployerWallet11111111111111111111111111",
        totalRealizedPnlUsd: 200_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 21,
        tokenStats: [...makeTokenStats(15, 10_000, 5, 10_000), memecoinDeployerDump],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    // 150_000 / (150_000 + 100_000) = 6000 bps (< 6500 -> PARTIAL_OFF_DEX)
    expect(deployerScore.ledgerCoverageBps).toBe(6000);
    expect(deployerScore.offDexTaintPct).toBeCloseTo(0.4, 4);
    expect(deployerScore.epistemicVerdict).toBe("PARTIAL_OFF_DEX");
    expect(deployerScore.isMarketMakerOrArb).toBe(false);
    expect(deployerScore.botSignals).not.toContain("off_dex_inventory_taint");
    expect(deployerScore.proven).toBe(false);

    // Scam deployer dumping a non-canonical fake-mint token spoofed with symbol "USDC" ALSO routes to PARTIAL_OFF_DEX
    const fakeUsdcSpoofDump = {
      network: "solana",
      address: "FakeUsdcSpoofMint1111111111111111111111111",
      name: "USD Coin",
      symbol: "USDC",
      decimals: 6,
      realizedPnlUsd: 100_000,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 0,
      averageSellPriceUsd: 1,
      totalBuyCount: 0,
      totalSellCount: 10,
      totalBuyTokenAmount: 0,
      totalSellTokenAmount: 100_000,
      totalBuyUsd: 0,
      totalSellUsd: 100_000,
    };
    const fakeUsdcDeployerScore = scoreSmartWallet(
      {
        walletAddress: "FakeUsdcDeployerWallet111111111111111111111",
        totalRealizedPnlUsd: 200_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 21,
        tokenStats: [...makeTokenStats(15, 10_000, 5, 10_000), fakeUsdcSpoofDump],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(fakeUsdcDeployerScore.ledgerCoverageBps).toBe(6000);
    expect(fakeUsdcDeployerScore.offDexTaintPct).toBeCloseTo(0.4, 4);
    expect(fakeUsdcDeployerScore.epistemicVerdict).toBe("PARTIAL_OFF_DEX");
    expect(fakeUsdcDeployerScore.isMarketMakerOrArb).toBe(false);
    expect(fakeUsdcDeployerScore.botSignals).not.toContain("off_dex_inventory_taint");
    expect(fakeUsdcDeployerScore.proven).toBe(false);
  });

  it("allows human cross-token Jupiter swaps and multi-hop USDG/jupSOL routes while still catching same-token non-base atomic arb", () => {
    const cleanPnl: WalletPnlResult = {
      walletAddress: "JupiterHumanWallet11111111111111111111111111",
      totalRealizedPnlUsd: 120_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 20,
      tokenStats: makeTokenStats(15, 12_000, 5, 12_000),
    };

    const USDG_MINT = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH";
    const JUPSOL_MINT = "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v";
    const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

    // Cross-token Jupiter swap (sell TokenA -> buy TokenB in same txHash) +
    // multi-hop Jupiter routes through USDG and jupSOL (sell ONYC -> buy USDG + sell USDG, and via jupSOL)
    const jupiterHumanTrades: OnchainTradesPage = {
      nextCursor: null,
      trades: [
        ...makeSwingTrades(10, 0, 7200).trades,
        // Cross-token swap in same txHash: sell TokenA -> buy TokenB
        {
          id: "cross1",
          poolAddress: "poolTokenA",
          poolDex: "orca",
          blockNumber: 500001000,
          blockTimestamp: "2026-12-07T10:00:00Z",
          txHash: "jupCrossSwapTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "sell",
          fromTokenAddress: "TokenAMint111111111111111111111111111111111",
          toTokenAddress: USDC_MINT,
          fromTokenAmount: 500,
          toTokenAmount: 1000,
          priceFromInUsd: 2,
          priceToInUsd: 1,
          volumeInUsd: 1000,
          isAnomalous: false,
        },
        {
          id: "cross2",
          poolAddress: "poolTokenB",
          poolDex: "raydium",
          blockNumber: 500001000,
          blockTimestamp: "2026-12-07T10:00:00Z",
          txHash: "jupCrossSwapTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "buy",
          fromTokenAddress: USDC_MINT,
          toTokenAddress: "TokenBMint111111111111111111111111111111111",
          fromTokenAmount: 1000,
          toTokenAmount: 250,
          priceFromInUsd: 1,
          priceToInUsd: 4,
          volumeInUsd: 1000,
          isAnomalous: false,
        },
        // Multi-hop route through USDG: sell ONYC -> buy USDG + sell USDG
        {
          id: "hop1",
          poolAddress: "poolOnycUsdg",
          poolDex: "meteora",
          blockNumber: 500002000,
          blockTimestamp: "2026-12-07T12:00:00Z",
          txHash: "jupMultiHopUsdgTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "sell",
          fromTokenAddress: "OnycTokenMint111111111111111111111111111111",
          toTokenAddress: USDG_MINT,
          fromTokenAmount: 200,
          toTokenAmount: 2000,
          priceFromInUsd: 10,
          priceToInUsd: 1,
          volumeInUsd: 2000,
          isAnomalous: false,
        },
        {
          id: "hop2",
          poolAddress: "poolOnycUsdg",
          poolDex: "meteora",
          blockNumber: 500002000,
          blockTimestamp: "2026-12-07T12:00:00Z",
          txHash: "jupMultiHopUsdgTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "buy",
          fromTokenAddress: "OnycTokenMint111111111111111111111111111111",
          toTokenAddress: USDG_MINT,
          fromTokenAmount: 200,
          toTokenAmount: 2000,
          priceFromInUsd: 10,
          priceToInUsd: 1,
          volumeInUsd: 2000,
          isAnomalous: false,
        },
        {
          id: "hop3",
          poolAddress: "poolUsdgUsdc",
          poolDex: "orca",
          blockNumber: 500002000,
          blockTimestamp: "2026-12-07T12:00:00Z",
          txHash: "jupMultiHopUsdgTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "sell",
          fromTokenAddress: USDG_MINT,
          toTokenAddress: USDC_MINT,
          fromTokenAmount: 2000,
          toTokenAmount: 2000,
          priceFromInUsd: 1,
          priceToInUsd: 1,
          volumeInUsd: 2000,
          isAnomalous: false,
        },
        // Multi-hop route through jupSOL: buy jupSOL + sell jupSOL in same txHash
        {
          id: "hop4",
          poolAddress: "poolJupSol1",
          poolDex: "orca",
          blockNumber: 500003000,
          blockTimestamp: "2026-12-07T14:00:00Z",
          txHash: "jupMultiHopJupSolTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "buy",
          fromTokenAddress: USDC_MINT,
          toTokenAddress: JUPSOL_MINT,
          fromTokenAmount: 2000,
          toTokenAmount: 10,
          priceFromInUsd: 1,
          priceToInUsd: 200,
          volumeInUsd: 2000,
          isAnomalous: false,
        },
        {
          id: "hop5",
          poolAddress: "poolJupSol2",
          poolDex: "raydium",
          blockNumber: 500003000,
          blockTimestamp: "2026-12-07T14:00:00Z",
          txHash: "jupMultiHopJupSolTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "sell",
          fromTokenAddress: JUPSOL_MINT,
          toTokenAddress: "TokenCMint111111111111111111111111111111111",
          fromTokenAmount: 10,
          toTokenAmount: 500,
          priceFromInUsd: 200,
          priceToInUsd: 4,
          volumeInUsd: 2000,
          isAnomalous: false,
        },
      ],
    };

    const humanScore = scoreSmartWallet(
      cleanPnl,
      jupiterHumanTrades,
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(humanScore.botSignals).not.toContain("atomic_arb_bot");
    expect(humanScore.botSignals).not.toContain("same_block_flipper");
    expect(humanScore.avgHoldSec).toBe(7200);
    expect(humanScore.isMarketMakerOrArb).toBe(false);
    expect(humanScore.epistemicVerdict).toBe("ACTIVE_VERIFIED");
    expect(humanScore.proven).toBe(true);

    // Same-token non-base atomic arb (buy ARBTOKEN + sell ARBTOKEN in same txHash) STILL triggers atomic_arb_bot
    const sameTokenArbTrades: OnchainTradesPage = {
      nextCursor: null,
      trades: [
        ...makeSwingTrades(10, 0, 7200).trades,
        {
          id: "sameArb1",
          poolAddress: "poolArb1",
          poolDex: "orca",
          blockNumber: 500004000,
          blockTimestamp: "2026-12-07T16:00:00Z",
          txHash: "sameTokenArbTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "buy",
          fromTokenAddress: USDC_MINT,
          toTokenAddress: "ARBTOKEN",
          fromTokenAmount: 1000,
          toTokenAmount: 500,
          priceFromInUsd: 1,
          priceToInUsd: 2,
          volumeInUsd: 1000,
          isAnomalous: false,
        },
        {
          id: "sameArb2",
          poolAddress: "poolArb2",
          poolDex: "raydium",
          blockNumber: 500004000,
          blockTimestamp: "2026-12-07T16:00:00Z",
          txHash: "sameTokenArbTx",
          txFromAddress: cleanPnl.walletAddress,
          kind: "sell",
          fromTokenAddress: "ARBTOKEN",
          toTokenAddress: USDC_MINT,
          fromTokenAmount: 500,
          toTokenAmount: 1015,
          priceFromInUsd: 2.03,
          priceToInUsd: 1,
          volumeInUsd: 1015,
          isAnomalous: false,
        },
      ],
    };

    const arbScore = scoreSmartWallet(cleanPnl, sameTokenArbTrades);
    expect(arbScore.botSignals).toContain("atomic_arb_bot");
    expect(arbScore.isMarketMakerOrArb).toBe(true);
    expect(arbScore.proven).toBe(false);
  });

  it("Phase A: orderDecidedTokens places unmatched older tokens first (left) and timestamped recent tokens last (right, ascending)", () => {
    const tokens = [
      {
        network: "solana",
        address: "MintRecent2",
        name: "Recent 2",
        symbol: "R2",
        decimals: 6,
        realizedPnlUsd: 500,
        unrealizedPnlUsd: 0,
        averageBuyPriceUsd: 1,
        averageSellPriceUsd: 1.5,
        totalBuyCount: 1,
        totalSellCount: 1,
        totalBuyTokenAmount: 1000,
        totalSellTokenAmount: 1000,
        totalBuyUsd: 1000,
        totalSellUsd: 1500,
      },
      {
        network: "solana",
        address: "MintOldUnmatchedHighVol",
        name: "Old High",
        symbol: "OLDH",
        decimals: 6,
        realizedPnlUsd: 1200,
        unrealizedPnlUsd: 0,
        averageBuyPriceUsd: 1,
        averageSellPriceUsd: 2,
        totalBuyCount: 1,
        totalSellCount: 1,
        totalBuyTokenAmount: 2000,
        totalSellTokenAmount: 2000,
        totalBuyUsd: 2000,
        totalSellUsd: 3200,
      },
      {
        network: "solana",
        address: "MintRecent1",
        name: "Recent 1",
        symbol: "R1",
        decimals: 6,
        realizedPnlUsd: -200,
        unrealizedPnlUsd: 0,
        averageBuyPriceUsd: 1,
        averageSellPriceUsd: 0.8,
        totalBuyCount: 1,
        totalSellCount: 1,
        totalBuyTokenAmount: 1000,
        totalSellTokenAmount: 1000,
        totalBuyUsd: 1000,
        totalSellUsd: 800,
      },
      {
        network: "solana",
        address: "MintOldUnmatchedLowVol",
        name: "Old Low",
        symbol: "OLDL",
        decimals: 6,
        realizedPnlUsd: 100,
        unrealizedPnlUsd: 0,
        averageBuyPriceUsd: 1,
        averageSellPriceUsd: 1.1,
        totalBuyCount: 1,
        totalSellCount: 1,
        totalBuyTokenAmount: 500,
        totalSellTokenAmount: 500,
        totalBuyUsd: 500,
        totalSellUsd: 600,
      },
    ];

    const trades: OnchainTradesPage["trades"] = [
      {
        id: "t1",
        poolAddress: "p1",
        poolDex: "orca",
        blockNumber: 100,
        blockTimestamp: "2026-12-07T10:00:00Z",
        txHash: "h1",
        txFromAddress: "W1",
        kind: "sell",
        fromTokenAddress: "MintRecent1",
        toTokenAddress: "USDC",
        fromTokenAmount: 1000,
        toTokenAmount: 800,
        priceFromInUsd: 0.8,
        priceToInUsd: 1,
        volumeInUsd: 800,
        isAnomalous: false,
      },
      {
        id: "t2",
        poolAddress: "p2",
        poolDex: "orca",
        blockNumber: 200,
        blockTimestamp: "2026-12-07T14:00:00Z",
        txHash: "h2",
        txFromAddress: "W1",
        kind: "sell",
        fromTokenAddress: "MintRecent2",
        toTokenAddress: "USDC",
        fromTokenAmount: 1000,
        toTokenAmount: 1500,
        priceFromInUsd: 1.5,
        priceToInUsd: 1,
        volumeInUsd: 1500,
        isAnomalous: false,
      },
    ];

    const ordered = orderDecidedTokens(tokens, trades);
    expect(ordered.map((t) => t.address)).toEqual([
      "MintOldUnmatchedHighVol",
      "MintOldUnmatchedLowVol",
      "MintRecent1",
      "MintRecent2",
    ]);
  });

  it("Phase A: scoring archetype prioritizes insufficient_sample before bagholding_drag and emits below_pnl_floor for positive PnL under $5,000", () => {
    // 1. dec=0 with large unrealized loss -> insufficient_sample (NOT bagholding_drag!)
    const zeroDecidedBagholder: WalletPnlResult = {
      walletAddress: "ZeroDecidedBagholder11111111111111111111111",
      totalRealizedPnlUsd: 0,
      totalUnrealizedPnlUsd: -12_000,
      totalTokens: 1,
      tokenStats: [
        {
          network: "solana",
          address: "OpenBagMint1",
          name: "Open Bag",
          symbol: "BAG",
          decimals: 6,
          realizedPnlUsd: 0,
          unrealizedPnlUsd: -12_000,
          averageBuyPriceUsd: 1,
          averageSellPriceUsd: 0,
          totalBuyCount: 2,
          totalSellCount: 0,
          totalBuyTokenAmount: 20_000,
          totalSellTokenAmount: 0,
          totalBuyUsd: 20_000,
          totalSellUsd: 0,
        },
      ],
    };
    const zeroScore = scoreSmartWallet(zeroDecidedBagholder, { trades: [], nextCursor: null });
    expect(zeroScore.decidedTokens).toBe(0);
    expect(zeroScore.proven).toBe(false);
    expect(zeroScore.leakArchetype).toBe("insufficient_sample");

    // 2. dec >= 15 with +$3,000 realized PnL (positive, below $5,000 floor) -> below_pnl_floor (NOT negative_realized_pnl!)
    const belowFloorPnl: WalletPnlResult = {
      walletAddress: "PositiveBelowFloor1111111111111111111111111",
      totalRealizedPnlUsd: 3_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 16,
      tokenStats: makeTokenStats(12, 350, 4, 300), // 4200 - 1200 = +3000, PF = 3.5
    };
    const belowFloorScore = scoreSmartWallet(
      belowFloorPnl,
      makeSwingTrades(20, 0, 3600),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(belowFloorScore.decidedTokens).toBe(16);
    expect(belowFloorScore.realizedPnlUsd).toBe(3_000);
    expect(belowFloorScore.proven).toBe(false);
    expect(belowFloorScore.epistemicVerdict).toBe("FAIL");
    expect(belowFloorScore.leakArchetype).toBe("below_pnl_floor");

    // 3. dec >= 15 with -$1,000 realized PnL (negative, WR < 60%) -> negative_realized_pnl
    const losingPnl: WalletPnlResult = {
      walletAddress: "ActualLoserWallet11111111111111111111111111",
      totalRealizedPnlUsd: -1_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 16,
      tokenStats: makeTokenStats(6, 500, 10, 400), // 3000 - 4000 = -1000, WR = 37.5%
    };
    const losingScore = scoreSmartWallet(
      losingPnl,
      makeSwingTrades(20, 0, 3600),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(losingScore.proven).toBe(false);
    expect(losingScore.epistemicVerdict).toBe("FAIL");
    expect(losingScore.leakArchetype).toBe("negative_realized_pnl");
  });

  it("Phase B Epistemic Ledger hollow twins: W1, W2, W3, W4, W6, W9, 4EtAJ1p8Rj, W11, carry-in 14d swing lot, G2 Currency, and UNMEASURED on missing RPC MTM", () => {
    // W1: Off-DEX partial ledger (50% coverage -> PARTIAL_OFF_DEX, isMarketMakerOrArb=false)
    const w1 = scoreSmartWallet(
      {
        walletAddress: "HollowTwinW11111111111111111111111111111111",
        totalRealizedPnlUsd: 200_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 17,
        tokenStats: [
          ...makeTokenStats(12, 10_000, 4, 5_000), // $120k matched positive
          {
            network: "solana",
            address: "OffDexAirdropMint11111111111111111111111111",
            name: "OffDex",
            symbol: "OFDX",
            decimals: 6,
            realizedPnlUsd: 120_000,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 0,
            averageSellPriceUsd: 1.2,
            totalBuyCount: 0,
            totalSellCount: 5,
            totalBuyTokenAmount: 0,
            totalSellTokenAmount: 100_000,
            totalBuyUsd: 0,
            totalSellUsd: 120_000,
          },
        ],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(w1.ledgerCoverageBps).toBe(5000);
    expect(w1.epistemicVerdict).toBe("PARTIAL_OFF_DEX");
    expect(w1.isMarketMakerOrArb).toBe(false);
    expect(w1.botSignals).toEqual([]);
    expect(w1.proven).toBe(false);

    // W2: Lottery ticket / single-token concentration (> 3500 bps -> FAIL)
    const w2 = scoreSmartWallet(
      {
        walletAddress: "HollowTwinW22222222222222222222222222222222",
        totalRealizedPnlUsd: 101_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: [
          ...makeTokenStats(1, 90_000, 4, 1_000),
          ...makeTokenStats(15, 1_000, 0, 0).map((s, i) => ({
            ...s,
            address: `SmallWinMint${i}`,
          })),
        ],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(w2.top1ConcentrationBps).toBeGreaterThan(3500);
    expect(w2.epistemicVerdict).toBe("FAIL");
    expect(w2.proven).toBe(false);

    // W3: Stale wallet (0 closed lots in last 14d -> FAIL)
    const w3 = scoreSmartWallet(
      {
        walletAddress: "HollowTwinW33333333333333333333333333333333",
        totalRealizedPnlUsd: 120_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 12_000, 5, 12_000),
      },
      makeSwingTrades(20, 0, 7200, { baseIso: "2026-11-01T00:00:00Z" }),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(w3.recentClosedLots14d).toBe(0);
    expect(w3.g2CurrencyPass).toBe(false);
    expect(w3.g2CurrencyStatus).toBe("FAIL");
    expect(w3.epistemicVerdict).toBe("FAIL");

    // W4: Empty trades page -> ZERO synthetic 1800 / 1 fallbacks -> UNMEASURED
    const w4 = scoreSmartWallet(
      {
        walletAddress: "HollowTwinW44444444444444444444444444444444",
        totalRealizedPnlUsd: 120_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 12_000, 5, 12_000),
      },
      { trades: [], nextCursor: null },
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(w4.avgHoldSec).toBeNull();
    expect(w4.measuredHoldSec).toBeNull();
    expect(w4.tradesPerDay).toBeNull();
    expect(w4.g2CurrencyStatus).toBe("UNMEASURED");
    expect(w4.epistemicVerdict).toBe("UNMEASURED");
    expect(w4.proven).toBe(false);

    // W6: RPC-verified held-bag drawdown > 50% (priced + unpriced >= $100 cost) -> FAIL (bagholding_drag)
    const bagMint = "BagMint666666666666666666666666666666666666";
    const unpricedBagMint = "UnpricedBagMint6666666666666666666666666666";
    const w6Pnl: WalletPnlResult = {
      walletAddress: "HollowTwinW66666666666666666666666666666666",
      totalRealizedPnlUsd: 100_000,
      totalUnrealizedPnlUsd: -70_000,
      totalTokens: 21,
      tokenStats: [
        ...makeTokenStats(15, 10_000, 5, 10_000),
        {
          network: "solana",
          address: bagMint,
          name: "Dead Bag",
          symbol: "DEAD",
          decimals: 6,
          realizedPnlUsd: 0,
          unrealizedPnlUsd: -70_000,
          averageBuyPriceUsd: 0.8,
          averageSellPriceUsd: 0,
          totalBuyCount: 2,
          totalSellCount: 0,
          totalBuyTokenAmount: 100_000,
          totalSellTokenAmount: 0,
          totalBuyUsd: 80_000,
          totalSellUsd: 0,
        },
      ],
    };
    const w6Priced = scoreSmartWallet(w6Pnl, makeSwingTrades(20, 0), undefined, null, {
      rpcHeldBalances: [
        {
          mint: bagMint,
          tokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
          tokenProgramLabel: "SPL",
          amountRaw: "100000000000",
          decimals: 6,
          uiAmount: 100_000,
          frozen: false,
          ataCount: 1,
        },
      ],
      tokenPricesByMint: new Map([[bagMint, 0.1]]),
      nowSec: TEST_NOW_SEC,
    });
    expect(w6Priced.heldBagMtmStatus).toBe("VERIFIED");
    expect(w6Priced.verifiedHeldUnrealizedPnlUsd).toBe(-70_000);
    expect(w6Priced.heldBagDrawdownBps).toBe(7000);
    expect(w6Priced.epistemicVerdict).toBe("FAIL");
    expect(w6Priced.leakArchetype).toBe("bagholding_drag");

    const w6Unpriced = scoreSmartWallet(
      {
        ...w6Pnl,
        tokenStats: [
          ...makeTokenStats(15, 10_000, 5, 10_000),
          {
            network: "solana",
            address: unpricedBagMint,
            name: "Rugged Unpriced",
            symbol: "RUG",
            decimals: 6,
            realizedPnlUsd: 0,
            unrealizedPnlUsd: -60_000,
            averageBuyPriceUsd: 0.6,
            averageSellPriceUsd: 0,
            totalBuyCount: 1,
            totalSellCount: 0,
            totalBuyTokenAmount: 100_000,
            totalSellTokenAmount: 0,
            totalBuyUsd: 60_000,
            totalSellUsd: 0,
          },
        ],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      {
        rpcHeldBalances: new Map([[unpricedBagMint, 100_000]]),
        nowSec: TEST_NOW_SEC,
      },
    );
    expect(w6Unpriced.unpricedHeldCostUsd).toBe(60_000);
    expect(w6Unpriced.heldBagDrawdownBps).toBe(6000);
    expect(w6Unpriced.epistemicVerdict).toBe("FAIL");

    // 4EtAJ1p8Rj: Transferred out to CEX/cold wallet -> RPC held qty = 0 -> NEVER penalized by phantom CoinGecko unrealizedPnlUsd!
    const transferredOut = scoreSmartWallet(
      {
        walletAddress: "4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6",
        totalRealizedPnlUsd: 100_000,
        totalUnrealizedPnlUsd: -23_004_145.13,
        totalTokens: 21,
        tokenStats: [
          ...makeTokenStats(15, 10_000, 5, 10_000),
          {
            network: "solana",
            address: bagMint,
            name: "Cold Wallet Token",
            symbol: "COLD",
            decimals: 6,
            realizedPnlUsd: 0,
            unrealizedPnlUsd: -23_004_145.13,
            averageBuyPriceUsd: 10,
            averageSellPriceUsd: 0,
            totalBuyCount: 5,
            totalSellCount: 0,
            totalBuyTokenAmount: 2_500_000,
            totalSellTokenAmount: 0,
            totalBuyUsd: 25_000_000,
            totalSellUsd: 0,
          },
        ],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(transferredOut.heldBagMtmStatus).toBe("VERIFIED");
    expect(transferredOut.verifiedHeldUnrealizedPnlUsd).toBe(0);
    expect(transferredOut.heldBagDrawdownBps).toBe(0);
    expect(transferredOut.epistemicVerdict).toBe("ACTIVE_VERIFIED");
    expect(transferredOut.proven).toBe(true);

    // Missing RPC MTM (rpcHeldBalances omitted) -> fail closed to UNMEASURED
    const missingRpcMtm = scoreSmartWallet(
      {
        walletAddress: "MissingRpcMtmWallet111111111111111111111111",
        totalRealizedPnlUsd: 100_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 10_000, 5, 10_000),
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      { nowSec: TEST_NOW_SEC },
    );
    expect(missingRpcMtm.heldBagMtmStatus).toBe("UNMEASURED");
    expect(missingRpcMtm.heldBagDrawdownBps).toBeNull();
    expect(missingRpcMtm.verifiedHeldUnrealizedPnlUsd).toBeNull();
    expect(missingRpcMtm.epistemicVerdict).toBe("UNMEASURED");
    expect(missingRpcMtm.proven).toBe(false);

    // W9: 100-trade page spanning < 7 days -> G2 Currency UNMEASURED -> epistemicVerdict UNMEASURED
    const w9StartMs = Date.parse("2026-12-07T00:00:00Z");
    const w9Trades: OnchainTradesPage = {
      nextCursor: "next",
      trades: Array.from({ length: 100 }, (_, i) => {
        const pairIdx = Math.floor(i / 2);
        const isBuy = i % 2 === 0;
        const tsMs = w9StartMs + pairIdx * 2_400_000 + (isBuy ? 0 : 900_000); // spans ~33h < 7d, 50 trades/day <= 200
        return {
          id: `w9_${i}`,
          poolAddress: "poolW9",
          poolDex: "orca",
          blockNumber: 490_000_000 + i * 50,
          blockTimestamp: new Date(tsMs).toISOString(),
          txHash: `w9sig_${i}`,
          txFromAddress: "HollowTwinW99999999999999999999999999999999",
          kind: isBuy ? ("buy" as const) : ("sell" as const),
          fromTokenAddress: isBuy ? "SOL" : `W9Mint${pairIdx % 5}`,
          toTokenAddress: isBuy ? `W9Mint${pairIdx % 5}` : "SOL",
          fromTokenAmount: 10,
          toTokenAmount: 10,
          priceFromInUsd: isBuy ? 100 : 140,
          priceToInUsd: isBuy ? 100 : 140,
          volumeInUsd: isBuy ? 1000 : 1400,
          isAnomalous: false,
        };
      }),
    };
    const w9 = scoreSmartWallet(
      {
        walletAddress: "HollowTwinW99999999999999999999999999999999",
        totalRealizedPnlUsd: 100_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 10_000, 5, 10_000),
      },
      w9Trades,
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(w9.g2CurrencyStatus).toBe("UNMEASURED");
    expect(w9.g2CurrencyPass).toBe(false);
    expect(w9.epistemicVerdict).toBe("UNMEASURED");

    // W11: Dust (< $50 matched buy) + flat ($0 PnL) + base mints excluded from decidedTokens
    const w11 = scoreSmartWallet(
      {
        walletAddress: "HollowTwinW11111111111111111111111111111111",
        totalRealizedPnlUsd: 100_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 30,
        tokenStats: [
          ...makeTokenStats(10, 12_000, 4, 5_000), // 14 real decided tokens (< 15!)
          // 10 dust lots ($10 buy -> $18 sell)
          ...Array.from({ length: 10 }, (_, i) => ({
            network: "solana",
            address: `DustMint${i}`,
            name: `Dust ${i}`,
            symbol: `D${i}`,
            decimals: 6,
            realizedPnlUsd: 8,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 1,
            averageSellPriceUsd: 1.8,
            totalBuyCount: 1,
            totalSellCount: 1,
            totalBuyTokenAmount: 10,
            totalSellTokenAmount: 10,
            totalBuyUsd: 10,
            totalSellUsd: 18,
          })),
          // 5 flat $0 realized lots
          ...Array.from({ length: 5 }, (_, i) => ({
            network: "solana",
            address: `FlatMint${i}`,
            name: `Flat ${i}`,
            symbol: `F${i}`,
            decimals: 6,
            realizedPnlUsd: 0,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 1,
            averageSellPriceUsd: 1,
            totalBuyCount: 1,
            totalSellCount: 1,
            totalBuyTokenAmount: 1000,
            totalSellTokenAmount: 1000,
            totalBuyUsd: 1000,
            totalSellUsd: 1000,
          })),
          // Base routing asset (USDC)
          {
            network: "solana",
            address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            name: "USD Coin",
            symbol: "USDC",
            decimals: 6,
            realizedPnlUsd: 500,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 1,
            averageSellPriceUsd: 1.001,
            totalBuyCount: 5,
            totalSellCount: 5,
            totalBuyTokenAmount: 500_000,
            totalSellTokenAmount: 500_000,
            totalBuyUsd: 500_000,
            totalSellUsd: 500_500,
          },
        ],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(w11.decidedTokens).toBe(14);
    expect(w11.epistemicVerdict).toBe("UNMEASURED");

    // Carry-in 14d swing lot: bought >30d ago (only in pnl.tokenStats), sold 3d ago -> credits carry-in DEX cost basis!
    const swingMint = "CarryInSwingMint111111111111111111111111111";
    const carryInPnl: WalletPnlResult = {
      walletAddress: "CarryInSwingWallet1111111111111111111111111",
      totalRealizedPnlUsd: 110_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 21,
      tokenStats: [
        ...makeTokenStats(15, 10_000, 5, 10_000),
        {
          network: "solana",
          address: swingMint,
          name: "Swing Token",
          symbol: "SWG",
          decimals: 6,
          realizedPnlUsd: 10_000,
          unrealizedPnlUsd: 0,
          averageBuyPriceUsd: 2,
          averageSellPriceUsd: 4,
          totalBuyCount: 1,
          totalSellCount: 1,
          totalBuyTokenAmount: 5_000,
          totalSellTokenAmount: 5_000,
          totalBuyUsd: 10_000,
          totalSellUsd: 20_000,
        },
      ],
    };
    const carryInTrades: OnchainTradesPage = {
      nextCursor: null,
      trades: [
        // 1 older in-window buy/sell pair 20 days ago for real measured hold duration (7200s)
        ...makeSwingTrades(2, 0, 7200, { baseIso: "2026-11-18T10:00:00Z" }).trades,
        // 1 recent carry-in sell 3 days ago with NO in-window buy
        {
          id: "carry_sell_1",
          poolAddress: "poolSwing",
          poolDex: "orca",
          blockNumber: 491_000_000,
          blockTimestamp: "2026-12-05T12:00:00Z",
          txHash: "carrySellSig1",
          txFromAddress: carryInPnl.walletAddress,
          kind: "sell",
          fromTokenAddress: swingMint,
          toTokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          fromTokenAmount: 5_000,
          toTokenAmount: 20_000,
          priceFromInUsd: 4,
          priceToInUsd: 1,
          volumeInUsd: 20_000,
          isAnomalous: false,
        },
      ],
    };
    const carryInScore = scoreSmartWallet(
      carryInPnl,
      carryInTrades,
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(carryInScore.recentClosedLots14d).toBe(1);
    expect(carryInScore.g2CurrencyStatus).toBe("PASS");
    expect(carryInScore.g2CurrencyPass).toBe(true);
    expect(carryInScore.epistemicVerdict).toBe("ACTIVE_VERIFIED");
    expect(carryInScore.proven).toBe(true);

    // G2 Currency edge decay: strong lifetime ROI (> 10%), positive 30d PnL, but 7d ROI <= -10% -> FAIL
    const g2DecayTrades: OnchainTradesPage = {
      nextCursor: null,
      trades: [
        // Big 20d-ago win (+$5000) so 30d PnL is still positive
        ...makeSwingTrades(2, 0, 7200, {
          baseIso: "2026-11-18T10:00:00Z",
          buyVolumeUsd: 5000,
          sellVolumeUsd: 10000,
        }).trades,
        // Recent 3d-ago loss (-20% ROI on $10,000 buy -> $8,000 sell)
        ...makeSwingTrades(2, 0, 7200, {
          baseIso: "2026-12-05T10:00:00Z",
          buyVolumeUsd: 10000,
          sellVolumeUsd: 8000,
        }).trades.map((t, idx) => ({ ...t, id: `decay_${idx}`, txHash: `decaySig_${idx}` })),
      ],
    };
    const g2DecayScore = scoreSmartWallet(
      {
        walletAddress: "G2DecayWallet111111111111111111111111111111",
        totalRealizedPnlUsd: 100_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 10_000, 5, 10_000),
      },
      g2DecayTrades,
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(g2DecayScore.recentClosedLots14d).toBe(1);
    expect(g2DecayScore.g2CurrencyStatus).toBe("FAIL");
    expect(g2DecayScore.g2CurrencyPass).toBe(false);
    expect(g2DecayScore.epistemicVerdict).toBe("FAIL");

    // Flat decoy on-DEX buy ($100 >= $50, matchedPnl=0 -> isFlat=true, isDust=false) paired with $99,900 off-DEX dump
    // MUST still reduce ledgerCoverageBps and route to PARTIAL_OFF_DEX (never bypassed as 100% coverage!)
    const flatDecoyDump = scoreSmartWallet(
      {
        walletAddress: "FlatDecoyDumpWallet111111111111111111111111",
        totalRealizedPnlUsd: 249_900,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 21,
        tokenStats: [
          ...makeTokenStats(15, 10_000, 5, 10_000), // $150k matched positive profit
          {
            network: "solana",
            address: "FlatDecoyMint1111111111111111111111111111111",
            name: "Flat Decoy",
            symbol: "DECOY",
            decimals: 6,
            realizedPnlUsd: 99_900,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 1,
            averageSellPriceUsd: 1,
            totalBuyCount: 1,
            totalSellCount: 5,
            totalBuyTokenAmount: 100,
            totalSellTokenAmount: 100_000,
            totalBuyUsd: 100,
            totalSellUsd: 100_000,
          },
        ],
      },
      makeSwingTrades(20, 0),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(flatDecoyDump.ledgerCoverageBps).toBeLessThan(6500);
    expect(flatDecoyDump.epistemicVerdict).toBe("PARTIAL_OFF_DEX");
    expect(flatDecoyDump.isMarketMakerOrArb).toBe(false);
    expect(flatDecoyDump.proven).toBe(false);

    // Anomalous-only in-window trade pairs MUST NOT fabricate measuredHoldSec / avgHoldSec
    const anomalousOnlyHold = scoreSmartWallet(
      {
        walletAddress: "AnomalousOnlyHoldWallet11111111111111111111",
        totalRealizedPnlUsd: 100_000,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 20,
        tokenStats: makeTokenStats(15, 10_000, 5, 10_000),
      },
      makeSwingTrades(4, 4, 7200),
      undefined,
      null,
      VERIFIED_EMPTY_RPC_OPTS,
    );
    expect(anomalousOnlyHold.avgHoldSec).toBeNull();
    expect(anomalousOnlyHold.measuredHoldSec).toBeNull();
    expect(anomalousOnlyHold.epistemicVerdict).toBe("UNMEASURED");
  });

  it("exempts dynamic hubs, Bybit hot wallet, and Jupiter Gasless Relayer from false Sybil clustering and skips zero-SOL-delta dummy txs up to maxTxInspect", async () => {
    const BYBIT_HOT = "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu";
    const JUP_GAS = "gasTzr94Pmp4Gf8vknQnqxeYxdgwFjbgdJa4msYRpnB";
    const DYNAMIC_HUB = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const REAL_FUNDER = "3DrW2bPDKbADgBDDczxTWF47S4nAd4YnXaFihu4SHeoz";
    const TARGET_WALLET = "3MedVUbDJ7Ce9udCV59dBErh2uy4K2GJRwC9RVdTDtSm";

    expect(KNOWN_SOLANA_CEX_ADDRESSES.has(BYBIT_HOT)).toBe(true);
    expect(KNOWN_SOLANA_CEX_ADDRESSES.has(JUP_GAS)).toBe(true);

    // 1. Dynamic hub + Bybit + Jupiter Gas MUST NOT collapse independent wallets into Sybil clusters
    const hubSummary = clusterWalletsByFunder([
      {
        walletAddress: "BybitUser1",
        funderAddress: BYBIT_HOT,
        rootFunderAddress: BYBIT_HOT,
        hopChain: [BYBIT_HOT],
        fundingSignature: "s1",
        fundingBlockTime: 1_765_000_000,
        fundingLamports: "1000000000",
        historyTruncated: false,
        signaturesScanned: 5,
        method: "system_instruction",
      },
      {
        walletAddress: "BybitUser2",
        funderAddress: BYBIT_HOT,
        rootFunderAddress: BYBIT_HOT,
        hopChain: [BYBIT_HOT],
        fundingSignature: "s2",
        fundingBlockTime: 1_765_000_001,
        fundingLamports: "1000000000",
        historyTruncated: false,
        signaturesScanned: 5,
        method: "system_instruction",
      },
      {
        walletAddress: "JupGasUser1",
        funderAddress: JUP_GAS,
        rootFunderAddress: JUP_GAS,
        hopChain: [JUP_GAS],
        fundingSignature: "s3",
        fundingBlockTime: 1_765_000_002,
        fundingLamports: "100000000",
        historyTruncated: false,
        signaturesScanned: 5,
        method: "system_instruction",
      },
      {
        walletAddress: "JupGasUser2",
        funderAddress: JUP_GAS,
        rootFunderAddress: JUP_GAS,
        hopChain: [JUP_GAS],
        fundingSignature: "s4",
        fundingBlockTime: 1_765_000_003,
        fundingLamports: "100000000",
        historyTruncated: false,
        signaturesScanned: 5,
        method: "system_instruction",
      },
      {
        walletAddress: "DynHubUser1",
        funderAddress: DYNAMIC_HUB,
        rootFunderAddress: DYNAMIC_HUB,
        hopChain: [DYNAMIC_HUB],
        fundingSignature: "s5",
        fundingBlockTime: 1_765_000_004,
        fundingLamports: "2000000000",
        historyTruncated: false,
        signaturesScanned: 5,
        isDynamicHub: true,
        method: "system_instruction",
      },
      {
        walletAddress: "DynHubUser2",
        funderAddress: DYNAMIC_HUB,
        rootFunderAddress: DYNAMIC_HUB,
        hopChain: [DYNAMIC_HUB],
        fundingSignature: "s6",
        fundingBlockTime: 1_765_000_005,
        fundingLamports: "2000000000",
        historyTruncated: false,
        signaturesScanned: 5,
        isDynamicHub: true,
        method: "system_instruction",
      },
    ]);
    expect(hubSummary.independentClusterCount).toBe(6);
    expect(hubSummary.sybilFlaggedCount).toBe(0);
    expect(hubSummary.assignments.every((a) => a.sharedCexFunder && !a.sybilDuplicateCluster)).toBe(
      true,
    );

    // 2. Live SolanaRpcClient.findFirstSolFunder skips 2 oldest zero-SOL-delta dummy txs and finds 3rd real SOL funder,
    //    AND flags hop-2 high-velocity hub (200 sigs in < 3600s) with isDynamicHub: true!
    const SIG_DUMMY_1 =
      "2nBhEBYYvfaAe16UMNqRHre4YNSskvuYgx3M6E4JP1oDYvZEJHvoPzyUidNgB5r9sHtNcy693cuEzTLuUsxg2zvz";
    const SIG_DUMMY_2 =
      "3nBhEBYYvfaAe16UMNqRHre4YNSskvuYgx3M6E4JP1oDYvZEJHvoPzyUidNgB5r9sHtNcy693cuEzTLuUsxg2zvz";
    const SIG_REAL_FUND =
      "4nBhEBYYvfaAe16UMNqRHre4YNSskvuYgx3M6E4JP1oDYvZEJHvoPzyUidNgB5r9sHtNcy693cuEzTLuUsxg2zvz";
    const inspectedSigs: string[] = [];

    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const rpcReq = JSON.parse(body) as { id: unknown; method: string; params: unknown[] };
        let result: unknown = null;
        if (rpcReq.method === "getSignaturesForAddress") {
          const addr = rpcReq.params[0];
          if (addr === TARGET_WALLET) {
            // Newest-first: real funder is 3rd oldest after 2 zero-SOL-delta dummy txs
            result = [
              { signature: SIG_REAL_FUND, slot: 300, err: null, memo: null, blockTime: 1_765_000_030 },
              { signature: SIG_DUMMY_2, slot: 200, err: null, memo: null, blockTime: 1_765_000_020 },
              { signature: SIG_DUMMY_1, slot: 100, err: null, memo: null, blockTime: 1_765_000_010 },
            ];
          } else if (addr === REAL_FUNDER) {
            // 200 signatures within 600s -> hop-2 dynamic velocity hub!
            result = Array.from({ length: 200 }, (_, idx) => ({
              signature: SIG_DUMMY_1,
              slot: 500 - idx,
              err: null,
              memo: null,
              blockTime: 1_765_000_600 - idx * 2,
            }));
          }
        } else if (rpcReq.method === "getTransaction") {
          const sig = String(rpcReq.params[0]);
          inspectedSigs.push(sig);
          if (sig === SIG_DUMMY_1 || sig === SIG_DUMMY_2) {
            // Zero SOL delta dummy transaction
            result = {
              transaction: {
                message: {
                  accountKeys: [{ pubkey: TARGET_WALLET }],
                  instructions: [],
                },
              },
              meta: { preBalances: [0], postBalances: [0] },
            };
          } else if (sig === SIG_REAL_FUND) {
            result = {
              transaction: {
                message: {
                  accountKeys: [{ pubkey: REAL_FUNDER }, { pubkey: TARGET_WALLET }],
                  instructions: [
                    {
                      program: "system",
                      parsed: {
                        type: "transfer",
                        info: {
                          source: REAL_FUNDER,
                          destination: TARGET_WALLET,
                          lamports: 1_500_000_000,
                        },
                      },
                    },
                  ],
                },
              },
              meta: {
                preBalances: [2_000_000_000, 0],
                postBalances: [499_995_000, 1_500_000_000],
              },
            };
          }
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpcReq.id, result }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const cfg: AppConfigShape = {
        host: "127.0.0.1",
        port: 8787,
        corsOrigin: "http://localhost:3000",
        corsOrigins: ["http://localhost:3000"],
        coingeckoApiKey: undefined,
        solanaRpcUrl: `http://127.0.0.1:${port}`,
        jupiterApiBaseUrl: "https://api.jup.ag",
        jupiterApiKey: undefined,
        jupiterMinSpacingMs: 0,
        dailyCoingeckoCreditBudget: 50_000,
        dailyDiagnoseCreditBudget: 5_000,
        alarmIntervalMs: 60_000,
      };
      const rpcLayer = SolanaRpcClient.layer.pipe(Layer.provide(Layer.succeed(AppConfig, cfg)));

      const funderRes = await Effect.runPromise(
        Effect.gen(function* () {
          const rpc = yield* SolanaRpcClient;
          return yield* rpc.findFirstSolFunder(TARGET_WALLET, {
            maxPages: 1,
            pageLimit: 500,
            maxDepth: 2,
            maxTxInspect: 3,
            maxAttempts: 1,
            cexAddresses: KNOWN_SOLANA_CEX_ADDRESSES,
          });
        }).pipe(Effect.provide(rpcLayer)),
      );

      expect(inspectedSigs).toEqual([SIG_DUMMY_1, SIG_DUMMY_2, SIG_REAL_FUND]);
      expect(funderRes.funderAddress).toBe(REAL_FUNDER);
      expect(funderRes.isDynamicHub).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
