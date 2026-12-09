---
name: solaswarm-copyguard
description: Pre-trade Solana SPL and Token-2022 risk auditing, anti-Sybil smart-money swarm consensus, and non-custodial CopyGuard-gated Jupiter Swap v1 simulation for AI trading agents.
---

# SolaSwarm CopyGuard & Smart-Money Agent Skill

Use SolaSwarm to audit Solana SPL and Token-2022 mints (including tokenized equities / RWAs), verify anti-Sybil smart-money swarm consensus, inspect wallet edge or bot taint, and build preflight-verified non-custodial Jupiter Swap v1 transactions.

- **Production API Base URL:** `https://solaswarm-api.minhvh-coding.workers.dev`
- **Skill Document URL:** `https://solaswarm.minhvh-coding.workers.dev/SKILL.md`
- **Research & 3d Crucible UI:** `https://solaswarm.minhvh-coding.workers.dev/research`
- **Machine-Readable Tool Schema:** `https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/schema`

## Core Safety Contract

Formally verified by **Vibestack 0.4.0 (Quint + Dafny)** with **168/168 obligations proved** (`86` `index` / `swarmMachine` + `22` `cohortIntel` + `34` `copyGuardExec` + `26` `pitCrucible`; `38/38` `pitCrucible` and `16/16` `copyGuardExec` mutants killed):

1. **Zero CoinGecko Credits on Audit (`alwaysB2bAuditZeroCoinGecko`):** `POST /v1/copyguard/audit` consumes strictly `0` CoinGecko credits. It runs exclusively against Solana Mainnet RPC (mint account + Token-2022 TLV extensions) and Jupiter Swap v1 quotes.
2. **Asymmetric Execution Gate (`BuyGuard` vs salvage-safe `ExitGuard`):**
   - **BuyGuard (`alwaysBuyBlockedNeverExecutes`):** **NEVER** execute, sign, or broadcast a **buy** (`side === "buy"`) when `verdict === "BLOCKED"` (`canExecute === false`). `POST /v1/copyguard/simulate` enforces `simulation === null` on `BLOCKED` buys and refuses to construct an unsigned swap transaction.
   - **ExitGuard (`alwaysHardSellBlockedNeverExecutes`, `alwaysSellBlockedImpliesBlocked`):** **NEVER** execute a **sell** (`side === "sell"`) when `copyGuard.sellBlocked === true` (hard transferability blocks: `DefaultAccountState=Frozen`, `Paused`, or `NonTransferable`). When `verdict === "BLOCKED"` and `copyGuard.sellBlocked === false` (e.g., thin liquidity, elevated slippage, or mutable authority risk), **salvage sells remain permitted** so holders are never trapped — agents must warn explicitly about elevated slippage/risk and still verify `simulation.err === null`.
   - **4-State Verdicts (`SAFE | CAUTION | UNMEASURED | BLOCKED`):** `UNMEASURED` means mint safety inspection ran but live liquidity or round-trip quote could not be measured. **NEVER treat `UNMEASURED` as `SAFE`** — verify a live quote and Mainnet simulation receipt before sizing.
   - **Canonical Settlement / LST & Curated RWA Allowlists:** Canonical settlement mints and major Solana LSTs (`canonicalSettlementAllowlisted === true`, e.g., USDC, USDT, SOL/wSOL, JitoSOL, mSOL) and curated RWA issuers (`curatedRwaAllowlisted === true`, e.g., Backed xStocks / Ondo) are exempt from false-positive mutable-authority buy blocks while still enforcing hard transferability blocks (`DefaultAccountState=Frozen`, `Paused`, `NonTransferable`, active `TransferHook`, excessive `TransferFee`, and unknown Token-2022 extensions).
