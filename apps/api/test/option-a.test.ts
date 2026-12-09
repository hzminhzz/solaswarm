import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Effect, Exit, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { createWebHandler } from "../src/app.ts";
import { AppConfig, type AppConfigShape } from "../src/config.ts";
import type {
  HealthResponse,
  LeaderboardResponse,
  LeaderboardWalletRow,
  SearchResponse,
  SolaSwarmSeedSnapshot,
} from "../src/domain/index.ts";
import type { NeonSqlClient, NeonSqlQuery } from "../src/neon-sql.ts";
import {
  COPYGUARD_EXEC_META_KEY,
  DEFAULT_SEED_WALLET_ADDRESSES,
  makeNeonPersistenceRuntime,
  NEON_BOOTSTRAP_WALLET_LIMIT,
  SwarmPersistence,
  type PersistedWalletRecord,
  type SqliteStorageLike,
} from "../src/persistence.ts";
import { RateLimiter } from "../src/rate-limit.ts";
import {
  CoinGeckoClient,
  type CoinGeckoClientShape,
  type MegafilterPool,
  type OnchainTradeRow,
  type OnchainTradesPage,
  type WalletPnlResult,
} from "../src/services/coingecko.ts";
import { JupiterClient, type JupiterClientShape } from "../src/services/jupiter.ts";
import {
  MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES,
  SolanaRpcClient,
  SPL_TOKEN_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  type MintAudit,
  type SolanaRpcClientShape,
} from "../src/services/solana-rpc.ts";
import {
  buildCoinGeckoSetPoolsFrame,
  buildCoinGeckoSetTokensFrame,
  buildCoinGeckoSubscribeFrame,
  CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE,
  CG_CHANNEL_ONCHAIN_TRADE,
  DO_NEON_WATCHLIST_SQL,
  filterDoFallbackWatchlistWallets,
  g2TradeToOnchainTradeRow,
  g2TradeToTapeRow,
  isEligibleWatchlistWallet,
  isOriginAllowedForStream,
  parseCoinGeckoWsFrame,
  parseNeonWatchlistRows,
  parseStreamClientCommand,
  shouldBroadcastG2Trade,
  trackedPoolToMegafilterPool,
  type StreamTrackedPoolMeta,
} from "../src/services/stream-hub.ts";
import { SwarmEngine } from "../src/services/swarm-engine.ts";
import { SingleFlight } from "../src/single-flight.ts";

const ALLOWED_ORIGIN = "https://solaswarm.minhvh-coding.workers.dev";
const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const FROZEN_MINT = "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";
const CUSTOM_MINT = "SoL1111111111111111111111111111111111111112";
const POOL_A = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const POOL_B = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";
const WALLET_ACTIVE_1 = "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu";
const WALLET_ACTIVE_2 = "EZopeJNmE6WQSnfRyQaxJ29psZP1KBv2WWqQzNbPZnTr";
const WALLET_ACTIVE_3 = "GiQtBSJ8utNu9qQ9seCUD6bye5AUH4sesSBP9hEHZFVx";
const WALLET_PARTIAL = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
const WALLET_UNLOADED = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const WALLET_HFT_BOT = "3MedVUbDJ7Ce9udCV59dBErh2uy4K2GJRwC9RVdTDtSm";
const WALLET_SWING = "3MfaCxW56ivozZVppPFAPBdvftkGPME9JSVr9ZFfwhJA";
const USER_PUBKEY = "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T";

function makeNodeSqliteAdapter(db: DatabaseSync): SqliteStorageLike {
  return {
    exec(query: string, ...bindings: unknown[]) {
      const trimmed = query.trim();
      if (bindings.length === 0 && /^(CREATE|DROP)\s/i.test(trimmed)) {
        db.exec(trimmed);
        return { toArray: () => [] };
      }
      const stmt = db.prepare(trimmed);
      if (/^SELECT\s/i.test(trimmed)) {
        const rows = stmt.all(...(bindings as Array<string | number | bigint | null>));
        return { toArray: () => rows as Array<Record<string, unknown>> };
      }
      stmt.run(...(bindings as Array<string | number | bigint | null>));
      return { toArray: () => [] };
    },
  };
}

function makeTestConfig(overrides?: Partial<AppConfigShape>): AppConfigShape {
  return {
    host: "127.0.0.1",
    port: 8787,
    corsOrigin: ALLOWED_ORIGIN,
    corsOrigins: [ALLOWED_ORIGIN],
    coingeckoApiKey: Redacted.make("CG-TestOptionAKey123456"),
    solanaRpcUrl: "https://api.mainnet-beta.solana.com",
    jupiterApiBaseUrl: "https://lite-api.jup.ag",
    jupiterApiKey: undefined,
    jupiterMinSpacingMs: 0,
    dailyCoingeckoCreditBudget: 50_000,
    dailyDiagnoseCreditBudget: 5_000,
    alarmIntervalMs: 180_000,
    swapPlatformFeeBps: 0,
    swapFeeAccountUsdc: undefined,
    swapFeeAccountSol: undefined,
    ...overrides,
  };
}

function makeWalletRow(
  addr: string,
  opts: {
    readonly verdict: LeaderboardWalletRow["epistemicVerdict"];
    readonly clusterId?: string;
    readonly label?: string | null;
    readonly sourceTokenSymbol?: string | null;
    readonly realizedPnlUsd?: number;
    readonly origin?: "live" | "seed";
  },
): LeaderboardWalletRow {
  const proven = opts.verdict === "ACTIVE_VERIFIED";
  return {
    walletAddress: addr,
    label: opts.label ?? null,
    tier: proven ? "A" : "C",
    skillScore: proven ? 1910 : 900,
    proven,
    epistemicVerdict: opts.verdict,
    ledgerCoverageBps: proven ? 9200 : opts.verdict === "PARTIAL_OFF_DEX" ? 4200 : 8000,
    top1ConcentrationBps: 1800,
    recentClosedLots14d: 4,
    g2CurrencyPass: proven,
    g2CurrencyStatus: proven ? "PASS" : "UNMEASURED",
    heldBagDrawdownBps: proven ? 100 : null,
    heldBagMtmStatus: proven ? "VERIFIED" : "UNMEASURED",
    verifiedHeldUnrealizedPnlUsd: proven ? 500 : null,
    unpricedHeldCostUsd: 0,
    measuredHoldSec: 7200,
    decidedTokens: 16,
    winningTokens: 12,
    losingTokens: 4,
    winRate: 0.75,
    wilsonLowerBound: 0.52,
    realizedPnlUsd: opts.realizedPnlUsd ?? 45_000,
    unrealizedPnlUsd: 2_000,
    profitFactor: 3.1,
    anomalousBps: 0,
    avgHoldSec: 7200,
    tradesPerDay: 4,
    offDexTaintPct: opts.verdict === "PARTIAL_OFF_DEX" ? 0.58 : 0.08,
    missingTailLossUsd: 0,
    portfolioValueUsd: 80_000,
    isMarketMakerOrArb: opts.verdict === "BOT_OR_ARB",
    botSignals: opts.verdict === "BOT_OR_ARB" ? ["atomic_arb_bot"] : [],
    rejectionReasons: proven ? [] : [opts.verdict.toLowerCase()],
    leakArchetype:
      opts.verdict === "ACTIVE_VERIFIED"
        ? "clean_edge"
        : opts.verdict === "BOT_OR_ARB"
          ? "market_maker_or_arb_bot"
          : "insufficient_sample",
    funderAddress: null,
    rootFunderAddress: null,
    funderClusterId: opts.clusterId ?? `funder:${addr.slice(0, 8)}`,
    sourceTokenSymbol: opts.sourceTokenSymbol ?? "JUP",
    origin: opts.origin ?? "live",
    scoredAt: new Date().toISOString(),
  };
}

function makeMinimalSeed(wallets: ReadonlyArray<LeaderboardWalletRow> = []): SolaSwarmSeedSnapshot {
  const nowIso = new Date().toISOString();
  return {
    generatedAt: nowIso,
    solanaEpoch: "1109",
    solanaSlot: "479315000",
    pulse: {
      regime: "RISK-ON",
      conviction: 4,
      solPriceUsd: 185,
      sol24hChangePct: 3.1,
      activeAccumulationSwarms: 0,
      activeDistributionSwarms: 0,
      buySharePct: 55,
      updatedAt: nowIso,
    },
    funnel: {
      scanned: wallets.length,
      botsRejected: 0,
      negativePnlRejected: 0,
      insufficientSampleRejected: 0,
      sybilCollapsed: 0,
      provenTierA: wallets.filter((w) => w.proven && w.tier === "A").length,
      provenTierB: wallets.filter((w) => w.proven && w.tier === "B").length,
      provenTotal: wallets.filter((w) => w.proven).length,
    },
    wallets,
    swarms: [],
    proofWall: [],
    tape: [],
    rwas: [],
    diagnosticPresets: [],
  };
}

function makeCleanAudit(mint: string, frozen = false): MintAudit {
  return {
    mint,
    tokenProgram: frozen ? TOKEN_2022_PROGRAM_ADDRESS : SPL_TOKEN_PROGRAM_ADDRESS,
    tokenProgramLabel: frozen ? "Token-2022" : "SPL",
    decimals: 6,
    supplyRaw: "1000000000000",
    isInitialized: true,
    mintAuthority: null,
    freezeAuthority: null,
    extensionKinds: frozen ? ["DefaultAccountState"] : [],
    transferFeeBps: 0,
    maxTransferFeeBps: 0,
    transferFeeConfigAuthority: null,
    permanentDelegate: null,
    pausable: false,
    paused: false,
    defaultAccountStateFrozen: frozen,
    scaledUiMultiplier: null,
    pendingScaledUiMultiplier: null,
    pendingScaledUiEffectiveTs: null,
    nonTransferable: false,
    transferHookProgramId: null,
    dormantHookAuthority: null,
    mintCloseAuthority: null,
    interestRateAuthority: null,
    confidentialTransferMint: false,
    confidentialMintBurn: false,
    permissionedBurn: false,
    unknownExtensionDiscriminants: [],
    curatedRwaAllowlisted: false,
    canonicalSettlementAllowlisted: false,
    blockingToken2022Flags: frozen ? 1 : 0,
  };
}

function makeMockJupiter(): JupiterClientShape {
  return {
    quote: (opts) =>
      Effect.succeed({
        inputMint: opts.inputMint,
        outputMint: opts.outputMint,
        inAmount: String(opts.amountRaw),
        outAmount: "2000000000",
        otherAmountThreshold: "1980000000",
        swapMode: "ExactIn",
        slippageBps: opts.slippageBps ?? 100,
        priceImpactPct: "0.08",
        routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
      }),
    quoteRoundTripImpact: (opts) =>
      Effect.succeed({
        tokenMint: opts.tokenMint,
        inputMint: opts.inputMint ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        usdcAmountUsd: opts.usdcAmountUsd,
        inputAmountRaw: String(opts.inputAmountRaw ?? "2000000000"),
        entryOutAmountRaw: "500000000",
        exitUsdcAmountRaw: "1992000000",
        roundTripImpactBps: 40,
        buyPriceImpactPct: 0.12,
        sellPriceImpactPct: 0.14,
        routeDexes: ["Orca"],
        buyQuote: {
          inputMint: opts.inputMint ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          outputMint: opts.tokenMint,
          inAmount: "2000000000",
          outAmount: "500000000",
          otherAmountThreshold: "495000000",
          swapMode: "ExactIn",
          slippageBps: 100,
          priceImpactPct: "0.12",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        },
        sellQuote: {
          inputMint: opts.tokenMint,
          outputMint: opts.inputMint ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          inAmount: "500000000",
          outAmount: "1992000000",
          otherAmountThreshold: "1972000000",
          swapMode: "ExactIn",
          slippageBps: 100,
          priceImpactPct: "0.14",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        },
      }),
    buildSwap: () =>
      Effect.succeed({
        swapTransaction: "AQAAAA==",
        lastValidBlockHeight: 479_320_000,
      }),
  };
}

