import { address, none, some } from "@solana/kit";
import {
  AccountState,
  extension,
  getMintEncoder as getToken2022MintEncoder,
  type ExtensionArgs,
} from "@solana-program/token-2022";
import {
  computeBlockingToken2022Flags,
  maxRoundTripImpactBps,
  minReserveCents,
  TOKEN_2022_FLAG_MINT_AUTHORITY,
  TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY,
  TOKEN_2022_FLAG_UNKNOWN_EXTENSION,
} from "@solaswarm/swarm-machine";
import { Effect, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebHandler } from "../src/app.ts";
import { AppConfig, DEFAULT_ALARM_INTERVAL_MS, type AppConfigShape } from "../src/config.ts";
import {
  CANONICAL_SETTLEMENT_ALLOWLIST_MINTS,
  CURATED_RWA_ALLOWLIST_MINTS,
  CURATED_RWA_ASSETS,
  evaluateCopyGuard,
  type CopyGuardAuditResponse,
  type CopyGuardSimulateResponse,
  type HealthResponse,
  type PortfolioResponse,
} from "../src/domain/index.ts";
import { makeSharedRateLimiter, RateLimiter } from "../src/rate-limit.ts";
import { CoinGeckoClient, type CoinGeckoClientShape } from "../src/services/coingecko.ts";
import {
  JupiterClient,
  JupiterNoRoutesError,
  JupiterRequestError,
  SOL_NATIVE_MINT,
  USDC_MINT,
  type JupiterBuildSwapParams,
  type JupiterClientShape,
  type JupiterQuoteParams,
  type JupiterQuoteResponse,
} from "../src/services/jupiter.ts";
import {
  decodeMintAccountBytes,
  parseTokenAccountsByOwnerEntries,
  SolanaRpcClient,
  SolanaRpcError,
  SPL_TOKEN_PROGRAM_ADDRESS,
  SYSTEM_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  type MintAudit,
  type SimulateSwapParams,
} from "../src/services/solana-rpc.ts";

const VALID_MINT_CLEAN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SECURITIZE_FROZEN_MINT = "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";
const NVDAX_CURATED_MINT = CURATED_RWA_ASSETS[0]!.mint;
const TEST_WALLET = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const FEE_ATA_USDC = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const FEE_ATA_SOL = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9";
const SAMPLE_SWAP_TX_B64 = Buffer.from("copyguard-mock-swap-tx").toString("base64");

function makeAudit(overrides: Partial<MintAudit>): MintAudit {
  const base = {
    mint: VALID_MINT_CLEAN,
    tokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
    tokenProgramLabel: "SPL" as const,
    decimals: 6,
    supplyRaw: "1000000000000",
    isInitialized: true,
    mintAuthority: null,
    freezeAuthority: null,
    extensionKinds: [] as ReadonlyArray<string>,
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
    unknownExtensionDiscriminants: [] as ReadonlyArray<number>,
    curatedRwaAllowlisted: false,
    canonicalSettlementAllowlisted: false,
    ...overrides,
  };

  const blockingToken2022Flags =
    overrides.blockingToken2022Flags ??
    computeBlockingToken2022Flags({
      defaultAccountStateFrozen: base.defaultAccountStateFrozen,
      paused: base.paused,
      pausable: base.pausable,
      nonTransferable: base.nonTransferable,
      transferHookProgramId: base.transferHookProgramId,
      transferFeeBps: base.transferFeeBps,
      maxTransferFeeBps: base.maxTransferFeeBps,
      permanentDelegate: base.permanentDelegate,
      freezeAuthority: base.freezeAuthority,
      mintAuthority: base.mintAuthority,
      curatedRwaAllowlisted: base.curatedRwaAllowlisted,
      canonicalSettlementAllowlisted: base.canonicalSettlementAllowlisted,
      unknownExtensionDiscriminants: base.unknownExtensionDiscriminants,
      transferFeeConfigAuthority: base.transferFeeConfigAuthority,
      mintCloseAuthority: base.mintCloseAuthority,
      confidentialMintBurn: base.confidentialMintBurn,
      permissionedBurn: base.permissionedBurn,
    });

  return {
    ...base,
    blockingToken2022Flags,
  };
}

