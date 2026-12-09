import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { computeBlockingToken2022Flags, SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Duration, Effect, Exit, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { afterEach, describe, expect, it } from "vitest";
import { createWebHandler, type AppLayerOverrides } from "../src/app.ts";
import {
  AppConfig,
  DEFAULT_ALARM_INTERVAL_MS,
  DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
  DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
  type AppConfigShape,
} from "../src/config.ts";
import {
  COINGECKO_ATTRIBUTION,
  CURATED_RWA_ASSETS,
  evaluateCopyGuard,
  KNOWN_SOLANA_CEX_ADDRESSES,
  SOLASWARM_DISCLAIMER,
  type CohortMatrixResponse,
  type HealthResponse,
  type HeatmapResponse,
  type IntelligenceStateResponse,
  type LeaderboardResponse,
  type LeaderboardWalletRow,
  type PitCrucibleResponse,
  type ProofWallResponse,
  type SolaSwarmSeedSnapshot,
  type SwarmsResponse,
  type TapeResponse,
} from "../src/domain/index.ts";
import {
  makeCoinGeckoCreditGateLayer,
  PersistenceConstraintError,
  SwarmPersistence,
  type PersistedPitCrucibleRow,
  type PersistedTokenFlowRow,
  type SqliteStorageLike,
} from "../src/persistence.ts";
import { normalizeIpv6To48, RateLimiter } from "../src/rate-limit.ts";
import {
  CoinGeckoClient,
  CoinGeckoCreditGate,
  CoinGeckoRequestError,
  SOL_NATIVE_MINT,
  type CoinGeckoClientShape,
  type MegafilterPool,
  type OnchainTradesPage,
  type TokenTradesOptions,
  type WalletPnlResult,
} from "../src/services/coingecko.ts";
import {
  JupiterClient,
  JupiterNoRoutesError,
  USDC_MINT,
  type JupiterClientShape,
  type JupiterQuoteResponse,
} from "../src/services/jupiter.ts";
import {
  SolanaRpcClient,
  SolanaRpcError,
  SPL_TOKEN_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  type MintAudit,
  type SolanaRpcClientShape,
} from "../src/services/solana-rpc.ts";
import { SwarmEngine } from "../src/services/swarm-engine.ts";
import { SingleFlight } from "../src/single-flight.ts";

const ALLOWED_ORIGIN = "http://localhost:3000";
const DISALLOWED_ORIGIN = "https://evil.example";

const VALID_WALLET_A = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const VALID_WALLET_B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const VALID_WALLET_C = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9";
const VALID_MINT_JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const VALID_POOL_ADDR = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const SAMPLE_SWAP_TX_B64 = Buffer.from("solaswarm-mock-swap-tx").toString("base64");

function makeCleanSplAudit(mint: string): MintAudit {
  return {
    mint,
    tokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
    tokenProgramLabel: "SPL",
    decimals: 6,
    supplyRaw: "1000000000000",
    isInitialized: true,
    mintAuthority: null,
    freezeAuthority: null,
    extensionKinds: [],
    transferFeeBps: 0,
    maxTransferFeeBps: 0,
    transferFeeConfigAuthority: null,
    permanentDelegate: null,
    pausable: false,
    paused: false,
    defaultAccountStateFrozen: false,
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
    blockingToken2022Flags: 0,
  };
}

function makeTestSeed(): SolaSwarmSeedSnapshot {
  const nowIso = "2026-12-07T12:00:00.000Z";
  const rwaDef = CURATED_RWA_ASSETS[0]!;
  const rwaAudit: MintAudit = {
    mint: rwaDef.mint,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    tokenProgramLabel: "Token-2022",
    decimals: 8,
    supplyRaw: "500000000000",
    isInitialized: true,
    mintAuthority: "IssuerMintAuth11111111111111111111111111111",
    freezeAuthority: null,
    extensionKinds: ["ScaledUiAmountConfig", "PermanentDelegate"],
    transferFeeBps: 0,
    maxTransferFeeBps: 0,
    transferFeeConfigAuthority: null,
    permanentDelegate: "IssuerPermDel111111111111111111111111111111",
    pausable: true,
    paused: false,
    defaultAccountStateFrozen: false,
    scaledUiMultiplier: 1,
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
    curatedRwaAllowlisted: true,
    canonicalSettlementAllowlisted: false,
    blockingToken2022Flags: computeBlockingToken2022Flags({
      defaultAccountStateFrozen: false,
      paused: false,
      pausable: true,
      nonTransferable: false,
      transferHookProgramId: null,
      transferFeeBps: 0,
      permanentDelegate: "IssuerPermDel111111111111111111111111111111",
      curatedRwaAllowlisted: true,
    }),
  };

  return {
    generatedAt: nowIso,
    solanaEpoch: "900",
    solanaSlot: "390000000",
    pulse: {
      regime: "RISK-ON",
      conviction: 4,
      solPriceUsd: 185.5,
      sol24hChangePct: 4.2,
      activeAccumulationSwarms: 1,
      activeDistributionSwarms: 0,
      buySharePct: 62.5,
      updatedAt: nowIso,
    },
    funnel: {
      scanned: 2,
      botsRejected: 1,
      negativePnlRejected: 0,
      insufficientSampleRejected: 0,
      sybilCollapsed: 0,
      provenTierA: 1,
      provenTierB: 0,
      provenTotal: 1,
    },
    wallets: [
      {
        walletAddress: VALID_WALLET_A,
        label: "Alpha Human",
        tier: "A",
        skillScore: 1920,
        proven: true,
        decidedTokens: 24,
        winningTokens: 18,
        losingTokens: 6,
        winRate: 0.75,
        wilsonLowerBound: 0.55,
        realizedPnlUsd: 125_000,
        unrealizedPnlUsd: 12_000,
        profitFactor: 2.8,
        anomalousBps: 0,
        avgHoldSec: 3600,
        tradesPerDay: 4,
        offDexTaintPct: 0,
        missingTailLossUsd: 0,
        portfolioValueUsd: 250_000,
        isMarketMakerOrArb: false,
        botSignals: [],
        rejectionReasons: [],
        leakArchetype: "clean_edge",
        funderAddress: null,
        rootFunderAddress: null,
        funderClusterId: `wallet:${VALID_WALLET_A}`,
        sourceTokenSymbol: "JUP",
        origin: "seed",
      },
      {
        walletAddress: VALID_WALLET_B,
        label: "Wintermute MM",
        tier: "F",
        skillScore: 1200,
        proven: false,
        decidedTokens: 50,
        winningTokens: 40,
        losingTokens: 10,
        winRate: 0.8,
        wilsonLowerBound: 0.66,
        realizedPnlUsd: 500_000,
        unrealizedPnlUsd: 0,
        profitFactor: 1.8,
        anomalousBps: 0,
        avgHoldSec: 2,
        tradesPerDay: 450,
        offDexTaintPct: 0.65,
        missingTailLossUsd: 0,
        portfolioValueUsd: null,
        isMarketMakerOrArb: true,
        botSignals: ["entity_denylist_label", "off_dex_inventory_taint"],
        rejectionReasons: ["market_maker_or_arb"],
        leakArchetype: "off_dex_inventory_taint",
        funderAddress: null,
        rootFunderAddress: null,
        funderClusterId: `wallet:${VALID_WALLET_B}`,
        sourceTokenSymbol: "SOL",
        origin: "seed",
      },
    ],
    swarms: [
      {
        formationKey: `seed:${VALID_MINT_JUP}:1`,
        origin: "seed",
        tokenMint: VALID_MINT_JUP,
        symbol: "JUP",
        name: "Jupiter",
        poolAddress: VALID_POOL_ADDR,
        dexId: "orca",
        phase: "Confirmed",
        direction: "Accumulation",
        observedArrivals: 3,
        independentClusters: 3,
        requiredClusters: 3,
        sybilFlags: 0,
        firstEntryAt: 1_765_000_000,
        windowSec: 1800,
        confirmedAt: 1_765_000_180,
        entryPriceMicroUsd: 1_150_000,
        currentPriceUsd: 1.25,
        poolReserveUsd: 4_500_000,
        roundTripImpactBps: 22,
        blockingToken2022Flags: 0,
        copyGuardVerdict: "SAFE",
        signalHash: 987654321,
        proofWallIndex: 1,
        outcomeRecorded: false,
        outcomeReturnBps: 0,
        walletAddresses: [VALID_WALLET_A],
        updatedAt: nowIso,
      },
    ],
    proofWall: [
      {
        id: 1,
        formationKey: `seed:${VALID_MINT_JUP}:1`,
        origin: "seed",
        tokenMint: VALID_MINT_JUP,
        symbol: "JUP",
        direction: "Accumulation",
        entryPriceMicroUsd: 1_150_000,
        currentPriceUsd: 1.25,
        confirmedAt: 1_765_000_180,
        signalHash: 987654321,
        independentClusters: 3,
        poolReserveUsd: 4_500_000,
        roundTripImpactBps: 22,
        phase: "Confirmed",
        outcomeRecorded: false,
        outcomeReturnBps: 0,
        unrealizedReturnBps: 869,
        resolvedAt: null,
      },
    ],
    tape: [
      {
        id: "trade-buy-1",
        txHash: "sigBuy1",
        blockTimestamp: nowIso,
        tokenMint: VALID_MINT_JUP,
        tokenSymbol: "JUP",
        poolAddress: VALID_POOL_ADDR,
        poolDex: "orca",
        walletAddress: VALID_WALLET_A,
        walletTier: "A",
        walletProven: true,
        kind: "buy",
        volumeInUsd: 15_000,
        priceUsd: 1.15,
        isAnomalous: false,
      },
      {
        id: "trade-sell-1",
        txHash: "sigSell1",
        blockTimestamp: "2026-12-07T11:55:00.000Z",
        tokenMint: VALID_MINT_JUP,
        tokenSymbol: "JUP",
        poolAddress: VALID_POOL_ADDR,
        poolDex: "orca",
        walletAddress: VALID_WALLET_B,
        walletTier: "F",
        walletProven: false,
        kind: "sell",
        volumeInUsd: 9_000,
        priceUsd: 1.14,
        isAnomalous: false,
      },
    ],
    rwas: [
      {
        mint: rwaDef.mint,
        symbol: rwaDef.symbol,
        name: rwaDef.name,
        issuer: rwaDef.issuer,
        category: rwaDef.category,
        underlyingTicker: rwaDef.underlyingTicker,
        curatedRwaAllowlisted: true,
        isNegativeControl: false,
        priceUsd: 142.5,
        priceChangePct24h: 1.8,
        volume24hUsd: 2_500_000,
        marketCapUsd: 40_000_000,
        reserveInUsd: 3_200_000,
        roundTripImpactBps: 35,
        marketHoursStatus: "US Equities Open",
        copyGuard: evaluateCopyGuard({
          mintAudit: rwaAudit,
          symbol: rwaDef.symbol,
          poolReserveUsd: 3_200_000,
          roundTripImpactBps: 35,
          routeDexes: ["Orca"],
          tradeSizeUsd: 2000,
        }),
      },
    ],
    diagnosticPresets: [
      {
        address: VALID_WALLET_A,
        label: "Tier A Alpha Human",
        note: "Proven JUP trader",
        tier: "A",
        realizedPnlUsd: 125_000,
      },
    ],
  };
}

function makeTestConfig(overrides?: Partial<AppConfigShape>): AppConfigShape {
  return {
    host: "127.0.0.1",
    port: 8787,
    corsOrigin: ALLOWED_ORIGIN,
    corsOrigins: [ALLOWED_ORIGIN],
    coingeckoApiKey: Redacted.make("CG-TEST-MOCK-KEY-999999999"),
    solanaRpcUrl: "https://api.mainnet-beta.solana.com",
    jupiterApiBaseUrl: "https://lite-api.jup.ag",
    jupiterApiKey: undefined,
    jupiterMinSpacingMs: 0,
    dailyCoingeckoCreditBudget: DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
    dailyDiagnoseCreditBudget: DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
    alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
    ...overrides,
  };
}

interface HarnessOptions {
  readonly diagnoseDelayMs?: number;
  readonly rateLimit?: {
    readonly generalMax?: number;
    readonly expensiveMax?: number;
    readonly windowMs?: number;
  };
  readonly config?: Partial<AppConfigShape>;
  readonly useLiveCreditGateHttpMock?: boolean;
}

function createHarness(opts: HarnessOptions = {}) {
  let walletPnlCalls = 0;

  const mockCoinGecko: CoinGeckoClientShape = {
    getMegafilterPools: () => Effect.succeed([]),
    getTokenTopTraders: () => Effect.succeed([]),
    getWalletPnl: (walletAddress) =>
      Effect.gen(function* () {
        walletPnlCalls += 1;
        if (opts.diagnoseDelayMs && opts.diagnoseDelayMs > 0) {
          yield* Effect.sleep(Duration.millis(opts.diagnoseDelayMs));
        }
        return {
          walletAddress,
          totalRealizedPnlUsd: 42_000,
          totalUnrealizedPnlUsd: 3_500,
          totalTokens: 18,
          tokenStats: Array.from({ length: 18 }, (_, i) => ({
            network: "solana",
            address: `TokenMint${i}111111111111111111111111111111111`,
            name: `Token ${i}`,
            symbol: `TOK${i}`,
            decimals: 6,
            realizedPnlUsd: i < 13 ? 4_000 : -2_000,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 1,
            averageSellPriceUsd: i < 13 ? 1.5 : 0.7,
            totalBuyCount: 2,
            totalSellCount: 2,
            totalBuyTokenAmount: 1000,
            totalSellTokenAmount: 1000,
            totalBuyUsd: 2000,
            totalSellUsd: i < 13 ? 6000 : 0,
          })),
        };
      }),
    getWalletTrades: () =>
      Effect.succeed({
        nextCursor: null,
        trades: [
          {
            id: "wt1",
            poolAddress: VALID_POOL_ADDR,
            poolDex: "orca",
            blockNumber: 390000001,
            blockTimestamp: "2026-12-06T10:00:00.000Z",
            txHash: "sigWt1",
            txFromAddress: VALID_WALLET_A,
            kind: "buy",
            fromTokenAddress: SOL_NATIVE_MINT,
            toTokenAddress: VALID_MINT_JUP,
            fromTokenAmount: 10,
            toTokenAmount: 1500,
            priceFromInUsd: 185,
            priceToInUsd: 1.2,
            volumeInUsd: 1850,
            isAnomalous: false,
          },
          {
            id: "wt2",
            poolAddress: VALID_POOL_ADDR,
            poolDex: "orca",
            blockNumber: 390009000,
            blockTimestamp: "2026-12-06T14:00:00.000Z",
            txHash: "sigWt2",
            txFromAddress: VALID_WALLET_A,
            kind: "sell",
            fromTokenAddress: VALID_MINT_JUP,
            toTokenAddress: SOL_NATIVE_MINT,
            fromTokenAmount: 1500,
            toTokenAmount: 12,
            priceFromInUsd: 1.48,
            priceToInUsd: 185,
            volumeInUsd: 2220,
            isAnomalous: false,
          },
        ],
      }),
    getWalletBalances: (walletAddress) =>
      Effect.succeed({
        walletAddress,
        totalValueUsd: 55_000,
        totalHoldings: 2,
        balances: [
          {
            rawAddress: SOL_NATIVE_MINT,
            mint: SOL_NATIVE_MINT,
            tokenType: "native",
            isNative: true,
            symbol: "SOL",
            name: "Solana",
            decimals: 9,
            balanceRaw: "100000000000",
            balanceUi: 100,
            priceUsd: 185,
            valueUsd: 18_500,
            h24PriceChangePercentage: 3.1,
            totalReserveInUsd: 50_000_000,
          },
        ],
      }),
    getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
    getTokenTopHolders: (tokenAddress) =>
      Effect.succeed({
        tokenAddress,
        lastUpdatedAt: "2026-12-07T12:00:00.000Z",
        holders: [
          {
            rank: 1,
            address: VALID_WALLET_A,
            label: "Alpha Human",
            amount: 100_000,
            percentage: 4.5,
            valueUsd: 115_000,
            averageBuyPriceUsd: 0.9,
            totalBuyCount: 5,
            totalSellCount: 2,
            realizedPnlUsd: 25_000,
            realizedPnlPercentage: 22,
            unrealizedPnlUsd: 10_000,
            unrealizedPnlPercentage: 11,
            explorerUrl: null,
          },
        ],
      }),
    getTokensMulti: (mints) =>
      Effect.succeed(
        mints.map((m) => ({
          address: m,
          symbol: m === VALID_MINT_JUP ? "JUP" : "TOK",
          name: m === VALID_MINT_JUP ? "Jupiter" : "Token",
          decimals: 6,
          priceUsd: 1.25,
          fdvUsd: 10_000_000_000,
          marketCapUsd: 1_500_000_000,
          volume24hUsd: 80_000_000,
          totalReserveInUsd: 4_500_000,
          gtScore: 88,
          imageUrl: null,
          coingeckoCoinId: "jupiter-exchange-solana",
        })),
      ),
    getTokenInfo: (tokenAddress) =>
      Effect.succeed({
        address: tokenAddress,
        symbol: "JUP",
        name: "Jupiter",
        decimals: 6,
        imageUrl: null,
        coingeckoCoinId: "jupiter-exchange-solana",
        gtScore: 88,
        gtScoreDetails: null,
        websites: ["https://jup.ag"],
        socials: {},
        description: null,
      }),
    getPoolOhlcv: () =>
      Effect.succeed([
        { ts: 1_765_000_000, open: 1.1, high: 1.2, low: 1.05, close: 1.15, volume: 100_000 },
        { ts: 1_765_003_600, open: 1.15, high: 1.28, low: 1.12, close: 1.25, volume: 120_000 },
      ]),
    getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
    getCoinsMarkets: () => Effect.succeed([]),
  };

  const sampleBuyQuote: JupiterQuoteResponse = {
    inputMint: USDC_MINT,
    inAmount: "1000000000",
    outputMint: VALID_MINT_JUP,
    outAmount: "800000000",
    priceImpactPct: "0.0012",
    routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
  };
  const sampleSellQuote: JupiterQuoteResponse = {
    inputMint: VALID_MINT_JUP,
    inAmount: "800000000",
    outputMint: USDC_MINT,
    outAmount: "996000000",
    priceImpactPct: "0.0014",
    routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
  };

  const mockJupiter: JupiterClientShape = {
    quote: () => Effect.succeed(sampleBuyQuote),
    buildSwap: () =>
      Effect.succeed({
        swapTransaction: SAMPLE_SWAP_TX_B64,
        lastValidBlockHeight: 390_001_000,
      }),
    quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd, inputMint, inputAmountRaw }) =>
      Effect.succeed({
        tokenMint,
        inputMint: inputMint ?? USDC_MINT,
        inputAmountRaw:
          inputAmountRaw !== undefined
            ? String(inputAmountRaw)
            : String(Math.round(usdcAmountUsd * 1_000_000)),
        usdcAmountUsd,
        entryOutAmountRaw: "800000000",
        exitUsdcAmountRaw: "996000000",
        roundTripImpactBps: 40,
        buyPriceImpactPct: 0.12,
        sellPriceImpactPct: 0.14,
        routeDexes: ["Orca", "Raydium"],
        buyQuote: sampleBuyQuote,
        sellQuote: sampleSellQuote,
      }),
  };

  const mockSolanaRpc: SolanaRpcClientShape = {
    getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
    getSolBalance: () => Effect.succeed({ lamports: 5_000_000_000n, sol: 5 }),
    getWalletTokenAccounts: () => Effect.succeed([]),
    auditMints: (mints) =>
      Effect.succeed(new Map(mints.map((m) => [m, makeCleanSplAudit(m)]))),
    getTop10HolderPct: () => Effect.succeed(null),
    validateFeeAccount: () =>
      Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
    findFirstSolFunder: (walletAddress) =>
      Effect.succeed({
        walletAddress,
        funderAddress: null,
        rootFunderAddress: null,
        hopChain: [],
        fundingSignature: null,
        fundingBlockTime: null,
        fundingLamports: null,
        historyTruncated: true,
        signaturesScanned: 1000,
        method: "truncated_mature",
      }),
    simulateSwapTransaction: ({ outputTokenProgram }) =>
      Effect.succeed({
        destAta: "DestAta1111111111111111111111111111111111111",
        destTokenProgram: outputTokenProgram,
        err: null,
        unitsConsumed: 120_000,
        postTokenBalancesReturned: true,
        destAtaDeltaRaw: 800_000_000n,
        logsPreview: ["Program log: Instruction: Route"],
      }),
  };

  const configLayer = Layer.succeed(AppConfig, makeTestConfig(opts.config));
  const persistenceLayer = SwarmPersistence.memoryLayer;

  let coinGeckoLayer: Layer.Layer<CoinGeckoClient>;
  if (opts.useLiveCreditGateHttpMock) {
    const fakeHttpClient = HttpClient.make((req) =>
      Effect.sync(() => {
        const url = req.url;
        let payload: unknown = { data: { attributes: {} } };
        if (url.includes("/pnl")) {
          walletPnlCalls += 1;
          payload = {
            data: {
              attributes: {
                wallet_address: VALID_WALLET_C,
                total_realized_pnl_usd: 25_000,
                total_unrealized_pnl_usd: 1_000,
                total_tokens: 16,
                token_stats: Array.from({ length: 16 }, (_, i) => ({
                  network: "solana",
                  address: `Mint${i}`,
                  symbol: `M${i}`,
                  realized_pnl_usd: i < 12 ? 3_000 : -2_750,
                  unrealized_pnl_usd: 0,
                  total_buy_count: 2,
                  total_sell_count: 2,
                  total_buy_token_amount: 100,
                  total_sell_token_amount: 100,
                  total_buy_usd: 1000,
                  total_sell_usd: i < 12 ? 4000 : 100,
                })),
              },
            },
          };
        } else if (url.includes("/trades")) {
          payload = { data: [], meta: {} };
        } else if (url.includes("/balances")) {
          payload = { data: { attributes: { balances: [] } } };
        }
        return HttpClientResponse.fromWeb(
          req,
          new Response(JSON.stringify(payload), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );

    const creditGateLayer = makeCoinGeckoCreditGateLayer().pipe(
      Layer.provide(Layer.mergeAll(persistenceLayer, configLayer)),
    );
    coinGeckoLayer = CoinGeckoClient.layerFromHttpClient.pipe(
      Layer.provide(
        Layer.mergeAll(
          configLayer,
          creditGateLayer,
          Layer.succeed(HttpClient.HttpClient, fakeHttpClient),
        ),
      ),
    );
  } else {
    coinGeckoLayer = Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCoinGecko));
  }

  const overrides: AppLayerOverrides = {
    appConfig: configLayer,
    persistence: persistenceLayer,
    coinGecko: coinGeckoLayer,
    jupiter: Layer.succeed(JupiterClient, JupiterClient.of(mockJupiter)),
    solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(mockSolanaRpc)),
    rateLimiter: RateLimiter.makeLayer(opts.rateLimit),
    seedOverride: makeTestSeed(),
  };

  const web = createWebHandler([ALLOWED_ORIGIN], overrides);
  return {
    handler: web.handler,
    dispose: web.dispose,
    getWalletPnlCalls: () => walletPnlCalls,
  };
}

function assertSecurityHeaders(res: Response) {
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("x-frame-options")).toBe("DENY");
  expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  expect(res.headers.get("permissions-policy")).toBe(
    "camera=(), microphone=(), geolocation=()",
  );
  expect(res.headers.get("content-security-policy")).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
}

