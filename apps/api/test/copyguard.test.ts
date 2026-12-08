import {
  computeBlockingToken2022Flags,
  maxRoundTripImpactBps,
  minReserveCents,
} from "@solaswarm/swarm-machine";
import { Effect, Layer, Redacted } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { createWebHandler } from "../src/app.ts";
import { AppConfig, DEFAULT_ALARM_INTERVAL_MS } from "../src/config.ts";
import { CURATED_RWA_ASSETS, evaluateCopyGuard } from "../src/domain/index.ts";
import { RateLimiter } from "../src/rate-limit.ts";
import { CoinGeckoClient, type CoinGeckoClientShape } from "../src/services/coingecko.ts";
import { JupiterClient, JupiterRequestError } from "../src/services/jupiter.ts";
import {
  SolanaRpcClient,
  SolanaRpcError,
  SPL_TOKEN_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  type MintAudit,
} from "../src/services/solana-rpc.ts";

const VALID_MINT_CLEAN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SECURITIZE_FROZEN_MINT = "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";
const NVDAX_CURATED_MINT = CURATED_RWA_ASSETS[0]!.mint;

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
});