3. **Non-Custodial, Zero Deposit Gate:** SolaSwarm **NEVER** asks for, transmits, or holds private keys, and requires **NO `$100` balance or deposit gate**. `POST /v1/copyguard/simulate` returns an unsigned base64 Solana `VersionedTransaction` verified via Mainnet `simulateTransaction` (`destAtaDeltaRaw`, `unitsConsumed`, `logsPreview`). The user wallet or local agent signer always signs locally.
4. **Bounded Execution Fees (`alwaysFeeBoundedAndAccounted`):** Execution fee is formally bounded `0 <= platformFeeBps <= 100` (`0 bps` hackathon preview; `35 bps` standard target vs `100 bps` legacy terminals) and fails closed to `0` if a settlement-matched fee ATA is not configured.
5. **Write-Once Signal & Point-in-Time Crucible Accountability:** Confirmed swarms are recorded into an append-only Proof Wall backed by write-once SQL triggers (`proof_wall_no_delete`, `proof_wall_write_once`) with synthetic `seed:` fixtures strictly quarantined from live KPIs, and live Point-in-Time Crucible observations (`pitCrucible`, `26/26` Dafny obligations, `38/38` mutants killed) are write-once with zero retroactive backdating. Swarm arrivals enforce a formally verified `$1,000` minimum trade floor (`minArrivalVolumeCents = 100000`), decouple `tradeTs` from the monotonic observation clock (`lastEntryAt <= clock`) to eliminate out-of-order burst drops, and isolate Sybil noise without DoS-bricking 3 independent honest clusters (`114/114` `index` mutants killed). Cohort matrix aggregation runs live through `CohortIntelStore` (`22/22` Dafny obligations).
6. **5-State Epistemic Wallet Verdicts (`ACTIVE_VERIFIED | PARTIAL_OFF_DEX | UNMEASURED | BOT_OR_ARB | FAIL`):**
   - `ACTIVE_VERIFIED`: Cleared 14-day closed-lot currency (`G2`), `>=65%` DEX ledger coverage, concentration caps, RPC-verified held-bag mark-to-market drawdown, and zero bot/arb fingerprints.
   - `PARTIAL_OFF_DEX`: Transfer-blind off-DEX inventory present (`<65%` ledger coverage); realized PnL and held basis are partially unobservable. Tracked as a control cohort, never promoted as verified alpha.
   - `UNMEASURED`: Insufficient 14d sample or unmeasured RPC held-bag MTM (`heldBagMtmStatus === "UNMEASURED"`). Nullable metrics (`profitFactor`, `avgHoldSec`, `tradesPerDay`) may be `null` — never coerce `null` to `0` or fabricate defaults.
   - `BOT_OR_ARB`: Flagged as market maker, atomic arb, MEV, or hyper-frequency bot.
   - `FAIL`: Failed realized edge, concentration, drawdown, or currency gates.

## Recommended 4-Step Agent Execution Pipeline

1. **Smart-money swarm check** (`GET /v1/swarms` or `GET /v1/intel/matrix?window=24h`): Confirm `>= 3` depth-2 Sybil-collapsed proven wallet clusters within a 4-hour window (or strong Tier A/B net positioning diverging from rejected bots).
2. **CopyGuard risk gate** (`POST /v1/copyguard/audit`): Inspect Token-2022 mint extensions (`DefaultAccountState`, `Pausable`, `NonTransferable`, `TransferFee`, `PermanentDelegate`, `TransferHook`, `dormantHookAuthority`, `transferFeeConfigAuthority`, `ScaledUiAmount`, `unknownExtensionDiscriminants`), `canonicalSettlementAllowlisted` / `curatedRwaAllowlisted` status, and Jupiter round-trip price impact + `$10K` depth clip (`0` CoinGecko credits). On buys, abort immediately if `verdict === "BLOCKED"` (`canExecute === false`). On sells, abort if `copyGuard.sellBlocked === true`; treat `verdict === "UNMEASURED"` as unverified (never `SAFE`).
3. **Mainnet preflight simulation** (`POST /v1/copyguard/simulate`): Build an unsigned Jupiter Swap v1 `VersionedTransaction` (`buy` or `sell`), inspect `quote.buyPriceImpactPct` (on buys) or `quote.sellPriceImpactPct` (on sells), apply `scaledUiMultiplier` to buy display amounts when `!== 1.0`, and confirm `simulation.err === null` and expected `simulation.destAtaDeltaRaw`.
4. **Client-side wallet broadcast**: Deserialize `simulation.unsignedSwapTransaction` (base64), sign locally with the user wallet or local keypair, and submit to Solana Mainnet RPC before `simulation.lastValidBlockHeight`.