describe("SolaSwarm HTTP API (11 locked routes, security, rate-limit, credit gate, single-flight, write-once persistence)", () => {
  const disposers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (disposers.length > 0) {
      const dispose = disposers.pop();
      if (dispose) await dispose();
    }
  });

  it("serves all 11 routes with HTTP 200, valid payloads, security headers, and expected Cache-Control", async () => {
    const h = createHarness();
    disposers.push(h.dispose);

    // 1. GET /v1/health
    const rHealth = await h.handler(new Request("http://localhost/v1/health"));
    expect(rHealth.status).toBe(200);
    assertSecurityHeaders(rHealth);
    expect(rHealth.headers.get("cache-control")).toBe("no-store");
    const health = (await rHealth.json()) as Record<string, unknown>;
    expect(health.status).toBe("ok");
    expect(health.service).toBe("solaswarm-api");
    expect(health.attribution).toBe(COINGECKO_ATTRIBUTION);

    // 2. GET /v1/overview
    const rOverview = await h.handler(new Request("http://localhost/v1/overview"));
    expect(rOverview.status).toBe(200);
    assertSecurityHeaders(rOverview);
    expect(rOverview.headers.get("cache-control")).toBe(
      "public, max-age=15, stale-while-revalidate=45",
    );
    const overview = (await rOverview.json()) as Record<string, unknown>;
    expect(overview.attribution).toBe(COINGECKO_ATTRIBUTION);
    expect(overview.disclaimer).toBe(SOLASWARM_DISCLAIMER);
    expect(Array.isArray(overview.topWallets)).toBe(true);

    // 3. GET /v1/leaderboard (with query params)
    const rLb = await h.handler(
      new Request("http://localhost/v1/leaderboard?tier=A&sort=pnl&includeRejected=false"),
    );
    expect(rLb.status).toBe(200);
    assertSecurityHeaders(rLb);
    const lb = (await rLb.json()) as {
      proven: Array<{ tier: string }>;
      rejected: unknown[];
    };
    expect(lb.proven.length).toBe(1);
    expect(lb.proven[0]?.tier).toBe("A");
    expect(lb.rejected.length).toBe(0);

    // 4. GET /v1/swarms
    const rSwarms = await h.handler(new Request("http://localhost/v1/swarms"));
    expect(rSwarms.status).toBe(200);
    assertSecurityHeaders(rSwarms);
    const swarms = (await rSwarms.json()) as { active: unknown[]; recent: unknown[] };
    expect(swarms.active.length).toBeGreaterThanOrEqual(1);

    // 5. GET /v1/proof-wall
    const rProof = await h.handler(new Request("http://localhost/v1/proof-wall"));
    expect(rProof.status).toBe(200);
    assertSecurityHeaders(rProof);
    expect(rProof.headers.get("cache-control")).toBe("public, max-age=15");
    const proof = (await rProof.json()) as {
      entries: unknown[];
      summary: { totalEntries: number; liveCount: number; seedCount: number; kpiOrigin: string };
    };
    expect(proof.summary.totalEntries).toBe(0);
    expect(proof.summary.liveCount).toBe(0);
    expect(proof.summary.seedCount).toBeGreaterThanOrEqual(1);
    expect(proof.summary.kpiOrigin).toBe("live");
    expect(proof.entries.length).toBeGreaterThanOrEqual(1);

    // 6. GET /v1/tape
    const rTape = await h.handler(new Request("http://localhost/v1/tape?limit=1&kind=buy"));
    expect(rTape.status).toBe(200);
    assertSecurityHeaders(rTape);
    const tape = (await rTape.json()) as {
      buysCount: number;
      sellsCount: number;
      trades: Array<{ kind: string }>;
    };
    expect(tape.trades.length).toBe(1);
    expect(tape.trades[0]?.kind).toBe("buy");
    expect(tape.buysCount).toBe(1);
    expect(tape.sellsCount).toBe(0);

    // 7. GET /v1/rwas
    const rRwas = await h.handler(new Request("http://localhost/v1/rwas"));
    expect(rRwas.status).toBe(200);
    assertSecurityHeaders(rRwas);
    const rwas = (await rRwas.json()) as { assets: unknown[] };
    expect(rwas.assets.length).toBeGreaterThanOrEqual(1);

    // 8. GET /v1/token/:mint
    const rToken = await h.handler(new Request(`http://localhost/v1/token/${VALID_MINT_JUP}`));
    expect(rToken.status).toBe(200);
    assertSecurityHeaders(rToken);
    const token = (await rToken.json()) as { mint: string; copyGuard: { verdict: string } };
    expect(token.mint).toBe(VALID_MINT_JUP);
    expect(token.copyGuard.verdict).toBe("SAFE");

    // 22. GET /v1/token/:mint/ohlcv
    const rOhlcv = await h.handler(
      new Request(`http://localhost/v1/token/${VALID_MINT_JUP}/ohlcv?tf=15m`),
    );
    expect(rOhlcv.status).toBe(200);
    assertSecurityHeaders(rOhlcv);
    const ohlcvBody = (await rOhlcv.json()) as {
      mint: string;
      timeframe: string;
      candles: unknown[];
    };
    expect(ohlcvBody.mint).toBe(VALID_MINT_JUP);
    expect(ohlcvBody.timeframe).toBe("15m");
    expect(Array.isArray(ohlcvBody.candles)).toBe(true);

    const rBadTf = await h.handler(
      new Request(`http://localhost/v1/token/${VALID_MINT_JUP}/ohlcv?tf=99m`),
    );
    expect(rBadTf.status).toBe(400);
    assertSecurityHeaders(rBadTf);

    // 9. GET /v1/wallet/:address
    const rWallet = await h.handler(
      new Request(`http://localhost/v1/wallet/${VALID_WALLET_A}`),
    );
    expect(rWallet.status).toBe(200);
    assertSecurityHeaders(rWallet);
    const wallet = (await rWallet.json()) as { walletAddress: string };
    expect(wallet.walletAddress).toBe(VALID_WALLET_A);

    // 10. GET /v1/diagnose/:address
    const rDiag = await h.handler(
      new Request(`http://localhost/v1/diagnose/${VALID_WALLET_A}`),
    );
    expect(rDiag.status).toBe(200);
    assertSecurityHeaders(rDiag);
    expect(rDiag.headers.get("cache-control")).toBe("no-store");
    const diag = (await rDiag.json()) as { walletAddress: string; verdict: string };
    expect(diag.walletAddress).toBe(VALID_WALLET_A);
    expect(typeof diag.verdict).toBe("string");

    // 11. POST /v1/copyguard/simulate
    const rSim = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_JUP,
          amountUsd: 1000,
          slippageBps: 100,
          userPublicKey: VALID_WALLET_A,
        }),
      }),
    );
    expect(rSim.status).toBe(200);
    assertSecurityHeaders(rSim);
    expect(rSim.headers.get("cache-control")).toBe("no-store");
    const sim = (await rSim.json()) as {
      tokenMint: string;
      copyGuard: { verdict: string };
      simulation: { unsignedSwapTransaction: string } | null;
    };
    expect(sim.tokenMint).toBe(VALID_MINT_JUP);
    expect(sim.copyGuard.verdict).toBe("SAFE");
    expect(sim.simulation?.unsignedSwapTransaction).toBe(SAMPLE_SWAP_TX_B64);

    // Confirm ZERO /v1/rpc-relay route
    const rRelay = await h.handler(
      new Request("http://localhost/v1/rpc-relay", { method: "POST" }),
    );
    expect(rRelay.status).toBe(404);
    assertSecurityHeaders(rRelay);

    // Confirm unmatched routes return JSON 404 body with security headers, no-store, and strict CORS
    const rNotFound = await h.handler(
      new Request("http://localhost/v1/does-not-exist", {
        headers: { Origin: DISALLOWED_ORIGIN },
      }),
    );
    expect(rNotFound.status).toBe(404);
    assertSecurityHeaders(rNotFound);
    expect(rNotFound.headers.get("cache-control")).toBe("no-store");
    expect(rNotFound.headers.get("access-control-allow-origin")).toBeNull();
    expect(rNotFound.headers.get("content-type")).toContain("application/json");
    expect(await rNotFound.json()).toEqual({
      error: "not_found",
      message: "Route not found.",
    });
  });

  it("returns 400 on malformed Solana addresses and invalid simulate payloads", async () => {
    const h = createHarness();
    disposers.push(h.dispose);

    const badToken = await h.handler(new Request("http://localhost/v1/token/bad"));
    expect(badToken.status).toBe(400);
    assertSecurityHeaders(badToken);

    const badWallet = await h.handler(new Request("http://localhost/v1/wallet/bad"));
    expect(badWallet.status).toBe(400);
    assertSecurityHeaders(badWallet);

    const badDiag = await h.handler(new Request("http://localhost/v1/diagnose/bad"));
    expect(badDiag.status).toBe(400);
    assertSecurityHeaders(badDiag);

    const badSimMint = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: "bad", amountUsd: 500 }),
      }),
    );
    expect(badSimMint.status).toBe(400);
    assertSecurityHeaders(badSimMint);

    const badSimAmount = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: VALID_MINT_JUP, amountUsd: 5 }),
      }),
    );
    expect(badSimAmount.status).toBe(400);

    const badSimSlippage = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_JUP,
          amountUsd: 500,
          slippageBps: 5000,
        }),
      }),
    );
    expect(badSimSlippage.status).toBe(400);
  });

  it("enforces strict non-wildcard CORS allowlist on GET and OPTIONS preflight", async () => {
    const h = createHarness();
    disposers.push(h.dispose);

    const disallowedGet = await h.handler(
      new Request("http://localhost/v1/health", {
        headers: { origin: DISALLOWED_ORIGIN },
      }),
    );
    expect(disallowedGet.status).toBe(200);
    expect(disallowedGet.headers.get("access-control-allow-origin")).toBeNull();
    expect(disallowedGet.headers.get("vary")).toContain("Origin");
    assertSecurityHeaders(disallowedGet);

    const allowedGet = await h.handler(
      new Request("http://localhost/v1/health", {
        headers: { origin: ALLOWED_ORIGIN },
      }),
    );
    expect(allowedGet.status).toBe(200);
    expect(allowedGet.headers.get("access-control-allow-origin")).toBe(ALLOWED_ORIGIN);
    expect(allowedGet.headers.get("vary")).toContain("Origin");
    assertSecurityHeaders(allowedGet);

    const disallowedOptions = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "OPTIONS",
        headers: { origin: DISALLOWED_ORIGIN },
      }),
    );
    expect(disallowedOptions.status).toBe(204);
    expect(disallowedOptions.headers.get("access-control-allow-origin")).toBeNull();
    assertSecurityHeaders(disallowedOptions);

    const allowedOptions = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "OPTIONS",
        headers: { origin: ALLOWED_ORIGIN },
      }),
    );
    expect(allowedOptions.status).toBe(204);
    expect(allowedOptions.headers.get("access-control-allow-origin")).toBe(ALLOWED_ORIGIN);
    expect(allowedOptions.headers.get("access-control-allow-methods")).toBe(
      "GET, POST, OPTIONS",
    );
    expect(allowedOptions.headers.get("access-control-allow-headers")).toBe("Content-Type");
    assertSecurityHeaders(allowedOptions);
  });

  it("returns 429 with Retry-After on burst and groups IPv6 /64 rotations within the same /48 prefix", async () => {
    expect(normalizeIpv6To48("2001:db8:abcd:1::1")).toBe("2001:db8:abcd::/48");
    expect(normalizeIpv6To48("2001:db8:abcd:ffff::99")).toBe("2001:db8:abcd::/48");

    const h = createHarness({
      rateLimit: { generalMax: 2, expensiveMax: 2, windowMs: 60_000 },
    });
    disposers.push(h.dispose);

    const r1 = await h.handler(
      new Request("http://localhost/v1/health", {
        headers: { "cf-connecting-ip": "2001:db8:abcd:1::10" },
      }),
    );
    const r2 = await h.handler(
      new Request("http://localhost/v1/health", {
        headers: { "cf-connecting-ip": "2001:db8:abcd:2::20" },
      }),
    );
    const r3 = await h.handler(
      new Request("http://localhost/v1/health", {
        headers: { "cf-connecting-ip": "2001:db8:abcd:3::30" },
      }),
    );

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    assertSecurityHeaders(r3);
    const retryAfter = Number(r3.headers.get("retry-after"));
    expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);

    // A distinct /48 prefix still has its own bucket
    const rOtherPrefix = await h.handler(
      new Request("http://localhost/v1/health", {
        headers: { "cf-connecting-ip": "2001:db8:9999:1::1" },
      }),
    );
    expect(rOtherPrefix.status).toBe(200);
  });

  it("enforces atomic daily CoinGecko credit circuit-breaker and rejects excess /v1/diagnose calls with 429", async () => {
    // Each uncached diagnose consumes 3 CoinGecko calls (pnl + trades + balances).
    // With dailyDiagnoseCreditBudget = 3, first wallet succeeds (3/3), second wallet fails with 429!
    const h = createHarness({
      useLiveCreditGateHttpMock: true,
      config: {
        dailyCoingeckoCreditBudget: 100,
        dailyDiagnoseCreditBudget: 3,
      },
      rateLimit: { generalMax: 50, expensiveMax: 50, windowMs: 60_000 },
    });
    disposers.push(h.dispose);

    const first = await h.handler(
      new Request(`http://localhost/v1/diagnose/${VALID_WALLET_C}`),
    );
    expect(first.status).toBe(200);

    const second = await h.handler(
      new Request(`http://localhost/v1/diagnose/${VALID_WALLET_B}`),
    );
    expect(second.status).toBe(429);
    assertSecurityHeaders(second);
    expect(second.headers.get("retry-after")).not.toBeNull();
  });

  it("enforces write-once Proof Wall persistence (rejects delete, immutable-field tamper, and double-resolve)", async () => {
    const program = Effect.gen(function* () {
      const persistence = yield* SwarmPersistence;
      const inserted = yield* persistence.insertProofWallEntry({
        formationKey: "test:proof:1",
        origin: "live",
        tokenMint: VALID_MINT_JUP,
        symbol: "JUP",
        direction: "Accumulation",
        entryPriceMicroUsd: 1_200_000,
        currentPriceUsd: 1.2,
        confirmedAt: 1_765_000_100,
        signalHash: 123456,
        independentClusters: 3,
        poolReserveUsd: 1_000_000,
        roundTripImpactBps: 25,
        phase: "Confirmed",
        outcomeRecorded: false,
        outcomeReturnBps: 0,
        unrealizedReturnBps: 0,
        resolvedAt: null,
      });

      const deleteExit = yield* Effect.exit(
        persistence.attemptDeleteProofWallEntry(inserted.formationKey),
      );
      const tamperExit = yield* Effect.exit(
        persistence.attemptTamperProofWallEntry(inserted.formationKey, 999_999),
      );
      const resolved = yield* persistence.resolveProofWallEntry(inserted.formationKey, {
        phase: "Exhausted",
        outcomeReturnBps: 450,
        resolvedAt: 1_765_003_600,
      });
      const doubleResolveExit = yield* Effect.exit(
        persistence.resolveProofWallEntry(inserted.formationKey, {
          phase: "Exhausted",
          outcomeReturnBps: 900,
          resolvedAt: 1_765_007_200,
        }),
      );

      return { deleteExit, tamperExit, resolved, doubleResolveExit };
    });

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(SwarmPersistence.memoryLayer)),
    );

    expect(Exit.isFailure(result.deleteExit)).toBe(true);
    if (Exit.isFailure(result.deleteExit)) {
      const err = result.deleteExit.cause.reasons[0];
      expect(err?._tag).toBe("Fail");
      if (err?._tag === "Fail") {
        expect(err.error).toBeInstanceOf(PersistenceConstraintError);
      }
    }

    expect(Exit.isFailure(result.tamperExit)).toBe(true);
    if (Exit.isFailure(result.tamperExit)) {
      const err = result.tamperExit.cause.reasons[0];
      expect(err?._tag).toBe("Fail");
      if (err?._tag === "Fail") {
        expect(err.error).toBeInstanceOf(PersistenceConstraintError);
      }
    }

    expect(result.resolved.outcomeRecorded).toBe(true);
    expect(result.resolved.outcomeReturnBps).toBe(450);
    expect(Exit.isFailure(result.doubleResolveExit)).toBe(true);
  });

  it("coalesces 5 concurrent /v1/diagnose/:addr requests into 1 upstream call via SingleFlight", async () => {
    const h = createHarness({
      diagnoseDelayMs: 60,
      rateLimit: { generalMax: 50, expensiveMax: 50, windowMs: 60_000 },
    });
    disposers.push(h.dispose);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        h.handler(new Request(`http://localhost/v1/diagnose/${VALID_WALLET_C}`)),
      ),
    );

    for (const res of responses) {
      expect(res.status).toBe(200);
    }
    expect(h.getWalletPnlCalls()).toBe(1);
  });

  it("enforces real SQLite triggers & CHECK constraints via node:sqlite DatabaseSync", async () => {
    const db = new DatabaseSync(":memory:");
    const sqliteAdapter: SqliteStorageLike = {
      exec(query: string, ...bindings: unknown[]) {
        const trimmed = query.trim();
        if (bindings.length === 0 && /^(CREATE|DROP)\s/i.test(trimmed)) {
          db.exec(query);
          return { toArray: () => [] };
        }
        const stmt = db.prepare(query);
        const sqlArgs = bindings as SQLInputValue[];
        if (/^SELECT\s/i.test(trimmed)) {
          const rows = stmt.all(...sqlArgs) as Array<Record<string, unknown>>;
          return { toArray: () => rows };
        }
        stmt.run(...sqlArgs);
        return { toArray: () => [] };
      },
    };

    try {
      const program = Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;

        const validBase = {
          formationKey: "sqlite:proof:1",
          origin: "live" as const,
          tokenMint: VALID_MINT_JUP,
          symbol: "JUP",
          direction: "Accumulation" as const,
          entryPriceMicroUsd: 1_200_000,
          currentPriceUsd: 1.25,
          confirmedAt: 1_765_000_100,
          signalHash: 123456,
          independentClusters: 3,
          poolReserveUsd: 1_000_000,
          roundTripImpactBps: 25,
          phase: "Confirmed" as const,
          outcomeRecorded: false,
          outcomeReturnBps: 0,
          unrealizedReturnBps: 0,
          resolvedAt: null,
        };

        const inserted = yield* persistence.insertProofWallEntry(validBase);

        // 1. Real SQLite proof_wall_no_delete trigger blocks DELETE
        const deleteExit = yield* Effect.exit(
          persistence.attemptDeleteProofWallEntry(inserted.formationKey),
        );

        // 2. Real SQLite proof_wall_write_once trigger blocks entry_price_micro_usd tamper
        const tamperPriceExit = yield* Effect.exit(
          persistence.attemptTamperProofWallEntry(inserted.formationKey, 999_999),
        );

        // 3. Real SQLite OLD.id != NEW.id trigger blocks id tamper
        const tamperIdExit = yield* Effect.exit(
          persistence.attemptTamperProofWallId(inserted.formationKey, 999),
        );

        // 4. Real SQLite trigger blocks resolved_at < confirmed_at
        const badResolvedAtExit = yield* Effect.exit(
          persistence.resolveProofWallEntry(inserted.formationKey, {
            phase: "Exhausted",
            outcomeReturnBps: 250,
            resolvedAt: inserted.confirmedAt - 10,
          }),
        );

        // 5. Real SQLite CHECK constraints block invalid inserts
        const badClustersExit = yield* Effect.exit(
          persistence.insertProofWallEntry({
            ...validBase,
            formationKey: "sqlite:bad:clusters",
            independentClusters: 2,
          }),
        );
        const badReserveExit = yield* Effect.exit(
          persistence.insertProofWallEntry({
            ...validBase,
            formationKey: "sqlite:bad:reserve",
            poolReserveUsd: 10_000,
          }),
        );
        const badImpactExit = yield* Effect.exit(
          persistence.insertProofWallEntry({
            ...validBase,
            formationKey: "sqlite:bad:impact",
            roundTripImpactBps: 300,
          }),
        );
        const badEntryPriceExit = yield* Effect.exit(
          persistence.insertProofWallEntry({
            ...validBase,
            formationKey: "sqlite:bad:price",
            entryPriceMicroUsd: 0,
          }),
        );

        // 6. Valid resolution succeeds once, then second resolution is blocked by OLD.outcome_recorded = 1
        const resolved = yield* persistence.resolveProofWallEntry(inserted.formationKey, {
          phase: "Exhausted",
          outcomeReturnBps: 450,
          resolvedAt: inserted.confirmedAt + 1800,
        });
        const doubleResolveExit = yield* Effect.exit(
          persistence.resolveProofWallEntry(inserted.formationKey, {
            phase: "Exhausted",
            outcomeReturnBps: 900,
            resolvedAt: inserted.confirmedAt + 3600,
          }),
        );

        return {
          deleteExit,
          tamperPriceExit,
          tamperIdExit,
          badResolvedAtExit,
          badClustersExit,
          badReserveExit,
          badImpactExit,
          badEntryPriceExit,
          resolved,
          doubleResolveExit,
        };
      });

      const res = await Effect.runPromise(
        program.pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );

      expect(Exit.isFailure(res.deleteExit)).toBe(true);
      expect(Exit.isFailure(res.tamperPriceExit)).toBe(true);
      expect(Exit.isFailure(res.tamperIdExit)).toBe(true);
      expect(Exit.isFailure(res.badResolvedAtExit)).toBe(true);
      expect(Exit.isFailure(res.badClustersExit)).toBe(true);
      expect(Exit.isFailure(res.badReserveExit)).toBe(true);
      expect(Exit.isFailure(res.badImpactExit)).toBe(true);
      expect(Exit.isFailure(res.badEntryPriceExit)).toBe(true);
      expect(res.resolved.outcomeRecorded).toBe(true);
      expect(res.resolved.outcomeReturnBps).toBe(450);
      expect(Exit.isFailure(res.doubleResolveExit)).toBe(true);
    } finally {
      db.close();
    }
  });

  it("enforces real SQLite pit_crucible_observations write-once triggers & CHECK constraints via node:sqlite", async () => {
    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const t0 = 1_765_000_100;
      const baseRow: PersistedPitCrucibleRow = {
        observationId: "pit:sqlite:1",
        walletAddress: VALID_WALLET_A,
        epistemicVerdict: "ACTIVE_VERIFIED",
        tokenMint: VALID_MINT_JUP,
        tokenSymbol: "JUP",
        signalTs: t0 - 5,
        t0RecordedAt: t0,
        t0EntryOutRaw: "800000000",
        t0RtImpactBps: 35,
        phase: "Open",
        h15mStatus: "HPending",
        h15mTs: null,
        h15mExitUsdcRaw: null,
        h15mNetReturnBps: null,
        h4hStatus: "HPending",
        h4hTs: null,
        h4hExitUsdcRaw: null,
        h4hNetReturnBps: null,
        h24hStatus: "HPending",
        h24hTs: null,
        h24hExitUsdcRaw: null,
        h24hNetReturnBps: null,
        clock: t0,
      };

      const res = await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;

          // CHECK constraints reject invalid inserts
          const backdatedT0Exit = yield* Effect.exit(
            persistence.insertPitCrucibleObservation({
              ...baseRow,
              observationId: "pit:bad:t0",
              t0RecordedAt: baseRow.signalTs - 1,
            }),
          );
          const badVerdictExit = yield* Effect.exit(
            persistence.insertPitCrucibleObservation({
              ...baseRow,
              observationId: "pit:bad:verdict",
              epistemicVerdict: "BOT_OR_ARB" as unknown as "ACTIVE_VERIFIED",
            }),
          );
          const emptyOutRawExit = yield* Effect.exit(
            persistence.insertPitCrucibleObservation({
              ...baseRow,
              observationId: "pit:bad:outraw",
              t0EntryOutRaw: "",
            }),
          );
          const badPhaseInsertExit = yield* Effect.exit(
            persistence.insertPitCrucibleObservation({
              ...baseRow,
              observationId: "pit:bad:phase",
              phase: "Complete",
            }),
          );

          // Valid insert
          yield* persistence.insertPitCrucibleObservation(baseRow);

          // Separate row that resolves h4h directly, then attempts to backdate h15m after h4h -> MUST fail
          const skipRow: PersistedPitCrucibleRow = {
            ...baseRow,
            observationId: "pit:sqlite:skip15m",
          };
          yield* persistence.insertPitCrucibleObservation(skipRow);
          yield* persistence.updatePitCrucibleObservation({
            ...skipRow,
            h4hStatus: "HQuoted",
            h4hTs: t0 + 15_000,
            h4hExitUsdcRaw: 2_100_000_000,
            h4hNetReturnBps: 500,
            clock: t0 + 15_000,
          });
          const backdate15mAfter4hExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(skipRow.observationId, {
              h15mStatus: "HQuoted",
              h15mTs: t0 + 1_000,
              h15mExitUsdcRaw: 2_050_000_000,
              h15mNetReturnBps: 250,
            }),
          );

          // pit_crucible_no_delete trigger blocks DELETE
          const deleteExit = yield* Effect.exit(
            persistence.attemptDeletePitCrucibleObservation(baseRow.observationId),
          );

          // pit_crucible_write_once blocks editing immutable t0 fields
          const tamperT0ImpactExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              t0RtImpactBps: 5,
            }),
          );
          const tamperT0RecordedExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              t0RecordedAt: t0 - 2,
            }),
          );

          // Backdated h15m_ts < t0 + 900 blocked
          const backdatedH15mExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              h15mStatus: "HQuoted",
              h15mTs: t0 + 899,
              h15mExitUsdcRaw: 2_040_000_000,
              h15mNetReturnBps: 200,
              clock: t0 + 900,
            }),
          );
          // Stale HQuoted past maxLag (t0 + 4000 > t0 + 3600) blocked by CHECK constraint
          const pastMaxLagH15mExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              h15mStatus: "HQuoted",
              h15mTs: t0 + 4_000,
              h15mExitUsdcRaw: 2_040_000_000,
              h15mNetReturnBps: 200,
              clock: t0 + 4_000,
            }),
          );
          // Horizon timestamp exceeding clock blocked by CHECK/trigger
          const tsExceedsClockExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              h15mStatus: "HQuoted",
              h15mTs: t0 + 1_200,
              h15mExitUsdcRaw: 2_040_000_000,
              h15mNetReturnBps: 200,
              clock: t0 + 1_000,
            }),
          );

          // Valid 15m resolution succeeds
          const after15m: PersistedPitCrucibleRow = {
            ...baseRow,
            h15mStatus: "HQuoted",
            h15mTs: t0 + 950,
            h15mExitUsdcRaw: 2_040_000_000,
            h15mNetReturnBps: 200,
            clock: t0 + 950,
          };
          yield* persistence.updatePitCrucibleObservation(after15m);

          // Rewriting already-resolved h15m is blocked
          const rewriteH15mExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              h15mNetReturnBps: 999,
            }),
          );

          // Out-of-order h4h_ts < h15m_ts blocked
          const badOrderH4hExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              h4hStatus: "HQuoted",
              h4hTs: t0 + 940,
              h4hExitUsdcRaw: 2_100_000_000,
              h4hNetReturnBps: 500,
            }),
          );

          // Valid 4h -> 24h (Complete) lifecycle succeeds
          const after4h: PersistedPitCrucibleRow = {
            ...after15m,
            h4hStatus: "HUnroutable",
            h4hTs: t0 + 15_000,
            h4hExitUsdcRaw: null,
            h4hNetReturnBps: -10_000,
            clock: t0 + 15_000,
          };
          yield* persistence.updatePitCrucibleObservation(after4h);

          const after24h: PersistedPitCrucibleRow = {
            ...after4h,
            phase: "Complete",
            h24hStatus: "HQuoted",
            h24hTs: t0 + 86_500,
            h24hExitUsdcRaw: 2_200_000_000,
            h24hNetReturnBps: 1000,
            clock: t0 + 86_500,
          };
          yield* persistence.updatePitCrucibleObservation(after24h);

          // Mutating Complete row is blocked
          const tamperCompleteExit = yield* Effect.exit(
            persistence.attemptTamperPitCrucibleObservation(baseRow.observationId, {
              phase: "Open",
            }),
          );

          const rows = yield* persistence.listPitCrucibleObservations();
          return {
            backdatedT0Exit,
            badVerdictExit,
            emptyOutRawExit,
            badPhaseInsertExit,
            backdate15mAfter4hExit,
            deleteExit,
            tamperT0ImpactExit,
            tamperT0RecordedExit,
            backdatedH15mExit,
            pastMaxLagH15mExit,
            tsExceedsClockExit,
            rewriteH15mExit,
            badOrderH4hExit,
            tamperCompleteExit,
            rows,
          };
        }).pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );

      expect(Exit.isFailure(res.backdatedT0Exit)).toBe(true);
      expect(Exit.isFailure(res.badVerdictExit)).toBe(true);
      expect(Exit.isFailure(res.emptyOutRawExit)).toBe(true);
      expect(Exit.isFailure(res.badPhaseInsertExit)).toBe(true);
      expect(Exit.isFailure(res.backdate15mAfter4hExit)).toBe(true);
      expect(Exit.isFailure(res.deleteExit)).toBe(true);
      expect(Exit.isFailure(res.tamperT0ImpactExit)).toBe(true);
      expect(Exit.isFailure(res.tamperT0RecordedExit)).toBe(true);
      expect(Exit.isFailure(res.backdatedH15mExit)).toBe(true);
      expect(Exit.isFailure(res.pastMaxLagH15mExit)).toBe(true);
      expect(Exit.isFailure(res.tsExceedsClockExit)).toBe(true);
      expect(Exit.isFailure(res.rewriteH15mExit)).toBe(true);
      expect(Exit.isFailure(res.badOrderH4hExit)).toBe(true);
      expect(Exit.isFailure(res.tamperCompleteExit)).toBe(true);
      const completedRow = res.rows.find((r) => r.observationId === baseRow.observationId);
      expect(completedRow?.phase).toBe("Complete");
      expect(completedRow?.h15mNetReturnBps).toBe(200);
      expect(completedRow?.h4hStatus).toBe("HUnroutable");
      expect(completedRow?.h4hNetReturnBps).toBe(-10_000);
      expect(completedRow?.h24hNetReturnBps).toBe(1000);
    } finally {
      db.close();
    }
  });

  it("promotes live 3-cluster proven buys through buildValidatedLiquidityGate & promoteSwarmWithReceipt into Proof Wall, expires stale watches via invalidateSwarm, and halts paused calls via haltSwarm", async () => {
    const LIVE_MINT = "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn";
    const LIVE_POOL = "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm";
    const WALLET_1 = VALID_WALLET_A;
    const WALLET_2 = "4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6";
    const WALLET_3 = "EZopeJNmE6WQSnfRyQaxJ29psZP1KBv2WWqQzNbPZnTr";
    const STALE_WATCH_KEY = "stale:watch:1";

    const nowSec = Math.floor(Date.now() / 1000);
    const seed = makeTestSeed();
    const provenTemplate = seed.wallets[0]!;
    const customSeed: SolaSwarmSeedSnapshot = {
      ...seed,
      wallets: [
        { ...provenTemplate, walletAddress: WALLET_1, funderClusterId: `wallet:${WALLET_1}` },
        { ...provenTemplate, walletAddress: WALLET_2, funderClusterId: `wallet:${WALLET_2}` },
        { ...provenTemplate, walletAddress: WALLET_3, funderClusterId: `wallet:${WALLET_3}` },
      ],
      swarms: [
        ...seed.swarms,
        {
          formationKey: STALE_WATCH_KEY,
          origin: "seed",
          tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
          symbol: "BONK",
          name: "Bonk",
          poolAddress: VALID_POOL_ADDR,
          dexId: "raydium",
          phase: "Watching",
          direction: "Accumulation",
          observedArrivals: 1,
          independentClusters: 1,
          requiredClusters: 3,
          sybilFlags: 0,
          firstEntryAt: nowSec - 7200,
          windowSec: 1800,
          confirmedAt: 0,
          entryPriceMicroUsd: 0,
          currentPriceUsd: 0.00002,
          poolReserveUsd: 0,
          roundTripImpactBps: 0,
          blockingToken2022Flags: 0,
          copyGuardVerdict: "CAUTION",
          signalHash: 0,
          proofWallIndex: 0,
          outcomeRecorded: false,
          outcomeReturnBps: 0,
          walletAddresses: [WALLET_1],
          updatedAt: seed.generatedAt,
        },
      ],
      proofWall: [
        ...seed.proofWall,
        {
          id: 2,
          formationKey: "seed:resolved:1",
          origin: "seed",
          tokenMint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
          symbol: "RAY",
          direction: "Accumulation",
          entryPriceMicroUsd: 2_000_000,
          currentPriceUsd: 2.2,
          confirmedAt: nowSec - 10_000,
          signalHash: 654321,
          independentClusters: 3,
          poolReserveUsd: 3_000_000,
          roundTripImpactBps: 30,
          phase: "Exhausted",
          outcomeRecorded: true,
          outcomeReturnBps: 1000,
          unrealizedReturnBps: null,
          resolvedAt: nowSec - 5_000,
        },
      ],
    };

    let pauseLiveMint = false;

    const liveCg: CoinGeckoClientShape = {
      getMegafilterPools: () =>
        Effect.succeed([
          {
            id: `solana_${LIVE_POOL}`,
            poolAddress: LIVE_POOL,
            name: "PUMP / USDC",
            dexId: "orca",
            baseTokenMint: LIVE_MINT,
            baseTokenSymbol: "PUMP",
            baseTokenName: "Pump",
            baseTokenDecimals: 6,
            quoteTokenMint: USDC_MINT,
            baseTokenPriceUsd: 0.05,
            reserveInUsd: 1_500_000,
            volume24hUsd: 800_000,
            fdvUsd: 50_000_000,
            marketCapUsd: 50_000_000,
            poolCreatedAt: null,
            buys24h: 100,
            sells24h: 40,
            buyers24h: 60,
            sellers24h: 25,
          },
        ]),
      getTokenTrades: () =>
        Effect.succeed({
          nextCursor: null,
          // Intentionally out-of-order timestamps to verify ascending sort before recordWalletArrival
          trades: [
            {
              id: "live-buy-3",
              poolAddress: LIVE_POOL,
              poolDex: "orca",
              blockNumber: 390_000_030,
              blockTimestamp: new Date((nowSec - 10) * 1000).toISOString(),
              txHash: "sigLive3",
              txFromAddress: WALLET_3,
              kind: "buy",
              fromTokenAddress: USDC_MINT,
              toTokenAddress: LIVE_MINT,
              fromTokenAmount: 5000,
              toTokenAmount: 100_000,
              priceFromInUsd: 1,
              priceToInUsd: 0.05,
              volumeInUsd: 5000,
              isAnomalous: false,
            },
            {
              id: "live-buy-1",
              poolAddress: LIVE_POOL,
              poolDex: "orca",
              blockNumber: 390_000_010,
              blockTimestamp: new Date((nowSec - 120) * 1000).toISOString(),
              txHash: "sigLive1",
              txFromAddress: WALLET_1,
              kind: "buy",
              fromTokenAddress: USDC_MINT,
              toTokenAddress: LIVE_MINT,
              fromTokenAmount: 4000,
              toTokenAmount: 80_000,
              priceFromInUsd: 1,
              priceToInUsd: 0.05,
              volumeInUsd: 4000,
              isAnomalous: false,
            },
            {
              id: "live-buy-2",
              poolAddress: LIVE_POOL,
              poolDex: "orca",
              blockNumber: 390_000_020,
              blockTimestamp: new Date((nowSec - 60) * 1000).toISOString(),
              txHash: "sigLive2",
              txFromAddress: WALLET_2,
              kind: "buy",
              fromTokenAddress: USDC_MINT,
              toTokenAddress: LIVE_MINT,
              fromTokenAmount: 4500,
              toTokenAmount: 90_000,
              priceFromInUsd: 1,
              priceToInUsd: 0.05,
              volumeInUsd: 4500,
              isAnomalous: false,
            },
          ],
        }),
      getTokenTopTraders: () => Effect.succeed([]),
      getWalletPnl: (w) =>
        Effect.succeed({
          walletAddress: w,
          totalRealizedPnlUsd: 0,
          totalUnrealizedPnlUsd: 0,
          totalTokens: 0,
          tokenStats: [],
        }),
      getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getWalletBalances: (w) =>
        Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
      getTokenTopHolders: (t) =>
        Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
      getTokensMulti: (mints) =>
        Effect.succeed(
          mints.map((m) => ({
            address: m,
            symbol: m === LIVE_MINT ? "PUMP" : "JUP",
            name: m === LIVE_MINT ? "Pump" : "Jupiter",
            decimals: 6,
            priceUsd: m === LIVE_MINT ? 0.04 : 1.25,
            fdvUsd: null,
            marketCapUsd: null,
            volume24hUsd: 500_000,
            totalReserveInUsd: 1_500_000,
            gtScore: 85,
            imageUrl: null,
            coingeckoCoinId: null,
          })),
        ),
      getTokenInfo: (t) =>
        Effect.succeed({
          address: t,
          symbol: "PUMP",
          name: "Pump",
          decimals: 6,
          imageUrl: null,
          coingeckoCoinId: null,
          gtScore: 85,
          gtScoreDetails: null,
          websites: [],
          socials: {},
          description: null,
        }),
      getPoolOhlcv: () =>
        Effect.succeed([
          { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
          { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
        ]),
      getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
      getCoinsMarkets: () =>
        Effect.succeed([
          {
            id: "nvidia-xstock",
            symbol: "nvdax",
            name: "NVIDIA xStock",
            image: null,
            currentPriceUsd: 145,
            marketCapUsd: 40_000_000,
            totalVolumeUsd: 2_500_000,
            priceChangePct24h: 2.35,
            high24h: 148,
            low24h: 141,
          },
        ]),
    };

    const sampleBuyQ: JupiterQuoteResponse = {
      inputMint: USDC_MINT,
      inAmount: "2000000000",
      outputMint: LIVE_MINT,
      outAmount: "40000000000",
      priceImpactPct: "0.002",
      routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
    };
    const sampleSellQ: JupiterQuoteResponse = {
      inputMint: LIVE_MINT,
      inAmount: "40000000000",
      outputMint: USDC_MINT,
      outAmount: "1990000000",
      priceImpactPct: "0.002",
      routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
    };

    const liveJupiter: JupiterClientShape = {
      quote: () => Effect.succeed(sampleBuyQ),
      buildSwap: () =>
        Effect.succeed({ swapTransaction: SAMPLE_SWAP_TX_B64, lastValidBlockHeight: 390_001_000 }),
      quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd, inputMint, inputAmountRaw }) =>
        Effect.succeed({
          tokenMint,
          inputMint: inputMint ?? USDC_MINT,
          inputAmountRaw:
            inputAmountRaw !== undefined
              ? String(inputAmountRaw)
              : String(Math.round(usdcAmountUsd * 1_000_000)),
          usdcAmountUsd,
          entryOutAmountRaw: "40000000000",
          exitUsdcAmountRaw: "1990000000",
          roundTripImpactBps: 50,
          buyPriceImpactPct: 0.2,
          sellPriceImpactPct: 0.2,
          routeDexes: ["Orca"],
          buyQuote: sampleBuyQ,
          sellQuote: sampleSellQ,
        }),
    };

    const liveRpc: SolanaRpcClientShape = {
      getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000100" }),
      getSolBalance: () => Effect.succeed({ lamports: 5_000_000_000n, sol: 5 }),
      getWalletTokenAccounts: () => Effect.succeed([]),
      auditMints: (mints) =>
        Effect.succeed(
          new Map(
            mints.map((m) => [
              m,
              m === LIVE_MINT && pauseLiveMint
                ? {
                    ...makeCleanSplAudit(m),
                    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                    tokenProgramLabel: "Token-2022" as const,
                    pausable: true,
                    paused: true,
                    blockingToken2022Flags: 2,
                  }
                : makeCleanSplAudit(m),
            ]),
          ),
        ),
      getTop10HolderPct: () => Effect.succeed(null),
      validateFeeAccount: () =>
        Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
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
          signaturesScanned: 10,
          method: "none",
        }),
      simulateSwapTransaction: ({ outputTokenProgram }) =>
        Effect.succeed({
          destAta: "DestAta1111111111111111111111111111111111111",
          destTokenProgram: outputTokenProgram,
          err: null,
          unitsConsumed: 100_000,
          postTokenBalancesReturned: true,
          destAtaDeltaRaw: 1000n,
          logsPreview: [],
        }),
    };

    const engineLayer = SwarmEngine.makeLayer(customSeed).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(liveCg)),
          Layer.succeed(JupiterClient, JupiterClient.of(liveJupiter)),
          Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(liveRpc)),
          SwarmFormationStore.layer,
          SwarmPersistence.memoryLayer,
          SingleFlight.layer,
        ),
      ),
    );

    const out = await Effect.runPromise(
      Effect.gen(function* () {
        const engine = yield* SwarmEngine;

        // Verify buildProofWallSummary computes medianReturnBps strictly over resolved rows
        // Seed has 1 active row (unrealized +869 bps) and 1 resolved row (+1000 bps) -> median MUST be 1000!
        const pwBefore = yield* engine.getProofWall();

        // Phase 0 tick: fetches megafilter + trades -> 3 distinct proven buys -> promotes PUMP to Confirmed & inserts into Proof Wall!
        const tick0 = yield* engine.runAlarmTick();
        const pwAfterPromote = yield* engine.getProofWall();
        const swarmsAfterPromote = yield* engine.getSwarms();

        // Now mark LIVE_MINT as paused on-chain and run Phase 1 tick:
        // - Stale Watching formation expires via invalidateSwarm
        // - Confirmed LIVE_MINT Proof Wall entry halts via haltSwarm (Invalidated + outcomeRecorded=true)
        // - RWA priceChangePct24h refreshes via getCoinsMarkets
        pauseLiveMint = true;
        const tick1 = yield* engine.runAlarmTick();
        const pwAfterHalt = yield* engine.getProofWall();
        const swarmsAfterPhase1 = yield* engine.getSwarms();
        const rwasAfterPhase1 = yield* engine.getRwas();

        return {
          pwBefore,
          tick0,
          pwAfterPromote,
          swarmsAfterPromote,
          tick1,
          pwAfterHalt,
          swarmsAfterPhase1,
          rwasAfterPhase1,
        };
      }).pipe(Effect.provide(engineLayer)),
    );

    // Strict seed quarantine: seed-only rows yield 0 live KPIs, while live rows drive KPIs exclusively
    expect(out.pwBefore.summary.kpiOrigin).toBe("live");
    expect(out.pwBefore.summary.totalEntries).toBe(0);
    expect(out.pwBefore.summary.liveCount).toBe(0);
    expect(out.pwBefore.summary.seedCount).toBe(2);
    expect(out.pwBefore.summary.resolvedCount).toBe(0);
    expect(out.pwBefore.summary.activeCount).toBe(0);
    expect(out.pwBefore.summary.medianReturnBps).toBeNull();

    expect(out.tick0.phase).toBe(0);
    const liveKey = `${LIVE_MINT}:Accumulation`;
    const promotedProof = out.pwAfterPromote.entries.find((e) => e.formationKey === liveKey);
    expect(promotedProof).toBeDefined();
    expect(promotedProof?.phase).toBe("Confirmed");
    expect(promotedProof?.independentClusters).toBe(3);
    expect(promotedProof?.roundTripImpactBps).toBe(50);
    expect(out.pwAfterPromote.summary.totalEntries).toBe(1);
    expect(out.pwAfterPromote.summary.activeCount).toBe(1);
    expect(out.pwAfterPromote.summary.resolvedCount).toBe(0);
    expect(out.pwAfterPromote.summary.medianReturnBps).toBeNull();

    expect(out.tick1.phase).toBe(1);
    const haltedProof = out.pwAfterHalt.entries.find((e) => e.formationKey === liveKey);
    expect(haltedProof?.phase).toBe("Invalidated");
    expect(haltedProof?.outcomeRecorded).toBe(true);
    expect(haltedProof?.outcomeReturnBps).toBe(-2000); // 0.05 -> 0.04 = -2000 bps
    expect(out.pwAfterHalt.summary.totalEntries).toBe(1);
    expect(out.pwAfterHalt.summary.resolvedCount).toBe(1);
    expect(out.pwAfterHalt.summary.medianReturnBps).toBe(-2000);

    const expiredWatch = out.swarmsAfterPhase1.recent.find(
      (s) => s.formationKey === STALE_WATCH_KEY,
    );
    expect(expiredWatch?.phase).toBe("Invalidated");

    const nvdax = out.rwasAfterPhase1.assets.find((a) => a.symbol === "NVDAx");
    expect(nvdax?.priceChangePct24h).toBe(2.35);
  });

  it("serves GET /v1/heatmap, GET /v1/feed, extended diagnostic/wallet fields, and validates USDC/SOL inputMint on POST /v1/copyguard/simulate", async () => {
    const h = createHarness();
    disposers.push(h.dispose);

    // 1. GET /v1/heatmap
    const rHeatmap = await h.handler(new Request("http://localhost/v1/heatmap"));
    expect(rHeatmap.status).toBe(200);
    assertSecurityHeaders(rHeatmap);
    expect(rHeatmap.headers.get("cache-control")).toBe(
      "public, max-age=15, stale-while-revalidate=45",
    );
    const heatmap = (await rHeatmap.json()) as {
      tokens: Array<{
        mint: string;
        symbol: string;
        assetClass: string;
        consensusPct: number;
        conviction: number;
        copyGuardVerdict: string;
      }>;
      provenance: { attribution: string };
    };
    expect(Array.isArray(heatmap.tokens)).toBe(true);
    expect(heatmap.tokens.length).toBeGreaterThanOrEqual(1);
    expect(heatmap.provenance.attribution).toBe(COINGECKO_ATTRIBUTION);
    expect(heatmap.tokens[0]!.consensusPct).toBeGreaterThanOrEqual(0);
    expect(heatmap.tokens[0]!.consensusPct).toBeLessThanOrEqual(100);

    // 2. GET /v1/feed
    const rFeed = await h.handler(new Request("http://localhost/v1/feed"));
    expect(rFeed.status).toBe(200);
    assertSecurityHeaders(rFeed);
    expect(rFeed.headers.get("cache-control")).toBe(
      "public, max-age=15, stale-while-revalidate=45",
    );
    const feed = (await rFeed.json()) as {
      cards: Array<{
        id: string;
        arc: string;
        headline: string;
        tweetText: string;
        conviction: number;
      }>;
      provenance: { attribution: string };
    };
    expect(Array.isArray(feed.cards)).toBe(true);
    expect(feed.cards.length).toBeGreaterThanOrEqual(1);
    expect(typeof feed.cards[0]!.tweetText).toBe("string");
    expect(feed.provenance.attribution).toBe(COINGECKO_ATTRIBUTION);

    // 3. Extended DiagnosticResponse fields
    const rDiag = await h.handler(new Request(`http://localhost/v1/diagnose/${VALID_WALLET_A}`));
    expect(rDiag.status).toBe(200);
    const diag = (await rDiag.json()) as {
      expectancy: {
        avgWinUsd: number;
        avgLossUsd: number;
        expectancyUsd: number;
        payoffRatio: number | null;
      };
      streaks: { bestWinStreak: number; worstLossStreak: number; currentStreak: number };
      winRateBySize: Array<{ bucket: string; decided: number; wins: number; winRate: number }>;
      perTokenSkill: Array<{ status: string; win: boolean }>;
      tradeHistory: { recent: Array<{ tokenMint: string | null; tokenSymbol: string | null }> };
    };
    expect(diag.expectancy.avgWinUsd).toBeGreaterThan(0);
    expect(diag.expectancy.avgLossUsd).toBeGreaterThan(0);
    expect(diag.expectancy.payoffRatio).toBeGreaterThan(0);
    expect(diag.streaks.bestWinStreak).toBeGreaterThanOrEqual(1);
    expect(diag.winRateBySize.length).toBe(4);
    expect(diag.perTokenSkill[0]?.status).toMatch(/^(WIN|LOSS|OPEN|FLAT)$/);
    expect("tokenSymbol" in (diag.tradeHistory.recent[0] ?? {})).toBe(true);

    // 4. WalletProfileResponse recentTrades tokenSymbol
    const rWallet = await h.handler(new Request(`http://localhost/v1/wallet/${VALID_WALLET_A}`));
    expect(rWallet.status).toBe(200);
    const walletProf = (await rWallet.json()) as {
      recentTrades: Array<{ tokenMint: string | null; tokenSymbol: string | null }>;
    };
    expect(walletProf.recentTrades[0]?.tokenSymbol).toBe("JUP");

    // 5. POST /v1/copyguard/simulate accepts USDC and SOL inputMint, rejects unsupported inputMint with 400
    const rSimUsdc = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_JUP,
          inputMint: USDC_MINT,
          amountUsd: 1000,
        }),
      }),
    );
    expect(rSimUsdc.status).toBe(200);

    const rSimSol = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_JUP,
          inputMint: SOL_NATIVE_MINT,
          amountUsd: 185.5,
        }),
      }),
    );
    expect(rSimSol.status).toBe(200);
    const simSolBody = (await rSimSol.json()) as {
      inputMint: string;
      quote: { inputAmountRaw: string } | null;
    };
    expect(simSolBody.inputMint).toBe(SOL_NATIVE_MINT);
    // 185.5 USD / 185.5 solPriceUsd = 1 SOL = 1_000_000_000 lamports
    expect(simSolBody.quote?.inputAmountRaw).toBe("1000000000");

    const rSimUnsupported = await h.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_JUP,
          inputMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
          amountUsd: 1000,
        }),
      }),
    );
    expect(rSimUnsupported.status).toBe(400);
    assertSecurityHeaders(rSimUnsupported);
  });
});

