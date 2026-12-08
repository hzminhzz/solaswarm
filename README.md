# SolaSwarm

**Formally Verified Solana Smart-Money, Cross-Asset RWA & CopyGuard Terminal** built from scratch during the **CoinGecko Solana Hackathon (Dec 2026)**. Powered by **CoinGecko Analyst+ Solana Onchain APIs**, **Vibestack 0.4.0 (`Quint` + `Dafny`)**, **Effect 4.1.1 + Cloudflare Workers**, **Neon Serverless Postgres 18**, **`@solana/kit`**, and **Jupiter Swap v1**.

- **Live Web Terminal:** `https://solaswarm.minhvh-coding.workers.dev`
- **Live API Worker:** `https://solaswarm-api.minhvh-coding.workers.dev`

> **Attribution:** [Powered by CoinGecko API](https://www.coingecko.com/en/api).
> **Origin & Data Honesty:** Built from scratch during the CoinGecko Solana Hackathon (Dec 2026). `data/seed-snapshot.json` is a real Solana Mainnet bootstrap capture generated via `scripts/build-seed.ts` from live CoinGecko Analyst+, Solana Mainnet RPC, and Jupiter Swap v1 responses — zero fabricated or mock results.
> **Disclaimer:** Analytics and simulation only — not financial advice. SolaSwarm never holds private keys or executes custody transactions.

---

## Terminal Preview

![SolaSwarm Overview Terminal](docs/screenshots/overview.png)
*Live Terminal Overview (`/`) — Solana market regime pulse, anti-bot cohort funnel, active formally verified swarms, and live smart-money tape.*

![2D Cohort Positioning Matrix](docs/screenshots/heatmap-matrix.png)
*2D Cohort Positioning Matrix (`/heatmap`) — Tier A/B proven humans vs. developing traders and rejected bots/MMs across top Solana tokens and curated RWAs over `24h` and `7d` horizons.*

![Wallet Diagnostic Scorecard](docs/screenshots/diagnose-scorecard.png)
*Live Wallet Forensic Scorecard (`/diagnose`) — `per_page=300` tail-loss-corrected PnL, anti-bot verdict, expectancy/payoff breakdown, equity curve, and UTC 7×24 activity heatmap persisted directly to Neon Postgres.*

![RWA Hub & CopyGuard](docs/screenshots/rwas-copyguard.png)
*Cross-Asset Solana RWA Hub & CopyGuard (`/rwas`) — Live Jupiter Swap v1 round-trip quotes and disclosed issuer restrictions for curated RWAs alongside the automatically blocked Securitize `NVDA` frozen negative control.*

---

## 2–3 Minute Trading-Track Demo Walkthrough

1. **Find Consensus & Divergence (`/heatmap`)** — Open `/heatmap` to scan the 2D Cohort Positioning Matrix across `24h` and `7d` horizons. Compare where formally classified **Tier A/B Proven Humans** are accumulating against **Rejected Bots/MMs**, backed by the `cohortIntel` Vibestack spec (`22` Dafny obligations) and unbounded Neon `proven_token_flows` / `wallet_token_flows` ledgers.
2. **Vet Any Wallet Live (`/diagnose`)** — Click a proven Tier A/B whale preset vs. a rejected bot/MM receipt (or paste any Solana wallet address) on `/diagnose`. SolaSwarm fetches live `per_page=300` CoinGecko wallet PnL + trades + `@solana/kit` depth-2 first-funder lineage, runs the 2-stage deterministic anti-bot scorer, and **persists every live diagnosis straight into Neon Postgres** (the `/v1/diagnose` live-persistence flywheel).
3. **Size, Audit & Simulate Execution (`/rwas` & `/token` CopyGuard)** — Visit `/rwas` to inspect executable curated Solana RWAs (`xStocks`, `Ondo`, `Maple`) with live Jupiter Swap v1 round-trip quotes and disclosed `issuerRestrictions` versus the **Securitize `NVDA` frozen negative control**, which CopyGuard automatically blocks on `DefaultAccountState=Frozen`. Open any token on `/token` to size a trade in USD, run live Jupiter buy-then-exit impact checks, and execute a real Solana Mainnet `simulateTransaction` verifying the `destAta` offset-64 balance delta before signing with `@wallet-ui/react`.
4. **Verify Honest Immutable Receipts (`/proof-wall`)** — Open `/proof-wall` to audit every confirmed swarm receipt and resolved outcome. Write-once immutability is proved at specification time (`130/130` Dafny obligations, `100%` mutants killed) and enforced at the database boundary by **Neon Serverless Postgres 18** `BEFORE DELETE` and `BEFORE UPDATE` triggers (`proof_wall_no_delete`, `proof_wall_write_once`).

---

## How CoinGecko API is used

SolaSwarm integrates **12 CoinGecko Analyst+/Pro endpoints** (`apps/api/src/services/coingecko.ts`), authenticated strictly server-side via the `x-cg-pro-api-key` header. Rather than burning credits on always-on WebSocket trade streams (`0.1 cr/msg`), SolaSwarm coordinates rotating refreshes on a **`*/15 * * * *` Cloudflare Cron Trigger** using a Neon `worker_locks` lease and an atomic persistent daily credit circuit-breaker (**`50,000 cr/day` global cap**, **`5,000 cr/day` `/v1/diagnose` cap**):

- **Hot Pool Discovery & Regime Tracking:** Discovers active, liquid Solana pools via `megafilter` (`good_gt_score`, liquidity/volume floors) and tracks canonical Orca SOL/USDC (`Czfq3xZZ...`) candles for market regime classification (`RISK-ON` / `CHOPPY` / `RISK-OFF`).
- **`per_page=300` Tail-Loss-Corrected Wallet PnL:** Pulls up to `300` token rows per wallet (`per_page=300`) and applies exact algebraic tail-loss correction plus off-DEX inventory taint accounting so high-win-rate negative-skew bagholders cannot masquerade as smart money.
- **Deterministic Anti-Bot & MM Filtering:** Inspects anomalous trades (`include_anomalous=true`), same-block flips, hold-time distributions, trade-frequency ceilings, and SPL counterparty transfer overlaps to reject atomic arbitrage bots and market makers before cohort admission.
- **24h / 7d Cohort Flow Matrices:** Aggregates two-way proven-wallet and rejected-bot buy/sell flows across Solana pools into Neon `proven_token_flows` and `wallet_token_flows` to power `/v1/intel/matrix` and `/heatmap`.
- **Tokenized Stocks & Cross-Asset RWAs:** Combines `/coins/markets?category=tokenized-stocks` with batched Solana onchain token metrics (`tokens/multi`, `top_holders`, `info`, `ohlcv`) to price and monitor Solana RWAs (`xStocks`, `Ondo`, `Maple`) alongside native SPL tokens.

| CoinGecko Endpoint | SolaSwarm Surface |
|---|---|
| `GET /onchain/networks/solana/megafilter` | Hot Solana pool discovery (`good_gt_score`, liquidity/volume floors) |
| `GET /onchain/networks/solana/tokens/{addr}/top_traders` | Smart-money cohort discovery (`traders=50`, pre-filtered before PnL fetch) |
| `GET /onchain/wallets/{addr}/pnl?per_page=300` | Full wallet PnL + algebraic tail-loss correction + off-DEX taint |
| `GET /onchain/wallets/{addr}/trades?include_anomalous=true` | Atomic arb / same-block flipper / hold-time / UTC 7×24 heatmap |
| `GET /onchain/wallets/{addr}/balances?networks=solana` | Live holdings (`h24_price_change_percentage`, `total_reserve_in_usd`, native SOL normalization) |
| `GET /onchain/wallets/{addr}/transfers?networks=solana` | Mature-wallet SPL counterparty Sybil overlap |
| `GET /onchain/networks/solana/tokens/{addr}/trades` | Live two-way smart-money tape (buys + sells) |
| `GET /onchain/networks/solana/tokens/{addr}/top_holders` | Holder concentration for CopyGuard & `/token` |
| `GET /onchain/networks/solana/tokens/multi/{addrs}` | Batched RWA & token price/reserve/GT-score refreshes |
| `GET /onchain/networks/solana/tokens/{addr}/info` | Deep token metadata & GT score details |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{tf}` | Canonical Orca SOL/USDC (`Czfq3xZZ...`) regime & token OHLCV sparklines |
| `GET /coins/markets?category=tokenized-stocks` | Cross-Asset Solana RWA & Tokenized Stocks Hub (`xStocks`, `Ondo`, `Maple`) |

---

## How Solana is used

SolaSwarm reads, audits, simulates, and builds non-custodial execution payloads directly against **Solana Mainnet**:

- **`@solana/kit` SPL & Token-2022 Mint Extension Audits (`apps/api/src/services/solana-rpc.ts`):** Inspects raw on-chain mint account bytes and Token-2022 TLV extensions live on Solana Mainnet, decoding `DefaultAccountState=Frozen`, `PermanentDelegate`, `Pausable`, `NonTransferable`, `TransferHook`, `TransferFee` (`max(olderTransferFee, newerTransferFee) > 125 bps` one-way blocked), and `ScaledUiAmount`. Permissionless tokens with blocking extensions are automatically blocked; curated regulated RWAs (`xStocks`, `Ondo`, `Maple`) are explicitly allowlisted only when executable, with all `issuerRestrictions` disclosed, while frozen mints such as Securitize `NVDA` (`DefaultAccountState=Frozen`) serve as live blocked negative controls.
- **Depth-2 First-SOL-Funder Sybil Lineage Tracing:** Walks Solana Mainnet transaction signatures via `@solana/kit` up to depth 2 to identify each wallet's first SOL funder and root funder, applying a curated Solana CEX hot-wallet exemption so genuine retail exchange withdrawals are not falsely collapsed while multi-wallet Sybil clusters funded from the same operator cannot inflate swarm cluster counts.
- **Live Solana Mainnet `simulateTransaction` ATA Offset-64 Verification:** In CopyGuard (`/v1/copyguard/simulate`), SolaSwarm simulates the real unsigned swap transaction on Solana Mainnet with `accounts` inspection on the destination Associated Token Account (`destAta`) and reads the exact little-endian `u64` balance delta at **byte offset 64** of the SPL / Token-2022 account data alongside compute units and execution logs.
- **Jupiter Swap v1 Round-Trip Quotes & Unsigned Transaction Building (`apps/api/src/services/jupiter.ts`):** Fetches live buy (`USDC -> token`) and immediate exit (`token -> USDC`) quotes from Jupiter Swap v1 to measure true round-trip slippage in basis points (`>250 bps` rejected by CopyGuard / LiquidityGate) and builds non-custodial unsigned VersionedTransactions ready for client-side wallet signing.
- **Non-Custodial Wallet Connection (`@wallet-ui/react@4.4.1`):** Connects standard Solana wallets in the Next.js terminal so users can pass their own public key into `/diagnose` and CopyGuard simulation/transaction previews without SolaSwarm ever touching private keys.

---

## Execution Monetization & B2B CopyGuard API

SolaSwarm monetizes execution safety and machine-readable compliance rather than paywalling or reselling CoinGecko market data:

1. **CopyGuard-Gated Buy/Sell Terminal, Quick-Trade Drawer & Non-Custodial Portfolio (`POST /v1/copyguard/simulate`, `GET /v1/portfolio/:address`):** Inline `Buy` buttons across `/`, `/heatmap`, `/swarms`, `/rwas`, `/feed`, and `/tape` open a global slide-over CopyGuard Trade Drawer (with an above-the-fold sticky Buy/Sell rail on `/token`), while `/portfolio` reads live Solana Mainnet SPL + Token-2022 balances with per-holding CopyGuard verdicts and `25% / 50% / 75% / 100%` exact-raw Quick Sell. Both Buy (`USDC/SOL -> token`) and Sell (`token -> USDC/SOL`) route through **Jupiter Swap v1 `ExactIn`** using settlement-mint `feeAccount`s (`USDC` / `WSOL`) and `platformFeeBps`, formally proved in `packages/swarm-machine/spec/copyGuardExec/` (`22` Dafny obligations: `platformFeeBps <= 100` cap and fail-closed whenever a fee account is missing). Commercial target is **`35 bps`** vs. **`100 bps`** on Axiom/GMGN/Photon; kept strictly at **`0 bps` during the hackathon** per CoinGecko hackathon access terms.
2. **AI-Agent Skills Hub & B2B CopyGuard API (`/agents`, `/SKILL.md`, `POST /v1/copyguard/audit`, `GET /v1/copyguard/schema`):** Dedicated agent hub with a downloadable `SKILL.md` (`https://solaswarm.minhvh-coding.workers.dev/SKILL.md`), live CopyGuard Audit playground, and 8 live-endpoint skills returning deterministic verdicts (`SAFE` / `CAUTION` / `BLOCKED`), `canExecute`, and `machineCode` with **zero private-key custody**, **zero `$100` deposit gate**, **`x402`-ready** metering (`$0.005/call` planned), and Dafny-proved **`0` CoinGecko credits** on `/v1/copyguard/audit` (pure Solana Mainnet RPC + Jupiter Swap v1).

---

## Why SolaSwarm Exists

Traditional smart-money dashboards break on Solana spot DEXs in four structural ways that SolaSwarm solves by construction:

1. **Win-Rate Illusion & Bot/MM Pollution:** Ranking wallets by raw win rate or page-1 realized PnL promotes negative-skew bagholders (high WR, deeply negative PnL) and institutional market makers / atomic arbitrage bots (e.g., Wintermute `MfDuWeqS...`).
   - **SolaSwarm fix:** CoinGecko `per_page=300` wallet PnL with exact algebraic tail-loss correction, a 2-stage deterministic anti-bot classifier (entity denylist, `>25%` off-DEX inventory taint, thin-spread/hyper-turnover MM detection, same-tx atomic arb, same-block flippers, `<300s` hold-time floor, `>200` trades/day ceiling), and a formal `$5,000` realized PnL floor enforced inside `@solaswarm/swarm-machine`.
2. **Sybil Cluster Inflation & 2-Wallet Ping-Pong:** Single operators funding multiple fresh wallets or alternating `A -> B -> A` can fake "3 smart wallets buying."
   - **SolaSwarm fix:** Depth-2 `@solana/kit` first-SOL-funder tracing + curated Solana CEX hot-wallet exemption + mature SPL transfer counterparty overlap & co-arrival clustering, backed by flat-scalar `wallet1Hash/wallet2Hash/cluster1Hash/cluster2Hash` distinctness proved in Dafny (while keeping legitimate single-wallet DCA fills idempotent so they never poison `sybilFlags`).
3. **Unexecutable Liquidity & Token-2022 Traps:** Alerting on thin pools (`>250 bps` round-trip slippage) or Token-2022 mints with `DefaultAccountState=Frozen`, `Pausable`, `PermanentDelegate`, `TransferHook`, or upcoming fee hikes traps followers.
   - **SolaSwarm fix:** **CopyGuard** combines live `@solana/kit` SPL/Token-2022 mint inspection (`max(olderTransferFee, newerTransferFee) > 125 bps` one-way blocked; strict permissionless default + explicit allowlist ONLY for curated regulated RWAs like xStocks/Ondo/Maple with `issuerRestrictions` surfaced) + live **Jupiter Swap v1** buy-then-exit round-trip quotes + Solana Mainnet `simulateTransaction` (`destAta` offset-64 balance delta).
4. **Mutable / Cherry-Picked Performance Claims:** Self-reported hit rates invite retroactive deletion of losing calls.
   - **SolaSwarm fix:** Write-once monotonic **Proof Wall** proved in Quint/Dafny AND enforced at the database layer via **Neon Serverless Postgres 18** `BEFORE DELETE` and `BEFORE UPDATE` triggers (`proof_wall_no_delete`, `proof_wall_write_once`) — with matching SQLite triggers retained for local/DO compatibility.

---

## Formal Verification & Test Receipts

| Layer | Gate | Verified Result |
|---|---|---|
| `@solaswarm/swarm-machine` | `vibestack check --frozen` (`Vibestack 0.4.0` Quint + Dafny) | **`130/130` Dafny obligations proved** (`86` swarm-machine + `22` `cohortIntel` + `22` `copyGuardExec`, `0` unproved) |
| `@solaswarm/swarm-machine` | `pnpm mutate:machine` | **`100%` mutants killed (`0` survived)** |
| `@solaswarm/api` | `pnpm test:api` (`Vitest 5.1`) | **`5/5` test suites, `64/64` tests passing** (all 18 HTTP routes including `/v1/portfolio/:address`, `/v1/copyguard/audit`, `/v1/copyguard/schema`, Neon Postgres 18 persistence & write-once triggers, IPv6 `/48` rate limits, atomic credit circuit-breaker, SingleFlight coalescing, CopyGuard, anti-bot scoring, `/v1/intel/matrix`) |
| `@solaswarm/api` (Worker) | `pnpm typecheck:api` & `pnpm typecheck:worker` | **0 TS errors**, pure Cloudflare Workers + Neon Serverless Postgres 18 HTTP runtime (`*/15 * * * *` Cron Trigger + `worker_locks` lease) |
| Live Solana Mainnet Crucible | `pnpm crucible` | **5/5 live mainnet assertions passed** (`syntheticFallbackCount=0`, Wintermute bot rejected live, Securitize `NVDA` frozen blocked, xStocks `NVDAx` scaled UI allowlisted, live Jupiter round-trip impact & OHLCV outcome) |
| `@solaswarm/web` | `pnpm typecheck:web` & `pnpm build:web` | **0 TS errors**, **`13/13` static Next.js 16.5 routes** (`/`, `/token`, `/portfolio`, `/agents`, `/heatmap`, `/swarms`, `/feed`, `/tape`, `/leaderboard`, `/proof-wall`, `/rwas`, `/wallet`, `/diagnose`) + `/SKILL.md` exported to `apps/web/out/` with `_redirects` & `_headers` |

---

## Architecture

SolaSwarm runs as **pure Cloudflare Workers** backed by **Neon Serverless Postgres 18** over HTTP (`apps/api/src/neon-sql.ts`):

- **Write-Once Proof Wall Triggers:** Postgres `proof_wall_no_delete` and `proof_wall_write_once` triggers reject deletions and post-resolution mutations at the database boundary.
- **Unbounded Cohort Flow Ledger:** `proven_token_flows` and `wallet_token_flows` tables in Neon persist historical buy/sell flows across horizons without Durable Object row caps, powering `/v1/intel/matrix` and `/heatmap`.
- **Cron Trigger + Lease Coordination:** A `*/15 * * * *` Cloudflare Cron Trigger acquires a `worker_locks` lease in Neon before executing each rotating CoinGecko/Solana/Jupiter refresh phase, preventing overlapping ticks across edge isolates.
- **`/v1/diagnose` Live-Persistence Flywheel:** Every on-demand wallet diagnosis runs live CoinGecko + Solana RPC checks and atomically persists newly scored wallets and flows into Neon, continuously expanding live cohort coverage beyond scheduled ticks.

```text
solaswarm/
├── packages/swarm-machine/      # Vibestack 0.4.0 Quint + Dafny formally verified specs (130/130 proved)
│   ├── spec/index.md            # SwarmPhase, SmartWallet, LiquidityGate, Proof Wall invariants (86 obligations)
│   ├── spec/index.proof.dfy     # Dafny conjunct decomposition lemma
│   ├── spec/cohortIntel/        # 2D Cohort Positioning Matrix formal spec (22 obligations)
│   ├── spec/copyGuardExec/      # CopyGuard execution fee cap & 0-credit audit gate spec (22 obligations)
│   └── src/index.ts             # Effect 4.1.1 boundary validators, Token-2022 masks, SwarmFormationStore
├── apps/api/                    # Effect 4.1.1 BFF on Cloudflare Workers + Neon Serverless Postgres 18
│   ├── src/services/
│   │   ├── coingecko.ts         # 12 CoinGecko Analyst+/Pro endpoints, per_page=300, credit gate
│   │   ├── jupiter.ts           # Jupiter Swap v1 paced client + round-trip impact quotes
│   │   ├── solana-rpc.ts        # @solana/kit mint audits, depth-2 funder trace, simulateTransaction
│   │   └── swarm-engine.ts      # Scheduled phase runner, /v1/intel/matrix, /v1/diagnose flywheel
│   ├── src/domain/              # contracts, anti-bot scoring, rwa-catalog, copyguard, diagnostics
│   ├── src/neon-sql.ts          # Neon Serverless Postgres 18 HTTP SQL client
│   ├── src/persistence.ts       # Neon Postgres 18 (prod) + memory/DO SQLite layers, write-once triggers, worker_locks
│   ├── src/rate-limit.ts        # CF-Connecting-IP + IPv6 /48 normalization
│   ├── src/single-flight.ts     # Effect Deferred request coalescing
│   ├── src/app.ts               # 18 HTTP routes (+ /v1/portfolio/:address), strict CORS & security headers
│   ├── src/coordinator-do.ts    # WorkerEnv config builder + fallback DO coordinator
│   └── src/worker.ts            # Cloudflare Worker entrypoint (fetch + */15 * * * * scheduled Cron)
├── apps/web/                    # Next.js 16.5 static export (13/13 routes) + @wallet-ui/react@4.4.1
│   ├── public/SKILL.md          # Downloadable AI-agent skill definition for CopyGuard & smart-money APIs
│   ├── public/_headers          # Strict CSP, X-Frame-Options: DENY, nosniff, Permissions-Policy
│   ├── public/_redirects        # /token/*, /wallet/*, /diagnostic/result/* -> canonical query routes
│   └── src/app/                 # /, /token, /portfolio, /agents, /heatmap, /swarms, /feed, /tape, /leaderboard, /proof-wall, /rwas, /wallet, /diagnose
├── docs/screenshots/            # Verified desktop terminal captures embedded above
└── scripts/
    ├── load-dev-env.ts          # Dev-only local CLI key loader (never bundled into Workers)
    ├── crucible.ts              # Live Solana Mainnet 5-assertion verification harness
    └── build-seed.ts            # Live Solana Mainnet seed snapshot generator
```

---

## Local Development & Verification

Requires **Node.js >= 26** and **pnpm**.

```bash
cd solaswarm
cp .env.example .env
# Set COINGECKO_API_KEY (plus optional NEON_DATABASE_URL / JUPITER_API_KEY) in .env — never commit .env
# Web terminal connects to NEXT_PUBLIC_API_BASE_URL=http://localhost:8787 (matching .env.example)

pnpm install

# 1. Formal verification (Quint + Dafny frozen check + mutation suite)
pnpm --filter @solaswarm/swarm-machine exec vibestack check --frozen
pnpm mutate:machine

# 2. Typecheck, unit/integration tests, and Cloudflare Worker bundle check
pnpm typecheck:api
pnpm typecheck:worker
pnpm test:api
pnpm deploy:api:dry-run

# 3. Live Solana Mainnet crucible & seed refresh (requires COINGECKO_API_KEY)
pnpm crucible
pnpm seed:build

# 4. Build Next.js 16.5 static web bundle (11/11 routes)
pnpm typecheck:web
pnpm build:web

# 5. Run locally (API binds 127.0.0.1:8787; web reads NEXT_PUBLIC_API_BASE_URL)
pnpm --filter @solaswarm/api dev
NEXT_PUBLIC_API_BASE_URL=http://localhost:8787 pnpm --filter @solaswarm/web dev
```

---

## Cloudflare Workers + Neon Deployment

1. Authenticate Wrangler (interactive terminal or `CLOUDFLARE_API_TOKEN`):
   ```bash
   pnpm --filter @solaswarm/api exec wrangler login
   ```
2. Provision required secrets on the API Worker (`solaswarm-api`) — never commit secrets into `wrangler.jsonc`:
   ```bash
   pnpm --filter @solaswarm/api exec wrangler secret put NEON_DATABASE_URL
   pnpm --filter @solaswarm/api exec wrangler secret put COINGECKO_API_KEY
   # Optional custom Solana RPC / Jupiter Pro key:
   # pnpm --filter @solaswarm/api exec wrangler secret put SOLANA_RPC_URL
   # pnpm --filter @solaswarm/api exec wrangler secret put JUPITER_API_KEY
   ```
3. Deploy the API Worker (`https://solaswarm-api.minhvh-coding.workers.dev`, with `*/15 * * * *` Cron Trigger + Neon Postgres 18):
   ```bash
   pnpm --filter @solaswarm/api deploy:cf
   ```
4. Build and deploy the static frontend (`apps/web/out/` -> `https://solaswarm.minhvh-coding.workers.dev`):
   ```bash
   NEXT_PUBLIC_API_BASE_URL=https://solaswarm-api.minhvh-coding.workers.dev pnpm build:web
   pnpm --filter @solaswarm/api exec wrangler deploy --config ../web/wrangler.jsonc
   ```