describe("CopyGuard Safety Engine & Error Sanitization", () => {
  const disposers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (disposers.length > 0) {
      const dispose = disposers.pop();
      if (dispose) await dispose();
    }
  });

  it("marks Securitize frozen mint, permissionless permanentDelegate/pausable, >250 bps impact, and <$50k reserve as BLOCKED", () => {
    // 1. Securitize frozen (DefaultAccountState = Frozen)
    const frozenAudit = makeAudit({
      mint: SECURITIZE_FROZEN_MINT,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      tokenProgramLabel: "Token-2022",
      extensionKinds: ["DefaultAccountState"],
      defaultAccountStateFrozen: true,
      curatedRwaAllowlisted: false,
    });
    const frozenAssessment = evaluateCopyGuard({
      mintAudit: frozenAudit,
      symbol: "NVDA",
      poolReserveUsd: 500_000,
      roundTripImpactBps: 40,
    });
    expect(frozenAssessment.verdict).toBe("BLOCKED");
    expect(frozenAssessment.blockingToken2022Flags).toBeGreaterThan(0);
    expect(frozenAssessment.reasons.some((r) => r.toLowerCase().includes("frozen"))).toBe(true);

    // 2. Permissionless Token-2022 permanentDelegate (NOT curated RWA allowlisted)
    const permDelAudit = makeAudit({
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      tokenProgramLabel: "Token-2022",
      extensionKinds: ["PermanentDelegate"],
      permanentDelegate: "RugDelegate11111111111111111111111111111111",
      curatedRwaAllowlisted: false,
    });
    const permDelAssessment = evaluateCopyGuard({
      mintAudit: permDelAudit,
      poolReserveUsd: 500_000,
      roundTripImpactBps: 30,
    });
    expect(permDelAssessment.verdict).toBe("BLOCKED");
    expect(permDelAssessment.blockingToken2022Flags).toBeGreaterThan(0);

    // 3. Permissionless Token-2022 pausable (NOT curated RWA allowlisted)
    const pausableAudit = makeAudit({
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      tokenProgramLabel: "Token-2022",
      extensionKinds: ["PausableConfig"],
      pausable: true,
      paused: false,
      curatedRwaAllowlisted: false,
    });
    const pausableAssessment = evaluateCopyGuard({
      mintAudit: pausableAudit,
      poolReserveUsd: 500_000,
      roundTripImpactBps: 30,
    });
    expect(pausableAssessment.verdict).toBe("BLOCKED");
    expect(pausableAssessment.blockingToken2022Flags).toBeGreaterThan(0);

    // 4. Excessive round-trip impact (> 250 bps)
    const highImpactAssessment = evaluateCopyGuard({
      mintAudit: makeAudit({}),
      poolReserveUsd: 500_000,
      roundTripImpactBps: 310,
      tradeSizeUsd: 2000,
    });
    expect(highImpactAssessment.verdict).toBe("BLOCKED");
    expect(highImpactAssessment.reasons.some((r) => r.includes("310 bps"))).toBe(true);

    // 5. Pool reserve below $50k floor
    const thinReserveAssessment = evaluateCopyGuard({
      mintAudit: makeAudit({}),
      poolReserveUsd: 25_000,
      roundTripImpactBps: 50,
    });
    expect(thinReserveAssessment.verdict).toBe("BLOCKED");
    expect(thinReserveAssessment.reasons.some((r) => r.includes("50,000"))).toBe(true);
  });

  it("marks curated RWA with issuer restrictions and 150 bps impact as CAUTION", () => {
    // 1. Curated RWA allowlisted with PermanentDelegate + Pausable + ScaledUiAmountConfig
    const rwaAudit = makeAudit({
      mint: NVDAX_CURATED_MINT,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      tokenProgramLabel: "Token-2022",
      extensionKinds: ["PermanentDelegate", "PausableConfig", "ScaledUiAmountConfig"],
      permanentDelegate: "XStocksDelegate1111111111111111111111111111",
      pausable: true,
      paused: false,
      scaledUiMultiplier: 1,
      curatedRwaAllowlisted: true,
    });
    expect(rwaAudit.blockingToken2022Flags).toBe(0);

    const rwaAssessment = evaluateCopyGuard({
      mintAudit: rwaAudit,
      symbol: "NVDAx",
      poolReserveUsd: 2_500_000,
      roundTripImpactBps: 45,
      routeDexes: ["Orca"],
      tradeSizeUsd: 2000,
    });
    expect(rwaAssessment.verdict).toBe("CAUTION");
    expect(rwaAssessment.issuerRestrictions.length).toBeGreaterThanOrEqual(3);

    // 2. Clean SPL with 150 bps impact (> 120 bps safe, <= 250 bps cap)
    const elevatedImpactAssessment = evaluateCopyGuard({
      mintAudit: makeAudit({}),
      symbol: "JUP",
      poolReserveUsd: 500_000,
      roundTripImpactBps: 150,
      tradeSizeUsd: 5000,
    });
    expect(elevatedImpactAssessment.verdict).toBe("CAUTION");
    expect(elevatedImpactAssessment.reasons.some((r) => r.includes("150 bps"))).toBe(true);
  });

  it("marks clean SPL mint with sufficient liquidity and low impact as SAFE", () => {
    const cleanAudit = makeAudit({});
    const assessment = evaluateCopyGuard({
      mintAudit: cleanAudit,
      symbol: "JUP",
      poolReserveUsd: 4_200_000,
      roundTripImpactBps: 28,
      routeDexes: ["Orca", "Raydium"],
      gtScore: 91,
      top10HolderPct: 24,
      tradeSizeUsd: 1000,
    });
    expect(assessment.verdict).toBe("SAFE");
    expect(assessment.blockingToken2022Flags).toBe(0);
    expect(assessment.issuerRestrictions).toEqual([]);
  });

  it("enforces exact swarm-machine threshold parity (maxRoundTripImpactBps and minReserveCents)", () => {
    const minReserveUsd = minReserveCents / 100;
    const atCapImpact = evaluateCopyGuard({
      mintAudit: makeAudit({}),
      poolReserveUsd: minReserveUsd,
      roundTripImpactBps: maxRoundTripImpactBps,
    });
    expect(atCapImpact.verdict).toBe("CAUTION");

    const overCapImpact = evaluateCopyGuard({
      mintAudit: makeAudit({}),
      poolReserveUsd: minReserveUsd,
      roundTripImpactBps: maxRoundTripImpactBps + 1,
    });
    expect(overCapImpact.verdict).toBe("BLOCKED");

    const belowMinReserve = evaluateCopyGuard({
      mintAudit: makeAudit({}),
      poolReserveUsd: minReserveUsd - 1,
      roundTripImpactBps: 50,
    });
    expect(belowMinReserve.verdict).toBe("BLOCKED");
  });

  it("never leaks API keys, stack traces, or SQL details in CopyGuard HTTP error responses", async () => {
    const SECRET_KEY = "CG-SUPER-SECRET-DO-NOT-LEAK-9876543210";

    const leakingRpcLayer = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 1_000_000_000n, sol: 1 }),
        getWalletTokenAccounts: () => Effect.succeed([]),
        auditMints: () =>
          Effect.fail(
            new SolanaRpcError({
              method: "auditMints",
              message: `RPC upstream error x-cg-pro-api-key=${SECRET_KEY} SQLITE_ERROR at /home/quant/secret.ts:10:2`,
            }),
          ),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () => Effect.succeed({ valid: false, owner: null }),
        findFirstSolFunder: () =>
          Effect.fail(
            new SolanaRpcError({
              method: "findFirstSolFunder",
              message: `Upstream failure ${SECRET_KEY}`,
            }),
          ),
        simulateSwapTransaction: () =>
          Effect.fail(
            new SolanaRpcError({
              method: "simulateSwapTransaction",
              message: `Upstream failure ${SECRET_KEY}`,
            }),
          ),
      }),
    );

    const leakingJupiterLayer = Layer.succeed(
      JupiterClient,
      JupiterClient.of({
        quote: () =>
          Effect.fail(
            new JupiterRequestError({
              endpoint: "/swap/v1/quote",
              message: `Upstream failed with ${SECRET_KEY}`,
            }),
          ),
        buildSwap: () =>
          Effect.fail(
            new JupiterRequestError({
              endpoint: "/swap/v1/swap",
              message: `Upstream failed with ${SECRET_KEY}`,
            }),
          ),
        quoteRoundTripImpact: () =>
          Effect.fail(
            new JupiterRequestError({
              endpoint: "/swap/v1/quote",
              message: `Upstream failed with ${SECRET_KEY}`,
            }),
          ),
      }),
    );

    const noopCg: CoinGeckoClientShape = {
      getMegafilterPools: () => Effect.succeed([]),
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
      getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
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

    const configLayer = Layer.succeed(AppConfig, {
      host: "127.0.0.1",
      port: 8787,
      corsOrigin: "http://localhost:3000",
      corsOrigins: ["http://localhost:3000"],
      coingeckoApiKey: Redacted.make(SECRET_KEY),
      solanaRpcUrl: "https://api.mainnet-beta.solana.com",
      jupiterApiBaseUrl: "https://lite-api.jup.ag",
      jupiterApiKey: undefined,
      jupiterMinSpacingMs: 0,
      dailyCoingeckoCreditBudget: 1000,
      dailyDiagnoseCreditBudget: 100,
      alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
    });

    const web = createWebHandler(["http://localhost:3000"], {
      appConfig: configLayer,
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(noopCg)),
      jupiter: leakingJupiterLayer,
      solanaRpc: leakingRpcLayer,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
    });
    disposers.push(web.dispose);

    const res = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          amountUsd: 1000,
        }),
      }),
    );

    expect(res.status).toBe(502);
    const bodyText = await res.text();
    expect(bodyText).not.toContain(SECRET_KEY);
    expect(bodyText).not.toContain("SQLITE_ERROR");
    expect(bodyText).not.toContain("/home/quant");
    expect(bodyText).not.toContain("x-cg-pro-api-key");
  });

  it("JupiterClient attaches platformFeeBps on /quote and feeAccount on /swap when configured, and omits both when unset or 0", async () => {
    const capturedRequests: Array<{ readonly url: string; readonly method: string; readonly body: unknown }> = [];

    const fakeHttpClient = HttpClient.make((req) =>
      Effect.gen(function* () {
        let parsedBody: unknown = null;
        if (req.body._tag === "Uint8Array") {
          parsedBody = JSON.parse(new TextDecoder().decode(req.body.body));
        }
        capturedRequests.push({
          url: req.url,
          method: req.method,
          body: parsedBody,
        });

        if (req.url.includes("/swap/v1/quote")) {
          const parsedUrl = new URL(req.url);
          const feeParam = parsedUrl.searchParams.get("platformFeeBps");
          const outAmount = feeParam ? "797200000" : "800000000";
          return HttpClientResponse.fromWeb(
            req,
            new Response(
              JSON.stringify({
                inputMint: parsedUrl.searchParams.get("inputMint") ?? USDC_MINT,
                inAmount: parsedUrl.searchParams.get("amount") ?? "1000000000",
                outputMint: parsedUrl.searchParams.get("outputMint") ?? VALID_MINT_CLEAN,
                outAmount,
                priceImpactPct: "0.001",
                routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
          );
        }

        return HttpClientResponse.fromWeb(
          req,
          new Response(
            JSON.stringify({
              swapTransaction: SAMPLE_SWAP_TX_B64,
              lastValidBlockHeight: 390_001_234,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }),
    );

    const configLayer = Layer.succeed(AppConfig, {
      host: "127.0.0.1",
      port: 8787,
      corsOrigin: "http://localhost:3000",
      corsOrigins: ["http://localhost:3000"],
      coingeckoApiKey: undefined,
      solanaRpcUrl: "https://api.mainnet-beta.solana.com",
      jupiterApiBaseUrl: "https://lite-api.jup.ag",
      jupiterApiKey: undefined,
      jupiterMinSpacingMs: 0,
      dailyCoingeckoCreditBudget: 1000,
      dailyDiagnoseCreditBudget: 100,
      alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
    });

    const jupiterLayer = JupiterClient.layerFromHttpClient.pipe(
      Layer.provide(Layer.mergeAll(configLayer, Layer.succeed(HttpClient.HttpClient, fakeHttpClient))),
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const jup = yield* JupiterClient;

        // 1. Quote with platformFeeBps = 0 -> omits platformFeeBps
        const qZero = yield* jup.quote({
          inputMint: USDC_MINT,
          outputMint: VALID_MINT_CLEAN,
          amountRaw: "1000000000",
          slippageBps: 100,
          platformFeeBps: 0,
        });
        expect(qZero.outAmount).toBe("800000000");

        // 2. Quote with platformFeeBps = 35 -> separate cache key & appends platformFeeBps=35
        const qFee = yield* jup.quote({
          inputMint: USDC_MINT,
          outputMint: VALID_MINT_CLEAN,
          amountRaw: "1000000000",
          slippageBps: 100,
          platformFeeBps: 35,
        });
        expect(qFee.outAmount).toBe("797200000");

        // 3. buildSwap with valid feeAccount -> includes feeAccount
        yield* jup.buildSwap({
          quoteResponse: qFee,
          userPublicKey: TEST_WALLET,
          feeAccount: ` ${FEE_ATA_USDC} `,
        });

        // 4. buildSwap with unset feeAccount -> omits feeAccount
        yield* jup.buildSwap({
          quoteResponse: qZero,
          userPublicKey: TEST_WALLET,
        });

        // 5. buildSwap with invalid feeAccount -> omits feeAccount
        yield* jup.buildSwap({
          quoteResponse: qZero,
          userPublicKey: TEST_WALLET,
          feeAccount: "not-a-valid-solana-address",
        });
      }).pipe(Effect.provide(jupiterLayer)),
    );

    expect(capturedRequests).toHaveLength(5);
    expect(capturedRequests[0]!.url).not.toContain("platformFeeBps=");
    expect(capturedRequests[1]!.url).toContain("platformFeeBps=35");
    expect((capturedRequests[2]!.body as Record<string, unknown>).feeAccount).toBe(FEE_ATA_USDC);
    expect("feeAccount" in (capturedRequests[3]!.body as Record<string, unknown>)).toBe(false);
    expect("feeAccount" in (capturedRequests[4]!.body as Record<string, unknown>)).toBe(false);
  });

  it("POST /v1/copyguard/simulate supports buy & sell sides, settlement-matched fees, fail-closed 0 bps when ATA missing, and refuses BLOCKED mints", async () => {
    const quoteCalls: Array<JupiterQuoteParams> = [];
    const buildSwapCalls: Array<JupiterBuildSwapParams> = [];
    const simTxCalls: Array<SimulateSwapParams> = [];

    const makeMockJupiter = (): JupiterClientShape => ({
      quote: (params) => {
        quoteCalls.push(params);
        return Effect.succeed({
          inputMint: params.inputMint,
          inAmount: String(params.amountRaw),
          outputMint: params.outputMint,
          outAmount: params.inputMint === VALID_MINT_CLEAN ? "500000000" : "797200000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        });
      },
      buildSwap: (params) => {
        buildSwapCalls.push(params);
        return Effect.succeed({
          swapTransaction: SAMPLE_SWAP_TX_B64,
          lastValidBlockHeight: 390_005_000,
        });
      },
      quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd, inputMint, inputAmountRaw }) => {
        const settleMint = inputMint ?? USDC_MINT;
        const inRaw = inputAmountRaw !== undefined ? String(inputAmountRaw) : "1000000000";
        const buyQuote: JupiterQuoteResponse = {
          inputMint: settleMint,
          inAmount: inRaw,
          outputMint: tokenMint,
          outAmount: "800000000",
          priceImpactPct: "0.0012",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        };
        const sellQuote: JupiterQuoteResponse = {
          inputMint: tokenMint,
          inAmount: "800000000",
          outputMint: settleMint,
          outAmount: "996000000",
          priceImpactPct: "0.0014",
          routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
        };
        return Effect.succeed({
          tokenMint,
          inputMint: settleMint,
          inputAmountRaw: inRaw,
          usdcAmountUsd,
          entryOutAmountRaw: "800000000",
          exitUsdcAmountRaw: "996000000",
          roundTripImpactBps: 40,
          buyPriceImpactPct: 0.12,
          sellPriceImpactPct: 0.14,
          routeDexes: ["Orca", "Raydium"],
          buyQuote,
          sellQuote,
        });
      },
    });

    const rpcLayer = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 5_000_000_000n, sol: 5 }),
        getWalletTokenAccounts: () => Effect.succeed([]),
        auditMints: (mints) =>
          Effect.succeed(
            new Map(
              mints.map((m) =>
                m === SECURITIZE_FROZEN_MINT
                  ? [
                      m,
                      makeAudit({
                        mint: SECURITIZE_FROZEN_MINT,
                        tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                        tokenProgramLabel: "Token-2022",
                        extensionKinds: ["DefaultAccountState"],
                        defaultAccountStateFrozen: true,
                      }),
                    ]
                  : [m, makeAudit({ mint: m })],
              ),
            ),
          ),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () =>
          Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w,
            funderAddress: null,
            rootFunderAddress: null,
            hopChain: [],
            fundingSignature: null,
            fundingBlockTime: null,
            fundingLamports: null,
            historyTruncated: true,
            signaturesScanned: 0,
            method: "none",
          }),
        simulateSwapTransaction: (params) => {
          simTxCalls.push(params);
          return Effect.succeed({
            destAta: "DestAta1111111111111111111111111111111111111",
            destTokenProgram: params.outputTokenProgram,
            err: null,
            unitsConsumed: 115_000,
            postTokenBalancesReturned: true,
            destAtaDeltaRaw: 500_000_000n,
            logsPreview: ["Program log: Instruction: Route"],
          });
        },
      }),
    );

    const makeWebWithConfig = (cfgOverrides: Partial<AppConfigShape>) => {
      const cfgLayer = Layer.succeed(AppConfig, {
        host: "127.0.0.1",
        port: 8787,
        corsOrigin: "http://localhost:3000",
        corsOrigins: ["http://localhost:3000"],
        coingeckoApiKey: undefined,
        solanaRpcUrl: "https://api.mainnet-beta.solana.com",
        jupiterApiBaseUrl: "https://lite-api.jup.ag",
        jupiterApiKey: undefined,
        jupiterMinSpacingMs: 0,
        dailyCoingeckoCreditBudget: 1000,
        dailyDiagnoseCreditBudget: 100,
        alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
        ...cfgOverrides,
      });
      const web = createWebHandler(["http://localhost:3000"], {
        appConfig: cfgLayer,
        jupiter: Layer.succeed(JupiterClient, JupiterClient.of(makeMockJupiter())),
        solanaRpc: rpcLayer,
        rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      });
      disposers.push(web.dispose);
      return web;
    };

    // A) Active 35 bps fee with both USDC and SOL ATAs configured
    const webBothAtas = makeWebWithConfig({
      swapPlatformFeeBps: 35,
      swapFeeAccountUsdc: FEE_ATA_USDC,
      swapFeeAccountSol: FEE_ATA_SOL,
    });

    // A1. Buy with USDC -> uses swapFeeAccountUsdc & platformFeeBps=35
    const rBuyUsdc = await webBothAtas.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: USDC_MINT,
          amountUsd: 1000,
          side: "buy",
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rBuyUsdc.status).toBe(200);
    const buyUsdcBody = (await rBuyUsdc.json()) as CopyGuardSimulateResponse;
    expect(buyUsdcBody.side).toBe("buy");
    expect(buyUsdcBody.executionFee).toEqual({
      platformFeeBps: 35,
      standardFeeBps: 35,
      competitorBenchmarkBps: 100,
      estimatedFeeUsd: 3.5,
      estimatedSavingsVs100BpsUsd: 6.5,
      feeMint: USDC_MINT,
      feeAccountConfigured: true,
      mode: "active_fee",
    });
    expect(buyUsdcBody.simulation).not.toBeNull();
    expect(quoteCalls[0]).toMatchObject({
      inputMint: USDC_MINT,
      outputMint: VALID_MINT_CLEAN,
      platformFeeBps: 35,
      bypassCache: true,
    });
    expect(buildSwapCalls[0]!.feeAccount).toBe(FEE_ATA_USDC);
    expect(simTxCalls[0]!.outputMint).toBe(VALID_MINT_CLEAN);

    // A2. Sell to SOL with explicit tokenAmountRaw -> uses swapFeeAccountSol & sells tokenMint -> SOL
    const rSellSol = await webBothAtas.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: SOL_NATIVE_MINT,
          amountUsd: 1000,
          side: "sell",
          tokenAmountRaw: "420000000",
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rSellSol.status).toBe(200);
    const sellSolBody = (await rSellSol.json()) as CopyGuardSimulateResponse;
    expect(sellSolBody.side).toBe("sell");
    expect(sellSolBody.executionFee.platformFeeBps).toBe(35);
    expect(sellSolBody.executionFee.feeMint).toBe(SOL_NATIVE_MINT);
    expect(sellSolBody.executionFee.feeAccountConfigured).toBe(true);
    expect(sellSolBody.executionFee.mode).toBe("active_fee");
    expect(quoteCalls[1]).toMatchObject({
      inputMint: VALID_MINT_CLEAN,
      outputMint: SOL_NATIVE_MINT,
      amountRaw: "420000000",
      platformFeeBps: 35,
      bypassCache: true,
    });
    expect(buildSwapCalls[1]!.feeAccount).toBe(FEE_ATA_SOL);
    expect(simTxCalls[1]!.outputMint).toBe(SOL_NATIVE_MINT);
    expect(simTxCalls[1]!.outputTokenProgram).toBe(SPL_TOKEN_PROGRAM_ADDRESS);

    // A3. BLOCKED mint -> strictly refuses swap build and simulation
    const buildCountBeforeBlocked = buildSwapCalls.length;
    const simCountBeforeBlocked = simTxCalls.length;
    const rBlocked = await webBothAtas.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: SECURITIZE_FROZEN_MINT,
          inputMint: USDC_MINT,
          amountUsd: 1000,
          side: "buy",
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rBlocked.status).toBe(200);
    const blockedBody = (await rBlocked.json()) as CopyGuardSimulateResponse;
    expect(blockedBody.copyGuard.verdict).toBe("BLOCKED");
    expect(blockedBody.simulation).toBeNull();
    expect(buildSwapCalls.length).toBe(buildCountBeforeBlocked);
    expect(simTxCalls.length).toBe(simCountBeforeBlocked);

    // A4. Invalid side and tokenAmountRaw rejected with 400
    const rBadSide = await webBothAtas.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          amountUsd: 1000,
          side: "short",
        }),
      }),
    );
    expect(rBadSide.status).toBe(400);

    const rBadAmt = await webBothAtas.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          amountUsd: 1000,
          side: "sell",
          tokenAmountRaw: "0",
        }),
      }),
    );
    expect(rBadAmt.status).toBe(400);

    // B) Fail-closed to 0 bps when settlement ATA is missing (only USDC ATA configured, requesting SOL)
    const webOnlyUsdcAta = makeWebWithConfig({
      swapPlatformFeeBps: 35,
      swapFeeAccountUsdc: FEE_ATA_USDC,
      swapFeeAccountSol: undefined,
    });

    const quoteCallsBeforeFailClosed = quoteCalls.length;
    const rSolMissingAta = await webOnlyUsdcAta.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: SOL_NATIVE_MINT,
          amountUsd: 1000,
          side: "buy",
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rSolMissingAta.status).toBe(200);
    const solMissingAtaBody = (await rSolMissingAta.json()) as CopyGuardSimulateResponse;
    expect(solMissingAtaBody.executionFee).toEqual({
      platformFeeBps: 0,
      standardFeeBps: 35,
      competitorBenchmarkBps: 100,
      estimatedFeeUsd: 0,
      estimatedSavingsVs100BpsUsd: 6.5,
      feeMint: null,
      feeAccountConfigured: false,
      mode: "hackathon_preview_0bps",
    });
    expect(solMissingAtaBody.simulation).not.toBeNull();
    // Should reuse rtQuote.buyQuote (no extra fee quote call) and omit feeAccount
    expect(quoteCalls.length).toBe(quoteCallsBeforeFailClosed);
    expect(buildSwapCalls[buildSwapCalls.length - 1]!.feeAccount).toBeUndefined();
  });

  it("POST /v1/copyguard/audit enforces zero CoinGecko calls, classifies PASS_SAFE / BLOCK_FROZEN_DEFAULT / BLOCK_NO_ROUTE, and GET /v1/copyguard/schema returns valid agent schema", async () => {
    let coingeckoCalls = 0;
    const failOnCoinGecko = () => {
      coingeckoCalls += 1;
      throw new Error("CoinGecko MUST NEVER be called by /v1/copyguard/audit");
    };

    const strictZeroCg: CoinGeckoClientShape = {
      getMegafilterPools: () => Effect.sync(failOnCoinGecko),
      getTokenTopTraders: () => Effect.sync(failOnCoinGecko),
      getWalletPnl: () => Effect.sync(failOnCoinGecko),
      getWalletTrades: () => Effect.sync(failOnCoinGecko),
      getWalletBalances: () => Effect.sync(failOnCoinGecko),
      getTokenTrades: () => Effect.sync(failOnCoinGecko),
      getTokenTopHolders: () => Effect.sync(failOnCoinGecko),
      getTokensMulti: () => Effect.sync(failOnCoinGecko),
      getTokenInfo: () => Effect.sync(failOnCoinGecko),
      getPoolOhlcv: () => Effect.sync(failOnCoinGecko),
      getWalletTransfers: () => Effect.sync(failOnCoinGecko),
      getCoinsMarkets: () => Effect.sync(failOnCoinGecko),
    };

    const UNROUTABLE_CLEAN_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

    const mockJupiter: JupiterClientShape = {
      quote: () =>
        Effect.fail(
          new JupiterRequestError({
            endpoint: "/swap/v1/quote",
            message: "Not used directly in audit",
          }),
        ),
      buildSwap: () =>
        Effect.fail(
          new JupiterRequestError({
            endpoint: "/swap/v1/swap",
            message: "Not used in audit",
          }),
        ),
      quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd, inputMint, inputAmountRaw }) => {
        if (tokenMint === SECURITIZE_FROZEN_MINT || tokenMint === UNROUTABLE_CLEAN_MINT) {
          return Effect.fail(
            new JupiterNoRoutesError({
              inputMint: inputMint ?? USDC_MINT,
              outputMint: tokenMint,
              amountRaw: String(inputAmountRaw ?? "2000000000"),
              status: 400,
              message: "COULD_NOT_FIND_ANY_ROUTE",
            }),
          );
        }
        const settleMint = inputMint ?? USDC_MINT;
        const buyQuote: JupiterQuoteResponse = {
          inputMint: settleMint,
          inAmount: "2000000000",
          outputMint: tokenMint,
          outAmount: "1600000000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        };
        const sellQuote: JupiterQuoteResponse = {
          inputMint: tokenMint,
          inAmount: "1600000000",
          outputMint: settleMint,
          outAmount: "1994000000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
        };
        return Effect.succeed({
          tokenMint,
          inputMint: settleMint,
          inputAmountRaw: "2000000000",
          usdcAmountUsd,
          entryOutAmountRaw: "1600000000",
          exitUsdcAmountRaw: "1994000000",
          roundTripImpactBps: 30,
          buyPriceImpactPct: 0.1,
          sellPriceImpactPct: 0.1,
          routeDexes: ["Orca", "Raydium"],
          buyQuote,
          sellQuote,
        });
      },
    };

    const mockRpc = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 1_000_000_000n, sol: 1 }),
        getWalletTokenAccounts: () => Effect.succeed([]),
        auditMints: (mints) =>
          Effect.succeed(
            new Map(
              mints.map((m) =>
                m === SECURITIZE_FROZEN_MINT
                  ? [
                      m,
                      makeAudit({
                        mint: SECURITIZE_FROZEN_MINT,
                        tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                        tokenProgramLabel: "Token-2022",
                        extensionKinds: ["DefaultAccountState"],
                        defaultAccountStateFrozen: true,
                      }),
                    ]
                  : [m, makeAudit({ mint: m })],
              ),
            ),
          ),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () =>
          Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w,
            funderAddress: null,
            rootFunderAddress: null,
            hopChain: [],
            fundingSignature: null,
            fundingBlockTime: null,
            fundingLamports: null,
            historyTruncated: true,
            signaturesScanned: 0,
            method: "none",
          }),
        simulateSwapTransaction: () =>
          Effect.fail(
            new SolanaRpcError({
              method: "simulateSwapTransaction",
              message: "Not called by /audit",
            }),
          ),
      }),
    );

    const web = createWebHandler(["http://localhost:3000"], {
      appConfig: Layer.succeed(AppConfig, {
        host: "127.0.0.1",
        port: 8787,
        corsOrigin: "http://localhost:3000",
        corsOrigins: ["http://localhost:3000"],
        coingeckoApiKey: undefined,
        solanaRpcUrl: "https://api.mainnet-beta.solana.com",
        jupiterApiBaseUrl: "https://lite-api.jup.ag",
        jupiterApiKey: undefined,
        jupiterMinSpacingMs: 0,
        dailyCoingeckoCreditBudget: 1000,
        dailyDiagnoseCreditBudget: 100,
        alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
      }),
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(strictZeroCg)),
      jupiter: Layer.succeed(JupiterClient, JupiterClient.of(mockJupiter)),
      solanaRpc: mockRpc,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
    });
    disposers.push(web.dispose);

    // 1. Clean SPL mint -> PASS_SAFE, canExecute: true, coingeckoCreditsUsed: 0
    const rSafe = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: VALID_MINT_CLEAN }),
      }),
    );
    expect(rSafe.status).toBe(200);
    expect(rSafe.headers.get("cache-control")).toBe("no-store");
    const safeBody = (await rSafe.json()) as CopyGuardAuditResponse;
    expect(safeBody.verdict).toBe("SAFE");
    expect(safeBody.canExecute).toBe(true);
    expect(safeBody.machineCode).toBe("PASS_SAFE");
    expect(safeBody.metering.coingeckoCreditsUsed).toBe(0);
    expect(safeBody.metering.protocol).toBe("x402-ready / usage-metered");
    expect(safeBody.metering.plannedUnitPriceUsd).toBe(0.005);
    expect(safeBody.quote?.roundTripImpactBps).toBe(30);
    expect(typeof safeBody.auditedAt).toBe("string");
    expect(safeBody.latencyMs).toBeGreaterThanOrEqual(0);

    // 2. Frozen Securitize Token-2022 mint -> BLOCK_FROZEN_DEFAULT, canExecute: false, coingeckoCreditsUsed: 0
    const rFrozen = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: SECURITIZE_FROZEN_MINT, tradeSizeUsd: 5000 }),
      }),
    );
    expect(rFrozen.status).toBe(200);
    const frozenBody = (await rFrozen.json()) as CopyGuardAuditResponse;
    expect(frozenBody.verdict).toBe("BLOCKED");
    expect(frozenBody.canExecute).toBe(false);
    expect(frozenBody.machineCode).toBe("BLOCK_FROZEN_DEFAULT");
    expect(frozenBody.metering.coingeckoCreditsUsed).toBe(0);
    expect(frozenBody.quote).toBeNull();

    // 3. Unroutable clean SPL mint -> BLOCK_NO_ROUTE, canExecute: false, coingeckoCreditsUsed: 0
    const rNoRoute = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: UNROUTABLE_CLEAN_MINT }),
      }),
    );
    expect(rNoRoute.status).toBe(200);
    const noRouteBody = (await rNoRoute.json()) as CopyGuardAuditResponse;
    expect(noRouteBody.verdict).toBe("BLOCKED");
    expect(noRouteBody.canExecute).toBe(false);
    expect(noRouteBody.machineCode).toBe("BLOCK_NO_ROUTE");
    expect(noRouteBody.metering.coingeckoCreditsUsed).toBe(0);

    // 4. Invalid request body rejected with 400
    const rBad = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: "bad-mint" }),
      }),
    );
    expect(rBad.status).toBe(400);

    // Confirm ZERO CoinGecko calls across all audit calls
    expect(coingeckoCalls).toBe(0);

    // 5. GET /v1/copyguard/schema returns 200 valid self-describing JSON schema
    const rSchema = await web.handler(new Request("http://localhost/v1/copyguard/schema"));
    expect(rSchema.status).toBe(200);
    expect(rSchema.headers.get("cache-control")).toBe("public, max-age=300");
    const schemaBody = (await rSchema.json()) as {
      service: string;
      formalGuarantees: { dafnyObligationsProved: number };
      metering: { protocol: string; auditPlannedUnitPriceUsd: number; auditCoingeckoCreditsUsed: number };
      endpoints: { audit: { path: string }; simulate: { path: string } };
    };
    expect(schemaBody.service).toBe("solaswarm-copyguard");
    expect(schemaBody.formalGuarantees.dafnyObligationsProved).toBe(168);
    expect(schemaBody.metering.protocol).toBe("x402-ready / usage-metered");
    expect(schemaBody.metering.auditPlannedUnitPriceUsd).toBe(0.005);
    expect(schemaBody.metering.auditCoingeckoCreditsUsed).toBe(0);
    expect(schemaBody.endpoints.audit.path).toBe("/v1/copyguard/audit");
    expect(schemaBody.endpoints.simulate.path).toBe("/v1/copyguard/simulate");
  });

  it("GET /v1/portfolio/:address validates address, merges SOL + SPL + USDC + frozen Token-2022, and handles empty wallet", async () => {
    const EMPTY_WALLET = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9";
    const baseCfg: AppConfigShape = {
      host: "127.0.0.1",
      port: 8787,
      corsOrigin: "http://localhost:3000",
      corsOrigins: ["http://localhost:3000"],
      coingeckoApiKey: Redacted.make("CG-test-key"),
      solanaRpcUrl: "https://api.mainnet-beta.solana.com",
      jupiterApiBaseUrl: "https://lite-api.jup.ag",
      jupiterApiKey: undefined,
      jupiterMinSpacingMs: 0,
      dailyCoingeckoCreditBudget: 5000,
      dailyDiagnoseCreditBudget: 1000,
      alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
      swapPlatformFeeBps: 0,
      swapFeeAccountUsdc: undefined,
      swapFeeAccountSol: undefined,
    };

    const unexpectedCg = () => {
      throw new Error("Unexpected CoinGecko method called in portfolio test");
    };

    const mockCoinGecko: CoinGeckoClientShape = {
      getMegafilterPools: () => Effect.sync(unexpectedCg),
      getTokenTopTraders: () => Effect.sync(unexpectedCg),
      getWalletPnl: () => Effect.sync(unexpectedCg),
      getWalletTrades: () => Effect.sync(unexpectedCg),
      getTokenTrades: () => Effect.sync(unexpectedCg),
      getTokenTopHolders: () => Effect.sync(unexpectedCg),
      getTokensMulti: () => Effect.sync(unexpectedCg),
      getTokenInfo: () => Effect.sync(unexpectedCg),
      getPoolOhlcv: () => Effect.sync(unexpectedCg),
      getWalletTransfers: () => Effect.sync(unexpectedCg),
      getCoinsMarkets: () => Effect.sync(unexpectedCg),
      getWalletBalances: (w) =>
        Effect.succeed(
          w === EMPTY_WALLET
            ? { walletAddress: w, totalValueUsd: 0, totalHoldings: 0, balances: [] }
            : {
                walletAddress: w,
                totalValueUsd: 800,
                totalHoldings: 3,
                balances: [
                  {
                    rawAddress: SOL_NATIVE_MINT,
                    mint: SOL_NATIVE_MINT,
                    tokenType: "native",
                    isNative: true,
                    symbol: "SOL",
                    name: "Solana",
                    decimals: 9,
                    balanceRaw: "2000000000",
                    balanceUi: 2,
                    priceUsd: 150,
                    valueUsd: 300,
                    h24PriceChangePercentage: 2.5,
                    totalReserveInUsd: null,
                  },
                  {
                    rawAddress: VALID_MINT_CLEAN,
                    mint: VALID_MINT_CLEAN,
                    tokenType: "non_native",
                    isNative: false,
                    symbol: "JUP",
                    name: "Jupiter",
                    decimals: 6,
                    balanceRaw: "100000000",
                    balanceUi: 100,
                    priceUsd: 1.5,
                    valueUsd: 150,
                    h24PriceChangePercentage: 4.2,
                    totalReserveInUsd: 5_000_000,
                  },
                  {
                    rawAddress: SECURITIZE_FROZEN_MINT,
                    mint: SECURITIZE_FROZEN_MINT,
                    tokenType: "non_native",
                    isNative: false,
                    symbol: "FRZN",
                    name: "Frozen RWA",
                    decimals: 6,
                    balanceRaw: "50000000",
                    balanceUi: 50,
                    priceUsd: 2,
                    valueUsd: 100,
                    h24PriceChangePercentage: 0,
                    totalReserveInUsd: 100_000,
                  },
                ],
              },
        ),
    };

    const mockRpc = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: (w) =>
          Effect.succeed(
            w === EMPTY_WALLET
              ? { lamports: 0n, sol: 0 }
              : { lamports: 2_000_000_000n, sol: 2 },
          ),
        getWalletTokenAccounts: (w) =>
          Effect.succeed(
            w === EMPTY_WALLET
              ? []
              : [
                  {
                    mint: USDC_MINT,
                    tokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
                    tokenProgramLabel: "SPL" as const,
                    amountRaw: "250000000",
                    decimals: 6,
                    uiAmount: 250,
                    frozen: false,
                    ataCount: 1,
                  },
                  {
                    mint: VALID_MINT_CLEAN,
                    tokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
                    tokenProgramLabel: "SPL" as const,
                    amountRaw: "100000000",
                    decimals: 6,
                    uiAmount: 100,
                    frozen: false,
                    ataCount: 1,
                  },
                  {
                    mint: SECURITIZE_FROZEN_MINT,
                    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                    tokenProgramLabel: "Token-2022" as const,
                    amountRaw: "50000000",
                    decimals: 6,
                    uiAmount: 50,
                    frozen: true,
                    ataCount: 1,
                  },
                ],
          ),
        auditMints: (mints) =>
          Effect.succeed(
            new Map(
              mints.map((m) =>
                m === SECURITIZE_FROZEN_MINT
                  ? [
                      m,
                      makeAudit({
                        mint: SECURITIZE_FROZEN_MINT,
                        tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                        tokenProgramLabel: "Token-2022",
                        extensionKinds: ["DefaultAccountState"],
                        defaultAccountStateFrozen: true,
                      }),
                    ]
                  : [m, makeAudit({ mint: m })],
              ),
            ),
          ),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () =>
          Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w,
            funderAddress: null,
            rootFunderAddress: null,
            hopChain: [],
            fundingSignature: null,
            fundingBlockTime: null,
            fundingLamports: null,
            historyTruncated: true,
            signaturesScanned: 0,
            method: "none",
          }),
        simulateSwapTransaction: ({ outputTokenProgram }) =>
          Effect.succeed({
            destAta: "DestAta1111111111111111111111111111111111111",
            destTokenProgram: outputTokenProgram,
            err: null,
            unitsConsumed: 100_000,
            postTokenBalancesReturned: true,
            destAtaDeltaRaw: 1_000_000n,
            logsPreview: [],
          }),
      }),
    );

    const web = createWebHandler(["http://localhost:3000"], {
      appConfig: Layer.succeed(AppConfig, baseCfg),
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCoinGecko)),
      solanaRpc: mockRpc,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
    });
    disposers.push(web.dispose);

    // 1. Invalid address -> 400
    const rBad = await web.handler(new Request("http://localhost/v1/portfolio/not-a-solana-addr"));
    expect(rBad.status).toBe(400);

    // 2. Valid address with SOL + USDC + safe SPL + frozen Token-2022 -> 200
    const rOk = await web.handler(new Request(`http://localhost/v1/portfolio/${TEST_WALLET}`));
    expect(rOk.status).toBe(200);
    expect(rOk.headers.get("cache-control")).toBe("public, max-age=15");
    const portfolio = (await rOk.json()) as PortfolioResponse;
    expect(portfolio.walletAddress).toBe(TEST_WALLET);
    expect(portfolio.solBalance).toBe(2);
    expect(portfolio.solValueUsd).toBe(300);
    expect(portfolio.holdingsCount).toBe(4);
    expect(portfolio.token2022Count).toBe(1);
    expect(portfolio.blockedCount).toBe(1);
    expect(portfolio.safeCount).toBe(3);

    const solRow = portfolio.holdings.find((h) => h.mint === SOL_NATIVE_MINT);
    const usdcRow = portfolio.holdings.find((h) => h.mint === USDC_MINT);
    const jupRow = portfolio.holdings.find((h) => h.mint === VALID_MINT_CLEAN);
    const frozenRow = portfolio.holdings.find((h) => h.mint === SECURITIZE_FROZEN_MINT);

    expect(solRow?.isSettlementAsset).toBe(true);
    expect(solRow?.canQuickSell).toBe(false);
    expect(usdcRow?.isSettlementAsset).toBe(true);
    expect(usdcRow?.canQuickSell).toBe(false);
    expect(usdcRow?.priceUsd).toBe(1);
    expect(jupRow?.copyGuardVerdict).toBe("SAFE");
    expect(jupRow?.canQuickSell).toBe(true);
    expect(frozenRow?.tokenProgramLabel).toBe("Token-2022");
    expect(frozenRow?.frozen).toBe(true);
    expect(frozenRow?.copyGuardVerdict).toBe("BLOCKED");
    expect(frozenRow?.canQuickSell).toBe(false);

    // 3. Empty wallet -> 200 with holdings: []
    const rEmpty = await web.handler(new Request(`http://localhost/v1/portfolio/${EMPTY_WALLET}`));
    expect(rEmpty.status).toBe(200);
    const emptyBody = (await rEmpty.json()) as PortfolioResponse;
    expect(emptyBody.holdings).toEqual([]);
    expect(emptyBody.holdingsCount).toBe(0);
    expect(emptyBody.totalValueUsd).toBe(0);
  });

  it("POST /v1/copyguard/simulate supports exact-raw sell >= $1, rejects non-raw sell < $10, and avoids duplicate quote calls", async () => {
    const quoteCalls: Array<JupiterQuoteParams> = [];
    const rtAmountsSeen: Array<number> = [];

    const mockJupiter: JupiterClientShape = {
      quote: (params) => {
        quoteCalls.push(params);
        return Effect.succeed({
          inputMint: params.inputMint,
          inAmount: String(params.amountRaw),
          outputMint: params.outputMint,
          outAmount: "4950000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        });
      },
      buildSwap: () =>
        Effect.succeed({
          swapTransaction: SAMPLE_SWAP_TX_B64,
          lastValidBlockHeight: 390_005_000,
        }),
      quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd, inputMint, inputAmountRaw }) => {
        rtAmountsSeen.push(usdcAmountUsd);
        const settleMint = inputMint ?? USDC_MINT;
        const inRaw = inputAmountRaw !== undefined ? String(inputAmountRaw) : "10000000";
        const buyQuote: JupiterQuoteResponse = {
          inputMint: settleMint,
          inAmount: inRaw,
          outputMint: tokenMint,
          outAmount: "10000000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        };
        const sellQuote: JupiterQuoteResponse = {
          inputMint: tokenMint,
          inAmount: "10000000",
          outputMint: settleMint,
          outAmount: "9960000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
        };
        return Effect.succeed({
          tokenMint,
          inputMint: settleMint,
          inputAmountRaw: inRaw,
          usdcAmountUsd,
          entryOutAmountRaw: "10000000",
          exitUsdcAmountRaw: "9960000",
          roundTripImpactBps: 40,
          buyPriceImpactPct: 0.1,
          sellPriceImpactPct: 0.1,
          routeDexes: ["Orca", "Raydium"],
          buyQuote,
          sellQuote,
        });
      },
    };

    const baseCfg: AppConfigShape = {
      host: "127.0.0.1",
      port: 8787,
      corsOrigin: "http://localhost:3000",
      corsOrigins: ["http://localhost:3000"],
      coingeckoApiKey: Redacted.make("CG-test-key"),
      solanaRpcUrl: "https://api.mainnet-beta.solana.com",
      jupiterApiBaseUrl: "https://lite-api.jup.ag",
      jupiterApiKey: undefined,
      jupiterMinSpacingMs: 0,
      dailyCoingeckoCreditBudget: 5000,
      dailyDiagnoseCreditBudget: 1000,
      alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
      swapPlatformFeeBps: 0,
      swapFeeAccountUsdc: undefined,
      swapFeeAccountSol: undefined,
    };

    const rpcLayer = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 5_000_000_000n, sol: 5 }),
        getWalletTokenAccounts: () => Effect.succeed([]),
        auditMints: (mints) =>
          Effect.succeed(new Map(mints.map((m) => [m, makeAudit({ mint: m })]))),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () =>
          Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w,
            funderAddress: null,
            rootFunderAddress: null,
            hopChain: [],
            fundingSignature: null,
            fundingBlockTime: null,
            fundingLamports: null,
            historyTruncated: true,
            signaturesScanned: 0,
            method: "none",
          }),
        simulateSwapTransaction: ({ outputTokenProgram }) =>
          Effect.succeed({
            destAta: "DestAta1111111111111111111111111111111111111",
            destTokenProgram: outputTokenProgram,
            err: null,
            unitsConsumed: 110_000,
            postTokenBalancesReturned: true,
            destAtaDeltaRaw: 4_950_000n,
            logsPreview: [],
          }),
      }),
    );

    const web = createWebHandler(["http://localhost:3000"], {
      appConfig: Layer.succeed(AppConfig, baseCfg),
      jupiter: Layer.succeed(JupiterClient, JupiterClient.of(mockJupiter)),
      solanaRpc: rpcLayer,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
    });
    disposers.push(web.dispose);

    // 1. side: "sell" + tokenAmountRaw: "5000000" + amountUsd: 5 (no userPublicKey) -> 200
    const rExactNoKey = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: USDC_MINT,
          side: "sell",
          tokenAmountRaw: "5000000",
          amountUsd: 5,
        }),
      }),
    );
    expect(rExactNoKey.status).toBe(200);
    const bodyNoKey = (await rExactNoKey.json()) as CopyGuardSimulateResponse;
    expect(bodyNoKey.quote?.inputAmountRaw).toBe("5000000");
    expect(bodyNoKey.quote?.estimatedOutAmountRaw).toBe("4950000");
    expect(bodyNoKey.simulation).toBeNull();
    expect(rtAmountsSeen[0]).toBe(10);
    expect(quoteCalls).toHaveLength(1);

    // 2. With userPublicKey -> still only 1 additional jupiter.quote call (reused for buildSwap!)
    const rExactWithKey = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: USDC_MINT,
          side: "sell",
          tokenAmountRaw: "5000000",
          amountUsd: 5,
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rExactWithKey.status).toBe(200);
    const bodyWithKey = (await rExactWithKey.json()) as CopyGuardSimulateResponse;
    expect(bodyWithKey.quote?.inputAmountRaw).toBe("5000000");
    expect(bodyWithKey.quote?.estimatedOutAmountRaw).toBe("4950000");
    expect(bodyWithKey.simulation?.unsignedSwapTransaction).toBe(SAMPLE_SWAP_TX_B64);
    expect(quoteCalls).toHaveLength(2);

    // 3. side: "sell" without tokenAmountRaw + amountUsd: 5 -> 400
    const rBadSmallSell = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: USDC_MINT,
          side: "sell",
          amountUsd: 5,
        }),
      }),
    );
    expect(rBadSmallSell.status).toBe(400);

    // 4. side: "sell" fallback (without tokenAmountRaw, amountUsd: 50) returns sell-leg settlement outAmount (exitUsdcAmountRaw), not forward-leg token amount
    const rFallbackSell = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: USDC_MINT,
          side: "sell",
          amountUsd: 50,
        }),
      }),
    );
    expect(rFallbackSell.status).toBe(200);
    const bodyFallbackSell = (await rFallbackSell.json()) as CopyGuardSimulateResponse;
    expect(bodyFallbackSell.quote?.inputAmountRaw).toBe("10000000");
    expect(bodyFallbackSell.quote?.estimatedOutAmountRaw).toBe("9960000");
  });

  it("Phase A: Canonical settlement allowlist (USDC/USDT/PYUSD/JitoSOL/dSOL) -> SAFE flags=0, arbitrary SPL mintAuthority -> BLOCKED flags=512, Securitize NVDA -> BLOCKED sellBlocked=true flags=961", () => {
    const AUTH_ADDR = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const canonicalMints = [
      { sym: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
      { sym: "USDT", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
      { sym: "PYUSD", mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" },
      { sym: "JitoSOL", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn" },
      { sym: "dSOL", mint: "Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ" },
    ];

    for (const item of canonicalMints) {
      expect(CANONICAL_SETTLEMENT_ALLOWLIST_MINTS.has(item.mint)).toBe(true);
      const audit = makeAudit({
        mint: item.mint,
        tokenProgram: item.sym === "PYUSD" ? TOKEN_2022_PROGRAM_ADDRESS : SPL_TOKEN_PROGRAM_ADDRESS,
        tokenProgramLabel: item.sym === "PYUSD" ? "Token-2022" : "SPL",
        mintAuthority: AUTH_ADDR,
        freezeAuthority: item.sym === "JitoSOL" || item.sym === "dSOL" ? null : AUTH_ADDR,
        permanentDelegate: item.sym === "PYUSD" ? AUTH_ADDR : null,
        canonicalSettlementAllowlisted: true,
      });
      expect(audit.blockingToken2022Flags).toBe(0);
      const evalRes = evaluateCopyGuard({
        mintAudit: audit,
        symbol: item.sym,
        poolReserveUsd: 10_000_000,
        roundTripImpactBps: 12,
      });
      expect(evalRes.verdict).toBe("SAFE");
      expect(evalRes.sellBlocked).toBe(false);
      // Issuer restrictions remain transparent even though canonical allowlist does not force CAUTION
      expect(evalRes.issuerRestrictions.length).toBeGreaterThanOrEqual(1);
    }

    // Arbitrary non-allowlisted SPL mint with active mintAuthority -> BLOCKED (flags: 512)
    const arbitraryMintAudit = makeAudit({
      mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
      mintAuthority: AUTH_ADDR,
      canonicalSettlementAllowlisted: false,
      curatedRwaAllowlisted: false,
    });
    expect(arbitraryMintAudit.blockingToken2022Flags).toBe(TOKEN_2022_FLAG_MINT_AUTHORITY);
    const arbEval = evaluateCopyGuard({
      mintAudit: arbitraryMintAudit,
      poolReserveUsd: 1_000_000,
      roundTripImpactBps: 20,
    });
    expect(arbEval.verdict).toBe("BLOCKED");
    expect(arbEval.sellBlocked).toBe(false);

    // Securitize NVDA negative control -> BLOCKED, sellBlocked=true, flags=961 (1+64+128+256+512)
    expect(CURATED_RWA_ALLOWLIST_MINTS.has(SECURITIZE_FROZEN_MINT)).toBe(false);
    const nvdaAudit = makeAudit({
      mint: SECURITIZE_FROZEN_MINT,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      tokenProgramLabel: "Token-2022",
      defaultAccountStateFrozen: true,
      permanentDelegate: AUTH_ADDR,
      pausable: true,
      paused: false,
      freezeAuthority: AUTH_ADDR,
      mintAuthority: AUTH_ADDR,
      curatedRwaAllowlisted: false,
    });
    expect(nvdaAudit.blockingToken2022Flags).toBe(961);
    const nvdaEval = evaluateCopyGuard({
      mintAudit: nvdaAudit,
      symbol: "NVDA",
      poolReserveUsd: 1_000_000,
      roundTripImpactBps: 30,
    });
    expect(nvdaEval.verdict).toBe("BLOCKED");
    expect(nvdaEval.sellBlocked).toBe(true);
  });

  it("Phase A: Binary Token-2022 TLV decoder fixes expired olderTransferFee, revoked PermanentDelegate/Pausable, dormant TransferHook (PUMP), mutable fee authority (2048), and unknown discriminant >= 29 (1024)", () => {
    const t22Encoder = getToken2022MintEncoder();
    const AUTH = address("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
    const ZERO = address(SYSTEM_PROGRAM_ADDRESS);

    const encodeT22Mint = (exts: ReadonlyArray<ExtensionArgs>) =>
      new Uint8Array(
        t22Encoder.encode({
          mintAuthority: none(),
          supply: 1_000_000_000n,
          decimals: 6,
          isInitialized: true,
          freezeAuthority: none(),
          extensions: some([...exts]),
        }),
      );

    // 1. Expired olderTransferFee (older=500, newer=100, currentEpoch=900 >= newerEpoch=850) + revoked configAuthority -> NO bit 16, NO bit 2048
    const expiredFeeBytes = encodeT22Mint([
      extension("TransferFeeConfig", {
        transferFeeConfigAuthority: ZERO,
        withdrawWithheldAuthority: ZERO,
        withheldAmount: 0n,
        olderTransferFee: { epoch: 800n, maximumFee: 5000n, transferFeeBasisPoints: 500 },
        newerTransferFee: { epoch: 850n, maximumFee: 1000n, transferFeeBasisPoints: 100 },
      }),
    ]);
    const expiredFeeAudit = decodeMintAccountBytes(
      VALID_MINT_CLEAN,
      TOKEN_2022_PROGRAM_ADDRESS,
      expiredFeeBytes,
      { currentEpoch: 900n, nowSec: 1_800_000_000n },
    );
    expect(expiredFeeAudit.transferFeeBps).toBe(100);
    expect(expiredFeeAudit.maxTransferFeeBps).toBe(100);
    expect(expiredFeeAudit.transferFeeConfigAuthority).toBeNull();
    expect(expiredFeeAudit.blockingToken2022Flags).toBe(0);

    // 2. Unallowlisted active transferFeeConfigAuthority -> BLOCKED (flags: 2048)
    const mutableFeeBytes = encodeT22Mint([
      extension("TransferFeeConfig", {
        transferFeeConfigAuthority: AUTH,
        withdrawWithheldAuthority: ZERO,
        withheldAmount: 0n,
        olderTransferFee: { epoch: 800n, maximumFee: 100n, transferFeeBasisPoints: 25 },
        newerTransferFee: { epoch: 850n, maximumFee: 100n, transferFeeBasisPoints: 25 },
      }),
    ]);
    const mutableFeeAudit = decodeMintAccountBytes(
      VALID_MINT_CLEAN,
      TOKEN_2022_PROGRAM_ADDRESS,
      mutableFeeBytes,
      { currentEpoch: 900n, nowSec: 1_800_000_000n },
    );
    expect(mutableFeeAudit.transferFeeConfigAuthority).toBe(String(AUTH));
    expect(mutableFeeAudit.blockingToken2022Flags).toBe(
      TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY,
    );

    // 3. Revoked PermanentDelegate (1111...1111) & revoked PausableConfig (authority=None, paused=false) -> NO false block
    const revokedControlsBytes = encodeT22Mint([
      extension("PermanentDelegate", { delegate: ZERO }),
      extension("PausableConfig", { authority: none(), paused: false }),
    ]);
    const revokedControlsAudit = decodeMintAccountBytes(
      VALID_MINT_CLEAN,
      TOKEN_2022_PROGRAM_ADDRESS,
      revokedControlsBytes,
      { currentEpoch: 900n, nowSec: 1_800_000_000n },
    );
    expect(revokedControlsAudit.permanentDelegate).toBeNull();
    expect(revokedControlsAudit.pausable).toBe(false);
    expect(revokedControlsAudit.paused).toBe(false);
    expect(revokedControlsAudit.blockingToken2022Flags).toBe(0);

    // 4. PUMP-style dormant TransferHook (programId=1111...1111, authority=active) -> flags=0, CAUTION (NEVER SAFE, NEVER BLOCKED), sellBlocked=false
    const pumpDormantBytes = encodeT22Mint([
      extension("TransferHook", { authority: AUTH, programId: ZERO }),
    ]);
    const pumpAudit = decodeMintAccountBytes(
      "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
      TOKEN_2022_PROGRAM_ADDRESS,
      pumpDormantBytes,
      { currentEpoch: 900n, nowSec: 1_800_000_000n },
    );
    expect(pumpAudit.transferHookProgramId).toBeNull();
    expect(pumpAudit.dormantHookAuthority).toBe(String(AUTH));
    expect(pumpAudit.blockingToken2022Flags).toBe(0);
    const pumpEval = evaluateCopyGuard({
      mintAudit: pumpAudit,
      symbol: "PUMP",
      poolReserveUsd: 5_000_000,
      roundTripImpactBps: 25,
    });
    expect(pumpEval.verdict).toBe("CAUTION");
    expect(pumpEval.sellBlocked).toBe(false);
    expect(pumpEval.reasons.some((r) => r.includes("DORMANT_TRANSFER_HOOK_AUTHORITY"))).toBe(true);

    // 5. Unknown Token-2022 discriminant >= 29 -> decodes safely without throwing, fail-closed BLOCKED (flags: 1024)
    const baseWithFrozen = encodeT22Mint([
      extension("DefaultAccountState", { state: AccountState.Initialized }),
    ]);
    // Append unknown TLV: type=29 (u16le), len=4 (u16le), payload=[1,2,3,4]
    const withUnknownTlv = new Uint8Array(baseWithFrozen.length + 8);
    withUnknownTlv.set(baseWithFrozen, 0);
    const dv = new DataView(withUnknownTlv.buffer);
    dv.setUint16(baseWithFrozen.length, 29, true);
    dv.setUint16(baseWithFrozen.length + 2, 4, true);
    withUnknownTlv.set([1, 2, 3, 4], baseWithFrozen.length + 4);

    const unknownExtAudit = decodeMintAccountBytes(
      VALID_MINT_CLEAN,
      TOKEN_2022_PROGRAM_ADDRESS,
      withUnknownTlv,
      { currentEpoch: 900n, nowSec: 1_800_000_000n },
    );
    expect(unknownExtAudit.unknownExtensionDiscriminants).toEqual([29]);
    expect(unknownExtAudit.blockingToken2022Flags).toBe(TOKEN_2022_FLAG_UNKNOWN_EXTENSION);
    const unknownEval = evaluateCopyGuard({
      mintAudit: unknownExtAudit,
      poolReserveUsd: 5_000_000,
      roundTripImpactBps: 20,
    });
    expect(unknownEval.verdict).toBe("BLOCKED");
    expect(unknownEval.reasons.some((r) => r.includes("29"))).toBe(true);
  });

  it("Phase A: ScaledUiAmount (0.10x, 10.0x, 1.0075x) preserved from RPC uiAmount across multi-ATA, and CoinGecko fallback divides by scaledUiMultiplier", async () => {
    // 1. Direct RPC jsonParsed parser preserves ScaledUiAmount & sums multi-ATA
    const parsed = parseTokenAccountsByOwnerEntries(
      [
        {
          account: {
            data: {
              parsed: {
                info: {
                  mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", // SPYx 1.0075x across 2 ATAs
                  state: "initialized",
                  tokenAmount: { amount: "100000000", decimals: 8, uiAmount: 1.0075, uiAmountString: "1.0075" },
                },
              },
            },
          },
        },
        {
          account: {
            data: {
              parsed: {
                info: {
                  mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
                  state: "initialized",
                  tokenAmount: { amount: "200000000", decimals: 8, uiAmount: 2.015, uiAmountString: "2.015" },
                },
              },
            },
          },
        },
        {
          account: {
            data: {
              parsed: {
                info: {
                  mint: "ANTHROPIC1111111111111111111111111111111111", // 10x
                  state: "initialized",
                  tokenAmount: { amount: "1000000", decimals: 6, uiAmount: 10.0, uiAmountString: "10.0" },
                },
              },
            },
          },
        },
        {
          account: {
            data: {
              parsed: {
                info: {
                  mint: "OPNW111111111111111111111111111111111111111", // 0.10x
                  state: "initialized",
                  tokenAmount: { amount: "10000000", decimals: 6, uiAmount: 1.0, uiAmountString: "1.0" },
                },
              },
            },
          },
        },
      ],
      TOKEN_2022_PROGRAM_ADDRESS,
      "Token-2022",
    );

    const spyx = parsed.find((r) => r.mint === "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W");
    const anth = parsed.find((r) => r.mint === "ANTHROPIC1111111111111111111111111111111111");
    const opnw = parsed.find((r) => r.mint === "OPNW111111111111111111111111111111111111111");
    expect(spyx?.ataCount).toBe(2);
    expect(spyx?.amountRaw).toBe("300000000");
    expect(spyx?.uiAmount).toBeCloseTo(3.0225, 6);
    expect(anth?.uiAmount).toBeCloseTo(10.0, 6);
    expect(opnw?.uiAmount).toBeCloseTo(1.0, 6);

    // 2. CoinGecko fallback in /v1/portfolio divides synthesized balanceRaw by scaledUiMultiplier (10.0x)
    const SCALED_MINT = "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp";
    const mockCg: CoinGeckoClientShape = {
      getMegafilterPools: () => Effect.succeed([]),
      getTokenTopTraders: () => Effect.succeed([]),
      getWalletPnl: (w) =>
        Effect.succeed({ walletAddress: w, totalRealizedPnlUsd: 0, totalUnrealizedPnlUsd: 0, totalTokens: 0, tokenStats: [] }),
      getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTopHolders: (t) => Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
      getTokensMulti: () => Effect.succeed([]),
      getTokenInfo: (t) =>
        Effect.succeed({
          address: t, symbol: null, name: null, decimals: null, imageUrl: null,
          coingeckoCoinId: null, gtScore: null, gtScoreDetails: null, websites: [], socials: {}, description: null,
        }),
      getPoolOhlcv: () => Effect.succeed([]),
      getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
      getCoinsMarkets: () => Effect.succeed([]),
      getWalletBalances: (w) =>
        Effect.succeed({
          walletAddress: w,
          totalValueUsd: 1000,
          totalHoldings: 1,
          balances: [
            {
              rawAddress: SCALED_MINT,
              mint: SCALED_MINT,
              tokenType: "non_native",
              isNative: false,
              symbol: "AAPLx",
              name: "Apple xStock",
              decimals: 6,
              balanceRaw: null, // forces fallback synthesis from balanceUi / scaledUiMultiplier!
              balanceUi: 100, // display = 100 at 10x -> true raw = 10 * 10^6 = 10_000_000
              priceUsd: 10,
              valueUsd: 1000,
              h24PriceChangePercentage: 0,
              totalReserveInUsd: 500_000,
            },
          ],
        }),
    };

    const rpcFallback = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 0n, sol: 0 }),
        getWalletTokenAccounts: () =>
          Effect.fail(new SolanaRpcError({ method: "getTokenAccountsByOwner", message: "429" })),
        auditMints: (mints) =>
          Effect.succeed(
            new Map(
              mints.map((m) => [
                m,
                makeAudit({
                  mint: m,
                  tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                  tokenProgramLabel: "Token-2022",
                  scaledUiMultiplier: 10.0,
                  curatedRwaAllowlisted: true,
                }),
              ]),
            ),
          ),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () => Effect.succeed({ valid: false, owner: null }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w, funderAddress: null, rootFunderAddress: null, hopChain: [],
            fundingSignature: null, fundingBlockTime: null, fundingLamports: null,
            historyTruncated: true, signaturesScanned: 0, method: "none",
          }),
        simulateSwapTransaction: () =>
          Effect.fail(new SolanaRpcError({ method: "simulateSwapTransaction", message: "unused" })),
      }),
    );

    const web = createWebHandler(["http://localhost:3000"], {
      appConfig: Layer.succeed(AppConfig, {
        host: "127.0.0.1", port: 8787, corsOrigin: "http://localhost:3000", corsOrigins: ["http://localhost:3000"],
        coingeckoApiKey: undefined, solanaRpcUrl: "https://api.mainnet-beta.solana.com",
        jupiterApiBaseUrl: "https://lite-api.jup.ag", jupiterApiKey: undefined, jupiterMinSpacingMs: 0,
        dailyCoingeckoCreditBudget: 1000, dailyDiagnoseCreditBudget: 100, alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
      }),
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCg)),
      solanaRpc: rpcFallback,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
    });
    disposers.push(web.dispose);

    const rPort = await web.handler(new Request(`http://localhost/v1/portfolio/${TEST_WALLET}`));
    expect(rPort.status).toBe(200);
    const portBody = (await rPort.json()) as PortfolioResponse;
    const row = portBody.holdings.find((h) => h.mint === SCALED_MINT);
    expect(row?.balanceUi).toBe(100);
    expect(row?.scaledUiMultiplier).toBe(10);
    expect(row?.balanceRaw).toBe("10000000");
  });

  it("Phase A: CAPY null-impact -> UNMEASURED (never SAFE), salvage sell executes at 566 bps, 5M COPE decoupled sell gated, tokenMint===inputMint -> 400, $10k depth cliff, sim.err!==null -> canExecute:false, and feeAccount owner guard", async () => {
    const CAPY_MINT = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const COPE_MINT = "8HGyAAB1yoM1ttS7pXjHMa3dukTFGQggnFFH3hJZgzQh";
    const SHDW_MINT = "SHDWyBxihqiCj6YekG2GUr7wqKLeLAMK1gHZck9pL6y";
    const PUMP_MINT = "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn";
    const AUTH = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

    // 1. CAPY with null impact -> UNMEASURED (never SAFE), sellBlocked: false
    const capyUnmeasured = evaluateCopyGuard({
      mintAudit: makeAudit({ mint: CAPY_MINT }),
      symbol: "CAPY",
      poolReserveUsd: null,
      roundTripImpactBps: null,
    });
    expect(capyUnmeasured.verdict).toBe("UNMEASURED");
    expect(capyUnmeasured.sellBlocked).toBe(false);
    expect(capyUnmeasured.reasons.some((r) => r.includes("Clean mint safety"))).toBe(false);

    let simShouldFail = false;
    let feeAccountOwner = "FeeTreasuryOwner111111111111111111111111111";

    const mockJupiter: JupiterClientShape = {
      quote: (params) => {
        if (params.inputMint === CAPY_MINT) {
          return Effect.succeed({
            inputMint: params.inputMint,
            inAmount: String(params.amountRaw),
            outputMint: params.outputMint,
            outAmount: "45000000",
            priceImpactPct: "0.0566", // 566 bps salvage sell!
            routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
          });
        }
        if (params.inputMint === COPE_MINT) {
          return Effect.succeed({
            inputMint: params.inputMint,
            inAmount: String(params.amountRaw),
            outputMint: params.outputMint,
            outAmount: "85000000",
            priceImpactPct: "0.042", // 420 bps decoupled exact-raw sell!
            routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
          });
        }
        return Effect.succeed({
          inputMint: params.inputMint,
          inAmount: String(params.amountRaw),
          outputMint: params.outputMint,
          outAmount: "995000000",
          priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        });
      },
      buildSwap: () =>
        Effect.succeed({
          swapTransaction: SAMPLE_SWAP_TX_B64,
          lastValidBlockHeight: 390_009_000,
        }),
      quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd, inputMint, inputAmountRaw }) => {
        const settleMint = inputMint ?? USDC_MINT;
        const inRaw = String(inputAmountRaw ?? Math.round(usdcAmountUsd * 1_000_000));
        // CAPY has 566 bps RT impact (BuyGuard BLOCKED, ExitGuard permits salvage sell!)
        // SHDW passes $1k at 90 bps, but hits 923 bps on $10,000 depth cliff probe -> CAUTION!
        const impactBps =
          tokenMint === CAPY_MINT
            ? 566
            : tokenMint === SHDW_MINT && usdcAmountUsd >= 10_000
              ? 923
              : tokenMint === COPE_MINT
                ? 75
                : 35;
        const exitRaw = String(Math.round(Number(inRaw) * (1 - impactBps / 10_000)));
        const buyQuote: JupiterQuoteResponse = {
          inputMint: settleMint,
          inAmount: inRaw,
          outputMint: tokenMint,
          outAmount: "500000000",
          priceImpactPct: "0.002",
          routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
        };
        const sellQuote: JupiterQuoteResponse = {
          inputMint: tokenMint,
          inAmount: "500000000",
          outputMint: settleMint,
          outAmount: exitRaw,
          priceImpactPct: "0.002",
          routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
        };
        return Effect.succeed({
          tokenMint,
          inputMint: settleMint,
          inputAmountRaw: inRaw,
          usdcAmountUsd,
          entryOutAmountRaw: "500000000",
          exitUsdcAmountRaw: exitRaw,
          roundTripImpactBps: impactBps,
          buyPriceImpactPct: 0.002,
          sellPriceImpactPct: 0.002,
          routeDexes: ["Orca", "Raydium"],
          buyQuote,
          sellQuote,
        });
      },
    };

    const mockRpc = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 5_000_000_000n, sol: 5 }),
        getWalletTokenAccounts: () => Effect.succeed([]),
        auditMints: (mints) =>
          Effect.succeed(
            new Map(
              mints.map((m) =>
                m === PUMP_MINT
                  ? [
                      m,
                      makeAudit({
                        mint: PUMP_MINT,
                        tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                        tokenProgramLabel: "Token-2022",
                        dormantHookAuthority: AUTH,
                      }),
                    ]
                  : [m, makeAudit({ mint: m })],
              ),
            ),
          ),
        getTop10HolderPct: () => Effect.succeed(22.5),
        validateFeeAccount: () => Effect.succeed({ valid: true, owner: feeAccountOwner }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w, funderAddress: null, rootFunderAddress: null, hopChain: [],
            fundingSignature: null, fundingBlockTime: null, fundingLamports: null,
            historyTruncated: true, signaturesScanned: 0, method: "none",
          }),
        simulateSwapTransaction: ({ outputTokenProgram }) =>
          Effect.succeed({
            destAta: "DestAta1111111111111111111111111111111111111",
            destTokenProgram: outputTokenProgram,
            err: simShouldFail ? { InstructionError: [2, { Custom: 6001 }] } : null,
            unitsConsumed: 120_000,
            postTokenBalancesReturned: true,
            destAtaDeltaRaw: simShouldFail ? 0n : 45_000_000n,
            logsPreview: [],
          }),
      }),
    );

    const web = createWebHandler(["http://localhost:3000"], {
      appConfig: Layer.succeed(AppConfig, {
        host: "127.0.0.1", port: 8787, corsOrigin: "http://localhost:3000", corsOrigins: ["http://localhost:3000"],
        coingeckoApiKey: undefined, solanaRpcUrl: "https://api.mainnet-beta.solana.com",
        jupiterApiBaseUrl: "https://lite-api.jup.ag", jupiterApiKey: undefined, jupiterMinSpacingMs: 0,
        dailyCoingeckoCreditBudget: 1000, dailyDiagnoseCreditBudget: 100, alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
        swapPlatformFeeBps: 35, swapFeeAccountUsdc: FEE_ATA_USDC, swapFeeAccountSol: FEE_ATA_SOL,
      }),
      jupiter: Layer.succeed(JupiterClient, JupiterClient.of(mockJupiter)),
      solanaRpc: mockRpc,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
    });
    disposers.push(web.dispose);

    // 2. tokenMint === inputMint -> 400 on both /audit and /simulate
    const rSameAudit = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: USDC_MINT, inputMint: USDC_MINT }),
      }),
    );
    expect(rSameAudit.status).toBe(400);

    const rSameSim = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: SOL_NATIVE_MINT, inputMint: SOL_NATIVE_MINT, amountUsd: 100 }),
      }),
    );
    expect(rSameSim.status).toBe(400);

    // 3. CAPY salvage sell executes at 566 bps (verdict=BLOCKED, sellBlocked=false, simulation built!)
    const rCapySalvage = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: CAPY_MINT,
          inputMint: SOL_NATIVE_MINT,
          side: "sell",
          tokenAmountRaw: "1000000000",
          amountUsd: 10,
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rCapySalvage.status).toBe(200);
    const capyBody = (await rCapySalvage.json()) as CopyGuardSimulateResponse;
    expect(capyBody.copyGuard.verdict).toBe("BLOCKED");
    expect(capyBody.copyGuard.sellBlocked).toBe(false);
    expect(capyBody.canExecute).toBe(true);
    expect(capyBody.simulation).not.toBeNull();
    expect(capyBody.quote?.exitUsdcAmountRaw).toBeNull(); // SOL settlement -> exitUsdcAmountRaw MUST be null!
    expect(capyBody.quote?.sellPriceImpactPct).toBeCloseTo(0.0566, 4);

    // 4. 5M COPE decoupled sell (amountUsd: 1 -> $10 RT probe is 75 bps, but exact sell is 420 bps -> NEVER SAFE!)
    const rCope = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: COPE_MINT,
          inputMint: USDC_MINT,
          side: "sell",
          tokenAmountRaw: "5000000000000",
          amountUsd: 1,
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rCope.status).toBe(200);
    const copeBody = (await rCope.json()) as CopyGuardSimulateResponse;
    expect(copeBody.copyGuard.verdict).toBe("BLOCKED");
    expect(copeBody.copyGuard.sellBlocked).toBe(false);
    expect(copeBody.copyGuard.reasons.some((r) => r.includes("420 bps"))).toBe(true);
    expect(copeBody.canExecute).toBe(true);
    expect(copeBody.simulation).not.toBeNull();

    // 5. SHDW $10k depth-cliff probe catches 923 bps -> CAUTION (never SAFE!)
    const rShdw = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: SHDW_MINT, tradeSizeUsd: 1000 }),
      }),
    );
    expect(rShdw.status).toBe(200);
    const shdwBody = (await rShdw.json()) as CopyGuardAuditResponse;
    expect(shdwBody.verdict).toBe("CAUTION");
    expect(shdwBody.copyGuard.depthClip10kImpactBps).toBe(923);

    // 6. PUMP dormant TransferHook authority -> CAUTION_DORMANT_HOOK
    const rPump = await web.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenMint: PUMP_MINT, tradeSizeUsd: 1000 }),
      }),
    );
    expect(rPump.status).toBe(200);
    const pumpBody = (await rPump.json()) as CopyGuardAuditResponse;
    expect(pumpBody.verdict).toBe("CAUTION");
    expect(pumpBody.machineCode).toBe("CAUTION_DORMANT_HOOK");

    // 7. Reverting simulation (sim.err !== null) -> returns simulation.err, canExecute=false, increments blockedRefusalCount
    const healthBeforeErr = (await (
      await web.handler(new Request("http://localhost/v1/health"))
    ).json()) as HealthResponse;
    simShouldFail = true;
    const rSimErr = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: USDC_MINT,
          side: "buy",
          amountUsd: 100,
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rSimErr.status).toBe(200);
    const simErrBody = (await rSimErr.json()) as CopyGuardSimulateResponse;
    expect(simErrBody.canExecute).toBe(false);
    expect(simErrBody.simulation?.err).not.toBeNull();
    const healthAfterErr = (await (
      await web.handler(new Request("http://localhost/v1/health"))
    ).json()) as HealthResponse;
    expect(healthAfterErr.copyGuardExec?.blockedRefusalCount).toBe(
      (healthBeforeErr.copyGuardExec?.blockedRefusalCount ?? 0) + 1,
    );
    expect(healthAfterErr.copyGuardExec?.simExecutionCount).toBe(
      healthBeforeErr.copyGuardExec?.simExecutionCount,
    );
    simShouldFail = false;

    // 8. Native SOL swap with feeAccount.owner === userPublicKey -> HTTP 400 (prevents wSOL ATA closure!)
    feeAccountOwner = TEST_WALLET;
    const rFeeCollision = await web.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: SOL_NATIVE_MINT,
          side: "buy",
          amountUsd: 100,
          userPublicKey: TEST_WALLET,
        }),
      }),
    );
    expect(rFeeCollision.status).toBe(400);
  });

  it("Phase A: SolanaRpcClient sell->SOL computes native lamport delta, isolateErrors skips closed/wrong-owner mints, and shared RateLimiter persists across runtime refreshes", async () => {
    // 1. Intercept global fetch to test real SolanaRpcClient.layer simulateSwapTransaction (sell->SOL) & auditMints(isolateErrors)
    const cleanSplBytes = new Uint8Array(82);
    cleanSplBytes[44] = 6; // decimals=6
    cleanSplBytes[45] = 1; // isInitialized=true
    const cleanSplB64 = Buffer.from(cleanSplBytes).toString("base64");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const reqBody = JSON.parse(String(init?.body ?? "{}")) as {
        id: number;
        method: string;
        params?: unknown[];
      };
      let result: unknown = null;
      if (reqBody.method === "getBalance") {
        result = { context: { slot: 390_000_000 }, value: 2_000_000_000 }; // 2 SOL pre-balance
      } else if (reqBody.method === "simulateTransaction") {
        result = {
          context: { slot: 390_000_001 },
          value: {
            err: null,
            unitsConsumed: 95_000,
            logs: ["Program log: Unwrap SOL"],
            accounts: [
              { lamports: 2_350_000_000, owner: SYSTEM_PROGRAM_ADDRESS, data: ["", "base64"] }, // +0.35 SOL post!
              null,
            ],
          },
        };
      } else if (reqBody.method === "getEpochInfo") {
        result = { epoch: 900, absoluteSlot: 390_000_000 };
      } else if (reqBody.method === "getMultipleAccounts") {
        // 3 mints: [valid SPL, closed(null), wrong owner(system)]
        result = {
          context: { slot: 390_000_000 },
          value: [
            { owner: SPL_TOKEN_PROGRAM_ADDRESS, data: [cleanSplB64, "base64"], lamports: 1_461_600 },
            null,
            { owner: SYSTEM_PROGRAM_ADDRESS, data: ["", "base64"], lamports: 1_000_000 },
          ],
        };
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: reqBody.id, result }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    try {
      const rpcLayer = SolanaRpcClient.layer.pipe(
        Layer.provide(
          Layer.succeed(AppConfig, {
            host: "127.0.0.1", port: 8787, corsOrigin: "http://localhost:3000", corsOrigins: ["http://localhost:3000"],
            coingeckoApiKey: undefined, solanaRpcUrl: "https://mock-rpc.local",
            jupiterApiBaseUrl: "https://lite-api.jup.ag", jupiterApiKey: undefined, jupiterMinSpacingMs: 0,
            dailyCoingeckoCreditBudget: 1000, dailyDiagnoseCreditBudget: 100, alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
          }),
        ),
      );

      const { simRes, batchMap } = await Effect.runPromise(
        Effect.gen(function* () {
          const rpc = yield* SolanaRpcClient;
          const simRes = yield* rpc.simulateSwapTransaction({
            swapTransactionBase64: SAMPLE_SWAP_TX_B64,
            walletAddress: TEST_WALLET,
            outputMint: SOL_NATIVE_MINT,
            outputTokenProgram: SPL_TOKEN_PROGRAM_ADDRESS,
          });
          const batchMap = yield* rpc.auditMints(
            [VALID_MINT_CLEAN, FEE_ATA_USDC, FEE_ATA_SOL],
            { isolateErrors: true },
          );
          return { simRes, batchMap };
        }).pipe(Effect.provide(rpcLayer)),
      );

      expect(simRes.destAtaDeltaRaw).toBe(350_000_000n);
      expect(simRes.destAta).toBe(TEST_WALLET);
      expect(batchMap.size).toBe(1);
      expect(batchMap.has(VALID_MINT_CLEAN)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }

    // 2. Shared RateLimiter preserves window across rebuilt web handlers (simulating 15s Worker isolate refresh)
    const sharedLimiterLayer = Layer.succeed(
      RateLimiter,
      makeSharedRateLimiter({ generalMax: 2, expensiveMax: 2, windowMs: 60_000 }),
    );
    const handler1 = createWebHandler(["http://localhost:3000"], { rateLimiter: sharedLimiterLayer });
    const handler2 = createWebHandler(["http://localhost:3000"], { rateLimiter: sharedLimiterLayer });
    disposers.push(handler1.dispose, handler2.dispose);

    const ipHeaders = { "cf-connecting-ip": "203.0.113.42" };
    expect((await handler1.handler(new Request("http://localhost/v1/copyguard/schema", { headers: ipHeaders }))).status).toBe(200);
    expect((await handler1.handler(new Request("http://localhost/v1/copyguard/schema", { headers: ipHeaders }))).status).toBe(200);
    // Rebuilt handler #2 shares the same rate-limit bucket -> 3rd request MUST return 429!
    expect((await handler2.handler(new Request("http://localhost/v1/copyguard/schema", { headers: ipHeaders }))).status).toBe(429);
  });

  it("Phase A review regressions: canonical top10 exemption, unknown TLV before Frozen, empty priceImpactPct, 503 SOL price fallback, real getTop10HolderPct + validateFeeAccount, and portfolio sellBlocked + mintAudit decimals", async () => {
    const DSOL_MINT = "Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ";
    const AUTH = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

    // 1. Canonical settlement (dSOL) with structural >60% top10 vault concentration stays SAFE while surfacing top10HolderPct
    const dsolEval = evaluateCopyGuard({
      mintAudit: makeAudit({
        mint: DSOL_MINT,
        mintAuthority: AUTH,
        canonicalSettlementAllowlisted: true,
      }),
      symbol: "dSOL",
      poolReserveUsd: null,
      roundTripImpactBps: 18,
      top10HolderPct: 78.4,
    });
    expect(dsolEval.verdict).toBe("SAFE");
    expect(dsolEval.top10HolderPct).toBe(78.4);

    // Non-allowlisted mint with >60% top10 concentration still gets CAUTION
    const concentratedNonCanonical = evaluateCopyGuard({
      mintAudit: makeAudit({ mint: VALID_MINT_CLEAN }),
      symbol: "WHALE",
      poolReserveUsd: 500_000,
      roundTripImpactBps: 18,
      top10HolderPct: 78.4,
    });
    expect(concentratedNonCanonical.verdict).toBe("CAUTION");

    // 2. Unknown discriminant >= 29 placed BEFORE known DefaultAccountState=Frozen decodes BOTH and deduplicates repeated unknowns
    const t22Encoder = getToken2022MintEncoder();
    const baseClean = new Uint8Array(
      t22Encoder.encode({
        mintAuthority: none(),
        supply: 1_000_000n,
        decimals: 6,
        isInitialized: true,
        freezeAuthority: none(),
        extensions: some([extension("DefaultAccountState", { state: AccountState.Frozen })]),
      }),
    );
    const frozenTlv = baseClean.slice(166); // [6, 0, 1, 0, 2]
    const mixedBytes = new Uint8Array(166 + 8 + 8 + frozenTlv.length);
    mixedBytes.set(baseClean.subarray(0, 166), 0);
    const dv = new DataView(mixedBytes.buffer);
    // Two repeated unknown TLV type=29 entries before the Frozen TLV
    dv.setUint16(166, 29, true);
    dv.setUint16(168, 4, true);
    mixedBytes.set([1, 2, 3, 4], 170);
    dv.setUint16(174, 29, true);
    dv.setUint16(176, 4, true);
    mixedBytes.set([5, 6, 7, 8], 178);
    mixedBytes.set(frozenTlv, 182);

    const mixedAudit = decodeMintAccountBytes(
      VALID_MINT_CLEAN,
      TOKEN_2022_PROGRAM_ADDRESS,
      mixedBytes,
      { currentEpoch: 900n, nowSec: 1_800_000_000n },
    );
    expect(mixedAudit.unknownExtensionDiscriminants).toEqual([29]);
    expect(mixedAudit.defaultAccountStateFrozen).toBe(true);
    expect(mixedAudit.blockingToken2022Flags).toBe(TOKEN_2022_FLAG_UNKNOWN_EXTENSION | 1);
    const mixedEval = evaluateCopyGuard({
      mintAudit: mixedAudit,
      poolReserveUsd: 1_000_000,
      roundTripImpactBps: 20,
    });
    expect(mixedEval.verdict).toBe("BLOCKED");
    expect(mixedEval.sellBlocked).toBe(true);

    // 3. Real SolanaRpcClient.layer: getTop10HolderPct (exact + 429 null + zero supply) and validateFeeAccount (valid + cache + invalid)
    let getAccountInfoCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const reqBody = JSON.parse(String(init?.body ?? "{}")) as {
        id: number;
        method: string;
        params?: unknown[];
      };
      if (reqBody.method === "getTokenLargestAccounts") {
        const mintArg = String(reqBody.params?.[0] ?? "");
        if (mintArg === FEE_ATA_SOL) {
          return new Response("Too Many Requests", { status: 429 });
        }
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: reqBody.id,
            result: {
              context: { slot: 390_000_000 },
              value: [
                { address: "Acc1", amount: "250000000", decimals: 6 },
                { address: "Acc2", amount: "150000000", decimals: 6 },
              ],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (reqBody.method === "getAccountInfo") {
        getAccountInfoCalls += 1;
        const acctArg = String(reqBody.params?.[0] ?? "");
        if (acctArg === FEE_ATA_USDC) {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: reqBody.id,
              result: {
                context: { slot: 390_000_000 },
                value: {
                  owner: SPL_TOKEN_PROGRAM_ADDRESS,
                  lamports: 2_039_280,
                  data: {
                    program: "spl-token",
                    parsed: {
                      type: "account",
                      info: {
                        mint: USDC_MINT,
                        owner: AUTH,
                        state: "initialized",
                      },
                    },
                  },
                },
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        // Wrong mint or uninitialized -> invalid
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: reqBody.id,
            result: {
              context: { slot: 390_000_000 },
              value: {
                owner: SPL_TOKEN_PROGRAM_ADDRESS,
                lamports: 2_039_280,
                data: {
                  program: "spl-token",
                  parsed: {
                    type: "account",
                    info: {
                      mint: VALID_MINT_CLEAN,
                      owner: AUTH,
                      state: "frozen",
                    },
                  },
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: reqBody.id, result: null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    try {
      const rpcLayer = SolanaRpcClient.layer.pipe(
        Layer.provide(
          Layer.succeed(AppConfig, {
            host: "127.0.0.1", port: 8787, corsOrigin: "http://localhost:3000", corsOrigins: ["http://localhost:3000"],
            coingeckoApiKey: undefined, solanaRpcUrl: "https://mock-rpc.local",
            jupiterApiBaseUrl: "https://lite-api.jup.ag", jupiterApiKey: undefined, jupiterMinSpacingMs: 0,
            dailyCoingeckoCreditBudget: 1000, dailyDiagnoseCreditBudget: 100, alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
          }),
        ),
      );

      const rpcChecks = await Effect.runPromise(
        Effect.gen(function* () {
          const rpc = yield* SolanaRpcClient;
          const pct = yield* rpc.getTop10HolderPct(VALID_MINT_CLEAN, "1000000000");
          const pctZero = yield* rpc.getTop10HolderPct(VALID_MINT_CLEAN, "0");
          const pct429 = yield* rpc.getTop10HolderPct(FEE_ATA_SOL, "1000000000");
          const feeOk1 = yield* rpc.validateFeeAccount(FEE_ATA_USDC, USDC_MINT);
          const feeOk2 = yield* rpc.validateFeeAccount(FEE_ATA_USDC, USDC_MINT); // cached!
          const feeBad = yield* rpc.validateFeeAccount(FEE_ATA_SOL, SOL_NATIVE_MINT);
          return { pct, pctZero, pct429, feeOk1, feeOk2, feeBad };
        }).pipe(Effect.provide(rpcLayer)),
      );

      expect(rpcChecks.pct).toBe(40);
      expect(rpcChecks.pctZero).toBeNull();
      expect(rpcChecks.pct429).toBeNull();
      expect(rpcChecks.feeOk1).toEqual({ valid: true, owner: AUTH });
      expect(rpcChecks.feeOk2).toEqual({ valid: true, owner: AUTH });
      expect(rpcChecks.feeBad).toEqual({ valid: false, owner: null });
      expect(getAccountInfoCalls).toBe(2); // 1 for FEE_ATA_USDC (2nd hit cache) + 1 for FEE_ATA_SOL
    } finally {
      fetchSpy.mockRestore();
    }

    // 4. Empty priceImpactPct ("") on exact-raw sell does NOT coerce to 0 bps / SAFE, and missing SOL price returns 503
    const EMPTY_IMPACT_MINT = "3DqZK7UMWyS3qW8qdqtmXF8idWvtsn9JYkH2CStxD2Cf";
    const SPYX_MINT = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
    let failSolPriceQuote = true;

    const mockJupEdge: JupiterClientShape = {
      quote: (params) => {
        if (params.inputMint === SOL_NATIVE_MINT && params.outputMint === USDC_MINT) {
          if (failSolPriceQuote) {
            return Effect.fail(
              new JupiterRequestError({
                endpoint: "/swap/v1/quote",
                status: 503,
                message: "SOL/USD quote unavailable",
              }),
            );
          }
          return Effect.succeed({
            inputMint: SOL_NATIVE_MINT,
            inAmount: "1000000000",
            outputMint: USDC_MINT,
            outAmount: "150000000", // $150 SOL
            priceImpactPct: "0.0005",
            routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
          });
        }
        if (params.inputMint === EMPTY_IMPACT_MINT) {
          return Effect.succeed({
            inputMint: EMPTY_IMPACT_MINT,
            inAmount: String(params.amountRaw),
            outputMint: params.outputMint,
            outAmount: "5000000",
            priceImpactPct: "", // empty string MUST parse as null, NOT 0 bps!
            routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
          });
        }
        return Effect.fail(
          new JupiterNoRoutesError({
            inputMint: params.inputMint,
            outputMint: params.outputMint,
            amountRaw: String(params.amountRaw),
            message: "no route",
          }),
        );
      },
      buildSwap: () =>
        Effect.succeed({ swapTransaction: SAMPLE_SWAP_TX_B64, lastValidBlockHeight: 390_009_000 }),
      quoteRoundTripImpact: ({ tokenMint, inputMint, inputAmountRaw }) =>
        Effect.fail(
          new JupiterNoRoutesError({
            inputMint: inputMint ?? USDC_MINT,
            outputMint: tokenMint,
            amountRaw: String(inputAmountRaw ?? "10000000"),
            message: "no buy route",
          }),
        ),
    };

    const mockCgPort: CoinGeckoClientShape = {
      getMegafilterPools: () => Effect.succeed([]),
      getTokenTopTraders: () => Effect.succeed([]),
      getWalletPnl: (w) =>
        Effect.succeed({ walletAddress: w, totalRealizedPnlUsd: 0, totalUnrealizedPnlUsd: 0, totalTokens: 0, tokenStats: [] }),
      getWalletTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTrades: () => Effect.succeed({ trades: [], nextCursor: null }),
      getTokenTopHolders: (t) => Effect.succeed({ tokenAddress: t, lastUpdatedAt: null, holders: [] }),
      getTokensMulti: () => Effect.succeed([]),
      getTokenInfo: (t) =>
        Effect.succeed({
          address: t, symbol: null, name: null, decimals: null, imageUrl: null,
          coingeckoCoinId: null, gtScore: null, gtScoreDetails: null, websites: [], socials: {}, description: null,
        }),
      getPoolOhlcv: () => Effect.succeed([]),
      getWalletTransfers: () => Effect.succeed({ transfers: [], nextCursor: null }),
      getCoinsMarkets: () => Effect.succeed([]),
      getWalletBalances: (w) =>
        Effect.succeed({
          walletAddress: w,
          totalValueUsd: 5000,
          totalHoldings: 2,
          balances: [
            {
              rawAddress: SPYX_MINT,
              mint: SPYX_MINT,
              tokenType: "non_native",
              isNative: false,
              symbol: "SPYx",
              name: "SPDR S&P 500 xStock",
              decimals: null, // missing from CG -> MUST use mintAudit.decimals (8)!
              balanceRaw: null,
              balanceUi: 10.075, // 10.075 / 1.0075 * 10^8 = 1_000_000_000
              priceUsd: 500,
              valueUsd: 5037.5,
              h24PriceChangePercentage: 0.5,
              totalReserveInUsd: 2_000_000,
            },
            {
              rawAddress: SECURITIZE_FROZEN_MINT,
              mint: SECURITIZE_FROZEN_MINT,
              tokenType: "non_native",
              isNative: false,
              symbol: "NVDA",
              name: "Securitize NVDA",
              decimals: 8,
              balanceRaw: "100000000",
              balanceUi: 1,
              priceUsd: 120,
              valueUsd: 120,
              h24PriceChangePercentage: 0,
              totalReserveInUsd: null,
            },
          ],
        }),
    };

    const mockRpcEdge = Layer.succeed(
      SolanaRpcClient,
      SolanaRpcClient.of({
        getEpochAndSlot: () => Effect.succeed({ epoch: "900", slot: "390000000" }),
        getSolBalance: () => Effect.succeed({ lamports: 1_000_000_000n, sol: 1 }),
        getWalletTokenAccounts: () =>
          Effect.fail(new SolanaRpcError({ method: "getTokenAccountsByOwner", message: "429" })),
        auditMints: (mints) =>
          Effect.succeed(
            new Map(
              mints.map((m) => {
                if (m === SPYX_MINT) {
                  return [
                    m,
                    makeAudit({
                      mint: SPYX_MINT,
                      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                      tokenProgramLabel: "Token-2022",
                      decimals: 8,
                      scaledUiMultiplier: 1.0075,
                      curatedRwaAllowlisted: true,
                    }),
                  ];
                }
                if (m === SECURITIZE_FROZEN_MINT) {
                  return [
                    m,
                    makeAudit({
                      mint: SECURITIZE_FROZEN_MINT,
                      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
                      tokenProgramLabel: "Token-2022",
                      decimals: 8,
                      defaultAccountStateFrozen: true,
                      curatedRwaAllowlisted: false,
                    }),
                  ];
                }
                return [m, makeAudit({ mint: m })];
              }),
            ),
          ),
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () => Effect.succeed({ valid: false, owner: null }),
        findFirstSolFunder: (w) =>
          Effect.succeed({
            walletAddress: w, funderAddress: null, rootFunderAddress: null, hopChain: [],
            fundingSignature: null, fundingBlockTime: null, fundingLamports: null,
            historyTruncated: true, signaturesScanned: 0, method: "none",
          }),
        simulateSwapTransaction: () =>
          Effect.fail(new SolanaRpcError({ method: "simulateSwapTransaction", message: "unused" })),
      }),
    );

    const webEdge = createWebHandler(["http://localhost:3000"], {
      appConfig: Layer.succeed(AppConfig, {
        host: "127.0.0.1", port: 8787, corsOrigin: "http://localhost:3000", corsOrigins: ["http://localhost:3000"],
        coingeckoApiKey: undefined, solanaRpcUrl: "https://api.mainnet-beta.solana.com",
        jupiterApiBaseUrl: "https://lite-api.jup.ag", jupiterApiKey: undefined, jupiterMinSpacingMs: 0,
        dailyCoingeckoCreditBudget: 1000, dailyDiagnoseCreditBudget: 100, alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
      }),
      coinGecko: Layer.succeed(CoinGeckoClient, CoinGeckoClient.of(mockCgPort)),
      jupiter: Layer.succeed(JupiterClient, JupiterClient.of(mockJupEdge)),
      solanaRpc: mockRpcEdge,
      rateLimiter: RateLimiter.makeLayer({ generalMax: 50, expensiveMax: 50 }),
      seedOverride: {
        generatedAt: new Date().toISOString(),
        solanaEpoch: "900",
        solanaSlot: "390000000",
        pulse: {
          regime: "CHOPPY",
          conviction: 3,
          solPriceUsd: null, // forces resolveLiveSolPriceUsd Jupiter lookup!
          sol24hChangePct: null,
          activeAccumulationSwarms: 0,
          activeDistributionSwarms: 0,
          buySharePct: 50,
          updatedAt: new Date().toISOString(),
        },
        funnel: {
          scanned: 0, botsRejected: 0, negativePnlRejected: 0, insufficientSampleRejected: 0,
          sybilCollapsed: 0, provenTierA: 0, provenTierB: 0, provenTotal: 0,
        },
        wallets: [],
        swarms: [],
        proofWall: [],
        tape: [],
        rwas: [],
        diagnosticPresets: [],
      },
    });
    disposers.push(webEdge.dispose);

    // 4a. Empty priceImpactPct ("") on exact-raw sell -> UNMEASURED (NOT SAFE!), sellPriceImpactPct: null
    const rEmptyImpact = await webEdge.handler(
      new Request("http://localhost/v1/copyguard/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: EMPTY_IMPACT_MINT,
          inputMint: USDC_MINT,
          side: "sell",
          tokenAmountRaw: "5000000",
          amountUsd: 1,
        }),
      }),
    );
    expect(rEmptyImpact.status).toBe(200);
    const emptyImpactBody = (await rEmptyImpact.json()) as CopyGuardSimulateResponse;
    expect(emptyImpactBody.copyGuard.verdict).toBe("UNMEASURED");
    expect(emptyImpactBody.quote?.sellPriceImpactPct).toBeNull();
    expect(emptyImpactBody.copyGuard.sellBlocked).toBe(false);

    // 4b. SOL-settled audit with pulse.solPriceUsd === null and failing Jupiter 1 SOL -> USDC returns HTTP 503
    const rSol503 = await webEdge.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: SOL_NATIVE_MINT,
          tradeSizeUsd: 100,
        }),
      }),
    );
    expect(rSol503.status).toBe(503);

    // Once Jupiter 1 SOL -> USDC recovers, audit proceeds (200) instead of 503
    failSolPriceQuote = false;
    const rSolOk = await webEdge.handler(
      new Request("http://localhost/v1/copyguard/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenMint: VALID_MINT_CLEAN,
          inputMint: SOL_NATIVE_MINT,
          tradeSizeUsd: 100,
        }),
      }),
    );
    expect(rSolOk.status).toBe(200);

    // 4c. /v1/portfolio emits sellBlocked on every holding and uses mintAudit.decimals (8) when CG decimals is null
    const rPort = await webEdge.handler(new Request(`http://localhost/v1/portfolio/${TEST_WALLET}`));
    expect(rPort.status).toBe(200);
    const portBody = (await rPort.json()) as PortfolioResponse;
    const solRow = portBody.holdings.find((h) => h.mint === SOL_NATIVE_MINT);
    const spyxRow = portBody.holdings.find((h) => h.mint === SPYX_MINT);
    const nvdaRow = portBody.holdings.find((h) => h.mint === SECURITIZE_FROZEN_MINT);
    expect(solRow?.sellBlocked).toBe(false);
    expect(spyxRow?.decimals).toBe(8);
    expect(spyxRow?.balanceRaw).toBe("1000000000");
    expect(spyxRow?.sellBlocked).toBe(false);
    expect(spyxRow?.canQuickSell).toBe(true);
    expect(nvdaRow?.sellBlocked).toBe(true);
    expect(nvdaRow?.canQuickSell).toBe(false);
  });
});