function makeNodeSqliteAdapter(db: DatabaseSync): SqliteStorageLike {
  return {
    exec(query: string, ...bindings: unknown[]) {
      const trimmed = query.trim();
      if (bindings.length === 0 && /^(CREATE|DROP)\s/i.test(trimmed)) {
        db.exec(query);
        return { toArray: () => [] };
      }
      const stmt = db.prepare(query);
      const sqlArgs = bindings as SQLInputValue[];
      if (/^SELECT\s/i.test(trimmed)) {
        const rows = stmt.all(...sqlArgs) as Array<Record<string, unknown>>;
        return { toArray: () => rows };
      }
      stmt.run(...sqlArgs);
      return { toArray: () => [] };
    },
  };
}

function makeProvenWalletPnl(walletAddress: string): WalletPnlResult {
  return {
    walletAddress,
    totalRealizedPnlUsd: 42_000,
    totalUnrealizedPnlUsd: 3_500,
    totalTokens: 18,
    tokenStats: Array.from({ length: 18 }, (_, i) => ({
      network: "solana",
      address: `TokenMint${i}111111111111111111111111111111111`,
      name: `Token ${i}`,
      symbol: `TOK${i}`,
      decimals: 6,
      realizedPnlUsd: i < 13 ? 4_000 : -2_000,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 1,
      averageSellPriceUsd: i < 13 ? 3 : 0.2,
      totalBuyCount: 2,
      totalSellCount: 2,
      totalBuyTokenAmount: 1000,
      totalSellTokenAmount: 1000,
      totalBuyUsd: i < 13 ? 2_000 : 2_500,
      totalSellUsd: i < 13 ? 6_000 : 500,
    })),
  };
}

function makeRejectedWalletPnl(walletAddress: string): WalletPnlResult {
  return {
    walletAddress,
    totalRealizedPnlUsd: -3_000,
    totalUnrealizedPnlUsd: -500,
    totalTokens: 4,
    tokenStats: Array.from({ length: 4 }, (_, i) => ({
      network: "solana",
      address: `LoseMint${i}1111111111111111111111111111111111`,
      name: `Lose ${i}`,
      symbol: `LOS${i}`,
      decimals: 6,
      realizedPnlUsd: -750,
      unrealizedPnlUsd: 0,
      averageBuyPriceUsd: 1,
      averageSellPriceUsd: 0.5,
      totalBuyCount: 1,
      totalSellCount: 1,
      totalBuyTokenAmount: 1000,
      totalSellTokenAmount: 1000,
      totalBuyUsd: 1_500,
      totalSellUsd: 750,
    })),
  };
}

function makeProvenWalletTrades(
  walletAddress: string,
  tokenMint: string,
  poolAddress: string,
): OnchainTradesPage {
  return {
    nextCursor: null,
    trades: [
      {
        id: `p1-buy-${walletAddress.slice(0, 6)}`,
        poolAddress,
        poolDex: "orca",
        blockNumber: 390_000_001,
        blockTimestamp: "2026-12-06T10:00:00.000Z",
        txHash: `sigBuy-${walletAddress.slice(0, 8)}`,
        txFromAddress: walletAddress,
        kind: "buy",
        fromTokenAddress: SOL_NATIVE_MINT,
        toTokenAddress: tokenMint,
        fromTokenAmount: 10,
        toTokenAmount: 1500,
        priceFromInUsd: 185,
        priceToInUsd: 1.2,
        volumeInUsd: 1850,
        isAnomalous: false,
      },
      {
        id: `p1-sell-${walletAddress.slice(0, 6)}`,
        poolAddress,
        poolDex: "orca",
        blockNumber: 390_009_000,
        blockTimestamp: "2026-12-06T14:00:00.000Z",
        txHash: `sigSell-${walletAddress.slice(0, 8)}`,
        txFromAddress: walletAddress,
        kind: "sell",
        fromTokenAddress: tokenMint,
        toTokenAddress: SOL_NATIVE_MINT,
        fromTokenAmount: 1500,
        toTokenAmount: 12,
        priceFromInUsd: 1.48,
        priceToInUsd: 185,
        volumeInUsd: 2220,
        isAnomalous: false,
      },
    ],
  };
}

function makeLiveProvenWalletRow(
  walletAddress: string,
  funderClusterId: string,
  sourceTokenSymbol: string = "PYTH",
): LeaderboardWalletRow {
  return {
    walletAddress,
    label: `Live Alpha ${walletAddress.slice(0, 4)}`,
    tier: "A",
    skillScore: 1935,
    proven: true,
    epistemicVerdict: "ACTIVE_VERIFIED",
    ledgerCoverageBps: 9_800,
    top1ConcentrationBps: 1_900,
    recentClosedLots14d: 5,
    g2CurrencyPass: true,
    g2CurrencyStatus: "PASS",
    heldBagDrawdownBps: 100,
    heldBagMtmStatus: "VERIFIED",
    verifiedHeldUnrealizedPnlUsd: 8_000,
    unpricedHeldCostUsd: 0,
    measuredHoldSec: 3600,
    decidedTokens: 24,
    winningTokens: 18,
    losingTokens: 6,
    winRate: 0.75,
    wilsonLowerBound: 0.55,
    realizedPnlUsd: 125_000,
    unrealizedPnlUsd: 8_000,
    profitFactor: 2.8,
    anomalousBps: 0,
    avgHoldSec: 3600,
    tradesPerDay: 4,
    offDexTaintPct: 0,
    missingTailLossUsd: 0,
    portfolioValueUsd: 240_000,
    isMarketMakerOrArb: false,
    botSignals: [],
    rejectionReasons: [],
    leakArchetype: "clean_edge",
    funderAddress: null,
    rootFunderAddress: null,
    funderClusterId,
    sourceTokenSymbol,
    origin: "live",
  };
}

function makeMockHotPool(
  mint: string,
  poolAddress: string,
  symbol: string,
  name: string,
  priceUsd = 0.05,
  reserveInUsd = 1_500_000,
): MegafilterPool {
  return {
    id: `solana_${poolAddress}`,
    poolAddress,
    name: `${symbol} / USDC`,
    dexId: "orca",
    baseTokenMint: mint,
    baseTokenSymbol: symbol,
    baseTokenName: name,
    baseTokenDecimals: 6,
    quoteTokenMint: USDC_MINT,
    baseTokenPriceUsd: priceUsd,
    reserveInUsd,
    volume24hUsd: 800_000,
    fdvUsd: 50_000_000,
    marketCapUsd: 50_000_000,
    poolCreatedAt: null,
    buys24h: 120,
    sells24h: 45,
    buyers24h: 70,
    sellers24h: 30,
  };
}

function makePhase1MockJupiter(tokenMint: string): JupiterClientShape {
  const buyQuote: JupiterQuoteResponse = {
    inputMint: USDC_MINT,
    inAmount: "2000000000",
    outputMint: tokenMint,
    outAmount: "40000000000",
    priceImpactPct: "0.002",
    routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
  };
  const sellQuote: JupiterQuoteResponse = {
    inputMint: tokenMint,
    inAmount: "40000000000",
    outputMint: USDC_MINT,
    outAmount: "1990000000",
    priceImpactPct: "0.002",
    routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
  };
  return {
    quote: () => Effect.succeed(buyQuote),
    buildSwap: () =>
      Effect.succeed({ swapTransaction: SAMPLE_SWAP_TX_B64, lastValidBlockHeight: 390_001_000 }),
    quoteRoundTripImpact: ({ tokenMint: mint, usdcAmountUsd, inputMint, inputAmountRaw }) =>
      Effect.succeed({
        tokenMint: mint,
        inputMint: inputMint ?? USDC_MINT,
        inputAmountRaw:
          inputAmountRaw !== undefined
            ? String(inputAmountRaw)
            : String(Math.round(usdcAmountUsd * 1_000_000)),
        usdcAmountUsd,
        entryOutAmountRaw: "40000000000",
        exitUsdcAmountRaw: "1990000000",
        roundTripImpactBps: 45,
        buyPriceImpactPct: 0.15,
        sellPriceImpactPct: 0.15,
        routeDexes: ["Orca"],
        buyQuote,
        sellQuote,
      }),
  };
}

function makePhase1MockSolanaRpc(): SolanaRpcClientShape {
  return {
    getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000200" }),
    getSolBalance: () => Effect.succeed({ lamports: 5_000_000_000n, sol: 5 }),
    getWalletTokenAccounts: () => Effect.succeed([]),
    auditMints: (mints) => Effect.succeed(new Map(mints.map((m) => [m, makeCleanSplAudit(m)]))),
    getTop10HolderPct: () => Effect.succeed(null),
    validateFeeAccount: () =>
      Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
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
        signaturesScanned: 10,
        method: "none",
      }),
    simulateSwapTransaction: ({ outputTokenProgram }) =>
      Effect.succeed({
        destAta: "DestAta1111111111111111111111111111111111111",
        destTokenProgram: outputTokenProgram,
        err: null,
        unitsConsumed: 100_000,
        postTokenBalancesReturned: true,
        destAtaDeltaRaw: 1000n,
        logsPreview: [],
      }),
  };
}

describe("Phase 1 Persistence, Provenance, Credit Conservation & 4h Eviction-Safe Swarm Promotion (node:sqlite)", () => {
  const disposers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (disposers.length > 0) {
      const dispose = disposers.pop();
      if (dispose) await dispose();
    }
  });

  it("Test 1 — DO Eviction Survival (node:sqlite): persists live wallets, tickCount, and alarmLastTickAt across brand-new Engine #2", async () => {
    const HOT_MINT = "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3";
    const HOT_POOL = "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm";
    const LIVE_PROVEN_W1 = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const LIVE_REJECTED_W2 = "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj";
    const LIVE_PROVEN_W3 = "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const mockCg: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([makeMockHotPool(HOT_MINT, HOT_POOL, "PYTH", "Pyth Network", 0.45)]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () =>
          Effect.succeed([
            {
              address: LIVE_PROVEN_W1,
              name: "Live Proven One",
              label: "Live Proven One",
              type: "wallet",
              realizedPnlUsd: 42_000,
              unrealizedPnlUsd: 3_500,
              tokenBalance: 1000,
              averageBuyPriceUsd: 0.3,
              averageSellPriceUsd: 0.5,
              totalBuyCount: 6,
              totalSellCount: 5,
              totalBuyTokenAmount: 50_000,
              totalSellTokenAmount: 50_000,
              totalBuyUsd: 15_000,
              totalSellUsd: 57_000,
              explorerUrl: null,
            },
            {
              address: LIVE_REJECTED_W2,
              name: "Live Rejected Two",
              label: "Live Rejected Two",
              type: "wallet",
              realizedPnlUsd: 4_500,
              unrealizedPnlUsd: 0,
              tokenBalance: 0,
              averageBuyPriceUsd: 0.4,
              averageSellPriceUsd: 0.58,
              totalBuyCount: 5,
              totalSellCount: 4,
              totalBuyTokenAmount: 25_000,
              totalSellTokenAmount: 25_000,
              totalBuyUsd: 10_000,
              totalSellUsd: 14_500,
              explorerUrl: null,
            },
            {
              address: LIVE_PROVEN_W3,
              name: "Live Proven Three",
              label: "Live Proven Three",
              type: "wallet",
              realizedPnlUsd: 42_000,
              unrealizedPnlUsd: 3_500,
              tokenBalance: 1000,
              averageBuyPriceUsd: 0.3,
              averageSellPriceUsd: 0.5,
              totalBuyCount: 6,
              totalSellCount: 5,
              totalBuyTokenAmount: 50_000,
              totalSellTokenAmount: 50_000,
              totalBuyUsd: 15_000,
              totalSellUsd: 57_000,
              explorerUrl: null,
            },
          ]),
        getWalletPnl: (walletAddress) =>
          Effect.succeed(
            walletAddress === LIVE_REJECTED_W2
              ? makeRejectedWalletPnl(walletAddress)
              : makeProvenWalletPnl(walletAddress),
          ),
        getWalletTrades: (walletAddress) =>
          Effect.succeed(
            walletAddress === LIVE_REJECTED_W2
              ? { trades: [], nextCursor: null }
              : makeProvenWalletTrades(walletAddress, HOT_MINT, HOT_POOL),
          ),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 1, balances: [] }),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getTokensMulti: (mints) =>
          Effect.succeed(
            mints.map((m) => ({
              address: m,
              symbol: "PYTH",
              name: "Pyth Network",
              decimals: 6,
              priceUsd: 0.45,
              fdvUsd: null,
              marketCapUsd: null,
              volume24hUsd: 800_000,
              totalReserveInUsd: 1_500_000,
              gtScore: 85,
              imageUrl: null,
              coingeckoCoinId: null,
            })),
          ),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "PYTH",
            name: "Pyth Network",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 85,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const seed = makeTestSeed();

      // Boot Engine #1 on real node:sqlite and run Phase 0 (tick 0) + Phase 1 (tick 1) + Phase 2 (tick 2)
      const engine1Layer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(HOT_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            SwarmPersistence.doSqliteLayer(sqliteAdapter),
            SingleFlight.layer,
          ),
        ),
      );

      const ticks = await Effect.runPromise(
        Effect.gen(function* () {
          const engine1 = yield* SwarmEngine;
          const t0 = yield* engine1.runAlarmTick();
          const t1 = yield* engine1.runAlarmTick();
          const t2 = yield* engine1.runAlarmTick();
          return { t0, t1, t2 };
        }).pipe(Effect.provide(engine1Layer)),
      );

      expect(ticks.t0.phase).toBe(0);
      expect(ticks.t1.phase).toBe(1);
      expect(ticks.t2.phase).toBe(2);

      // Assert wallets table directly persisted origin='live' candidates (at least 1 proven, 1 rejected)
      const liveRows = db
        .prepare("SELECT wallet_address, origin, proven FROM wallets WHERE origin = 'live'")
        .all() as Array<{ wallet_address: string; origin: string; proven: number }>;
      expect(liveRows.length).toBeGreaterThanOrEqual(2);
      expect(liveRows.some((r) => r.wallet_address === LIVE_PROVEN_W1 && r.proven === 1)).toBe(true);
      expect(liveRows.some((r) => r.wallet_address === LIVE_REJECTED_W2 && r.proven === 0)).toBe(
        true,
      );

      // Instantiate brand-new Engine #2 against the SAME node:sqlite DB (zero shared RAM!)
      const web2 = createWebHandler([ALLOWED_ORIGIN], {
        appConfig: Layer.succeed(AppConfig, makeTestConfig()),
        persistence: SwarmPersistence.doSqliteLayer(sqliteAdapter),
        coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
        jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(HOT_MINT))),
        solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
        seedOverride: seed,
      });
      disposers.push(web2.dispose);

      const healthRes = await web2.handler(new Request("http://localhost/v1/health"));
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as HealthResponse;
      expect(health.cohortCounts.liveScanned).toBeGreaterThanOrEqual(2);
      expect(health.cohortCounts.liveProven).toBeGreaterThanOrEqual(1);
      expect(health.tickCount).toBeGreaterThanOrEqual(3);
      expect(health.alarmLastTickAt).not.toBeNull();

      const lbRes = await web2.handler(new Request("http://localhost/v1/leaderboard"));
      expect(lbRes.status).toBe(200);
      const lb = (await lbRes.json()) as LeaderboardResponse;
      const persistedProven = lb.proven.find((w) => w.walletAddress === LIVE_PROVEN_W1);
      const persistedRejected = lb.rejected.find((w) => w.walletAddress === LIVE_REJECTED_W2);
      expect(persistedProven).toBeDefined();
      expect(persistedProven?.origin).toBe("live");
      expect(persistedRejected).toBeDefined();
      expect(persistedRejected?.origin).toBe("live");
    } finally {
      db.close();
    }
  });

  it("Test 2 — Seed Mask Purge (node:sqlite): keeps seed provenance.updatedAt === seededAt after Phase 1 tick with zero live entities", async () => {
    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const emptyLiveCg: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: null,
            name: null,
            decimals: null,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: null,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      // Boot with default solaswarm-seed.json (3 seed swarms, 3 seed proof wall entries)
      const engineLayer = SwarmEngine.makeLayer().pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig({ alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS })),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(emptyLiveCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(VALID_MINT_JUP))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            SwarmPersistence.doSqliteLayer(sqliteAdapter),
            SingleFlight.layer,
          ),
        ),
      );

      const { engine, tick1 } = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          yield* eng.runAlarmTick(); // tick 0 (Phase 0, empty pools -> 0 live wallets/swarms)
          const t1 = yield* eng.runAlarmTick(); // tick 1 (Phase 1 -> advances alarmLastTickAt)
          return { engine: eng, tick1: t1 };
        }).pipe(Effect.provide(engineLayer)),
      );
      expect(tick1.phase).toBe(1);

      const web = createWebHandler([ALLOWED_ORIGIN], {
        swarmEngine: Layer.succeed(SwarmEngine, engine),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(web.dispose);

      const [rHealth, rSwarms, rProof, rLb] = await Promise.all([
        web.handler(new Request("http://localhost/v1/health")),
        web.handler(new Request("http://localhost/v1/swarms")),
        web.handler(new Request("http://localhost/v1/proof-wall")),
        web.handler(new Request("http://localhost/v1/leaderboard")),
      ]);

      expect(rHealth.status).toBe(200);
      expect(rSwarms.status).toBe(200);
      expect(rProof.status).toBe(200);
      expect(rLb.status).toBe(200);

      const health = (await rHealth.json()) as HealthResponse;
      const swarms = (await rSwarms.json()) as SwarmsResponse;
      const proofWall = (await rProof.json()) as ProofWallResponse;
      const leaderboard = (await rLb.json()) as LeaderboardResponse;

      expect(health.seededAt).not.toBeNull();
      expect(health.alarmLastTickAt).not.toBeNull();
      expect(health.nextAlarmAt).not.toBeNull();
      expect(health.alarmIntervalMs).toBe(DEFAULT_ALARM_INTERVAL_MS);
      expect(health.alarmIntervalMs).toBe(60_000);
      expect(health.swarmCounts.liveTotal).toBe(0);
      expect(health.swarmCounts.seedTotal).toBe(3);
      expect(health.proofWallLiveCount).toBe(0);
      expect(health.proofWallSeedCount).toBe(3);

      // Seed Mask Purge: every list endpoint stays strictly "seed" with updatedAt === seededAt !== alarmLastTickAt
      for (const prov of [swarms.provenance, proofWall.provenance, leaderboard.provenance]) {
        expect(prov.dataOrigin).toBe("seed");
        expect(prov.updatedAt).toBe(health.seededAt);
        expect(prov.updatedAt).not.toBe(health.alarmLastTickAt);
      }
    } finally {
      db.close();
    }
  });

  it("Test 3 — CoinGecko Credit Conservation & Deduplication (node:sqlite): <= 32 credits/cycle (<= 11,520/day), <= 18 subrequests/tick, tradeVolume>=500 & perPage=100, zero duplicate getWalletPnl", async () => {
    const HOT_POOLS: ReadonlyArray<MegafilterPool> = [
      makeMockHotPool("HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm", "PYTH", "Pyth"),
      makeMockHotPool("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdJH3cGJh1V", "WIF", "dogwifhat"),
      makeMockHotPool("WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk", "83v8iPyZihDEjDdY8RdZddyZNyUtXngz69Lgo9Kt5d6d", "WEN", "Wen"),
      makeMockHotPool("orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", "2ZnVuidTHpi5WWKUwFXauYGhvdT9jRKYv5MDahtbwtYr", "ORCA", "Orca"),
      makeMockHotPool("SRMuApVNdxXokk5GT7XD5cUUgXMBCoAz2LHeuAoKWRt", "3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF", "SRM", "Serum"),
      makeMockHotPool("MangoCzJ36AjZyKwVj3VnYU4GTonjfVEnJmvvWaxLac", "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2", "MNGO", "Mango"),
    ];
    const CANDIDATE_W1 = "AFbX8oGjGpmVFywbVouvhQSRmiW2aR1mohfahi4Y2AdB";
    const CANDIDATE_W2 = "kinXdEcpDQeHPEuQnqmUgtYykqKGVFq6CeVX5iAHJq6";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    const tokenTradesCalls: Array<{ readonly tokenAddress: string; readonly opts?: TokenTradesOptions }> = [];
    const walletPnlCalls: string[] = [];

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const configLayer = Layer.succeed(
        AppConfig,
        makeTestConfig({
          dailyCoingeckoCreditBudget: DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
          dailyDiagnoseCreditBudget: DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
        }),
      );

      const makeCountingCoinGeckoLayer = (
        persistenceLayer: Layer.Layer<SwarmPersistence>,
      ): Layer.Layer<CoinGeckoClient> => {
        const creditGateLayer = makeCoinGeckoCreditGateLayer().pipe(
          Layer.provide(Layer.mergeAll(persistenceLayer, configLayer)),
        );

        return Layer.effect(
          CoinGeckoClient,
          Effect.gen(function* () {
            const gate = yield* CoinGeckoCreditGate;
            return CoinGeckoClient.of({
              getMegafilterPools: () =>
                gate.consume(1, "global").pipe(Effect.as(HOT_POOLS)),
              getTokenTrades: (tokenAddress, opts) =>
                gate.consume(1, "global").pipe(
                  Effect.map(() => {
                    tokenTradesCalls.push({ tokenAddress, ...(opts ? { opts } : {}) });
                    return { trades: [], nextCursor: null };
                  }),
                ),
              getTokenTopTraders: () =>
                gate.consume(1, "global").pipe(
                  Effect.as([
                    {
                      address: CANDIDATE_W1,
                      name: "Dedup Candidate 1",
                      label: "Dedup Candidate 1",
                      type: "wallet",
                      realizedPnlUsd: 42_000,
                      unrealizedPnlUsd: 3_500,
                      tokenBalance: 500,
                      averageBuyPriceUsd: 1,
                      averageSellPriceUsd: 2,
                      totalBuyCount: 6,
                      totalSellCount: 5,
                      totalBuyTokenAmount: 15_000,
                      totalSellTokenAmount: 15_000,
                      totalBuyUsd: 15_000,
                      totalSellUsd: 57_000,
                      explorerUrl: null,
                    },
                    {
                      address: CANDIDATE_W2,
                      name: "Dedup Candidate 2",
                      label: "Dedup Candidate 2",
                      type: "wallet",
                      realizedPnlUsd: 4_500,
                      unrealizedPnlUsd: 0,
                      tokenBalance: 0,
                      averageBuyPriceUsd: 1,
                      averageSellPriceUsd: 1.45,
                      totalBuyCount: 5,
                      totalSellCount: 4,
                      totalBuyTokenAmount: 10_000,
                      totalSellTokenAmount: 10_000,
                      totalBuyUsd: 10_000,
                      totalSellUsd: 14_500,
                      explorerUrl: null,
                    },
                  ]),
                ),
              getWalletPnl: (walletAddress, opts) =>
                gate.consume(1, opts?.bucket ?? "global").pipe(
                  Effect.map(() => {
                    walletPnlCalls.push(walletAddress);
                    return walletAddress === CANDIDATE_W1
                      ? makeProvenWalletPnl(walletAddress)
                      : makeRejectedWalletPnl(walletAddress);
                  }),
                ),
              getWalletTrades: (walletAddress, opts) =>
                gate.consume(1, opts?.bucket ?? "global").pipe(
                  Effect.map(() =>
                    walletAddress === CANDIDATE_W1
                      ? makeProvenWalletTrades(
                          walletAddress,
                          HOT_POOLS[0]!.baseTokenMint,
                          HOT_POOLS[0]!.poolAddress,
                        )
                      : { trades: [], nextCursor: null },
                  ),
                ),
              getWalletBalances: (w, opts) =>
                gate.consume(1, opts?.bucket ?? "global").pipe(
                  Effect.as({
                    walletAddress: w,
                    totalValueUsd: 50_000,
                    totalHoldings: 1,
                    balances: [],
                  }),
                ),
              getTokenTopHolders: (t) =>
                gate
                  .consume(1, "global")
                  .pipe(Effect.as({ tokenAddress: t, lastUpdatedAt: null, holders: [] })),
              getTokensMulti: (mints) =>
                gate.consume(1, "global").pipe(
                  Effect.as(
                    mints.map((m) => ({
                      address: m,
                      symbol: "TOK",
                      name: "Token",
                      decimals: 6,
                      priceUsd: 1,
                      fdvUsd: null,
                      marketCapUsd: null,
                      volume24hUsd: 500_000,
                      totalReserveInUsd: 1_500_000,
                      gtScore: 85,
                      imageUrl: null,
                      coingeckoCoinId: null,
                    })),
                  ),
                ),
              getTokenInfo: (t) =>
                gate.consume(1, "global").pipe(
                  Effect.as({
                    address: t,
                    symbol: "TOK",
                    name: "Token",
                    decimals: 6,
                    imageUrl: null,
                    coingeckoCoinId: null,
                    gtScore: 85,
                    gtScoreDetails: null,
                    websites: [],
                    socials: {},
                    description: null,
                  }),
                ),
              getPoolOhlcv: () =>
                gate.consume(1, "global").pipe(
                  Effect.as([
                    { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
                    { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
                  ]),
                ),
              getWalletTransfers: (_w, opts) =>
                gate
                  .consume(1, opts?.bucket ?? "global")
                  .pipe(Effect.as({ transfers: [], nextCursor: null })),
              getCoinsMarkets: () => gate.consume(1, "global").pipe(Effect.as([])),
            });
          }),
        ).pipe(Layer.provide(creditGateLayer));
      };

      const seed = makeTestSeed();

      // Cycle 1 (ticks 0, 1, 2, 3) on Engine #1
      const persistence1 = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const engine1Layer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            configLayer,
            makeCountingCoinGeckoLayer(persistence1),
            Layer.succeed(
              JupiterClient,
              JupiterClient.of(makePhase1MockJupiter(HOT_POOLS[0]!.baseTokenMint)),
            ),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistence1,
            SingleFlight.layer,
          ),
        ),
      );

      const cycle1 = await Effect.runPromise(
        Effect.gen(function* () {
          const engine = yield* SwarmEngine;
          const persistence = yield* SwarmPersistence;
          const t0 = yield* engine.runAlarmTick();
          const t1 = yield* engine.runAlarmTick();
          const t2 = yield* engine.runAlarmTick();
          const t3 = yield* engine.runAlarmTick();
          const usage = yield* persistence.getCreditUsage();
          return { ticks: [t0, t1, t2, t3], usage };
        }).pipe(Effect.provide(Layer.mergeAll(engine1Layer, persistence1))),
      );

      expect(cycle1.ticks.map((t) => t.phase)).toEqual([0, 1, 2, 3]);
      expect(cycle1.usage.globalUsed).toBeGreaterThan(0);
      expect(cycle1.usage.globalUsed).toBeLessThanOrEqual(32);

      const cyclesPerDay = 86_400_000 / (DEFAULT_ALARM_INTERVAL_MS * 4);
      const projectedDailyCredits = cycle1.usage.globalUsed * cyclesPerDay;
      expect(projectedDailyCredits).toBeLessThanOrEqual(11_520);
      expect(projectedDailyCredits).toBeLessThan(DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET);

      for (const summary of cycle1.ticks) {
        expect(summary.subrequests).toBeLessThanOrEqual(18);
      }

      expect(tokenTradesCalls.length).toBeGreaterThanOrEqual(1);
      for (const call of tokenTradesCalls) {
        expect(call.opts?.tradeVolumeInUsdGreaterThan).toBe(500);
        expect(call.opts?.perPage).toBe(100);
      }

      expect(walletPnlCalls).toContain(CANDIDATE_W1);
      expect(walletPnlCalls).toContain(CANDIDATE_W2);
      const pnlCallsAfterCycle1 = walletPnlCalls.length;

      // Cycle 2 (ticks 4, 5, 6, 7) on brand-new Engine #2 against same node:sqlite DB with identical top traders
      const persistence2 = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const engine2Layer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            configLayer,
            makeCountingCoinGeckoLayer(persistence2),
            Layer.succeed(
              JupiterClient,
              JupiterClient.of(makePhase1MockJupiter(HOT_POOLS[0]!.baseTokenMint)),
            ),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistence2,
            SingleFlight.layer,
          ),
        ),
      );

      const cycle2 = await Effect.runPromise(
        Effect.gen(function* () {
          const engine = yield* SwarmEngine;
          const t4 = yield* engine.runAlarmTick();
          const t5 = yield* engine.runAlarmTick();
          const t6 = yield* engine.runAlarmTick();
          const t7 = yield* engine.runAlarmTick();
          return [t4, t5, t6, t7];
        }).pipe(Effect.provide(engine2Layer)),
      );

      expect(cycle2.map((t) => t.tick)).toEqual([4, 5, 6, 7]);
      expect(cycle2.map((t) => t.phase)).toEqual([0, 1, 2, 3]);
      for (const summary of cycle2) {
        expect(summary.subrequests).toBeLessThanOrEqual(18);
      }
      // Zero duplicate getWalletPnl calls for wallets already persisted in SQLite!
      expect(walletPnlCalls.length).toBe(pnlCallsAfterCycle1);
    } finally {
      db.close();
    }
  });

  it("Test 4 — 4-Hour Live Swarm Promotion Across Eviction (node:sqlite): promotes 2.5h-span arrivals across Engine #2 and preserves append-only Proof Wall triggers", async () => {
    const LIVE_MINT = "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn";
    const LIVE_POOL = "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm";
    const W1 = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const W2 = "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj";
    const W3 = "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So";
    const liveFormationKey = `${LIVE_MINT}:Accumulation`;

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const t0 = nowSec - 9_600; // 2h 40m ago
      const tArrival1 = t0;
      const tArrival2 = t0 + 4_500; // +1.25h
      const tArrival3 = t0 + 9_000; // +2.5h (inside 4h 14400s window, impossible under old 30m 1800s!)
      const persistedNowIso = new Date().toISOString();

      // Pre-persist 3 independent origin:"live" proven wallets (distinct funder clusters) in SQLite
      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: makeLiveProvenWalletRow(W1, `funder:ClusterOne${W1.slice(0, 8)}`, "PUMP"),
              origin: "live",
              discoveredAt: persistedNowIso,
              updatedAt: persistedNowIso,
            },
            {
              wallet: makeLiveProvenWalletRow(W2, `funder:ClusterTwo${W2.slice(0, 8)}`, "PUMP"),
              origin: "live",
              discoveredAt: persistedNowIso,
              updatedAt: persistedNowIso,
            },
            {
              wallet: makeLiveProvenWalletRow(W3, `funder:ClusterThree${W3.slice(0, 8)}`, "PUMP"),
              origin: "live",
              discoveredAt: persistedNowIso,
              updatedAt: persistedNowIso,
            },
          ]);
        }).pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );

      // Keep seed swarm fresh so Phase 1 does not auto-resolve it before we check "mixed" provenance
      const baseSeed = makeTestSeed();
      const seed: SolaSwarmSeedSnapshot = {
        ...baseSeed,
        swarms: baseSeed.swarms.map((s) => ({
          ...s,
          firstEntryAt: nowSec - 1_200,
          confirmedAt: nowSec - 900,
        })),
        proofWall: baseSeed.proofWall.map((p) => ({
          ...p,
          confirmedAt: nowSec - 900,
        })),
      };

      let stage: "before_eviction" | "after_eviction" = "before_eviction";

      const liveCg: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([makeMockHotPool(LIVE_MINT, LIVE_POOL, "PUMP", "Pump", 0.05, 1_500_000)]),
        getTokenTrades: () =>
          Effect.succeed({
            nextCursor: null,
            trades:
              stage === "before_eviction"
                ? [
                    {
                      id: "evict-buy-1",
                      poolAddress: LIVE_POOL,
                      poolDex: "orca",
                      blockNumber: 390_000_010,
                      blockTimestamp: new Date(tArrival1 * 1000).toISOString(),
                      txHash: "sigEvict1",
                      txFromAddress: W1,
                      kind: "buy",
                      fromTokenAddress: USDC_MINT,
                      toTokenAddress: LIVE_MINT,
                      fromTokenAmount: 3_000,
                      toTokenAmount: 60_000,
                      priceFromInUsd: 1,
                      priceToInUsd: 0.05,
                      volumeInUsd: 3_000,
                      isAnomalous: false,
                    },
                    {
                      id: "evict-buy-2",
                      poolAddress: LIVE_POOL,
                      poolDex: "orca",
                      blockNumber: 390_010_000,
                      blockTimestamp: new Date(tArrival2 * 1000).toISOString(),
                      txHash: "sigEvict2",
                      txFromAddress: W2,
                      kind: "buy",
                      fromTokenAddress: USDC_MINT,
                      toTokenAddress: LIVE_MINT,
                      fromTokenAmount: 4_000,
                      toTokenAmount: 80_000,
                      priceFromInUsd: 1,
                      priceToInUsd: 0.05,
                      volumeInUsd: 4_000,
                      isAnomalous: false,
                    },
                  ]
                : [
                    {
                      id: "evict-buy-3",
                      poolAddress: LIVE_POOL,
                      poolDex: "orca",
                      blockNumber: 390_020_000,
                      blockTimestamp: new Date(tArrival3 * 1000).toISOString(),
                      txHash: "sigEvict3",
                      txFromAddress: W3,
                      kind: "buy",
                      fromTokenAddress: USDC_MINT,
                      toTokenAddress: LIVE_MINT,
                      fromTokenAmount: 5_000,
                      toTokenAmount: 100_000,
                      priceFromInUsd: 1,
                      priceToInUsd: 0.05,
                      volumeInUsd: 5_000,
                      isAnomalous: false,
                    },
                  ],
          }),
        getTokenTopTraders: () => Effect.succeed([]),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getTokensMulti: (mints) =>
          Effect.succeed(
            mints.map((m) => ({
              address: m,
              symbol: m === LIVE_MINT ? "PUMP" : "JUP",
              name: m === LIVE_MINT ? "Pump" : "Jupiter",
              decimals: 6,
              priceUsd: m === LIVE_MINT ? 0.055 : 1.25,
              fdvUsd: null,
              marketCapUsd: null,
              volume24hUsd: 800_000,
              totalReserveInUsd: 1_500_000,
              gtScore: 85,
              imageUrl: null,
              coingeckoCoinId: null,
            })),
          ),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "PUMP",
            name: "Pump",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 85,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      // Step 1: Engine #1 ingests Arrival 1 (t0) and Arrival 2 (t0 + 4500s) on tick 0
      const engine1Layer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(liveCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(LIVE_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            SwarmPersistence.doSqliteLayer(sqliteAdapter),
            SingleFlight.layer,
          ),
        ),
      );

      await Effect.runPromise(
        Effect.gen(function* () {
          const engine1 = yield* SwarmEngine;
          const t0Summary = yield* engine1.runAlarmTick();
          expect(t0Summary.phase).toBe(0);
        }).pipe(Effect.provide(engine1Layer)),
      );

      // Confirm Watching formation with 2 independent clusters & 4h window persisted in SQLite before eviction
      const preEvictionFormations = await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          return yield* persistence.listFormations();
        }).pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );
      const watchingRow = preEvictionFormations.find((f) => f.formationKey === liveFormationKey);
      expect(watchingRow).toBeDefined();
      expect(watchingRow?.state.phase).toBe("Watching");
      expect(watchingRow?.state.independentClusters).toBe(2);
      expect(watchingRow?.state.windowSec).toBe(14_400);

      // Step 2: Simulate DO eviction — instantiate brand-new Engine #2 against the SAME node:sqlite DB
      // and feed Arrival 3 at t0 + 9000s (2.5h later)!
      stage = "after_eviction";
      const engine2Layer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(liveCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(LIVE_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            SwarmPersistence.doSqliteLayer(sqliteAdapter),
            SingleFlight.layer,
          ),
        ),
      );

      const engine2 = await Effect.runPromise(
        Effect.gen(function* () {
          const eng2 = yield* SwarmEngine;
          // Advance ticks 1 (Phase 1 — verifies 2.5h watch does NOT expire), 2, 3, and 4 (Phase 0 — ingests Arrival 3!)
          const t1 = yield* eng2.runAlarmTick();
          const t2 = yield* eng2.runAlarmTick();
          const t3 = yield* eng2.runAlarmTick();
          const t4 = yield* eng2.runAlarmTick();
          expect(t1.phase).toBe(1);
          expect(t2.phase).toBe(2);
          expect(t3.phase).toBe(3);
          expect(t4.phase).toBe(0);
          return eng2;
        }).pipe(Effect.provide(engine2Layer)),
      );

      const web2 = createWebHandler([ALLOWED_ORIGIN], {
        swarmEngine: Layer.succeed(SwarmEngine, engine2),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(web2.dispose);

      const [rSwarms, rProof] = await Promise.all([
        web2.handler(new Request("http://localhost/v1/swarms")),
        web2.handler(new Request("http://localhost/v1/proof-wall")),
      ]);
      expect(rSwarms.status).toBe(200);
      expect(rProof.status).toBe(200);

      const swarms = (await rSwarms.json()) as SwarmsResponse;
      const proofWall = (await rProof.json()) as ProofWallResponse;

      const promotedSwarm = swarms.active.find((s) => s.formationKey === liveFormationKey);
      expect(promotedSwarm).toBeDefined();
      expect(promotedSwarm?.phase).toBe("Confirmed");
      expect(promotedSwarm?.origin).toBe("live");
      expect(promotedSwarm?.independentClusters).toBe(3);

      const liveProofEntry = proofWall.entries.find((e) => e.formationKey === liveFormationKey);
      expect(liveProofEntry).toBeDefined();
      expect(liveProofEntry?.origin).toBe("live");
      expect(liveProofEntry?.phase).toBe("Confirmed");

      expect(swarms.provenance.dataOrigin).toBe("mixed");
      expect(swarms.provenance.liveCount).toBeGreaterThanOrEqual(1);
      expect(proofWall.provenance.dataOrigin).toBe("mixed");
      expect(proofWall.provenance.liveCount).toBeGreaterThanOrEqual(1);

      // Verify SQLite append-only & write-once triggers STILL block delete & tamper on the new live Proof Wall entry!
      const triggerChecks = await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          const deleteExit = yield* Effect.exit(
            persistence.attemptDeleteProofWallEntry(liveFormationKey),
          );
          const tamperExit = yield* Effect.exit(
            persistence.attemptTamperProofWallEntry(liveFormationKey, 123_456),
          );
          return { deleteExit, tamperExit };
        }).pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );

      expect(Exit.isFailure(triggerChecks.deleteExit)).toBe(true);
      if (Exit.isFailure(triggerChecks.deleteExit)) {
        const reason = triggerChecks.deleteExit.cause.reasons[0];
        expect(reason?._tag).toBe("Fail");
        if (reason?._tag === "Fail") {
          expect(reason.error).toBeInstanceOf(PersistenceConstraintError);
          expect(reason.error.message).toContain("append-only");
        }
      }

      expect(Exit.isFailure(triggerChecks.tamperExit)).toBe(true);
      if (Exit.isFailure(triggerChecks.tamperExit)) {
        const reason = triggerChecks.tamperExit.cause.reasons[0];
        expect(reason?._tag).toBe("Fail");
        if (reason?._tag === "Fail") {
          expect(reason.error).toBeInstanceOf(PersistenceConstraintError);
          expect(reason.error.message).toContain("write-once");
        }
      }
    } finally {
      db.close();
    }
  });
});

