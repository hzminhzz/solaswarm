import {
  address,
  createSolanaRpc,
  isAddress,
  isSome,
  signature,
  type Address,
  type Base64EncodedWireTransaction,
  type Signature,
} from "@solana/kit";
import {
  findAssociatedTokenPda as findSplAssociatedTokenPda,
  getMintDecoder as getSplMintDecoder,
} from "@solana-program/token";
import {
  AccountState,
  findAssociatedTokenPda as findToken2022AssociatedTokenPda,
  getExtensionDecoder as getToken2022ExtensionDecoder,
  getMintDecoder as getToken2022MintDecoder,
  type Extension as Token2022Extension,
} from "@solana-program/token-2022";
import { computeBlockingToken2022Flags } from "@solaswarm/swarm-machine";
import { Context, Data, Duration, Effect, Layer } from "effect";
import { AppConfig } from "../config.ts";

export const SYSTEM_PROGRAM_ADDRESS = "11111111111111111111111111111111" as const;
export const SPL_TOKEN_PROGRAM_ADDRESS = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" as const;
export const TOKEN_2022_PROGRAM_ADDRESS = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" as const;
const SOL_NATIVE_MINT_ADDR = "So11111111111111111111111111111111111111112" as const;
const MAX_KNOWN_TOKEN_2022_DISCRIMINANT = 28;
const TOKEN_2022_TLV_START_OFFSET = 166;
const TOKEN_2022_ACCOUNT_TYPE_MINT = 1;

const LAMPORTS_PER_SOL = 1_000_000_000;
const RPC_MAX_ATTEMPTS = 4;
export const MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES = 1_000_000;
const TOKEN_ACCOUNTS_RPC_TIMEOUT_MS = 8_000;

export function sanitizeRpcJsonValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeRpcJsonValue);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeRpcJsonValue(v);
    }
    return out;
  }
  return value;
}

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readU64LeAtOffset(bytes: Uint8Array, offset: number): bigint {
  if (bytes.length < offset + 8) {
    throw new Error(`Account data too short (${bytes.length} bytes) for u64 at offset ${offset}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getBigUint64(offset, true);
}

export class SolanaInvalidAddressError extends Data.TaggedError("SolanaInvalidAddressError")<{
  readonly address: string;
  readonly message: string;
}> {}

export class SolanaRpcError extends Data.TaggedError("SolanaRpcError")<{
  readonly method: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type SolanaError = SolanaInvalidAddressError | SolanaRpcError;

export interface MintAudit {
  readonly mint: string;
  readonly tokenProgram: string;
  readonly tokenProgramLabel: "SPL" | "Token-2022";
  readonly decimals: number;
  readonly supplyRaw: string;
  readonly isInitialized: boolean;
  readonly mintAuthority: string | null;
  readonly freezeAuthority: string | null;
  readonly extensionKinds: ReadonlyArray<string>;
  readonly transferFeeBps: number;
  readonly maxTransferFeeBps: number;
  readonly transferFeeConfigAuthority: string | null;
  readonly permanentDelegate: string | null;
  readonly pausable: boolean;
  readonly paused: boolean;
  readonly defaultAccountStateFrozen: boolean;
  readonly scaledUiMultiplier: number | null;
  readonly pendingScaledUiMultiplier: number | null;
  readonly pendingScaledUiEffectiveTs: number | null;
  readonly nonTransferable: boolean;
  readonly transferHookProgramId: string | null;
  readonly dormantHookAuthority: string | null;
  readonly mintCloseAuthority: string | null;
  readonly interestRateAuthority: string | null;
  readonly confidentialTransferMint: boolean;
  readonly confidentialMintBurn: boolean;
  readonly permissionedBurn: boolean;
  readonly unknownExtensionDiscriminants: ReadonlyArray<number>;
  readonly curatedRwaAllowlisted: boolean;
  readonly canonicalSettlementAllowlisted: boolean;
  readonly blockingToken2022Flags: number;
}

export interface AuditMintsOptions {
  readonly curatedRwaMints?: ReadonlySet<string>;
  readonly canonicalSettlementMints?: ReadonlySet<string>;
  readonly isolateErrors?: boolean;
  readonly maxAttempts?: number;
}

export interface FeeAccountValidationResult {
  readonly valid: boolean;
  readonly owner: string | null;
}

export interface EpochAndSlotResult {
  readonly epoch: string;
  readonly slot: string;
}

export interface SolBalanceResult {
  readonly lamports: bigint;
  readonly sol: number;
}

export interface WalletTokenAccountRow {
  readonly mint: string;
  readonly tokenProgram: string;
  readonly tokenProgramLabel: "SPL" | "Token-2022";
  readonly amountRaw: string;
  readonly decimals: number;
  readonly uiAmount: number;
  readonly frozen: boolean;
  readonly ataCount: number;
}

export interface SimulateSwapParams {
  readonly swapTransactionBase64: string;
  readonly walletAddress: string;
  readonly outputMint: string;
  readonly outputTokenProgram: string;
}

export interface SimulateSwapResult {
  readonly destAta: string;
  readonly destTokenProgram: string;
  readonly err: unknown | null;
  readonly unitsConsumed: number | null;
  readonly postTokenBalancesReturned: boolean;
  readonly destAtaDeltaRaw: bigint;
  readonly logsPreview: ReadonlyArray<string>;
}

export interface FirstFunderOptions {
  readonly maxPages?: number;
  readonly pageLimit?: number;
  readonly maxDepth?: number;
  readonly maxTxInspect?: number;
  readonly maxAttempts?: number;
  readonly cexAddresses?: ReadonlySet<string>;
}

export interface FirstFunderResult {
  readonly walletAddress: string;
  readonly funderAddress: string | null;
  readonly rootFunderAddress: string | null;
  readonly hopChain: ReadonlyArray<string>;
  readonly fundingSignature: string | null;
  readonly fundingBlockTime: number | null;
  readonly fundingLamports: string | null;
  readonly historyTruncated: boolean;
  readonly signaturesScanned: number;
  readonly isDynamicHub?: boolean;
  readonly method: "system_instruction" | "balance_delta" | "truncated_mature" | "none";
}

export interface SolanaRpcClientShape {
  readonly getEpochAndSlot: (opts?: {
    readonly maxAttempts?: number;
  }) => Effect.Effect<EpochAndSlotResult, SolanaRpcError>;
  readonly getSolBalance: (
    walletAddress: string,
  ) => Effect.Effect<SolBalanceResult, SolanaError>;
  readonly getWalletTokenAccounts: (
    walletAddress: string,
    opts?: { readonly maxAttempts?: number },
  ) => Effect.Effect<ReadonlyArray<WalletTokenAccountRow>, SolanaError>;
  readonly auditMints: (
    mints: ReadonlyArray<string>,
    opts?: AuditMintsOptions,
  ) => Effect.Effect<Map<string, MintAudit>, SolanaError>;
  readonly getTop10HolderPct: (
    mint: string,
    supplyRaw: string,
  ) => Effect.Effect<number | null>;
  readonly validateFeeAccount: (
    feeAccount: string,
    expectedMint: string,
  ) => Effect.Effect<FeeAccountValidationResult>;
  readonly findFirstSolFunder: (
    walletAddress: string,
    opts?: FirstFunderOptions,
  ) => Effect.Effect<FirstFunderResult, SolanaError>;
  readonly simulateSwapTransaction: (
    params: SimulateSwapParams,
  ) => Effect.Effect<SimulateSwapResult, SolanaError>;
}

function isRetryableRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("429") ||
    msg.includes("Too Many Requests") ||
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("fetch failed") ||
    msg.includes("ECONNRESET")
  );
}

function withRpcRetry<T>(
  method: string,
  fn: () => Promise<T>,
  maxAttempts = RPC_MAX_ATTEMPTS,
): Effect.Effect<T, SolanaRpcError> {
  const attempts = Math.min(RPC_MAX_ATTEMPTS, Math.max(1, Math.trunc(maxAttempts)));
  return Effect.gen(function* () {
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const result = yield* Effect.result(
        Effect.tryPromise({
          try: fn,
          catch: (cause) => cause,
        }),
      );
      if (result._tag === "Success") {
        return result.success;
      }
      lastError = result.failure;
      if (!isRetryableRpcError(lastError) || attempt === attempts - 1) {
        return yield* Effect.fail(
          new SolanaRpcError({
            method,
            message: `Solana RPC ${method} failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
            cause: lastError,
          }),
        );
      }
      const backoffMs = Math.min(10_000, 900 * 2 ** attempt) + Math.floor(Math.random() * 300);
      yield* Effect.sleep(Duration.millis(backoffMs));
    }

    return yield* Effect.fail(
      new SolanaRpcError({
        method,
        message: `Solana RPC ${method} exhausted retries`,
        cause: lastError,
      }),
    );
  });
}