function makeMockSolanaRpc(): SolanaRpcClientShape {
  return {
    getEpochAndSlot: () => Effect.succeed({ epoch: "1109", slot: "479315555" }),
    auditMints: (mints) =>
      Effect.succeed(new Map(mints.map((m) => [m, makeCleanAudit(m, m === FROZEN_MINT)]))),
    getTop10HolderPct: () => Effect.succeed(18.5),
    findFirstSolFunder: (walletAddress) =>
      Effect.succeed({
        walletAddress,
        funderAddress: null,
        rootFunderAddress: null,
        hopChain: [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: false,
        signaturesScanned: 0,
        method: "none",
      }),
    getWalletTokenAccounts: () => Effect.succeed([]),
    getSolBalance: () => Effect.succeed({ lamports: 12_500_000_000n, sol: 12.5 }),
    validateFeeAccount: () => Effect.succeed({ valid: false, owner: null }),
    simulateSwapTransaction: () =>
      Effect.succeed({
        destAta: USER_PUBKEY,
        destTokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
        err: null,
        unitsConsumed: 120_000,
        destAtaDeltaRaw: 500_000_000n,
        postTokenBalancesReturned: true,
        logsPreview: ["Program log: Success"],
      }),
  };
}

function makeBaseMockCoinGecko(overrides?: Partial<CoinGeckoClientShape>): CoinGeckoClientShape {
  return {
    getMegafilterPools: () => Effect.succeed([]),
    getTokenTopTraders: () => Effect.succeed([]),
    getWalletPnl: (walletAddress) =>
      Effect.succeed({
        walletAddress,
        totalRealizedPnlUsd: 0,
        totalUnrealizedPnlUsd: 0,
        totalTokens: 0,
        tokenStats: [],
      }),
    getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
    getWalletBalances: (walletAddress) =>
      Effect.succeed({ walletAddress, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
    getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
    getTokenTopHolders: (tokenAddress) =>
      Effect.succeed({ tokenAddress, lastUpdatedAt: null, holders: [] }),
    getTokensMulti: () => Effect.succeed([]),
    getTokenInfo: (address) =>
      Effect.succeed({
        address,
        symbol: null,
        name: null,
        decimals: 6,
        imageUrl: null,
        coingeckoCoinId: null,
        gtScore: null,
        gtScoreDetails: null,
        websites: [],
        socials: {},
        description: null,
      }),
    getPoolOhlcv: () => Effect.succeed([]),
    getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
    getCoinsMarkets: () => Effect.succeed([]),
    searchPools: () => Effect.succeed([]),
    ...overrides,
  };
}

describe("Option A — Live WS Fan-Out, 3-Min Swing Discovery, Global Search, Persistent CopyGuardExec & 10ms Neon CPU Guard", () => {
  it("1. parses CoinGecko G2 OnchainTrade and G1 OnchainSimpleTokenPrice frames, validates subscriptions, origin, and dust filters", () => {
    const g2Raw = JSON.stringify({
      bn: 479315552,
      c: "G2",
      n: "solana",
      pa: POOL_A,
      pc: 1,
      pu: 1.245,
      t: 1796802039000,
      to: 1200,
      toq: 1494,
      tx: "2hnELox5zPBYfydUtRNhGoXscuWUDg5jQrJHonr175hzmuusAQEu11u6MQ4GJumq6wb3zWuPgi29Ub8VHZkrBDuQ",
      txf: WALLET_ACTIVE_1,
      ty: "b",
      vo: 1494.5,
    });
    const parsedG2 = parseCoinGeckoWsFrame(g2Raw);
    expect(parsedG2.kind).toBe("g2_trade");
    if (parsedG2.kind === "g2_trade") {
      expect(parsedG2.side).toBe("buy");
      expect(parsedG2.poolAddress).toBe(POOL_A);
      expect(parsedG2.txFromAddress).toBe(WALLET_ACTIVE_1);
      expect(parsedG2.volumeInUsd).toBe(1494.5);
      expect(parsedG2.priceUsd).toBe(1.245);
      expect(parsedG2.tsMs).toBe(1796802039000);
    }

    const g1Raw = JSON.stringify({
      c: "G1",
      n: "solana",
      ta: JUP_MINT,
      p: 1.25,
      pp: 4.82,
      m: 1_800_000_000,
      v: 95_000_000,
      r: 4_500_000,
      pa: POOL_B,
      t: 1796802040,
    });
    const parsedG1 = parseCoinGeckoWsFrame(g1Raw);
    expect(parsedG1.kind).toBe("g1_price");
    if (parsedG1.kind === "g1_price") {
      expect(parsedG1.tokenMint).toBe(JUP_MINT);
      expect(parsedG1.priceUsd).toBe(1.25);
      expect(parsedG1.priceChangePct24h).toBe(4.82);
      expect(parsedG1.poolAddress).toBe(POOL_B);
      expect(parsedG1.tsMs).toBe(1796802040000);
    }

    // Ignores non-Solana frames and malformed G2 addresses
    expect(
      parseCoinGeckoWsFrame(
        JSON.stringify({ c: "G2", n: "bsc", pa: "0x1", tx: "0x2", txf: "0x3", ty: "b", vo: 500 }),
      ).kind,
    ).toBe("ignored");
    expect(
      parseCoinGeckoWsFrame(
        JSON.stringify({ c: "G2", n: "solana", pa: "not-a-pool", tx: "tx1", txf: WALLET_ACTIVE_1, ty: "b", vo: 500 }),
      ).kind,
    ).toBe("ignored");

    // Confirm subscription parsing
    const confirm = parseCoinGeckoWsFrame(
      JSON.stringify({
        type: "confirm_subscription",
        identifier: JSON.stringify({ channel: CG_CHANNEL_ONCHAIN_TRADE }),
      }),
    );
    expect(confirm).toEqual({ kind: "confirm_subscription", channel: CG_CHANNEL_ONCHAIN_TRADE });

    // Subscription frame builders filter invalid addresses and format solana:<addr>
    const setPools = JSON.parse(buildCoinGeckoSetPoolsFrame([POOL_A, "not-valid", POOL_A]));
    expect(setPools.command).toBe("message");
    expect(JSON.parse(setPools.data)).toEqual({
      "network_id:pool_addresses": [`solana:${POOL_A}`],
      action: "set_pools",
    });

    const setTokens = JSON.parse(buildCoinGeckoSetTokensFrame([JUP_MINT, "bad"]));
    expect(JSON.parse(setTokens.data)).toEqual({
      "network_id:token_addresses": [`solana:${JUP_MINT}`],
      action: "set_tokens",
    });

    const subFrame = JSON.parse(buildCoinGeckoSubscribeFrame(CG_CHANNEL_ONCHAIN_SIMPLE_TOKEN_PRICE));
    expect(subFrame.command).toBe("subscribe");

    // Client command parsing & strict Origin checks
    expect(parseStreamClientCommand(JSON.stringify({ type: "ping" }))).toEqual({ type: "ping" });
    expect(
      parseStreamClientCommand(
        JSON.stringify({ type: "subscribe", mint: JUP_MINT, poolAddress: POOL_B }),
      ),
    ).toEqual({ type: "subscribe", mint: JUP_MINT, poolAddress: POOL_B });
    expect(parseStreamClientCommand(JSON.stringify({ type: "subscribe", mint: "invalid" }))).toBeNull();
    expect(isOriginAllowedForStream(ALLOWED_ORIGIN, [ALLOWED_ORIGIN])).toBe(true);
    expect(isOriginAllowedForStream(null, [ALLOWED_ORIGIN])).toBe(true);
    expect(isOriginAllowedForStream("https://evil.example", [ALLOWED_ORIGIN])).toBe(false);

    // Dust filtering: public drops $12 dust, watchlist ACTIVE_VERIFIED keeps $12
    const poolMeta: StreamTrackedPoolMeta = {
      poolAddress: POOL_B,
      tokenMint: JUP_MINT,
      tokenSymbol: "JUP",
      tokenName: "Jupiter",
      dexId: "orca",
      reserveInUsd: 500_000,
      baseTokenPriceUsd: 1.25,
    };
    const dustTrade = {
      kind: "g2_trade" as const,
      network: "solana",
      poolAddress: POOL_B,
      txHash: "tx1",
      txFromAddress: WALLET_ACTIVE_1,
      blockNumber: 1,
      side: "buy" as const,
      tokenAmount: 10,
      quoteTokenAmount: 12,
      volumeInUsd: 12,
      priceUsd: 1.2,
      tsMs: Date.now(),
    };
    expect(shouldBroadcastG2Trade(dustTrade, poolMeta, undefined)).toBe(false);
    expect(
      shouldBroadcastG2Trade(dustTrade, poolMeta, {
        epistemicVerdict: "ACTIVE_VERIFIED",
        proven: true,
      }),
    ).toBe(true);
    const tapeRow = g2TradeToTapeRow(dustTrade, poolMeta, {
      tier: "A",
      proven: true,
      epistemicVerdict: "ACTIVE_VERIFIED",
    });
    expect(tapeRow.walletProven).toBe(true);
    expect(tapeRow.walletEpistemicVerdict).toBe("ACTIVE_VERIFIED");
  });

  it("2. routes live WS ACTIVE_VERIFIED & PARTIAL_OFF_DEX fills into Swarm promotion and 3-day PIT Crucible", async () => {
    const nowMs = Date.now();
    const w1 = makeWalletRow(WALLET_ACTIVE_1, {
      verdict: "ACTIVE_VERIFIED",
      clusterId: "funder:ClusterA",
    });
    const w2 = makeWalletRow(WALLET_ACTIVE_2, {
      verdict: "ACTIVE_VERIFIED",
      clusterId: "funder:ClusterB",
    });
    const w3 = makeWalletRow(WALLET_ACTIVE_3, {
      verdict: "ACTIVE_VERIFIED",
      clusterId: "funder:ClusterC",
    });
    const wPartial = makeWalletRow(WALLET_PARTIAL, {
      verdict: "PARTIAL_OFF_DEX",
      clusterId: "funder:ClusterP",
    });

    const db = new DatabaseSync(":memory:");
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(makeNodeSqliteAdapter(db));
      const engineLayer = SwarmEngine.makeLayer(makeMinimalSeed([w1, w2, w3, wPartial])).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(makeBaseMockCoinGecko())),
            Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const poolMeta: StreamTrackedPoolMeta = {
        poolAddress: POOL_B,
        tokenMint: JUP_MINT,
        tokenSymbol: "JUP",
        tokenName: "Jupiter",
        dexId: "orca",
        reserveInUsd: 650_000,
        baseTokenPriceUsd: 1.25,
      };
      const mkG2 = (addr: string, tx: string, offsetMs: number, volumeInUsd: number) =>
        g2TradeToOnchainTradeRow(
          {
            kind: "g2_trade",
            network: "solana",
            poolAddress: POOL_B,
            txHash: tx,
            txFromAddress: addr,
            blockNumber: 479315555,
            side: "buy",
            tokenAmount: volumeInUsd / 1.25,
            quoteTokenAmount: volumeInUsd,
            volumeInUsd,
            priceUsd: 1.25,
            tsMs: nowMs - offsetMs,
          },
          poolMeta,
        );

      const outcome = await Effect.runPromise(
        Effect.gen(function* () {
          const engine = yield* SwarmEngine;
          const ingestRes = yield* engine.ingestLiveStreamTrades(
            trackedPoolToMegafilterPool(poolMeta),
            [
              mkG2(WALLET_ACTIVE_1, "sigLive1", 15 * 60_000, 1_250),
              mkG2(WALLET_PARTIAL, "sigLivePartial", 10 * 60_000, 1_900),
              mkG2(WALLET_ACTIVE_2, "sigLive2", 6 * 60_000, 3_800),
              mkG2(WALLET_ACTIVE_3, "sigLive3", 60_000, 2_400),
            ],
          );
          const swarms = yield* engine.getSwarms();
          const crucible = yield* engine.getPitCrucible();
          const proofWall = yield* engine.getProofWall();
          return { ingestRes, swarms, crucible, proofWall };
        }).pipe(Effect.provide(engineLayer)),
      );

      expect(outcome.ingestRes.acceptedTapeRows).toBe(4);
      expect(outcome.ingestRes.mutatedSwarms.some((s) => s.phase === "Confirmed")).toBe(true);
      expect(outcome.swarms.active.some((s) => s.tokenMint === JUP_MINT && s.phase === "Confirmed")).toBe(true);
      expect(outcome.proofWall.entries.some((e) => e.tokenMint === JUP_MINT && e.origin === "live")).toBe(true);
      // Both ACTIVE_VERIFIED and PARTIAL_OFF_DEX captured into 3-day PIT Crucible
      expect(outcome.ingestRes.crucibleOpened).toBe(2);
      expect(outcome.crucible.observations.some((o) => o.epistemicVerdict === "ACTIVE_VERIFIED")).toBe(true);
      expect(outcome.crucible.observations.some((o) => o.epistemicVerdict === "PARTIAL_OFF_DEX")).toBe(true);
    } finally {
      db.close();
    }
  });

  it("3. persists copyGuardExec counters across Worker recycle (Engine #1 -> Engine #2) and keeps b2bAuditCoingeckoCredits === 0", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      const sqliteAdapter = makeNodeSqliteAdapter(db);
      const buildHandler = () =>
        createWebHandler([ALLOWED_ORIGIN], {
          appConfig: Layer.succeed(AppConfig, makeTestConfig()),
          persistence: SwarmPersistence.doSqliteLayer(sqliteAdapter),
          coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(makeBaseMockCoinGecko())),
          jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          rateLimiter: RateLimiter.makeLayer({ generalMax: 100, expensiveMax: 100 }),
          seedOverride: makeMinimalSeed(),
        });

      const web1 = buildHandler();
      try {
        // 1 SAFE B2B audit + 1 BLOCKED B2B audit + 1 SAFE simulated swap
        const r1 = await web1.handler(
          new Request("http://localhost/v1/copyguard/audit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tokenMint: JUP_MINT, tradeSizeUsd: 2000 }),
          }),
        );
        expect(r1.status).toBe(200);

        const r2 = await web1.handler(
          new Request("http://localhost/v1/copyguard/audit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tokenMint: FROZEN_MINT, tradeSizeUsd: 2000 }),
          }),
        );
        expect(r2.status).toBe(200);

        const r3 = await web1.handler(
          new Request("http://localhost/v1/copyguard/simulate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tokenMint: JUP_MINT,
              amountUsd: 500,
              userPublicKey: USER_PUBKEY,
            }),
          }),
        );
        expect(r3.status).toBe(200);
      } finally {
        await web1.dispose();
      }

      // Brand-new Worker isolate / Engine #2 over the SAME SQLite store
      const web2 = buildHandler();
      try {
        const healthRes = await web2.handler(new Request("http://localhost/v1/health"));
        expect(healthRes.status).toBe(200);
        const health = (await healthRes.json()) as HealthResponse;
        expect(health.copyGuardExec).toBeDefined();
        expect(health.copyGuardExec!.auditCount).toBe(2);
        expect(health.copyGuardExec!.blockedRefusalCount).toBe(1);
        expect(health.copyGuardExec!.simExecutionCount).toBe(1);
        expect(health.copyGuardExec!.b2bAuditCoingeckoCredits).toBe(0);
        expect(health.copyGuardExec!.lastVerdict).toBe("Safe");
        expect(health.copyGuardExec!.lastSellBlocked).toBe(false);
      } finally {
        await web2.dispose();
      }
    } finally {
      db.close();
    }
  });

  it("4. serves GET /v1/search across local catalog, RWAs, wallets, and CoinGecko /onchain/search/pools fallback with caching & input validation", async () => {
    let cgSearchCalls = 0;
    const mockCg = makeBaseMockCoinGecko({
      searchPools: (query) =>
        Effect.sync(() => {
          cgSearchCalls += 1;
          if (query.toLowerCase().includes("wen")) {
            return [
              {
                id: `solana_${POOL_B}`,
                poolAddress: POOL_B,
                name: "WEN / SOL",
                dexId: "raydium",
                baseTokenMint: CUSTOM_MINT,
                baseTokenSymbol: "WEN",
                baseTokenName: "Wen Token",
                baseTokenDecimals: 5,
                quoteTokenMint: "So11111111111111111111111111111111111111112",
                baseTokenPriceUsd: 0.00012,
                reserveInUsd: 420_000,
                volume24hUsd: 1_200_000,
                fdvUsd: 120_000_000,
                marketCapUsd: 120_000_000,
                poolCreatedAt: null,
                buys24h: 400,
                sells24h: 350,
                buyers24h: 220,
                sellers24h: 190,
              } satisfies MegafilterPool,
            ];
          }
          return [];
        }),
    });

    const w1 = makeWalletRow(WALLET_ACTIVE_1, {
      verdict: "ACTIVE_VERIFIED",
      label: "Solana Alpha Whale",
      sourceTokenSymbol: "PUMP",
    });

    const web = createWebHandler([ALLOWED_ORIGIN], {
      appConfig: Layer.succeed(AppConfig, makeTestConfig()),
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
      jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
      solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
      rateLimiter: RateLimiter.makeLayer({ generalMax: 100, expensiveMax: 100 }),
      seedOverride: makeMinimalSeed([w1]),
    });

    try {
      // 4a. Symbol search for curated RWA NVDAx (exact local hit -> 0 CG fallback, never mint as poolAddress)
      const rRwa = await web.handler(new Request("http://localhost/v1/search?q=NVDAx"));
      expect(rRwa.status).toBe(200);
      const rwaJson = (await rRwa.json()) as SearchResponse;
      const nvdaxHit = rwaJson.tokens.find((t) => t.mint === NVDAX_MINT && t.symbol === "NVDAx");
      expect(nvdaxHit).toBeDefined();
      expect(nvdaxHit!.poolAddress).not.toBe(NVDAX_MINT);
      expect(rwaJson.usedCoinGeckoFallback).toBe(false);
      expect(cgSearchCalls).toBe(0);

      // 4b. Symbol search for JUP
      const rJup = await web.handler(new Request("http://localhost/v1/search?q=JUP"));
      expect(rJup.status).toBe(200);
      const jupJson = (await rJup.json()) as SearchResponse;
      expect(jupJson.tokens[0]?.mint).toBe(JUP_MINT);

      // 4c. Exact wallet search
      const rWal = await web.handler(
        new Request(`http://localhost/v1/search?q=${encodeURIComponent(WALLET_ACTIVE_1)}`),
      );
      expect(rWal.status).toBe(200);
      const walJson = (await rWal.json()) as SearchResponse;
      expect(walJson.exactAddressKind).toBe("wallet");
      expect(walJson.wallets[0]?.walletAddress).toBe(WALLET_ACTIVE_1);

      // 4d. CoinGecko /onchain/search/pools fallback + KV cache hit on 2nd request
      const beforeFallbackCalls = cgSearchCalls;
      const rWen1 = await web.handler(new Request("http://localhost/v1/search?q=WEN"));
      expect(rWen1.status).toBe(200);
      const wenJson1 = (await rWen1.json()) as SearchResponse;
      expect(wenJson1.usedCoinGeckoFallback).toBe(true);
      expect(wenJson1.tokens.some((t) => t.symbol === "WEN" && t.source === "coingecko")).toBe(
        true,
      );
      expect(cgSearchCalls).toBe(beforeFallbackCalls + 1);

      const rWen2 = await web.handler(new Request("http://localhost/v1/search?q=WEN"));
      expect(rWen2.status).toBe(200);
      expect(cgSearchCalls).toBe(beforeFallbackCalls + 1); // Cached!

      // 4e. Validation: empty q, >64 char q, invalid limit -> 400
      expect((await web.handler(new Request("http://localhost/v1/search?q="))).status).toBe(400);
      expect(
        (await web.handler(new Request(`http://localhost/v1/search?q=${"a".repeat(65)}`))).status,
      ).toBe(400);
      expect((await web.handler(new Request("http://localhost/v1/search?q=JUP&limit=99"))).status).toBe(
        400,
      );

      // 4f. Non-WS GET on /v1/stream/trades -> 426 Upgrade Required
      expect((await web.handler(new Request("http://localhost/v1/stream/trades"))).status).toBe(426);
    } finally {
      await web.dispose();
    }
  });

  it("5. real CoinGeckoClient.searchPools calls /onchain/search/pools with x-cg-pro-api-key header only", async () => {
    const captured: Array<{ url: string; headerKey: string | undefined }> = [];
    const fakeHttp = HttpClient.make((req) =>
      Effect.sync(() => {
        captured.push({
          url: req.url,
          headerKey: req.headers["x-cg-pro-api-key"],
        });
        return HttpClientResponse.fromWeb(
          req,
          new Response(
            JSON.stringify({
              data: [
                {
                  id: `solana_${POOL_B}`,
                  type: "pool",
                  attributes: {
                    address: POOL_B,
                    name: "JUP / USDC",
                    base_token_price_usd: "1.24",
                    reserve_in_usd: "850000",
                    volume_usd: { h24: "2400000" },
                  },
                  relationships: {
                    base_token: { data: { id: `solana_${JUP_MINT}`, type: "token" } },
                    dex: { data: { id: "orca", type: "dex" } },
                  },
                },
              ],
              included: [
                {
                  id: `solana_${JUP_MINT}`,
                  type: "token",
                  attributes: { address: JUP_MINT, symbol: "JUP", name: "Jupiter", decimals: 6 },
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }),
    );

    const cgLayer = CoinGeckoClient.layerFromHttpClient.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(HttpClient.HttpClient, fakeHttp),
        ),
      ),
    );

    const pools = await Effect.runPromise(
      Effect.gen(function* () {
        const cg = yield* CoinGeckoClient;
        return yield* cg.searchPools!("JUP");
      }).pipe(Effect.provide(cgLayer)),
    );

    expect(pools).toHaveLength(1);
    expect(pools[0]!.baseTokenMint).toBe(JUP_MINT);
    expect(pools[0]!.baseTokenSymbol).toBe("JUP");
    expect(captured[0]!.url).toContain("/onchain/search/pools?");
    expect(captured[0]!.url).toContain("network=solana");
    expect(captured[0]!.url).not.toContain("CG-TestOptionAKey");
    expect(captured[0]!.headerKey).toBe("CG-TestOptionAKey123456");
  });

  it("6. Neon 10ms CPU Guard: SQL GROUP BY totals + LIMIT 400 bootstrap + direct lookup + atomic copyGuardExec upsert", async () => {
    const queryCalls: Array<{ sql: string; params: ReadonlyArray<unknown> }> = [];
    const txCalls: Array<ReadonlyArray<NeonSqlQuery>> = [];
    const hydratedProven = makeWalletRow(WALLET_ACTIVE_1, { verdict: "ACTIVE_VERIFIED" });
    const unloadedWallet = makeWalletRow(WALLET_UNLOADED, {
      verdict: "FAIL",
      label: "Deep_Neon%Wallet",
      realizedPnlUsd: -500,
    });

    const mockSql: NeonSqlClient = {
      transaction: async (queries) => {
        txCalls.push(queries);
        expect(queries).toHaveLength(9);
        expect(queries[2]!.query).toContain(`LIMIT GREATEST(0, ${NEON_BOOTSTRAP_WALLET_LIMIT}`);
        expect(queries[2]!.query).toContain("GROUP BY");
        return [
          [], // 1. swarm_formations
          [], // 2. proof_wall_entries
          [
            // Hydrated wallet row (is_agg = 0)
            {
              wallet_address: hydratedProven.walletAddress,
              origin: "live",
              payload_json: hydratedProven,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            // SQL GROUP BY aggregate rows summing to 1,500 total wallets!
            {
              agg_origin: "live",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "8",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "BOT_OR_ARB",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: true,
              agg_leak: "market_maker_or_arb_bot",
              agg_count: "400",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "UNMEASURED",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "insufficient_sample",
              agg_count: "600",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "FAIL",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "negative_pnl",
              agg_count: "482",
              is_agg: 1,
            },
            {
              agg_origin: "seed",
              agg_verdict: "UNMEASURED",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "insufficient_sample",
              agg_count: "10",
              is_agg: 1,
            },
          ],
          [
            // 4. coordinator_meta with persisted copyGuardExec state
            {
              meta_key: COPYGUARD_EXEC_META_KEY,
              value_json: {
                verdict: "Safe",
                sellBlocked: false,
                lastSide: "Buy",
                lastSettlement: "Usdc",
                platformFeeBps: 0,
                feeAccountMatched: false,
                canExecute: true,
                txBuilt: false,
                auditCount: 11,
                b2bAuditCoingeckoCredits: 0,
                blockedRefusalCount: 3,
                simExecutionCount: 4,
              },
            },
          ],
          [], // 5. proven_token_flows
          [], // 6. wallet_token_flows
          [], // 7. coingecko_credit_usage
          [], // 8. funder_cache
          [], // 9. pit_crucible_observations
        ];
      },
      query: async (sql, params = []) => {
        queryCalls.push({ sql, params });
        if (sql.includes("FROM wallets WHERE wallet_address = $1")) {
          if (params[0] === WALLET_UNLOADED) {
            return [
              {
                wallet_address: unloadedWallet.walletAddress,
                origin: "live",
                payload_json: unloadedWallet,
                discovered_at: "2026-12-08T00:00:00.000Z",
                updated_at: "2026-12-09T00:00:00.000Z",
              },
            ];
          }
          return [];
        }
        if (sql.includes("ILIKE $1 ESCAPE")) {
          return [
            {
              wallet_address: unloadedWallet.walletAddress,
              origin: "live",
              payload_json: unloadedWallet,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
            },
          ];
        }
        if (sql.includes("INSERT INTO coordinator_meta") && sql.includes("GREATEST(")) {
          return [
            {
              value_json: {
                verdict: "Safe",
                sellBlocked: false,
                lastSide: "Buy",
                lastSettlement: "Usdc",
                platformFeeBps: 0,
                feeAccountMatched: false,
                canExecute: true,
                txBuilt: false,
                auditCount: 12,
                b2bAuditCoingeckoCredits: 0,
                blockedRefusalCount: 3,
                simExecutionCount: 4,
              },
            },
          ];
        }
        if (sql.includes("SELECT value_json FROM coordinator_meta WHERE meta_key = $1")) {
          return [
            {
              value_json: {
                verdict: "Safe",
                sellBlocked: false,
                lastSide: "Buy",
                lastSettlement: "Usdc",
                platformFeeBps: 0,
                feeAccountMatched: false,
                canExecute: true,
                txBuilt: false,
                auditCount: 12,
                b2bAuditCoingeckoCredits: 0,
                blockedRefusalCount: 3,
                simExecutionCount: 4,
              },
            },
          ];
        }
        return [];
      },
    };

    const neonRt = makeNeonPersistenceRuntime(mockSql, { flushCreditsImmediately: true });
    const web = createWebHandler([ALLOWED_ORIGIN], {
      appConfig: Layer.succeed(AppConfig, makeTestConfig()),
      persistence: neonRt.layer,
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(makeBaseMockCoinGecko())),
      jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
      solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
      rateLimiter: RateLimiter.makeLayer({ generalMax: 100, expensiveMax: 100 }),
      seedOverride: makeMinimalSeed(),
    });

    try {
      // Leaderboard & health report exact 1,500 SQL total despite only 1 hydrated wallet row!
      const lbRes = await web.handler(new Request("http://localhost/v1/leaderboard"));
      expect(lbRes.status).toBe(200);
      const lb = (await lbRes.json()) as LeaderboardResponse;
      expect(lb.funnel.scanned).toBe(1500);
      expect(lb.funnel.provenTotal).toBe(8);
      expect(lb.funnel.botsRejected).toBe(400);
      expect(lb.funnel.insufficientSampleRejected).toBe(610);
      expect(lb.funnel.negativePnlRejected).toBe(482);
      expect(lb.provenance.rowsAvailable).toBe(1500);
      expect(lb.provenance.rowsShown).toBe(1);

      // Audit atomically increments persisted Neon copyGuardExec (11 -> 12)
      const auditRes = await web.handler(
        new Request("http://localhost/v1/copyguard/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tokenMint: JUP_MINT, tradeSizeUsd: 2000 }),
        }),
      );
      expect(auditRes.status).toBe(200);
      expect(queryCalls.some((q) => q.sql.includes("GREATEST("))).toBe(true);

      const healthRes = await web.handler(new Request("http://localhost/v1/health"));
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as HealthResponse;
      expect(health.cohortCounts.scanned).toBe(1500);
      expect(health.cohortCounts.liveScanned).toBe(1490);
      expect(health.cohortCounts.seedScanned).toBe(10);
      expect(health.copyGuardExec!.auditCount).toBe(12);
      expect(health.copyGuardExec!.b2bAuditCoingeckoCredits).toBe(0);

      // Direct Neon search escapes SQL LIKE wildcards (% and _) and finds unloaded wallet
      const searchRes = await web.handler(
        new Request("http://localhost/v1/search?q=Deep_Neon%25Wallet"),
      );
      expect(searchRes.status).toBe(200);
      const searchJson = (await searchRes.json()) as SearchResponse;
      expect(searchJson.wallets.some((w) => w.walletAddress === WALLET_UNLOADED)).toBe(true);
      const likeCall = queryCalls.find((q) => q.sql.includes("ILIKE $1 ESCAPE"));
      expect(likeCall).toBeDefined();
      expect(likeCall!.params[0]).toBe("%Deep\\_Neon\\%Wallet%");
    } finally {
      await web.dispose();
    }
  });

  it("7. Phase-2 swing-trader filter enforces <= 600 swaps, $500 single-token floor, traders=50, <= 18 subrequests, and 3-min cron config", async () => {
    // Verify wrangler.jsonc cron & alarm interval
    const wranglerRaw = fs.readFileSync(
      path.resolve(import.meta.dirname, "../wrangler.jsonc"),
      "utf8",
    );
    expect(wranglerRaw).toContain('"*/3 * * * *"');
    expect(wranglerRaw).toContain('"ALARM_INTERVAL_MS": "180000"');

    const requestedTraderCounts: number[] = [];
    const scoredPnlAddresses: string[] = [];

    const mockCg = makeBaseMockCoinGecko({
      getTokenTopTraders: (_mint, opts) =>
        Effect.sync(() => {
          requestedTraderCounts.push(opts?.traders ?? 0);
          return [
            {
              // High-churn bot (> 600 swaps): MUST be rejected by <= 600 swaps gate
              address: WALLET_HFT_BOT,
              name: "Fast Churner",
              label: null,
              type: "wallet",
              realizedPnlUsd: 95_000,
              unrealizedPnlUsd: 0,
              tokenBalance: 0,
              averageBuyPriceUsd: 1,
              averageSellPriceUsd: 1.1,
              totalBuyCount: 350,
              totalSellCount: 300, // 650 > 600
              totalBuyTokenAmount: 100_000,
              totalSellTokenAmount: 100_000,
              totalBuyUsd: 100_000,
              totalSellUsd: 195_000,
              explorerUrl: null,
            },
            {
              // Diversified swing winner ($550 PnL, 12 swaps <= 600): MUST be accepted
              address: WALLET_SWING,
              name: "Swing Winner",
              label: null,
              type: "wallet",
              realizedPnlUsd: 550,
              unrealizedPnlUsd: 100,
              tokenBalance: 50,
              averageBuyPriceUsd: 1,
              averageSellPriceUsd: 1.5,
              totalBuyCount: 6,
              totalSellCount: 6,
              totalBuyTokenAmount: 1_000,
              totalSellTokenAmount: 1_000,
              totalBuyUsd: 1_000,
              totalSellUsd: 1_550,
              explorerUrl: null,
            },
          ];
        }),
      getWalletPnl: (addr) =>
        Effect.sync(() => {
          scoredPnlAddresses.push(addr);
          return {
            walletAddress: addr,
            totalRealizedPnlUsd: 550,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 2,
            tokenStats: [],
          } satisfies WalletPnlResult;
        }),
      getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null } satisfies OnchainTradesPage),
    });

    const db = new DatabaseSync(":memory:");
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(makeNodeSqliteAdapter(db));
      const engineLayer = SwarmEngine.makeLayer(makeMinimalSeed()).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const ticks = await Effect.runPromise(
        Effect.gen(function* () {
          const engine = yield* SwarmEngine;
          const t0 = yield* engine.runAlarmTick();
          const t1 = yield* engine.runAlarmTick();
          const t2 = yield* engine.runAlarmTick(); // Phase 2!
          return [t0, t1, t2];
        }).pipe(Effect.provide(engineLayer)),
      );

      for (const t of ticks) {
        expect(t.subrequests).toBeLessThanOrEqual(18);
      }
      expect(requestedTraderCounts).toContain(50);
      expect(scoredPnlAddresses).toContain(WALLET_SWING);
      expect(scoredPnlAddresses).not.toContain(WALLET_HFT_BOT);
    } finally {
      db.close();
    }
  });

  it("8. SolanaRpcClient.getWalletTokenAccounts parses normal payloads and aborts oversized mega-whale JSON responses", async () => {
    const origFetch = globalThis.fetch;
    try {
      // 1) Normal bounded SPL + Token-2022 responses
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { params?: unknown[] };
        const filter = (body.params?.[1] ?? {}) as { programId?: string };
        const isSpl = filter.programId === SPL_TOKEN_PROGRAM_ADDRESS;
        const payload = JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: isSpl
              ? [
                  {
                    account: {
                      data: {
                        parsed: {
                          info: {
                            mint: JUP_MINT,
                            state: "initialized",
                            tokenAmount: {
                              amount: "5000000",
                              decimals: 6,
                              uiAmount: 5,
                              uiAmountString: "5",
                            },
                          },
                        },
                      },
                    },
                  },
                ]
              : [],
          },
        });
        return new Response(payload, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof globalThis.fetch;

      const rpcLayer = SolanaRpcClient.layer.pipe(
        Layer.provide(Layer.succeed(AppConfig, makeTestConfig())),
      );
      const normalRows = await Effect.runPromise(
        Effect.gen(function* () {
          const rpc = yield* SolanaRpcClient;
          return yield* rpc.getWalletTokenAccounts(WALLET_ACTIVE_1, { maxAttempts: 1 });
        }).pipe(Effect.provide(rpcLayer)),
      );
      expect(normalRows).toHaveLength(1);
      expect(normalRows[0]!.mint).toBe(JUP_MINT);
      expect(normalRows[0]!.uiAmount).toBe(5);

      // 2) Oversized streamed payload (> MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES without Content-Length) aborts cleanly
      let chunksEmitted = 0;
      let streamCancelled = false;
      globalThis.fetch = (async () => {
        const chunk = new Uint8Array(256_000).fill(0x20);
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            chunksEmitted += 1;
            if (chunksEmitted > 40) {
              controller.close();
              return;
            }
            controller.enqueue(chunk);
          },
          cancel() {
            streamCancelled = true;
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof globalThis.fetch;

      const oversizedExit = await Effect.runPromiseExit(
        Effect.gen(function* () {
          const rpc = yield* SolanaRpcClient;
          return yield* rpc.getWalletTokenAccounts(WALLET_ACTIVE_1, { maxAttempts: 2 });
        }).pipe(Effect.provide(rpcLayer)),
      );
      expect(Exit.isFailure(oversizedExit)).toBe(true);
      expect(streamCancelled).toBe(true);
      // Should abort immediately after crossing MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES (no retries, no 22MB buffering)
      expect(chunksEmitted).toBeLessThanOrEqual(
        Math.ceil(MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES / 256_000) * 2 + 4,
      );
      // 3) Asymmetric mega-whale: SPL oversized (>1MB) + Token-2022 empty ([]) MUST fail closed
      // so scoreSmartWallet never certifies heldBagMtmStatus="VERIFIED" with silently dropped SPL bags
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { params?: unknown[] };
        const filter = (body.params?.[1] ?? {}) as { programId?: string };
        const isSpl = filter.programId === SPL_TOKEN_PROGRAM_ADDRESS;
        if (!isSpl) {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: [] } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        const chunk = new Uint8Array(256_000).fill(0x20);
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            sent += 1;
            if (sent > 10) {
              controller.close();
              return;
            }
            controller.enqueue(chunk);
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof globalThis.fetch;

      const asymmetricExit = await Effect.runPromiseExit(
        Effect.gen(function* () {
          const rpc = yield* SolanaRpcClient;
          return yield* rpc.getWalletTokenAccounts(WALLET_ACTIVE_1, { maxAttempts: 1 });
        }).pipe(Effect.provide(rpcLayer)),
      );
      expect(Exit.isFailure(asymmetricExit)).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("9. Neon hydratedCapped reconciles in-memory-only seed wallets across /v1/health and /v1/leaderboard without double-counting SQL seed rows", async () => {
    const liveProven = makeWalletRow(WALLET_ACTIVE_1, { verdict: "ACTIVE_VERIFIED" });
    const seedOnlyProven = makeWalletRow(WALLET_ACTIVE_2, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      label: "Seed Whale",
    });
    const seedInSql = makeWalletRow(WALLET_ACTIVE_3, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      label: "Persisted Seed Whale",
    });
    const seedOnlyRejected = makeWalletRow(WALLET_PARTIAL, {
      verdict: "PARTIAL_OFF_DEX",
      origin: "seed",
      label: "Seed Partial",
    });

    const mockSql: NeonSqlClient = {
      transaction: async (queries) => {
        expect(queries).toHaveLength(9);
        return [
          [],
          [],
          [
            // Hydrated SQL rows: 1 live proven + 1 persisted seed proven
            {
              wallet_address: liveProven.walletAddress,
              origin: "live",
              payload_json: liveProven,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            {
              wallet_address: seedInSql.walletAddress,
              origin: "seed",
              payload_json: seedInSql,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            // SQL GROUP BY aggregates: 1,000 live (1 proven + 999 rejected) + 1 persisted seed proven = 1,001 total SQL
            {
              agg_origin: "live",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "1",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "UNMEASURED",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "insufficient_sample",
              agg_count: "999",
              is_agg: 1,
            },
            {
              agg_origin: "seed",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "1",
              is_agg: 1,
            },
          ],
          [],
          [],
          [],
          [],
          [],
          [],
        ];
      },
      query: async () => [],
    };

    const neonRuntime = makeNeonPersistenceRuntime(mockSql, { flushCreditsImmediately: true });
    const seedWithWallets: SolaSwarmSeedSnapshot = {
      ...makeMinimalSeed(),
      // Contains seedInSql (already in SQL!) + seedOnlyProven + seedOnlyRejected (in-memory only!)
      wallets: [seedInSql, seedOnlyProven, seedOnlyRejected],
    };

    const engineLayer = SwarmEngine.makeLayer(seedWithWallets).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(makeBaseMockCoinGecko())),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          neonRuntime.layer,
          SingleFlight.layer,
        ),
      ),
    );

    const { health, leaderboard } = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;
        return {
          health: yield* engine.getHealth(),
          leaderboard: yield* engine.getLeaderboard(),
        };
      }).pipe(Effect.provide(engineLayer)),
    );

    // 1,001 SQL + 2 in-memory-only seed wallets (seedInSql NOT double-counted!) = 1,003 total
    expect(leaderboard.proven).toHaveLength(3);
    expect(leaderboard.funnel.provenTotal).toBe(3);
    expect(leaderboard.funnel.scanned).toBe(1003);
    expect(leaderboard.provenance.rowsAvailable).toBe(1003);
    expect(leaderboard.provenance.liveCount).toBe(1000);
    expect(leaderboard.provenance.seedCount).toBe(3);
    expect(leaderboard.provenance.dataOrigin).toBe("mixed");

    expect(health.cohortCounts.scanned).toBe(1003);
    expect(health.cohortCounts.proven).toBe(3);
    expect(health.cohortCounts.liveScanned).toBe(1000);
    expect(health.cohortCounts.liveProven).toBe(1);
    expect(health.cohortCounts.seedScanned).toBe(3);
    expect(health.cohortCounts.seedProven).toBe(2);
  });

  it("10. Phase-2 topHolders fallback dedupes against Neon, getWalletsByAddresses prevents walletStats double-count, and exact-address search avoids ILIKE scan", async () => {
    const queryCalls: Array<{ sql: string; params: ReadonlyArray<unknown> }> = [];
    const unloadedScored = makeWalletRow(WALLET_UNLOADED, {
      verdict: "UNMEASURED",
      origin: "live",
      realizedPnlUsd: 1200,
    });
    const hydratedProven = makeWalletRow(WALLET_ACTIVE_1, { verdict: "ACTIVE_VERIFIED" });

    const mockSql: NeonSqlClient = {
      transaction: async (queries) => {
        expect(queries).toHaveLength(9);
        return [
          [],
          [],
          [
            {
              wallet_address: hydratedProven.walletAddress,
              origin: "live",
              payload_json: hydratedProven,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            {
              agg_origin: "live",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "1",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "UNMEASURED",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "insufficient_sample",
              agg_count: "500",
              is_agg: 1,
            },
          ],
          [],
          [],
          [],
          [],
          [],
          [],
        ];
      },
      query: async (sql, params = []) => {
        queryCalls.push({ sql, params });
        if (sql.includes("wallet_address = ANY($1::text[])")) {
          const addrs = (params[0] as string[]) ?? [];
          if (addrs.includes(WALLET_UNLOADED)) {
            return [
              {
                wallet_address: unloadedScored.walletAddress,
                origin: "live",
                payload_json: unloadedScored,
                discovered_at: "2026-12-08T00:00:00.000Z",
                updated_at: "2026-12-09T00:00:00.000Z",
              },
            ];
          }
          return [];
        }
        if (sql.includes("FROM wallets WHERE wallet_address = $1")) {
          if (params[0] === WALLET_UNLOADED) {
            return [
              {
                wallet_address: unloadedScored.walletAddress,
                origin: "live",
                payload_json: unloadedScored,
                discovered_at: "2026-12-08T00:00:00.000Z",
                updated_at: "2026-12-09T00:00:00.000Z",
              },
            ];
          }
          return [];
        }
        return [];
      },
    };

    const scoredPnlAddrs: string[] = [];
    const mockCg = makeBaseMockCoinGecko({
      getTokenTopTraders: () => Effect.succeed([]),
      getTokenTopHolders: (tokenAddress) =>
        Effect.succeed({
          tokenAddress,
          lastUpdatedAt: new Date().toISOString(),
          holders: [
            {
              rank: 1,
              address: WALLET_UNLOADED,
              label: null,
              amount: 1000,
              percentage: 1.2,
              valueUsd: 50_000,
              realizedPnlUsd: 2_500,
              unrealizedPnlUsd: 500,
              averageBuyPriceUsd: null,
              realizedPnlPercentage: null,
              unrealizedPnlPercentage: null,
              explorerUrl: null,
              totalBuyCount: 5,
              totalSellCount: 4,
              totalBuyUsd: 10_000,
              totalSellUsd: 12_500,
            },
            {
              rank: 2,
              address: WALLET_SWING,
              label: null,
              amount: 800,
              percentage: 0.9,
              valueUsd: 40_000,
              realizedPnlUsd: 1_800,
              unrealizedPnlUsd: 400,
              averageBuyPriceUsd: null,
              realizedPnlPercentage: null,
              unrealizedPnlPercentage: null,
              explorerUrl: null,
              totalBuyCount: 4,
              totalSellCount: 3,
              totalBuyUsd: 8_000,
              totalSellUsd: 9_800,
            },
          ],
        }),
      getWalletPnl: (addr) =>
        Effect.sync(() => {
          scoredPnlAddrs.push(addr);
          return {
            walletAddress: addr,
            totalRealizedPnlUsd: 1_800,
            totalUnrealizedPnlUsd: 400,
            totalTokens: 2,
            tokenStats: [],
          } satisfies WalletPnlResult;
        }),
      getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
    });

    const neonRt = makeNeonPersistenceRuntime(mockSql, { flushCreditsImmediately: true });
    const testLayer = SwarmEngine.makeLayer(makeMinimalSeed()).pipe(
      Layer.provideMerge(neonRt.layer),
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          SingleFlight.layer,
        ),
      ),
    );

    const outcome = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;
        const persistence = yield* SwarmPersistence;

        // 1. Exact address search must NOT issue a sequential ILIKE scan
        const beforeQueries = queryCalls.length;
        const exactSearch = yield* engine.search(JUP_MINT);
        const searchSqls = queryCalls.slice(beforeQueries).map((q) => q.sql);

        // 2. Phase-2 topHolders fallback must dedupe WALLET_UNLOADED via Neon ANY($1::text[])
        yield* engine.runAlarmTick();
        yield* engine.runAlarmTick();
        yield* engine.runAlarmTick(); // Phase 2

        // 3. Re-upserting WALLET_UNLOADED (already fetched via getWalletsByAddresses) must NOT double-count total!
        const statsBefore = yield* persistence.getWalletStats!();
        yield* persistence.upsertWallets([
          {
            wallet: { ...unloadedScored, realizedPnlUsd: 1500 },
            origin: "live",
            discoveredAt: "2026-12-08T00:00:00.000Z",
            updatedAt: new Date().toISOString(),
          },
        ]);
        const statsAfter = yield* persistence.getWalletStats!();

        return { exactSearch, searchSqls, statsBefore, statsAfter };
      }).pipe(Effect.provide(testLayer)),
    );

    expect(outcome.exactSearch.exactAddressKind).toBe("token");
    expect(outcome.searchSqls.some((s) => s.includes("ILIKE"))).toBe(false);
    expect(scoredPnlAddrs).toContain(WALLET_SWING);
    expect(scoredPnlAddrs).not.toContain(WALLET_UNLOADED);
    expect(outcome.statsBefore!.total).toBe(502); // 501 initial + 1 newly scored WALLET_SWING
    expect(outcome.statsAfter!.total).toBe(502); // Re-upserting WALLET_UNLOADED did NOT double-count!
  });

  it("11. Neon bootstrap + seed merge never resurrects live-rejected wallets outside LIMIT 400 as seed zombies, and quarantines seed wallets from Phase 3 / Swarm / PIT Crucible when live data exists", async () => {
    const SEED_ZOMBIE_ADDR = "4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6";
    const LIVE_PROVEN_ADDR = "DNfuF1L62WWyW3pNakVkyGGFzVVhj4Yr52jSmdTyeBHm";
    const liveProven = makeWalletRow(LIVE_PROVEN_ADDR, {
      verdict: "ACTIVE_VERIFIED",
      origin: "live",
      clusterId: "funder:LiveCluster1",
      label: "Genuine Live Whale",
    });
    const seedZombieProvenTemplate = makeWalletRow(SEED_ZOMBIE_ADDR, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      clusterId: "funder:SeedZombie",
      label: "Stale Seed Zombie",
    });
    const liveRejectedZombie = makeWalletRow(SEED_ZOMBIE_ADDR, {
      verdict: "UNMEASURED",
      origin: "live",
      realizedPnlUsd: 37_196_870.9,
      label: null,
    });
    const outOfCapCustomSeedProven = makeWalletRow(WALLET_UNLOADED, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      clusterId: "funder:CustomSeedZombie",
      label: "Custom Seed Zombie",
    });
    const outOfCapCustomLiveRejected = makeWalletRow(WALLET_UNLOADED, {
      verdict: "FAIL",
      origin: "live",
      realizedPnlUsd: -12_500,
      label: null,
    });

    // Part A: Default Neon bootstrap SQL hydrates DEFAULT_SEED_WALLET_ADDRESSES inside active_rows
    // in the SAME single transaction (0 extra HTTP round-trips) while preserving LIMIT 400 cap.
    const partAQueries: Array<{ sql: string; params: ReadonlyArray<unknown> }> = [];
    const partAMockSql: NeonSqlClient = {
      transaction: async (queries) => {
        expect(queries).toHaveLength(9);
        const walletQuery = queries[2]!;
        expect(walletQuery.query).toContain("wallet_address = ANY($1::text[])");
        expect(walletQuery.query).toContain(`LIMIT GREATEST(0, ${NEON_BOOTSTRAP_WALLET_LIMIT}`);
        const priorityParam = walletQuery.params?.[0] as ReadonlyArray<string> | undefined;
        expect(priorityParam).toBeDefined();
        expect(priorityParam).toContain(SEED_ZOMBIE_ADDR);
        expect(priorityParam).toEqual(DEFAULT_SEED_WALLET_ADDRESSES);

        return [
          [],
          [],
          [
            // active_rows returns both genuine live ACTIVE_VERIFIED + live-rejected seed address via ANY($1::text[])
            {
              wallet_address: liveProven.walletAddress,
              origin: "live",
              payload_json: liveProven,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            {
              wallet_address: liveRejectedZombie.walletAddress,
              origin: "live",
              payload_json: liveRejectedZombie,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            // SQL aggregates: 1,278 live rows (1 proven + 1,277 rejected), 0 persisted seed rows
            {
              agg_origin: "live",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "1",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "UNMEASURED",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "insufficient_sample",
              agg_count: "1277",
              is_agg: 1,
            },
          ],
          [],
          [],
          [],
          [],
          [],
          [],
        ];
      },
      query: async (sql, params = []) => {
        partAQueries.push({ sql, params });
        return [];
      },
    };

    const partANeonRt = makeNeonPersistenceRuntime(partAMockSql, { flushCreditsImmediately: true });
    const partALayer = SwarmEngine.makeLayer(
      makeMinimalSeed([seedZombieProvenTemplate]),
    ).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(makeBaseMockCoinGecko())),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          partANeonRt.layer,
          SingleFlight.layer,
        ),
      ),
    );

    const partAResult = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;
        return {
          health: yield* engine.getHealth(),
          leaderboard: yield* engine.getLeaderboard(),
        };
      }).pipe(Effect.provide(partALayer)),
    );

    expect(partAQueries.filter((q) => q.sql.includes("FROM wallets"))).toHaveLength(0);
    expect(partAResult.health.cohortCounts.liveProven).toBe(1);
    expect(partAResult.health.cohortCounts.seedProven).toBe(0);
    expect(partAResult.health.cohortCounts.proven).toBe(1);
    expect(partAResult.health.cohortCounts.scanned).toBe(1278);
    expect(partAResult.health.cohortCounts.seedScanned).toBe(0);
    expect(partAResult.leaderboard.proven.map((w) => w.walletAddress)).toEqual([LIVE_PROVEN_ADDR]);
    const zombieRejectedA = partAResult.leaderboard.rejected.find(
      (w) => w.walletAddress === SEED_ZOMBIE_ADDR,
    );
    expect(zombieRejectedA).toBeDefined();
    expect(zombieRejectedA!.origin).toBe("live");
    expect(zombieRejectedA!.proven).toBe(false);
    expect(zombieRejectedA!.epistemicVerdict).toBe("UNMEASURED");

    // Part B: Out-of-cap live-rejected wallet whose address appears as proven:true in seed.wallets
    // (NOT returned in bootstrap transaction) MUST be resolved via getWalletsByAddresses and NEVER
    // resurrected as seed ACTIVE_VERIFIED.
    const partBQueries: Array<{ sql: string; params: ReadonlyArray<unknown> }> = [];
    const partBMockSql: NeonSqlClient = {
      transaction: async (queries) => {
        expect(queries).toHaveLength(9);
        return [
          [],
          [],
          [
            // Bootstrap returns ONLY the 1 live ACTIVE_VERIFIED wallet; WALLET_UNLOADED fell outside LIMIT 400!
            {
              wallet_address: liveProven.walletAddress,
              origin: "live",
              payload_json: liveProven,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            {
              agg_origin: "live",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "1",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "FAIL",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "negative_pnl",
              agg_count: "500",
              is_agg: 1,
            },
          ],
          [],
          [],
          [],
          [],
          [],
          [],
        ];
      },
      query: async (sql, params = []) => {
        partBQueries.push({ sql, params });
        if (sql.includes("wallet_address = ANY($1::text[])")) {
          const addrs = (params[0] as ReadonlyArray<string>) ?? [];
          if (addrs.includes(WALLET_UNLOADED)) {
            return [
              {
                wallet_address: outOfCapCustomLiveRejected.walletAddress,
                origin: "live",
                payload_json: outOfCapCustomLiveRejected,
                discovered_at: "2026-12-08T00:00:00.000Z",
                updated_at: "2026-12-09T00:00:00.000Z",
              },
            ];
          }
        }
        return [];
      },
    };

    const partBNeonRt = makeNeonPersistenceRuntime(partBMockSql, { flushCreditsImmediately: true });
    const partBLayer = SwarmEngine.makeLayer(
      makeMinimalSeed([outOfCapCustomSeedProven]),
    ).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(makeBaseMockCoinGecko())),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          partBNeonRt.layer,
          SingleFlight.layer,
        ),
      ),
    );

    const partBResult = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;
        return {
          health: yield* engine.getHealth(),
          leaderboard: yield* engine.getLeaderboard(),
        };
      }).pipe(Effect.provide(partBLayer)),
    );

    expect(partBQueries.some((q) => q.sql.includes("wallet_address = ANY($1::text[])"))).toBe(true);
    expect(partBResult.health.cohortCounts.liveProven).toBe(1);
    expect(partBResult.health.cohortCounts.seedProven).toBe(0);
    expect(partBResult.health.cohortCounts.proven).toBe(1);
    expect(partBResult.health.cohortCounts.scanned).toBe(501);
    expect(partBResult.health.cohortCounts.seedScanned).toBe(0);
    expect(partBResult.leaderboard.proven.map((w) => w.walletAddress)).toEqual([LIVE_PROVEN_ADDR]);
    const customRejected = partBResult.leaderboard.rejected.find(
      (w) => w.walletAddress === WALLET_UNLOADED,
    );
    expect(customRejected).toBeDefined();
    expect(customRejected!.origin).toBe("live");
    expect(customRejected!.proven).toBe(false);
    expect(customRejected!.epistemicVerdict).toBe("FAIL");

    // Part C: When live Neon data is present, un-persisted origin:"seed" wallets MUST NOT be polled
    // by Phase 3 Cron Radar or ingested into live Swarms or PIT Crucible observations.
    const seedOnlyActive1 = makeWalletRow(WALLET_ACTIVE_1, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      clusterId: "funder:SeedOnlyA",
    });
    const seedOnlyActive2 = makeWalletRow(WALLET_ACTIVE_2, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      clusterId: "funder:SeedOnlyB",
    });
    const seedOnlyActive3 = makeWalletRow(WALLET_ACTIVE_3, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      clusterId: "funder:SeedOnlyC",
    });
    const seedOnlyPartial = makeWalletRow(WALLET_PARTIAL, {
      verdict: "PARTIAL_OFF_DEX",
      origin: "seed",
      clusterId: "funder:SeedOnlyP",
    });

    const radarPolledWallets: string[] = [];
    const partCMockCg = makeBaseMockCoinGecko({
      getMegafilterPools: () => Effect.succeed([]),
      getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTopTraders: () => Effect.succeed([]),
      getWalletTrades: (addr) =>
        Effect.sync(() => {
          radarPolledWallets.push(addr);
          return { trades: [], nextCursor: null };
        }),
    });

    const partCMockSql: NeonSqlClient = {
      transaction: async () => [
        [],
        [],
        [
          {
            wallet_address: liveProven.walletAddress,
            origin: "live",
            payload_json: liveProven,
            discovered_at: "2026-12-08T00:00:00.000Z",
            updated_at: "2026-12-09T00:00:00.000Z",
            is_agg: 0,
          },
          {
            agg_origin: "live",
            agg_verdict: "ACTIVE_VERIFIED",
            agg_proven: true,
            agg_tier: "A",
            agg_is_mm: false,
            agg_leak: "proven_edge",
            agg_count: "1",
            is_agg: 1,
          },
          {
            agg_origin: "live",
            agg_verdict: "UNMEASURED",
            agg_proven: false,
            agg_tier: "C",
            agg_is_mm: false,
            agg_leak: "insufficient_sample",
            agg_count: "450",
            is_agg: 1,
          },
        ],
        [],
        [],
        [],
        [],
        [],
        [],
      ],
      query: async () => [],
    };

    const partCNeonRt = makeNeonPersistenceRuntime(partCMockSql, { flushCreditsImmediately: true });
    const partCLayer = SwarmEngine.makeLayer(
      makeMinimalSeed([seedOnlyActive1, seedOnlyActive2, seedOnlyActive3, seedOnlyPartial]),
    ).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(partCMockCg)),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          partCNeonRt.layer,
          SingleFlight.layer,
        ),
      ),
    );

    const nowMs = Date.now();
    const poolMeta: StreamTrackedPoolMeta = {
      poolAddress: POOL_B,
      tokenMint: JUP_MINT,
      tokenSymbol: "JUP",
      tokenName: "Jupiter",
      dexId: "orca",
      reserveInUsd: 650_000,
      baseTokenPriceUsd: 1.25,
    };
    const mkSeedG2 = (addr: string, tx: string, offsetMs: number, volumeInUsd: number) =>
      g2TradeToOnchainTradeRow(
        {
          kind: "g2_trade",
          network: "solana",
          poolAddress: POOL_B,
          txHash: tx,
          txFromAddress: addr,
          blockNumber: 479315555,
          side: "buy",
          tokenAmount: volumeInUsd / 1.25,
          quoteTokenAmount: volumeInUsd,
          volumeInUsd,
          priceUsd: 1.25,
          tsMs: nowMs - offsetMs,
        },
        poolMeta,
      );

    const partCOutcome = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;
        // Advance through ticks 0, 1, 2, 3 (Phase 3 Cron Radar)
        yield* engine.runAlarmTick();
        yield* engine.runAlarmTick();
        yield* engine.runAlarmTick();
        const t3 = yield* engine.runAlarmTick();

        // Feed trades from 3 origin:"seed" ACTIVE_VERIFIED wallets + 1 origin:"seed" PARTIAL_OFF_DEX wallet
        const ingestRes = yield* engine.ingestLiveStreamTrades(
          trackedPoolToMegafilterPool(poolMeta),
          [
            mkSeedG2(WALLET_ACTIVE_1, "sigSeedZombie1", 10 * 60_000, 1_500),
            mkSeedG2(WALLET_ACTIVE_2, "sigSeedZombie2", 5 * 60_000, 2_200),
            mkSeedG2(WALLET_ACTIVE_3, "sigSeedZombie3", 60_000, 3_100),
            mkSeedG2(WALLET_PARTIAL, "sigSeedZombiePartial", 30_000, 1_800),
          ],
        );
        const swarms = yield* engine.getSwarms();
        const crucible = yield* engine.getPitCrucible();
        const tape = yield* engine.getTape();
        return { t3, ingestRes, swarms, crucible, tape };
      }).pipe(Effect.provide(partCLayer)),
    );

    expect(partCOutcome.t3.phase).toBe(3);
    expect(radarPolledWallets).toEqual([LIVE_PROVEN_ADDR]);
    expect(radarPolledWallets).not.toContain(WALLET_ACTIVE_1);
    expect(radarPolledWallets).not.toContain(WALLET_ACTIVE_2);
    expect(radarPolledWallets).not.toContain(WALLET_ACTIVE_3);
    expect(radarPolledWallets).not.toContain(WALLET_PARTIAL);
    expect(partCOutcome.ingestRes.mutatedSwarms).toHaveLength(0);
    expect(partCOutcome.ingestRes.crucibleOpened).toBe(0);
    expect(partCOutcome.swarms.active.filter((s) => s.origin === "live")).toHaveLength(0);
    expect(partCOutcome.crucible.observations).toHaveLength(0);
    const seedTapeRows = partCOutcome.tape.trades.filter((t) =>
      [WALLET_ACTIVE_1, WALLET_ACTIVE_2, WALLET_ACTIVE_3, WALLET_PARTIAL].includes(t.walletAddress),
    );
    expect(seedTapeRows).toHaveLength(4);
    expect(seedTapeRows.every((t) => t.walletProven === false && t.walletEpistemicVerdict === null)).toBe(
      true,
    );
  });

  it("12. Phase 2 tape-buyer fallback dedupes out-of-cap Neon wallets via getWalletsByAddresses so already-scored wallets are neither re-scored nor double-counted", async () => {
    const queryCalls: Array<{ sql: string; params: ReadonlyArray<unknown> }> = [];
    const hydratedProven = makeWalletRow(WALLET_ACTIVE_1, {
      verdict: "ACTIVE_VERIFIED",
      origin: "live",
    });
    const unloadedAlreadyScored = makeWalletRow(WALLET_UNLOADED, {
      verdict: "UNMEASURED",
      origin: "live",
      realizedPnlUsd: 2_500,
    });
    const mockSql: NeonSqlClient = {
      transaction: async (queries) => {
        expect(queries).toHaveLength(9);
        return [
          [],
          [],
          [
            {
              wallet_address: hydratedProven.walletAddress,
              origin: "live",
              payload_json: hydratedProven,
              discovered_at: "2026-12-08T00:00:00.000Z",
              updated_at: "2026-12-09T00:00:00.000Z",
              is_agg: 0,
            },
            {
              agg_origin: "live",
              agg_verdict: "ACTIVE_VERIFIED",
              agg_proven: true,
              agg_tier: "A",
              agg_is_mm: false,
              agg_leak: "proven_edge",
              agg_count: "1",
              is_agg: 1,
            },
            {
              agg_origin: "live",
              agg_verdict: "UNMEASURED",
              agg_proven: false,
              agg_tier: "C",
              agg_is_mm: false,
              agg_leak: "insufficient_sample",
              agg_count: "500",
              is_agg: 1,
            },
          ],
          [],
          [],
          [],
          [],
          [],
          [],
        ];
      },
      query: async (sql, params = []) => {
        queryCalls.push({ sql, params });
        if (sql.includes("wallet_address = ANY($1::text[])")) {
          const addrs = (params[0] as ReadonlyArray<string>) ?? [];
          if (addrs.includes(WALLET_UNLOADED)) {
            return [
              {
                wallet_address: unloadedAlreadyScored.walletAddress,
                origin: "live",
                payload_json: unloadedAlreadyScored,
                discovered_at: "2026-12-08T00:00:00.000Z",
                updated_at: "2026-12-09T00:00:00.000Z",
              },
            ];
          }
        }
        return [];
      },
    };

    const scoredPnlAddrs: string[] = [];
    const mockCg = makeBaseMockCoinGecko({
      getMegafilterPools: () => Effect.succeed([]),
      getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTopTraders: () => Effect.succeed([]),
      getTokenTopHolders: (tokenAddress) =>
        Effect.succeed({
          tokenAddress,
          lastUpdatedAt: new Date().toISOString(),
          holders: [],
        }),
      getWalletPnl: (addr) =>
        Effect.sync(() => {
          scoredPnlAddrs.push(addr);
          return {
            walletAddress: addr,
            totalRealizedPnlUsd: 1_400,
            totalUnrealizedPnlUsd: 250,
            totalTokens: 2,
            tokenStats: [],
          } satisfies WalletPnlResult;
        }),
      getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
    });

    const nowIso = new Date().toISOString();
    const seedWithTape: SolaSwarmSeedSnapshot = {
      ...makeMinimalSeed(),
      tape: [
        {
          id: "tape-unloaded-buy",
          txHash: "sigTapeUnloadedBuy",
          blockTimestamp: nowIso,
          tokenMint: JUP_MINT,
          tokenSymbol: "JUP",
          poolAddress: POOL_B,
          poolDex: "orca",
          walletAddress: WALLET_UNLOADED,
          walletTier: null,
          walletProven: false,
          walletEpistemicVerdict: null,
          kind: "buy",
          volumeInUsd: 3_500,
          priceUsd: 1.25,
          isAnomalous: false,
        },
        {
          id: "tape-fresh-buy",
          txHash: "sigTapeFreshBuy",
          blockTimestamp: nowIso,
          tokenMint: JUP_MINT,
          tokenSymbol: "JUP",
          poolAddress: POOL_B,
          poolDex: "orca",
          walletAddress: WALLET_SWING,
          walletTier: null,
          walletProven: false,
          walletEpistemicVerdict: null,
          kind: "buy",
          volumeInUsd: 2_000,
          priceUsd: 1.25,
          isAnomalous: false,
        },
      ],
    };

    const neonRt = makeNeonPersistenceRuntime(mockSql, { flushCreditsImmediately: true });
    const testLayer = SwarmEngine.makeLayer(seedWithTape).pipe(
      Layer.provideMerge(neonRt.layer),
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          SingleFlight.layer,
        ),
      ),
    );

    const outcome = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;
        const persistence = yield* SwarmPersistence;
        yield* engine.runAlarmTick(); // Phase 0
        yield* engine.runAlarmTick(); // Phase 1
        const t2 = yield* engine.runAlarmTick(); // Phase 2 -> tape-buyer fallback
        const stats = yield* persistence.getWalletStats!();
        return { t2, stats };
      }).pipe(Effect.provide(testLayer)),
    );

    expect(outcome.t2.phase).toBe(2);
    expect(queryCalls.some((q) => q.sql.includes("wallet_address = ANY($1::text[])"))).toBe(true);
    expect(scoredPnlAddrs).toEqual([WALLET_SWING]);
    expect(scoredPnlAddrs).not.toContain(WALLET_UNLOADED);
    expect(outcome.stats!.total).toBe(502); // 501 initial + 1 genuinely unseen WALLET_SWING only
    expect(outcome.stats!.liveTotal).toBe(502);
  });

  it("13. DO WebSocket watchlist SQL, Neon row parser, DO SQLite fallback filter, and G2 trade helpers quarantine seed rows and inconsistent ACTIVE_VERIFIED+proven:false rows", () => {
    expect(DO_NEON_WATCHLIST_SQL).toContain("origin = 'live'");
    expect(DO_NEON_WATCHLIST_SQL).toContain("epistemic_verdict = 'ACTIVE_VERIFIED' AND proven = TRUE");
    expect(DO_NEON_WATCHLIST_SQL).toContain("epistemic_verdict = 'PARTIAL_OFF_DEX'");

    const liveVerified = makeWalletRow(WALLET_ACTIVE_1, {
      verdict: "ACTIVE_VERIFIED",
      origin: "live",
    });
    const livePartial = makeWalletRow(WALLET_PARTIAL, {
      verdict: "PARTIAL_OFF_DEX",
      origin: "live",
    });
    const seedVerified = makeWalletRow(WALLET_ACTIVE_2, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
    });
    const inconsistentLive: LeaderboardWalletRow = {
      ...makeWalletRow(WALLET_ACTIVE_3, { verdict: "ACTIVE_VERIFIED", origin: "live" }),
      proven: false,
      epistemicVerdict: "ACTIVE_VERIFIED",
    };

    // Neon row parser rejects seed rows AND inconsistent ACTIVE_VERIFIED + proven:false rows
    const parsedNeon = parseNeonWatchlistRows([
      {
        wallet_address: liveVerified.walletAddress,
        origin: "live",
        proven: true,
        epistemic_verdict: "ACTIVE_VERIFIED",
        payload_json: liveVerified,
      },
      {
        wallet_address: livePartial.walletAddress,
        origin: "live",
        proven: false,
        epistemic_verdict: "PARTIAL_OFF_DEX",
        payload_json: livePartial,
      },
      {
        wallet_address: seedVerified.walletAddress,
        origin: "seed",
        proven: true,
        epistemic_verdict: "ACTIVE_VERIFIED",
        payload_json: seedVerified,
      },
      {
        wallet_address: inconsistentLive.walletAddress,
        origin: "live",
        proven: false,
        epistemic_verdict: "ACTIVE_VERIFIED",
        payload_json: inconsistentLive,
      },
    ]);
    expect([...parsedNeon.keys()].sort()).toEqual(
      [WALLET_ACTIVE_1, WALLET_PARTIAL].sort(),
    );
    expect(parsedNeon.get(WALLET_ACTIVE_1)!.origin).toBe("live");
    expect(parsedNeon.get(WALLET_ACTIVE_1)!.proven).toBe(true);
    expect(parsedNeon.get(WALLET_PARTIAL)!.origin).toBe("live");
    expect(parsedNeon.get(WALLET_PARTIAL)!.proven).toBe(false);

    // DO SQLite fallback filter quarantines seed wallets when live data exists, allows seed when 0 live
    const mixedFallback = filterDoFallbackWatchlistWallets(
      [liveVerified, seedVerified],
      [livePartial, inconsistentLive],
      1,
    );
    expect([...mixedFallback.keys()].sort()).toEqual([WALLET_ACTIVE_1, WALLET_PARTIAL].sort());

    const offlineSeedOnlyFallback = filterDoFallbackWatchlistWallets(
      [seedVerified],
      [inconsistentLive],
      0,
    );
    // Note: inconsistentLive has origin:"live", so test pure seed-only with no live rows:
    const pureSeedOnlyFallback = filterDoFallbackWatchlistWallets(
      [seedVerified],
      [makeWalletRow(WALLET_PARTIAL, { verdict: "PARTIAL_OFF_DEX", origin: "seed" })],
      0,
    );
    expect([...pureSeedOnlyFallback.keys()].sort()).toEqual(
      [WALLET_ACTIVE_2, WALLET_PARTIAL].sort(),
    );
    expect(offlineSeedOnlyFallback.size).toBe(0);

    // Stream helpers reject inconsistent ACTIVE_VERIFIED + proven:false from VIP threshold & badge
    expect(isEligibleWatchlistWallet(liveVerified)).toBe(true);
    expect(isEligibleWatchlistWallet(livePartial)).toBe(true);
    expect(isEligibleWatchlistWallet(inconsistentLive)).toBe(false);

    const poolMeta: StreamTrackedPoolMeta = {
      poolAddress: POOL_B,
      tokenMint: JUP_MINT,
      tokenSymbol: "JUP",
      tokenName: "Jupiter",
      dexId: "orca",
      reserveInUsd: 500_000,
      baseTokenPriceUsd: 1.25,
    };
    const smallG2 = {
      kind: "g2_trade" as const,
      network: "solana",
      poolAddress: POOL_B,
      txHash: "sigSmallInconsistent",
      txFromAddress: WALLET_ACTIVE_3,
      blockNumber: 479315600,
      side: "buy" as const,
      tokenAmount: 20,
      quoteTokenAmount: 25,
      volumeInUsd: 25,
      priceUsd: 1.25,
      tsMs: Date.now(),
    };
    expect(shouldBroadcastG2Trade(smallG2, poolMeta, liveVerified)).toBe(true);
    expect(shouldBroadcastG2Trade(smallG2, poolMeta, inconsistentLive)).toBe(false);

    const normalizedTapeRow = g2TradeToTapeRow(smallG2, poolMeta, inconsistentLive);
    expect(normalizedTapeRow.walletProven).toBe(false);
    expect(normalizedTapeRow.walletEpistemicVerdict).toBe("UNMEASURED");
  });

  it("14. Engine starting with 0 live wallets transitions cleanly from seed-fallback to strict live-origin quarantine on first Phase 2 live discovery and isolates diagnoseWallet provenCohort", async () => {
    const seedActive1 = makeWalletRow(WALLET_ACTIVE_1, {
      verdict: "ACTIVE_VERIFIED",
      origin: "seed",
      clusterId: "funder:SeedTransA",
      realizedPnlUsd: 9_999_999,
    });
    const seedPartial = makeWalletRow(WALLET_PARTIAL, {
      verdict: "PARTIAL_OFF_DEX",
      origin: "seed",
      clusterId: "funder:SeedTransP",
    });

    const radarPolledWallets: string[] = [];
    let emitDiscoveryCandidate = false;
    const mockCg = makeBaseMockCoinGecko({
      getMegafilterPools: () => Effect.succeed([]),
      getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTopTraders: () =>
        Effect.succeed(
          emitDiscoveryCandidate
            ? [
                {
                  address: WALLET_SWING,
                  label: "First Live Wallet",
                  name: "First Live Wallet",
                  type: null,
                  realizedPnlUsd: 2_500,
                  unrealizedPnlUsd: 500,
                  totalBuyUsd: 8_000,
                  totalSellUsd: 10_500,
                  totalBuyCount: 5,
                  totalSellCount: 5,
                  totalBuyTokenAmount: 1_000,
                  totalSellTokenAmount: 1_000,
                  averageBuyPriceUsd: 8,
                  averageSellPriceUsd: 10.5,
                  tokenBalance: 0,
                  explorerUrl: null,
                },
              ]
            : [],
        ),
      getTokenTopHolders: (tokenAddress) =>
        Effect.succeed({
          tokenAddress,
          lastUpdatedAt: new Date().toISOString(),
          holders: [],
        }),
      getWalletPnl: (addr) =>
        Effect.succeed({
          walletAddress: addr,
          totalRealizedPnlUsd: 2_500,
          totalUnrealizedPnlUsd: 0,
          totalTokens: 2,
          tokenStats: [],
        } satisfies WalletPnlResult),
      getWalletTrades: (addr) =>
        Effect.sync(() => {
          radarPolledWallets.push(addr);
          return { trades: [], nextCursor: null };
        }),
    });

    const testLayer = SwarmEngine.makeLayer(makeMinimalSeed([seedActive1, seedPartial])).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
          Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makeMockSolanaRpc())),
          SwarmFormationStore.layer,
          SwarmPersistence.memoryLayer,
          SingleFlight.layer,
        ),
      ),
    );

    const poolMeta: StreamTrackedPoolMeta = {
      poolAddress: POOL_B,
      tokenMint: JUP_MINT,
      tokenSymbol: "JUP",
      tokenName: "Jupiter",
      dexId: "orca",
      reserveInUsd: 650_000,
      baseTokenPriceUsd: 1.25,
    };

    const outcome = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;

        // Cycle 0 (0 live wallets in DB): seed-fallback mode works cleanly
        yield* engine.runAlarmTick(); // tick 0 (phase 0)
        yield* engine.runAlarmTick(); // tick 1 (phase 1)
        yield* engine.runAlarmTick(); // tick 2 (phase 2, no candidate emitted yet)
        yield* engine.runAlarmTick(); // tick 3 (phase 3 -> polls seed wallets in offline mode!)
        const polledBeforeLive = [...radarPolledWallets];
        radarPolledWallets.length = 0;

        const diagBeforeLive = yield* engine.diagnoseWallet(WALLET_UNLOADED);

        // Cycle 1: Phase 2 discovers the 1st live wallet -> immediately activates strict live quarantine
        emitDiscoveryCandidate = true;
        yield* engine.runAlarmTick(); // tick 4 (phase 0)
        yield* engine.runAlarmTick(); // tick 5 (phase 1)
        yield* engine.runAlarmTick(); // tick 6 (phase 2 -> discovers WALLET_SWING as origin:"live")
        yield* engine.runAlarmTick(); // tick 7 (phase 3 -> MUST quarantine seedActive1 & seedPartial!)
        const polledAfterLive = [...radarPolledWallets];

        const nowMs = Date.now();
        const ingestAfterLive = yield* engine.ingestLiveStreamTrades(
          trackedPoolToMegafilterPool(poolMeta),
          [
            g2TradeToOnchainTradeRow(
              {
                kind: "g2_trade",
                network: "solana",
                poolAddress: POOL_B,
                txHash: "sigSeedAfterLive1",
                txFromAddress: WALLET_ACTIVE_1,
                blockNumber: 479315700,
                side: "buy",
                tokenAmount: 1_500,
                quoteTokenAmount: 1_875,
                volumeInUsd: 1_875,
                priceUsd: 1.25,
                tsMs: nowMs - 30_000,
              },
              poolMeta,
            ),
          ],
        );

        const diagAfterLive = yield* engine.diagnoseWallet(WALLET_ACTIVE_2);
        return {
          polledBeforeLive,
          polledAfterLive,
          ingestAfterLive,
          diagBeforeLive,
          diagAfterLive,
        };
      }).pipe(Effect.provide(testLayer)),
    );

    // Offline 0-live mode polled seed wallets and included seedActive1 in diagnose cohort
    expect(outcome.polledBeforeLive).toContain(WALLET_ACTIVE_1);
    expect(outcome.polledBeforeLive).toContain(WALLET_PARTIAL);
    expect(outcome.diagBeforeLive.peerComparison.cohortSize).toBe(1);

    // After 1st live wallet discovered: Phase 3 Radar, live ingestion, and diagnose cohort ALL quarantine seed wallets!
    expect(outcome.polledAfterLive).not.toContain(WALLET_ACTIVE_1);
    expect(outcome.polledAfterLive).not.toContain(WALLET_PARTIAL);
    expect(outcome.ingestAfterLive.mutatedSwarms).toHaveLength(0);
    expect(outcome.ingestAfterLive.crucibleOpened).toBe(0);
    expect(outcome.diagAfterLive.peerComparison.cohortSize).toBe(0);
  });
});