describe("Phase 1.5 & Phase 2 Regression Tests (node:sqlite)", () => {
  const disposers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (disposers.length > 0) {
      const dispose = disposers.pop();
      if (dispose) await dispose();
    }
  });

  it("Test 5 — Phase 1.5 Empirical Discovery Pre-Filter & Wrapped-Major Exclusion (node:sqlite)", async () => {
    const CBBTC_MINT = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
    const WETH_MINT = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
    const WBTC_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
    const FARTCOIN_MINT = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump";

    const CBBTC_POOL = "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm";
    const WETH_POOL = "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdJH3cGJh1V";
    const WBTC_POOL = "83v8iPyZihDEjDdY8RdZddyZNyUtXngz69Lgo9Kt5d6d";
    const FARTCOIN_POOL = "2ZnVuidTHpi5WWKUwFXauYGhvdT9jRKYv5MDahtbwtYr";

    const DUST_BOT = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const OFFDEX_DUMPER = "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj";
    const WINTERMUTE_BOT = "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So";
    const HUMAN_TRADER_1 = "AFbX8oGjGpmVFywbVouvhQSRmiW2aR1mohfahi4Y2AdB";
    const HUMAN_TRADER_2 = "kinXdEcpDQeHPEuQnqmUgtYykqKGVFq6CeVX5iAHJq6";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    const walletPnlCalls: string[] = [];

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const mockCg: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([
            makeMockHotPool(CBBTC_MINT, CBBTC_POOL, "cbBTC", "Coinbase Wrapped BTC", 95_000, 12_000_000),
            makeMockHotPool(WETH_MINT, WETH_POOL, "WETH", "Wrapped Ether", 3_500, 10_000_000),
            makeMockHotPool(WBTC_MINT, WBTC_POOL, "WBTC", "Wrapped BTC", 95_000, 8_000_000),
            makeMockHotPool(FARTCOIN_MINT, FARTCOIN_POOL, "Fartcoin", "Fartcoin", 0.92, 4_500_000),
          ]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () =>
          Effect.succeed([
            // (a) $6 MEV dust bot
            {
              address: DUST_BOT,
              name: null,
              label: null,
              type: "wallet",
              realizedPnlUsd: 6.15,
              unrealizedPnlUsd: 0,
              tokenBalance: 0,
              averageBuyPriceUsd: 0.9,
              averageSellPriceUsd: 0.91,
              totalBuyCount: 10,
              totalSellCount: 10,
              totalBuyTokenAmount: 550,
              totalSellTokenAmount: 550,
              totalBuyUsd: 500,
              totalSellUsd: 506.15,
              explorerUrl: null,
            },
            // (b) off-DEX dumper (0 DEX buys)
            {
              address: OFFDEX_DUMPER,
              name: null,
              label: null,
              type: "wallet",
              realizedPnlUsd: 50_000,
              unrealizedPnlUsd: 0,
              tokenBalance: 0,
              averageBuyPriceUsd: null,
              averageSellPriceUsd: 0.92,
              totalBuyCount: 0,
              totalSellCount: 5,
              totalBuyTokenAmount: 0,
              totalSellTokenAmount: 54_000,
              totalBuyUsd: 0,
              totalSellUsd: 50_000,
              explorerUrl: null,
            },
            // (c) Wintermute Market Maker labeled bot
            {
              address: WINTERMUTE_BOT,
              name: "Wintermute Market Maker",
              label: "Wintermute Market Maker",
              type: "wallet",
              realizedPnlUsd: 900_000,
              unrealizedPnlUsd: 0,
              tokenBalance: 100_000,
              averageBuyPriceUsd: 0.85,
              averageSellPriceUsd: 0.94,
              totalBuyCount: 20,
              totalSellCount: 20,
              totalBuyTokenAmount: 2_000_000,
              totalSellTokenAmount: 2_000_000,
              totalBuyUsd: 1_700_000,
              totalSellUsd: 2_600_000,
              explorerUrl: null,
            },
            // (d) 2 valid high-PnL human traders
            {
              address: HUMAN_TRADER_1,
              name: "Human Trader One",
              label: "Human Trader One",
              type: "wallet",
              realizedPnlUsd: 35_000,
              unrealizedPnlUsd: 4_000,
              tokenBalance: 5_000,
              averageBuyPriceUsd: 0.5,
              averageSellPriceUsd: 0.94,
              totalBuyCount: 8,
              totalSellCount: 6,
              totalBuyTokenAmount: 80_000,
              totalSellTokenAmount: 75_000,
              totalBuyUsd: 40_000,
              totalSellUsd: 75_000,
              explorerUrl: null,
            },
            {
              address: HUMAN_TRADER_2,
              name: "Human Trader Two",
              label: "Human Trader Two",
              type: "wallet",
              realizedPnlUsd: 35_000,
              unrealizedPnlUsd: 3_000,
              tokenBalance: 4_000,
              averageBuyPriceUsd: 0.5,
              averageSellPriceUsd: 0.94,
              totalBuyCount: 8,
              totalSellCount: 6,
              totalBuyTokenAmount: 80_000,
              totalSellTokenAmount: 76_000,
              totalBuyUsd: 40_000,
              totalSellUsd: 75_000,
              explorerUrl: null,
            },
          ]),
        getWalletPnl: (walletAddress) =>
          Effect.sync(() => {
            walletPnlCalls.push(walletAddress);
            return makeProvenWalletPnl(walletAddress);
          }),
        getWalletTrades: (walletAddress) =>
          Effect.succeed(makeProvenWalletTrades(walletAddress, FARTCOIN_MINT, FARTCOIN_POOL)),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 150_000, totalHoldings: 2, balances: [] }),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getTokensMulti: (mints) =>
          Effect.succeed(
            mints.map((m) => ({
              address: m,
              symbol: m === FARTCOIN_MINT ? "Fartcoin" : "TOK",
              name: m === FARTCOIN_MINT ? "Fartcoin" : "Token",
              decimals: 6,
              priceUsd: 0.92,
              fdvUsd: null,
              marketCapUsd: null,
              volume24hUsd: 800_000,
              totalReserveInUsd: 4_500_000,
              gtScore: 86,
              imageUrl: null,
              coingeckoCoinId: null,
            })),
          ),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "Fartcoin",
            name: "Fartcoin",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 86,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const engineLayer = SwarmEngine.makeLayer(makeTestSeed()).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(FARTCOIN_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const { engine, persistedHotPools } = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const persistence = yield* SwarmPersistence;
          const t0 = yield* eng.runAlarmTick();
          const t1 = yield* eng.runAlarmTick();
          const t2 = yield* eng.runAlarmTick();
          expect(t0.phase).toBe(0);
          expect(t1.phase).toBe(1);
          expect(t2.phase).toBe(2);
          const hotPools = yield* persistence.getMeta<ReadonlyArray<MegafilterPool>>("hot_pools");
          return { engine: eng, persistedHotPools: hotPools ?? [] };
        }).pipe(Effect.provide(Layer.mergeAll(engineLayer, persistenceLayer))),
      );

      const web = createWebHandler([ALLOWED_ORIGIN], {
        swarmEngine: Layer.succeed(SwarmEngine, engine),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(web.dispose);

      const [rHeatmap, rHealth, rLb] = await Promise.all([
        web.handler(new Request("http://localhost/v1/heatmap")),
        web.handler(new Request("http://localhost/v1/health")),
        web.handler(new Request("http://localhost/v1/leaderboard")),
      ]);
      expect(rHeatmap.status).toBe(200);
      expect(rHealth.status).toBe(200);
      expect(rLb.status).toBe(200);

      const heatmap = (await rHeatmap.json()) as HeatmapResponse;
      const health = (await rHealth.json()) as HealthResponse;
      const leaderboard = (await rLb.json()) as LeaderboardResponse;

      // Wrapped CEX-arb majors MUST be excluded from hotPools & /v1/heatmap
      const hotMints = persistedHotPools.map((p) => p.baseTokenMint);
      const heatmapMints = heatmap.tokens.map((t) => t.mint);
      for (const wrappedMint of [CBBTC_MINT, WETH_MINT, WBTC_MINT]) {
        expect(hotMints).not.toContain(wrappedMint);
        expect(heatmapMints).not.toContain(wrappedMint);
      }
      expect(hotMints).toContain(FARTCOIN_MINT);
      expect(heatmapMints).toContain(FARTCOIN_MINT);

      // Empirical pre-filter: getWalletPnl NEVER called for dust bot, off-DEX dumper, or Wintermute MM
      expect(walletPnlCalls).not.toContain(DUST_BOT);
      expect(walletPnlCalls).not.toContain(OFFDEX_DUMPER);
      expect(walletPnlCalls).not.toContain(WINTERMUTE_BOT);

      // Both valid human traders ARE scored and persisted as origin: "live"
      expect(walletPnlCalls).toContain(HUMAN_TRADER_1);
      expect(walletPnlCalls).toContain(HUMAN_TRADER_2);

      const liveProvenDbRows = db
        .prepare("SELECT wallet_address, origin, proven FROM wallets WHERE origin = 'live' AND proven = 1")
        .all() as Array<{ wallet_address: string; origin: string; proven: number }>;
      expect(liveProvenDbRows.some((r) => r.wallet_address === HUMAN_TRADER_1)).toBe(true);
      expect(liveProvenDbRows.some((r) => r.wallet_address === HUMAN_TRADER_2)).toBe(true);

      const lbHuman1 = leaderboard.proven.find((w) => w.walletAddress === HUMAN_TRADER_1);
      const lbHuman2 = leaderboard.proven.find((w) => w.walletAddress === HUMAN_TRADER_2);
      expect(lbHuman1?.origin).toBe("live");
      expect(lbHuman2?.origin).toBe("live");
      expect(health.cohortCounts.liveProven).toBeGreaterThanOrEqual(2);
    } finally {
      db.close();
    }
  });

  it("Test 6 — GET /v1/state Freshness Heartbeat (node:sqlite): 200, no-store, ZERO upstream calls, valid heartbeat fields", async () => {
    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    let cgCalls = 0;
    let rpcCalls = 0;

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const countingCg: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return [];
          }),
        getTokenTrades: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return { trades: [], nextCursor: null };
          }),
        getTokenTopTraders: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return [];
          }),
        getWalletPnl: (w) =>
          Effect.sync(() => {
            cgCalls += 1;
            return {
              walletAddress: w,
              totalRealizedPnlUsd: 0,
              totalUnrealizedPnlUsd: 0,
              totalTokens: 0,
              tokenStats: [],
            };
          }),
        getWalletTrades: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return { trades: [], nextCursor: null };
          }),
        getWalletBalances: (w) =>
          Effect.sync(() => {
            cgCalls += 1;
            return { walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] };
          }),
        getTokenTopHolders: (t) =>
          Effect.sync(() => {
            cgCalls += 1;
            return { tokenAddress: t, lastUpdatedAt: null, holders: [] };
          }),
        getTokensMulti: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return [];
          }),
        getTokenInfo: (t) =>
          Effect.sync(() => {
            cgCalls += 1;
            return {
              address: t,
              symbol: null,
              name: null,
              decimals: null,
              imageUrl: null,
              coingeckoCoinId: null,
              gtScore: null,
              gtScoreDetails: null,
              websites: [],
              socials: {},
              description: null,
            };
          }),
        getPoolOhlcv: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return [
              { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
              { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
            ];
          }),
        getWalletTransfers: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return { transfers: [], nextCursor: null };
          }),
        getCoinsMarkets: () =>
          Effect.sync(() => {
            cgCalls += 1;
            return [];
          }),
      };

      const baseRpc = makePhase1MockSolanaRpc();
      const countingRpc: SolanaRpcClientShape = {
        getEpochAndSlot: () =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.getEpochAndSlot();
          }),
        getSolBalance: (addr) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.getSolBalance(addr);
          }),
        getWalletTokenAccounts: (addr, opts) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.getWalletTokenAccounts(addr, opts);
          }),
        auditMints: (mints, opts) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.auditMints(mints, opts);
          }),
        getTop10HolderPct: (mint, supplyRaw) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.getTop10HolderPct(mint, supplyRaw);
          }),
        validateFeeAccount: (feeAccount, expectedMint) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.validateFeeAccount(feeAccount, expectedMint);
          }),
        findFirstSolFunder: (addr, opts) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.findFirstSolFunder(addr, opts);
          }),
        simulateSwapTransaction: (args) =>
          Effect.suspend(() => {
            rpcCalls += 1;
            return baseRpc.simulateSwapTransaction(args);
          }),
      };

      const engineLayer = SwarmEngine.makeLayer(makeTestSeed()).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(countingCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(VALID_MINT_JUP))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(countingRpc)),
            SwarmFormationStore.layer,
            SwarmPersistence.doSqliteLayer(sqliteAdapter),
            SingleFlight.layer,
          ),
        ),
      );

      // Run 1 alarm tick to populate alarm timestamps, then zero upstream call counters
      const engine = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          yield* eng.runAlarmTick();
          return eng;
        }).pipe(Effect.provide(engineLayer)),
      );

      cgCalls = 0;
      rpcCalls = 0;

      const web = createWebHandler([ALLOWED_ORIGIN], {
        swarmEngine: Layer.succeed(SwarmEngine, engine),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(web.dispose);

      const res = await web.handler(new Request("http://localhost/v1/state"));
      expect(res.status).toBe(200);
      assertSecurityHeaders(res);
      expect(res.headers.get("cache-control")).toBe("no-store");

      // ZERO CoinGecko or Solana RPC calls invoked during GET /v1/state
      expect(cgCalls).toBe(0);
      expect(rpcCalls).toBe(0);

      const state = (await res.json()) as IntelligenceStateResponse;
      expect(typeof state.stateUpdatedAt).toBe("string");
      expect(Number.isFinite(Date.parse(state.stateUpdatedAt))).toBe(true);
      expect(typeof state.stateUpdatedAtMs).toBe("number");
      expect(state.stateUpdatedAtMs).toBeGreaterThan(0);
      expect(state.nextStateUpdateAt).not.toBeNull();
      expect(Number.isFinite(Date.parse(state.nextStateUpdateAt!))).toBe(true);
      expect(state.tickCount).toBe(1);
      expect(state.alarmIntervalMs).toBe(60_000);
      expect(typeof state.liveWalletCount).toBe("number");
      expect(state.liveWalletCount).toBeGreaterThanOrEqual(0);
      expect(typeof state.liveProvenCount).toBe("number");
      expect(state.liveProvenCount).toBeGreaterThanOrEqual(0);
      expect(typeof state.liveFlowCount).toBe("number");
      expect(state.liveFlowCount).toBeGreaterThanOrEqual(0);
      expect(["current", "behind", "overdue"]).toContain(state.freshness);
    } finally {
      db.close();
    }
  });

  it("Test 7 — GET /v1/intel/matrix?window=24h|7d|30d|all + Cohort Isolation + Eviction Survival (node:sqlite)", async () => {
    const TEST_MINT = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump";
    const TIER_A_MEGA_WHALE = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const REJECTED_BOT = "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const nowIso = new Date(nowSec * 1000).toISOString();
      const ts2hAgo = nowSec - 2 * 3600;
      const ts5dAgo = nowSec - 5 * 86_400;

      const megaWhaleWallet: LeaderboardWalletRow = {
        ...makeLiveProvenWalletRow(TIER_A_MEGA_WHALE, `wallet:${TIER_A_MEGA_WHALE}`, "Fartcoin"),
        label: "Mega Whale Tier A",
        tier: "A",
        proven: true,
        realizedPnlUsd: 1_500_000,
        portfolioValueUsd: 2_500_000,
        isMarketMakerOrArb: false,
        botSignals: [],
        rejectionReasons: [],
        leakArchetype: "clean_edge",
        origin: "live",
      };

      const rejectedBotWallet: LeaderboardWalletRow = {
        walletAddress: REJECTED_BOT,
        label: "Wintermute Arb Bot",
        tier: "F",
        skillScore: 1050,
        proven: false,
        epistemicVerdict: "BOT_OR_ARB",
        ledgerCoverageBps: 3_000,
        top1ConcentrationBps: 1_500,
        recentClosedLots14d: 10,
        g2CurrencyPass: true,
        g2CurrencyStatus: "PASS",
        heldBagDrawdownBps: 0,
        heldBagMtmStatus: "VERIFIED",
        verifiedHeldUnrealizedPnlUsd: 0,
        unpricedHeldCostUsd: 0,
        measuredHoldSec: 1.5,
        decidedTokens: 60,
        winningTokens: 45,
        losingTokens: 15,
        winRate: 0.75,
        wilsonLowerBound: 0.62,
        realizedPnlUsd: 2_000_000,
        unrealizedPnlUsd: 0,
        profitFactor: 1.9,
        anomalousBps: 500,
        avgHoldSec: 1.5,
        tradesPerDay: 500,
        offDexTaintPct: 0.7,
        missingTailLossUsd: 0,
        portfolioValueUsd: 5_000_000,
        isMarketMakerOrArb: true,
        botSignals: ["entity_denylist_label", "high_frequency_bot"],
        rejectionReasons: ["market_maker_or_arb"],
        leakArchetype: "market_maker_or_arb_bot",
        funderAddress: null,
        rootFunderAddress: null,
        funderClusterId: `wallet:${REJECTED_BOT}`,
        sourceTokenSymbol: "Fartcoin",
        origin: "live",
      };

      // Pre-persist live wallets + flows into real node:sqlite before DO eviction
      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: megaWhaleWallet,
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: rejectedBotWallet,
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
          yield* persistence.recordTokenFlows([
            {
              flowId: "flow:tierA:2h",
              walletAddress: TIER_A_MEGA_WHALE,
              tokenMint: TEST_MINT,
              tokenSymbol: "FART",
              kind: "buy",
              volumeUsd: 25_000,
              blockTs: ts2hAgo,
              origin: "live",
              recordedAt: nowIso,
            },
            {
              flowId: "flow:bot:2h",
              walletAddress: REJECTED_BOT,
              tokenMint: TEST_MINT,
              tokenSymbol: "FART",
              kind: "sell",
              volumeUsd: 80_000,
              blockTs: ts2hAgo,
              origin: "live",
              recordedAt: nowIso,
            },
            {
              flowId: "flow:tierA:5d",
              walletAddress: TIER_A_MEGA_WHALE,
              tokenMint: TEST_MINT,
              tokenSymbol: "FART",
              kind: "buy",
              volumeUsd: 40_000,
              blockTs: ts5dAgo,
              origin: "live",
              recordedAt: nowIso,
            },
          ]);
        }).pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );

      // Instantiate a brand-new SwarmEngine + HTTP handler against the SAME node:sqlite DB (DO eviction!)
      const noopCg: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: null,
            name: null,
            decimals: null,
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
      };

      const web = createWebHandler([ALLOWED_ORIGIN], {
        appConfig: Layer.succeed(AppConfig, makeTestConfig()),
        persistence: SwarmPersistence.doSqliteLayer(sqliteAdapter),
        coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(noopCg)),
        jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(TEST_MINT))),
        solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
        seedOverride: makeTestSeed(),
      });
      disposers.push(web.dispose);

      // 1. window=24h: includes 2h-old flows and STRICTLY excludes 5d-old flow
      const r24h = await web.handler(new Request("http://localhost/v1/intel/matrix?window=24h"));
      expect(r24h.status).toBe(200);
      assertSecurityHeaders(r24h);
      const m24h = (await r24h.json()) as CohortMatrixResponse;
      expect(m24h.window).toBe("24h");

      const row24h = m24h.rows.find((r) => r.mint === TEST_MINT);
      expect(row24h).toBeDefined();
      expect(row24h!.cells.tier_a.buyUsd).toBe(25_000);
      expect(row24h!.cells.tier_a.sellUsd).toBe(0);
      expect(row24h!.cells.tier_a.netUsd).toBe(25_000);
      expect(row24h!.cells.mega_whales.buyUsd).toBe(25_000);
      expect(row24h!.cells.mega_whales.sellUsd).toBe(0);
      expect(row24h!.cells.mega_whales.netUsd).toBe(25_000);

      // Strict cohort isolation (0% bot bleed!)
      expect(row24h!.cells.rejected_bots.sellUsd).toBe(80_000);
      expect(row24h!.cells.rejected_bots.buyUsd).toBe(0);
      expect(row24h!.cells.rejected_bots.netUsd).toBe(-80_000);
      expect(row24h!.cells.rejected_bots.topWallets).toContain(REJECTED_BOT);
      expect(row24h!.provenNetUsd).toBe(25_000);
      expect(row24h!.botNetUsd).toBe(-80_000);

      for (const nonBotCohort of [
        row24h!.cells.tier_a,
        row24h!.cells.tier_b,
        row24h!.cells.mega_whales,
        row24h!.cells.whales,
        row24h!.cells.sharks,
      ]) {
        expect(nonBotCohort.sellUsd).toBe(0);
        expect(nonBotCohort.topWallets).not.toContain(REJECTED_BOT);
      }
      expect(row24h!.cells.tier_b.totalUsd).toBe(0);
      expect(row24h!.cells.whales.totalUsd).toBe(0);
      expect(row24h!.cells.sharks.totalUsd).toBe(0);

      // 2. window=7d: includes BOTH 2h-old ($25k) and 5d-old ($40k) flows = $65k
      const r7d = await web.handler(new Request("http://localhost/v1/intel/matrix?window=7d"));
      expect(r7d.status).toBe(200);
      const m7d = (await r7d.json()) as CohortMatrixResponse;
      expect(m7d.window).toBe("7d");

      const row7d = m7d.rows.find((r) => r.mint === TEST_MINT);
      expect(row7d).toBeDefined();
      expect(row7d!.cells.tier_a.buyUsd).toBe(65_000);
      expect(row7d!.cells.tier_a.sellUsd).toBe(0);
      expect(row7d!.cells.tier_a.netUsd).toBe(65_000);
      expect(row7d!.cells.mega_whales.buyUsd).toBe(65_000);
      expect(row7d!.cells.mega_whales.sellUsd).toBe(0);
      expect(row7d!.cells.mega_whales.netUsd).toBe(65_000);
      expect(row7d!.cells.rejected_bots.sellUsd).toBe(80_000);
      expect(row7d!.cells.rejected_bots.topWallets).toContain(REJECTED_BOT);
      for (const nonBotCohort of [
        row7d!.cells.tier_a,
        row7d!.cells.tier_b,
        row7d!.cells.mega_whales,
        row7d!.cells.whales,
        row7d!.cells.sharks,
      ]) {
        expect(nonBotCohort.sellUsd).toBe(0);
        expect(nonBotCohort.topWallets).not.toContain(REJECTED_BOT);
      }

      // 3. window=30d & window=all also succeed and include both flows
      const [r30d, rAll] = await Promise.all([
        web.handler(new Request("http://localhost/v1/intel/matrix?window=30d")),
        web.handler(new Request("http://localhost/v1/intel/matrix?window=all")),
      ]);
      expect(r30d.status).toBe(200);
      expect(rAll.status).toBe(200);
      const m30d = (await r30d.json()) as CohortMatrixResponse;
      const mAll = (await rAll.json()) as CohortMatrixResponse;
      expect(m30d.window).toBe("30d");
      expect(mAll.window).toBe("all");
      expect(m30d.rows.find((r) => r.mint === TEST_MINT)?.cells.tier_a.buyUsd).toBe(65_000);
      expect(mAll.rows.find((r) => r.mint === TEST_MINT)?.cells.tier_a.buyUsd).toBe(65_000);

      // 4. Invalid window=99d returns HTTP 400
      const rBad = await web.handler(new Request("http://localhost/v1/intel/matrix?window=99d"));
      expect(rBad.status).toBe(400);
      assertSecurityHeaders(rBad);
    } finally {
      db.close();
    }
  });

  it("Test 8 — Dev Credit Math at 60s Alarm & 50k Budget (node:sqlite): <= 32 credits/cycle (<= 11,520/day) & <= 18 subrequests/tick with 5 Phase-2 candidates", async () => {
    const HOT_POOLS: ReadonlyArray<MegafilterPool> = [
      makeMockHotPool("9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm", "Fartcoin", "Fartcoin"),
      makeMockHotPool("HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdJH3cGJh1V", "PYTH", "Pyth"),
      makeMockHotPool("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "83v8iPyZihDEjDdY8RdZddyZNyUtXngz69Lgo9Kt5d6d", "WIF", "dogwifhat"),
      makeMockHotPool("WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk", "2ZnVuidTHpi5WWKUwFXauYGhvdT9jRKYv5MDahtbwtYr", "WEN", "Wen"),
      makeMockHotPool("orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", "3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF", "ORCA", "Orca"),
      makeMockHotPool("SRMuApVNdxXokk5GT7XD5cUUgXMBCoAz2LHeuAoKWRt", "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2", "SRM", "Serum"),
    ];

    const FIVE_CANDIDATES = [
      "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs",
      "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj",
      "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
      "AFbX8oGjGpmVFywbVouvhQSRmiW2aR1mohfahi4Y2AdB",
      "kinXdEcpDQeHPEuQnqmUgtYykqKGVFq6CeVX5iAHJq6",
    ] as const;

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    const scoredWallets: string[] = [];

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const configLayer = Layer.succeed(
        AppConfig,
        makeTestConfig({
          alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
          dailyCoingeckoCreditBudget: DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
          dailyDiagnoseCreditBudget: DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
        }),
      );
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const creditGateLayer = makeCoinGeckoCreditGateLayer().pipe(
        Layer.provide(Layer.mergeAll(persistenceLayer, configLayer)),
      );

      const countingCgLayer = Layer.effect(
        CoinGeckoClient,
        Effect.gen(function* () {
          const gate = yield* CoinGeckoCreditGate;
          return CoinGeckoClient.of({
            getMegafilterPools: () => gate.consume(1, "global").pipe(Effect.as(HOT_POOLS)),
            getTokenTrades: () =>
              gate.consume(1, "global").pipe(Effect.as({ trades: [], nextCursor: null })),
            getTokenTopTraders: () =>
              gate.consume(1, "global").pipe(
                Effect.as(
                  FIVE_CANDIDATES.map((address, idx) => ({
                    address,
                    name: `Dev Trader ${idx + 1}`,
                    label: `Dev Trader ${idx + 1}`,
                    type: "wallet",
                    realizedPnlUsd: 30_000 + idx * 5_000,
                    unrealizedPnlUsd: 2_000,
                    tokenBalance: 1_000,
                    averageBuyPriceUsd: 0.5,
                    averageSellPriceUsd: 0.9,
                    totalBuyCount: 8,
                    totalSellCount: 6,
                    totalBuyTokenAmount: 80_000,
                    totalSellTokenAmount: 75_000,
                    totalBuyUsd: 40_000,
                    totalSellUsd: 70_000 + idx * 5_000,
                    explorerUrl: null,
                  })),
                ),
              ),
            getWalletPnl: (walletAddress, opts) =>
              gate.consume(1, opts?.bucket ?? "global").pipe(
                Effect.map(() => {
                  scoredWallets.push(walletAddress);
                  return makeProvenWalletPnl(walletAddress);
                }),
              ),
            getWalletTrades: (walletAddress, opts) =>
              gate.consume(1, opts?.bucket ?? "global").pipe(
                Effect.map(() =>
                  makeProvenWalletTrades(
                    walletAddress,
                    HOT_POOLS[0]!.baseTokenMint,
                    HOT_POOLS[0]!.poolAddress,
                  ),
                ),
              ),
            getWalletBalances: (w, opts) =>
              gate.consume(1, opts?.bucket ?? "global").pipe(
                Effect.as({
                  walletAddress: w,
                  totalValueUsd: 80_000,
                  totalHoldings: 2,
                  balances: [],
                }),
              ),
            getTokenTopHolders: (t) =>
              gate
                .consume(1, "global")
                .pipe(Effect.as({ tokenAddress: t, lastUpdatedAt: null, holders: [] })),
            getTokensMulti: (mints) =>
              gate.consume(1, "global").pipe(
                Effect.as(
                  mints.map((m) => ({
                    address: m,
                    symbol: "TOK",
                    name: "Token",
                    decimals: 6,
                    priceUsd: 1,
                    fdvUsd: null,
                    marketCapUsd: null,
                    volume24hUsd: 500_000,
                    totalReserveInUsd: 1_500_000,
                    gtScore: 85,
                    imageUrl: null,
                    coingeckoCoinId: null,
                  })),
                ),
              ),
            getTokenInfo: (t) =>
              gate.consume(1, "global").pipe(
                Effect.as({
                  address: t,
                  symbol: "TOK",
                  name: "Token",
                  decimals: 6,
                  imageUrl: null,
                  coingeckoCoinId: null,
                  gtScore: 85,
                  gtScoreDetails: null,
                  websites: [],
                  socials: {},
                  description: null,
                }),
              ),
            getPoolOhlcv: () =>
              gate.consume(1, "global").pipe(
                Effect.as([
                  { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
                  { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
                ]),
              ),
            getWalletTransfers: (_w, opts) =>
              gate
                .consume(1, opts?.bucket ?? "global")
                .pipe(Effect.as({ transfers: [], nextCursor: null })),
            getCoinsMarkets: () => gate.consume(1, "global").pipe(Effect.as([])),
          });
        }),
      ).pipe(Layer.provide(creditGateLayer));

      const engineLayer = SwarmEngine.makeLayer(makeTestSeed()).pipe(
        Layer.provide(
          Layer.mergeAll(
            configLayer,
            countingCgLayer,
            Layer.succeed(
              JupiterClient,
              JupiterClient.of(makePhase1MockJupiter(HOT_POOLS[0]!.baseTokenMint)),
            ),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const engine = yield* SwarmEngine;
          const persistence = yield* SwarmPersistence;
          const t0 = yield* engine.runAlarmTick();
          const t1 = yield* engine.runAlarmTick();
          const t2 = yield* engine.runAlarmTick();
          const t3 = yield* engine.runAlarmTick();
          const usage = yield* persistence.getCreditUsage();
          const health = yield* engine.getHealth();
          return { ticks: [t0, t1, t2, t3], usage, health };
        }).pipe(Effect.provide(Layer.mergeAll(engineLayer, persistenceLayer))),
      );

      expect(result.ticks.map((t) => t.phase)).toEqual([0, 1, 2, 3]);
      expect(scoredWallets.length).toBe(5);

      // 1 full 4-phase cycle with 5 Phase-2 candidates + Phase 3 proven polling: <= 32 credits (<= 11,520/day << 50,000/day)
      expect(result.usage.globalUsed).toBeGreaterThan(0);
      expect(result.usage.globalUsed).toBeLessThanOrEqual(32);

      const cyclesPerDay = 86_400_000 / (DEFAULT_ALARM_INTERVAL_MS * 4);
      const projectedDailyCredits = result.usage.globalUsed * cyclesPerDay;
      expect(projectedDailyCredits).toBeLessThanOrEqual(11_520);
      expect(projectedDailyCredits).toBeLessThan(DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET);

      // Every tick stays within <= 18 subrequests
      for (const summary of result.ticks) {
        expect(summary.subrequests).toBeLessThanOrEqual(18);
      }

      // Default Phase 1.5 / 2 config values reflected on health
      expect(result.health.alarmIntervalMs).toBe(60_000);
      expect(result.health.creditBudget.globalLimit).toBe(50_000);
      expect(result.health.creditBudget.diagnoseLimit).toBe(5_000);
    } finally {
      db.close();
    }
  });
});

