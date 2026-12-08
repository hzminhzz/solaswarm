import {
  computeBlockingToken2022Flags,
  maxRoundTripImpactBps,
  minReserveCents,
} from "@solaswarm/swarm-machine";
import { Effect, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { afterEach, describe, expect, it } from "vitest";
import { createWebHandler } from "../src/app.ts";
import { AppConfig, DEFAULT_ALARM_INTERVAL_MS, type AppConfigShape } from "../src/config.ts";
import {
  CURATED_RWA_ASSETS,
  evaluateCopyGuard,
  type CopyGuardAuditResponse,
  type CopyGuardSimulateResponse,
  type PortfolioResponse,
} from "../src/domain/index.ts";
import { RateLimiter } from "../src/rate-limit.ts";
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
  SolanaRpcClient,
  SolanaRpcError,
  SPL_TOKEN_PROGRAM_ADDRESS,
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
    permanentDelegate: null,
    pausable: false,
    paused: false,
    defaultAccountStateFrozen: false,
    scaledUiMultiplier: null,
    nonTransferable: false,
    transferHookProgramId: null,
    curatedRwaAllowlisted: false,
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
    expect(schemaBody.formalGuarantees.dafnyObligationsProved).toBe(130);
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
});
