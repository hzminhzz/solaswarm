# SolaSwarm

**Formally Verified Solana Execution Firewall (`CopyGuard`), 5-State Epistemic Smart-Money Forensics & Live Point-in-Time Research Terminal** built from scratch during the **CoinGecko Long Tail Solana Hackathon (Dec 2026)**. Powered by **CoinGecko Analyst+/Pro Solana Onchain REST & WebSocket APIs**, **Vibestack 0.4.0 (`Quint` + `Dafny`, `168/168` obligations proved)**, **Effect 4.1.1 + Cloudflare Workers & Durable Objects**, **Neon Serverless Postgres 18**, **`@solana/kit`**, and **Jupiter Swap v1**.

- **Live Web Terminal:** `https://solaswarm.minhvh-coding.workers.dev`
- **Live API Worker:** `https://solaswarm-api.minhvh-coding.workers.dev`
- **AI Agent Skill Document:** `https://solaswarm.minhvh-coding.workers.dev/SKILL.md`
- **Research Note 3 & Live 3-Day Crucible:** `https://solaswarm.minhvh-coding.workers.dev/research`

> **Attribution:** [Powered by CoinGecko API](https://www.coingecko.com/en/api).
> **Origin & Data Honesty:** Built entirely from scratch from 1 Dec 2026 onwards during the CoinGecko Long Tail Solana Hackathon. `apps/api/src/data/solaswarm-seed.json` is a real Solana Mainnet bootstrap capture generated via `scripts/build-seed.ts` from live CoinGecko Analyst+, Solana Mainnet RPC, and Jupiter Swap v1 responses and is strictly quarantined from live Proof Wall KPIs and live cohort scoring — zero fabricated or mock results.
> **Disclaimer:** Analytics, pre-trade risk auditing, and simulation only — not financial advice. SolaSwarm never holds private keys or executes custody transactions.

---

## Terminal Preview

![SolaSwarm Pro Trade Terminal](docs/screenshots/trade-terminal.png)
*Unified Pro Trade Terminal (`/token`) — Live multi-timeframe TradingView candlesticks (`1m / 5m / 15m / 1h / 4h / 1D`, EMA 20, Smart Flow markers), real-time CoinGecko WebSocket price ticks, unified Markets Watchlist (`Stocks & RWAs` + `Solana`), tabbed `Live Tape / Safety & Controls / Top Holders / Smart Flow` deck, and non-custodial `TradeGuard` execution ticket.*

![SolaSwarm Overview Terminal](docs/screenshots/overview.png)
*Live Terminal Overview (`/`) — Focused 5-tab navigation (`Overview · Trade · Diagnose · Research · Agents` + wallet-slot `Portfolio`), global search (`/`), `1,390+`-wallet anti-bot funnel, live TradeGuard Tokenized Stocks & RWAs table (`NVDA` KYC-locked blocked, `NVDAx` split-adjusted), verified wallets, and Live Forward Audit pulse.*

![SolaSwarm Research and Live Forward Audit](docs/screenshots/research-crucible.png)
*Empirical Research & Live Forward Audit (`/research`) — Clean editorial findings from our 605-asset Mainnet audit (DEX quote traps & tokenized stock split pricing errors) alongside the live write-once Forward Audit comparing On-Chain Verified vs. Off-Exchange Funded cohorts.*

![Wallet Diagnostic Scorecard](docs/screenshots/diagnose-scorecard.png)
*Read-Only Wallet Forensics (`/diagnose`) — Plain-English edge scorecard, payoff skew leaks, drawdown curve, UTC activity cadence, and peer cohort comparison.*

![Tokenized Stocks & RWAs Screener](docs/screenshots/rwas-copyguard.png)
*Tokenized Stocks & Real-World Assets (`/rwas`) — 24/7 Solana on-chain liquidity, round-trip execution cost, automatic stock-split adjustments, and live KYC-locked Securitize `NVDA` safety block routing straight into the Trade Terminal.*

---

## 2–3 Minute Trading-Track Demo Walkthrough

Designed directly around the Trading & Financial Markets track lens — *"are the numbers right, and is the risk handled?"*:

1. **Block On-Chain Traps Before Execution (`/rwas` & `/token` CopyGuard)** — Open `/rwas` to inspect live curated Solana RWAs (`NVDAx`, `TSLAx`, `QQQx`) alongside the **Securitize `NVDA` frozen negative control** (`6yqHep7...CsF3`). Even when Jupiter routes quote `0–1 bps` on BisonFi, CopyGuard's byte-level Solana Token-2022 TLV decoder catches `DefaultAccountState=Frozen`, returns `BLOCKED` (`sellBlocked: true`), and refuses to build an unsigned buy transaction. On `/token`, size a trade in USD, inspect live Jupiter `$2k` round-trip + `$10k` depth-cliff quotes, and run live Solana Mainnet `simulateTransaction` verifying the `destAta` offset-64 token delta (or native SOL lamport delta) before signing locally with `@wallet-ui/react`.
2. **Stream Live Solana Trades & Search Instantly (`/` & `/tape`)** — Use the global search bar (`/` shortcut, `GET /v1/search`) to jump across tracked wallets, pools, tokens, and curated RWAs (local-first Neon index with CoinGecko fallback), then open `/tape` to watch live CoinGecko `G2 OnchainTrade` and `G1 OnchainSimpleTokenPrice` WebSocket updates fanned out through `SolaSwarmCoordinatorDO` (auto-closing `60s` after the last client disconnects).
3. **Audit Any Wallet Without Survivorship or Transfer-Blindness Lies (`/diagnose`)** — Diagnose a live `ACTIVE_VERIFIED` Tier A whale (`5ssX1r...8KUnDx`) vs. a rejected market maker (`Wintermute`) or transfer-blind CEX whale (`PARTIAL_OFF_DEX`). `/v1/diagnose` is strictly read-only (zero cohort-median poisoning), reconciles held bags against live Solana Mainnet RPC instead of trusting transfer-blind unrealized PnL, and refuses to fabricate defaults when measurements are missing (`UNMEASURED`).
4. **Verify Honest Empirical Receipts (`/research` & `/proof-wall`)** — Open `/research` to inspect **Research Note 3** (605 live Solana Mainnet SPL & Token-2022 mints decoded on-chain, including pre-registered hypothesis `H3-A` killed on `PUMP` and recalibrated transparently) and the **live 3-day Point-in-Time Crucible** (`pitCrucible`, `26/26` Dafny obligations, write-once Neon Postgres 18 triggers) tracking live `$2,000` Jupiter exit quotes at `t+0`, `t+15m`, `t+4h`, and `t+24h` without retroactive backfill.

---

## How CoinGecko API is used

SolaSwarm integrates **12 CoinGecko Analyst+/Pro REST endpoints** (`apps/api/src/services/coingecko.ts`) plus **2 CoinGecko WebSocket channels** (`G2 OnchainTrade` and `G1 OnchainSimpleTokenPrice` in `apps/api/src/coordinator-do.ts`), authenticated strictly server-side via the `x-cg-pro-api-key` header.

- **On-Demand WebSocket Fan-Out (`SolaSwarmCoordinatorDO`):** Opens a single upstream `wss://stream.coingecko.com/v1` connection lazily when the first browser or agent connects to `/v1/stream/trades`, subscribes to `G2 OnchainTrade` and `G1 OnchainSimpleTokenPrice` across top tracked Solana pools, tags watched live `ACTIVE_VERIFIED` wallets in real time, and closes the upstream socket `60s` after the last client disconnects so idle periods burn `0` credits.
- **Autonomous `*/3 * * * *` Discovery & Budget Guard:** A Cloudflare Cron Trigger (`ALARM_INTERVAL_MS: 180000`) acquires a Neon `worker_locks` lease and enforces an atomic persistent daily credit circuit-breaker (**`50,000 cr/day` global cap**, **`5,000 cr/day` `/v1/diagnose` cap**).
- **Hot Pool Discovery & Regime Tracking:** Discovers active liquid Solana pools via `megafilter` (`good_gt_score`, liquidity/volume floors — intentionally omitting CoinGecko's `no_honeypot` filter which currently returns 0 pools on Solana) and tracks canonical Orca SOL/USDC (`Czfq3xZZ...`) OHLCV candles for market regime classification (`RISK-ON` / `CHOPPY` / `RISK-OFF`).
- **`per_page=300` Epistemic Wallet Forensics:** Pulls up to `300` token rows per wallet (`per_page=300`), applies exact algebraic tail-loss correction, excludes base/routing mints from decided-token counts, measures DEX ledger coverage (`>=65%` required for `ACTIVE_VERIFIED`; transfer-blind CEX inflows tagged `PARTIAL_OFF_DEX` instead of mislabeled as bots), enforces 14-day closed-lot currency (`G2`) and top-1 profit concentration caps (`<=35%`), and inspects `include_anomalous=true` trades to reject atomic arb/MEV bots and market makers.
- **24h / 7d Cohort Matrix & Global Search:** Aggregates two-way proven-human vs. rejected-bot flows via live `CohortIntelStore` (`22/22` Dafny obligations) into Neon `proven_token_flows` / `wallet_token_flows` for `/v1/intel/matrix` and `/heatmap`, and powers local-first + CoinGecko fallback search on `/v1/search`.
- **Cross-Asset Solana RWAs:** Combines `/coins/markets?category=tokenized-stocks` with batched Solana onchain token metrics (`tokens/multi`, `top_holders`, `info`, `ohlcv`) to price and monitor Solana RWAs (`xStocks`, `Ondo`, `Maple`) alongside native SPL tokens.

| CoinGecko Surface | SolaSwarm Usage |
|---|---|
| `WSS /v1` (`G2 OnchainTrade`, `G1 OnchainSimpleTokenPrice`) | On-demand Durable Object WebSocket fan-out (`/v1/stream/trades`, `/tape`, live `/token` ticks, `60s` idle auto-close) |
| `GET /onchain/networks/solana/megafilter` | Autonomous `*/3` hot Solana pool discovery (`good_gt_score`, liquidity/volume floors) |
| `GET /onchain/networks/solana/tokens/{addr}/top_traders` | Diversified swing-trader cohort discovery (`traders=50–100`) |
| `GET /onchain/wallets/{addr}/pnl?per_page=300` | Full wallet PnL + algebraic tail-loss correction + DEX coverage & concentration gates |
| `GET /onchain/wallets/{addr}/trades?include_anomalous=true` | 14d closed-lot currency (`G2`), atomic arb/same-block flip detection, hold-time & UTC 7×24 heatmap |
| `GET /onchain/wallets/{addr}/balances?networks=solana` | Wallet holdings context (`h24_price_change_percentage`, `total_reserve_in_usd`, native SOL normalization) |
| `GET /onchain/wallets/{addr}/transfers?networks=solana` | Mature-wallet SPL counterparty Sybil overlap |
| `GET /onchain/networks/solana/tokens/{addr}/trades` | Live two-way smart-money tape (buys + sells) and swarm arrival ingestion |
| `GET /onchain/networks/solana/tokens/{addr}/top_holders` | Holder concentration for CopyGuard & `/token` |
| `GET /onchain/networks/solana/tokens/multi/{addrs}` | Batched RWA & token price/reserve/GT-score refreshes |
| `GET /onchain/networks/solana/tokens/{addr}/info` | Deep token metadata, GT score, and `/v1/search` fallback enrichment |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{tf}` | Canonical Orca SOL/USDC (`Czfq3xZZ...`) regime & token OHLCV sparklines |
| `GET /coins/markets?category=tokenized-stocks` | Cross-Asset Solana RWA & Tokenized Stocks Hub (`xStocks`, `Ondo`, `Maple`) |

---

## How Solana is used

SolaSwarm reads, decodes, simulates, and builds non-custodial execution payloads directly against **Solana Mainnet**:

- **`@solana/kit` Raw Byte-Level Token-2022 TLV Auditing across All 19 Mint Extensions (`apps/api/src/services/solana-rpc.ts`):** Decodes raw on-chain SPL and Token-2022 mint account bytes live on Solana Mainnet — inspecting `DefaultAccountState=Frozen`, `PermanentDelegate`, `Pausable`, `NonTransferable`, `TransferHook` (distinguishing active non-null hook programs `BLOCKED` vs. dormant hook authority `CAUTION_DORMANT_HOOK`), epoch-aware `TransferFee` (`>125 bps` or mutable unallowlisted fee authority blocked), `ScaledUiAmount` (active & pending multipliers), `MintCloseAuthority`, `ConfidentialMintBurn`, `PermissionedBurn`, and failing closed on any unknown TLV extension discriminant (`BLOCK_UNKNOWN_EXTENSION`).
- **Asymmetric `BuyGuard` vs. Salvage-Safe `ExitGuard` (`packages/swarm-machine/spec/copyGuardExec/`):** Separates entry safety from exit safety so holders are never trapped inside illiquid or buy-blocked assets. `BuyGuard` blocks all `BLOCKED` buys (`alwaysBuyBlockedNeverExecutes`), while `ExitGuard` permits salvage sells whenever `sellBlocked === false` and hard-blocks only un-transferable exits (`DefaultAccountState=Frozen`, `Paused`, `NonTransferable`, or `NoRoute`). Canonical settlement/LST mints (32-mint allowlist: USDC, USDT, SOL/wSOL, JitoSOL, mSOL, cbBTC, PYUSD, etc.) and curated RWA issuers (`xStocks`, `Ondo`, `Maple`) avoid false-positive mutable-authority blocks while keeping hard transferability blocks enforced.
- **Live Solana Mainnet `simulateTransaction` Preflight Verification:** In `/v1/copyguard/simulate`, SolaSwarm builds an unsigned Jupiter Swap v1 `VersionedTransaction`, simulates it against Solana Mainnet RPC, verifies `err === null`, reads the exact little-endian `u64` destination Associated Token Account (`destAta`) delta at **byte offset 64** (or native SOL lamport delta when selling back to SOL), and checks compute units and program logs before returning the unsigned payload to the client.
- **RPC-Verified Held-Bag Mark-to-Market (`heldBagMtmStatus`):** Wallet diagnosis reads live SPL + Token-2022 balances directly from Solana Mainnet RPC (with a `1 MB` payload guard that fails closed to `UNMEASURED` rather than silently succeeding on truncated accounts) so transfer-blind outbound CEX withdrawals never corrupt wallet scoring.
- **Depth-2 First-SOL-Funder Sybil Lineage & Dynamic Hub Detection:** Walks Solana Mainnet signatures up to depth 2 via `@solana/kit` (scanning past zero-SOL-delta memo/ATA txs), exempts verified exchange & relayer hubs (including Bybit Hot Wallet `iGdFcQoy...` and Jupiter Gasless Relayer `gasTzr94...` plus dynamic high-fanout hub detection `>=200` sigs in `<3600s`), and isolates Sybil noise so adversarial wallets cannot spoof or DoS-brick an honest 3-cluster swarm.
- **Jupiter Swap v1 Multi-Clip Depth Probes & Non-Custodial Wallet Connection:** Fetches live `$2,000` round-trip (`USDC/SOL -> token -> USDC/SOL`) and `$10,000` depth-cliff quotes from Jupiter Swap v1 (`0` CoinGecko credits on `/v1/copyguard/audit`), and connects standard Solana wallets client-side via **`@wallet-ui/react@4.4.1`** with zero private-key custody.

---

## Execution Monetization & B2B CopyGuard API

SolaSwarm monetizes execution safety and machine-readable compliance rather than paywalling or reselling CoinGecko market data:

1. **CopyGuard-Gated Buy/Sell Terminal, Quick-Trade Drawer & Non-Custodial Portfolio (`POST /v1/copyguard/simulate`, `GET /v1/portfolio/:address`):** Inline `Buy` actions across `/`, `/heatmap`, `/swarms`, `/rwas`, `/feed`, and `/tape` open a global slide-over CopyGuard Trade Drawer (with an above-the-fold Buy/Sell rail on `/token`), while `/portfolio` scans live Solana Mainnet SPL + Token-2022 holdings with per-asset CopyGuard verdicts and exact-raw `25% / 50% / 75% / 100%` salvage-safe Quick Sell. Formally proved in `packages/swarm-machine/spec/copyGuardExec/` (`34/34` Dafny obligations: `0 <= platformFeeBps <= 100`, fail-closed when fee ATA is missing, and persistent telemetry in Neon). Commercial target is **`35 bps`** vs. **`100 bps`** on Axiom/GMGN/Photon; kept strictly at **`0 bps` during the hackathon** per CoinGecko access terms.
2. **AI-Agent Skills Hub & Zero-Credit B2B CopyGuard API (`/agents`, `/SKILL.md`, `POST /v1/copyguard/audit`, `GET /v1/copyguard/schema`):** Machine-readable JSON tool schema and downloadable `SKILL.md` (`https://solaswarm.minhvh-coding.workers.dev/SKILL.md`) covering all live API and WebSocket capabilities, with Dafny-proved **`0` CoinGecko credits** on `/v1/copyguard/audit` (`alwaysB2bAuditZeroCoinGecko`), zero private-key custody, zero `$100` deposit gate, and `x402`-ready metering.

---

## Formal Verification & Empirical Receipts

| Layer | Gate | Verified Result |
|---|---|---|
| `@solaswarm/swarm-machine` | `pnpm check:machine` (`Vibestack 0.4.0` Quint + Dafny) | **`168/168` Dafny obligations proved** (`index`: 86, `cohortIntel`: 22, `copyGuardExec`: 34, `pitCrucible`: 26; all 4 wired live in `apps/api`, `0` unproved) |
| `@solaswarm/swarm-machine` | `vibestack mutate` across critical specs | **`100%` mutants killed (`0` survived)**: `index` `114/114`, `pitCrucible` `38/38`, `copyGuardExec` `16/16` |
| `@solaswarm/api` | `pnpm test:api` (`Vitest 5.1`) | **`6/6` test suites, `96/96` tests passing** (`api` 31, `option-a` 14, `neon` 16, `copyguard` 16, `scoring` 12, `coingecko` 7) across all **23** API/WebSocket endpoints (including multi-timeframe `GET /v1/token/:mint/ohlcv`), Neon PG 18 write-once triggers, `<=18` subrequests/tick CF Free-Plan budget, and DO WebSocket single-flight lifecycle |
| `@solaswarm/api` (Worker) | `pnpm typecheck:api`, `pnpm typecheck:worker`, `pnpm deploy:api:dry-run` | **0 TS errors**, Cloudflare Workers + `SolaSwarmCoordinatorDO` + Neon Serverless Postgres 18 (`*/3 * * * *` Cron Trigger, `LIMIT 400` SQL-guard hydration, `1–4 ms` warm CPU) |
| `@solaswarm/web` | `pnpm typecheck:web` & `pnpm build:web` | **0 TS errors**, **`14` terminal routes + `/SKILL.md` (`16/16` static Next.js 16.5 export pages)** with `_redirects`, `_headers`, and `favicon.ico` |
| Research Note 3 (Mainnet Census) | Live Solana Mainnet RPC + Jupiter v1 census (`/research`) | **605 live mints decoded** (`392` Token-2022, `213` SPL; Epoch `1109`, Slot `479088156`), including `130` `TransferHook` mints (`0` active / `130` dormant), `122` `ScaledUiAmount` mints (`7` deviating `>=5%`), `31/32` routable Token-2022 probes, and `15/15` pre-Phase-A canonical bluechip false-blocks eliminated |
| Live 3-Day PIT Crucible | Neon PG 18 write-once ledger (`/v1/research/crucible`) | Pre-registered prospective evaluation (`windowDays: 3`, `minLiveEntries: 20`, pass `> +150 bps`, kill `CI upper <= 0 bps`) guarded by Postgres `pit_crucible_no_delete` / `pit_crucible_write_once` triggers with `22+` live observations accruing `t+15m` / `t+4h` / `t+24h` Jupiter exit quotes |

---

## Architecture

SolaSwarm runs as **Cloudflare Workers + Durable Objects** backed by **Neon Serverless Postgres 18** over HTTP (`apps/api/src/neon-sql.ts`):

- **Write-Once Database Triggers:** Neon Postgres 18 enforces `proof_wall_no_delete`, `proof_wall_write_once`, `pit_crucible_no_delete`, and `pit_crucible_write_once` at the storage boundary so neither swarm calls nor Crucible observations can be deleted or retroactively altered.
- **Unbounded Cohort Flow Ledger & CPU-Guarded Bootstrap:** `proven_token_flows` and `wallet_token_flows` in Neon power `/v1/intel/matrix` through live `CohortIntelStore`, while SQL aggregate funnel counts + `LIMIT 400` hydration keep warm Worker requests at `1–4 ms` CPU on Cloudflare's Free Plan.
- **On-Demand CoinGecko WebSocket Hub:** `SolaSwarmCoordinatorDO` multiplexes a single upstream CoinGecko `G2`/`G1` WebSocket to all connected `/v1/stream/trades` clients with single-flight handshake protection and automatic `60s` idle close.
- **Read-Only `/v1/diagnose`:** On-demand wallet diagnostics run live CoinGecko + Solana RPC checks without mutating shared cohort medians or polluting discovery tables.

```text
solaswarm/
├── packages/swarm-machine/       # Vibestack 0.4.0 Quint + Dafny formally verified specs (168/168 proved)
│   ├── spec/index.md             # SwarmPhase, $1k arrival floor, decoupled clock, anti-DoS Sybil quorum (86)
│   ├── spec/index.proof.dfy      # Dafny conjunct decomposition lemma
│   ├── spec/cohortIntel/         # 2D Cohort Positioning Matrix formal spec (22)
│   ├── spec/copyGuardExec/       # BuyGuard/ExitGuard split, fee cap & 0-credit audit gate spec (34)
│   ├── spec/pitCrucible/         # Write-once Point-in-Time Crucible horizon state machine (26)
│   └── src/                      # Effect 4.1.1 boundary validators, Token-2022 masks, live Stores
├── apps/api/                     # Effect 4.1.1 BFF on Cloudflare Workers + DO + Neon Postgres 18
│   ├── src/data/solaswarm-seed.json  # Real Mainnet bootstrap snapshot (quarantined from live KPIs)
│   ├── src/services/
│   │   ├── coingecko.ts          # 12 CoinGecko Analyst+/Pro REST endpoints, per_page=300, credit gate
│   │   ├── jupiter.ts            # Jupiter Swap v1 paced client, $2k RT & $10k depth-cliff quotes
│   │   ├── solana-rpc.ts         # @solana/kit 19-ext TLV decoder, depth-2 funder/hub trace, simulateTransaction
│   │   └── swarm-engine.ts       # */3 Cron phases, CohortIntelStore, PIT Crucible, read-only /v1/diagnose
│   ├── src/domain/               # contracts, 5-state epistemic scoring, rwa-catalog, copyguard, diagnostics
│   ├── src/neon-sql.ts           # Neon Serverless Postgres 18 HTTP SQL client
│   ├── src/persistence.ts        # Neon Postgres 18 (prod) + memory/DO SQLite layers, write-once triggers
│   ├── src/coordinator-do.ts     # On-demand CoinGecko G2/G1 WebSocket fan-out hub & DO coordinator
│   ├── src/app.ts                # HTTP router (22 API/WS endpoints total with Worker/DO), CORS & security headers
│   └── src/worker.ts             # Cloudflare Worker entrypoint (fetch + */3 * * * * scheduled Cron)
├── apps/web/                     # Next.js 16.5 static export (14 routes + /SKILL.md) + @wallet-ui/react@4.4.1
│   ├── public/SKILL.md           # Downloadable AI-agent skill definition (12 endpoint sections)
│   ├── public/favicon.ico        # Site icon
│   ├── public/_headers           # Strict CSP, X-Frame-Options: DENY, nosniff, Permissions-Policy
│   ├── public/_redirects         # /token/*, /wallet/*, /diagnostic/result/* -> canonical query routes
│   └── src/app/                  # /, /token, /portfolio, /agents, /heatmap, /swarms, /feed, /tape, /leaderboard, /proof-wall, /research, /rwas, /wallet, /diagnose
├── docs/screenshots/             # Live Dec 9 desktop terminal captures embedded above
├── scripts/
│   ├── apply-neon-schema.ts      # Idempotent Neon Postgres 18 schema & write-once trigger migration
│   ├── rescore-neon-wallets.ts   # Two-stage paid-RPC Phase-B epistemic rescore runner
│   ├── discover-neon-wallets.ts  # Unbiased live Phase-B Solana swing-trader discovery runner
│   ├── crucible.ts               # Live Solana Mainnet 5-assertion verification harness
│   ├── build-seed.ts             # Live Solana Mainnet seed snapshot generator
│   └── load-dev-env.ts           # Dev-only local CLI key loader (never bundled into Workers)
└── LICENSE                       # MIT License
```

---

## Local Development & Verification

Requires **Node.js >= 26** and **pnpm** (Dafny + Vibestack are required only if re-running formal proof checks).

```bash
git clone https://github.com/hzminhzz/solaswarm.git
cd solaswarm
cp .env.example .env
# Set COINGECKO_API_KEY (plus optional NEON_DATABASE_URL / SOLANA_RPC_URL / JUPITER_API_KEY) in .env
# Never commit .env. apps/api automatically loads root .env via --env-file-if-exists=../../.env.

pnpm install

# 1. Typecheck, unit/integration tests (95/95), and Cloudflare Worker bundle dry-run
pnpm typecheck:api
pnpm typecheck:worker
pnpm test:api
pnpm deploy:api:dry-run

# 2. Formal verification (Quint + Dafny 168/168 check + mutation suite)
pnpm check:machine
pnpm mutate:machine

# 3. Build Next.js 16.5 static web bundle (16/16 static export pages)
pnpm typecheck:web
pnpm build:web

# 4. Run locally (API binds 127.0.0.1:8787 and loads root .env; web reads NEXT_PUBLIC_API_BASE_URL)
pnpm --filter @solaswarm/api dev
NEXT_PUBLIC_API_BASE_URL=http://localhost:8787 pnpm --filter @solaswarm/web dev
```

*(Optional live Solana Mainnet crucible check with `COINGECKO_API_KEY` set: `pnpm crucible`.)*

---

## Cloudflare Workers + Neon Deployment

1. Apply the Neon Postgres 18 schema & write-once triggers (idempotent):
   ```bash
   node --env-file-if-exists=.env scripts/apply-neon-schema.ts
   ```
2. Authenticate Wrangler (interactive terminal or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`):
   ```bash
   pnpm --filter @solaswarm/api exec wrangler login
   ```
3. Provision secrets on the API Worker (`solaswarm-api`) — never commit secrets into `wrangler.jsonc`:
   ```bash
   pnpm --filter @solaswarm/api exec wrangler secret put NEON_DATABASE_URL
   pnpm --filter @solaswarm/api exec wrangler secret put COINGECKO_API_KEY
   # Optional dedicated Solana Mainnet RPC / Jupiter Pro key:
   # pnpm --filter @solaswarm/api exec wrangler secret put SOLANA_RPC_URL
   # pnpm --filter @solaswarm/api exec wrangler secret put JUPITER_API_KEY
   ```
4. Deploy the API Worker (`https://solaswarm-api.minhvh-coding.workers.dev`, `*/3 * * * *` Cron Trigger + `SolaSwarmCoordinatorDO` WebSocket hub):
   ```bash
   pnpm --filter @solaswarm/api deploy:cf
   ```
5. Build and deploy the static frontend (`apps/web/out/` -> `https://solaswarm.minhvh-coding.workers.dev`):
   ```bash
   NEXT_PUBLIC_API_BASE_URL=https://solaswarm-api.minhvh-coding.workers.dev pnpm build:web
   pnpm --filter @solaswarm/api exec wrangler deploy --config ../web/wrangler.jsonc
   ```
