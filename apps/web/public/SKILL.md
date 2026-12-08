---
name: solaswarm-copyguard
description: Pre-trade Solana SPL and Token-2022 risk auditing, anti-Sybil smart-money swarm consensus, and non-custodial CopyGuard-gated Jupiter Swap v1 simulation for AI trading agents.
---

# SolaSwarm CopyGuard & Smart-Money Agent Skill

Use SolaSwarm to audit Solana SPL and Token-2022 mints (including tokenized equities / RWAs), verify anti-Sybil smart-money swarm consensus, inspect wallet edge or bot taint, and build preflight-verified non-custodial Jupiter Swap v1 transactions.

- **Production API Base URL:** `https://solaswarm-api.minhvh-coding.workers.dev`
- **Skill Document URL:** `https://solaswarm.minhvh-coding.workers.dev/SKILL.md`
- **Machine-Readable Tool Schema:** `https://solaswarm-api.minhvh-coding.workers.dev/v1/copyguard/schema`

## Core Safety Contract

Formally verified by **Vibestack 0.4.0 (Quint + Dafny)** with **130/130 obligations proved** (`86` swarmMachine + `22` cohortIntel + `22` copyGuardExec):

1. **Zero CoinGecko Credits on Audit (`alwaysB2bAuditZeroCoinGecko`):** `POST /v1/copyguard/audit` consumes strictly `0` CoinGecko credits. It runs exclusively against Solana Mainnet RPC (mint account + Token-2022 TLV extensions) and Jupiter Swap v1 quotes.
2. **Hard Execution Gate (`alwaysBlockedNeverExecutes`):** **NEVER** execute, sign, or broadcast a swap when `verdict === "BLOCKED"` (`canExecute === false`). `POST /v1/copyguard/simulate` enforces `simulation === null` on `BLOCKED` verdicts and refuses to construct an unsigned swap transaction.
3. **Non-Custodial, Zero Deposit Gate:** SolaSwarm **NEVER** asks for, transmits, or holds private keys, and requires **NO `$100` balance or deposit gate**. `POST /v1/copyguard/simulate` returns an unsigned base64 Solana `VersionedTransaction` verified via Mainnet `simulateTransaction` (`destAtaDeltaRaw`, `unitsConsumed`, `logsPreview`). The user wallet or local agent signer always signs locally.
4. **Bounded Execution Fees (`alwaysFeeBoundedAndAccounted`):** Execution fee is formally bounded `0 <= platformFeeBps <= 100` (`0 bps` hackathon preview; `35 bps` standard target vs `100 bps` legacy terminals) and fails closed to `0` if a settlement-matched fee ATA is not configured.
5. **Write-Once Signal Accountability:** Confirmed swarms are recorded into an append-only Proof Wall backed by SQLite write-once triggers (`proof_wall_no_delete`, `proof_wall_write_once`).

## Recommended 4-Step Agent Execution Pipeline