function validateAddress(
  value: string,
  label: string,
): Effect.Effect<Address, SolanaInvalidAddressError> {
  if (!isAddress(value)) {
    return Effect.fail(
      new SolanaInvalidAddressError({
        address: value,
        message: `Invalid Solana ${label} address`,
      }),
    );
  }
  return Effect.succeed(address(value));
}

function extractFunderFromParsedInstruction(
  ix: unknown,
  targetWallet: string,
): { readonly funder: string; readonly lamports: string | null } | null {
  if (!ix || typeof ix !== "object") return null;
  const obj = ix as Record<string, unknown>;
  const program = obj.program;
  const programId = typeof obj.programId === "string" ? obj.programId : null;
  if (program !== "system" && programId !== SYSTEM_PROGRAM_ADDRESS) {
    return null;
  }
  const parsed = obj.parsed;
  if (!parsed || typeof parsed !== "object") return null;
  const parsedObj = parsed as Record<string, unknown>;
  const type = typeof parsedObj.type === "string" ? parsedObj.type : "";
  const info =
    parsedObj.info && typeof parsedObj.info === "object"
      ? (parsedObj.info as Record<string, unknown>)
      : null;
  if (!info) return null;

  if (type === "transfer" || type === "transferWithSeed") {
    const dest = typeof info.destination === "string" ? info.destination : null;
    const source = typeof info.source === "string" ? info.source : null;
    if (dest === targetWallet && source && source !== targetWallet) {
      const lamports =
        info.lamports !== undefined && info.lamports !== null ? String(info.lamports) : null;
      return { funder: source, lamports };
    }
  }

  if (type === "createAccount" || type === "createAccountWithSeed") {
    const newAccount = typeof info.newAccount === "string" ? info.newAccount : null;
    const source = typeof info.source === "string" ? info.source : null;
    if (newAccount === targetWallet && source && source !== targetWallet) {
      const lamports =
        info.lamports !== undefined && info.lamports !== null ? String(info.lamports) : null;
      return { funder: source, lamports };
    }
  }

  return null;
}

export function extractFirstFunderFromParsedTransaction(
  tx: unknown,
  targetWallet: string,
): {
  readonly funderAddress: string | null;
  readonly fundingLamports: string | null;
  readonly method: "system_instruction" | "balance_delta" | "none";
} {
  if (!tx || typeof tx !== "object") {
    return { funderAddress: null, fundingLamports: null, method: "none" };
  }
  const root = tx as Record<string, unknown>;
  const transaction =
    root.transaction && typeof root.transaction === "object"
      ? (root.transaction as Record<string, unknown>)
      : null;
  const message =
    transaction?.message && typeof transaction.message === "object"
      ? (transaction.message as Record<string, unknown>)
      : null;
  const meta =
    root.meta && typeof root.meta === "object" ? (root.meta as Record<string, unknown>) : null;

  const topIxs = Array.isArray(message?.instructions) ? message.instructions : [];
  for (const ix of topIxs) {
    const found = extractFunderFromParsedInstruction(ix, targetWallet);
    if (found) {
      return {
        funderAddress: found.funder,
        fundingLamports: found.lamports,
        method: "system_instruction",
      };
    }
  }

  const innerGroups = Array.isArray(meta?.innerInstructions) ? meta.innerInstructions : [];
  for (const group of innerGroups) {
    if (!group || typeof group !== "object") continue;
    const innerIxs = Array.isArray((group as Record<string, unknown>).instructions)
      ? ((group as Record<string, unknown>).instructions as unknown[])
      : [];
    for (const ix of innerIxs) {
      const found = extractFunderFromParsedInstruction(ix, targetWallet);
      if (found) {
        return {
          funderAddress: found.funder,
          fundingLamports: found.lamports,
          method: "system_instruction",
        };
      }
    }
  }

  const rawKeys = Array.isArray(message?.accountKeys) ? message.accountKeys : [];
  const accountKeys = rawKeys.map((entry) => {
    if (typeof entry === "string") return entry;
    if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).pubkey === "string") {
      return (entry as Record<string, unknown>).pubkey as string;
    }
    return "";
  });

  const preBalances = Array.isArray(meta?.preBalances) ? meta.preBalances : [];
  const postBalances = Array.isArray(meta?.postBalances) ? meta.postBalances : [];

  const targetIdx = accountKeys.indexOf(targetWallet);
  if (
    targetIdx >= 0 &&
    targetIdx < preBalances.length &&
    targetIdx < postBalances.length
  ) {
    const pre = BigInt(preBalances[targetIdx] as string | number | bigint);
    const post = BigInt(postBalances[targetIdx] as string | number | bigint);
    const gained = post - pre;
    if (gained > 0n) {
      let bestFunder: string | null = null;
      let largestDrop = 0n;
      for (let i = 0; i < accountKeys.length && i < preBalances.length && i < postBalances.length; i++) {
        if (i === targetIdx) continue;
        const key = accountKeys[i];
        if (!key) continue;
        const drop =
          BigInt(preBalances[i] as string | number | bigint) -
          BigInt(postBalances[i] as string | number | bigint);
        if (drop >= gained && drop > largestDrop) {
          largestDrop = drop;
          bestFunder = key;
        }
      }
      if (!bestFunder && accountKeys[0] && accountKeys[0] !== targetWallet) {
        bestFunder = accountKeys[0];
      }
      if (bestFunder) {
        return {
          funderAddress: bestFunder,
          fundingLamports: gained.toString(),
          method: "balance_delta",
        };
      }
    }
  }

  return { funderAddress: null, fundingLamports: null, method: "none" };
}

