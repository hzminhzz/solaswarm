import { buildValidatedSmartWallet } from "@solaswarm/swarm-machine";
import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import {
  BASE_AND_ROUTING_MINTS,
  classifyWalletBehavior,
  clusterWalletsByFunder,
  isBaseOrRoutingAsset,
  KNOWN_SOLANA_CEX_ADDRESSES,
  scoreSmartWallet,
} from "../src/domain/scoring.ts";
import type { OnchainTradesPage, WalletPnlResult } from "../src/services/coingecko.ts";
import {
  extractFirstFunderFromParsedTransaction,
  type FirstFunderResult,
} from "../src/services/solana-rpc.ts";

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
    stats.push({
      network: "solana",
      address: `LossMint${i}`,
      name: `Loss ${i}`,
      symbol: `L${i}`,
      decimals: 6,
      realizedPnlUsd: -lossUsd,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 1,
      averageSellPriceUsd: 0.5,
      totalBuyCount: 2,
      totalSellCount: 2,
      totalBuyTokenAmount: 1000,
      totalSellTokenAmount: 1000,
      totalBuyUsd: 1000,
      totalSellUsd: Math.max(0, 1000 - lossUsd),
    });
  }
  return stats;
}

function makeSwingTrades(total: number, anomalous: number, holdSec = 7200): OnchainTradesPage {
  const baseMs = Date.parse("2026-12-01T10:00:00Z");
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
        priceFromInUsd: 1,
        priceToInUsd: 1,
        volumeInUsd: 1500,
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
    const score = scoreSmartWallet(pantherPnl, makeSwingTrades(40, 0));

    expect(score.winRate).toBeCloseTo(29 / 34, 3);
    expect(score.realizedPnlUsd).toBeLessThan(0);
    expect(score.proven).toBe(false);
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
          avgHoldSec: score.avgHoldSec,
          tradesPerDay: score.tradesPerDay,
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
    );
    expect(mevScore.anomalousBps).toBe(2000);
    expect(mevScore.proven).toBe(false);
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
    );
    expect(lowSampleScore.proven).toBe(false);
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
    );
    expect(eliteScore.proven).toBe(true);
    expect(eliteScore.isMarketMakerOrArb).toBe(false);
    expect(eliteScore.avgHoldSec).toBe(7200);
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
        avgHoldSec: eliteScore.avgHoldSec,
        tradesPerDay: eliteScore.tradesPerDay,
      }),
    );
    expect(validated.realizedPnlCents).toBe(18500000);
  });

  it("applies algebraic tail-loss correction so truncated PnL wallets cannot spoof pf=99.99", () => {
    // 500 total tokens, only top 25 winners returned ($250k gross profit, $0 visible loss),
    // but wallet-wide totalRealizedPnlUsd is only $25k => $225k hidden tail losses!
    const truncatedWallet: WalletPnlResult = {
      walletAddress: "TruncatedTailLossWallet111111111111111111111",
      totalRealizedPnlUsd: 25_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 500,
      tokenStats: makeTokenStats(25, 10_000, 0, 0),
    };
    const score = scoreSmartWallet(truncatedWallet, makeSwingTrades(20, 0));

    expect(score.missingTailLossUsd).toBeCloseTo(225_000, 2);
    expect(score.profitFactor).toBeCloseTo(250_000 / 225_000, 4);
    expect(score.profitFactor).toBeLessThan(1.25);
    expect(score.proven).toBe(false);
    expect(score.leakArchetype).toBe("weak_profit_factor");

    // When truncated with zero algebraic missing loss (effectiveGrossLossUsd === 0),
    // cap profitFactor conservatively at 2.0 rather than 99.99.
    const truncatedNoLoss: WalletPnlResult = {
      walletAddress: "TruncatedNoLossWallet11111111111111111111111",
      totalRealizedPnlUsd: 260_000,
      totalUnrealizedPnlUsd: 0,
      totalTokens: 60,
      tokenStats: makeTokenStats(25, 10_000, 0, 0),
    };
    const conservativeScore = scoreSmartWallet(truncatedNoLoss, makeSwingTrades(20, 0));
    expect(conservativeScore.missingTailLossUsd).toBe(0);
    expect(conservativeScore.profitFactor).toBe(2.0);
    expect(conservativeScore.proven).toBe(true);
  });

  it("rejects Wintermute label, off-DEX inventory taint, thin-spread MM, atomic arb bots, same-block flippers, and HFT velocity", async () => {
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
    );
    expect(wintermuteLabeled.isMarketMakerOrArb).toBe(true);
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
          avgHoldSec: wintermuteLabeled.avgHoldSec,
          tradesPerDay: wintermuteLabeled.tradesPerDay,
        }),
      ),
    );
    expect(Exit.isFailure(wmExit)).toBe(true);

    // 2. Off-DEX inventory taint (> 35% of gross profit from selling more tokens than bought on DEX)
    const taintedStats = makeTokenStats(16, 20_000, 4, 10_000).map((s, idx) =>
      idx < 6
        ? { ...s, totalBuyTokenAmount: 1000, totalSellTokenAmount: 1500 }
        : s,
    );
    const offDexScore = scoreSmartWallet(
      { ...basePnl, tokenStats: taintedStats, totalRealizedPnlUsd: 280_000 },
      makeSwingTrades(20, 0),
    );
    expect(offDexScore.offDexTaintPct).toBeGreaterThan(0.35);
    expect(offDexScore.isMarketMakerOrArb).toBe(true);
    expect(offDexScore.botSignals).toContain("off_dex_inventory_taint");
    expect(offDexScore.leakArchetype).toBe("off_dex_inventory_taint");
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
    );
    expect(humanWithBaseOffDexSales.offDexTaintPct).toBe(0);
    expect(humanWithBaseOffDexSales.botSignals).not.toContain("off_dex_inventory_taint");
    expect(humanWithBaseOffDexSales.isMarketMakerOrArb).toBe(false);
    expect(humanWithBaseOffDexSales.proven).toBe(true);

    // Non-base memecoin deployer dump (> 35% of non-base gross profit) STILL triggers off_dex_inventory_taint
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
    );
    // 100_000 / (150_000 + 100_000) = 0.40 > 0.35
    expect(deployerScore.offDexTaintPct).toBeCloseTo(0.4, 4);
    expect(deployerScore.botSignals).toContain("off_dex_inventory_taint");
    expect(deployerScore.leakArchetype).toBe("off_dex_inventory_taint");
    expect(deployerScore.proven).toBe(false);

    // Scam deployer dumping a non-canonical fake-mint token spoofed with symbol "USDC" STILL triggers off_dex_inventory_taint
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
    );
    expect(fakeUsdcDeployerScore.offDexTaintPct).toBeCloseTo(0.4, 4);
    expect(fakeUsdcDeployerScore.botSignals).toContain("off_dex_inventory_taint");
    expect(fakeUsdcDeployerScore.leakArchetype).toBe("off_dex_inventory_taint");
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

    const humanScore = scoreSmartWallet(cleanPnl, jupiterHumanTrades);
    expect(humanScore.botSignals).not.toContain("atomic_arb_bot");
    expect(humanScore.botSignals).not.toContain("same_block_flipper");
    expect(humanScore.avgHoldSec).toBe(7200);
    expect(humanScore.isMarketMakerOrArb).toBe(false);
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
});