1. **Smart-money swarm check** (`GET /v1/swarms` or `GET /v1/intel/matrix?window=24h`): Confirm `>= 3` depth-2 Sybil-collapsed proven wallet clusters within a 4-hour window (or strong Tier A/B net positioning diverging from rejected bots).
2. **CopyGuard risk gate** (`POST /v1/copyguard/audit`): Inspect Token-2022 mint extensions (`DefaultAccountState`, `Pausable`, `NonTransferable`, `TransferFee`, `PermanentDelegate`, `TransferHook`, `ScaledUiAmount`) and Jupiter round-trip price impact (`0` CoinGecko credits). Abort immediately if `canExecute === false`.
3. **Mainnet preflight simulation** (`POST /v1/copyguard/simulate`): Build an unsigned Jupiter Swap v1 `VersionedTransaction` (buy or sell) and confirm `simulation.err === null` and expected `simulation.destAtaDeltaRaw`.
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
| `PASS_SAFE` | `SAFE` | `true` | Clean SPL or Token-2022 mint with liquid round-trip route. Safe to proceed to simulation. |
| `PASS_CAUTION_ALLOWLISTED_RWA` | `CAUTION` | `true` | Curated allowlisted RWA (e.g., xStocks / Ondo) with disclosed issuer controls or `ScaledUiAmount`. Proceed with explicit caution and check market hours. |
| `PASS_CAUTION_WARN` | `CAUTION` | `true` | Elevated slippage, moderate transfer fee, or non-blocking warning. Reduce size or verify quote before signing. |
| `BLOCK_FROZEN_DEFAULT` | `BLOCKED` | `false` | Token-2022 `DefaultAccountState=Frozen` (e.g., KYC-gated Securitize mint). Non-KYC wallets cannot receive/transfer. **MUST ABORT.** |
| `BLOCK_PAUSED_OR_NON_TRANSFERABLE` | `BLOCKED` | `false` | Mint is currently paused or marked `NonTransferable`. **MUST ABORT.** |
| `BLOCK_TRANSFER_FEE_EXCEEDED` | `BLOCKED` | `false` | Token-2022 `TransferFee` exceeds safe execution threshold. **MUST ABORT.** |
| `BLOCK_UNALLOWLISTED_AUTHORITY` | `BLOCKED` | `false` | Unallowlisted `PermanentDelegate`, `TransferHook`, or hazardous mint authority detected. **MUST ABORT.** |
| `BLOCK_LIQUIDITY_OR_SLIPPAGE` | `BLOCKED` | `false` | Pool reserve too thin or round-trip price impact exceeds safe bounds for requested `tradeSizeUsd`. **MUST ABORT.** |
| `BLOCK_NO_ROUTE` | `BLOCKED` | `false` | No executable Jupiter Swap v1 round-trip route available. **MUST ABORT.** |

---

### 2. `POST /v1/copyguard/simulate`

Runs the CopyGuard safety gate, fetches a Jupiter Swap v1 quote (`buy` or `sell`), and when `userPublicKey` is supplied and `copyGuard.verdict !== "BLOCKED"`, builds an unsigned base64 `VersionedTransaction` and runs Solana Mainnet `simulateTransaction`.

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
    "userPublicKey": "4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6"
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
    "userPublicKey": "4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6"
  }'
```

**Key Response Fields:**
- `copyGuard`: Full `CopyGuardAssessment` (`verdict`, `reasons`, `issuerRestrictions`, `tokenProgramLabel`, `roundTripImpactBps`, `scaledUiMultiplier`).
- `executionFee`: `{ platformFeeBps, standardFeeBps, competitorBenchmarkBps, estimatedFeeUsd, mode }`.
- `quote`: `{ inputAmountRaw, estimatedOutAmountRaw, exitUsdcAmountRaw, roundTripImpactBps, buyPriceImpactPct, routeDexes }`.
- `simulation`: `null` when blocked or no `userPublicKey`; otherwise `{ destAta, destTokenProgram, err, unitsConsumed, destAtaDeltaRaw, logsPreview, unsignedSwapTransaction, lastValidBlockHeight }`.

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

Scans a Solana wallet's native SOL, SPL, and Token-2022 balances via Mainnet RPC and tags every holding with its CopyGuard verdict, `frozen` status, `transferFeeBps`, `scaledUiMultiplier`, `blockingToken2022Flags`, and `canQuickSell`.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/portfolio/4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6
```

---

### 8. `GET /v1/diagnose/:address`

Diagnoses any Solana wallet's realized/unrealized PnL, Wilson lower-bound win rate, profit factor, expectancy, negative-skew leak detection, off-DEX inventory taint, MEV/bot classification, and peer cohort comparison.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/diagnose/4EtAJ1p8RjqccEVhEhaYnEgQ6kA4JHR8oYqyLFwARUj6
```

---

### 9. `GET /v1/proof-wall`

Returns the append-only, write-once Proof Wall ledger of confirmed swarm calls, entry price snapshots, deterministic `signalHash`, unrealized/realized `outcomeReturnBps`, hit rate, and Vibestack formal verification summary.

```bash
curl -sS https://solaswarm-api.minhvh-coding.workers.dev/v1/proof-wall
```

---

*Powered by CoinGecko API · Formally verified by Vibestack 0.4.0 (Quint + Dafny, 130/130 obligations proved). Analytics & simulation only — not financial advice.*