## Reference Solana Mints

| Asset | Mint Address | Expected CopyGuard Result |
| --- | --- | --- |
| USDC (Settlement) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | Settlement mint |
| Native SOL / wSOL | `So11111111111111111111111111111111111111112` | Settlement mint |
| Fartcoin | `9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump` | `SAFE` (`PASS_SAFE`) |
| JUP | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` | `SAFE` (`PASS_SAFE`) |
| NVDAx (Backed xStock RWA) | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` | `CAUTION` (`PASS_CAUTION_ALLOWLISTED_RWA`) |
| Securitize NVDA (Negative Control) | `6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3` | `BLOCKED` (`BLOCK_FROZEN_DEFAULT`) |

---

## Endpoint Reference

### 1. `POST /v1/copyguard/audit`

Fast, zero-CoinGecko pre-trade risk gate using Solana Mainnet RPC mint inspection and Jupiter Swap v1 round-trip quotes.

**Request JSON:**
- `tokenMint` (`string`, required): Base58 Solana SPL or Token-2022 mint address.
- `tradeSizeUsd` (`number`, optional, default `2000`, range `10..100000`): Notional USD size for Jupiter round-trip liquidity impact test.
- `inputMint` (`string`, optional, default USDC): Settlement mint (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` or `So11111111111111111111111111111111111111112`).
- `slippageBps` (`integer`, optional, default `100`, range `1..2500`): Max slippage tolerance in basis points.

**Example `curl`:**

```bash
curl -sS -X POST https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/audit \
  -H "Content-Type: application/json" \
  -d '{
    "tokenMint": "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3",
    "tradeSizeUsd": 2000
  }'
