import { getAddressDecoder } from "@solana/kit";
import { initial, SwarmFormationStore } from "@solaswarm/swarm-machine";
import { Cause, Effect, Exit, Layer, Redacted } from "effect";
import { describe, expect, it } from "vitest";
import {
  AppConfig,
  DEFAULT_ALARM_INTERVAL_MS,
  DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
  DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
  type AppConfigShape,
} from "../src/config.ts";
import seedSnapshotJson from "../src/data/solaswarm-seed.json" with { type: "json" };
import {
  CURATED_RWA_ASSETS,
  type DataOrigin,
  type LeaderboardWalletRow,
  type SolaSwarmSeedSnapshot,
} from "../src/domain/index.ts";
import {
  makeNeonHttpSqlClient,
  NeonSqlError,
  type NeonSqlClient,
  type NeonSqlQuery,
} from "../src/neon-sql.ts";
import {
  acquireNeonWorkerLock,
  CreditBudgetExceededError,
  makeCoinGeckoCreditGateLayer,
  makeNeonPersistenceRuntime,
  PersistenceConstraintError,
  releaseNeonWorkerLock,
  SwarmPersistence,
  type PersistedFormationRow,
  type PersistedPitCrucibleRow,
  type PersistedTokenFlowRow,
  type PersistedWalletRecord,
} from "../src/persistence.ts";
import {
  CoinGeckoClient,
  CoinGeckoCreditGate,
  SOL_NATIVE_MINT,
  type CoinGeckoClientShape,
  type MegafilterPool,
  type OnchainTradeRow,
} from "../src/services/coingecko.ts";
import {
  JupiterClient,
  USDC_MINT,
  type JupiterClientShape,
  type JupiterQuoteResponse,
} from "../src/services/jupiter.ts";
import {
  SolanaRpcClient,
  SPL_TOKEN_PROGRAM_ADDRESS,
  type FirstFunderResult,
  type MintAudit,
  type SolanaRpcClientShape,
} from "../src/services/solana-rpc.ts";
import { SwarmEngine } from "../src/services/swarm-engine.ts";
import { SingleFlight } from "../src/single-flight.ts";

const TEST_CONN = "postgresql://neondb_owner:supersecretpw@ep-test-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require";

function makeWalletRecord(
  address: string,
  origin: DataOrigin,
  skillScore: number,
  updatedAt: string = "2026-06-01T00:00:00.000Z",
): PersistedWalletRecord {
  const isProven = skillScore >= 55;
  const wallet: LeaderboardWalletRow = {
    walletAddress: address,
    label: null,
    tier: skillScore >= 70 ? "A" : "B",
    skillScore,
    proven: isProven,
    epistemicVerdict: isProven ? "ACTIVE_VERIFIED" : "FAIL",
    ledgerCoverageBps: 9_800,
    top1ConcentrationBps: 2_100,
    recentClosedLots14d: isProven ? 4 : 0,
    g2CurrencyPass: isProven,
    g2CurrencyStatus: isProven ? "PASS" : "FAIL",
    heldBagDrawdownBps: 150,
    heldBagMtmStatus: "VERIFIED",
    verifiedHeldUnrealizedPnlUsd: 1_200,
    unpricedHeldCostUsd: 0,
    measuredHoldSec: 7_200,
    decidedTokens: 12,
    winningTokens: 8,
    losingTokens: 4,
    winRate: 0.67,
    wilsonLowerBound: 0.42,
    realizedPnlUsd: 42_500,
    unrealizedPnlUsd: 1_200,
    profitFactor: 2.3,
    anomalousBps: 0,
    avgHoldSec: 7_200,
    tradesPerDay: 4,
    offDexTaintPct: 0,
    missingTailLossUsd: 0,
    portfolioValueUsd: 95_000,
    isMarketMakerOrArb: false,
    botSignals: [],
    rejectionReasons: [],
    leakArchetype: "clean_edge",
    funderAddress: "Funder1111111111111111111111111111111111111",
    rootFunderAddress: "Funder1111111111111111111111111111111111111",
    funderClusterId: `cluster:${address.slice(0, 6)}`,
    sourceTokenSymbol: "JUP",
    origin,
  };
  return {
    wallet,
    origin,
    discoveredAt: "2026-05-01T00:00:00.000Z",
    updatedAt,
  };
}

function makeFormationRow(formationKey: string): PersistedFormationRow {
  return {
    formationKey,
    tokenMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    poolAddress: "Pool111111111111111111111111111111111111111",
    dexId: "raydium",
    state: initial,
    seenWalletHashes: [101, 202],
    seenClusterHashes: [303, 404],
    walletAddresses: [
      "Wallet1111111111111111111111111111111111111",
      "Wallet2222222222222222222222222222222222222",
    ],
    currentPriceUsd: 1.25,
    copyGuardVerdict: "SAFE",
    updatedAt: "2026-06-01T00:00:00.000Z",
  };
}

function makeTokenFlow(
  flowId: string,
  bucket: "proven" | "bot",
  origin: DataOrigin,
  blockTs: number,
  volumeUsd: number = 1_500,
): PersistedTokenFlowRow {
  return {
    flowId,
    walletAddress: "Wallet1111111111111111111111111111111111111",
    tokenMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    tokenSymbol: "JUP",
    kind: "buy",
    volumeUsd,
    blockTs,
    origin,
    recordedAt: "2026-06-01T00:00:00.000Z",
    bucket,
  };
}

interface RecordedQueryCall {
  readonly sql: string;
  readonly params?: ReadonlyArray<unknown>;
}

interface CountingMockClient {
  readonly client: NeonSqlClient;
  readonly queryCalls: RecordedQueryCall[];
  readonly transactionCalls: Array<ReadonlyArray<NeonSqlQuery>>;
  readonly totalHttpCalls: () => number;
}

function createCountingMockClient(handlers?: {
  readonly onQuery?: (
    sql: string,
    params?: ReadonlyArray<unknown>,
  ) => Promise<ReadonlyArray<Record<string, unknown>>> | ReadonlyArray<Record<string, unknown>>;
  readonly onTransaction?: (
    queries: ReadonlyArray<NeonSqlQuery>,
  ) =>
    | Promise<ReadonlyArray<ReadonlyArray<Record<string, unknown>>>>
    | ReadonlyArray<ReadonlyArray<Record<string, unknown>>>;
}): CountingMockClient {
  const queryCalls: RecordedQueryCall[] = [];
  const transactionCalls: Array<ReadonlyArray<NeonSqlQuery>> = [];

  const client: NeonSqlClient = {
    query: async (sql, params) => {
      queryCalls.push({ sql, params });
      if (handlers?.onQuery) {
        return await handlers.onQuery(sql, params);
      }
      return [];
    },
    transaction: async (queries) => {
      transactionCalls.push(queries);
      if (handlers?.onTransaction) {
        return await handlers.onTransaction(queries);
      }
      return queries.map(() => []);
    },
  };

  return {
    client,
    queryCalls,
    transactionCalls,
    totalHttpCalls: () => queryCalls.length + transactionCalls.length,
  };
}