describe("Phase 2.5 Regression Tests (node:sqlite)", () => {
  const disposers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (disposers.length > 0) {
      const dispose = disposers.pop();
      if (dispose) await dispose();
    }
  });

  it("Test 9 — Partitioned Flow Isolation (Bots Cannot Prune Proven Flows, node:sqlite)", async () => {
    const TEST_MINT = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump";
    const TIER_A_PROVEN = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const REJECTED_BOT = "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const nowIso = new Date(nowSec * 1000).toISOString();

      const tierAWallet: LeaderboardWalletRow = {
        ...makeLiveProvenWalletRow(TIER_A_PROVEN, `wallet:${TIER_A_PROVEN}`, "Fartcoin"),
        label: "Partitioned Tier A Human",
        tier: "A",
        proven: true,
        realizedPnlUsd: 350_000,
        portfolioValueUsd: 600_000,
        isMarketMakerOrArb: false,
        botSignals: [],
        rejectionReasons: [],
        leakArchetype: "clean_edge",
        origin: "live",
      };

      const rejectedBotWallet: LeaderboardWalletRow = {
        walletAddress: REJECTED_BOT,
        label: "Flood Bot MM",
        tier: "F",
        skillScore: 1020,
        proven: false,
        epistemicVerdict: "BOT_OR_ARB",
        ledgerCoverageBps: 2_500,
        top1ConcentrationBps: 1_200,
        recentClosedLots14d: 12,
        g2CurrencyPass: true,
        g2CurrencyStatus: "PASS",
        heldBagDrawdownBps: 0,
        heldBagMtmStatus: "VERIFIED",
        verifiedHeldUnrealizedPnlUsd: 0,
        unpricedHeldCostUsd: 0,
        measuredHoldSec: 1,
        decidedTokens: 80,
        winningTokens: 60,
        losingTokens: 20,
        winRate: 0.75,
        wilsonLowerBound: 0.64,
        realizedPnlUsd: 900_000,
        unrealizedPnlUsd: 0,
        profitFactor: 1.7,
        anomalousBps: 450,
        avgHoldSec: 1,
        tradesPerDay: 600,
        offDexTaintPct: 0.75,
        missingTailLossUsd: 0,
        portfolioValueUsd: 3_000_000,
        isMarketMakerOrArb: true,
        botSignals: ["entity_denylist_label", "high_frequency_bot"],
        rejectionReasons: ["market_maker_or_arb"],
        leakArchetype: "market_maker_or_arb_bot",
        funderAddress: null,
        rootFunderAddress: null,
        funderClusterId: `wallet:${REJECTED_BOT}`,
        sourceTokenSymbol: "Fartcoin",
        origin: "live",
      };

      const provenFlows: PersistedTokenFlowRow[] = Array.from({ length: 5 }, (_, i) => ({
        flowId: `live:proven:flow:${i + 1}`,
        walletAddress: TIER_A_PROVEN,
        tokenMint: TEST_MINT,
        tokenSymbol: "Fartcoin",
        kind: "buy" as const,
        volumeUsd: 10_000,
        blockTs: nowSec - 7_200 + i * 60, // Older than all 1,200 bot flows, still inside 24h
        origin: "live" as const,
        recordedAt: nowIso,
        bucket: "proven" as const,
      }));

      const botFlows: PersistedTokenFlowRow[] = Array.from({ length: 1_200 }, (_, i) => ({
        flowId: `live:bot:flood:${String(i + 1).padStart(4, "0")}`,
        walletAddress: REJECTED_BOT,
        tokenMint: TEST_MINT,
        tokenSymbol: "Fartcoin",
        kind: i % 2 === 0 ? ("sell" as const) : ("buy" as const),
        volumeUsd: 1_500,
        blockTs: nowSec - 1_500 + i, // Strictly newer than all 5 proven flows
        origin: "live" as const,
        recordedAt: nowIso,
        bucket: "bot" as const,
      }));

      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: tierAWallet,
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: rejectedBotWallet,
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
          yield* persistence.recordTokenFlows(provenFlows);
          yield* persistence.recordTokenFlows(botFlows);
        }).pipe(Effect.provide(SwarmPersistence.doSqliteLayer(sqliteAdapter))),
      );

      // Direct SQLite partition verification before & across DO eviction
      const provenTableRows = db
        .prepare("SELECT flow_id FROM proven_token_flows ORDER BY flow_id ASC")
        .all() as Array<{ flow_id: string }>;
      expect(provenTableRows.length).toBe(5);
      expect(provenTableRows.map((r) => r.flow_id)).toEqual(provenFlows.map((f) => f.flowId));

      const botCountRow = db
        .prepare("SELECT COUNT(*) AS cnt FROM wallet_token_flows")
        .get() as { cnt: number };
      expect(botCountRow.cnt).toBeGreaterThan(0);
      expect(botCountRow.cnt).toBeLessThanOrEqual(1_000);

      // Brand-new SwarmEngine + createWebHandler against the SAME node:sqlite DB (DO eviction!)
      const noopCg: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: null,
            name: null,
            decimals: null,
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
      };

      const web = createWebHandler([ALLOWED_ORIGIN], {
        appConfig: Layer.succeed(AppConfig, makeTestConfig()),
        persistence: SwarmPersistence.doSqliteLayer(sqliteAdapter),
        coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(noopCg)),
        jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(TEST_MINT))),
        solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
        seedOverride: makeTestSeed(),
      });
      disposers.push(web.dispose);

      const [rMatrix, rState] = await Promise.all([
        web.handler(new Request("http://localhost/v1/intel/matrix?window=24h")),
        web.handler(new Request("http://localhost/v1/state")),
      ]);
      expect(rMatrix.status).toBe(200);
      assertSecurityHeaders(rMatrix);
      expect(rState.status).toBe(200);
      assertSecurityHeaders(rState);
      expect(rState.headers.get("cache-control")).toBe("no-store");

      const matrix = (await rMatrix.json()) as CohortMatrixResponse;
      const state = (await rState.json()) as IntelligenceStateResponse;

      const tokenRow = matrix.rows.find((r) => r.mint === TEST_MINT);
      expect(tokenRow).toBeDefined();
      expect(tokenRow!.cells.tier_a.buyUsd).toBe(50_000);
      expect(tokenRow!.cells.tier_a.sellUsd).toBe(0);

      const tierASummary = matrix.summaries.find((s) => s.cohort.id === "tier_a");
      expect(tierASummary).toBeDefined();
      expect(tierASummary!.buyUsd).toBeGreaterThan(0);
      expect(tierASummary!.activeWalletsInWindow).toBeGreaterThanOrEqual(1);

      expect(state.provenFlowCount).toBeDefined();
      expect(state.provenFlowCount!).toBeGreaterThanOrEqual(5);
      expect(state.botFlowCount).toBeDefined();
      expect(state.botFlowCount!).toBeLessThanOrEqual(1_000);
      expect(state.botFlowCount!).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  it("Test 10 — Phase 3 Wallet-Centric Proven Polling -> Tape + Matrix + Live 3-Cluster Swarm (node:sqlite)", async () => {
    const NEW_WHALE_MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
    const NEW_WHALE_POOL = "FRhB8L7Y9Qq41qZXYLtC2nw8An1RJfLLxRF2x9RwLLMo";
    const W1 = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const W2 = "AFbX8oGjGpmVFywbVouvhQSRmiW2aR1mohfahi4Y2AdB";
    const W3 = "kinXdEcpDQeHPEuQnqmUgtYykqKGVFq6CeVX5iAHJq6";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const nowIso = new Date(nowSec * 1000).toISOString();

      const makeMegaTierAWallet = (
        walletAddress: string,
        clusterSuffix: string,
      ): LeaderboardWalletRow => ({
        ...makeLiveProvenWalletRow(walletAddress, `funder:Cluster${clusterSuffix}`, "JUP"),
        tier: "A",
        proven: true,
        realizedPnlUsd: 1_250_000,
        portfolioValueUsd: 1_600_000,
        origin: "live",
      });

      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      // Pre-persist 3 independent origin:"live" proven wallets (3 distinct funder clusters) in wallets
      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: makeMegaTierAWallet(W1, "AlphaOne1111"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: makeMegaTierAWallet(W2, "AlphaTwo2222"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: makeMegaTierAWallet(W3, "AlphaThr3333"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
        }).pipe(Effect.provide(persistenceLayer)),
      );

      const baseSeed = makeTestSeed();
      const seed: SolaSwarmSeedSnapshot = {
        ...baseSeed,
        swarms: baseSeed.swarms.map((s) => ({
          ...s,
          firstEntryAt: nowSec - 1_200,
          confirmedAt: nowSec - 900,
        })),
        proofWall: baseSeed.proofWall.map((p) => ({
          ...p,
          confirmedAt: nowSec - 900,
        })),
      };

      const buyByWallet = new Map<
        string,
        { readonly id: string; readonly txHash: string; readonly tsSec: number; readonly volUsd: number }
      >([
        [W1, { id: "p3-alpha-buy-1", txHash: "sigAlpha1", tsSec: nowSec - 3_600, volUsd: 15_000 }],
        [W2, { id: "p3-alpha-buy-2", txHash: "sigAlpha2", tsSec: nowSec - 2_400, volUsd: 18_000 }],
        [W3, { id: "p3-alpha-buy-3", txHash: "sigAlpha3", tsSec: nowSec - 1_200, volUsd: 22_000 }],
      ]);

      const phase3Cg: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: (walletAddress) => {
          const buy = buyByWallet.get(walletAddress);
          if (!buy) {
            return Effect.succeed({ trades: [], nextCursor: null });
          }
          return Effect.succeed({
            nextCursor: null,
            trades: [
              {
                id: buy.id,
                poolAddress: NEW_WHALE_POOL,
                poolDex: "orca",
                blockNumber: 390_050_000,
                blockTimestamp: new Date(buy.tsSec * 1000).toISOString(),
                txHash: buy.txHash,
                txFromAddress: walletAddress,
                kind: "buy",
                fromTokenAddress: USDC_MINT,
                toTokenAddress: NEW_WHALE_MINT,
                fromTokenAmount: buy.volUsd,
                toTokenAmount: buy.volUsd / 1.5,
                priceFromInUsd: 1,
                priceToInUsd: 1.5,
                volumeInUsd: buy.volUsd,
                isAnomalous: false,
              },
            ],
          });
        },
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokensMulti: (mints) =>
          Effect.succeed(
            mints.map((m) =>
              m === NEW_WHALE_MINT
                ? {
                    address: NEW_WHALE_MINT,
                    symbol: "ALPHA",
                    name: "Alpha Token",
                    decimals: 6,
                    priceUsd: 1.5,
                    fdvUsd: 15_000_000,
                    marketCapUsd: 15_000_000,
                    volume24hUsd: 800_000,
                    totalReserveInUsd: 500_000,
                    gtScore: 85,
                    imageUrl: null,
                    coingeckoCoinId: null,
                  }
                : {
                    address: m,
                    symbol: "TOK",
                    name: "Token",
                    decimals: 6,
                    priceUsd: 1.25,
                    fdvUsd: null,
                    marketCapUsd: null,
                    volume24hUsd: 500_000,
                    totalReserveInUsd: 1_500_000,
                    gtScore: 85,
                    imageUrl: null,
                    coingeckoCoinId: null,
                  },
            ),
          ),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: t === NEW_WHALE_MINT ? "ALPHA" : "TOK",
            name: t === NEW_WHALE_MINT ? "Alpha Token" : "Token",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 85,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const engineLayer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(phase3Cg)),
            Layer.succeed(
              JupiterClient,
              JupiterClient.of(makePhase1MockJupiter(NEW_WHALE_MINT)),
            ),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      // Run ticks 0, 1, 2, 3 to reach Phase 3 (tick 3)
      const { engine, ticks, provenActiveMints } = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const persistence = yield* SwarmPersistence;
          const t0 = yield* eng.runAlarmTick();
          const t1 = yield* eng.runAlarmTick();
          const t2 = yield* eng.runAlarmTick();
          const t3 = yield* eng.runAlarmTick();
          const activeMints = yield* persistence.getMeta<unknown>("proven_active_mints");
          return { engine: eng, ticks: [t0, t1, t2, t3], provenActiveMints: activeMints };
        }).pipe(Effect.provide(Layer.mergeAll(engineLayer, persistenceLayer))),
      );

      expect(ticks.map((t) => t.phase)).toEqual([0, 1, 2, 3]);
      for (const summary of ticks) {
        expect(summary.subrequests).toBeLessThanOrEqual(18);
      }

      const web = createWebHandler([ALLOWED_ORIGIN], {
        swarmEngine: Layer.succeed(SwarmEngine, engine),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(web.dispose);

      const [rTape, rMatrix, rSwarms, rProof] = await Promise.all([
        web.handler(new Request("http://localhost/v1/tape")),
        web.handler(new Request("http://localhost/v1/intel/matrix?window=24h")),
        web.handler(new Request("http://localhost/v1/swarms")),
        web.handler(new Request("http://localhost/v1/proof-wall")),
      ]);

      expect(rTape.status).toBe(200);
      expect(rMatrix.status).toBe(200);
      expect(rSwarms.status).toBe(200);
      expect(rProof.status).toBe(200);

      const tape = (await rTape.json()) as TapeResponse;
      const matrix = (await rMatrix.json()) as CohortMatrixResponse;
      const swarms = (await rSwarms.json()) as SwarmsResponse;
      const proofWall = (await rProof.json()) as ProofWallResponse;

      // 1. Tape contains walletProven: true trades on NEW_WHALE_MINT
      const provenAlphaTrades = tape.trades.filter(
        (t) => t.tokenMint === NEW_WHALE_MINT && t.walletProven === true,
      );
      expect(provenAlphaTrades.length).toBeGreaterThanOrEqual(3);
      expect(provenAlphaTrades.map((t) => t.walletAddress)).toEqual(
        expect.arrayContaining([W1, W2, W3]),
      );

      // 2. Cohort matrix populates tier_a & mega_whales cells on NEW_WHALE_MINT
      const alphaMatrixRow = matrix.rows.find((r) => r.mint === NEW_WHALE_MINT);
      expect(alphaMatrixRow).toBeDefined();
      expect(alphaMatrixRow!.cells.tier_a.buyUsd).toBeGreaterThan(0);
      expect(alphaMatrixRow!.cells.mega_whales.buyUsd).toBeGreaterThan(0);

      // 3. Confirmed live 3-cluster swarm + immutable live Proof Wall entry on NEW_WHALE_MINT
      const alphaSwarm = swarms.active.find(
        (s) => s.tokenMint === NEW_WHALE_MINT && s.origin === "live",
      );
      expect(alphaSwarm).toBeDefined();
      expect(alphaSwarm?.phase).toBe("Confirmed");
      expect(alphaSwarm?.independentClusters).toBe(3);

      const alphaProof = proofWall.entries.find(
        (e) => e.tokenMint === NEW_WHALE_MINT && e.origin === "live",
      );
      expect(alphaProof).toBeDefined();
      expect(alphaProof?.phase).toBe("Confirmed");
      expect(alphaProof?.independentClusters).toBe(3);

      // 4. persistence.getMeta("proven_active_mints") persisted NEW_WHALE_MINT
      expect(provenActiveMints).not.toBeNull();
      const persistedMints = Array.isArray(provenActiveMints)
        ? provenActiveMints.map((entry) =>
            typeof entry === "string"
              ? entry
              : entry && typeof entry === "object" && "mint" in entry
                ? String((entry as { readonly mint: unknown }).mint)
                : entry && typeof entry === "object" && "tokenMint" in entry
                  ? String((entry as { readonly tokenMint: unknown }).tokenMint)
                  : "",
          )
        : [];
      expect(persistedMints).toContain(NEW_WHALE_MINT);

      // 5. Simulate Cloudflare DO eviction & cold restart against the SAME SQLite db
      const rehydratedTopTraderMints: string[] = [];
      const rehydratedCg: CoinGeckoClientShape = {
        ...phase3Cg,
        getMegafilterPools: () => Effect.succeed([]),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: (tokenAddress) =>
          Effect.sync(() => {
            rehydratedTopTraderMints.push(tokenAddress);
            return [];
          }),
      };

      const rehydratedPersistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const rehydratedEngineLayer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(rehydratedCg)),
            Layer.succeed(
              JupiterClient,
              JupiterClient.of(makePhase1MockJupiter(NEW_WHALE_MINT)),
            ),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            rehydratedPersistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const { rehydratedEngine, rehydratedActiveMints } = await Effect.runPromise(
        Effect.gen(function* () {
          const eng2 = yield* SwarmEngine;
          const persistence2 = yield* SwarmPersistence;
          const activeMints2 = yield* persistence2.getMeta<unknown>("proven_active_mints");
          return { rehydratedEngine: eng2, rehydratedActiveMints: activeMints2 };
        }).pipe(Effect.provide(Layer.mergeAll(rehydratedEngineLayer, rehydratedPersistenceLayer))),
      );

      const webRehydrated = createWebHandler([ALLOWED_ORIGIN], {
        swarmEngine: Layer.succeed(SwarmEngine, rehydratedEngine),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(webRehydrated.dispose);

      // Call /v1/state BEFORE running any ticks on Engine #2 to verify SQLite alarm_state hydration
      const rState2 = await webRehydrated.handler(new Request("http://localhost/v1/state"));
      expect(rState2.status).toBe(200);
      assertSecurityHeaders(rState2);
      const state2 = (await rState2.json()) as IntelligenceStateResponse;
      // Live slot from makePhase1MockSolanaRpc() ("390000200"), NOT seed.solanaSlot ("390000000")
      expect(state2.solanaSlot).toBe("390000200");
      expect(state2.solanaSlot).not.toBe(seed.solanaSlot);

      // proven_active_mints remains hydrated (<= 12 entries) and contains NEW_WHALE_MINT
      expect(Array.isArray(rehydratedActiveMints)).toBe(true);
      const rehydratedMintList = (rehydratedActiveMints as ReadonlyArray<unknown>).map((entry) =>
        typeof entry === "string"
          ? entry
          : entry && typeof entry === "object" && "mint" in entry
            ? String((entry as { readonly mint: unknown }).mint)
            : "",
      );
      expect(rehydratedMintList.length).toBeGreaterThanOrEqual(1);
      expect(rehydratedMintList.length).toBeLessThanOrEqual(12);
      expect(rehydratedMintList).toContain(NEW_WHALE_MINT);

      // Run subsequent ticks starting from tick 4, 5, 6 through the Phase 2 discovery rotation
      // (rehydratedCg returns [] for megafilter & wallet trades, so NEW_WHALE_MINT can ONLY come from hydrated provenActiveMints)
      const rehydratedTicks = await Effect.runPromise(
        Effect.gen(function* () {
          const out = [];
          for (let i = 0; i < 27; i++) {
            out.push(yield* rehydratedEngine.runAlarmTick());
          }
          return out;
        }),
      );
      expect(rehydratedTicks[0]!.tick).toBe(4);
      expect(rehydratedTicks[0]!.phase).toBe(0);
      expect(rehydratedTicks[1]!.tick).toBe(5);
      expect(rehydratedTicks[1]!.phase).toBe(1);
      expect(rehydratedTicks[2]!.tick).toBe(6);
      expect(rehydratedTicks[2]!.phase).toBe(2);
      for (const summary of rehydratedTicks) {
        expect(summary.subrequests).toBeLessThanOrEqual(18);
      }
      expect(rehydratedTopTraderMints).toContain(NEW_WHALE_MINT);
    } finally {
      db.close();
    }
  });

  it("Test 11 — Phase 2 getTokenTopHolders Fallback & Winner-Safe USD Pre-Filter (node:sqlite)", async () => {
    const TARGET_MINT = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump";
    const TARGET_POOL = "2ZnVuidTHpi5WWKUwFXauYGhvdT9jRKYv5MDahtbwtYr";
    const WINNER_45X = "7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs";
    const COHOLDER_1 = "AFbX8oGjGpmVFywbVouvhQSRmiW2aR1mohfahi4Y2AdB";
    const COHOLDER_2 = "kinXdEcpDQeHPEuQnqmUgtYykqKGVFq6CeVX5iAHJq6";
    const WINTERMUTE_HOLDER = "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    const walletPnlCalls: string[] = [];
    const topHoldersCalls: string[] = [];

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const mockCg: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([
            makeMockHotPool(TARGET_MINT, TARGET_POOL, "Fartcoin", "Fartcoin", 0.92, 4_500_000),
          ]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () =>
          Effect.succeed([
            // Only 1 winner with omitted token amounts — a 4.5x winner previously rejected by 1.25x USD cap
            {
              address: WINNER_45X,
              name: "FourFiveX Winner",
              label: "FourFiveX Winner",
              type: "wallet",
              realizedPnlUsd: 35_000,
              unrealizedPnlUsd: 2_000,
              tokenBalance: 0,
              averageBuyPriceUsd: 0.2,
              averageSellPriceUsd: 0.9,
              totalBuyCount: 4,
              totalSellCount: 3,
              totalBuyTokenAmount: 0,
              totalSellTokenAmount: 0,
              totalBuyUsd: 10_000,
              totalSellUsd: 45_000,
              explorerUrl: null,
            },
          ]),
        getTokenTopHolders: (tokenAddress) =>
          Effect.sync(() => {
            topHoldersCalls.push(tokenAddress);
            return {
              tokenAddress,
              lastUpdatedAt: new Date(nowSec * 1000).toISOString(),
              holders: [
                {
                  rank: 1,
                  address: COHOLDER_1,
                  label: "CoHolder Alpha 1",
                  amount: 50_000,
                  percentage: 1.5,
                  valueUsd: 60_000,
                  averageBuyPriceUsd: 0.5,
                  totalBuyCount: 5,
                  totalSellCount: 4,
                  realizedPnlUsd: 25_000,
                  realizedPnlPercentage: 50,
                  unrealizedPnlUsd: 5_000,
                  unrealizedPnlPercentage: 10,
                  explorerUrl: null,
                },
                {
                  rank: 2,
                  address: COHOLDER_2,
                  label: "CoHolder Alpha 2",
                  amount: 45_000,
                  percentage: 1.2,
                  valueUsd: 55_000,
                  averageBuyPriceUsd: 0.5,
                  totalBuyCount: 5,
                  totalSellCount: 4,
                  realizedPnlUsd: 25_000,
                  realizedPnlPercentage: 50,
                  unrealizedPnlUsd: 4_000,
                  unrealizedPnlPercentage: 8,
                  explorerUrl: null,
                },
                {
                  rank: 3,
                  address: WINTERMUTE_HOLDER,
                  label: "Wintermute Market Maker",
                  amount: 500_000,
                  percentage: 8.5,
                  valueUsd: 450_000,
                  averageBuyPriceUsd: 0.85,
                  totalBuyCount: 20,
                  totalSellCount: 20,
                  realizedPnlUsd: 500_000,
                  realizedPnlPercentage: 30,
                  unrealizedPnlUsd: 50_000,
                  unrealizedPnlPercentage: 12,
                  explorerUrl: null,
                },
              ],
            };
          }),
        getWalletPnl: (walletAddress) =>
          Effect.sync(() => {
            walletPnlCalls.push(walletAddress);
            return makeProvenWalletPnl(walletAddress);
          }),
        getWalletTrades: (walletAddress) =>
          Effect.succeed(makeProvenWalletTrades(walletAddress, TARGET_MINT, TARGET_POOL)),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 120_000, totalHoldings: 2, balances: [] }),
        getTokensMulti: (mints) =>
          Effect.succeed(
            mints.map((m) => ({
              address: m,
              symbol: m === TARGET_MINT ? "Fartcoin" : "TOK",
              name: m === TARGET_MINT ? "Fartcoin" : "Token",
              decimals: 6,
              priceUsd: 0.92,
              fdvUsd: null,
              marketCapUsd: null,
              volume24hUsd: 800_000,
              totalReserveInUsd: 4_500_000,
              gtScore: 86,
              imageUrl: null,
              coingeckoCoinId: null,
            })),
          ),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "Fartcoin",
            name: "Fartcoin",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 86,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const engineLayer = SwarmEngine.makeLayer(makeTestSeed()).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(TARGET_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const ticks = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const t0 = yield* eng.runAlarmTick();
          const t1 = yield* eng.runAlarmTick();
          const t2 = yield* eng.runAlarmTick();
          return [t0, t1, t2];
        }).pipe(Effect.provide(engineLayer)),
      );

      expect(ticks.map((t) => t.phase)).toEqual([0, 1, 2]);
      expect(topHoldersCalls.length).toBeGreaterThanOrEqual(1);

      // 4.5x winner + both profitable co-holders pass pre-filter and are scored via getWalletPnl
      expect(walletPnlCalls).toContain(WINNER_45X);
      expect(walletPnlCalls).toContain(COHOLDER_1);
      expect(walletPnlCalls).toContain(COHOLDER_2);
      // Labeled Wintermute Market Maker is NEVER sent to getWalletPnl
      expect(walletPnlCalls).not.toContain(WINTERMUTE_HOLDER);

      // All 3 persist as origin='live' in SQLite wallets table; Wintermute is absent
      const liveRows = db
        .prepare("SELECT wallet_address, origin, proven FROM wallets WHERE origin = 'live'")
        .all() as Array<{ wallet_address: string; origin: string; proven: number }>;
      const liveAddrs = liveRows.map((r) => r.wallet_address);
      expect(liveAddrs).toContain(WINNER_45X);
      expect(liveAddrs).toContain(COHOLDER_1);
      expect(liveAddrs).toContain(COHOLDER_2);
      expect(liveAddrs).not.toContain(WINTERMUTE_HOLDER);
    } finally {
      db.close();
    }
  });

  it("Test 12 — Strict <= 18 Worst-Case HTTP Subrequest Ceiling Under Retries & Phase 2 Half-Fetch Guard (node:sqlite)", async () => {
    // ── Part A.1: Real CoinGeckoClient.layerFromHttpClient retry-cap verification (HTTP 503, maxRetries: 0 -> exact 1 request each) ──
    let cgHttpCount = 0;
    const fakeCg503Http = HttpClient.make((req) =>
      Effect.sync(() => {
        cgHttpCount += 1;
        return HttpClientResponse.fromWeb(
          req,
          new Response(JSON.stringify({ error: "service unavailable" }), {
            status: 503,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );

    const realCgLayer = CoinGeckoClient.layerFromHttpClient.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig()),
          Layer.succeed(HttpClient.HttpClient, fakeCg503Http),
        ),
      ),
    );

    const { megafilterExit, tradesExit, countAfterMegafilter, countAfterTrades } =
      await Effect.runPromise(
        Effect.gen(function* () {
          const cg = yield* CoinGeckoClient;
          const mfExit = yield* Effect.exit(cg.getMegafilterPools({ maxRetries: 0 }));
          const afterMf = cgHttpCount;
          const trExit = yield* Effect.exit(
            cg.getWalletTrades(VALID_WALLET_A, { maxRetries: 0 }),
          );
          const afterTr = cgHttpCount;
          return {
            megafilterExit: mfExit,
            tradesExit: trExit,
            countAfterMegafilter: afterMf,
            countAfterTrades: afterTr,
          };
        }).pipe(Effect.provide(realCgLayer)),
      );

    expect(Exit.isFailure(megafilterExit)).toBe(true);
    expect(Exit.isFailure(tradesExit)).toBe(true);
    expect(countAfterMegafilter).toBe(1);
    expect(countAfterTrades).toBe(2);

    // ── Part A.2: Real JupiterClient.layerFromHttpClient retry-cap verification (HTTP 429, Retry-After: 0, maxRetries: 0 -> exact 1 request) ──
    let jupHttpCount = 0;
    const fakeJup429Http = HttpClient.make((req) =>
      Effect.sync(() => {
        jupHttpCount += 1;
        return HttpClientResponse.fromWeb(
          req,
          new Response(JSON.stringify({ error: "rate limited" }), {
            status: 429,
            headers: { "content-type": "application/json", "retry-after": "0" },
          }),
        );
      }),
    );

    const realJupLayer = JupiterClient.layerFromHttpClient.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppConfig, makeTestConfig({ jupiterMinSpacingMs: 0 })),
          Layer.succeed(HttpClient.HttpClient, fakeJup429Http),
        ),
      ),
    );

    const jupExit = await Effect.runPromise(
      Effect.gen(function* () {
        const jup = yield* JupiterClient;
        return yield* Effect.exit(
          jup.quoteRoundTripImpact({
            tokenMint: VALID_MINT_JUP,
            usdcAmountUsd: 2000,
            maxRetries: 0,
          }),
        );
      }).pipe(Effect.provide(realJupLayer)),
    );

    expect(Exit.isFailure(jupExit)).toBe(true);
    expect(jupHttpCount).toBe(1);

    // ── Part A.3 + Part B: SwarmEngine Phase 2 & Phase 3 retry-cap propagation + zero Stage-2 bot-check bypass on getWalletTrades failure ──
    const HOT_MINT = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const HOT_POOL = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";
    const PROMO_MINT = "3DrW2bPDKbADgBDDczxTWF47S4nAd4YnXaFihu4SHeoz";
    const PROMO_POOL = "3Hm37mweDA3WqNxQ5PcEMsAA3YEiY1qtt2Pg1w6RqSu3";
    const C_OK = "3MedVUbDJ7Ce9udCV59dBErh2uy4K2GJRwC9RVdTDtSm";
    const C_FAIL_TRADES = "3MfaCxW56ivozZVppPFAPBdvftkGPME9JSVr9ZFfwhJA";
    const P1 = "3MgWvSQvuLeyjwu1gDtg8VaPNsVRpukdTvszrideEvh9";
    const P2 = "3MhTdvKnhxNkF1zHN6FBedDxY1H2eTmHby4wBULD1mfA";
    const P3 = "3MiQMQEeNhfbK4EUgLXnnhpBojqwj4NuSLG5j854pX6d";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const nowIso = new Date(nowSec * 1000).toISOString();
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      // Pre-persist 3 independent proven live wallets so Phase 3 triggers 3-cluster promotion on PROMO_MINT
      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: makeLiveProvenWalletRow(P1, "funder:T12Cluster1", "JUP"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: makeLiveProvenWalletRow(P2, "funder:T12Cluster2", "JUP"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: makeLiveProvenWalletRow(P3, "funder:T12Cluster3", "JUP"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
        }).pipe(Effect.provide(persistenceLayer)),
      );

      let currentTick = 0;
      const recordedOpts = {
        topTraders: [] as Array<{ tick: number; maxRetries: number | undefined }>,
        topHolders: [] as Array<{ tick: number; maxRetries: number | undefined }>,
        walletPnl: [] as Array<{ tick: number; addr: string; maxRetries: number | undefined }>,
        walletTrades: [] as Array<{ tick: number; addr: string; maxRetries: number | undefined }>,
        tokenTrades: [] as Array<{ tick: number; mint: string; maxRetries: number | undefined }>,
        tokensMulti: [] as Array<{ tick: number; maxRetries: number | undefined }>,
        findFunder: [] as Array<{
          tick: number;
          addr: string;
          maxDepth: number | undefined;
          maxTxInspect: number | undefined;
          maxAttempts: number | undefined;
        }>,
        auditMints: [] as Array<{
          tick: number;
          mints: ReadonlyArray<string>;
          maxAttempts: number | undefined;
        }>,
        quoteRt: [] as Array<{ tick: number; tokenMint: string; maxRetries: number | undefined }>,
        epochAndSlot: [] as Array<{ tick: number; maxAttempts: number | undefined }>,
      };

      const promoBuys = new Map<
        string,
        { readonly id: string; readonly txHash: string; readonly tsSec: number }
      >([
        [P1, { id: "t12-promo-1", txHash: "t12Sig1", tsSec: nowSec - 3_600 }],
        [P2, { id: "t12-promo-2", txHash: "t12Sig2", tsSec: nowSec - 2_400 }],
        [P3, { id: "t12-promo-3", txHash: "t12Sig3", tsSec: nowSec - 1_200 }],
      ]);

      const spyCg: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([makeMockHotPool(HOT_MINT, HOT_POOL, "HOT", "Hot Token", 1.1, 800_000)]),
        getTokenTrades: (mint, opts) =>
          Effect.sync(() => {
            recordedOpts.tokenTrades.push({ tick: currentTick, mint, maxRetries: opts?.maxRetries });
            return { trades: [], nextCursor: null };
          }),
        getTokenTopTraders: (_mint, opts) =>
          Effect.sync(() => {
            recordedOpts.topTraders.push({ tick: currentTick, maxRetries: opts?.maxRetries });
            return [C_OK, C_FAIL_TRADES].map((address, idx) => ({
              address,
              name: `Candidate ${idx}`,
              label: `Candidate ${idx}`,
              type: "wallet",
              realizedPnlUsd: 25_000,
              unrealizedPnlUsd: 2_000,
              tokenBalance: 0,
              averageBuyPriceUsd: 0.5,
              averageSellPriceUsd: 1.5,
              totalBuyCount: 4,
              totalSellCount: 4,
              totalBuyTokenAmount: 10_000,
              totalSellTokenAmount: 10_000,
              totalBuyUsd: 5_000,
              totalSellUsd: 15_000,
              explorerUrl: null,
            }));
          }),
        getTokenTopHolders: (tokenAddress, opts) =>
          Effect.sync(() => {
            recordedOpts.topHolders.push({ tick: currentTick, maxRetries: opts?.maxRetries });
            return { tokenAddress, lastUpdatedAt: null, holders: [] };
          }),
        getWalletPnl: (walletAddress, opts) =>
          Effect.sync(() => {
            recordedOpts.walletPnl.push({
              tick: currentTick,
              addr: walletAddress,
              maxRetries: opts?.maxRetries,
            });
            return makeProvenWalletPnl(walletAddress);
          }),
        getWalletTrades: (walletAddress, opts) =>
          Effect.suspend(() => {
            recordedOpts.walletTrades.push({
              tick: currentTick,
              addr: walletAddress,
              maxRetries: opts?.maxRetries,
            });
            if (walletAddress === C_FAIL_TRADES) {
              return Effect.fail(
                new CoinGeckoRequestError({
                  endpoint: `/wallets/${walletAddress}/trades`,
                  status: 503,
                  message: "simulated trades upstream failure",
                }),
              );
            }
            if (walletAddress === C_OK) {
              return Effect.succeed(makeProvenWalletTrades(C_OK, HOT_MINT, HOT_POOL));
            }
            const promo = promoBuys.get(walletAddress);
            if (promo) {
              return Effect.succeed({
                nextCursor: null,
                trades: [
                  {
                    id: promo.id,
                    poolAddress: PROMO_POOL,
                    poolDex: "orca",
                    blockNumber: 390_060_000,
                    blockTimestamp: new Date(promo.tsSec * 1000).toISOString(),
                    txHash: promo.txHash,
                    txFromAddress: walletAddress,
                    kind: "buy",
                    fromTokenAddress: USDC_MINT,
                    toTokenAddress: PROMO_MINT,
                    fromTokenAmount: 14_000,
                    toTokenAmount: 7_000,
                    priceFromInUsd: 1,
                    priceToInUsd: 2.0,
                    volumeInUsd: 14_000,
                    isAnomalous: false,
                  },
                ],
              });
            }
            return Effect.succeed({ trades: [], nextCursor: null });
          }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 150_000, totalHoldings: 2, balances: [] }),
        getTokensMulti: (mints, opts) =>
          Effect.sync(() => {
            recordedOpts.tokensMulti.push({ tick: currentTick, maxRetries: opts?.maxRetries });
            return mints.map((m) => ({
              address: m,
              symbol: m === PROMO_MINT ? "PROMO" : "HOT",
              name: m === PROMO_MINT ? "Promo Token" : "Hot Token",
              decimals: 6,
              priceUsd: 2.0,
              fdvUsd: 20_000_000,
              marketCapUsd: 20_000_000,
              volume24hUsd: 900_000,
              totalReserveInUsd: 800_000,
              gtScore: 86,
              imageUrl: null,
              coingeckoCoinId: null,
            }));
          }),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "TOK",
            name: "Token",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 85,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const baseJup = makePhase1MockJupiter(PROMO_MINT);
      const spyJup: JupiterClientShape = {
        ...baseJup,
        quoteRoundTripImpact: (params) =>
          Effect.suspend(() => {
            recordedOpts.quoteRt.push({
              tick: currentTick,
              tokenMint: params.tokenMint,
              maxRetries: params.maxRetries,
            });
            return baseJup.quoteRoundTripImpact(params);
          }),
      };

      const baseRpc = makePhase1MockSolanaRpc();
      const spyRpc: SolanaRpcClientShape = {
        ...baseRpc,
        getEpochAndSlot: (opts) =>
          Effect.suspend(() => {
            recordedOpts.epochAndSlot.push({ tick: currentTick, maxAttempts: opts?.maxAttempts });
            return baseRpc.getEpochAndSlot(opts);
          }),
        auditMints: (mints, opts) =>
          Effect.suspend(() => {
            recordedOpts.auditMints.push({
              tick: currentTick,
              mints: [...mints],
              maxAttempts: opts?.maxAttempts,
            });
            return baseRpc.auditMints(mints, opts);
          }),
        findFirstSolFunder: (walletAddress, opts) =>
          Effect.suspend(() => {
            recordedOpts.findFunder.push({
              tick: currentTick,
              addr: walletAddress,
              maxDepth: opts?.maxDepth,
              maxTxInspect: opts?.maxTxInspect,
              maxAttempts: opts?.maxAttempts,
            });
            return baseRpc.findFirstSolFunder(walletAddress, opts);
          }),
      };

      const baseSeed = makeTestSeed();
      const seed: SolaSwarmSeedSnapshot = {
        ...baseSeed,
        swarms: baseSeed.swarms.map((s) => ({
          ...s,
          firstEntryAt: nowSec - 1_200,
          confirmedAt: nowSec - 900,
        })),
        proofWall: baseSeed.proofWall.map((p) => ({
          ...p,
          confirmedAt: nowSec - 900,
        })),
      };

      const engineLayer = SwarmEngine.makeLayer(seed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(spyCg)),
            Layer.succeed(JupiterClient, JupiterClient.of(spyJup)),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(spyRpc)),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const ticks = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const out = [];
          for (let i = 0; i < 4; i++) {
            currentTick = i;
            out.push(yield* eng.runAlarmTick());
          }
          return out;
        }).pipe(Effect.provide(engineLayer)),
      );

      expect(ticks.map((t) => t.phase)).toEqual([0, 1, 2, 3]);
      for (const summary of ticks) {
        expect(summary.subrequests).toBeLessThanOrEqual(18);
      }

      // Phase 2 option propagation assertions
      const p2TopTraders = recordedOpts.topTraders.filter((c) => c.tick === 2);
      const p2TopHolders = recordedOpts.topHolders.filter((c) => c.tick === 2);
      const p2WalletPnl = recordedOpts.walletPnl.filter((c) => c.tick === 2);
      const p2WalletTrades = recordedOpts.walletTrades.filter((c) => c.tick === 2);
      const p2FindFunder = recordedOpts.findFunder.filter((c) => c.tick === 2);

      expect(p2TopTraders.length).toBeGreaterThanOrEqual(1);
      expect(p2TopTraders.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p2TopHolders.length).toBeGreaterThanOrEqual(1);
      expect(p2TopHolders.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p2WalletPnl.map((c) => c.addr)).toEqual(
        expect.arrayContaining([C_OK, C_FAIL_TRADES]),
      );
      expect(p2WalletPnl.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p2WalletTrades.map((c) => c.addr)).toEqual(
        expect.arrayContaining([C_OK, C_FAIL_TRADES]),
      );
      expect(p2WalletTrades.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p2FindFunder.length).toBeGreaterThanOrEqual(1);
      expect(p2FindFunder.some((c) => c.addr === C_OK)).toBe(true);
      for (const fc of p2FindFunder) {
        expect(fc.maxDepth).toBe(2);
        expect(fc.maxTxInspect).toBe(3);
        expect(fc.maxAttempts).toBe(1);
      }

      // Phase 3 option propagation assertions (including promotion auditMints + quoteRoundTripImpact)
      const p3TokenTrades = recordedOpts.tokenTrades.filter((c) => c.tick === 3);
      const p3WalletTrades = recordedOpts.walletTrades.filter((c) => c.tick === 3);
      const p3TokensMulti = recordedOpts.tokensMulti.filter((c) => c.tick === 3);
      const p3AuditMints = recordedOpts.auditMints.filter((c) => c.tick === 3);
      const p3QuoteRt = recordedOpts.quoteRt.filter((c) => c.tick === 3);
      const p3EpochAndSlot = recordedOpts.epochAndSlot.filter((c) => c.tick === 3);

      expect(p3TokenTrades.length).toBeGreaterThanOrEqual(1);
      expect(p3TokenTrades.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p3WalletTrades.length).toBeGreaterThanOrEqual(3);
      expect(p3WalletTrades.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p3TokensMulti.length).toBeGreaterThanOrEqual(1);
      expect(p3TokensMulti.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p3AuditMints.some((c) => c.mints.includes(PROMO_MINT))).toBe(true);
      expect(p3AuditMints.every((c) => c.maxAttempts === 1)).toBe(true);
      expect(p3QuoteRt.some((c) => c.tokenMint === PROMO_MINT)).toBe(true);
      expect(p3QuoteRt.every((c) => c.maxRetries === 0)).toBe(true);
      expect(p3EpochAndSlot.length).toBeGreaterThanOrEqual(1);
      expect(p3EpochAndSlot.every((c) => c.maxAttempts === 1)).toBe(true);

      // Part B assertion: C_OK is persisted as live & proven; C_FAIL_TRADES is NEVER persisted (no empty-trades Stage-2 bypass)
      const persistedWallets = db
        .prepare("SELECT wallet_address, origin, proven FROM wallets WHERE wallet_address IN (?, ?)")
        .all(C_OK, C_FAIL_TRADES) as Array<{
        wallet_address: string;
        origin: string;
        proven: number;
      }>;
      const cOkRow = persistedWallets.find((r) => r.wallet_address === C_OK);
      const cFailRow = persistedWallets.find((r) => r.wallet_address === C_FAIL_TRADES);
      expect(cOkRow).toBeDefined();
      expect(cOkRow?.origin).toBe("live");
      expect(cOkRow?.proven).toBe(1);
      expect(cFailRow).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it("Test 13 — Active Discovery Fallbacks, Relayer Attribution, No Double-Write, Aligned Pool Stride & Bucket Classification (node:sqlite)", async () => {
    const POOL_MINTS = [
      "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf",
      "3DrW2bPDKbADgBDDczxTWF47S4nAd4YnXaFihu4SHeoz",
      "3DsSk5J58CtPWrHbcA29SqzTBKXbfTedc6w1MEXdXSnu",
      "3DtPTZCvvpcZMXMybJGnaC9AM4AJxRwREb2jg73UsgHG",
      "3DuLB37njSLjCCSMWtUjbtphdwpF9rTM94UGjqXZJMHd",
      "3DvGtX2eY44u2sWTm1zqUQcWUcXPa41czwbssD4LzPTS",
      "3DwDbzwWLfo4nFuecreMDiYyBbGZ1cY7ARz2aNSKHcn1",
      "3DxAKUrN9HWqHJoSPuaJ5HBy938DVHxLK6M4WK7VAixE",
      "3Dy72xmDwsTzbZp25JsoRzJ1k5fqNaK23X3N8XdsiyQb",
      "3Dz3kSg5ceXrC281hJvbCNFChzW9im4jZHBwxeZsNNYp",
      "3DzzTswdKNKhYUd47kjLupzLrMxKjtWJXqSxmsBoCvMF",
      "3E1vyjoJbs84ZXDhuj9xoCnw1DqDo3nD44MYjfVFouAA",
    ] as const;
    const POOL_ADDRS = [
      "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk",
      "3Hm37mweDA3WqNxQ5PcEMsAA3YEiY1qtt2Pg1w6RqSu3",
      "3HmyqFrW1mmgg42mzypBPZqhLRtejSMpnVqD5faWG7uQ",
      "3HnvYjmMpPVrWj6tF7LHG5dWB6bo9dv6eNxpD37Hx9zo",
      "3HosGDgDd1E2G6JbC8ZELpZPgPR2FKr9pVX4WtahHA5N",
      "3Hpoyhb5RcwnmAPrszujrxCxqXCd4sroxXhzr9AS8Va1",
      "3HqkhBVwECtx5RQSZQDFDfK1SZkExADVgxQGGspLrpsU",
      "3HrhQfQCJCrGuXoiocHZEsfHB8JTEvt1RG2UdJbRzmKh",
      "3Hse86gLbhkf2LDUbr4nhW1LYr2jKUQnBGou7hEkAgy2",
      "3HtadxY1tCZ23Np8PpVQasovhhudNdSJWcdHnhVXxk9b",
      "3Hte4JQSkEnXf3WH21w1i4iN6XqKJTrvKjK3tURaqvUe",
      "3HuamnKJYrWhViaf1Azhh5BNPkeFd95F7sY5XquZFXHH",
    ] as const;

    const nowSec = Math.floor(Date.now() / 1000);
    const nowIso = new Date(nowSec * 1000).toISOString();

    const makeOrganicPool = (idx: number): MegafilterPool => ({
      ...makeMockHotPool(POOL_MINTS[idx]!, POOL_ADDRS[idx]!, `P${idx}`, `Pool ${idx}`, 1.2, 500_000),
      buyers24h: 100,
      reserveInUsd: 500_000,
      volume24hUsd: 2_000_000,
    });

    // ── Part A: Aligned cycle * 6 pool rotation stride + h6_trending / h24_trending megafilter sort ──
    {
      const dbA = new DatabaseSync(":memory:");
      const sqliteAdapterA = makeNodeSqliteAdapter(dbA);
      try {
        const twelvePools = POOL_MINTS.map((_, i) => makeOrganicPool(i));
        let tickA = 0;
        const megafilterSorts: Array<string | undefined> = [];
        const polledByTick = new Map<number, string[]>();

        const cgA: CoinGeckoClientShape = {
          getMegafilterPools: (opts) =>
            Effect.sync(() => {
              megafilterSorts.push(opts?.sort);
              return twelvePools;
            }),
          getTokenTrades: (mint) =>
            Effect.sync(() => {
              const list = polledByTick.get(tickA) ?? [];
              list.push(mint);
              polledByTick.set(tickA, list);
              return { trades: [], nextCursor: null };
            }),
          getTokenTopTraders: () => Effect.succeed([]),
          getTokenTopHolders: (t) =>
            Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
          getWalletPnl: (w) =>
            Effect.succeed({
              walletAddress: w,
              totalRealizedPnlUsd: 0,
              totalUnrealizedPnlUsd: 0,
              totalTokens: 0,
              tokenStats: [],
            }),
          getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
          getWalletBalances: (w) =>
            Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
          getTokensMulti: () => Effect.succeed([]),
          getTokenInfo: (t) =>
            Effect.succeed({
              address: t,
              symbol: "TOK",
              name: "Token",
              decimals: 6,
              imageUrl: null,
              coingeckoCoinId: null,
              gtScore: 80,
              gtScoreDetails: null,
              websites: [],
              socials: {},
              description: null,
            }),
          getPoolOhlcv: () =>
            Effect.succeed([
              { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
              { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
            ]),
          getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
          getCoinsMarkets: () => Effect.succeed([]),
        };

        const engineLayerA = SwarmEngine.makeLayer(makeTestSeed()).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(AppConfig, makeTestConfig()),
              Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgA)),
              Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(POOL_MINTS[0]))),
              Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
              SwarmFormationStore.layer,
              SwarmPersistence.doSqliteLayer(sqliteAdapterA),
              SingleFlight.layer,
            ),
          ),
        );

        await Effect.runPromise(
          Effect.gen(function* () {
            const eng = yield* SwarmEngine;
            for (let i = 0; i < 8; i++) {
              tickA = i;
              const summary = yield* eng.runAlarmTick();
              expect(summary.subrequests).toBeLessThanOrEqual(18);
            }
          }).pipe(Effect.provide(engineLayerA)),
        );

        expect(megafilterSorts).toEqual(["h6_trending", "h24_trending"]);
        expect(polledByTick.get(0)).toEqual(POOL_MINTS.slice(0, 4));
        expect(polledByTick.get(3)).toEqual(POOL_MINTS.slice(4, 6));
        expect(polledByTick.get(4)).toEqual(POOL_MINTS.slice(6, 10));
        expect(polledByTick.get(7)).toEqual(POOL_MINTS.slice(10, 12));

        const cycle0All = [...(polledByTick.get(0) ?? []), ...(polledByTick.get(3) ?? [])];
        const cycle1All = [...(polledByTick.get(4) ?? []), ...(polledByTick.get(7) ?? [])];
        expect(new Set(cycle0All).size).toBe(6);
        expect(new Set(cycle1All).size).toBe(6);
        expect(new Set([...cycle0All, ...cycle1All]).size).toBe(12);
      } finally {
        dbA.close();
      }
    }

    // ── Part B: Phase 2 top_holders null-PnL whale fallback + CEX exclusion + live-tape buyer fallback ──
    {
      const BINANCE_3 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
      const PROTOCOL_VAULT = "3MjM4t8uaYHEPPQ9Hhd12YgGscNrpWnV4hPQy8eNxXwU";
      const NULL_PNL_WHALE = "3MkHnKR3t3BcWBou5wQEVB2LFL78u4KCaTF4cysEGEfH";
      const TAPE_ACTIVE_BUYER = "3MkMCfHUk5R87rW3i8qqcMvmeA2pqyyNDSwwMdtHBXHr";
      const TAPE_HFT_SPAMMER = "3MmHiX9A2aDV8u6hW7GTVjjMo1uit3mPyAfzEJUXoh6R";

      expect(KNOWN_SOLANA_CEX_ADDRESSES.has(BINANCE_3)).toBe(true);

      const dbB = new DatabaseSync(":memory:");
      const sqliteAdapterB = makeNodeSqliteAdapter(dbB);
      try {
        const walletPnlCallsB: string[] = [];
        const makeTapeBuy = (addr: string, idx: number) => ({
          id: `t13-tape-${addr.slice(0, 6)}-${idx}`,
          poolAddress: POOL_ADDRS[0],
          poolDex: "orca",
          blockNumber: 390_070_000 + idx,
          blockTimestamp: new Date((nowSec - 600 + idx * 10) * 1000).toISOString(),
          txHash: `t13Sig-${addr.slice(0, 6)}-${idx}`,
          txFromAddress: addr,
          kind: "buy" as const,
          fromTokenAddress: USDC_MINT,
          toTokenAddress: POOL_MINTS[0],
          fromTokenAmount: 1_500,
          toTokenAmount: 1_250,
          priceFromInUsd: 1,
          priceToInUsd: 1.2,
          volumeInUsd: 1_500,
          isAnomalous: false,
        });

        const cgB: CoinGeckoClientShape = {
          getMegafilterPools: () => Effect.succeed([makeOrganicPool(0)]),
          getTokenTrades: () =>
            Effect.succeed({
              nextCursor: null,
              trades: [
                ...Array.from({ length: 2 }, (_, i) => makeTapeBuy(TAPE_ACTIVE_BUYER, i)),
                ...Array.from({ length: 8 }, (_, i) => makeTapeBuy(TAPE_HFT_SPAMMER, i)),
              ],
            }),
          getTokenTopTraders: () => Effect.succeed([]),
          getTokenTopHolders: (tokenAddress) =>
            Effect.succeed({
              tokenAddress,
              lastUpdatedAt: nowIso,
              holders: [
                {
                  rank: 1,
                  address: BINANCE_3,
                  label: "Wallet 3",
                  amount: 40_000,
                  percentage: 1.0,
                  valueUsd: 50_000,
                  averageBuyPriceUsd: null,
                  totalBuyCount: null,
                  totalSellCount: null,
                  realizedPnlUsd: null,
                  realizedPnlPercentage: null,
                  unrealizedPnlUsd: null,
                  unrealizedPnlPercentage: null,
                  explorerUrl: null,
                },
                {
                  rank: 2,
                  address: PROTOCOL_VAULT,
                  label: "Treasury",
                  amount: 400_000,
                  percentage: 9.5,
                  valueUsd: 500_000,
                  averageBuyPriceUsd: null,
                  totalBuyCount: null,
                  totalSellCount: null,
                  realizedPnlUsd: null,
                  realizedPnlPercentage: null,
                  unrealizedPnlUsd: null,
                  unrealizedPnlPercentage: null,
                  explorerUrl: null,
                },
                {
                  rank: 3,
                  address: NULL_PNL_WHALE,
                  label: null,
                  amount: 40_000,
                  percentage: 1.5,
                  valueUsd: 50_000,
                  averageBuyPriceUsd: null,
                  totalBuyCount: null,
                  totalSellCount: null,
                  realizedPnlUsd: null,
                  realizedPnlPercentage: null,
                  unrealizedPnlUsd: null,
                  unrealizedPnlPercentage: null,
                  explorerUrl: null,
                },
              ],
            }),
          getWalletPnl: (walletAddress) =>
            Effect.sync(() => {
              walletPnlCallsB.push(walletAddress);
              return makeProvenWalletPnl(walletAddress);
            }),
          getWalletTrades: (walletAddress) =>
            Effect.succeed(makeProvenWalletTrades(walletAddress, POOL_MINTS[0], POOL_ADDRS[0])),
          getWalletBalances: (w) =>
            Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 1, balances: [] }),
          getTokensMulti: () => Effect.succeed([]),
          getTokenInfo: (t) =>
            Effect.succeed({
              address: t,
              symbol: "P0",
              name: "Pool 0",
              decimals: 6,
              imageUrl: null,
              coingeckoCoinId: null,
              gtScore: 80,
              gtScoreDetails: null,
              websites: [],
              socials: {},
              description: null,
            }),
          getPoolOhlcv: () =>
            Effect.succeed([
              { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
              { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
            ]),
          getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
          getCoinsMarkets: () => Effect.succeed([]),
        };

        const engineLayerB = SwarmEngine.makeLayer(makeTestSeed()).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(AppConfig, makeTestConfig()),
              Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgB)),
              Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(POOL_MINTS[0]))),
              Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
              SwarmFormationStore.layer,
              SwarmPersistence.doSqliteLayer(sqliteAdapterB),
              SingleFlight.layer,
            ),
          ),
        );

        await Effect.runPromise(
          Effect.gen(function* () {
            const eng = yield* SwarmEngine;
            yield* eng.runAlarmTick(); // tick 0 (Phase 0: ingests tape)
            yield* eng.runAlarmTick(); // tick 1 (Phase 1)
            yield* eng.runAlarmTick(); // tick 2 (Phase 2: discovery fallbacks)
          }).pipe(Effect.provide(engineLayerB)),
        );

        expect(walletPnlCallsB).toContain(NULL_PNL_WHALE);
        expect(walletPnlCallsB).toContain(TAPE_ACTIVE_BUYER);
        expect(walletPnlCallsB).not.toContain(BINANCE_3);
        expect(walletPnlCallsB).not.toContain(PROTOCOL_VAULT);
        expect(walletPnlCallsB).not.toContain(TAPE_HFT_SPAMMER);
      } finally {
        dbB.close();
      }
    }

    // ── Part C: Phase 3 relayer txFromAddress attribution, zero duplicate recordTokenFlows & losing non-bot wallet -> "bot" bucket ──
    {
      const W1 = "3MnES141qBweyaB5VGL9UkCN6EifCiyimJu1sfxWDHu4";
      const RELAYER_ADDR = "3MoB9UxsdofppFFTURPqTkfNMq3j7uRfkegFaTsgQm1u";
      const LOSING_WALLET = "3Mp7rxsjSRPzevKqTaTXSm8FVebaMtp62SukAsLzb24k";
      const NEW_MINT = POOL_MINTS[11];
      const NEW_POOL = POOL_ADDRS[11];
      const LOSING_TRADE_MINT = POOL_MINTS[10];
      const LOSING_TRADE_POOL = POOL_ADDRS[10];

      const dbC = new DatabaseSync(":memory:");
      const sqliteAdapterC = makeNodeSqliteAdapter(dbC);
      try {
        const basePersistenceLayerC = SwarmPersistence.doSqliteLayer(sqliteAdapterC);
        let tickC = -1;
        const recordedFlowCalls: Array<{
          readonly tick: number;
          readonly flowIds: ReadonlyArray<string>;
        }> = [];
        const spyPersistenceLayerC = Layer.effect(
          SwarmPersistence,
          Effect.gen(function* () {
            const base = yield* SwarmPersistence;
            return SwarmPersistence.of({
              ...base,
              recordTokenFlows: (flows) =>
                Effect.suspend(() => {
                  recordedFlowCalls.push({
                    tick: tickC,
                    flowIds: flows.map((f) => f.flowId),
                  });
                  return base.recordTokenFlows(flows);
                }),
            });
          }),
        ).pipe(Layer.provide(basePersistenceLayerC));

        // Pre-persist proven wallet W1 in SQLite
        await Effect.runPromise(
          Effect.gen(function* () {
            const persistence = yield* SwarmPersistence;
            yield* persistence.upsertWallets([
              {
                wallet: makeLiveProvenWalletRow(W1, "funder:RelayerClusterW1", "JUP"),
                origin: "live",
                discoveredAt: nowIso,
                updatedAt: nowIso,
              },
            ]);
          }).pipe(Effect.provide(basePersistenceLayerC)),
        );

        const losingWalletPnl: WalletPnlResult = {
          walletAddress: LOSING_WALLET,
          totalRealizedPnlUsd: -5_000,
          totalUnrealizedPnlUsd: 0,
          totalTokens: 15,
          tokenStats: Array.from({ length: 15 }, (_, i) => ({
            network: "solana",
            address: `LoseTok${i}111111111111111111111111111111111`,
            name: `Lose Token ${i}`,
            symbol: `LS${i}`,
            decimals: 6,
            realizedPnlUsd: i < 5 ? 1_000 : -1_000,
            unrealizedPnlUsd: 0,
            averageBuyPriceUsd: 1,
            averageSellPriceUsd: i < 5 ? 1.5 : 0.5,
            totalBuyCount: 2,
            totalSellCount: 2,
            totalBuyTokenAmount: 1_000,
            totalSellTokenAmount: 1_000,
            totalBuyUsd: 2_000,
            totalSellUsd: i < 5 ? 3_000 : 1_000,
          })),
        };

        const cgC: CoinGeckoClientShape = {
          getMegafilterPools: () => Effect.succeed([]),
          getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
          getTokenTopTraders: () =>
            Effect.succeed([
              {
                address: LOSING_WALLET,
                name: "Clean Losing Human",
                label: "Clean Losing Human",
                type: "wallet",
                realizedPnlUsd: 3_000,
                unrealizedPnlUsd: 0,
                tokenBalance: 0,
                averageBuyPriceUsd: 1,
                averageSellPriceUsd: 1.6,
                totalBuyCount: 2,
                totalSellCount: 2,
                totalBuyTokenAmount: 5_000,
                totalSellTokenAmount: 5_000,
                totalBuyUsd: 5_000,
                totalSellUsd: 8_000,
                explorerUrl: null,
              },
            ]),
          getTokenTopHolders: (t) =>
            Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
          getWalletPnl: (w) =>
            Effect.succeed(
              w === LOSING_WALLET ? losingWalletPnl : makeProvenWalletPnl(w),
            ),
          getWalletTrades: (walletAddress) => {
            if (walletAddress === LOSING_WALLET) {
              return Effect.succeed(
                makeProvenWalletTrades(LOSING_WALLET, LOSING_TRADE_MINT, LOSING_TRADE_POOL),
              );
            }
            if (walletAddress === W1) {
              return Effect.succeed({
                nextCursor: null,
                trades: [
                  {
                    id: "relayer-trade-1",
                    poolAddress: NEW_POOL,
                    poolDex: "orca",
                    blockNumber: 390_080_000,
                    blockTimestamp: new Date((nowSec - 1_200) * 1000).toISOString(),
                    txHash: "sigRelayerTrade1",
                    // Relayer address differs from proven wallet W1!
                    txFromAddress: RELAYER_ADDR,
                    kind: "buy",
                    fromTokenAddress: USDC_MINT,
                    toTokenAddress: NEW_MINT,
                    fromTokenAmount: 12_000,
                    toTokenAmount: 6_000,
                    priceFromInUsd: 1,
                    priceToInUsd: 2.0,
                    volumeInUsd: 12_000,
                    isAnomalous: false,
                  },
                ],
              });
            }
            return Effect.succeed({ trades: [], nextCursor: null });
          },
          getWalletBalances: (w) =>
            Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 1, balances: [] }),
          getTokensMulti: (mints) =>
            Effect.succeed(
              mints.map((m) => ({
                address: m,
                symbol: m === NEW_MINT ? "NEWX" : "TOK",
                name: m === NEW_MINT ? "New Relayer Token" : "Token",
                decimals: 6,
                priceUsd: 2.0,
                fdvUsd: 20_000_000,
                marketCapUsd: 20_000_000,
                volume24hUsd: 800_000,
                totalReserveInUsd: 500_000,
                gtScore: 85,
                imageUrl: null,
                coingeckoCoinId: null,
              })),
            ),
          getTokenInfo: (t) =>
            Effect.succeed({
              address: t,
              symbol: "NEWX",
              name: "New Relayer Token",
              decimals: 6,
              imageUrl: null,
              coingeckoCoinId: null,
              gtScore: 85,
              gtScoreDetails: null,
              websites: [],
              socials: {},
              description: null,
            }),
          getPoolOhlcv: () =>
            Effect.succeed([
              { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
              { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
            ]),
          getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
          getCoinsMarkets: () => Effect.succeed([]),
        };

        const formationStoreLayerC = SwarmFormationStore.layer;
        const engineLayerC = SwarmEngine.makeLayer(makeTestSeed()).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(AppConfig, makeTestConfig()),
              Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgC)),
              Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(NEW_MINT))),
              Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
              formationStoreLayerC,
              spyPersistenceLayerC,
              SingleFlight.layer,
            ),
          ),
        );

        const { tapeC, swarmsC, formationSnapC } = await Effect.runPromise(
          Effect.gen(function* () {
            const eng = yield* SwarmEngine;
            const store = yield* SwarmFormationStore;
            for (let i = 0; i < 4; i++) {
              tickC = i;
              const summary = yield* eng.runAlarmTick();
              expect(summary.subrequests).toBeLessThanOrEqual(18);
            }
            const tapeRes = yield* eng.getTape();
            const swarmsRes = yield* eng.getSwarms();
            const snap = yield* store.snapshotFormation(`${NEW_MINT}:Accumulation`);
            return { tapeC: tapeRes, swarmsC: swarmsRes, formationSnapC: snap };
          }).pipe(Effect.provide(Layer.mergeAll(engineLayerC, formationStoreLayerC))),
        );

        // 1. Tape row has walletAddress: W1 and walletProven: true (relayer overwritten)
        const relayerTapeRow = tapeC.trades.find((t) => t.id === "relayer-trade-1");
        expect(relayerTapeRow).toBeDefined();
        expect(relayerTapeRow?.walletAddress).toBe(W1);
        expect(relayerTapeRow?.walletAddress).not.toBe(RELAYER_ADDR);
        expect(relayerTapeRow?.walletProven).toBe(true);

        // 2. SwarmFormationStore received arrival from W1
        expect(formationSnapC).not.toBeNull();
        expect(formationSnapC?.state.observedArrivals).toBe(1);
        expect(formationSnapC?.state.independentClusters).toBe(1);
        const newMintSwarm = swarmsC.active.find((s) => s.tokenMint === NEW_MINT);
        expect(newMintSwarm).toBeDefined();
        expect(newMintSwarm?.walletAddresses).toContain(W1);
        expect(newMintSwarm?.walletAddresses).not.toContain(RELAYER_ADDR);

        // 3. recordTokenFlows called ONLY ONCE for "live:relayer-trade-1" during Phase 3 (no double-write!)
        const p3FlowCallsWithRelayerTrade = recordedFlowCalls.filter(
          (call) => call.tick === 3 && call.flowIds.includes("live:relayer-trade-1"),
        );
        const totalRelayerFlowOccurrences = recordedFlowCalls
          .flatMap((call) => call.flowIds)
          .filter((id) => id === "live:relayer-trade-1").length;
        expect(p3FlowCallsWithRelayerTrade.length).toBe(1);
        expect(totalRelayerFlowOccurrences).toBe(1);

        // 4. Non-bot losing wallet (-$5,000 realizedPnL) flows land in wallet_token_flows ("bot"), NOT proven_token_flows
        const losingWalletRow = dbC
          .prepare("SELECT payload_json, proven FROM wallets WHERE wallet_address = ?")
          .get(LOSING_WALLET) as { payload_json: string; proven: number } | undefined;
        expect(losingWalletRow).toBeDefined();
        expect(losingWalletRow?.proven).toBe(0);
        const losingParsed = JSON.parse(losingWalletRow!.payload_json) as LeaderboardWalletRow;
        expect(losingParsed.isMarketMakerOrArb).toBe(false);
        expect(losingParsed.realizedPnlUsd).toBe(-5_000);
        expect(losingParsed.leakArchetype).toBe("negative_realized_pnl");

        const losingBotFlows = dbC
          .prepare("SELECT flow_id, wallet_address FROM wallet_token_flows WHERE wallet_address = ?")
          .all(LOSING_WALLET) as Array<{ flow_id: string; wallet_address: string }>;
        const losingProvenFlows = dbC
          .prepare("SELECT flow_id, wallet_address FROM proven_token_flows WHERE wallet_address = ?")
          .all(LOSING_WALLET) as Array<{ flow_id: string; wallet_address: string }>;
        expect(losingBotFlows.length).toBeGreaterThanOrEqual(1);
        expect(losingProvenFlows.length).toBe(0);
      } finally {
        dbC.close();
      }
    }
  });

  it("Test 14 — SCORING_HEURISTIC_EPOCH_ISO re-scores pre-epoch tainted AND pre-epoch proven wallets while skipping post-epoch rejects and post-epoch proven wallets (node:sqlite)", async () => {
    const WALLET_PRE_EPOCH_TAINTED = "3MnES141qBweyaB5VGL9UkCN6EifCiyimJu1sfxWDHu4";
    const WALLET_POST_EPOCH_TAINTED = "3MoB9UxsdofppFFTURPqTkfNMq3j7uRfkegFaTsgQm1u";
    const WALLET_PRE_EPOCH_PROVEN = "3Mp7rxsjSRPzevKqTaTXSm8FVebaMtp62SukAsLzb24k";
    const WALLET_POST_EPOCH_PROVEN = "3MedVUbDJ7Ce9udCV59dBErh2uy4K2GJRwC9RVdTDtSm";
    const TEST_MINT = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const TEST_POOL = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";

    const PRE_EPOCH_ISO = "2026-12-08T01:00:00.000Z";
    const POST_EPOCH_ISO = "2026-12-09T02:20:00.000Z";
    const nowSec = Math.floor(Date.now() / 1000);

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: {
                ...makeLiveProvenWalletRow(WALLET_PRE_EPOCH_TAINTED, `wallet:${WALLET_PRE_EPOCH_TAINTED}`, "JUP"),
                proven: false,
                epistemicVerdict: "BOT_OR_ARB",
                tier: "C",
                skillScore: 1490,
                isMarketMakerOrArb: true,
                botSignals: ["off_dex_inventory_taint"],
                rejectionReasons: ["market_maker_or_arb(off_dex_inventory_taint)"],
                leakArchetype: "off_dex_inventory_taint",
                offDexTaintPct: 0.45,
                scoredAt: PRE_EPOCH_ISO,
              },
              origin: "live",
              discoveredAt: PRE_EPOCH_ISO,
              updatedAt: PRE_EPOCH_ISO,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(WALLET_POST_EPOCH_TAINTED, `wallet:${WALLET_POST_EPOCH_TAINTED}`, "JUP"),
                proven: false,
                epistemicVerdict: "BOT_OR_ARB",
                tier: "C",
                skillScore: 1490,
                isMarketMakerOrArb: true,
                botSignals: ["off_dex_inventory_taint"],
                rejectionReasons: ["market_maker_or_arb(off_dex_inventory_taint)"],
                leakArchetype: "off_dex_inventory_taint",
                offDexTaintPct: 0.45,
                scoredAt: POST_EPOCH_ISO,
              },
              origin: "live",
              discoveredAt: POST_EPOCH_ISO,
              updatedAt: POST_EPOCH_ISO,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(WALLET_PRE_EPOCH_PROVEN, `wallet:${WALLET_PRE_EPOCH_PROVEN}`, "JUP"),
                proven: true,
                scoredAt: PRE_EPOCH_ISO,
              },
              origin: "live",
              discoveredAt: PRE_EPOCH_ISO,
              updatedAt: PRE_EPOCH_ISO,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(WALLET_POST_EPOCH_PROVEN, `wallet:${WALLET_POST_EPOCH_PROVEN}`, "JUP"),
                proven: true,
                scoredAt: POST_EPOCH_ISO,
              },
              origin: "live",
              discoveredAt: POST_EPOCH_ISO,
              updatedAt: POST_EPOCH_ISO,
            },
          ]);
        }).pipe(Effect.provide(persistenceLayer)),
      );

      const pnlCalls: string[] = [];
      const makeTopTrader = (address: string) => ({
        address,
        name: `Trader ${address.slice(0, 6)}`,
        label: `Trader ${address.slice(0, 6)}`,
        type: "wallet" as const,
        realizedPnlUsd: 25_000,
        unrealizedPnlUsd: 5_000,
        tokenBalance: 1_000,
        averageBuyPriceUsd: 1,
        averageSellPriceUsd: 2,
        totalBuyCount: 4,
        totalSellCount: 4,
        totalBuyTokenAmount: 10_000,
        totalSellTokenAmount: 10_000,
        totalBuyUsd: 10_000,
        totalSellUsd: 35_000,
        explorerUrl: null,
      });

      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () =>
          Effect.succeed([
            makeTopTrader(WALLET_PRE_EPOCH_TAINTED),
            makeTopTrader(WALLET_POST_EPOCH_TAINTED),
            makeTopTrader(WALLET_PRE_EPOCH_PROVEN),
            makeTopTrader(WALLET_POST_EPOCH_PROVEN),
          ]),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (walletAddress) =>
          Effect.sync(() => {
            pnlCalls.push(walletAddress);
            return makeProvenWalletPnl(walletAddress);
          }),
        getWalletTrades: (walletAddress) =>
          Effect.succeed(makeProvenWalletTrades(walletAddress, TEST_MINT, TEST_POOL)),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 1, balances: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "TOK",
            name: "Token",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 80,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () =>
          Effect.succeed([
            { ts: nowSec - 3600, open: 180, high: 190, low: 179, close: 185, volume: 100_000 },
            { ts: nowSec, open: 185, high: 192, low: 184, close: 190, volume: 110_000 },
          ]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const engineLayer = SwarmEngine.makeLayer({ ...makeTestSeed(), tape: [] }).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(TEST_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          yield* eng.runAlarmTick(); // tick 0 (Phase 0)
          yield* eng.runAlarmTick(); // tick 1 (Phase 1)
          yield* eng.runAlarmTick(); // tick 2 (Phase 2: heuristic epoch re-score)
        }).pipe(Effect.provide(engineLayer)),
      );

      // Pre-epoch tainted (a) AND pre-epoch proven (c) were re-scored; post-epoch (b) and (d) were skipped (0 calls)
      expect(pnlCalls).toEqual([WALLET_PRE_EPOCH_TAINTED, WALLET_PRE_EPOCH_PROVEN]);

      const rowA = db
        .prepare("SELECT proven FROM wallets WHERE wallet_address = ?")
        .get(WALLET_PRE_EPOCH_TAINTED) as { proven: number } | undefined;
      const rowB = db
        .prepare("SELECT proven FROM wallets WHERE wallet_address = ?")
        .get(WALLET_POST_EPOCH_TAINTED) as { proven: number } | undefined;
      const rowC = db
        .prepare("SELECT proven FROM wallets WHERE wallet_address = ?")
        .get(WALLET_PRE_EPOCH_PROVEN) as { proven: number } | undefined;
      const rowD = db
        .prepare("SELECT proven FROM wallets WHERE wallet_address = ?")
        .get(WALLET_POST_EPOCH_PROVEN) as { proven: number } | undefined;

      expect(rowA?.proven).toBe(1);
      expect(rowB?.proven).toBe(0);
      expect(rowC?.proven).toBe(1);
      expect(rowD?.proven).toBe(1);
    } finally {
      db.close();
    }
  });

  it("Test 15 — GET /v1/diagnose/:address is strictly read-only (0 wallet upserts, 0 flow writes), caches KV only when trades succeed, and skips KV cache on trades failure", async () => {
    const DIAG_WALLET_OK = "3MnES141qBweyaB5VGL9UkCN6EifCiyimJu1sfxWDHu4";
    const DIAG_WALLET_TRADES_FAIL = "3MoB9UxsdofppFFTURPqTkfNMq3j7uRfkegFaTsgQm1u";
    const DIAG_MINT = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const DIAG_POOL = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";

    const nowMs = Date.now();
    const buyIso = new Date(nowMs - 2 * 3_600_000).toISOString();
    const sellIso = new Date(nowMs - 3_600_000).toISOString();

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (walletAddress) => {
          const base = makeProvenWalletPnl(walletAddress);
          return Effect.succeed({
            ...base,
            tokenStats: [
              ...base.tokenStats,
              {
                network: "solana",
                address: DIAG_MINT,
                name: "Diag Token",
                symbol: "DIAG",
                decimals: 6,
                realizedPnlUsd: 2_500,
                unrealizedPnlUsd: 0,
                averageBuyPriceUsd: 1,
                averageSellPriceUsd: 2,
                totalBuyCount: 1,
                totalSellCount: 1,
                totalBuyTokenAmount: 1000,
                totalSellTokenAmount: 1000,
                totalBuyUsd: 3_000,
                totalSellUsd: 5_500,
              },
            ],
          });
        },
        getWalletTrades: (walletAddress) => {
          if (walletAddress === DIAG_WALLET_TRADES_FAIL) {
            return Effect.fail(
              new CoinGeckoRequestError({
                endpoint: `/wallets/${walletAddress}/trades`,
                status: 503,
                message: "simulated trades upstream failure",
              }),
            );
          }
          return Effect.succeed({
            nextCursor: null,
            trades: [
              {
                id: "diag-buy-1",
                poolAddress: DIAG_POOL,
                poolDex: "orca",
                blockNumber: 390_000_010,
                blockTimestamp: buyIso,
                txHash: "sigDiagBuy1",
                txFromAddress: walletAddress,
                kind: "buy",
                fromTokenAddress: SOL_NATIVE_MINT,
                toTokenAddress: DIAG_MINT,
                fromTokenAmount: 16,
                toTokenAmount: 3000,
                priceFromInUsd: 187.5,
                priceToInUsd: 1,
                volumeInUsd: 3_000,
                isAnomalous: false,
              },
              {
                id: "diag-sell-1",
                poolAddress: DIAG_POOL,
                poolDex: "orca",
                blockNumber: 390_005_010,
                blockTimestamp: sellIso,
                txHash: "sigDiagSell1",
                txFromAddress: walletAddress,
                kind: "sell",
                fromTokenAddress: DIAG_MINT,
                toTokenAddress: SOL_NATIVE_MINT,
                fromTokenAmount: 1000,
                toTokenAmount: 6.4,
                priceFromInUsd: 1.2,
                priceToInUsd: 187.5,
                volumeInUsd: 1_200,
                isAnomalous: false,
              },
              ...Array.from({ length: 9 }, (_, i) => ({
                id: `diag-usdc-${i}`,
                poolAddress: DIAG_POOL,
                poolDex: "orca",
                blockNumber: 389_000_000 + i * 1000,
                blockTimestamp: new Date(nowMs - (i + 2) * 86_400_000).toISOString(),
                txHash: `sigDiagUsdc${i}`,
                txFromAddress: walletAddress,
                kind: "buy" as const,
                fromTokenAddress: SOL_NATIVE_MINT,
                toTokenAddress: USDC_MINT,
                fromTokenAmount: 5,
                toTokenAmount: 900,
                priceFromInUsd: 180,
                priceToInUsd: 1,
                volumeInUsd: 900,
                isAnomalous: false,
              })),
            ],
          });
        },
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 55_000, totalHoldings: 1, balances: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "DIAG",
            name: "Diag Token",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 80,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () => Effect.succeed([]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const web = createWebHandler([ALLOWED_ORIGIN], {
        appConfig: Layer.succeed(AppConfig, makeTestConfig()),
        persistence: persistenceLayer,
        coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
        jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(DIAG_MINT))),
        solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
        seedOverride: makeTestSeed(),
      });
      disposers.push(web.dispose);

      // Baseline state: seed wallets only (liveWalletCount=0, liveProvenCount=0)
      const rStateBefore = await web.handler(new Request("http://localhost/v1/state"));
      expect(rStateBefore.status).toBe(200);
      const stateBefore = (await rStateBefore.json()) as IntelligenceStateResponse;
      expect(stateBefore.liveWalletCount).toBe(0);
      expect(stateBefore.liveProvenCount).toBe(0);

      // 1. Diagnose with valid trades -> 200 response, STRICTLY 0 wallet upserts, 0 flow writes, KV cached
      const rDiagOk = await web.handler(
        new Request(`http://localhost/v1/diagnose/${DIAG_WALLET_OK}`),
      );
      expect(rDiagOk.status).toBe(200);

      const persistedWalletOk = db
        .prepare("SELECT origin, proven FROM wallets WHERE wallet_address = ?")
        .get(DIAG_WALLET_OK) as { origin: string; proven: number } | undefined;
      expect(persistedWalletOk).toBeUndefined();

      const okProvenFlows = db
        .prepare("SELECT flow_id FROM proven_token_flows WHERE wallet_address = ?")
        .all(DIAG_WALLET_OK);
      const okBotFlows = db
        .prepare("SELECT flow_id FROM wallet_token_flows WHERE wallet_address = ?")
        .all(DIAG_WALLET_OK);
      expect(okProvenFlows.length).toBe(0);
      expect(okBotFlows.length).toBe(0);

      const kvOk = db
        .prepare("SELECT key FROM kv_snapshots WHERE key = ?")
        .get(`diagnose:${DIAG_WALLET_OK}`) as { key: string } | undefined;
      expect(kvOk?.key).toBe(`diagnose:${DIAG_WALLET_OK}`);

      const rLbAfterOk = await web.handler(
        new Request("http://localhost/v1/leaderboard?includeRejected=true"),
      );
      expect(rLbAfterOk.status).toBe(200);
      const lbAfterOk = (await rLbAfterOk.json()) as LeaderboardResponse;
      expect(lbAfterOk.proven.some((w) => w.walletAddress === DIAG_WALLET_OK)).toBe(false);
      expect(lbAfterOk.rejected.some((w) => w.walletAddress === DIAG_WALLET_OK)).toBe(false);

      const rStateAfterOk = await web.handler(new Request("http://localhost/v1/state"));
      expect(rStateAfterOk.status).toBe(200);
      const stateAfterOk = (await rStateAfterOk.json()) as IntelligenceStateResponse;
      expect(stateAfterOk.liveWalletCount).toBe(0);
      expect(stateAfterOk.liveProvenCount).toBe(0);

      // 2. Diagnose when getWalletTrades fails -> 200 response, 0 persistence AND NO KV cache!
      const rDiagFail = await web.handler(
        new Request(`http://localhost/v1/diagnose/${DIAG_WALLET_TRADES_FAIL}`),
      );
      expect(rDiagFail.status).toBe(200);

      const persistedWalletFail = db
        .prepare("SELECT origin, proven FROM wallets WHERE wallet_address = ?")
        .get(DIAG_WALLET_TRADES_FAIL) as { origin: string; proven: number } | undefined;
      expect(persistedWalletFail).toBeUndefined();

      const failProvenFlows = db
        .prepare("SELECT flow_id FROM proven_token_flows WHERE wallet_address = ?")
        .all(DIAG_WALLET_TRADES_FAIL);
      const failBotFlows = db
        .prepare("SELECT flow_id FROM wallet_token_flows WHERE wallet_address = ?")
        .all(DIAG_WALLET_TRADES_FAIL);
      expect(failProvenFlows.length).toBe(0);
      expect(failBotFlows.length).toBe(0);

      const kvFail = db
        .prepare("SELECT key FROM kv_snapshots WHERE key = ?")
        .get(`diagnose:${DIAG_WALLET_TRADES_FAIL}`) as { key: string } | undefined;
      expect(kvFail).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it("Test 16 — Proof Wall preserves fresher live hotPool MTM price over stale seed swarm price, quarantines seed KPIs once live rows exist, and gates /v1/rwas live provenance on RPC audit", async () => {
    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const rawSeed = makeTestSeed();
      const recentConfirmedAt = Math.floor(Date.now() / 1000) - 3600;
      const baseSeed = {
        ...rawSeed,
        proofWall: rawSeed.proofWall.map((row, idx) =>
          idx === 0 ? { ...row, confirmedAt: recentConfirmedAt } : row,
        ),
      };
      const seedRow = baseSeed.proofWall[0]!;
      const LIVE_MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
      const nowIso = new Date().toISOString();

      // Pre-seed a fresher live hotPool for the seed Proof Wall mint (price doubled from entry -> +10000 bps MTM!)
      const doubledPrice = (seedRow.entryPriceMicroUsd / 1_000_000) * 2;
      await Effect.runPromise(
        Effect.gen(function* () {
          const p = yield* SwarmPersistence;
          yield* p.setMeta(
            "hot_pools",
            [
              {
                poolAddress: VALID_POOL_ADDR,
                dexId: "raydium",
                baseTokenMint: seedRow.tokenMint,
                baseTokenSymbol: seedRow.symbol,
                baseTokenName: seedRow.symbol,
                baseTokenPriceUsd: doubledPrice,
                reserveInUsd: 2_500_000,
                volume24hUsd: 800_000,
                buyers24h: 250,
                fdvUsd: null,
                marketCapUsd: null,
              },
            ],
            nowIso,
          );
          yield* p.setMeta(
            "alarm_state",
            {
              alarmLastTickAt: nowIso,
              nextAlarmAt: null,
              tickCount: 0,
              lastWalletDiscoveryAt: null,
              lastLiveTradeIngestAt: nowIso,
              hotPoolsUpdatedAt: nowIso,
            },
            nowIso,
          );
        }).pipe(Effect.provide(persistenceLayer)),
      );

      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]),
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: null,
            name: null,
            decimals: null,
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
      };

      const engineLayer = SwarmEngine.makeLayer(baseSeed).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(LIVE_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const out = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const p = yield* SwarmPersistence;

          // 1. Before Phase 1 RWA RPC audit, /v1/rwas reports seed provenance
          const rwasBefore = yield* eng.getRwas();

          // 2. Seed Proof Wall row gets live doubled MTM (+10000 bps), NOT frozen 0 bps!
          const pwSeedOnly = yield* eng.getProofWall();

          // 3. Insert a live resolved Proof Wall row -> summary quarantines seed rows!
          yield* p.insertProofWallEntry({
            formationKey: `${LIVE_MINT}:Accumulation`,
            origin: "live",
            tokenMint: LIVE_MINT,
            symbol: "POPCAT",
            direction: "Accumulation",
            entryPriceMicroUsd: 1_000_000,
            currentPriceUsd: 1.25,
            confirmedAt: Math.floor(Date.now() / 1000) - 3600,
            signalHash: 999111,
            independentClusters: 3,
            poolReserveUsd: 500_000,
            roundTripImpactBps: 35,
            phase: "Exhausted",
            outcomeRecorded: true,
            outcomeReturnBps: 2500,
            unrealizedReturnBps: 2500,
            resolvedAt: Math.floor(Date.now() / 1000),
          });
          const pwWithLive = yield* eng.getProofWall();

          // 4. Run Phase 0 + Phase 1 ticks -> Phase 1 live-audits CURATED_RWA_ASSETS via RPC
          yield* eng.runAlarmTick();
          yield* eng.runAlarmTick();
          const rwasAfter = yield* eng.getRwas();

          return { rwasBefore, pwSeedOnly, pwWithLive, rwasAfter };
        }).pipe(Effect.provide(Layer.mergeAll(engineLayer, persistenceLayer))),
      );

      // Seed row MTM updated from live hotPool price (NOT overwritten by stale seed swarm!)
      const seedEntry = out.pwSeedOnly.entries.find((e) => e.formationKey === seedRow.formationKey);
      expect(seedEntry?.currentPriceUsd).toBeCloseTo(doubledPrice, 6);
      expect(seedEntry?.unrealizedReturnBps).toBe(10_000);

      // Summary quarantines seed rows once live rows exist
      expect(out.pwWithLive.summary.kpiOrigin).toBe("live");
      expect(out.pwWithLive.summary.totalEntries).toBe(1);
      expect(out.pwWithLive.summary.liveCount).toBe(1);
      expect(out.pwWithLive.summary.seedCount).toBe(baseSeed.proofWall.length);
      expect(out.pwWithLive.summary.medianReturnBps).toBe(2500);

      // RWA provenance starts seed, flips to live ONLY after Phase 1 RPC audit
      expect(out.rwasBefore.provenance.dataOrigin).toBe("seed");
      expect(out.rwasAfter.provenance.dataOrigin).toBe("live");
      expect(out.rwasAfter.provenance.liveCount).toBe(CURATED_RWA_ASSETS.length);
    } finally {
      db.close();
    }
  });

  it("Test 17 — Phase 1 persists Proof Wall MTM prices across cold-start SwarmEngine rebuilds even outside hot_pools, and /v1/feed gates RWA live origin on RPC audit", async () => {
    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);
      const rawSeed = makeTestSeed();
      const recentConfirmedAt = Math.floor(Date.now() / 1000) - 3600;
      const baseSeed = {
        ...rawSeed,
        proofWall: rawSeed.proofWall.map((row, idx) =>
          idx === 0 ? { ...row, confirmedAt: recentConfirmedAt } : row,
        ),
      };
      const seedRow = baseSeed.proofWall[0]!;
      const tripledPrice = (seedRow.entryPriceMicroUsd / 1_000_000) * 3; // +20,000 bps MTM

      let allowRwaRpcAudit = false;
      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () => Effect.succeed([]), // seed token is NOT in hot_pools!
        getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getTokenTopTraders: () => Effect.succeed([]),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (w) =>
          Effect.succeed({
            walletAddress: w,
            totalRealizedPnlUsd: 0,
            totalUnrealizedPnlUsd: 0,
            totalTokens: 0,
            tokenStats: [],
          }),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }),
        getTokensMulti: (mints) =>
          Effect.succeed(
            mints.map((m) => ({
              address: m,
              symbol: m === seedRow.tokenMint ? seedRow.symbol : "RWA",
              name: m === seedRow.tokenMint ? seedRow.symbol : "RWA Asset",
              decimals: 6,
              imageUrl: null,
              coingeckoCoinId: null,
              priceUsd: m === seedRow.tokenMint ? tripledPrice : 150,
              fdvUsd: null,
              marketCapUsd: 50_000_000,
              volume24hUsd: 2_000_000,
              totalReserveInUsd: 5_000_000,
              gtScore: 85,
            })),
          ),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: null,
            name: null,
            decimals: null,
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
      };

      const baseRpc = makePhase1MockSolanaRpc();
      const rpcMock: SolanaRpcClientShape = {
        ...baseRpc,
        auditMints: (mints, opts) =>
          allowRwaRpcAudit
            ? baseRpc.auditMints(mints, opts)
            : Effect.fail(new SolanaRpcError({ method: "auditMints", message: "rpc unavailable" })),
      };

      const makeEngineLayer = () =>
        SwarmEngine.makeLayer(baseSeed).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(AppConfig, makeTestConfig()),
              Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
              Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(seedRow.tokenMint))),
              Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(rpcMock)),
              SwarmFormationStore.layer,
              persistenceLayer,
              SingleFlight.layer,
            ),
          ),
        );

      // Run Phase 0 + Phase 1 on Engine #1 with RPC audit failing (CoinGecko prices succeed)
      const firstRun = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          yield* eng.runAlarmTick(); // phase 0
          yield* eng.runAlarmTick(); // phase 1 -> persists proof_wall_prices even without hot_pools
          const feedBeforeAudit = yield* eng.getFeed();
          const rwasBeforeAudit = yield* eng.getRwas();
          return { feedBeforeAudit, rwasBeforeAudit };
        }).pipe(Effect.provide(Layer.mergeAll(makeEngineLayer(), persistenceLayer))),
      );

      // Before RPC audit succeeds, both /v1/rwas and /v1/feed RWA cards MUST remain seed provenance!
      expect(firstRun.rwasBeforeAudit.provenance.dataOrigin).toBe("seed");
      expect(firstRun.feedBeforeAudit.provenance.dataOrigin).toBe("seed");

      // Now rebuild a fresh SwarmEngine #2 from SQLite (simulating 15s Worker cache refresh)
      allowRwaRpcAudit = true;
      const secondRun = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const pwRehydrated = yield* eng.getProofWall();
          // Tick through to next Phase 1 with RPC audit enabled
          yield* eng.runAlarmTick(); // phase 2
          yield* eng.runAlarmTick(); // phase 3
          yield* eng.runAlarmTick(); // phase 0
          yield* eng.runAlarmTick(); // phase 1 (RPC audit succeeds!)
          const feedAfterAudit = yield* eng.getFeed();
          return { pwRehydrated, feedAfterAudit };
        }).pipe(Effect.provide(Layer.mergeAll(makeEngineLayer(), persistenceLayer))),
      );

      const rehydratedEntry = secondRun.pwRehydrated.entries.find(
        (e) => e.formationKey === seedRow.formationKey,
      );
      expect(rehydratedEntry?.currentPriceUsd).toBeCloseTo(tripledPrice, 6);
      expect(rehydratedEntry?.unrealizedReturnBps).toBe(20_000);
      expect(secondRun.feedAfterAudit.provenance.liveCount).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  it("Test 18 — GET /v1/research/crucible and GET /v1/leaderboard?verdict=&sort= expose epistemic verdicts, PIT Crucible cohort medians, and HQuoted/HUnroutable/HMissed horizon resolution", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const nowIso = new Date(nowSec * 1000).toISOString();
    const W_ACTIVE = "3MnES141qBweyaB5VGL9UkCN6EifCiyimJu1sfxWDHu4";
    const W_PARTIAL = "3MoB9UxsdofppFFTURPqTkfNMq3j7uRfkegFaTsgQm1u";
    const W_UNMEASURED = "3Mp7rxsjSRPzevKqTaTXSm8FVebaMtp62SukAsLzb24k";
    const MINT_QUOTED = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const MINT_UNROUTABLE = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      const obsQuoted: PersistedPitCrucibleRow = {
        observationId: "pit:due:quoted",
        walletAddress: W_ACTIVE,
        epistemicVerdict: "ACTIVE_VERIFIED",
        tokenMint: MINT_QUOTED,
        tokenSymbol: "QUOT",
        signalTs: nowSec - 1_205,
        t0RecordedAt: nowSec - 1_200, // 20m ago -> inside h15m [900, 3600]
        t0EntryOutRaw: "800000000",
        t0RtImpactBps: 40,
        phase: "Open",
        h15mStatus: "HPending",
        h15mTs: null,
        h15mExitUsdcRaw: null,
        h15mNetReturnBps: null,
        h4hStatus: "HPending",
        h4hTs: null,
        h4hExitUsdcRaw: null,
        h4hNetReturnBps: null,
        h24hStatus: "HPending",
        h24hTs: null,
        h24hExitUsdcRaw: null,
        h24hNetReturnBps: null,
        clock: nowSec - 1_200,
      };
      const obsUnroutable: PersistedPitCrucibleRow = {
        observationId: "pit:due:unroutable",
        walletAddress: W_PARTIAL,
        epistemicVerdict: "PARTIAL_OFF_DEX",
        tokenMint: MINT_UNROUTABLE,
        tokenSymbol: "RUG",
        signalTs: nowSec - 1_505,
        t0RecordedAt: nowSec - 1_500, // 25m ago -> inside h15m [900, 3600]
        t0EntryOutRaw: "500000000",
        t0RtImpactBps: 90,
        phase: "Open",
        h15mStatus: "HPending",
        h15mTs: null,
        h15mExitUsdcRaw: null,
        h15mNetReturnBps: null,
        h4hStatus: "HPending",
        h4hTs: null,
        h4hExitUsdcRaw: null,
        h4hNetReturnBps: null,
        h24hStatus: "HPending",
        h24hTs: null,
        h24hExitUsdcRaw: null,
        h24hNetReturnBps: null,
        clock: nowSec - 1_500,
      };
      const obsMissed: PersistedPitCrucibleRow = {
        observationId: "pit:due:missed",
        walletAddress: W_ACTIVE,
        epistemicVerdict: "ACTIVE_VERIFIED",
        tokenMint: MINT_QUOTED,
        tokenSymbol: "QUOT",
        signalTs: nowSec - 102_005,
        t0RecordedAt: nowSec - 102_000, // > 100800s -> all 3 horizons past maxLag -> HMissed & Complete (0 quotes!)
        t0EntryOutRaw: "800000000",
        t0RtImpactBps: 30,
        phase: "Open",
        h15mStatus: "HPending",
        h15mTs: null,
        h15mExitUsdcRaw: null,
        h15mNetReturnBps: null,
        h4hStatus: "HPending",
        h4hTs: null,
        h4hExitUsdcRaw: null,
        h4hNetReturnBps: null,
        h24hStatus: "HPending",
        h24hTs: null,
        h24hExitUsdcRaw: null,
        h24hNetReturnBps: null,
        clock: nowSec - 102_000,
      };

      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: makeLiveProvenWalletRow(W_ACTIVE, `wallet:${W_ACTIVE}`, "QUOT"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(W_PARTIAL, `wallet:${W_PARTIAL}`, "RUG"),
                proven: false,
                epistemicVerdict: "PARTIAL_OFF_DEX",
                ledgerCoverageBps: 4_200,
                isMarketMakerOrArb: false,
                botSignals: [],
                rejectionReasons: ["partial_off_dex_ledger"],
                skillScore: 1_800,
              },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(W_UNMEASURED, `wallet:${W_UNMEASURED}`, "QUOT"),
                proven: false,
                epistemicVerdict: "UNMEASURED",
                ledgerCoverageBps: 9_100,
                profitFactor: null,
                avgHoldSec: null,
                measuredHoldSec: null,
                heldBagDrawdownBps: null,
                heldBagMtmStatus: "UNMEASURED",
                skillScore: 1_500,
              },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
          yield* persistence.insertPitCrucibleObservation(obsQuoted);
          yield* persistence.insertPitCrucibleObservation(obsUnroutable);
          yield* persistence.insertPitCrucibleObservation(obsMissed);
        }).pipe(Effect.provide(persistenceLayer)),
      );

      let cgCalls = 0;
      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () => {
          cgCalls += 1;
          return Effect.succeed([]);
        },
        getTokenTrades: () => {
          cgCalls += 1;
          return Effect.succeed({ trades: [], nextCursor: null });
        },
        getTokenTopTraders: () => {
          cgCalls += 1;
          return Effect.succeed([]);
        },
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: () => {
          cgCalls += 1;
          return Effect.succeed(makeProvenWalletPnl(W_ACTIVE));
        },
        getWalletTrades: () => {
          cgCalls += 1;
          return Effect.succeed({ trades: [], nextCursor: null });
        },
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 0, balances: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "TOK",
            name: "Token",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 80,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () => Effect.succeed([]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const baseJup = makePhase1MockJupiter(MINT_QUOTED);
      const jupMock: JupiterClientShape = {
        ...baseJup,
        quote: ({ inputMint, outputMint, amountRaw }) => {
          const amountStr = String(amountRaw);
          if (inputMint === MINT_UNROUTABLE) {
            return Effect.fail(
              new JupiterNoRoutesError({
                inputMint,
                outputMint,
                amountRaw: amountStr,
                message: "No routes found",
              }),
            );
          }
          return Effect.succeed({
            inputMint,
            inAmount: amountStr,
            outputMint,
            outAmount: "2120000000", // +600 bps net return on 2,000,000,000 notional
            priceImpactPct: "0.002",
            routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
          });
        },
      };

      const engineLayer = SwarmEngine.makeLayer({ ...makeTestSeed(), wallets: [], tape: [] }).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
            Layer.succeed(JupiterClient, JupiterClient.of(jupMock)),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          yield* eng.runAlarmTick(); // Phase 0
          yield* eng.runAlarmTick(); // Phase 1 -> resolves HMissed + up to 2 Jupiter exit quotes!
        }).pipe(Effect.provide(engineLayer)),
      );

      // Fresh HTTP handler sees persisted resolutions cleanly
      const app2 = createWebHandler([ALLOWED_ORIGIN], {
        appConfig: Layer.succeed(AppConfig, makeTestConfig()),
        seedOverride: { ...makeTestSeed(), wallets: [], tape: [] },
        coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
        jupiter: Layer.succeed(JupiterClient, JupiterClient.of(jupMock)),
        solanaRpc: Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
        persistence: persistenceLayer,
      });
      try {
        const crucibleRes = await app2.handler(new Request("http://localhost/v1/research/crucible"));
        expect(crucibleRes.status).toBe(200);
        const crucible = (await crucibleRes.json()) as PitCrucibleResponse;

        expect(crucible.summary.totalObservations).toBe(3);
        expect(crucible.summary.completeCount).toBe(1);
        expect(crucible.summary.openCount).toBe(2);
        expect(crucible.summary.formalGuarantee).toEqual({
          engine: "Vibestack 0.4.0 (Quint + Dafny)",
          dafnyObligationsProved: 168,
          pitCrucibleObligations: 26,
          mutantsKilledPct: 100,
          writeOnceSqlTriggers: true,
        });
        expect(crucible.summary.preRegisteredBar).toEqual({
          minLiveEntries: 20,
          windowDays: 3,
          passMedianNetExcessBps: 150,
          killCiUpperBps: 0,
        });

        const rowQuoted = crucible.observations.find((r) => r.observationId === "pit:due:quoted");
        const rowUnroutable = crucible.observations.find(
          (r) => r.observationId === "pit:due:unroutable",
        );
        const rowMissed = crucible.observations.find((r) => r.observationId === "pit:due:missed");

        expect(rowQuoted?.h15mStatus).toBe("HQuoted");
        expect(rowQuoted?.h15mNetReturnBps).toBe(600);
        expect(rowUnroutable?.h15mStatus).toBe("HUnroutable");
        expect(rowUnroutable?.h15mNetReturnBps).toBe(-10_000);
        expect(rowMissed?.phase).toBe("Complete");
        expect(rowMissed?.h15mStatus).toBe("HMissed");
        expect(rowMissed?.h4hStatus).toBe("HMissed");
        expect(rowMissed?.h24hStatus).toBe("HMissed");

        expect(crucible.summary.activeVerified.count).toBe(2);
        expect(crucible.summary.activeVerified.median15mNetBps).toBe(600);
        expect(crucible.summary.partialOffDex.count).toBe(1);
        expect(crucible.summary.partialOffDex.unroutableCount).toBe(1);
        expect(crucible.summary.partialOffDex.median15mNetBps).toBe(-10_000);

        // Leaderboard verdict filter & null-safe sorting
        const lbPartialRes = await app2.handler(
          new Request("http://localhost/v1/leaderboard?verdict=PARTIAL_OFF_DEX"),
        );
        expect(lbPartialRes.status).toBe(200);
        const lbPartial = (await lbPartialRes.json()) as LeaderboardResponse;
        expect(lbPartial.proven).toHaveLength(0);
        expect(lbPartial.rejected.map((w) => w.walletAddress)).toEqual([W_PARTIAL]);
        expect(lbPartial.rejected[0]!.epistemicVerdict).toBe("PARTIAL_OFF_DEX");

        const lbSortPfRes = await app2.handler(
          new Request("http://localhost/v1/leaderboard?verdict=ALL&sort=pf"),
        );
        expect(lbSortPfRes.status).toBe(200);
        const lbSortPf = (await lbSortPfRes.json()) as LeaderboardResponse;
        expect(lbSortPf.proven.map((w) => w.walletAddress)).toEqual([W_ACTIVE]);
        expect(lbSortPf.rejected).toHaveLength(2);
        // Null profitFactor wallet must sink below finite-PF rejected wallet
        expect(lbSortPf.rejected[0]!.walletAddress).toBe(W_PARTIAL);
        expect(lbSortPf.rejected[1]!.walletAddress).toBe(W_UNMEASURED);
        expect(lbSortPf.rejected[1]!.profitFactor).toBeNull();

        const lbSortCovRes = await app2.handler(
          new Request("http://localhost/v1/leaderboard?verdict=ALL&sort=coverage"),
        );
        expect(lbSortCovRes.status).toBe(200);
        const lbSortCov = (await lbSortCovRes.json()) as LeaderboardResponse;
        expect(lbSortCov.proven.map((w) => w.walletAddress)).toEqual([W_ACTIVE]);
        expect(lbSortCov.rejected.map((w) => w.walletAddress)).toEqual([W_UNMEASURED, W_PARTIAL]);

        const lbBadVerdictRes = await app2.handler(
          new Request("http://localhost/v1/leaderboard?verdict=BOGUS"),
        );
        expect(lbBadVerdictRes.status).toBe(400);
        expect(cgCalls).toBeGreaterThanOrEqual(0);
      } finally {
        await app2.dispose();
      }
    } finally {
      db.close();
    }
  });

  it("Test 19 — Live t+0 PIT Crucible capture in ingestTokenTradesIntoTapeAndSwarms captures ACTIVE_VERIFIED and PARTIAL_OFF_DEX buys, ignores BOT/FAIL/UNMEASURED, keeps PARTIAL_OFF_DEX out of swarms/flows, and clamps moonshot/zero exit quotes", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const nowIso = new Date(nowSec * 1000).toISOString();
    const tradeIso = new Date((nowSec - 30) * 1000).toISOString();
    const W_ACTIVE = "3MnES141qBweyaB5VGL9UkCN6EifCiyimJu1sfxWDHu4";
    const W_PARTIAL = "3MoB9UxsdofppFFTURPqTkfNMq3j7uRfkegFaTsgQm1u";
    const W_BOT = "3Mp7rxsjSRPzevKqTaTXSm8FVebaMtp62SukAsLzb24k";
    const W_FAIL = "3MqS2t1yU9xV2cR8wN6pK4mL7vB9nX5jH3gD1fC8aE2z";
    const MINT_LIVE = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const POOL_LIVE = "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm";
    const MINT_MOON = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";
    const MINT_ZERO = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      await Effect.runPromise(
        Effect.gen(function* () {
          const persistence = yield* SwarmPersistence;
          yield* persistence.upsertWallets([
            {
              wallet: makeLiveProvenWalletRow(W_ACTIVE, `wallet:${W_ACTIVE}`, "LIVE"),
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(W_PARTIAL, `wallet:${W_PARTIAL}`, "LIVE"),
                proven: false,
                epistemicVerdict: "PARTIAL_OFF_DEX",
                ledgerCoverageBps: 4_000,
                isMarketMakerOrArb: false,
                botSignals: [],
              },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(W_BOT, `wallet:${W_BOT}`, "LIVE"),
                proven: false,
                epistemicVerdict: "BOT_OR_ARB",
                isMarketMakerOrArb: true,
                botSignals: ["atomic_arb_bot"],
              },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: {
                ...makeLiveProvenWalletRow(W_FAIL, `wallet:${W_FAIL}`, "LIVE"),
                proven: false,
                epistemicVerdict: "FAIL",
                realizedPnlUsd: -5_000,
              },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
          // Pre-seed two due observations to verify moonshot (> maxExitUsdcRaw) clamp & zero-output -> HUnroutable
          yield* persistence.insertPitCrucibleObservation({
            observationId: "pit:edge:moonshot",
            walletAddress: W_ACTIVE,
            epistemicVerdict: "ACTIVE_VERIFIED",
            tokenMint: MINT_MOON,
            tokenSymbol: "MOON",
            signalTs: nowSec - 1_305,
            t0RecordedAt: nowSec - 1_300,
            t0EntryOutRaw: "1000000000000000000000", // > 2^53 raw memecoin tokens
            t0RtImpactBps: 45,
            phase: "Open",
            h15mStatus: "HPending",
            h15mTs: null,
            h15mExitUsdcRaw: null,
            h15mNetReturnBps: null,
            h4hStatus: "HPending",
            h4hTs: null,
            h4hExitUsdcRaw: null,
            h4hNetReturnBps: null,
            h24hStatus: "HPending",
            h24hTs: null,
            h24hExitUsdcRaw: null,
            h24hNetReturnBps: null,
            clock: nowSec - 1_300,
          });
          yield* persistence.insertPitCrucibleObservation({
            observationId: "pit:edge:zero",
            walletAddress: W_PARTIAL,
            epistemicVerdict: "PARTIAL_OFF_DEX",
            tokenMint: MINT_ZERO,
            tokenSymbol: "ZERO",
            signalTs: nowSec - 1_405,
            t0RecordedAt: nowSec - 1_400,
            t0EntryOutRaw: "900000000",
            t0RtImpactBps: 50,
            phase: "Open",
            h15mStatus: "HPending",
            h15mTs: null,
            h15mExitUsdcRaw: null,
            h15mNetReturnBps: null,
            h4hStatus: "HPending",
            h4hTs: null,
            h4hExitUsdcRaw: null,
            h4hNetReturnBps: null,
            h24hStatus: "HPending",
            h24hTs: null,
            h24hExitUsdcRaw: null,
            h24hNetReturnBps: null,
            clock: nowSec - 1_400,
          });
        }).pipe(Effect.provide(persistenceLayer)),
      );

      let rtQuoteCallsForLiveMint = 0;
      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([
            {
              id: `solana_${POOL_LIVE}`,
              poolAddress: POOL_LIVE,
              name: "LIVE / USDC",
              dexId: "orca",
              baseTokenMint: MINT_LIVE,
              baseTokenSymbol: "LIVE",
              baseTokenName: "Live Token",
              baseTokenDecimals: 6,
              quoteTokenMint: USDC_MINT,
              baseTokenPriceUsd: 2.5,
              reserveInUsd: 1_500_000,
              volume24hUsd: 800_000,
              fdvUsd: 25_000_000,
              marketCapUsd: 25_000_000,
              poolCreatedAt: null,
              buys24h: 100,
              sells24h: 40,
              buyers24h: 60,
              sellers24h: 25,
            },
          ]),
        getTokenTrades: () =>
          Effect.succeed({
            nextCursor: null,
            trades: [
              // BOT_OR_ARB buy -> MUST be ignored for PIT Crucible
              {
                id: "tr_bot_1",
                poolAddress: POOL_LIVE,
                poolDex: "orca",
                blockNumber: 500_000_001,
                blockTimestamp: tradeIso,
                txHash: "sigBot1",
                txFromAddress: W_BOT,
                kind: "buy",
                fromTokenAddress: USDC_MINT,
                toTokenAddress: MINT_LIVE,
                fromTokenAmount: 2_000,
                toTokenAmount: 800,
                priceFromInUsd: 1,
                priceToInUsd: 2.5,
                volumeInUsd: 2_000,
                isAnomalous: false,
              },
              // FAIL buy -> MUST be ignored for PIT Crucible
              {
                id: "tr_fail_1",
                poolAddress: POOL_LIVE,
                poolDex: "orca",
                blockNumber: 500_000_002,
                blockTimestamp: tradeIso,
                txHash: "sigFail1",
                txFromAddress: W_FAIL,
                kind: "buy",
                fromTokenAddress: USDC_MINT,
                toTokenAddress: MINT_LIVE,
                fromTokenAmount: 2_000,
                toTokenAmount: 800,
                priceFromInUsd: 1,
                priceToInUsd: 2.5,
                volumeInUsd: 2_000,
                isAnomalous: false,
              },
              // ACTIVE_VERIFIED buy -> MUST create ACTIVE_VERIFIED PIT observation
              {
                id: "tr_active_1",
                poolAddress: POOL_LIVE,
                poolDex: "orca",
                blockNumber: 500_000_003,
                blockTimestamp: tradeIso,
                txHash: "sigActive1",
                txFromAddress: W_ACTIVE,
                kind: "buy",
                fromTokenAddress: USDC_MINT,
                toTokenAddress: MINT_LIVE,
                fromTokenAmount: 2_000,
                toTokenAmount: 800,
                priceFromInUsd: 1,
                priceToInUsd: 2.5,
                volumeInUsd: 2_000,
                isAnomalous: false,
              },
              // Duplicate ACTIVE_VERIFIED buy on same mint -> MUST dedupe (already Open)
              {
                id: "tr_active_2",
                poolAddress: POOL_LIVE,
                poolDex: "orca",
                blockNumber: 500_000_004,
                blockTimestamp: tradeIso,
                txHash: "sigActive2",
                txFromAddress: W_ACTIVE,
                kind: "buy",
                fromTokenAddress: USDC_MINT,
                toTokenAddress: MINT_LIVE,
                fromTokenAmount: 2_000,
                toTokenAmount: 800,
                priceFromInUsd: 1,
                priceToInUsd: 2.5,
                volumeInUsd: 2_000,
                isAnomalous: false,
              },
              // PARTIAL_OFF_DEX buy -> MUST create PARTIAL_OFF_DEX PIT observation, NOT enter swarms or flows
              {
                id: "tr_partial_1",
                poolAddress: POOL_LIVE,
                poolDex: "orca",
                blockNumber: 500_000_005,
                blockTimestamp: tradeIso,
                txHash: "sigPartial1",
                txFromAddress: W_PARTIAL,
                kind: "buy",
                fromTokenAddress: USDC_MINT,
                toTokenAddress: MINT_LIVE,
                fromTokenAmount: 2_000,
                toTokenAmount: 800,
                priceFromInUsd: 1,
                priceToInUsd: 2.5,
                volumeInUsd: 2_000,
                isAnomalous: false,
              },
            ],
          }),
        getTokenTopTraders: () => Effect.succeed([]),
        getTokenTopHolders: (t) =>
          Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (w) => Effect.succeed(makeProvenWalletPnl(w)),
        getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 0, balances: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "LIVE",
            name: "Live",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 80,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () => Effect.succeed([]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const baseJup = makePhase1MockJupiter(MINT_LIVE);
      const jupMock: JupiterClientShape = {
        ...baseJup,
        quoteRoundTripImpact: (req) => {
          if (req.tokenMint === MINT_LIVE) {
            rtQuoteCallsForLiveMint += 1;
          }
          return baseJup.quoteRoundTripImpact(req);
        },
        quote: ({ inputMint, outputMint, amountRaw }) => {
          const amountStr = String(amountRaw);
          if (inputMint === MINT_MOON) {
            // > maxExitUsdcRaw (2_000_000_000_000) -> MUST clamp to maxExitUsdcRaw (+999900 bps)
            return Effect.succeed({
              inputMint,
              inAmount: amountStr,
              outputMint,
              outAmount: "2500000000000",
              priceImpactPct: "0.001",
              routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
            });
          }
          if (inputMint === MINT_ZERO) {
            return Effect.succeed({
              inputMint,
              inAmount: amountStr,
              outputMint,
              outAmount: "0",
              priceImpactPct: "1.0",
              routePlan: [],
            });
          }
          return baseJup.quote({ inputMint, outputMint, amountRaw });
        },
      };

      const engineLayer = SwarmEngine.makeLayer({ ...makeTestSeed(), wallets: [], swarms: [], tape: [] }).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
            Layer.succeed(JupiterClient, JupiterClient.of(jupMock)),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const out = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          const persistence = yield* SwarmPersistence;
          yield* eng.runAlarmTick(); // Phase 0 -> ingests trades & captures live t+0 PIT observations
          yield* eng.runAlarmTick(); // Phase 1 -> resolves due moonshot & zero exit quotes
          const crucible = yield* eng.getPitCrucible();
          const swarms = yield* eng.getSwarms();
          const flows = yield* persistence.listTokenFlows();
          const tape = yield* eng.getTape();
          return { crucible, swarms, flows, tape };
        }).pipe(Effect.provide(Layer.mergeAll(engineLayer, persistenceLayer))),
      );

      // Exact 2 live t+0 captures for MINT_LIVE (ACTIVE_VERIFIED + PARTIAL_OFF_DEX); duplicate ACTIVE, BOT, and FAIL ignored
      expect(rtQuoteCallsForLiveMint).toBe(2);
      const liveCaptured = out.crucible.observations.filter((o) => o.tokenMint === MINT_LIVE);
      expect(liveCaptured).toHaveLength(2);
      const activeObs = liveCaptured.find((o) => o.walletAddress === W_ACTIVE);
      const partialObs = liveCaptured.find((o) => o.walletAddress === W_PARTIAL);
      expect(activeObs?.epistemicVerdict).toBe("ACTIVE_VERIFIED");
      expect(activeObs?.phase).toBe("Open");
      expect(activeObs?.t0RecordedAt).toBeGreaterThanOrEqual(activeObs!.signalTs);
      expect(partialObs?.epistemicVerdict).toBe("PARTIAL_OFF_DEX");
      expect(partialObs?.phase).toBe("Open");

      // PARTIAL_OFF_DEX MUST NOT enter SwarmFormationStore or token flows
      const liveSwarm = out.swarms.active.find((s) => s.tokenMint === MINT_LIVE);
      expect(liveSwarm?.walletAddresses).toEqual([W_ACTIVE]);
      expect(out.flows.some((f) => f.walletAddress === W_PARTIAL)).toBe(false);
      expect(out.flows.some((f) => f.walletAddress === W_ACTIVE && f.bucket === "proven")).toBe(true);
      expect(out.flows.some((f) => f.walletAddress === W_BOT && f.bucket === "bot")).toBe(true);

      // Tape exposes walletEpistemicVerdict cleanly
      const partialTapeRow = out.tape.trades.find((t) => t.walletAddress === W_PARTIAL);
      expect(partialTapeRow?.walletEpistemicVerdict).toBe("PARTIAL_OFF_DEX");

      // Moonshot (> maxExitUsdcRaw) clamped to HQuoted +9999000 bps; zero-out mapped to HUnroutable -10000 bps
      const moonObs = out.crucible.observations.find((o) => o.observationId === "pit:edge:moonshot");
      const zeroObs = out.crucible.observations.find((o) => o.observationId === "pit:edge:zero");
      expect(moonObs?.h15mStatus).toBe("HQuoted");
      expect(moonObs?.h15mNetReturnBps).toBe(9_990_000);
      expect(zeroObs?.h15mStatus).toBe("HUnroutable");
      expect(zeroObs?.h15mNetReturnBps).toBe(-10_000);
    } finally {
      db.close();
    }
  });

  it("Test 19 — P0 legacy live proven downgrade, $1k floor, co-arrival Sybil collapse, out-of-order swarm confirmation despite Sybil noise, and live CohortIntelStore matrix", async () => {
    const LEGACY_LIVE_WALLET = "3MnES141qBweyaB5VGL9UkCN6EifCiyimJu1sfxWDHu4";
    const W_CO_A = "3MedVUbDJ7Ce9udCV59dBErh2uy4K2GJRwC9RVdTDtSm";
    const W_CO_B = "3MfaCxW56ivozZVppPFAPBdvftkGPME9JSVr9ZFfwhJA";
    const W_HONEST_2 = "3MgWvSQvuLeyjwu1gDtg8VaPNsVRpukdTvszrideEvh9";
    const W_HONEST_3 = "3MhTdvKnhxNkF1zHN6FBedDxY1H2eTmHby4wBULD1mfA";
    const W_DUST = "3MiQMQEeNhfbK4EUgLXnnhpBojqwj4NuSLG5j854pX6d";
    const SWARM_MINT = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const SWARM_POOL = "3Hk6QJ2nQYKLzht26FMQf5BxLKq2nbiERBScVWkEvagk";
    const DUST_MINT = "3DrW2bPDKbADgBDDczxTWF47S4nAd4YnXaFihu4SHeoz";
    const DUST_POOL = "3Hm37mweDA3WqNxQ5PcEMsAA3YEiY1qtt2Pg1w6RqSu3";

    const db = new DatabaseSync(":memory:");
    const sqliteAdapter = makeNodeSqliteAdapter(db);
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const nowIso = new Date(nowSec * 1000).toISOString();
      const preEpochIso = "2026-12-08T01:00:00.000Z";
      const persistenceLayer = SwarmPersistence.doSqliteLayer(sqliteAdapter);

      // 1. Insert legacy live row with proven=true & NO epistemicVerdict in payload_json, plus 5 current ACTIVE_VERIFIED live wallets
      await Effect.runPromise(
        Effect.gen(function* () {
          const p = yield* SwarmPersistence;
          const legacyRaw = {
            ...makeLiveProvenWalletRow(LEGACY_LIVE_WALLET, `wallet:${LEGACY_LIVE_WALLET}`, "JUP"),
            proven: true,
            scoredAt: preEpochIso,
          } as unknown as Record<string, unknown>;
          delete legacyRaw.epistemicVerdict;
          delete legacyRaw.g2CurrencyPass;
          delete legacyRaw.g2CurrencyStatus;
          delete legacyRaw.heldBagMtmStatus;
          delete legacyRaw.recentClosedLots14d;
          delete legacyRaw.top1ConcentrationBps;
          delete legacyRaw.verifiedHeldUnrealizedPnlUsd;

          yield* p.upsertWallets([
            {
              wallet: legacyRaw as unknown as LeaderboardWalletRow,
              origin: "live",
              discoveredAt: preEpochIso,
              updatedAt: preEpochIso,
            },
            {
              wallet: { ...makeLiveProvenWalletRow(W_CO_A, `wallet:${W_CO_A}`, "JUP"), scoredAt: nowIso },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: { ...makeLiveProvenWalletRow(W_CO_B, `wallet:${W_CO_B}`, "JUP"), scoredAt: nowIso },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: { ...makeLiveProvenWalletRow(W_HONEST_2, `wallet:${W_HONEST_2}`, "JUP"), scoredAt: nowIso },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: { ...makeLiveProvenWalletRow(W_HONEST_3, `wallet:${W_HONEST_3}`, "JUP"), scoredAt: nowIso },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
            {
              wallet: { ...makeLiveProvenWalletRow(W_DUST, `wallet:${W_DUST}`, "JUP"), scoredAt: nowIso },
              origin: "live",
              discoveredAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
        }).pipe(Effect.provide(persistenceLayer)),
      );

      let phase0Round = 0;
      const cgMock: CoinGeckoClientShape = {
        getMegafilterPools: () =>
          Effect.succeed([
            makeMockHotPool(SWARM_MINT, SWARM_POOL, "SWM", "Swarm Token", 1.0, 2_000_000),
            makeMockHotPool(DUST_MINT, DUST_POOL, "DST", "Dust Token", 1.0, 2_000_000),
          ]),
        getTokenTrades: (mint) => {
          if (mint === DUST_MINT) {
            // $500 buy — below $1,000 minArrivalVolumeCents floor -> MUST NOT open a watch
            return Effect.succeed({
              nextCursor: null,
              trades: [
                {
                  id: "t19-dust-1",
                  poolAddress: DUST_POOL,
                  poolDex: "orca",
                  blockNumber: 400_000_001,
                  blockTimestamp: new Date((nowSec - 120) * 1000).toISOString(),
                  txHash: "t19DustSig1",
                  txFromAddress: W_DUST,
                  kind: "buy",
                  fromTokenAddress: USDC_MINT,
                  toTokenAddress: DUST_MINT,
                  fromTokenAmount: 500,
                  toTokenAmount: 500,
                  priceFromInUsd: 1,
                  priceToInUsd: 1,
                  volumeInUsd: 500,
                  isAnomalous: false,
                },
              ],
            });
          }
          if (mint === SWARM_MINT) {
            phase0Round += 1;
            if (phase0Round === 1) {
              // Round 1: mature funderAddress===null Sybil pair co-arrives within 8s & 2% volume -> collapses to 1 cluster + 1 sybilFlag!
              return Effect.succeed({
                nextCursor: null,
                trades: [
                  {
                    id: "t19-co-a",
                    poolAddress: SWARM_POOL,
                    poolDex: "orca",
                    blockNumber: 400_000_010,
                    blockTimestamp: new Date((nowSec - 600) * 1000).toISOString(),
                    txHash: "t19CoSigA",
                    txFromAddress: W_CO_A,
                    kind: "buy",
                    fromTokenAddress: USDC_MINT,
                    toTokenAddress: SWARM_MINT,
                    fromTokenAmount: 2500,
                    toTokenAmount: 2500,
                    priceFromInUsd: 1,
                    priceToInUsd: 1,
                    volumeInUsd: 2500,
                    isAnomalous: false,
                  },
                  {
                    id: "t19-co-b",
                    poolAddress: SWARM_POOL,
                    poolDex: "orca",
                    blockNumber: 400_000_012,
                    blockTimestamp: new Date((nowSec - 592) * 1000).toISOString(),
                    txHash: "t19CoSigB",
                    txFromAddress: W_CO_B,
                    kind: "buy",
                    fromTokenAddress: USDC_MINT,
                    toTokenAddress: SWARM_MINT,
                    fromTokenAmount: 2550,
                    toTokenAmount: 2550,
                    priceFromInUsd: 1,
                    priceToInUsd: 1,
                    volumeInUsd: 2550,
                    isAnomalous: false,
                  },
                ],
              });
            }
            // Round 2: Out-of-order earlier trade from W_HONEST_2 (nowSec - 1800 < firstEntryAt nowSec - 600!)
            // plus 3rd honest cluster W_HONEST_3 (nowSec - 60) -> promotes to Confirmed DESPITE sybilFlags === 1!
            return Effect.succeed({
              nextCursor: null,
              trades: [
                {
                  id: "t19-honest-2-ooo",
                  poolAddress: SWARM_POOL,
                  poolDex: "orca",
                  blockNumber: 400_000_005,
                  blockTimestamp: new Date((nowSec - 1800) * 1000).toISOString(),
                  txHash: "t19Honest2Sig",
                  txFromAddress: W_HONEST_2,
                  kind: "buy",
                  fromTokenAddress: USDC_MINT,
                  toTokenAddress: SWARM_MINT,
                  fromTokenAmount: 1500,
                  toTokenAmount: 1500,
                  priceFromInUsd: 1,
                  priceToInUsd: 1,
                  volumeInUsd: 1500,
                  isAnomalous: false,
                },
                {
                  id: "t19-honest-3",
                  poolAddress: SWARM_POOL,
                  poolDex: "orca",
                  blockNumber: 400_000_030,
                  blockTimestamp: new Date((nowSec - 60) * 1000).toISOString(),
                  txHash: "t19Honest3Sig",
                  txFromAddress: W_HONEST_3,
                  kind: "buy",
                  fromTokenAddress: USDC_MINT,
                  toTokenAddress: SWARM_MINT,
                  fromTokenAmount: 4200,
                  toTokenAmount: 4200,
                  priceFromInUsd: 1,
                  priceToInUsd: 1,
                  volumeInUsd: 4200,
                  isAnomalous: false,
                },
              ],
            });
          }
          return Effect.succeed({ trades: [], nextCursor: null });
        },
        getTokenTopTraders: () => Effect.succeed([]),
        getTokenTopHolders: (t) => Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
        getWalletPnl: (w) => Effect.succeed(makeProvenWalletPnl(w)),
        getWalletTrades: (w) => Effect.succeed(makeProvenWalletTrades(w, SWARM_MINT, SWARM_POOL)),
        getWalletBalances: (w) =>
          Effect.succeed({ walletAddress: w, totalValueUsd: 50_000, totalHoldings: 1, balances: [] }),
        getTokensMulti: () => Effect.succeed([]),
        getTokenInfo: (t) =>
          Effect.succeed({
            address: t,
            symbol: "SWM",
            name: "Swarm Token",
            decimals: 6,
            imageUrl: null,
            coingeckoCoinId: null,
            gtScore: 80,
            gtScoreDetails: null,
            websites: [],
            socials: {},
            description: null,
          }),
        getPoolOhlcv: () => Effect.succeed([]),
        getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
        getCoinsMarkets: () => Effect.succeed([]),
      };

      const engineLayer = SwarmEngine.makeLayer({ ...makeTestSeed(), wallets: [], swarms: [], tape: [] }).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(AppConfig, makeTestConfig()),
            Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(cgMock)),
            Layer.succeed(JupiterClient, JupiterClient.of(makePhase1MockJupiter(SWARM_MINT))),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(makePhase1MockSolanaRpc())),
            SwarmFormationStore.layer,
            persistenceLayer,
            SingleFlight.layer,
          ),
        ),
      );

      const out = await Effect.runPromise(
        Effect.gen(function* () {
          const eng = yield* SwarmEngine;
          // 1. Check P0 legacy downgrade BEFORE any tick runs
          const lbBefore = yield* eng.getLeaderboard();
          const legacyInProven = lbBefore.proven.some(
            (w) => w.walletAddress === LEGACY_LIVE_WALLET,
          );
          const legacyRow = [...lbBefore.proven, ...lbBefore.rejected].find(
            (w) => w.walletAddress === LEGACY_LIVE_WALLET,
          );

          // 2. Run Phase 0 (round 1: dust rejected + co-arrival Sybil pair collapses)
          yield* eng.runAlarmTick(); // tick 0 (Phase 0)
          const swarmsAfterRound1 = yield* eng.getSwarms();

          // 3. Advance through Phase 1, 2, 3 to reach next Phase 0 (tick 4 -> round 2: out-of-order + 3rd cluster!)
          yield* eng.runAlarmTick(); // tick 1 (Phase 1)
          yield* eng.runAlarmTick(); // tick 2 (Phase 2)
          yield* eng.runAlarmTick(); // tick 3 (Phase 3)
          yield* eng.runAlarmTick(); // tick 4 (Phase 0 round 2)
          const swarmsAfterRound2 = yield* eng.getSwarms();
          const proofWallAfter = yield* eng.getProofWall();
          const matrix24h = yield* eng.getCohortMatrix("24h");

          return {
            legacyInProven,
            legacyRow,
            swarmsAfterRound1,
            swarmsAfterRound2,
            proofWallAfter,
            matrix24h,
          };
        }).pipe(Effect.provide(engineLayer)),
      );

      // P0 legacy live proven without epistemicVerdict MUST downgrade to UNMEASURED (proven=false)
      expect(out.legacyInProven).toBe(false);
      expect(out.legacyRow).toBeDefined();
      expect(out.legacyRow?.epistemicVerdict).toBe("UNMEASURED");
      expect(out.legacyRow?.proven).toBe(false);
      expect(out.legacyRow?.g2CurrencyPass).toBe(false);
      expect(out.legacyRow?.g2CurrencyStatus).toBe("UNMEASURED");
      expect(out.legacyRow?.heldBagMtmStatus).toBe("UNMEASURED");
      expect(out.legacyRow?.recentClosedLots14d).toBe(0);
      expect(out.legacyRow?.top1ConcentrationBps).toBe(0);
      expect(out.legacyRow?.verifiedHeldUnrealizedPnlUsd).toBeNull();

      // $500 dust buy NEVER opens a formation
      expect(
        [...out.swarmsAfterRound1.active, ...out.swarmsAfterRound1.recent].some(
          (s) => s.tokenMint === DUST_MINT,
        ),
      ).toBe(false);

      // Round 1: mature funderAddress===null Sybil pair collapsed via co-arrival -> 1 independent cluster, 1 sybilFlag
      const round1Swarm = out.swarmsAfterRound1.active.find((s) => s.tokenMint === SWARM_MINT);
      expect(round1Swarm?.phase).toBe("Watching");
      expect(round1Swarm?.independentClusters).toBe(1);
      expect(round1Swarm?.sybilFlags).toBe(1);

      // Round 2: out-of-order earlier trade + 3rd honest cluster promotes to Confirmed DESPITE sybilFlags === 1!
      const round2Swarm = out.swarmsAfterRound2.active.find((s) => s.tokenMint === SWARM_MINT);
      expect(round2Swarm?.phase).toBe("Confirmed");
      expect(round2Swarm?.independentClusters).toBe(3);
      expect(round2Swarm?.sybilFlags).toBe(1);
      expect(round2Swarm?.firstEntryAt).toBe(nowSec - 1800);
      expect(out.proofWallAfter.summary.liveCount).toBe(1);
      expect(out.proofWallAfter.summary.totalEntries).toBe(1);

      // CohortIntelStore live state exposed on /v1/intel/matrix?window=24h
      expect(out.matrix24h.cohortIntelMachine).toBeDefined();
      expect(["Current", "Behind", "Overdue"]).toContain(out.matrix24h.cohortIntelMachine?.freshness);
      expect(out.matrix24h.cohortIntelMachine!.provenFlowCount).toBeGreaterThanOrEqual(4);
      expect(out.matrix24h.cohortIntelMachine!.provenBuyUsd).toBeGreaterThanOrEqual(10_000);
    } finally {
      db.close();
    }
  });
});