```

**`machineCode` Enum Reference:**

| `machineCode` | `verdict` | `canExecute` | Meaning & Required Agent Action |
| --- | --- | --- | --- |
| `PASS_SAFE` | `SAFE` | `true` | Clean SPL or Token-2022 mint (or canonical settlement/LST allowlisted mint) with liquid round-trip route. Safe to proceed to simulation. |
| `PASS_CAUTION_ALLOWLISTED_RWA` | `CAUTION` | `true` | Curated allowlisted RWA (e.g., xStocks / Ondo) with disclosed issuer controls or `ScaledUiAmount`. Proceed with explicit caution and check market hours. |
| `PASS_CAUTION_WARN` | `CAUTION` | `true` | Elevated slippage, moderate transfer fee, concentration/GT score warning, or non-blocking issuer flag. Reduce size or verify quote before signing. |
| `CAUTION_DORMANT_HOOK` | `CAUTION` | `true` | Token-2022 `TransferHook` extension has a mutable `dormantHookAuthority` with no active hook program yet. Treat as caution and re-verify before signing. |
| `PASS_UNMEASURED_DEPTH` | `UNMEASURED` | `true` | Mint inspected, but live liquidity or Jupiter round-trip quote could not be measured. **NEVER treat as `SAFE`** — verify a live quote and simulation before executing. |
| `BLOCK_FROZEN_DEFAULT` | `BLOCKED` | `false` (`sellBlocked: true`) | Token-2022 `DefaultAccountState=Frozen` (e.g., KYC-gated Securitize mint). Non-KYC wallets cannot receive/transfer. **MUST ABORT BUYS & SELLS.** |
| `BLOCK_PAUSED_OR_NON_TRANSFERABLE` | `BLOCKED` | `false` (`sellBlocked: true`) | Mint is currently paused or marked `NonTransferable`. **MUST ABORT BUYS & SELLS.** |
| `BLOCK_TRANSFER_FEE_EXCEEDED` | `BLOCKED` | `false` (`sellBlocked: false`) | Token-2022 `TransferFee` exceeds `125` bps cap. **MUST ABORT BUYS**; salvage sells permitted only with explicit fee/slippage warning. |
| `BLOCK_MUTABLE_FEE_AUTHORITY` | `BLOCKED` | `false` (`sellBlocked: false`) | Unallowlisted mutable `transferFeeConfigAuthority` can raise transfer fees post-entry. **MUST ABORT BUYS**; salvage sells permitted when `sellBlocked === false`. |
| `BLOCK_UNKNOWN_EXTENSION` | `BLOCKED` | `false` (`sellBlocked: false`) | Unknown Token-2022 TLV extension discriminant(s) detected (fail-closed BuyGuard). **MUST ABORT BUYS**; salvage sells permitted only when `sellBlocked === false`. |
| `BLOCK_UNALLOWLISTED_AUTHORITY` | `BLOCKED` | `false` (`sellBlocked: false`) | Unallowlisted `PermanentDelegate`, active `TransferHook`, `Pausable`, `MintCloseAuthority`, `ConfidentialMintBurn`, `PermissionedBurn`, or mutable authority detected. **MUST ABORT BUYS**; salvage sells permitted only when `sellBlocked === false`. |
| `BLOCK_THIN_DEPTH_CLIFF` | `BLOCKED` | `false` (`sellBlocked: false`) | `$10,000` round-trip probe impact exceeds `1500` bps or has no route (thin liquidity cliff). **MUST ABORT BUYS**; salvage sells permitted with explicit slippage warning. |
| `BLOCK_LIQUIDITY_OR_SLIPPAGE` | `BLOCKED` | `false` (`sellBlocked: false`) | Pool reserve too thin (`<$50K`) or round-trip price impact exceeds `250` bps cap for requested `tradeSizeUsd`. **MUST ABORT BUYS**; salvage sells permitted with elevated-slippage warning. |
| `BLOCK_NO_ROUTE` | `BLOCKED` | `false` (`sellBlocked: true`) | No executable Jupiter Swap v1 route available. **MUST ABORT BUYS & SELLS** until a route exists. |

---

### 2. `POST /v1/copyguard/simulate`

Runs the asymmetric CopyGuard safety gate (`BuyGuard` on buys, `ExitGuard` on sells), fetches a Jupiter Swap v1 quote (`buy` or `sell`), and when `userPublicKey` is supplied and execution is permitted (`side === "buy" && copyGuard.verdict !== "BLOCKED"`, or `side === "sell" && copyGuard.sellBlocked !== true`), builds an unsigned base64 `VersionedTransaction` and runs Solana Mainnet `simulateTransaction`.

**Request JSON:**
- `tokenMint` (`string`, required): Target Solana token mint.
- `amountUsd` (`number`, required, range `10..100000`): Trade notional in USD.
- `side` (`"buy" | "sell"`, optional, default `"buy"`): Swap direction (`buy` = settlement -> token, `sell` = token -> settlement).
- `inputMint` (`string`, optional, default USDC): Settlement mint (USDC or native SOL).
- `tokenAmountRaw` (`string`, optional, regex `^[0-9]+$`): Exact raw token base units to sell when `side === "sell"`.
- `userPublicKey` (`string`, optional): Base58 Solana signer wallet address. When omitted, returns quote + CopyGuard assessment without building a transaction.
- `slippageBps` (`integer`, optional, default `100`, range `1..2500`): Slippage tolerance in basis points.

**Example `curl` (Buy quote + unsigned tx preflight):**

```bash
curl -sS -X POST https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/simulate \
  -H "Content-Type: application/json" \
  -d '{
    "tokenMint": "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    "side": "buy",
    "amountUsd": 500,
    "slippageBps": 100,
    "userPublicKey": "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu"
  }'