describe("makeNeonHttpSqlClient", () => {
  it("sends single queries to https://<host>/sql with Neon headers and parses rows", async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      requests.push({ url: String(input), init });
      return new Response(
        JSON.stringify({
          rows: [{ id: 1, symbol: "JUP" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const client = makeNeonHttpSqlClient(TEST_CONN, mockFetch);
    const rows = await client.query("SELECT id, symbol FROM tokens WHERE symbol = $1", ["JUP"]);

    expect(rows).toEqual([{ id: 1, symbol: "JUP" }]);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("https://ep-test-pooler.us-east-2.aws.neon.tech/sql");
    expect(requests[0]!.init?.method).toBe("POST");

    const headers = requests[0]!.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Neon-Connection-String"]).toBe(TEST_CONN);
    expect(headers["Neon-Array-Mode"]).toBe("false");
    expect(headers["Neon-Raw-Text-Output"]).toBe("false");

    const parsedBody = JSON.parse(String(requests[0]!.init?.body));
    expect(parsedBody).toEqual({
      query: "SELECT id, symbol FROM tokens WHERE symbol = $1",
      params: ["JUP"],
    });
  });

  it("sends batch transactions in a single HTTP request and skips network call when empty", async () => {
    let fetchCount = 0;
    let lastBody: unknown = null;
    const mockFetch: typeof fetch = async (_input, init) => {
      fetchCount += 1;
      lastBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          results: [{ rows: [{ a: 1 }] }, { rows: [{ b: 2 }, { b: 3 }] }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const client = makeNeonHttpSqlClient(TEST_CONN, mockFetch);
    const empty = await client.transaction([]);
    expect(empty).toEqual([]);
    expect(fetchCount).toBe(0);

    const results = await client.transaction([
      { query: "SELECT 1 AS a" },
      { query: "SELECT $1::int AS b", params: [2] },
    ]);

    expect(fetchCount).toBe(1);
    expect(lastBody).toEqual({
      queries: [
        { query: "SELECT 1 AS a", params: [] },
        { query: "SELECT $1::int AS b", params: [2] },
      ],
    });
    expect(results).toEqual([[{ a: 1 }], [{ b: 2 }, { b: 3 }]]);
  });

  it("maps non-2xx HTTP responses to NeonSqlError without leaking connection string", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          message: `proof_wall_entries is immutable (${TEST_CONN})`,
          code: "P0001",
          detail: "DELETE is forbidden",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );

    const client = makeNeonHttpSqlClient(TEST_CONN, mockFetch);
    let caught: unknown;
    try {
      await client.query("DELETE FROM proof_wall_entries");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NeonSqlError);
    const sqlErr = caught as NeonSqlError;
    expect(sqlErr.code).toBe("P0001");
    expect(sqlErr.status).toBe(400);
    expect(sqlErr.message).toContain("DELETE is forbidden");
    expect(sqlErr.message).not.toContain("supersecretpw");
    expect(sqlErr.message).not.toContain(TEST_CONN);
  });

  it("rejects invalid connection strings with NeonSqlError without leaking input", () => {
    for (const bad of [
      "not-a-url-supersecret",
      "https://ep-test.aws.neon.tech/neondb",
      "postgres:///only-path",
    ]) {
      let caught: unknown;
      try {
        makeNeonHttpSqlClient(bad);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(NeonSqlError);
      expect((caught as NeonSqlError).message).not.toContain("supersecret");
    }
  });

  it("redacts raw password, URL-decoded password, and unsanitized cause in transport/HTTP/JSON errors", async () => {
    const encodedConn =
      "postgresql://neondb_owner:p%40ss%21w0rdSecret@ep-test-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require";

    const transportFetch: typeof fetch = async () => {
      throw new Error(
        `connect ECONNREFUSED using ${encodedConn} pwd=p%40ss%21w0rdSecret decoded=p@ss!w0rdSecret`,
      );
    };
    const transportClient = makeNeonHttpSqlClient(encodedConn, transportFetch);
    let transportErr: unknown;
    try {
      await transportClient.query("SELECT 1");
    } catch (err) {
      transportErr = err;
    }
    expect(transportErr).toBeInstanceOf(NeonSqlError);
    const tSqlErr = transportErr as NeonSqlError;
    expect(tSqlErr.message).not.toContain("p%40ss%21w0rdSecret");
    expect(tSqlErr.message).not.toContain("p@ss!w0rdSecret");
    expect(tSqlErr.message).not.toContain(encodedConn);
    expect(typeof tSqlErr.cause).toBe("string");
    expect(String(tSqlErr.cause)).not.toContain("p%40ss%21w0rdSecret");
    expect(String(tSqlErr.cause)).not.toContain("p@ss!w0rdSecret");
    expect(String(tSqlErr.cause)).not.toContain(encodedConn);

    const badJsonFetch: typeof fetch = async () =>
      new Response(`not-json p@ss!w0rdSecret`, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const badJsonClient = makeNeonHttpSqlClient(encodedConn, badJsonFetch);
    let jsonErr: unknown;
    try {
      await badJsonClient.query("SELECT 1");
    } catch (err) {
      jsonErr = err;
    }
    expect(jsonErr).toBeInstanceOf(NeonSqlError);
    const jSqlErr = jsonErr as NeonSqlError;
    expect(typeof jSqlErr.cause).toBe("string");
    expect(String(jSqlErr.cause)).not.toContain("p@ss!w0rdSecret");
    expect(String(jSqlErr.cause)).not.toContain("p%40ss%21w0rdSecret");
  });
});

describe("makeNeonPersistenceRuntime & SwarmPersistence.neonPostgresLayer", () => {
  it("bootstraps all 9 tables in exact 1 transaction() call and serves warm reads with 0 extra HTTP calls", async () => {
    const todayUtc = new Date().toISOString().slice(0, 10);
    const sampleFormation = makeFormationRow("live:JUP:pool1");
    const sampleWallet = makeWalletRecord("Wallet1111111111111111111111111111111111111", "live", 88);
    const sampleFunder: FirstFunderResult = {
      walletAddress: "Wallet1111111111111111111111111111111111111",
      funderAddress: "Funder1111111111111111111111111111111111111",
      rootFunderAddress: "Funder1111111111111111111111111111111111111",
      hopChain: [
        "Wallet1111111111111111111111111111111111111",
        "Funder1111111111111111111111111111111111111",
      ],
      fundingSignature: "Sig1111111111111111111111111111111111111111",
      fundingBlockTime: 1_765_000_000,
      fundingLamports: "1000000000",
      historyTruncated: false,
      signaturesScanned: 12,
      method: "system_instruction",
    };

    const mock = createCountingMockClient({
      onTransaction: (queries) => {
        expect(queries).toHaveLength(9);
        return [
          // 1. swarm_formations (already-parsed JSONB object)
          [{ formation_key: sampleFormation.formationKey, payload_json: sampleFormation }],
          // 2. proof_wall_entries
          [
            {
              id: 7,
              formation_key: "live:JUP:pool1",
              origin: "live",
              token_mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
              symbol: "JUP",
              direction: "Accumulation",
              entry_price_micro_usd: 1_250_000,
              current_price_usd: 1.25,
              confirmed_at: 1_765_000_100,
              signal_hash: 42,
              independent_clusters: 3,
              pool_reserve_usd: 750_000,
              round_trip_impact_bps: 20,
              phase: "Confirmed",
              outcome_recorded: 0,
              outcome_return_bps: 0,
              unrealized_return_bps: 0,
              resolved_at: null,
            },
          ],
          // 3. wallets (stringified JSONB variant)
          [
            {
              wallet_address: sampleWallet.wallet.walletAddress,
              origin: "live",
              payload_json: JSON.stringify(sampleWallet.wallet),
              discovered_at: sampleWallet.discoveredAt,
              updated_at: sampleWallet.updatedAt,
            },
          ],
          // 4. coordinator_meta
          [{ meta_key: "tick_count", value_json: 14 }],
          // 5. proven_token_flows
          [
            {
              flow_id: "flow:proven:1",
              wallet_address: sampleWallet.wallet.walletAddress,
              token_mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
              token_symbol: "JUP",
              kind: "buy",
              volume_usd: 5_000,
              block_ts: 1_765_000_500,
              origin: "live",
              recorded_at: "2026-06-01T00:00:00.000Z",
            },
          ],
          // 6. wallet_token_flows
          [
            {
              flow_id: "flow:bot:1",
              wallet_address: "BotWallet1111111111111111111111111111111111",
              token_mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
              token_symbol: "JUP",
              kind: "sell",
              volume_usd: 900,
              block_ts: 1_765_000_400,
              origin: "live",
              recorded_at: "2026-06-01T00:00:00.000Z",
            },
          ],
          // 7. coingecko_credit_usage
          [{ day_utc: todayUtc, global_used: 25, diagnose_used: 6 }],
          // 8. funder_cache
          [{ wallet_address: sampleFunder.walletAddress, payload_json: sampleFunder }],
          // 9. pit_crucible_observations
          [
            {
              observation_id: "pit:sample:1",
              wallet_address: sampleWallet.wallet.walletAddress,
              epistemic_verdict: "ACTIVE_VERIFIED",
              token_mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
              token_symbol: "JUP",
              signal_ts: 1_765_000_500,
              t0_recorded_at: 1_765_000_505,
              t0_entry_out_raw: "800000000",
              t0_rt_impact_bps: 35,
              phase: "Open",
              h15m_status: "HPending",
              h15m_ts: null,
              h15m_exit_usdc_raw: null,
              h15m_net_return_bps: null,
              h4h_status: "HPending",
              h4h_ts: null,
              h4h_exit_usdc_raw: null,
              h4h_net_return_bps: null,
              h24h_status: "HPending",
              h24h_ts: null,
              h24h_exit_usdc_raw: null,
              h24h_net_return_bps: null,
            },
          ],
        ];
      },
    });

    const runtime = makeNeonPersistenceRuntime(mock.client);
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        expect(mock.transactionCalls).toHaveLength(1);
        expect(mock.queryCalls).toHaveLength(0);

        const formations = yield* persistence.listFormations();
        const proofWall = yield* persistence.listProofWall();
        const wallets = yield* persistence.listWallets();
        const tickCount = yield* persistence.getMeta<number>("tick_count");
        const flows = yield* persistence.listTokenFlows();
        const funder = yield* persistence.getFunderCache(sampleFunder.walletAddress);
        const credits = yield* persistence.getCreditUsage(todayUtc);
        const pitRows = yield* persistence.listPitCrucibleObservations();

        return { formations, proofWall, wallets, tickCount, flows, funder, credits, pitRows };
      }).pipe(Effect.provide(runtime.layer)),
    );

    expect(mock.transactionCalls).toHaveLength(1);
    expect(mock.queryCalls).toHaveLength(0);
    expect(result.formations).toHaveLength(1);
    expect(result.formations[0]!.formationKey).toBe(sampleFormation.formationKey);
    expect(result.proofWall).toHaveLength(1);
    expect(result.proofWall[0]!.id).toBe(7);
    expect(result.wallets).toHaveLength(1);
    expect(result.wallets[0]!.wallet.skillScore).toBe(88);
    expect(result.tickCount).toBe(14);
    expect(result.flows).toHaveLength(2);
    expect(result.flows[0]!.flowId).toBe("flow:proven:1");
    expect(result.funder?.rootFunderAddress).toBe(sampleFunder.rootFunderAddress);
    expect(result.credits).toEqual({ dayUtc: todayUtc, globalUsed: 25, diagnoseUsed: 6 });
    expect(result.pitRows).toHaveLength(1);
    expect(result.pitRows[0]!.observationId).toBe("pit:sample:1");
    expect(result.pitRows[0]!.epistemicVerdict).toBe("ACTIVE_VERIFIED");
  });

  it("batches upsertWallets into 1 UNNEST query, dedupes duplicate walletAddress, and preserves live over seed", async () => {
    const mock = createCountingMockClient();
    const runtime = makeNeonPersistenceRuntime(mock.client);

    const wDup = "WalletDup1111111111111111111111111111111111";
    const batch: ReadonlyArray<PersistedWalletRecord> = [
      makeWalletRecord(wDup, "live", 91, "2026-06-01T01:00:00.000Z"),
      makeWalletRecord("WalletTwo2222222222222222222222222222222222", "live", 82),
      makeWalletRecord("WalletThree33333333333333333333333333333333", "seed", 74),
      makeWalletRecord("WalletFour444444444444444444444444444444444", "live", 67),
      // Duplicate address with lower-precedence seed origin must NOT overwrite live or create duplicate UNNEST key
      makeWalletRecord(wDup, "seed", 40, "2026-06-01T02:00:00.000Z"),
    ];

    const wallets = await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        yield* persistence.upsertWallets(batch);
        return yield* persistence.listWallets();
      }).pipe(Effect.provide(runtime.layer)),
    );

    expect(mock.transactionCalls).toHaveLength(1); // bootstrap only
    expect(mock.queryCalls).toHaveLength(1); // exact 1 batched UNNEST query

    const call = mock.queryCalls[0]!;
    expect(call.sql).toContain("UNNEST(");
    expect(call.sql).toContain("WHERE EXCLUDED.origin = 'live' OR wallets.origin = 'seed'");

    const params = call.params!;
    expect(params).toHaveLength(14);
    const addresses = params[0] as ReadonlyArray<string>;
    const origins = params[1] as ReadonlyArray<string>;
    const skillScores = params[4] as ReadonlyArray<number>;
    const verdicts = params[9] as ReadonlyArray<string>;
    const coverages = params[10] as ReadonlyArray<number>;
    const concentrations = params[11] as ReadonlyArray<number>;
    const recent14d = params[12] as ReadonlyArray<number>;
    const drawdowns = params[13] as ReadonlyArray<number | null>;
    expect(addresses).toHaveLength(4);
    expect(new Set(addresses).size).toBe(4);
    const dupIdx = addresses.indexOf(wDup);
    expect(origins[dupIdx]).toBe("live");
    expect(skillScores[dupIdx]).toBe(91);
    expect(verdicts[dupIdx]).toBe("ACTIVE_VERIFIED");
    expect(coverages[dupIdx]).toBe(9_800);
    expect(concentrations[dupIdx]).toBe(2_100);
    expect(recent14d[dupIdx]).toBe(4);
    expect(drawdowns[dupIdx]).toBe(150);

    expect(wallets).toHaveLength(4);
    expect(wallets[0]!.wallet.walletAddress).toBe(wDup);
    expect(wallets[0]!.origin).toBe("live");
    expect(wallets[0]!.wallet.skillScore).toBe(91);
  });

  it("batches recordTokenFlows (50 proven + 50 bot with duplicates) in 1 transaction() call with ZERO DELETE queries", async () => {
    const mock = createCountingMockClient();
    const runtime = makeNeonPersistenceRuntime(mock.client);

    const rows: PersistedTokenFlowRow[] = [];
    for (let i = 0; i < 49; i++) {
      rows.push(makeTokenFlow(`proven:${i}`, "proven", "live", 1_765_000_000 + i));
    }
    // 50th proven row duplicates proven:0 with seed origin (must be deduped and live kept)
    rows.push(makeTokenFlow("proven:0", "proven", "seed", 1_765_000_000, 10));

    for (let i = 0; i < 49; i++) {
      rows.push(makeTokenFlow(`bot:${i}`, "bot", "live", 1_765_000_100 + i));
    }
    // 50th bot row duplicates bot:0 with seed origin (must be deduped and live kept)
    rows.push(makeTokenFlow("bot:0", "bot", "seed", 1_765_000_100, 10));

    expect(rows).toHaveLength(100);

    const listed = await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        yield* persistence.recordTokenFlows(rows);
        return yield* persistence.listTokenFlows();
      }).pipe(Effect.provide(runtime.layer)),
    );

    // 1 bootstrap transaction + 1 recordTokenFlows transaction; 0 standalone queries
    expect(mock.transactionCalls).toHaveLength(2);
    expect(mock.queryCalls).toHaveLength(0);

    const flowTx = mock.transactionCalls[1]!;
    expect(flowTx).toHaveLength(2);
    for (const q of flowTx) {
      expect(q.query).toContain("UNNEST(");
      expect(q.query.toUpperCase()).not.toContain("DELETE");
    }

    const provenIds = flowTx[0]!.params![0] as ReadonlyArray<string>;
    const provenOrigins = flowTx[0]!.params![7] as ReadonlyArray<string>;
    const botIds = flowTx[1]!.params![0] as ReadonlyArray<string>;
    const botOrigins = flowTx[1]!.params![7] as ReadonlyArray<string>;

    expect(provenIds).toHaveLength(49);
    expect(new Set(provenIds).size).toBe(49);
    expect(provenOrigins[provenIds.indexOf("proven:0")]).toBe("live");

    expect(botIds).toHaveLength(49);
    expect(new Set(botIds).size).toBe(49);
    expect(botOrigins[botIds.indexOf("bot:0")]).toBe("live");

    expect(listed).toHaveLength(98);
  });

  it("batches consumeCredits when flushCreditsImmediately=false (0 HTTP calls for 12 calls, 1 HTTP call on flush)", async () => {
    const mock = createCountingMockClient({
      onQuery: (sql, params) => {
        if (sql.includes("INSERT INTO coingecko_credit_usage")) {
          return [
            {
              day_utc: params?.[0] ?? "2026-06-01",
              global_used: params?.[1] ?? 0,
              diagnose_used: params?.[2] ?? 0,
            },
          ];
        }
        return [];
      },
    });
    const runtime = makeNeonPersistenceRuntime(mock.client, {
      flushCreditsImmediately: false,
    });

    const day = "2026-06-01";
    const outcome = await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        const limits = { globalLimit: 20, diagnoseLimit: 5 };

        // 10 global calls (1 credit each) + 2 diagnose calls (2 credits each) = 12 calls, 14 global, 4 diagnose
        for (let i = 0; i < 10; i++) {
          yield* persistence.consumeCredits(1, "global", limits, day);
        }
        yield* persistence.consumeCredits(2, "diagnose", limits, day);
        yield* persistence.consumeCredits(2, "diagnose", limits, day);

        // Excess diagnose call fails locally without touching Neon
        const diagnoseExcessExit = yield* Effect.exit(
          persistence.consumeCredits(2, "diagnose", limits, day),
        );
        // Excess global call fails locally without touching Neon
        const globalExcessExit = yield* Effect.exit(
          persistence.consumeCredits(10, "global", limits, day),
        );

        const usageBeforeFlush = yield* persistence.getCreditUsage(day);
        const queryCountBeforeFlush = mock.queryCalls.length;

        yield* runtime.flushPendingCredits();
        const queryCountAfterFirstFlush = mock.queryCalls.length;

        // Second flush with no new deltas executes 0 HTTP calls
        yield* runtime.flushPendingCredits();
        const queryCountAfterSecondFlush = mock.queryCalls.length;

        return {
          diagnoseExcessExit,
          globalExcessExit,
          usageBeforeFlush,
          queryCountBeforeFlush,
          queryCountAfterFirstFlush,
          queryCountAfterSecondFlush,
        };
      }).pipe(Effect.provide(runtime.layer)),
    );

    expect(outcome.queryCountBeforeFlush).toBe(0);
    expect(outcome.queryCountAfterFirstFlush).toBe(1);
    expect(outcome.queryCountAfterSecondFlush).toBe(1);
    expect(outcome.usageBeforeFlush).toEqual({
      dayUtc: day,
      globalUsed: 14,
      diagnoseUsed: 4,
    });

    expect(Exit.isFailure(outcome.diagnoseExcessExit)).toBe(true);
    if (Exit.isFailure(outcome.diagnoseExcessExit)) {
      const err = Cause.findErrorOption(outcome.diagnoseExcessExit.cause);
      expect(err._tag).toBe("Some");
      if (err._tag === "Some") {
        expect(err.value).toBeInstanceOf(CreditBudgetExceededError);
        expect(err.value.bucket).toBe("diagnose");
      }
    }

    expect(Exit.isFailure(outcome.globalExcessExit)).toBe(true);
    if (Exit.isFailure(outcome.globalExcessExit)) {
      const err = Cause.findErrorOption(outcome.globalExcessExit.cause);
      expect(err._tag).toBe("Some");
      if (err._tag === "Some") {
        expect(err.value).toBeInstanceOf(CreditBudgetExceededError);
        expect(err.value.bucket).toBe("global");
      }
    }

    const flushCall = mock.queryCalls[0]!;
    expect(flushCall.sql).toContain("INSERT INTO coingecko_credit_usage");
    expect(flushCall.params?.slice(0, 3)).toEqual([day, 14, 4]);
  });

  it("enforces atomic immediate consumeCredits via neonPostgresLayer when flushCreditsImmediately=true", async () => {
    let dbGlobal = 0;
    let dbDiagnose = 0;
    const mock = createCountingMockClient({
      onQuery: (sql, params) => {
        if (sql.includes("INSERT INTO coingecko_credit_usage")) {
          const dayUtc = String(params?.[0]);
          const deltaGlobal = Number(params?.[1]);
          const deltaDiag = Number(params?.[2]);
          const globalLimit = Number(params?.[3]);
          const diagLimit = Number(params?.[4]);
          if (
            dbGlobal + deltaGlobal <= globalLimit &&
            (deltaDiag === 0 || dbDiagnose + deltaDiag <= diagLimit)
          ) {
            dbGlobal += deltaGlobal;
            dbDiagnose += deltaDiag;
            return [{ day_utc: dayUtc, global_used: dbGlobal, diagnose_used: dbDiagnose }];
          }
          return [];
        }
        return [];
      },
    });

    const layer = SwarmPersistence.neonPostgresLayer(mock.client);
    const { first, secondExit } = await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        const first = yield* persistence.consumeCredits(
          3,
          "diagnose",
          { globalLimit: 10, diagnoseLimit: 4 },
          "2026-06-02",
        );
        const secondExit = yield* Effect.exit(
          persistence.consumeCredits(
            2,
            "diagnose",
            { globalLimit: 10, diagnoseLimit: 4 },
            "2026-06-02",
          ),
        );
        return { first, secondExit };
      }).pipe(Effect.provide(layer)),
    );

    expect(first).toEqual({ dayUtc: "2026-06-02", globalUsed: 3, diagnoseUsed: 3 });
    expect(Exit.isFailure(secondExit)).toBe(true);
    if (Exit.isFailure(secondExit)) {
      const err = Cause.findErrorOption(secondExit.cause);
      expect(err._tag).toBe("Some");
      if (err._tag === "Some") {
        expect(err.value).toBeInstanceOf(CreditBudgetExceededError);
        expect(err.value.bucket).toBe("diagnose");
      }
    }
  });

  it("maps Proof Wall Postgres trigger errors on delete and tamper attempts to PersistenceConstraintError", async () => {
    const mock = createCountingMockClient({
      onQuery: (sql) => {
        if (sql.startsWith("DELETE FROM proof_wall_entries")) {
          throw new NeonSqlError({
            message: "proof_wall_entries is immutable: DELETE is forbidden",
            code: "P0001",
            status: 400,
          });
        }
        if (sql.includes("SET entry_price_micro_usd")) {
          throw new NeonSqlError({
            message: "proof_wall_entries is write-once: immutable fields cannot be modified",
            code: "P0001",
            status: 400,
          });
        }
        if (sql.includes("SET id =")) {
          throw new NeonSqlError({
            message: "proof_wall_entries is write-once: immutable fields cannot be modified",
            code: "P0001",
            status: 400,
          });
        }
        return [];
      },
    });

    const runtime = makeNeonPersistenceRuntime(mock.client);
    const { deleteExit, tamperPriceExit, tamperIdExit } = await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        const deleteExit = yield* Effect.exit(
          persistence.attemptDeleteProofWallEntry("live:JUP:1"),
        );
        const tamperPriceExit = yield* Effect.exit(
          persistence.attemptTamperProofWallEntry("live:JUP:1", 999_999),
        );
        const tamperIdExit = yield* Effect.exit(
          persistence.attemptTamperProofWallId("live:JUP:1", 42),
        );
        return { deleteExit, tamperPriceExit, tamperIdExit };
      }).pipe(Effect.provide(runtime.layer)),
    );

    for (const [exit, op] of [
      [deleteExit, "attemptDeleteProofWallEntry"],
      [tamperPriceExit, "attemptTamperProofWallEntry"],
      [tamperIdExit, "attemptTamperProofWallId"],
    ] as const) {
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const err = Cause.findErrorOption(exit.cause);
        expect(err._tag).toBe("Some");
        if (err._tag === "Some") {
          expect(err.value).toBeInstanceOf(PersistenceConstraintError);
          expect(err.value.operation).toBe(op);
          expect(err.value.cause).toBeInstanceOf(NeonSqlError);
        }
      }
    }
  });

  it("acquires and releases Neon worker locks in 1 query each", async () => {
    let currentHolder: string | null = null;
    const mock = createCountingMockClient({
      onQuery: (sql, params) => {
        if (sql.includes("INSERT INTO worker_locks")) {
          const holder = String(params?.[1]);
          if (currentHolder === null || currentHolder === holder) {
            currentHolder = holder;
            return [{ holder }];
          }
          return [];
        }
        if (sql.includes("DELETE FROM worker_locks")) {
          const holder = String(params?.[1]);
          if (currentHolder === holder) {
            currentHolder = null;
          }
          return [];
        }
        return [];
      },
    });

    const firstAcquire = await acquireNeonWorkerLock(mock.client, "cron:tick", "worker-a", 60_000);
    expect(firstAcquire).toBe(true);
    expect(mock.queryCalls).toHaveLength(1);
    expect(mock.queryCalls[0]!.sql).toContain("INSERT INTO worker_locks");

    const contendedAcquire = await acquireNeonWorkerLock(
      mock.client,
      "cron:tick",
      "worker-b",
      60_000,
    );
    expect(contendedAcquire).toBe(false);
    expect(mock.queryCalls).toHaveLength(2);

    await releaseNeonWorkerLock(mock.client, "cron:tick", "worker-a");
    expect(mock.queryCalls).toHaveLength(3);
    expect(mock.queryCalls[2]!.sql).toContain("DELETE FROM worker_locks");

    const reacquired = await acquireNeonWorkerLock(mock.client, "cron:tick", "worker-b", 60_000);
    expect(reacquired).toBe(true);
    expect(mock.queryCalls).toHaveLength(4);
  });

  it("reclaims expired Neon worker locks via locked_until_ms < $4 SQL predicate", async () => {
    let lockState: { holder: string; lockedUntilMs: number } | null = null;
    const mock = createCountingMockClient({
      onQuery: (sql, params) => {
        if (sql.includes("INSERT INTO worker_locks")) {
          const holder = String(params?.[1]);
          const nextUntil = Number(params?.[2]);
          const nowMs = Number(params?.[3]);
          if (
            lockState === null ||
            lockState.lockedUntilMs < nowMs ||
            lockState.holder === holder
          ) {
            lockState = { holder, lockedUntilMs: nextUntil };
            return [{ holder }];
          }
          return [];
        }
        return [];
      },
    });

    const acquiredA = await acquireNeonWorkerLock(mock.client, "cron_tick", "worker-a", 55_000);
    expect(acquiredA).toBe(true);
    const callA = mock.queryCalls[0]!;
    expect(callA.sql).toContain("WHERE worker_locks.locked_until_ms < $4 OR worker_locks.holder = $2");
    expect(callA.params).toHaveLength(4);
    expect(Number(callA.params![2]) - Number(callA.params![3])).toBe(55_000);

    // Still active lease blocks worker-b
    const blockedB = await acquireNeonWorkerLock(mock.client, "cron_tick", "worker-b", 55_000);
    expect(blockedB).toBe(false);

    // Force lease expiry strictly before $4 (nowMs)
    lockState = { holder: "worker-a", lockedUntilMs: Date.now() - 1_000 };
    const reclaimedB = await acquireNeonWorkerLock(mock.client, "cron_tick", "worker-b", 55_000);
    expect(reclaimedB).toBe(true);
    expect(lockState?.holder).toBe("worker-b");
  });

  it("flushes buffered cron writes across all tables in 1 transaction() with 0 DELETEs and 0 no-op HTTP calls", async () => {
    const mock = createCountingMockClient();
    const runtime = makeNeonPersistenceRuntime(mock.client, {
      batchWrites: true,
      flushCreditsImmediately: false,
    });

    const wallet = makeWalletRecord("WalletBatch11111111111111111111111111111111", "live", 92);
    const formation = makeFormationRow("live:JUP:batch1");
    const funder: FirstFunderResult = {
      walletAddress: wallet.wallet.walletAddress,
      funderAddress: "FunderBatch11111111111111111111111111111111",
      rootFunderAddress: "FunderBatch11111111111111111111111111111111",
      hopChain: [wallet.wallet.walletAddress, "FunderBatch11111111111111111111111111111111"],
      fundingSignature: "SigBatch1",
      fundingBlockTime: 1_765_000_000,
      fundingLamports: "1000000000",
      historyTruncated: false,
      signaturesScanned: 5,
      method: "system_instruction",
    };

    await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        expect(mock.totalHttpCalls()).toBe(1); // bootstrap tx only

        yield* persistence.saveFormation(formation);
        yield* persistence.setMeta("tick_count", 7);
        yield* persistence.setFunderCache(funder);
        yield* persistence.upsertWallets([wallet]);
        yield* persistence.recordTokenFlows([
          makeTokenFlow("live:p1", "proven", "live", 1_765_000_100),
          makeTokenFlow("live:b1", "bot", "live", 1_765_000_200),
        ]);
        yield* persistence.consumeCredits(
          3,
          "global",
          { globalLimit: 100, diagnoseLimit: 20 },
          "2026-06-05",
        );

        // Zero Neon HTTP calls during buffered mutations
        expect(mock.totalHttpCalls()).toBe(1);

        yield* runtime.flushPendingWrites();
        // Exact 1 single transaction() call for all 7 tables
        expect(mock.transactionCalls).toHaveLength(2);
        expect(mock.queryCalls).toHaveLength(0);

        const flushTx = mock.transactionCalls[1]!;
        expect(flushTx).toHaveLength(7);
        for (const q of flushTx) {
          expect(q.query).toContain("UNNEST(");
          expect(q.query.toUpperCase()).not.toContain("DELETE");
        }

        // Second flush when buffers are clean executes 0 Neon HTTP calls
        yield* runtime.flushPendingWrites();
        expect(mock.transactionCalls).toHaveLength(2);
        expect(mock.queryCalls).toHaveLength(0);
      }).pipe(Effect.provide(runtime.layer)),
    );
  });

  it("buffers PIT Crucible inserts & updates inside flushPendingWrites single transaction and maps trigger errors", async () => {
    const mock = createCountingMockClient({
      onQuery: (sql) => {
        if (sql.includes("DELETE FROM pit_crucible_observations")) {
          throw new NeonSqlError({
            message: "pit_crucible_observations rows cannot be deleted (append-only PIT ledger)",
          });
        }
        if (sql.includes("UPDATE pit_crucible_observations")) {
          throw new NeonSqlError({
            message: "pit_crucible_observations write-once fields cannot be modified",
          });
        }
        return [];
      },
    });
    const runtime = makeNeonPersistenceRuntime(mock.client, {
      batchWrites: true,
      flushCreditsImmediately: false,
    });

    const obs: PersistedPitCrucibleRow = {
      observationId: "pit:batch:1",
      walletAddress: "WalletBatch11111111111111111111111111111111",
      epistemicVerdict: "ACTIVE_VERIFIED",
      tokenMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
      tokenSymbol: "JUP",
      signalTs: 1_765_000_000,
      t0RecordedAt: 1_765_000_005,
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
      clock: 1_765_000_005,
    };
    const obsResolved15m: PersistedPitCrucibleRow = {
      ...obs,
      h15mStatus: "HQuoted",
      h15mTs: 1_765_001_000,
      h15mExitUsdcRaw: 2_050_000_000,
      h15mNetReturnBps: 250,
      clock: 1_765_001_000,
    };

    await Effect.runPromise(
      Effect.gen(function* () {
        const persistence = yield* SwarmPersistence;
        expect(mock.totalHttpCalls()).toBe(1); // bootstrap only

        // Insert + update buffered in memory -> 0 extra HTTP calls until flush
        yield* persistence.insertPitCrucibleObservation(obs);
        yield* persistence.updatePitCrucibleObservation(obsResolved15m);
        expect(mock.totalHttpCalls()).toBe(1);

        const listed = yield* persistence.listPitCrucibleObservations();
        expect(listed).toHaveLength(1);
        expect(listed[0]!.h15mStatus).toBe("HQuoted");
        expect(listed[0]!.h15mNetReturnBps).toBe(250);

        yield* runtime.flushPendingWrites();
        expect(mock.transactionCalls).toHaveLength(2);
        expect(mock.queryCalls).toHaveLength(0);

        const flushTx = mock.transactionCalls[1]!;
        expect(flushTx).toHaveLength(1);
        expect(flushTx[0]!.query).toContain("INSERT INTO pit_crucible_observations");
        expect(flushTx[0]!.query).toContain("UNNEST(");

        // Reject horizon timestamp exceeding clock (Dafny invariant ts <= clock)
        const badClockExit = yield* Effect.exit(
          persistence.updatePitCrucibleObservation({
            ...obsResolved15m,
            h4hStatus: "HUnroutable",
            h4hTs: 1_765_015_000,
            h4hExitUsdcRaw: null,
            h4hNetReturnBps: -10_000,
            clock: obsResolved15m.clock,
          }),
        );
        expect(Exit.isFailure(badClockExit)).toBe(true);

        // Subsequent update on already-flushed row flushes via UPDATE ... FROM UNNEST
        const obs4h: PersistedPitCrucibleRow = {
          ...obsResolved15m,
          h4hStatus: "HUnroutable",
          h4hTs: 1_765_015_000,
          h4hExitUsdcRaw: null,
          h4hNetReturnBps: -10_000,
          clock: 1_765_015_000,
        };
        yield* persistence.updatePitCrucibleObservation(obs4h);
        expect(mock.transactionCalls).toHaveLength(2);
        yield* runtime.flushPendingWrites();
        expect(mock.transactionCalls).toHaveLength(3);
        const updateTx = mock.transactionCalls[2]!;
        expect(updateTx).toHaveLength(1);
        expect(updateTx[0]!.query).toContain("UPDATE pit_crucible_observations");
        expect(updateTx[0]!.query).toContain("UNNEST(");

        // Trigger enforcement maps NeonSqlError to PersistenceConstraintError
        const deleteExit = yield* Effect.exit(
          persistence.attemptDeletePitCrucibleObservation(obs.observationId),
        );
        expect(Exit.isFailure(deleteExit)).toBe(true);
        if (Exit.isFailure(deleteExit)) {
          expect(Cause.squash(deleteExit.cause)).toBeInstanceOf(PersistenceConstraintError);
        }

        const tamperExit = yield* Effect.exit(
          persistence.attemptTamperPitCrucibleObservation(obs.observationId, {
            t0RtImpactBps: 0,
          }),
        );
        expect(Exit.isFailure(tamperExit)).toBe(true);
        if (Exit.isFailure(tamperExit)) {
          expect(Cause.squash(tamperExit.cause)).toBeInstanceOf(PersistenceConstraintError);
        }
      }).pipe(Effect.provide(runtime.layer)),
    );
  });
});