export function parseTokenAccountsByOwnerEntries(
  entries: ReadonlyArray<unknown>,
  programId: string,
  label: "SPL" | "Token-2022",
): ReadonlyArray<WalletTokenAccountRow> {
  const aggregated = new Map<
    string,
    {
      mint: string;
      tokenProgram: string;
      tokenProgramLabel: "SPL" | "Token-2022";
      amountRaw: bigint;
      decimals: number;
      uiAmount: number;
      frozen: boolean;
      ataCount: number;
    }
  >();

  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const accountObj = (entry as Record<string, unknown>).account;
    if (!accountObj || typeof accountObj !== "object") continue;
    const dataObj = (accountObj as Record<string, unknown>).data;
    if (!dataObj || typeof dataObj !== "object") continue;
    const parsedObj = (dataObj as Record<string, unknown>).parsed;
    if (!parsedObj || typeof parsedObj !== "object") continue;
    const infoObj = (parsedObj as Record<string, unknown>).info;
    if (!infoObj || typeof infoObj !== "object") continue;

    const info = infoObj as Record<string, unknown>;
    const mint = typeof info.mint === "string" ? info.mint.trim() : "";
    if (mint.length === 0) continue;

    const tokenAmountObj = info.tokenAmount;
    if (!tokenAmountObj || typeof tokenAmountObj !== "object") continue;
    const tokenAmount = tokenAmountObj as Record<string, unknown>;

    const rawAmountField = tokenAmount.amount;
    const rawAmountStr =
      typeof rawAmountField === "string"
        ? rawAmountField.trim()
        : typeof rawAmountField === "bigint" || typeof rawAmountField === "number"
          ? String(rawAmountField)
          : "";
    if (!/^\d+$/.test(rawAmountStr)) continue;

    const amountBig = BigInt(rawAmountStr);
    if (amountBig <= 0n) continue;

    const rawDecimals = Number(tokenAmount.decimals);
    const decimals =
      Number.isInteger(rawDecimals) && rawDecimals >= 0 && rawDecimals <= 18
        ? rawDecimals
        : 0;
    const frozen = info.state === "frozen";

    // Preserve RPC jsonParsed ScaledUiAmount (uiAmount / uiAmountString) instead of recomputing raw / 10^decimals
    let entryUiAmount: number | null = null;
    if (typeof tokenAmount.uiAmount === "number" && Number.isFinite(tokenAmount.uiAmount)) {
      entryUiAmount = tokenAmount.uiAmount;
    } else if (typeof tokenAmount.uiAmountString === "string") {
      const parsedUi = Number(tokenAmount.uiAmountString);
      if (Number.isFinite(parsedUi)) {
        entryUiAmount = parsedUi;
      }
    }
    if (entryUiAmount === null) {
      const divisor = 10 ** decimals;
      entryUiAmount =
        Number.isFinite(divisor) && divisor > 0
          ? Number(amountBig) / divisor
          : Number(amountBig);
    }

    const key = `${mint}:${programId}`;
    const existing = aggregated.get(key);
    if (existing) {
      existing.amountRaw += amountBig;
      existing.uiAmount += entryUiAmount;
      existing.ataCount += 1;
      existing.frozen = existing.frozen || frozen;
    } else {
      aggregated.set(key, {
        mint,
        tokenProgram: programId,
        tokenProgramLabel: label,
        amountRaw: amountBig,
        decimals,
        uiAmount: entryUiAmount,
        frozen,
        ataCount: 1,
      });
    }
  }

  const rows: WalletTokenAccountRow[] = [];
  for (const item of aggregated.values()) {
    rows.push({
      mint: item.mint,
      tokenProgram: item.tokenProgram,
      tokenProgramLabel: item.tokenProgramLabel,
      amountRaw: item.amountRaw.toString(),
      decimals: item.decimals,
      uiAmount: item.uiAmount,
      frozen: item.frozen,
      ataCount: item.ataCount,
    });
  }
  return rows;
}

function preWalkToken2022MintTlvs(rawBytes: Uint8Array): {
  readonly unknownDiscriminants: ReadonlyArray<number>;
  readonly knownTlvSlices: ReadonlyArray<Uint8Array>;
} {
  if (
    rawBytes.length <= TOKEN_2022_TLV_START_OFFSET ||
    rawBytes[TOKEN_2022_TLV_START_OFFSET - 1] !== TOKEN_2022_ACCOUNT_TYPE_MINT
  ) {
    return { unknownDiscriminants: [], knownTlvSlices: [] };
  }

  const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  const unknownDiscriminants: number[] = [];
  const knownTlvSlices: Uint8Array[] = [];
  let offset = TOKEN_2022_TLV_START_OFFSET;

  while (offset + 4 <= rawBytes.length) {
    const extType = view.getUint16(offset, true);
    const extLen = view.getUint16(offset + 2, true);
    if (extType === 0) {
      break;
    }
    const end = offset + 4 + extLen;
    if (end > rawBytes.length) {
      if (!unknownDiscriminants.includes(extType)) {
        unknownDiscriminants.push(extType);
      }
      break;
    }
    if (extType > MAX_KNOWN_TOKEN_2022_DISCRIMINANT) {
      if (!unknownDiscriminants.includes(extType)) {
        unknownDiscriminants.push(extType);
      }
    } else {
      knownTlvSlices.push(rawBytes.subarray(offset, end));
    }
    offset = end;
  }

  return { unknownDiscriminants, knownTlvSlices };
}