```

**Example `curl` (Sell exact `tokenAmountRaw` back to USDC):**

```bash
curl -sS -X POST https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/simulate \
  -H "Content-Type: application/json" \
  -d '{
    "tokenMint": "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    "side": "sell",
    "amountUsd": 500,
    "tokenAmountRaw": "500000000",
    "inputMint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "slippageBps": 100,
    "userPublicKey": "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu"
  }'
```

**Key Response Fields:**
- `canExecute`: Formal `copyGuardExec` execution gate boolean (`false` on blocked buys or hard-blocked sells).
- `copyGuard`: Full `CopyGuardAssessment` (`verdict`, `sellBlocked`, `reasons`, `issuerRestrictions`, `tokenProgramLabel`, `roundTripImpactBps`, `depthClip10kImpactBps`, `scaledUiMultiplier`, `pendingScaledUiMultiplier`, `pendingScaledUiEffectiveTs`, `canonicalSettlementAllowlisted`, `curatedRwaAllowlisted`, `dormantHookAuthority`, `transferFeeConfigAuthority`, `unknownExtensionDiscriminants`).
- `executionFee`: `{ platformFeeBps, standardFeeBps, competitorBenchmarkBps, estimatedFeeUsd, mode }`.
- `quote`: `{ inputAmountRaw, estimatedOutAmountRaw, exitUsdcAmountRaw, roundTripImpactBps, buyPriceImpactPct, sellPriceImpactPct, routeDexes }`.
- `simulation`: `null` when BuyGuard/ExitGuard blocks execution or no `userPublicKey`; otherwise `{ destAta, destTokenProgram, err, unitsConsumed, destAtaDeltaRaw, logsPreview, unsignedSwapTransaction, lastValidBlockHeight }`. Never sign or broadcast when `simulation.err !== null`.

---

### 3. `GET /v1/copyguard/schema`

Returns the machine-readable JSON tool specification, Vibestack formal guarantees, metering metadata, and request/response schemas for LLM tool-calling harnesses.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/schema
```

---

### 4. `GET /v1/swarms`

Returns `active` and `recent` smart-money swarm formations (`Watching`, `Confirmed`, `Exhausted`, `Invalidated`) with depth-2 Sybil-collapsed `independentClusters`, `requiredClusters`, `direction` (`Accumulation` / `Distribution`), `copyGuardVerdict`, `roundTripImpactBps`, and participating wallets.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/swarms
```

---

### 5. `GET /v1/intel/matrix?window=24h`

Returns the 7-cohort positioning matrix comparing proven human skill bands (`tier_a`, `tier_b`, `developing`, contrarian `rejected_bots`) and scale bands (`mega_whales`, `whales`, `sharks`) per token.

- Query param `window`: `24h` (default), `7d`, `30d`, or `all`.

```bash
curl -sS "https://solaswarm-api.minhvh-coding.workers.dev/v1/intel/matrix?window=24h"
```

---

### 6. `GET /v1/rwas`

Returns the curated Solana tokenized equities, ETFs, commodities, and treasuries catalog with US market-hours status (`US Equities Open` vs `Off-Hours Onchain Liquidity`), live Jupiter round-trip impact, `ScaledUiAmount` multipliers, Token-2022 issuer controls, and the live `BLOCKED` negative control (Securitize NVDA).

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/rwas
```

---

### 7. `GET /v1/portfolio/:address`

