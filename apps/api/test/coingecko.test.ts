import { ConfigProvider, Effect, Exit, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { AppConfig } from "../src/config.ts";
import {
  CANONICAL_SOL_USDC_ORCA_POOL,
  COINGECKO_NATIVE_SOL_ADDRESS,
  CoinGeckoClient,
  CoinGeckoCreditGate,
  CoinGeckoRateLimitError,
  parseCoinsMarkets,
  parseMegafilterPools,
  parsePoolOhlcv,
  parseTokenInfo,
  parseTokensMulti,
  parseTokenTopHolders,
  parseTokenTopTraders,
  parseTokenTrades,
  parseWalletBalances,
  parseWalletPnl,
  parseWalletTrades,
  parseWalletTransfers,
  SOL_NATIVE_MINT,
} from "../src/services/coingecko.ts";
import {
  computeRoundTripImpactBps,
  JupiterClient,
  USDC_MINT,
} from "../src/services/jupiter.ts";

const SAMPLE_WALLET = "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS";
const SAMPLE_TOKEN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

describe("CoinGecko Analyst+ Solana Onchain parsers", () => {
  it("parses megafilter pools and joins included base token metadata", () => {
    const pools = parseMegafilterPools({
      data: [
        {
          id: "solana_Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
          type: "pool",
          attributes: {
            address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
            name: "JUP / USDC",
            base_token_price_usd: "1.425",
            reserve_in_usd: "2500000.5",
            volume_usd: { h24: "8900000.25" },
            fdv_usd: "14250000000",
            market_cap_usd: "2100000000",
            pool_created_at: "2024-02-01T00:00:00Z",
            transactions: { h24: { buys: 4200, sells: 3100, buyers: 1800, sellers: 1400 } },
          },
          relationships: {
            base_token: { data: { id: `solana_${SAMPLE_TOKEN}`, type: "token" } },
            quote_token: {
              data: { id: "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", type: "token" },
            },
            dex: { data: { id: "orca", type: "dex" } },
          },
        },
      ],
      included: [
        {
          id: `solana_${SAMPLE_TOKEN}`,
          type: "token",
          attributes: {
            address: SAMPLE_TOKEN,
            symbol: "JUP",
            name: "Jupiter",
            decimals: 6,
          },
        },
      ],
    });

    expect(pools).toHaveLength(1);
    expect(pools[0]?.baseTokenMint).toBe(SAMPLE_TOKEN);
    expect(pools[0]?.baseTokenSymbol).toBe("JUP");
    expect(pools[0]?.dexId).toBe("orca");
    expect(pools[0]?.reserveInUsd).toBeCloseTo(2500000.5);
    expect(pools[0]?.volume24hUsd).toBeCloseTo(8900000.25);
    expect(pools[0]?.buys24h).toBe(4200);
  });

  it("parses token top_traders, wallet pnl, wallet/token trades, wallet balances (native SOL + exact field names), and top_holders", () => {
    const traders = parseTokenTopTraders({
      data: {
        id: SAMPLE_TOKEN,
        type: "top_token_traders",
        attributes: {
          traders: [
            {
              address: SAMPLE_WALLET,
              name: "AlphaDesk",
              label: "Smart Trader",
              type: "wallet",
              realized_pnl_usd: "125430.50",
              unrealized_pnl_usd: "18200.00",
              token_balance: "50000",
              average_buy_price_usd: "0.95",
              average_sell_price_usd: "1.45",
              total_buy_count: 14,
              total_sell_count: 11,
              total_buy_token_amount: "300000",
              total_sell_token_amount: "250000",
              total_buy_usd: "285000",
              total_sell_usd: "362500",
              explorer_url: `https://solscan.io/account/${SAMPLE_WALLET}`,
            },
          ],
        },
      },
    });
    expect(traders).toHaveLength(1);
    expect(traders[0]?.realizedPnlUsd).toBeCloseTo(125430.5);

    const pnl = parseWalletPnl(SAMPLE_WALLET, {
      data: {
        id: SAMPLE_WALLET,
        type: "wallet_pnl",
        attributes: {
          wallet_address: SAMPLE_WALLET,
          total_realized_pnl_usd: "450000.25",
          total_unrealized_pnl_usd: "-12000.50",
          total_tokens: 22,
          token_stats: [
            {
              network: "solana",
              address: SAMPLE_TOKEN,
              name: "Jupiter",
              symbol: "JUP",
              decimals: 6,
              realized_pnl_usd: "82000",
              unrealized_pnl_usd: "5000",
              average_buy_price_usd: "0.80",
              average_sell_price_usd: "1.20",
              total_buy_count: 4,
              total_sell_count: 3,
              total_buy_token_amount: "200000",
              total_sell_token_amount: "180000",
              total_buy_usd: "160000",
              total_sell_usd: "216000",
            },
          ],
        },
      },
    });
    expect(pnl.totalRealizedPnlUsd).toBeCloseTo(450000.25);
    expect(pnl.tokenStats[0]?.symbol).toBe("JUP");

    const balances = parseWalletBalances(SAMPLE_WALLET, {
      data: {
        id: SAMPLE_WALLET,
        type: "wallet_token_balances",
        attributes: {
          wallet_address: SAMPLE_WALLET,
          total_value_usd: "320000",
          total_holdings: 2,
          balances: [
            {
              network: "solana",
              address: COINGECKO_NATIVE_SOL_ADDRESS,
              token_type: "native",
              name: "Solana",
              symbol: "SOL",
              decimals: 9,
              balance_raw: "100000000000",
              balance: "100",
              price_usd: "200",
              value_usd: "20000",
              h24_price_change_percentage: "4.25",
              total_reserve_in_usd: "500000000",
            },
          ],
        },
      },
    });
    expect(balances.balances).toHaveLength(1);
    expect(balances.balances[0]?.isNative).toBe(true);
    expect(balances.balances[0]?.rawAddress).toBe(COINGECKO_NATIVE_SOL_ADDRESS);
    expect(balances.balances[0]?.mint).toBe(SOL_NATIVE_MINT);
    expect(balances.balances[0]?.h24PriceChangePercentage).toBeCloseTo(4.25);
    expect(balances.balances[0]?.totalReserveInUsd).toBeCloseTo(500000000);

    const trades = parseWalletTrades({
      data: [
        {
          id: "t1",
          type: "trade",
          attributes: {
            pool_address: "pool1",
            pool_dex: "orca",
            block_number: 478500000,
            block_timestamp: "2026-12-07T10:00:00Z",
            tx_hash: "sig1",
            tx_from_address: SAMPLE_WALLET,
            kind: "buy",
            volume_in_usd: "5400.20",
            is_anomalous: false,
          },
        },
        {
          id: "t2",
          type: "trade",
          attributes: {
            pool_address: "pool1",
            pool_dex: "orca",
            block_number: 478500010,
            block_timestamp: "2026-12-07T10:01:00Z",
            tx_hash: "sig2",
            tx_from_address: SAMPLE_WALLET,
            kind: "sell",
            volume_in_usd: "7200.00",
            is_anomalous: true,
          },
        },
      ],
      meta: { next_cursor: "cursor_next_1" },
    });
    expect(trades.trades).toHaveLength(2);
    expect(trades.trades[0]?.kind).toBe("buy");
    expect(trades.trades[1]?.kind).toBe("sell");
    expect(trades.trades[1]?.isAnomalous).toBe(true);
    expect(trades.nextCursor).toBe("cursor_next_1");
    expect(parseTokenTrades({ data: [], meta: {} }).trades).toHaveLength(0);

    const holders = parseTokenTopHolders(SAMPLE_TOKEN, {
      data: {
        id: SAMPLE_TOKEN,
        type: "top_token_holders",
        attributes: {
          last_updated_at: "2026-12-07T10:00:00Z",
          holders: [
            {
              rank: 1,
              address: SAMPLE_WALLET,
              label: "Binance Hot Wallet",
              amount: "1000000",
              percentage: "2.5",
              value: "1425000",
              realized_pnl_usd: "55000",
              unrealized_pnl_usd: "120000",
            },
          ],
        },
      },
    });
    expect(holders.holders).toHaveLength(1);
    expect(holders.holders[0]?.label).toBe("Binance Hot Wallet");
    expect(holders.holders[0]?.realizedPnlUsd).toBe(55000);
  });

  it("extracts topPoolAddress from relationships.top_pools in parseTokensMulti", () => {
    const rows = parseTokensMulti({
      data: [
        {
          id: "solana_Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
          type: "token",
          attributes: {
            address: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
            symbol: "NVDAx",
            name: "NVIDIA xStock",
            price_usd: "129.33",
            total_reserve_in_usd: "3963286.18",
          },
          relationships: {
            top_pools: {
              data: [
                {
                  id: "solana_49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6",
                  type: "pool",
                },
              ],
            },
          },
        },
      ],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.symbol).toBe("NVDAx");
    expect(rows[0]?.topPoolAddress).toBe("49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6");
  });

  it("enforces Solana caps, x-cg-pro-api-key header-only auth, and paired <=30d trade windows", async () => {
    const capturedUrls: string[] = [];
    const capturedHeaders: Array<string | undefined> = [];

    const mockHttpLayer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((req) => {
        capturedUrls.push(req.url);
        capturedHeaders.push(req.headers["x-cg-pro-api-key"]);
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(JSON.stringify({ data: [] }), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          ),
        );
      }),
    );

    const cfgLayer = AppConfig.layer.pipe(
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromEnv({
            env: {
              COINGECKO_API_KEY: "test-redacted-key",
              CORS_ORIGIN: "http://localhost:3000",
            },
          }),
        ),
      ),
    );

    const testLayer = CoinGeckoClient.layerFromHttpClient.pipe(
      Layer.provide(mockHttpLayer),
      Layer.provide(cfgLayer),
    );

    const program = Effect.gen(function* () {
      const cg = yield* CoinGeckoClient;
      yield* cg.getTokenTopTraders(SAMPLE_TOKEN, { traders: 99 });
      yield* cg.getTokenTopHolders(SAMPLE_TOKEN, { holders: 99 });
      yield* cg.getWalletPnl(SAMPLE_WALLET);

      const unpairedWindow = yield* Effect.exit(
        cg.getWalletTrades(SAMPLE_WALLET, { from: "2026-11-01T00:00:00Z" }),
      );
      expect(Exit.isFailure(unpairedWindow)).toBe(true);

      const oversizedWindow = yield* Effect.exit(
        cg.getWalletTrades(SAMPLE_WALLET, {
          from: "2026-10-01T00:00:00Z",
          to: "2026-12-01T00:00:00Z",
        }),
      );
      expect(Exit.isFailure(oversizedWindow)).toBe(true);

      const invalidAddr = yield* Effect.exit(cg.getWalletPnl("0xNotASolanaAddress"));
      expect(Exit.isFailure(invalidAddr)).toBe(true);

      // Valid paired ISO from/to must normalize to UNIX integer seconds in outgoing URL
      yield* cg.getWalletTrades(SAMPLE_WALLET, {
        from: "2026-11-15T00:00:00Z",
        to: "2026-12-01T12:30:00Z",
      });
    }).pipe(Effect.provide(testLayer));

    await Effect.runPromise(program);

    expect(capturedUrls).toHaveLength(4);
    expect(capturedUrls[0]).toContain("traders=50");
    expect(capturedUrls[1]).toContain("holders=40");
    expect(capturedUrls[2]).toContain("networks=solana");
    expect(capturedUrls[2]).toContain("per_page=300");
    const expectedFromSec = Math.floor(Date.parse("2026-11-15T00:00:00Z") / 1000);
    const expectedToSec = Math.floor(Date.parse("2026-12-01T12:30:00Z") / 1000);
    expect(capturedUrls[3]).toContain(`from=${expectedFromSec}`);
    expect(capturedUrls[3]).toContain(`to=${expectedToSec}`);
    expect(capturedUrls[3]).not.toContain("2026-11-15");
    expect(capturedUrls[3]).not.toContain("2026-12-01");
    for (const url of capturedUrls) {
      expect(url).not.toContain("test-redacted-key");
    }
    for (const headerVal of capturedHeaders) {
      expect(headerVal).toBe("test-redacted-key");
    }
  });

  it("parses tokens/multi, tokens/{addr}/info, pools/{pool}/ohlcv, wallets/{addr}/transfers, and coins/markets", () => {
    const multi = parseTokensMulti({
      data: [
        {
          id: `solana_${SAMPLE_TOKEN}`,
          type: "token",
          attributes: {
            address: SAMPLE_TOKEN,
            symbol: "JUP",
            name: "Jupiter",
            decimals: 6,
            price_usd: "1.42",
            fdv_usd: "14200000000",
            market_cap_usd: "2100000000",
            volume_usd: { h24: "89000000.5" },
            total_reserve_in_usd: "42000000",
            gt_score: 91.5,
            image_url: "https://assets.coingecko.com/jup.png",
            coingecko_coin_id: "jupiter-exchange-solana",
          },
        },
      ],
    });
    expect(multi).toHaveLength(1);
    expect(multi[0]?.address).toBe(SAMPLE_TOKEN);
    expect(multi[0]?.priceUsd).toBeCloseTo(1.42);
    expect(multi[0]?.volume24hUsd).toBeCloseTo(89000000.5);
    expect(multi[0]?.gtScore).toBeCloseTo(91.5);
    expect(multi[0]?.coingeckoCoinId).toBe("jupiter-exchange-solana");

    const info = parseTokenInfo(SAMPLE_TOKEN, {
      data: {
        id: `solana_${SAMPLE_TOKEN}`,
        type: "token",
        attributes: {
          address: SAMPLE_TOKEN,
          symbol: "JUP",
          name: "Jupiter",
          decimals: 6,
          image_url: "https://assets.coingecko.com/jup.png",
          coingecko_coin_id: "jupiter-exchange-solana",
          gt_score: 92.4,
          gt_score_details: { pool: 95, transaction: 91, creation: 90 },
          websites: ["https://jup.ag"],
          twitter_handle: "JupiterExchange",
          discord_url: "https://discord.gg/jup",
          description: "Solana swap aggregator",
        },
      },
    });
    expect(info.address).toBe(SAMPLE_TOKEN);
    expect(info.gtScore).toBeCloseTo(92.4);
    expect(info.gtScoreDetails?.pool).toBe(95);
    expect(info.websites).toEqual(["https://jup.ag"]);
    expect(info.socials.twitter).toBe("JupiterExchange");
    expect(info.socials.discord).toBe("https://discord.gg/jup");
    expect(info.description).toBe("Solana swap aggregator");

    const candles = parsePoolOhlcv({
      data: {
        id: `solana_${CANONICAL_SOL_USDC_ORCA_POOL}`,
        type: "pool",
        attributes: {
          ohlcv_list: [
            [1765003600, 210.5, 214.0, 209.0, 213.2, 1850000],
            [1765000000, 208.0, 211.0, 207.5, 210.5, 1420000],
          ],
        },
      },
    });
    expect(candles).toHaveLength(2);
    expect(candles[0]?.ts).toBe(1765000000);
    expect(candles[0]?.open).toBeCloseTo(208.0);
    expect(candles[1]?.ts).toBe(1765003600);
    expect(candles[1]?.close).toBeCloseTo(213.2);

    const transfers = parseWalletTransfers(
      {
        data: [
          {
            id: "tr1",
            type: "transfer",
            attributes: {
              tx_hash: "txHashIn1",
              block_timestamp: "2026-12-07T09:00:00Z",
              from_address: "CounterpartyAAA",
              to_address: SAMPLE_WALLET,
              token_address: USDC_MINT,
              token_symbol: "USDC",
              amount: "5000",
              value_usd: "5000",
            },
          },
          {
            id: "tr2",
            type: "transfer",
            attributes: {
              tx_hash: "txHashOut2",
              block_timestamp: "2026-12-07T09:10:00Z",
              from_address: SAMPLE_WALLET,
              to_address: "CounterpartyBBB",
              token_address: SAMPLE_TOKEN,
              token_symbol: "JUP",
              amount: "1000",
              value_usd: "1420",
              direction: "out",
            },
          },
        ],
        meta: { next_cursor: "next_tr_cursor" },
      },
      SAMPLE_WALLET,
    );
    expect(transfers.transfers).toHaveLength(2);
    expect(transfers.transfers[0]?.direction).toBe("in");
    expect(transfers.transfers[0]?.fromAddress).toBe("CounterpartyAAA");
    expect(transfers.transfers[1]?.direction).toBe("out");
    expect(transfers.transfers[1]?.valueUsd).toBeCloseTo(1420);
    expect(transfers.nextCursor).toBe("next_tr_cursor");

    const markets = parseCoinsMarkets([
      {
        id: "solana",
        symbol: "sol",
        name: "Solana",
        image: "https://assets.coingecko.com/sol.png",
        current_price: 212.45,
        market_cap: 101000000000,
        total_volume: 4800000000,
        price_change_percentage_24h: 3.15,
        high_24h: 215.0,
        low_24h: 204.2,
      },
    ]);
    expect(markets).toHaveLength(1);
    expect(markets[0]?.id).toBe("solana");
    expect(markets[0]?.currentPriceUsd).toBeCloseTo(212.45);
    expect(markets[0]?.priceChangePct24h).toBeCloseTo(3.15);
  });

  it("clamps getWalletPnl per_page to 1..300, enforces credit gate buckets, and calls new endpoints with valid params", async () => {
    const capturedUrls: string[] = [];
    const consumedBuckets: Array<{ readonly credits: number; readonly bucket: string }> = [];

    const mockHttpLayer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((req) => {
        capturedUrls.push(req.url);
        const body = req.url.includes("/coins/markets") ? [] : { data: [] };
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(JSON.stringify(body), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          ),
        );
      }),
    );

    const creditGateLayer = Layer.succeed(
      CoinGeckoCreditGate,
      CoinGeckoCreditGate.of({
        consume: (credits, bucket) => {
          consumedBuckets.push({ credits, bucket });
          if (bucket === "diagnose" && consumedBuckets.filter((b) => b.bucket === "diagnose").length > 2) {
            return Effect.fail(
              new CoinGeckoRateLimitError({
                endpoint: "credit_gate",
                status: 429,
                attempts: 1,
                message: "Diagnose daily credit budget exhausted",
              }),
            );
          }
          return Effect.void;
        },
      }),
    );

    const cfgLayer = AppConfig.layer.pipe(
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromEnv({
            env: {
              COINGECKO_API_KEY: "test-redacted-key",
              CORS_ORIGIN: "http://localhost:3000",
            },
          }),
        ),
      ),
    );

    const testLayer = CoinGeckoClient.layerFromHttpClient.pipe(
      Layer.provide(mockHttpLayer),
      Layer.provide(creditGateLayer),
      Layer.provide(cfgLayer),
    );

    const program = Effect.gen(function* () {
      const cg = yield* CoinGeckoClient;
      yield* cg.getWalletPnl(SAMPLE_WALLET, { perPage: 999, bucket: "diagnose" });
      yield* cg.getWalletTransfers(SAMPLE_WALLET, { perPage: 25, bucket: "diagnose" });

      const overBudget = yield* Effect.exit(
        cg.getWalletTrades(SAMPLE_WALLET, { perPage: 10, bucket: "diagnose" }),
      );
      expect(Exit.isFailure(overBudget)).toBe(true);

      yield* cg.getTokensMulti([SAMPLE_TOKEN, USDC_MINT]);
      yield* cg.getTokenInfo(SAMPLE_TOKEN);
      yield* cg.getPoolOhlcv(CANONICAL_SOL_USDC_ORCA_POOL, "hour", { aggregate: 1, limit: 24 });
      yield* cg.getCoinsMarkets({ category: "solana-ecosystem", ids: ["solana"], perPage: 50 });
    }).pipe(Effect.provide(testLayer));

    await Effect.runPromise(program);

    expect(capturedUrls.some((u) => u.includes("/pnl?") && u.includes("per_page=300"))).toBe(true);
    expect(capturedUrls.some((u) => u.includes("/transfers?") && u.includes("per_page=25"))).toBe(true);
    expect(capturedUrls.some((u) => u.includes(`/tokens/multi/${SAMPLE_TOKEN},${USDC_MINT}`))).toBe(true);
    expect(capturedUrls.some((u) => u.includes(`/tokens/${SAMPLE_TOKEN}/info`))).toBe(true);
    expect(
      capturedUrls.some((u) =>
        u.includes(`/pools/${CANONICAL_SOL_USDC_ORCA_POOL}/ohlcv/hour?aggregate=1&limit=24`),
      ),
    ).toBe(true);
    expect(
      capturedUrls.some((u) =>
        u.includes("/coins/markets?vs_currency=usd&category=solana-ecosystem&ids=solana&per_page=50"),
      ),
    ).toBe(true);
    expect(consumedBuckets.filter((b) => b.bucket === "diagnose")).toHaveLength(3);
    expect(consumedBuckets.filter((b) => b.bucket === "global")).toHaveLength(4);
  });

  it("computes Jupiter round-trip impact in bps across buy and sell quotes", async () => {
    expect(computeRoundTripImpactBps(2_000_000_000, 1_985_000_000)).toBe(75);
    expect(computeRoundTripImpactBps(2_000_000_000, 2_010_000_000)).toBe(0);

    const mockHttpLayer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((req) => {
        const url = new URL(req.url);
        const inputMint = url.searchParams.get("inputMint");
        const outputMint = url.searchParams.get("outputMint");
        const amount = url.searchParams.get("amount") ?? "0";
        const isBuy = inputMint === USDC_MINT;
        const payload = isBuy
          ? {
              inputMint,
              inAmount: amount,
              outputMint,
              outAmount: "1400000000",
              priceImpactPct: "0.0025",
              routePlan: [{ swapInfo: { label: "Whirlpool" }, percent: 100 }],
            }
          : {
              inputMint,
              inAmount: amount,
              outputMint,
              outAmount: "1984000000",
              priceImpactPct: "0.0031",
              routePlan: [{ swapInfo: { label: "Raydium CLMM" }, percent: 100 }],
            };

        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(JSON.stringify(payload), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          ),
        );
      }),
    );

    const cfgLayer = AppConfig.layer.pipe(
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromEnv({
            env: {
              CORS_ORIGIN: "http://localhost:3000",
              JUPITER_MIN_SPACING_MS: "0",
            },
          }),
        ),
      ),
    );

    const jupLayer = JupiterClient.layerFromHttpClient.pipe(
      Layer.provide(mockHttpLayer),
      Layer.provide(cfgLayer),
    );

    const impact = await Effect.runPromise(
      Effect.gen(function* () {
        const jup = yield* JupiterClient;
        return yield* jup.quoteRoundTripImpact({
          tokenMint: SAMPLE_TOKEN,
          usdcAmountUsd: 2000,
        });
      }).pipe(Effect.provide(jupLayer)),
    );

    expect(impact.entryOutAmountRaw).toBe("1400000000");
    expect(impact.exitUsdcAmountRaw).toBe("1984000000");
    expect(impact.roundTripImpactBps).toBe(80);
    expect(impact.buyPriceImpactPct).toBeCloseTo(0.0025);
    expect(impact.sellPriceImpactPct).toBeCloseTo(0.0031);
    expect(impact.routeDexes).toEqual(["Whirlpool", "Raydium CLMM"]);
  });
});