export interface DecodeMintAccountOptions {
  readonly currentEpoch: bigint;
  readonly nowSec: bigint;
  readonly curatedRwaMints?: ReadonlySet<string>;
  readonly canonicalSettlementMints?: ReadonlySet<string>;
}

const SHARED_SPL_MINT_DECODER = getSplMintDecoder();
const SHARED_T22_MINT_DECODER = getToken2022MintDecoder();
const SHARED_T22_EXT_DECODER = getToken2022ExtensionDecoder();

export function decodeMintAccountBytes(
  mint: string,
  owner: string,
  rawBytes: Uint8Array,
  opts: DecodeMintAccountOptions,
): MintAudit {
  const tokenProgramLabel: "SPL" | "Token-2022" =
    owner === TOKEN_2022_PROGRAM_ADDRESS ? "Token-2022" : "SPL";
  const { currentEpoch, nowSec } = opts;

  let decimals = 0;
  let supplyRaw = "0";
  let isInitialized = false;
  let mintAuthority: string | null = null;
  let freezeAuthority: string | null = null;
  const extensionKinds: string[] = [];
  let transferFeeBps = 0;
  let maxTransferFeeBps = 0;
  let transferFeeConfigAuthority: string | null = null;
  let permanentDelegate: string | null = null;
  let pausable = false;
  let paused = false;
  let defaultAccountStateFrozen = false;
  let scaledUiMultiplier: number | null = null;
  let pendingScaledUiMultiplier: number | null = null;
  let pendingScaledUiEffectiveTs: number | null = null;
  let nonTransferable = false;
  let transferHookProgramId: string | null = null;
  let dormantHookAuthority: string | null = null;
  let mintCloseAuthority: string | null = null;
  let interestRateAuthority: string | null = null;
  let confidentialTransferMint = false;
  let confidentialMintBurn = false;
  let permissionedBurn = false;
  let unknownExtensionDiscriminants: ReadonlyArray<number> = [];

  if (tokenProgramLabel === "SPL") {
    const decoded = SHARED_SPL_MINT_DECODER.decode(rawBytes);
    decimals = decoded.decimals;
    supplyRaw = decoded.supply.toString();
    isInitialized = decoded.isInitialized;
    mintAuthority = isSome(decoded.mintAuthority) ? String(decoded.mintAuthority.value) : null;
    freezeAuthority = isSome(decoded.freezeAuthority)
      ? String(decoded.freezeAuthority.value)
      : null;
  } else {
    // Raw TLV pre-walk before t22MintDecoder.decode so unknown discriminants >= 29 fail-closed without crashing
    const preWalk = preWalkToken2022MintTlvs(rawBytes);
    unknownExtensionDiscriminants = preWalk.unknownDiscriminants;

    let extensions: ReadonlyArray<Token2022Extension> = [];
    if (unknownExtensionDiscriminants.length === 0) {
      const decoded = SHARED_T22_MINT_DECODER.decode(rawBytes);
      decimals = decoded.decimals;
      supplyRaw = decoded.supply.toString();
      isInitialized = decoded.isInitialized;
      mintAuthority = isSome(decoded.mintAuthority) ? String(decoded.mintAuthority.value) : null;
      freezeAuthority = isSome(decoded.freezeAuthority)
        ? String(decoded.freezeAuthority.value)
        : null;
      if (isSome(decoded.extensions)) {
        extensions = decoded.extensions.value;
      }
    } else {
      const baseDecoded = SHARED_SPL_MINT_DECODER.decode(rawBytes.subarray(0, 82));
      decimals = baseDecoded.decimals;
      supplyRaw = baseDecoded.supply.toString();
      isInitialized = baseDecoded.isInitialized;
      mintAuthority = isSome(baseDecoded.mintAuthority)
        ? String(baseDecoded.mintAuthority.value)
        : null;
      freezeAuthority = isSome(baseDecoded.freezeAuthority)
        ? String(baseDecoded.freezeAuthority.value)
        : null;

      const parsedKnown: Token2022Extension[] = [];
      for (const slice of preWalk.knownTlvSlices) {
        try {
          parsedKnown.push(SHARED_T22_EXT_DECODER.decode(slice));
        } catch {
          // Malformed known TLV alongside unknown discriminant -> already fail-closed via unknownExtensionDiscriminants
        }
      }
      extensions = parsedKnown;
    }

    for (const ext of extensions) {
      extensionKinds.push(ext.__kind);
      switch (ext.__kind) {
        case "TransferFeeConfig": {
          const olderBps = ext.olderTransferFee.transferFeeBasisPoints;
          const newerBps = ext.newerTransferFee.transferFeeBasisPoints;
          const epochActivated = currentEpoch >= ext.newerTransferFee.epoch;
          transferFeeBps = epochActivated ? newerBps : olderBps;
          maxTransferFeeBps = epochActivated ? newerBps : Math.max(olderBps, newerBps);
          const cfgAuth = String(ext.transferFeeConfigAuthority);
          transferFeeConfigAuthority = cfgAuth === SYSTEM_PROGRAM_ADDRESS ? null : cfgAuth;
          break;
        }
        case "PermanentDelegate": {
          const delegateAddr = String(ext.delegate);
          permanentDelegate = delegateAddr === SYSTEM_PROGRAM_ADDRESS ? null : delegateAddr;
          break;
        }
        case "PausableConfig": {
          pausable =
            isSome(ext.authority) && String(ext.authority.value) !== SYSTEM_PROGRAM_ADDRESS;
          paused = Boolean(ext.paused);
          break;
        }
        case "DefaultAccountState": {
          defaultAccountStateFrozen = ext.state === AccountState.Frozen;
          break;
        }
        case "ScaledUiAmountConfig": {
          const effTs = ext.newMultiplierEffectiveTimestamp;
          if (nowSec >= effTs) {
            scaledUiMultiplier = ext.newMultiplier;
            pendingScaledUiMultiplier = null;
            pendingScaledUiEffectiveTs = null;
          } else {
            scaledUiMultiplier = ext.multiplier;
            if (ext.newMultiplier !== ext.multiplier) {
              pendingScaledUiMultiplier = ext.newMultiplier;
              pendingScaledUiEffectiveTs = Number(effTs);
            }
          }
          break;
        }
        case "NonTransferable": {
          nonTransferable = true;
          break;
        }
        case "TransferHook": {
          const hookId = String(ext.programId);
          transferHookProgramId = hookId === SYSTEM_PROGRAM_ADDRESS ? null : hookId;
          const hookAuth = String(ext.authority);
          dormantHookAuthority =
            transferHookProgramId === null && hookAuth !== SYSTEM_PROGRAM_ADDRESS
              ? hookAuth
              : null;
          break;
        }
        case "MintCloseAuthority": {
          const closeAuth = String(ext.closeAuthority);
          mintCloseAuthority = closeAuth === SYSTEM_PROGRAM_ADDRESS ? null : closeAuth;
          break;
        }
        case "InterestBearingConfig": {
          const rateAuth = String(ext.rateAuthority);
          interestRateAuthority = rateAuth === SYSTEM_PROGRAM_ADDRESS ? null : rateAuth;
          break;
        }
        case "ConfidentialTransferMint": {
          confidentialTransferMint = true;
          break;
        }
        case "ConfidentialMintBurn": {
          confidentialMintBurn = true;
          break;
        }
        case "PermissionedBurn": {
          permissionedBurn =
            isSome(ext.authority) && String(ext.authority.value) !== SYSTEM_PROGRAM_ADDRESS;
          break;
        }
        default:
          break;
      }
    }

    for (const disc of unknownExtensionDiscriminants) {
      extensionKinds.push(`UnknownExtension(${disc})`);
    }
  }

  const curatedRwaAllowlisted = opts.curatedRwaMints?.has(mint) === true;
  const canonicalSettlementAllowlisted = opts.canonicalSettlementMints?.has(mint) === true;

  const blockingToken2022Flags = computeBlockingToken2022Flags({
    defaultAccountStateFrozen,
    pausable,
    paused,
    nonTransferable,
    transferHookProgramId,
    transferFeeBps,
    maxTransferFeeBps,
    permanentDelegate,
    freezeAuthority,
    mintAuthority,
    curatedRwaAllowlisted,
    canonicalSettlementAllowlisted,
    unknownExtensionDiscriminants,
    transferFeeConfigAuthority,
    mintCloseAuthority,
    confidentialMintBurn,
    permissionedBurn,
  });

  return {
    mint,
    tokenProgram: owner,
    tokenProgramLabel,
    decimals,
    supplyRaw,
    isInitialized,
    mintAuthority,
    freezeAuthority,
    extensionKinds,
    transferFeeBps,
    maxTransferFeeBps,
    transferFeeConfigAuthority,
    permanentDelegate,
    pausable,
    paused,
    defaultAccountStateFrozen,
    scaledUiMultiplier,
    pendingScaledUiMultiplier,
    pendingScaledUiEffectiveTs,
    nonTransferable,
    transferHookProgramId,
    dormantHookAuthority,
    mintCloseAuthority,
    interestRateAuthority,
    confidentialTransferMint,
    confidentialMintBurn,
    permissionedBurn,
    unknownExtensionDiscriminants,
    curatedRwaAllowlisted,
    canonicalSettlementAllowlisted,
    blockingToken2022Flags,
  };
}

