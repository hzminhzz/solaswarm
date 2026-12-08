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
  getMintDecoder as getToken2022MintDecoder,
} from "@solana-program/token-2022";
import { computeBlockingToken2022Flags } from "@solaswarm/swarm-machine";
import { Context, Data, Duration, Effect, Layer } from "effect";
import { AppConfig } from "../config.ts";

export const SYSTEM_PROGRAM_ADDRESS = "11111111111111111111111111111111" as const;
export const SPL_TOKEN_PROGRAM_ADDRESS = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" as const;
export const TOKEN_2022_PROGRAM_ADDRESS = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" as const;

const LAMPORTS_PER_SOL = 1_000_000_000;
const RPC_MAX_ATTEMPTS = 4;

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
  readonly permanentDelegate: string | null;
  readonly pausable: boolean;
  readonly paused: boolean;
  readonly defaultAccountStateFrozen: boolean;
  readonly scaledUiMultiplier: number | null;
  readonly nonTransferable: boolean;
  readonly transferHookProgramId: string | null;
  readonly curatedRwaAllowlisted: boolean;
  readonly blockingToken2022Flags: number;
}

export interface AuditMintsOptions {
  readonly curatedRwaMints?: ReadonlySet<string>;
  readonly maxAttempts?: number;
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

export class SolanaRpcClient extends Context.Service<SolanaRpcClient, SolanaRpcClientShape>()(
  "@solaswarm/api/SolanaRpcClient",
) {
  static readonly layer: Layer.Layer<SolanaRpcClient, never, AppConfig> = Layer.effect(
    SolanaRpcClient,
    Effect.gen(function* () {
      const cfg = yield* AppConfig;
      const rpc = createSolanaRpc(cfg.solanaRpcUrl);
      const splMintDecoder = getSplMintDecoder();
      const t22MintDecoder = getToken2022MintDecoder();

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
              () =>
                rpc
                  .getTokenAccountsByOwner(
                    walletAddr,
                    { programId: address(programId) },
                    { encoding: "jsonParsed" },
                  )
                  .send(),
              opts?.maxAttempts,
            ).pipe(
              Effect.map((resp) => {
                const aggregated = new Map<
                  string,
                  {
                    mint: string;
                    tokenProgram: string;
                    tokenProgramLabel: "SPL" | "Token-2022";
                    amountRaw: bigint;
                    decimals: number;
                    frozen: boolean;
                    ataCount: number;
                  }
                >();

                const entries = Array.isArray(resp.value) ? resp.value : [];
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

                  const key = `${mint}:${programId}`;
                  const existing = aggregated.get(key);
                  if (existing) {
                    existing.amountRaw += amountBig;
                    existing.ataCount += 1;
                    existing.frozen = existing.frozen || frozen;
                  } else {
                    aggregated.set(key, {
                      mint,
                      tokenProgram: programId,
                      tokenProgramLabel: label,
                      amountRaw: amountBig,
                      decimals,
                      frozen,
                      ataCount: 1,
                    });
                  }
                }

                const rows: WalletTokenAccountRow[] = [];
                for (const item of aggregated.values()) {
                  const divisor = 10 ** item.decimals;
                  const uiAmount =
                    Number.isFinite(divisor) && divisor > 0
                      ? Number(item.amountRaw) / divisor
                      : Number(item.amountRaw);
                  rows.push({
                    mint: item.mint,
                    tokenProgram: item.tokenProgram,
                    tokenProgramLabel: item.tokenProgramLabel,
                    amountRaw: item.amountRaw.toString(),
                    decimals: item.decimals,
                    uiAmount,
                    frozen: item.frozen,
                    ataCount: item.ataCount,
                  });
                }
                return rows;
              }),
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

          const uniqueMints = [...new Set(mints)];
          const parsedAddresses: Address[] = [];
          for (const mint of uniqueMints) {
            parsedAddresses.push(yield* validateAddress(mint, "mint"));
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
            const mintChunk = uniqueMints.slice(offset, offset + 100);

            const multiResp = yield* withRpcRetry(
              "getMultipleAccounts",
              () => rpc.getMultipleAccounts(addrChunk, { encoding: "base64" }).send(),
              opts.maxAttempts,
            );

            for (let i = 0; i < mintChunk.length; i++) {
              const mint = mintChunk[i]!;
              const acct = multiResp.value[i];
              if (!acct) {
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

              const audit = yield* Effect.try({
                try: (): MintAudit => {
                  let decimals = 0;
                  let supplyRaw = "0";
                  let isInitialized = false;
                  let mintAuthority: string | null = null;
                  let freezeAuthority: string | null = null;
                  const extensionKinds: string[] = [];
                  let transferFeeBps = 0;
                  let maxTransferFeeBps = 0;
                  let permanentDelegate: string | null = null;
                  let pausable = false;
                  let paused = false;
                  let defaultAccountStateFrozen = false;
                  let scaledUiMultiplier: number | null = null;
                  let nonTransferable = false;
                  let transferHookProgramId: string | null = null;

                  if (tokenProgramLabel === "SPL") {
                    const decoded = splMintDecoder.decode(rawBytes);
                    decimals = decoded.decimals;
                    supplyRaw = decoded.supply.toString();
                    isInitialized = decoded.isInitialized;
                    mintAuthority = isSome(decoded.mintAuthority)
                      ? String(decoded.mintAuthority.value)
                      : null;
                    freezeAuthority = isSome(decoded.freezeAuthority)
                      ? String(decoded.freezeAuthority.value)
                      : null;
                  } else {
                    const decoded = t22MintDecoder.decode(rawBytes);
                    decimals = decoded.decimals;
                    supplyRaw = decoded.supply.toString();
                    isInitialized = decoded.isInitialized;
                    mintAuthority = isSome(decoded.mintAuthority)
                      ? String(decoded.mintAuthority.value)
                      : null;
                    freezeAuthority = isSome(decoded.freezeAuthority)
                      ? String(decoded.freezeAuthority.value)
                      : null;

                    if (isSome(decoded.extensions)) {
                      for (const ext of decoded.extensions.value) {
                        extensionKinds.push(ext.__kind);
                        switch (ext.__kind) {
                          case "TransferFeeConfig": {
                            const activeFee =
                              currentEpoch >= ext.newerTransferFee.epoch
                                ? ext.newerTransferFee
                                : ext.olderTransferFee;
                            transferFeeBps = activeFee.transferFeeBasisPoints;
                            maxTransferFeeBps = Math.max(
                              ext.olderTransferFee.transferFeeBasisPoints,
                              ext.newerTransferFee.transferFeeBasisPoints,
                            );
                            break;
                          }
                          case "PermanentDelegate": {
                            permanentDelegate = String(ext.delegate);
                            break;
                          }
                          case "PausableConfig": {
                            pausable = true;
                            paused = ext.paused;
                            break;
                          }
                          case "DefaultAccountState": {
                            defaultAccountStateFrozen = ext.state === AccountState.Frozen;
                            break;
                          }
                          case "ScaledUiAmountConfig": {
                            scaledUiMultiplier =
                              nowSec >= ext.newMultiplierEffectiveTimestamp
                                ? ext.newMultiplier
                                : ext.multiplier;
                            break;
                          }
                          case "NonTransferable": {
                            nonTransferable = true;
                            break;
                          }
                          case "TransferHook": {
                            const hookId = String(ext.programId);
                            transferHookProgramId =
                              hookId === SYSTEM_PROGRAM_ADDRESS ? null : hookId;
                            break;
                          }
                          default:
                            break;
                        }
                      }
                    }
                  }

                  const curatedRwaAllowlisted = opts.curatedRwaMints?.has(mint) === true;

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
                    permanentDelegate,
                    pausable,
                    paused,
                    defaultAccountStateFrozen,
                    scaledUiMultiplier,
                    nonTransferable,
                    transferHookProgramId,
                    curatedRwaAllowlisted,
                    blockingToken2022Flags,
                  };
                },
                catch: (cause) =>
                  new SolanaRpcError({
                    method: "auditMints",
                    message: `Failed to decode ${tokenProgramLabel} mint data for ${mint}`,
                    cause,
                  }),
              });

              result.set(mint, audit);
            }
          }

          return result;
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

          if (historyTruncated) {
            return {
              walletAddress,
              funderAddress: null,
              fundingSignature: null,
              fundingBlockTime: null,
              fundingLamports: null,
              historyTruncated: true,
              signaturesScanned,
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
          const maxTxInspect = Math.min(3, Math.max(1, Math.trunc(opts.maxTxInspect ?? 3)));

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
            traceSingleHopFunder(hop1Funder, 1, 1000, maxAttempts, maxTxInspect),
          );
          if (
            hop2Result._tag === "Success" &&
            !hop2Result.success.historyTruncated &&
            hop2Result.success.signaturesScanned < 1000 &&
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

          const preInfo = yield* withRpcRetry("getAccountInfo", () =>
            rpc.getAccountInfo(destAta, { encoding: "base64" }).send(),
          );

          let preDestBalance = 0n;
          if (preInfo.value?.data?.[0]) {
            const preBytes = decodeBase64(preInfo.value.data[0]);
            if (preBytes.length >= 72) {
              preDestBalance = readU64LeAtOffset(preBytes, 64);
            }
          }

          const simResp = yield* withRpcRetry("simulateTransaction", () =>
            rpc
              .simulateTransaction(swapTransactionBase64 as Base64EncodedWireTransaction, {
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
          const postDestAccount = simAccounts[1];
          let postDestBalance = preDestBalance;
          if (postDestAccount?.data?.[0]) {
            const postBytes = decodeBase64(postDestAccount.data[0]);
            if (postBytes.length >= 72) {
              postDestBalance = readU64LeAtOffset(postBytes, 64);
            }
          }

          const destAtaDeltaRaw = postDestBalance - preDestBalance;
          const logsPreview = (simResp.value.logs ?? []).slice(0, 20);

          return {
            destAta: String(destAta),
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
        findFirstSolFunder,
        simulateSwapTransaction,
      });
    }),
  );
}