Scans a Solana wallet's native SOL, SPL, and Token-2022 balances via Mainnet RPC and tags every holding with its 4-state CopyGuard verdict (`SAFE`, `CAUTION`, `UNMEASURED`, `BLOCKED`), `frozen` status, `transferFeeBps`, `scaledUiMultiplier`, `blockingToken2022Flags`, and `canQuickSell` (computed server-side from `!isSettlementAsset && !frozen && !sellBlocked && balanceRaw > 0`, keeping salvageable sells enabled when buy-blocked).

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/portfolio/3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu
```

---

### 8. `GET /v1/diagnose/:address`

Diagnoses any Solana wallet's 5-state `epistemicVerdict` (`ACTIVE_VERIFIED`, `PARTIAL_OFF_DEX`, `UNMEASURED`, `BOT_OR_ARB`, `FAIL`), realized/unrealized PnL, RPC-verified held-bag MTM (`heldBagMtmStatus`, `heldBagDrawdownBps`, `verifiedHeldUnrealizedPnlUsd`), DEX `ledgerCoverageBps`, `top1ConcentrationBps`, `recentClosedLots14d` / `g2CurrencyStatus`, Wilson lower-bound win rate, nullable `profitFactor` / `avgHoldSec` / `tradesPerDay`, expectancy, negative-skew leak detection, `below_pnl_floor` (`0 <= realizedPnlUsd < $5,000`) vs `negative_realized_pnl` (`< 0`), off-DEX inventory taint, MEV/bot classification, and peer cohort comparison.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/diagnose/3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu
```

*(Also supports `GET /v1/leaderboard?verdict=ACTIVE_VERIFIED|PARTIAL_OFF_DEX|UNMEASURED|BOT_OR_ARB|FAIL` to filter wallets by epistemic verdict state.)*

---

### 9. `GET /v1/proof-wall`

Returns the append-only, write-once Proof Wall ledger of confirmed swarm calls, entry price snapshots, deterministic `signalHash`, unrealized/realized `outcomeReturnBps`, hit rate, and Vibestack formal verification summary (`168/168` Dafny obligations proved).

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/proof-wall
```

---

### 10. `GET /v1/research/crucible` (and `/research`)

Returns the live 3-day Point-in-Time Crucible summary and write-once observations comparing `ACTIVE_VERIFIED` vs `PARTIAL_OFF_DEX` cohorts using live `$2,000` USDC Jupiter quotes at `t+0`, `t+15m`, `t+4h`, and `t+24h`, benchmarked against pre-registered pass (`N >= 20`, `3d`, median net excess `> +150 bps`) and kill (`CI upper <= 0 bps`) thresholds. Backed by the formally verified `pitCrucible` module (`26/26` Dafny obligations proved, `38/38` mutants killed, write-once SQL triggers, zero retroactive backfill).

Published alongside Research Note 3 (*When a 1 bps Jupiter Route Reverts On-Chain: Live 605-Mint Solana Token-2022 & RWA Census*, Slot `479088156`) at `https://solaswarm.minhvh-coding.workers.dev/research`.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/research/crucible
```

---

### 11. `GET /v1/search?q=<query>`

Local-first Neon/in-memory search across tracked Solana wallets, liquid pools, tokens, and curated RWAs, falling back to CoinGecko Onchain search when no exact local match exists. Returns `usedCoinGeckoFallback` (`boolean`) and separates `poolAddress` from `mint` (`poolAddress !== mint`).

```bash
curl -sS "https://solaswarm-api.minhvh-coding.workers.dev/v1/search?q=JUP"
```

---

### 12. `GET /v1/stream/trades` (WebSocket) & `GET /v1/stream/status`

On-demand Cloudflare Durable Object (`SolaSwarmCoordinatorDO`) WebSocket fan-out over CoinGecko `G2 OnchainTrade` and `G1 OnchainSimpleTokenPrice` streams for the top tracked Solana pools and live `ACTIVE_VERIFIED` wallet watchlist. Upstream CoinGecko sockets open lazily on the first connected client and auto-close `60s` after the last client disconnects (`idleCloseScheduled`) to eliminate idle credit burn.

```bash
# Inspect live upstream WebSocket state, tracked pool count, and watched live wallet count:
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/stream/status

# Connect via WebSocket client (e.g. websocat or browser WebSocket):
# wss://solaswarm-api.minhvh-coding.workers.dev/v1/stream/trades
```

---

*Powered by CoinGecko API · Formally verified by Vibestack 0.4.0 (Quint + Dafny, 168/168 obligations proved). Analytics & simulation only — not financial advice.*