export class SolanaRpcClient extends Context.Service<SolanaRpcClient, SolanaRpcClientShape>()(
  "@solaswarm/api/SolanaRpcClient",
) {
  static readonly layer: Layer.Layer<SolanaRpcClient, never, AppConfig> = Layer.effect(
    SolanaRpcClient,
    Effect.gen(function* () {
      const cfg = yield* AppConfig;
      const rpc = createSolanaRpc(cfg.solanaRpcUrl);
      const feeAccountCache = new Map<
        string,
        { readonly result: FeeAccountValidationResult; readonly expiresAtMs: number }
      >();

      const getEpochAndSlot: SolanaRpcClientShape["getEpochAndSlot"] = (opts) =>
        withRpcRetry("getEpochInfo", () => rpc.getEpochInfo().send(), opts?.maxAttempts).pipe(
          Effect.map((info) => ({
            epoch: info.epoch.toString(),
            slot: info.absoluteSlot.toString(),
          })),
        );

      const getSolBalance: SolanaRpcClientShape["getSolBalance"] = (walletAddress) =>
        Effect.gen(function* () {
          const walletAddr = yield* validateAddress(walletAddress, "wallet");
          const resp = yield* withRpcRetry("getBalance", () =>
            rpc.getBalance(walletAddr).send(),
          );
          const lamports = BigInt(resp.value);
          return {
            lamports,
            sol: Number(lamports) / LAMPORTS_PER_SOL,
          };
        });

      const fetchTokenAccountsByOwnerBounded = async (
        walletAddr: Address,
        programId: string,
      ): Promise<ReadonlyArray<unknown>> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TOKEN_ACCOUNTS_RPC_TIMEOUT_MS);
        try {
          const res = await fetch(cfg.solanaRpcUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "getTokenAccountsByOwner",
              params: [walletAddr, { programId }, { encoding: "jsonParsed" }],
            }),
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} ${res.statusText}`);
          }
          const contentLenRaw = res.headers.get("content-length");
          if (contentLenRaw !== null) {
            const contentLen = Number(contentLenRaw);
            if (Number.isFinite(contentLen) && contentLen > MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES) {
              controller.abort();
              throw new Error(
                `response_too_large: getTokenAccountsByOwner exceeded ${MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES}B CPU guard`,
              );
            }
          }

          let rawJsonText: string;
          if (res.body && typeof res.body.getReader === "function") {
            const reader = res.body.getReader();
            const chunks: Uint8Array[] = [];
            let totalBytes = 0;
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0) {
                  totalBytes += value.byteLength;
                  if (totalBytes > MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES) {
                    await reader.cancel().catch(() => undefined);
                    controller.abort();
                    throw new Error(
                      `response_too_large: getTokenAccountsByOwner exceeded ${MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES}B CPU guard`,
                    );
                  }
                  chunks.push(value);
                }
              }
            } finally {
              reader.releaseLock();
            }
            const merged = new Uint8Array(totalBytes);
            let offset = 0;
            for (const chunk of chunks) {
              merged.set(chunk, offset);
              offset += chunk.byteLength;
            }
            rawJsonText = new TextDecoder().decode(merged);
          } else {
            rawJsonText = await res.text();
            if (rawJsonText.length > MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES) {
              throw new Error(
                `response_too_large: getTokenAccountsByOwner exceeded ${MAX_TOKEN_ACCOUNTS_RESPONSE_BYTES}B CPU guard`,
              );
            }
          }

          const parsed = JSON.parse(rawJsonText) as {
            readonly result?: { readonly value?: ReadonlyArray<unknown> };
            readonly error?: { readonly message?: string; readonly code?: number };
          };
          if (parsed.error) {
            throw new Error(
              parsed.error.message ??
                `RPC error ${String(parsed.error.code ?? "unknown")}`,
            );
          }
          return Array.isArray(parsed.result?.value) ? parsed.result.value : [];
        } finally {
          clearTimeout(timer);
        }
      };

      const getWalletTokenAccounts: SolanaRpcClientShape["getWalletTokenAccounts"] = (
        walletAddress,
        opts,
      ) =>
        Effect.gen(function* () {
          const walletAddr = yield* validateAddress(walletAddress, "wallet");

          const fetchProgramAccounts = (
            programId: string,
            label: "SPL" | "Token-2022",
          ): Effect.Effect<ReadonlyArray<WalletTokenAccountRow>, SolanaRpcError> =>
            withRpcRetry(
              "getTokenAccountsByOwner",
              () => fetchTokenAccountsByOwnerBounded(walletAddr, programId),
              opts?.maxAttempts,
            ).pipe(
              Effect.map((entries) =>
                parseTokenAccountsByOwnerEntries(entries, programId, label),
              ),
            );

          const [splRes, t22Res] = yield* Effect.all(
            [
              Effect.result(fetchProgramAccounts(SPL_TOKEN_PROGRAM_ADDRESS, "SPL")),
              Effect.result(fetchProgramAccounts(TOKEN_2022_PROGRAM_ADDRESS, "Token-2022")),
            ],
            { concurrency: "unbounded" },
          );

          if (splRes._tag === "Failure" && t22Res._tag === "Failure") {
            return yield* Effect.fail(splRes.failure);
          }

          const out: WalletTokenAccountRow[] = [];
          if (splRes._tag === "Success") {
            out.push(...splRes.success);
          }
          if (t22Res._tag === "Success") {
            out.push(...t22Res.success);
          }
          return out;
        });

      const auditMints: SolanaRpcClientShape["auditMints"] = (mints, opts = {}) =>
        Effect.gen(function* () {
          const result = new Map<string, MintAudit>();
          if (mints.length === 0) {
            return result;
          }

          const isolateErrors = opts.isolateErrors === true;
          const uniqueMints = [...new Set(mints)];
          const validMints: string[] = [];
          const parsedAddresses: Address[] = [];
          for (const mint of uniqueMints) {
            if (isolateErrors && !isAddress(mint)) {
              continue;
            }
            parsedAddresses.push(yield* validateAddress(mint, "mint"));
            validMints.push(mint);
          }

          if (parsedAddresses.length === 0) {
            return result;
          }

          const epochInfo = yield* withRpcRetry(
            "getEpochInfo",
            () => rpc.getEpochInfo().send(),
            opts.maxAttempts,
          );
          const currentEpoch = epochInfo.epoch;
          const nowSec = BigInt(Math.floor(Date.now() / 1000));

          for (let offset = 0; offset < parsedAddresses.length; offset += 100) {
            const addrChunk = parsedAddresses.slice(offset, offset + 100);
            const mintChunk = validMints.slice(offset, offset + 100);

            const multiResp = yield* withRpcRetry(
              "getMultipleAccounts",
              () => rpc.getMultipleAccounts(addrChunk, { encoding: "base64" }).send(),
              opts.maxAttempts,
            );

            for (let i = 0; i < mintChunk.length; i++) {
              const mint = mintChunk[i]!;
              const acct = multiResp.value[i];
              if (!acct) {
                if (isolateErrors) continue;
                return yield* Effect.fail(
                  new SolanaRpcError({
                    method: "auditMints",
                    message: `Mint account not found on-chain: ${mint}`,
                  }),
                );
              }

              const owner = String(acct.owner);
              if (
                owner !== SPL_TOKEN_PROGRAM_ADDRESS &&
                owner !== TOKEN_2022_PROGRAM_ADDRESS
              ) {
                if (isolateErrors) continue;
                return yield* Effect.fail(
                  new SolanaRpcError({
                    method: "auditMints",
                    message: `Account ${mint} is owned by ${owner}, not SPL Token or Token-2022`,
                  }),
                );
              }

              const tokenProgramLabel: "SPL" | "Token-2022" =
                owner === TOKEN_2022_PROGRAM_ADDRESS ? "Token-2022" : "SPL";
              const rawBytes = decodeBase64(acct.data[0]);

              const auditExit = yield* Effect.result(
                Effect.try({
                  try: (): MintAudit =>
                    decodeMintAccountBytes(mint, owner, rawBytes, {
                      currentEpoch,
                      nowSec,
                      ...(opts.curatedRwaMints !== undefined
                        ? { curatedRwaMints: opts.curatedRwaMints }
                        : {}),
                      ...(opts.canonicalSettlementMints !== undefined
                        ? { canonicalSettlementMints: opts.canonicalSettlementMints }
                        : {}),
                    }),
                  catch: (cause) =>
                    new SolanaRpcError({
                      method: "auditMints",
                      message: `Failed to decode ${tokenProgramLabel} mint data for ${mint}`,
                      cause,
                    }),
                }),
              );

              if (auditExit._tag === "Failure") {
                if (isolateErrors) continue;
                return yield* Effect.fail(auditExit.failure);
              }

              result.set(mint, auditExit.success);
            }
          }

          return result;
        });

      const getTop10HolderPct: SolanaRpcClientShape["getTop10HolderPct"] = (mint, supplyRaw) =>
        Effect.gen(function* () {
          if (!isAddress(mint) || !/^\d+$/.test(supplyRaw)) {
            return null;
          }
          const supply = BigInt(supplyRaw);
          if (supply <= 0n) {
            return null;
          }
          const respRes = yield* Effect.result(
            withRpcRetry(
              "getTokenLargestAccounts",
              () => rpc.getTokenLargestAccounts(address(mint), { commitment: "confirmed" }).send(),
              1,
            ),
          );
          if (respRes._tag === "Failure") {
            return null;
          }
          const accounts = Array.isArray(respRes.success.value) ? respRes.success.value : [];
          if (accounts.length === 0) {
            return null;
          }
          let top10Sum = 0n;
          for (const entry of accounts.slice(0, 10)) {
            const rawAmt = (entry as { readonly amount?: unknown }).amount;
            const amtStr =
              typeof rawAmt === "string"
                ? rawAmt.trim()
                : typeof rawAmt === "bigint" || typeof rawAmt === "number"
                  ? String(rawAmt)
                  : "";
            if (/^\d+$/.test(amtStr)) {
              top10Sum += BigInt(amtStr);
            }
          }
          const bps = (top10Sum * 10_000n) / supply;
          const pct = Math.min(100, Number(bps) / 100);
          return Number.isFinite(pct) ? pct : null;
        });

      const validateFeeAccount: SolanaRpcClientShape["validateFeeAccount"] = (
        feeAccount,
        expectedMint,
      ) =>
        Effect.gen(function* () {
          if (!isAddress(feeAccount) || !isAddress(expectedMint)) {
            return { valid: false, owner: null };
          }
          const cacheKey = `${feeAccount}:${expectedMint}`;
          const nowMs = Date.now();
          const cached = feeAccountCache.get(cacheKey);
          if (cached !== undefined && cached.expiresAtMs > nowMs) {
            return cached.result;
          }

          const respRes = yield* Effect.result(
            withRpcRetry(
              "getAccountInfo",
              () =>
                rpc
                  .getAccountInfo(address(feeAccount), {
                    encoding: "jsonParsed",
                    commitment: "confirmed",
                  })
                  .send(),
              2,
            ),
          );

          let out: FeeAccountValidationResult = { valid: false, owner: null };
          if (respRes._tag === "Success" && respRes.success.value !== null) {
            const val = respRes.success.value as unknown as Record<string, unknown>;
            const ownerProgram = String(val.owner ?? "");
            const data =
              val.data && typeof val.data === "object"
                ? (val.data as Record<string, unknown>)
                : null;
            const parsed =
              data?.parsed && typeof data.parsed === "object"
                ? (data.parsed as Record<string, unknown>)
                : null;
            const info =
              parsed?.info && typeof parsed.info === "object"
                ? (parsed.info as Record<string, unknown>)
                : null;
            if (
              ownerProgram === SPL_TOKEN_PROGRAM_ADDRESS &&
              parsed?.type === "account" &&
              info !== null &&
              info.state === "initialized" &&
              info.mint === expectedMint &&
              typeof info.owner === "string" &&
              info.owner.trim().length > 0
            ) {
              out = { valid: true, owner: info.owner.trim() };
            }
          }

          if (feeAccountCache.size >= 128) {
            const oldestKey = feeAccountCache.keys().next().value;
            if (oldestKey !== undefined) {
              feeAccountCache.delete(oldestKey);
            }
          }
          feeAccountCache.set(cacheKey, {
            result: out,
            expiresAtMs: nowMs + (out.valid ? 5 * 60_000 : 30_000),
          });
          return out;
        });

      const traceSingleHopFunder = (
        walletAddress: string,
        maxPages: number,
        pageLimit: number,
        maxAttempts: number,
        maxTxInspect: number,
      ): Effect.Effect<
        Omit<FirstFunderResult, "rootFunderAddress" | "hopChain">,
        SolanaError
      > =>
        Effect.gen(function* () {
          const walletAddr = yield* validateAddress(walletAddress, "wallet");

          let beforeSig: Signature | undefined;
          let signaturesScanned = 0;
          let oldestBatch: ReadonlyArray<{
            readonly signature: Signature;
            readonly err: unknown;
            readonly blockTime: bigint | null;
          }> = [];
          let historyTruncated = false;

          for (let page = 0; page < maxPages; page++) {
            const batch = yield* withRpcRetry(
              "getSignaturesForAddress",
              () =>
                rpc
                  .getSignaturesForAddress(
                    walletAddr,
                    beforeSig !== undefined
                      ? { limit: pageLimit, before: beforeSig }
                      : { limit: pageLimit },
                  )
                  .send(),
              maxAttempts,
            );
            if (batch.length === 0) {
              break;
            }
            signaturesScanned += batch.length;
            oldestBatch = batch;
            if (batch.length < pageLimit) {
              historyTruncated = false;
              break;
            }
            beforeSig = batch[batch.length - 1]!.signature;
            if (page === maxPages - 1) {
              historyTruncated = true;
            }
          }

          if (oldestBatch.length === 0) {
            return {
              walletAddress,
              funderAddress: null,
              fundingSignature: null,
              fundingBlockTime: null,
              fundingLamports: null,
              historyTruncated: false,
              signaturesScanned: 0,
              method: "none" as const,
            };
          }

          const newestBt = oldestBatch[0]?.blockTime ?? null;
          const oldestBt = oldestBatch[oldestBatch.length - 1]?.blockTime ?? null;
          const recentVelocityHub =
            oldestBatch.length >= 200 &&
            newestBt !== null &&
            oldestBt !== null &&
            Number(newestBt) - Number(oldestBt) >= 0 &&
            Number(newestBt) - Number(oldestBt) < 3600;

          if (historyTruncated) {
            return {
              walletAddress,
              funderAddress: null,
              fundingSignature: null,
              fundingBlockTime: null,
              fundingLamports: null,
              historyTruncated: true,
              signaturesScanned,
              ...(recentVelocityHub ? { isDynamicHub: true } : {}),
              method: "truncated_mature" as const,
            };
          }

          const candidates = [...oldestBatch]
            .reverse()
            .filter((entry) => entry.err === null)
            .slice(0, maxTxInspect);

          for (const candidate of candidates) {
            const tx = yield* withRpcRetry(
              "getTransaction",
              () =>
                rpc
                  .getTransaction(signature(String(candidate.signature)), {
                    encoding: "jsonParsed",
                    maxSupportedTransactionVersion: 1 as unknown as 0,
                  })
                  .send(),
              maxAttempts,
            );
            const extracted = extractFirstFunderFromParsedTransaction(tx, walletAddress);
            if (extracted.funderAddress !== null) {
              return {
                walletAddress,
                funderAddress: extracted.funderAddress,
                fundingSignature: String(candidate.signature),
                fundingBlockTime:
                  candidate.blockTime !== null ? Number(candidate.blockTime) : null,
                fundingLamports: extracted.fundingLamports,
                historyTruncated: false,
                signaturesScanned,
                method: extracted.method,
              };
            }
          }

          return {
            walletAddress,
            funderAddress: null,
            fundingSignature: candidates[0] ? String(candidates[0].signature) : null,
            fundingBlockTime:
              candidates[0]?.blockTime !== null && candidates[0]?.blockTime !== undefined
                ? Number(candidates[0].blockTime)
                : null,
            fundingLamports: null,
            historyTruncated: false,
            signaturesScanned,
            method: "none" as const,
          };
        });

      const findFirstSolFunder: SolanaRpcClientShape["findFirstSolFunder"] = (
        walletAddress,
        opts = {},
      ) =>
        Effect.gen(function* () {
          const maxPages = Math.min(5, Math.max(1, Math.trunc(opts.maxPages ?? 3)));
          const pageLimit = Math.min(1000, Math.max(10, Math.trunc(opts.pageLimit ?? 1000)));
          const maxDepth = Math.min(2, Math.max(1, Math.trunc(opts.maxDepth ?? 2)));
          const maxAttempts =
            opts.maxAttempts === undefined
              ? RPC_MAX_ATTEMPTS
              : Math.min(RPC_MAX_ATTEMPTS, Math.max(1, Math.trunc(opts.maxAttempts)));
          const maxTxInspect = Math.min(8, Math.max(1, Math.trunc(opts.maxTxInspect ?? 5)));

          const hop1 = yield* traceSingleHopFunder(
            walletAddress,
            maxPages,
            pageLimit,
            maxAttempts,
            maxTxInspect,
          );

          if (hop1.funderAddress === null || hop1.historyTruncated) {
            return {
              ...hop1,
              rootFunderAddress: null,
              hopChain: [],
            };
          }

          const hop1Funder = hop1.funderAddress;
          if (maxDepth < 2 || opts.cexAddresses?.has(hop1Funder) === true) {
            return {
              ...hop1,
              rootFunderAddress: hop1Funder,
              hopChain: [hop1Funder],
            };
          }

          const hop2Result = yield* Effect.result(
            traceSingleHopFunder(hop1Funder, 1, 200, maxAttempts, Math.min(maxTxInspect, 2)),
          );
          if (hop2Result._tag === "Success" && hop2Result.success.isDynamicHub === true) {
            return {
              ...hop1,
              rootFunderAddress: hop1Funder,
              hopChain: [hop1Funder],
              isDynamicHub: true,
            };
          }
          if (
            hop2Result._tag === "Success" &&
            !hop2Result.success.historyTruncated &&
            hop2Result.success.signaturesScanned < 200 &&
            hop2Result.success.funderAddress !== null &&
            hop2Result.success.funderAddress !== walletAddress
          ) {
            const hop2Funder = hop2Result.success.funderAddress;
            const hop2IsCex = opts.cexAddresses?.has(hop2Funder) === true;
            return {
              ...hop1,
              rootFunderAddress: hop2IsCex ? hop1Funder : hop2Funder,
              hopChain: [hop1Funder, hop2Funder],
            };
          }

          return {
            ...hop1,
            rootFunderAddress: hop1Funder,
            hopChain: [hop1Funder],
          };
        });

      const simulateSwapTransaction: SolanaRpcClientShape["simulateSwapTransaction"] = ({
        swapTransactionBase64,
        walletAddress,
        outputMint,
        outputTokenProgram,
      }) =>
        Effect.gen(function* () {
          const walletAddr = yield* validateAddress(walletAddress, "wallet");
          const mintAddr = yield* validateAddress(outputMint, "outputMint");
          const programAddr = yield* validateAddress(outputTokenProgram, "outputTokenProgram");

          const isT22 = outputTokenProgram === TOKEN_2022_PROGRAM_ADDRESS;

          const [destAta] = yield* Effect.tryPromise({
            try: () =>
              isT22
                ? findToken2022AssociatedTokenPda({
                    owner: walletAddr,
                    tokenProgram: programAddr,
                    mint: mintAddr,
                  })
                : findSplAssociatedTokenPda({
                    owner: walletAddr,
                    tokenProgram: programAddr,
                    mint: mintAddr,
                  }),
            catch: (cause) =>
              new SolanaRpcError({
                method: "findAssociatedTokenPda",
                message: `Failed to derive destination ATA for mint ${outputMint}`,
                cause,
              }),
          });

          const isNativeSolOutput = outputMint === SOL_NATIVE_MINT_ADDR;
          let preDestBalance = 0n;
          if (isNativeSolOutput) {
            const preSolResp = yield* withRpcRetry("getBalance", () =>
              rpc.getBalance(walletAddr, { commitment: "confirmed" }).send(),
            );
            preDestBalance = BigInt(preSolResp.value);
          } else {
            const preInfo = yield* withRpcRetry("getAccountInfo", () =>
              rpc.getAccountInfo(destAta, { encoding: "base64", commitment: "confirmed" }).send(),
            );
            if (preInfo.value?.data?.[0]) {
              const preBytes = decodeBase64(preInfo.value.data[0]);
              if (preBytes.length >= 72) {
                preDestBalance = readU64LeAtOffset(preBytes, 64);
              }
            }
          }

          const simResp = yield* withRpcRetry("simulateTransaction", () =>
            rpc
              .simulateTransaction(swapTransactionBase64 as Base64EncodedWireTransaction, {
                commitment: "confirmed",
                encoding: "base64",
                replaceRecentBlockhash: true,
                sigVerify: false,
                innerInstructions: true,
                accounts: {
                  addresses: [walletAddr, destAta],
                  encoding: "base64",
                },
              })
              .send(),
          );

          const simVal = simResp.value as Record<string, unknown>;
          const postTokenBalancesField = simVal.postTokenBalances;
          const postTokenBalancesReturned =
            postTokenBalancesField !== undefined && postTokenBalancesField !== null;

          const simAccounts = simResp.value.accounts ?? [];
          let postDestBalance = preDestBalance;
          if (isNativeSolOutput) {
            const postWalletAccount = simAccounts[0];
            if (
              postWalletAccount !== null &&
              postWalletAccount !== undefined &&
              postWalletAccount.lamports !== undefined &&
              postWalletAccount.lamports !== null
            ) {
              postDestBalance = BigInt(postWalletAccount.lamports);
            }
          } else {
            const postDestAccount = simAccounts[1];
            if (postDestAccount?.data?.[0]) {
              const postBytes = decodeBase64(postDestAccount.data[0]);
              if (postBytes.length >= 72) {
                postDestBalance = readU64LeAtOffset(postBytes, 64);
              }
            }
          }

          const destAtaDeltaRaw = postDestBalance - preDestBalance;
          const logsPreview = (simResp.value.logs ?? []).slice(0, 20);

          return {
            destAta: isNativeSolOutput ? String(walletAddr) : String(destAta),
            destTokenProgram: outputTokenProgram,
            err: sanitizeRpcJsonValue(simResp.value.err ?? null),
            unitsConsumed:
              simResp.value.unitsConsumed !== undefined
                ? Number(simResp.value.unitsConsumed)
                : null,
            postTokenBalancesReturned,
            destAtaDeltaRaw,
            logsPreview,
          };
        });

      return SolanaRpcClient.of({
        getEpochAndSlot,
        getSolBalance,
        getWalletTokenAccounts,
        auditMints,
        getTop10HolderPct,
        validateFeeAccount,
        findFirstSolFunder,
        simulateSwapTransaction,
      });
    }),
  );
}