describe("SwarmEngine + Neon buffered cron subrequest ceiling", () => {
  const addressDecoder = getAddressDecoder();
  function makeValidSolanaAddress(seedByte: number, saltByte: number = 1): string {
    const bytes = new Uint8Array(32);
    bytes[0] = saltByte;
    bytes[1] = seedByte;
    for (let i = 2; i < 32; i++) {
      bytes[i] = (seedByte * 31 + saltByte * 17 + i) & 0xff;
    }
    return addressDecoder.decode(bytes);
  }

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

  it("keeps Neon HTTP calls <= 6 and total HTTP subrequests <= 29 across Paired Phase 0+1, Phase 2, and Phase 3 (150 trades + promotion)", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const recentIso = (offsetSec: number) => new Date((nowSec - offsetSec) * 1000).toISOString();

    // 6 distinct hot pools (4 scanned in Phase 0, 2 scanned in Phase 3)
    const hotPools: MegafilterPool[] = Array.from({ length: 6 }, (_, i) => {
      const mint = makeValidSolanaAddress(10 + i, 2);
      const poolAddr = makeValidSolanaAddress(30 + i, 3);
      return {
        id: `pool-${i}`,
        poolAddress: poolAddr,
        name: `HotToken${i} / USDC`,
        dexId: "orca",
        baseTokenMint: mint,
        baseTokenSymbol: `HOT${i}`,
        baseTokenName: `Hot Token ${i}`,
        baseTokenDecimals: 6,
        quoteTokenMint: USDC_MINT,
        baseTokenPriceUsd: 2.5 + i * 0.25,
        reserveInUsd: 1_200_000 + i * 100_000,
        volume24hUsd: 800_000 + i * 50_000,
        fdvUsd: 25_000_000,
        marketCapUsd: 15_000_000,
        poolCreatedAt: recentIso(86_400 * 30),
        buys24h: 350,
        sells24h: 210,
        buyers24h: 140,
        sellers24h: 95,
      };
    });

    // 6 initial proven wallets with 6 distinct independent funder clusters
    const initialProvenAddresses = Array.from({ length: 6 }, (_, i) =>
      makeValidSolanaAddress(50 + i, 4),
    );
    const initialProvenWallets = new Map<string, PersistedWalletRecord>();
    for (let i = 0; i < initialProvenAddresses.length; i++) {
      const addr = initialProvenAddresses[i]!;
      const funderAddr = makeValidSolanaAddress(70 + i, 5);
      const base = makeWalletRecord(addr, "live", 85 + i, recentIso(600));
      initialProvenWallets.set(addr, {
        ...base,
        wallet: {
          ...base.wallet,
          proven: true,
          tier: "A",
          decidedTokens: 24,
          winningTokens: 18,
          losingTokens: 6,
          winRate: 0.75,
          skillScore: 1_650 + i * 40,
          tradesPerDay: 4 + i,
          funderAddress: funderAddr,
          rootFunderAddress: funderAddr,
          funderClusterId: `cluster:${funderAddr}`,
          scoredAt: recentIso(600),
        },
      });
    }

    // 5 unseen discovery candidates for Phase 2
    const phase2Candidates = Array.from({ length: 5 }, (_, i) =>
      makeValidSolanaAddress(90 + i, 6),
    );

    // Stateful in-memory Neon mock DB that persists flushed transactions across cron invocations
    // Pre-seeded with initial seed proof wall rows (steady-state initialized Neon DB)
    const defaultSeed = seedSnapshotJson as unknown as SolaSwarmSeedSnapshot;
    const dbFormations = new Map<string, PersistedFormationRow>();
    const dbProofWall: Array<Record<string, unknown>> = defaultSeed.proofWall.map((entry, idx) => ({
      id: idx + 1,
      formation_key: entry.formationKey,
      origin: "seed",
      token_mint: entry.tokenMint,
      symbol: entry.symbol,
      direction: entry.direction,
      entry_price_micro_usd: entry.entryPriceMicroUsd,
      current_price_usd: entry.currentPriceUsd,
      confirmed_at: entry.confirmedAt,
      signal_hash: entry.signalHash,
      independent_clusters: entry.independentClusters,
      pool_reserve_usd: entry.poolReserveUsd,
      round_trip_impact_bps: entry.roundTripImpactBps,
      phase: entry.phase,
      outcome_recorded: entry.outcomeRecorded ? 1 : 0,
      outcome_return_bps: entry.outcomeReturnBps,
      unrealized_return_bps: entry.unrealizedReturnBps ?? 0,
      resolved_at: entry.resolvedAt,
    }));
    const dbWallets = new Map<string, PersistedWalletRecord>(initialProvenWallets);
    const dbMeta = new Map<string, unknown>();
    const dbProvenFlows = new Map<string, Record<string, unknown>>();
    const dbBotFlows = new Map<string, Record<string, unknown>>();
    const dbCredits = new Map<string, { global_used: number; diagnose_used: number }>();
    const dbFunders = new Map<string, FirstFunderResult>();
    const dbPitCrucible = new Map<string, Record<string, unknown>>();
    let proofWallSeq = dbProofWall.length + 1;
    let lockHolder: string | null = null;

    let invocationNeonHttp = 0;
    let invocationUpstreamHttp = 0;
    const allFlushTransactions: Array<ReadonlyArray<NeonSqlQuery>> = [];

    const neonClient: NeonSqlClient = {
      query: async (sql, params = []) => {
        invocationNeonHttp += 1;
        if (sql.includes("INSERT INTO worker_locks")) {
          const holder = String(params[1]);
          if (lockHolder === null || lockHolder === holder) {
            lockHolder = holder;
            return [{ holder }];
          }
          return [];
        }
        if (sql.includes("DELETE FROM worker_locks")) {
          const holder = String(params[1]);
          if (lockHolder === holder) {
            lockHolder = null;
          }
          return [];
        }
        if (sql.includes("INSERT INTO proof_wall_entries")) {
          const row: Record<string, unknown> = {
            id: proofWallSeq++,
            formation_key: params[0],
            origin: params[1],
            token_mint: params[2],
            symbol: params[3],
            direction: params[4],
            entry_price_micro_usd: params[5],
            current_price_usd: params[6],
            confirmed_at: params[7],
            signal_hash: params[8],
            independent_clusters: params[9],
            pool_reserve_usd: params[10],
            round_trip_impact_bps: params[11],
            phase: params[12],
            outcome_recorded: params[13],
            outcome_return_bps: params[14],
            unrealized_return_bps: params[15],
            resolved_at: params[16],
          };
          dbProofWall.push(row);
          return [row];
        }
        return [];
      },
      transaction: async (queries) => {
        invocationNeonHttp += 1;
        // Bootstrap transaction (9 SELECT statements)
        if (queries.length === 9 && queries[0]!.query.startsWith("SELECT formation_key")) {
          const todayUtc = String(queries[6]!.params?.[0] ?? new Date().toISOString().slice(0, 10));
          const credit = dbCredits.get(todayUtc);
          return [
            [...dbFormations.values()].map((f) => ({
              formation_key: f.formationKey,
              payload_json: f,
            })),
            [...dbProofWall],
            [...dbWallets.values()].map((w) => ({
              wallet_address: w.wallet.walletAddress,
              origin: w.origin,
              payload_json: w.wallet,
              discovered_at: w.discoveredAt,
              updated_at: w.updatedAt,
            })),
            [...dbMeta.entries()].map(([meta_key, value_json]) => ({ meta_key, value_json })),
            [...dbProvenFlows.values()],
            [...dbBotFlows.values()],
            credit
              ? [{ day_utc: todayUtc, global_used: credit.global_used, diagnose_used: credit.diagnose_used }]
              : [],
            [...dbFunders.values()].map((f) => ({
              wallet_address: f.walletAddress,
              payload_json: f,
            })),
            [...dbPitCrucible.values()],
          ];
        }

        // Flush transaction
        allFlushTransactions.push(queries);
        return queries.map((q) => {
          const p = q.params ?? [];
          if (q.query.includes("INSERT INTO swarm_formations")) {
            const keys = p[0] as string[];
            const payloads = p[1] as string[];
            for (let i = 0; i < keys.length; i++) {
              dbFormations.set(keys[i]!, JSON.parse(payloads[i]!) as PersistedFormationRow);
            }
          } else if (q.query.includes("INSERT INTO coordinator_meta")) {
            const keys = p[0] as string[];
            const vals = p[1] as string[];
            for (let i = 0; i < keys.length; i++) {
              dbMeta.set(keys[i]!, JSON.parse(vals[i]!));
            }
          } else if (q.query.includes("INSERT INTO funder_cache")) {
            const addrs = p[0] as string[];
            const payloads = p[1] as string[];
            for (let i = 0; i < addrs.length; i++) {
              dbFunders.set(addrs[i]!, JSON.parse(payloads[i]!) as FirstFunderResult);
            }
          } else if (q.query.includes("INSERT INTO wallets")) {
            const addrs = p[0] as string[];
            const origins = p[1] as DataOrigin[];
            const payloads = p[6] as string[];
            const disc = p[7] as string[];
            const upd = p[8] as string[];
            for (let i = 0; i < addrs.length; i++) {
              dbWallets.set(addrs[i]!, {
                wallet: JSON.parse(payloads[i]!) as LeaderboardWalletRow,
                origin: origins[i]!,
                discoveredAt: disc[i]!,
                updatedAt: upd[i]!,
              });
            }
          } else if (q.query.includes("INSERT INTO proven_token_flows")) {
            const ids = p[0] as string[];
            const wallets = p[1] as string[];
            const mints = p[2] as string[];
            const symbols = p[3] as string[];
            const kinds = p[4] as string[];
            const vols = p[5] as number[];
            const tss = p[6] as number[];
            const origins = p[7] as string[];
            const recs = p[8] as string[];
            for (let i = 0; i < ids.length; i++) {
              dbProvenFlows.set(ids[i]!, {
                flow_id: ids[i],
                wallet_address: wallets[i],
                token_mint: mints[i],
                token_symbol: symbols[i],
                kind: kinds[i],
                volume_usd: vols[i],
                block_ts: tss[i],
                origin: origins[i],
                recorded_at: recs[i],
              });
            }
          } else if (q.query.includes("INSERT INTO wallet_token_flows")) {
            const ids = p[0] as string[];
            const wallets = p[1] as string[];
            const mints = p[2] as string[];
            const symbols = p[3] as string[];
            const kinds = p[4] as string[];
            const vols = p[5] as number[];
            const tss = p[6] as number[];
            const origins = p[7] as string[];
            const recs = p[8] as string[];
            for (let i = 0; i < ids.length; i++) {
              dbBotFlows.set(ids[i]!, {
                flow_id: ids[i],
                wallet_address: wallets[i],
                token_mint: mints[i],
                token_symbol: symbols[i],
                kind: kinds[i],
                volume_usd: vols[i],
                block_ts: tss[i],
                origin: origins[i],
                recorded_at: recs[i],
              });
            }
          } else if (q.query.includes("INSERT INTO coingecko_credit_usage")) {
            const days = p[0] as string[];
            const gDeltas = p[1] as number[];
            const dDeltas = p[2] as number[];
            const out: Array<Record<string, unknown>> = [];
            for (let i = 0; i < days.length; i++) {
              const prev = dbCredits.get(days[i]!) ?? { global_used: 0, diagnose_used: 0 };
              const next = {
                global_used: prev.global_used + gDeltas[i]!,
                diagnose_used: prev.diagnose_used + dDeltas[i]!,
              };
              dbCredits.set(days[i]!, next);
              out.push({ day_utc: days[i]!, ...next });
            }
            return out;
          } else if (q.query.includes("INSERT INTO pit_crucible_observations")) {
            const ids = p[0] as string[];
            const wallets = p[1] as string[];
            const verdicts = p[2] as string[];
            const mints = p[3] as string[];
            const symbols = p[4] as string[];
            const signalTss = p[5] as number[];
            const t0Recs = p[6] as number[];
            const t0Outs = p[7] as string[];
            const t0Rts = p[8] as number[];
            const phases = p[9] as string[];
            const h15Statuses = p[10] as string[];
            const h15Tss = p[11] as Array<number | null>;
            const h15Exits = p[12] as Array<string | null>;
            const h15Bps = p[13] as Array<number | null>;
            const h4Statuses = p[14] as string[];
            const h4Tss = p[15] as Array<number | null>;
            const h4Exits = p[16] as Array<string | null>;
            const h4Bps = p[17] as Array<number | null>;
            const h24Statuses = p[18] as string[];
            const h24Tss = p[19] as Array<number | null>;
            const h24Exits = p[20] as Array<string | null>;
            const h24Bps = p[21] as Array<number | null>;
            for (let i = 0; i < ids.length; i++) {
              if (!dbPitCrucible.has(ids[i]!)) {
                dbPitCrucible.set(ids[i]!, {
                  observation_id: ids[i],
                  wallet_address: wallets[i],
                  epistemic_verdict: verdicts[i],
                  token_mint: mints[i],
                  token_symbol: symbols[i],
                  signal_ts: signalTss[i],
                  t0_recorded_at: t0Recs[i],
                  t0_entry_out_raw: t0Outs[i],
                  t0_rt_impact_bps: t0Rts[i],
                  phase: phases[i],
                  h15m_status: h15Statuses[i],
                  h15m_ts: h15Tss[i],
                  h15m_exit_usdc_raw: h15Exits[i],
                  h15m_net_return_bps: h15Bps[i],
                  h4h_status: h4Statuses[i],
                  h4h_ts: h4Tss[i],
                  h4h_exit_usdc_raw: h4Exits[i],
                  h4h_net_return_bps: h4Bps[i],
                  h24h_status: h24Statuses[i],
                  h24h_ts: h24Tss[i],
                  h24h_exit_usdc_raw: h24Exits[i],
                  h24h_net_return_bps: h24Bps[i],
                });
              }
            }
          } else if (q.query.includes("UPDATE pit_crucible_observations")) {
            const ids = p[0] as string[];
            const phases = p[1] as string[];
            const h15Statuses = p[2] as string[];
            const h15Tss = p[3] as Array<number | null>;
            const h15Exits = p[4] as Array<string | null>;
            const h15Bps = p[5] as Array<number | null>;
            const h4Statuses = p[6] as string[];
            const h4Tss = p[7] as Array<number | null>;
            const h4Exits = p[8] as Array<string | null>;
            const h4Bps = p[9] as Array<number | null>;
            const h24Statuses = p[10] as string[];
            const h24Tss = p[11] as Array<number | null>;
            const h24Exits = p[12] as Array<string | null>;
            const h24Bps = p[13] as Array<number | null>;
            for (let i = 0; i < ids.length; i++) {
              const prev = dbPitCrucible.get(ids[i]!);
              if (prev) {
                dbPitCrucible.set(ids[i]!, {
                  ...prev,
                  phase: phases[i],
                  h15m_status: h15Statuses[i],
                  h15m_ts: h15Tss[i],
                  h15m_exit_usdc_raw: h15Exits[i],
                  h15m_net_return_bps: h15Bps[i],
                  h4h_status: h4Statuses[i],
                  h4h_ts: h4Tss[i],
                  h4h_exit_usdc_raw: h4Exits[i],
                  h4h_net_return_bps: h4Bps[i],
                  h24h_status: h24Statuses[i],
                  h24h_ts: h24Tss[i],
                  h24h_exit_usdc_raw: h24Exits[i],
                  h24h_net_return_bps: h24Bps[i],
                });
              }
            }
          }
          return [];
        });
      },
    };

    const sampleBuyQuote: JupiterQuoteResponse = {
      inputMint: USDC_MINT,
      inAmount: "2000000000",
      outputMint: hotPools[4]!.baseTokenMint,
      outAmount: "800000000",
      priceImpactPct: "0.0012",
      routePlan: [{ swapInfo: { label: "Orca" }, percent: 100 }],
    };
    const sampleSellQuote: JupiterQuoteResponse = {
      inputMint: hotPools[4]!.baseTokenMint,
      inAmount: "800000000",
      outputMint: USDC_MINT,
      outAmount: "1992000000",
      priceImpactPct: "0.0014",
      routePlan: [{ swapInfo: { label: "Raydium" }, percent: 100 }],
    };

    let currentPhaseTag: "phase01" | "phase2" | "phase3" = "phase01";

    const testConfig: AppConfigShape = {
      host: "127.0.0.1",
      port: 8787,
      corsOrigin: "http://localhost:3000",
      corsOrigins: ["http://localhost:3000"],
      coingeckoApiKey: Redacted.make("CG-TEST-MOCK-KEY-999999999"),
      solanaRpcUrl: "https://api.mainnet-beta.solana.com",
      jupiterApiBaseUrl: "https://lite-api.jup.ag",
      jupiterApiKey: undefined,
      jupiterMinSpacingMs: 0,
      dailyCoingeckoCreditBudget: DEFAULT_DAILY_COINGECKO_CREDIT_BUDGET,
      dailyDiagnoseCreditBudget: DEFAULT_DAILY_DIAGNOSE_CREDIT_BUDGET,
      alarmIntervalMs: DEFAULT_ALARM_INTERVAL_MS,
    };

    const runCronInvocation = async (
      tag: "phase01" | "phase2" | "phase3",
      pairIfPhase0: boolean,
    ) => {
      currentPhaseTag = tag;
      invocationNeonHttp = 0;
      invocationUpstreamHttp = 0;

      const holder = `worker-${tag}`;
      const acquired = await acquireNeonWorkerLock(neonClient, "cron_tick", holder, 55_000);
      expect(acquired).toBe(true);

      const neonRuntime = makeNeonPersistenceRuntime(neonClient, {
        batchWrites: true,
        flushCreditsImmediately: false,
      });

      const configLayer = Layer.succeed(AppConfig, testConfig);
      const creditGateLayer = makeCoinGeckoCreditGateLayer().pipe(
        Layer.provide(Layer.mergeAll(neonRuntime.layer, configLayer)),
      );

      const coinGeckoLayer = Layer.effect(
        CoinGeckoClient,
        Effect.gen(function* () {
          const creditGate = yield* CoinGeckoCreditGate;
          const charge = (bucket: "global" | "diagnose" = "global") =>
            Effect.gen(function* () {
              invocationUpstreamHttp += 1;
              yield* creditGate.consume(1, bucket);
            });

          const mockCg: CoinGeckoClientShape = {
            getMegafilterPools: () =>
              charge().pipe(Effect.as(hotPools)),
            getTokenTrades: (tokenMint) =>
              charge().pipe(
                Effect.map(() => {
                  const pool = hotPools.find((p) => p.baseTokenMint === tokenMint) ?? hotPools[0]!;
                  if (currentPhaseTag === "phase01") {
                    // 30 proven trades distributed across the 4 rotating pools (8, 8, 7, 7)
                    const poolIdx = Math.max(0, hotPools.indexOf(pool));
                    const count = poolIdx < 2 ? 8 : 7;
                    const trades: OnchainTradeRow[] = Array.from({ length: count }, (_, idx) => ({
                      id: `p0-${poolIdx}-${idx}`,
                      poolAddress: pool.poolAddress,
                      poolDex: "orca",
                      blockNumber: 390_000_000 + idx,
                      blockTimestamp: recentIso(60 + idx * 5),
                      txHash: `sigP0_${poolIdx}_${idx}`,
                      // 2 distinct proven wallets per pool (below quorum of 3 so Phase 0+1 stays Watching, with duplicate repeats)
                      txFromAddress: initialProvenAddresses[idx % 2]!,
                      kind: "buy",
                      fromTokenAddress: USDC_MINT,
                      toTokenAddress: pool.baseTokenMint,
                      fromTokenAmount: 2_000,
                      toTokenAmount: 800,
                      priceFromInUsd: 1,
                      priceToInUsd: pool.baseTokenPriceUsd ?? 2.5,
                      volumeInUsd: 2_000,
                      isAnomalous: false,
                    }));
                    return { trades, nextCursor: null };
                  }
                  // Phase 3 hot pool scan (2 pools): 5 trades each
                  const poolIdx = Math.max(0, hotPools.indexOf(pool));
                  const trades: OnchainTradeRow[] = Array.from({ length: 5 }, (_, idx) => ({
                    id: `p3-pool-${poolIdx}-${idx}`,
                    poolAddress: pool.poolAddress,
                    poolDex: "orca",
                    blockNumber: 390_010_000 + idx,
                    blockTimestamp: recentIso(30 + idx * 5),
                    txHash: `sigP3Pool_${poolIdx}_${idx}`,
                    txFromAddress: initialProvenAddresses[idx % 2]!,
                    kind: "buy",
                    fromTokenAddress: USDC_MINT,
                    toTokenAddress: pool.baseTokenMint,
                    fromTokenAmount: 1_500,
                    toTokenAmount: 500,
                    priceFromInUsd: 1,
                    priceToInUsd: pool.baseTokenPriceUsd ?? 3.0,
                    volumeInUsd: 1_500,
                    isAnomalous: false,
                  }));
                  return { trades, nextCursor: null };
                }),
              ),
            getPoolOhlcv: () =>
              charge().pipe(
                Effect.as([
                  { ts: nowSec - 86_400, open: 180, high: 190, low: 178, close: 185, volume: 1_000_000 },
                  { ts: nowSec - 3_600, open: 185, high: 192, low: 184, close: 190, volume: 1_200_000 },
                ]),
              ),
            getTokensMulti: (mints) =>
              charge().pipe(
                Effect.as(
                  mints.map((m) => {
                    const hp = hotPools.find((p) => p.baseTokenMint === m);
                    const rwa = CURATED_RWA_ASSETS.find((a) => a.mint === m);
                    return {
                      address: m,
                      symbol: hp?.baseTokenSymbol ?? rwa?.symbol ?? "TOK",
                      name: hp?.baseTokenName ?? rwa?.name ?? "Token",
                      decimals: 6,
                      priceUsd: hp?.baseTokenPriceUsd ?? 145.0,
                      fdvUsd: 25_000_000,
                      marketCapUsd: 15_000_000,
                      volume24hUsd: 2_000_000,
                      totalReserveInUsd: hp?.reserveInUsd ?? 3_500_000,
                      gtScore: 88,
                      imageUrl: null,
                      coingeckoCoinId: null,
                    };
                  }),
                ),
              ),
            getCoinsMarkets: () =>
              charge().pipe(
                Effect.as(
                  CURATED_RWA_ASSETS.slice(0, 3).map((asset) => ({
                    id: asset.symbol.toLowerCase(),
                    symbol: asset.symbol,
                    name: asset.name,
                    image: null,
                    currentPriceUsd: 145.0,
                    priceChangePct24h: 2.4,
                    high24h: 150.0,
                    low24h: 140.0,
                    marketCapUsd: 40_000_000,
                    totalVolumeUsd: 2_500_000,
                  })),
                ),
              ),
            getTokenTopTraders: () =>
              charge().pipe(
                Effect.as(
                  phase2Candidates.map((address, i) => ({
                    address,
                    type: "wallet",
                    label: null,
                    name: null,
                    tokenBalance: 500,
                    averageBuyPriceUsd: 2.5,
                    averageSellPriceUsd: 3.6,
                    totalBuyCount: 6,
                    totalSellCount: 5,
                    totalBuyTokenAmount: 10_000,
                    totalSellTokenAmount: 9_500,
                    totalBuyUsd: 25_000,
                    totalSellUsd: 36_000,
                    realizedPnlUsd: 11_000 + i * 1_000,
                    unrealizedPnlUsd: 2_000,
                    explorerUrl: null,
                  })),
                ),
              ),
            getWalletPnl: (walletAddress) =>
              charge().pipe(
                Effect.as({
                  walletAddress,
                  totalRealizedPnlUsd: 65_000,
                  totalUnrealizedPnlUsd: 4_000,
                  totalTokens: 16,
                  tokenStats: Array.from({ length: 16 }, (_, i) => ({
                    network: "solana",
                    address: makeValidSolanaAddress(120 + i, 7),
                    name: `Tok ${i}`,
                    symbol: `TK${i}`,
                    decimals: 6,
                    realizedPnlUsd: i < 12 ? 6_500 : -1_500,
                    unrealizedPnlUsd: 0,
                    averageBuyPriceUsd: 1,
                    averageSellPriceUsd: i < 12 ? 1.8 : 0.75,
                    totalBuyCount: 2,
                    totalSellCount: 2,
                    totalBuyTokenAmount: 2_000,
                    totalSellTokenAmount: 2_000,
                    totalBuyUsd: 2_000,
                    totalSellUsd: i < 12 ? 8_500 : 500,
                  })),
                }),
              ),
            getWalletTrades: (walletAddress) =>
              charge().pipe(
                Effect.map(() => {
                  if (currentPhaseTag === "phase2") {
                    // Historical buy+sell for scoring + 2 recent bonus trades on hotPools[0]
                    const targetPool = hotPools[0]!;
                    const trades: OnchainTradeRow[] = [
                      {
                        id: `p2-hist-buy-${walletAddress.slice(0, 6)}`,
                        poolAddress: targetPool.poolAddress,
                        poolDex: "orca",
                        blockNumber: 389_000_000,
                        blockTimestamp: recentIso(72_000),
                        txHash: `sigP2HistB_${walletAddress.slice(0, 6)}`,
                        txFromAddress: walletAddress,
                        kind: "buy",
                        fromTokenAddress: SOL_NATIVE_MINT,
                        toTokenAddress: targetPool.baseTokenMint,
                        fromTokenAmount: 10,
                        toTokenAmount: 800,
                        priceFromInUsd: 185,
                        priceToInUsd: 2.3,
                        volumeInUsd: 1_850,
                        isAnomalous: false,
                      },
                      {
                        id: `p2-hist-sell-${walletAddress.slice(0, 6)}`,
                        poolAddress: targetPool.poolAddress,
                        poolDex: "orca",
                        blockNumber: 389_010_000,
                        blockTimestamp: recentIso(54_000),
                        txHash: `sigP2HistS_${walletAddress.slice(0, 6)}`,
                        txFromAddress: walletAddress,
                        kind: "sell",
                        fromTokenAddress: targetPool.baseTokenMint,
                        toTokenAddress: SOL_NATIVE_MINT,
                        fromTokenAmount: 800,
                        toTokenAmount: 12,
                        priceFromInUsd: 2.7,
                        priceToInUsd: 185,
                        volumeInUsd: 2_220,
                        isAnomalous: false,
                      },
                      {
                        id: `p2-bonus-${walletAddress.slice(0, 6)}`,
                        poolAddress: targetPool.poolAddress,
                        poolDex: "orca",
                        blockNumber: 390_005_000,
                        blockTimestamp: recentIso(120),
                        txHash: `sigP2Bonus_${walletAddress.slice(0, 6)}`,
                        txFromAddress: walletAddress,
                        kind: "buy",
                        fromTokenAddress: USDC_MINT,
                        toTokenAddress: targetPool.baseTokenMint,
                        fromTokenAmount: 3_000,
                        toTokenAmount: 1_200,
                        priceFromInUsd: 1,
                        priceToInUsd: 2.5,
                        volumeInUsd: 3_000,
                        isAnomalous: false,
                      },
                    ];
                    return { trades, nextCursor: null };
                  }

                  // Phase 3: 6 proven wallets x 25 trades = 150 proven trades
                  // Trade #0 of each wallet targets hotPools[5] (3+ independent clusters -> triggers 1 live promotion!)
                  // Trades #1..24 are repeat buys on hotPools[5] + hotPools[4] (exercises no-op saveFormation skip too!)
                  const trades: OnchainTradeRow[] = Array.from({ length: 25 }, (_, idx) => {
                    const pool = idx < 15 ? hotPools[5]! : hotPools[4]!;
                    return {
                      id: `p3-w-${walletAddress.slice(0, 6)}-${idx}`,
                      poolAddress: pool.poolAddress,
                      poolDex: "orca",
                      blockNumber: 390_020_000 + idx,
                      blockTimestamp: recentIso(20 + idx * 4),
                      txHash: `sigP3W_${walletAddress.slice(0, 6)}_${idx}`,
                      txFromAddress: walletAddress,
                      kind: "buy",
                      fromTokenAddress: USDC_MINT,
                      toTokenAddress: pool.baseTokenMint,
                      fromTokenAmount: 2_500,
                      toTokenAmount: 700,
                      priceFromInUsd: 1,
                      priceToInUsd: pool.baseTokenPriceUsd ?? 3.5,
                      volumeInUsd: 2_500,
                      isAnomalous: false,
                    };
                  });
                  return { trades, nextCursor: null };
                }),
              ),
            getWalletBalances: (walletAddress) =>
              charge().pipe(
                Effect.as({
                  walletAddress,
                  totalValueUsd: 50_000,
                  totalHoldings: 0,
                  balances: [],
                }),
              ),
            getTokenTopHolders: (tokenAddress) =>
              charge().pipe(
                Effect.as({ tokenAddress, lastUpdatedAt: recentIso(0), holders: [] }),
              ),
            getTokenInfo: (tokenAddress) =>
              charge().pipe(
                Effect.as({
                  address: tokenAddress,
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
            getWalletTransfers: () =>
              charge().pipe(Effect.as({ transfers: [], nextCursor: null })),
          };

          return CoinGeckoClient.of(mockCg);
        }),
      ).pipe(Layer.provide(creditGateLayer));

      const mockJupiter: JupiterClientShape = {
        quote: () => {
          invocationUpstreamHttp += 1;
          return Effect.succeed(sampleBuyQuote);
        },
        buildSwap: () => {
          invocationUpstreamHttp += 1;
          return Effect.succeed({
            swapTransaction: "bW9jaw==",
            lastValidBlockHeight: 390_050_000,
          });
        },
        quoteRoundTripImpact: ({ tokenMint, usdcAmountUsd }) => {
          // Real quoteRoundTripImpact makes 2 upstream HTTP calls (entry + exit quote)
          invocationUpstreamHttp += 2;
          return Effect.succeed({
            tokenMint,
            inputMint: USDC_MINT,
            inputAmountRaw: String(Math.round(usdcAmountUsd * 1_000_000)),
            usdcAmountUsd,
            entryOutAmountRaw: "800000000",
            exitUsdcAmountRaw: "1992000000",
            roundTripImpactBps: 40,
            buyPriceImpactPct: 0.12,
            sellPriceImpactPct: 0.14,
            routeDexes: ["Orca", "Raydium"],
            buyQuote: sampleBuyQuote,
            sellQuote: sampleSellQuote,
          });
        },
      };

      const mockSolanaRpc: SolanaRpcClientShape = {
        getEpochAndSlot: () => {
          invocationUpstreamHttp += 1;
          return Effect.succeed({ epoch: "900", slot: "390020000" });
        },
        getSolBalance: () => {
          invocationUpstreamHttp += 1;
          return Effect.succeed({ lamports: 5_000_000_000n, sol: 5 });
        },
        getWalletTokenAccounts: () => {
          invocationUpstreamHttp += 2;
          return Effect.succeed([]);
        },
        auditMints: (mints) => {
          // Real auditMints makes 2 RPC HTTP calls (getEpochInfo + getMultipleAccounts)
          invocationUpstreamHttp += 2;
          return Effect.succeed(new Map(mints.map((m) => [m, makeCleanSplAudit(m)])));
        },
        getTop10HolderPct: () => Effect.succeed(null),
        validateFeeAccount: () =>
          Effect.succeed({ valid: true, owner: "FeeTreasuryOwner111111111111111111111111111" }),
        findFirstSolFunder: (walletAddress) => {
          // Reserve realistic multi-hop RPC HTTP count (2-4 calls; count 4 worst-case)
          invocationUpstreamHttp += 4;
          const funderAddr = makeValidSolanaAddress(
            200 + (walletAddress.charCodeAt(0) % 40),
            9,
          );
          return Effect.succeed({
            walletAddress,
            funderAddress: funderAddr,
            rootFunderAddress: funderAddr,
            hopChain: [walletAddress, funderAddr],
            fundingSignature: `SigFund_${walletAddress.slice(0, 6)}`,
            fundingBlockTime: nowSec - 86_400 * 10,
            fundingLamports: "2000000000",
            historyTruncated: false,
            signaturesScanned: 12,
            method: "system_instruction",
          });
        },
        simulateSwapTransaction: ({ outputTokenProgram }) => {
          invocationUpstreamHttp += 1;
          return Effect.succeed({
            destAta: makeValidSolanaAddress(250, 10),
            destTokenProgram: outputTokenProgram,
            err: null,
            unitsConsumed: 120_000,
            postTokenBalancesReturned: true,
            destAtaDeltaRaw: 800_000_000n,
            logsPreview: [],
          });
        },
      };

      const engineLayer = SwarmEngine.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            configLayer,
            coinGeckoLayer,
            Layer.succeed(JupiterClient, JupiterClient.of(mockJupiter)),
            Layer.succeed(SolanaRpcClient, SolanaRpcClient.of(mockSolanaRpc)),
            SwarmFormationStore.layer,
            neonRuntime.layer,
            SingleFlight.layer,
          ),
        ),
      );

      try {
        const result = await Effect.runPromise(
          Effect.gen(function* () {
            const engine = yield* SwarmEngine;
            const nextAlarmAt = new Date(Date.now() + 900_000).toISOString();
            const first = yield* engine.runAlarmTick({ nextAlarmAt });
            let second = null;
            if (pairIfPhase0 && first.phase === 0) {
              second = yield* engine.runAlarmTick({ nextAlarmAt });
            }
            yield* neonRuntime.flushPendingWrites();
            return { first, second };
          }).pipe(Effect.provide(engineLayer)),
        );
        return {
          ...result,
          neonHttp: invocationNeonHttp + 1, // +1 for lock release below
          upstreamHttp: invocationUpstreamHttp,
          totalHttp: invocationNeonHttp + 1 + invocationUpstreamHttp,
        };
      } finally {
        await releaseNeonWorkerLock(neonClient, "cron_tick", holder);
      }
    };

    // Invocation 1: Paired Phase 0 + Phase 1 (4 pools + 30 proven trades + RWA refresh)
    const inv01 = await runCronInvocation("phase01", true);
    expect(inv01.first.phase).toBe(0);
    expect(inv01.second?.phase).toBe(1);
    expect(inv01.neonHttp).toBeLessThanOrEqual(6);
    expect(inv01.totalHttp).toBeLessThanOrEqual(29);
    expect(dbMeta.has("rwa_refresh")).toBe(true);

    // Invocation 2: Phase 2 (5 candidates + funder lookup + bonus proven trades)
    const inv2 = await runCronInvocation("phase2", false);
    expect(inv2.first.phase).toBe(2);
    expect(inv2.neonHttp).toBeLessThanOrEqual(6);
    expect(inv2.totalHttp).toBeLessThanOrEqual(29);
    expect(dbWallets.size).toBe(11); // 6 initial proven + 5 newly discovered candidates
    expect(dbFunders.size).toBeGreaterThanOrEqual(1);

    // Invocation 3: Phase 3 (2 hot pools + 6 proven wallets x 25 trades = 150 proven trades + promotion!)
    const proofWallBeforePhase3 = dbProofWall.length;
    const inv3 = await runCronInvocation("phase3", false);
    expect(inv3.first.phase).toBe(3);
    expect(dbProofWall.length).toBeGreaterThanOrEqual(proofWallBeforePhase3 + 1);
    expect(inv3.neonHttp).toBeLessThanOrEqual(6);
    expect(inv3.totalHttp).toBeLessThanOrEqual(29);

    // Every flush transaction uses UNNEST and NEVER executes DELETE statements
    expect(allFlushTransactions.length).toBeGreaterThanOrEqual(3);
    for (const tx of allFlushTransactions) {
      for (const q of tx) {
        expect(q.query.toUpperCase()).not.toContain("DELETE");
      }
    }
  });
});
