import { Context, Data, Effect, Layer, Ref } from "effect";
import {
  fileReceipt,
  type Accepted,
  type Proven,
  type Receipt,
} from "../gen/_machine.ts";
import {
  apply,
  decodeEvent,
  decodeState,
  defaultWindowSec,
  enabled,
  initial,
  inv,
  Machine,
  machineOver,
  maxAnomalousBps,
  maxHash,
  maxHeldBagDrawdownBps,
  maxOutcomeReturnBps,
  maxRoundTripImpactBps,
  maxTop1ConcentrationBps,
  maxTradesPerDay,
  maxWindowSec,
  minArrivalVolumeCents,
  minAvgHoldSec,
  minClusters,
  minDecidedTokens,
  minLedgerCoverageBps,
  minOutcomeReturnBps,
  minProfitFactorBps,
  minRealizedPnlCents,
  minRecentClosedLots14d,
  minReserveCents,
  minTradesPerDay,
  minWindowSec,
  NotAnEvent,
  NotAState,
  Rejected,
  Schemas,
  step,
  validLiquidityGate,
  validSmartWallet,
  type EpistemicVerdict,
  type Event,
  type LiquidityGate,
  type SmartWallet,
  type SwarmDirection,
  type SwarmFormation,
  type SwarmPhase,
  type ValidLiquidityGate,
  type ValidSmartWallet,
} from "../gen/index.effect.ts";

export {
  apply,
  decodeEvent,
  decodeState,
  defaultWindowSec,
  enabled,
  fileReceipt,
  initial,
  inv,
  maxAnomalousBps,
  maxHash,
  maxHeldBagDrawdownBps,
  maxOutcomeReturnBps,
  maxRoundTripImpactBps,
  maxTop1ConcentrationBps,
  maxTradesPerDay,
  maxWindowSec,
  minArrivalVolumeCents,
  minAvgHoldSec,
  minClusters,
  minDecidedTokens,
  minLedgerCoverageBps,
  minOutcomeReturnBps,
  minProfitFactorBps,
  minRealizedPnlCents,
  minRecentClosedLots14d,
  minReserveCents,
  minTradesPerDay,
  minWindowSec,
  NotAnEvent,
  NotAState,
  Rejected,
  Schemas,
  step,
  validLiquidityGate,
  validSmartWallet,
  type Accepted,
  type EpistemicVerdict,
  type Event,
  type LiquidityGate,
  type Proven,
  type Receipt,
  type SmartWallet,
  type SwarmDirection,
  type SwarmFormation,
  type SwarmPhase,
  type ValidLiquidityGate,
  type ValidSmartWallet,
};

export const TOKEN_2022_FLAG_FROZEN = 1;
export const TOKEN_2022_FLAG_PAUSED = 2;
export const TOKEN_2022_FLAG_NON_TRANSFERABLE = 4;
export const TOKEN_2022_FLAG_TRANSFER_HOOK = 8;
export const TOKEN_2022_FLAG_TRANSFER_FEE_EXCESSIVE = 16;
export const TOKEN_2022_FLAG_SPOOF_RISK = 32;
export const TOKEN_2022_FLAG_PERMANENT_DELEGATE = 64;
export const TOKEN_2022_FLAG_PAUSABLE_UNPAUSED = 128;
export const TOKEN_2022_FLAG_FREEZE_AUTHORITY = 256;
export const TOKEN_2022_FLAG_MINT_AUTHORITY = 512;
export const TOKEN_2022_FLAG_UNKNOWN_EXTENSION = 1024;
export const TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY = 2048;
export const TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN = 4096;

const REVOKED_ZERO_PUBKEY = "11111111111111111111111111111111";

export interface Token2022SafetyFlagsInput {
  readonly defaultAccountStateFrozen: boolean;
  readonly paused: boolean;
  readonly pausable?: boolean;
  readonly nonTransferable: boolean;
  readonly transferHookProgramId: string | null;
  readonly transferFeeBps: number;
  readonly maxTransferFeeBps?: number;
  readonly permanentDelegate?: string | null;
  readonly freezeAuthority?: string | null;
  readonly mintAuthority?: string | null;
  readonly spoofRisk?: boolean;
  readonly curatedRwaAllowlisted?: boolean;
  readonly canonicalSettlementAllowlisted?: boolean;
  readonly unknownExtensionDiscriminants?: ReadonlyArray<number>;
  readonly transferFeeConfigAuthority?: string | null;
  readonly mintCloseAuthority?: string | null;
  readonly confidentialMintBurn?: boolean;
  readonly permissionedBurn?: boolean;
}

export const EPISTEMIC_VERDICTS: ReadonlyArray<EpistemicVerdict> = [
  "ActiveVerified",
  "PartialOffDex",
  "Unmeasured",
  "BotOrArb",
  "Fail",
] as const;

const EPISTEMIC_VERDICT_SET: ReadonlySet<string> = new Set(EPISTEMIC_VERDICTS);

export function isEpistemicVerdict(value: unknown): value is EpistemicVerdict {
  return typeof value === "string" && EPISTEMIC_VERDICT_SET.has(value);
}

export interface BuildSmartWalletInput {
  readonly walletAddress: string;
  readonly funderClusterId: string;
  readonly decidedTokens: number;
  readonly realizedPnlCents: number;
  readonly profitFactorBps: number;
  readonly anomalousBps: number;
  readonly isMarketMakerOrArb: boolean;
  readonly avgHoldSec: number;
  readonly tradesPerDay: number;
  readonly epistemicVerdict: EpistemicVerdict;
  readonly ledgerCoverageBps: number;
  readonly top1ConcentrationBps: number;
  readonly recentClosedLots14d: number;
  readonly g2CurrencyPass: boolean;
  readonly heldBagDrawdownBps: number;
}

export interface BuildLiquidityGateInput {
  readonly tokenMint: string;
  readonly poolAddress: string;
  readonly direction: SwarmDirection;
  readonly poolReserveCents: number;
  readonly roundTripImpactBps: number;
  readonly token2022: Token2022SafetyFlagsInput;
  readonly entryPriceMicroUsd: number;
  readonly confirmedAt?: number;
}

export class SmartWalletValidationError extends Data.TaggedError("SmartWalletValidationError")<{
  readonly reasons: ReadonlyArray<string>;
  readonly candidate: SmartWallet;
}> {}

export class LiquidityGateValidationError extends Data.TaggedError(
  "LiquidityGateValidationError",
)<{
  readonly reasons: ReadonlyArray<string>;
  readonly candidate: LiquidityGate;
}> {}

export type PromoteSwarmEvent = Extract<Event, { readonly type: "promoteSwarm" }>;
export type ProofWallCommitReceipt = Receipt<"index", "proof_wall_commit", "promoteSwarm">;

export interface PromoteSwarmWithReceiptResult {
  readonly state: Proven<SwarmFormation, "index", PromoteSwarmEvent>;
  readonly receipt: ProofWallCommitReceipt;
}

export interface ProofWallEntry {
  readonly formationKey: string;
  readonly proofWallIndex: number;
  readonly direction: SwarmDirection;
  readonly independentClusters: number;
  readonly entryPriceMicroUsd: number;
  readonly confirmedAt: number;
  readonly signalHash: number;
  readonly poolReserveCents: number;
  readonly roundTripImpactBps: number;
  readonly phase: SwarmPhase;
  readonly outcomeRecorded: boolean;
  readonly outcomeReturnBps: number;
}

export interface WalletArrivalResult {
  readonly kind:
    | "opened"
    | "qualified"
    | "sybil_flagged"
    | "duplicate_wallet_noop"
    | "direction_mismatch"
    | "quorum_already_reached";
  readonly state: SwarmFormation;
}

export interface FormationSnapshot {
  readonly formationKey: string;
  readonly state: SwarmFormation;
  readonly seenWalletHashes: ReadonlyArray<number>;
  readonly seenClusterHashes: ReadonlyArray<number>;
}

function canonicalSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalSerialize(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(record[k])}`).join(",")}}`;
}

export function computeDeterministicHash(input: unknown): number {
  const payload = typeof input === "string" ? input : canonicalSerialize(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const positive31 = (hash >>> 0) & maxHash;
  return positive31 === 0 ? 1 : positive31;
}

function hasNonEmptyAuthority(
  authority: string | null | undefined,
  ignoreRevokedZeroPubkey = false,
): boolean {
  if (authority === null || authority === undefined) return false;
  const trimmed = authority.trim();
  if (trimmed.length === 0) return false;
  if (ignoreRevokedZeroPubkey && trimmed === REVOKED_ZERO_PUBKEY) return false;
  return true;
}

export function computeBlockingToken2022Flags(flags: Token2022SafetyFlagsInput): number {
  let mask = 0;
  if (flags.defaultAccountStateFrozen) mask |= TOKEN_2022_FLAG_FROZEN;
  if (flags.paused) mask |= TOKEN_2022_FLAG_PAUSED;
  if (flags.nonTransferable) mask |= TOKEN_2022_FLAG_NON_TRANSFERABLE;
  if (flags.transferHookProgramId !== null && flags.transferHookProgramId.trim().length > 0) {
    mask |= TOKEN_2022_FLAG_TRANSFER_HOOK;
  }
  const maxFee = flags.maxTransferFeeBps ?? flags.transferFeeBps;
  const effectiveFee = Math.max(flags.transferFeeBps, maxFee);
  if (
    !Number.isFinite(flags.transferFeeBps) ||
    !Number.isFinite(maxFee) ||
    flags.transferFeeBps < 0 ||
    maxFee < 0 ||
    !Number.isFinite(effectiveFee) ||
    effectiveFee > 125
  ) {
    mask |= TOKEN_2022_FLAG_TRANSFER_FEE_EXCESSIVE;
  }
  if (flags.spoofRisk === true) mask |= TOKEN_2022_FLAG_SPOOF_RISK;
  if ((flags.unknownExtensionDiscriminants?.length ?? 0) > 0) {
    mask |= TOKEN_2022_FLAG_UNKNOWN_EXTENSION;
  }

  if (flags.curatedRwaAllowlisted !== true && flags.canonicalSettlementAllowlisted !== true) {
    if (hasNonEmptyAuthority(flags.permanentDelegate, true)) {
      mask |= TOKEN_2022_FLAG_PERMANENT_DELEGATE;
    }
    if (flags.pausable === true) {
      mask |= TOKEN_2022_FLAG_PAUSABLE_UNPAUSED;
    }
    if (hasNonEmptyAuthority(flags.freezeAuthority, false)) {
      mask |= TOKEN_2022_FLAG_FREEZE_AUTHORITY;
    }
    if (hasNonEmptyAuthority(flags.mintAuthority, false)) {
      mask |= TOKEN_2022_FLAG_MINT_AUTHORITY;
    }
    if (hasNonEmptyAuthority(flags.transferFeeConfigAuthority, true)) {
      mask |= TOKEN_2022_FLAG_MUTABLE_TRANSFER_FEE_AUTHORITY;
    }
    if (
      hasNonEmptyAuthority(flags.mintCloseAuthority, true) ||
      flags.confidentialMintBurn === true ||
      flags.permissionedBurn === true
    ) {
      mask |= TOKEN_2022_FLAG_MINT_CLOSE_OR_CONFIDENTIAL_BURN;
    }
  }
  return mask;
}

export function computeSellBlockedFromFlags(flags: number): boolean {
  return (
    (flags &
      (TOKEN_2022_FLAG_FROZEN |
        TOKEN_2022_FLAG_PAUSED |
        TOKEN_2022_FLAG_NON_TRANSFERABLE)) !==
    0
  );
}

export function buildValidatedSmartWallet(
  input: BuildSmartWalletInput,
): Effect.Effect<ValidSmartWallet, SmartWalletValidationError> {
  return Effect.suspend(() => {
    const reasons: string[] = [];
    const walletAddr = input.walletAddress.trim();
    const clusterId = input.funderClusterId.trim();

    if (walletAddr.length === 0) {
      reasons.push("walletAddress must be non-empty");
    }
    if (clusterId.length === 0) {
      reasons.push("funderClusterId must be non-empty");
    }

    const decidedTokens = Number.isSafeInteger(input.decidedTokens) ? input.decidedTokens : -1;
    const realizedPnlCents = Number.isSafeInteger(input.realizedPnlCents)
      ? input.realizedPnlCents
      : 0;
    const profitFactorBps = Number.isSafeInteger(input.profitFactorBps)
      ? input.profitFactorBps
      : -1;
    const anomalousBps = Number.isSafeInteger(input.anomalousBps) ? input.anomalousBps : -1;
    const isMarketMakerOrArb = input.isMarketMakerOrArb === true;
    const avgHoldSec = Number.isSafeInteger(input.avgHoldSec) ? input.avgHoldSec : -1;
    const tradesPerDay = Number.isSafeInteger(input.tradesPerDay) ? input.tradesPerDay : -1;
    const rawVerdict: unknown = input.epistemicVerdict;
    const epistemicVerdict: EpistemicVerdict = isEpistemicVerdict(rawVerdict) ? rawVerdict : "Fail";
    const ledgerCoverageBps = Number.isSafeInteger(input.ledgerCoverageBps)
      ? input.ledgerCoverageBps
      : -1;
    const top1ConcentrationBps = Number.isSafeInteger(input.top1ConcentrationBps)
      ? input.top1ConcentrationBps
      : -1;
    const recentClosedLots14d = Number.isSafeInteger(input.recentClosedLots14d)
      ? input.recentClosedLots14d
      : -1;
    const g2CurrencyPass = input.g2CurrencyPass === true;
    const heldBagDrawdownBps = Number.isSafeInteger(input.heldBagDrawdownBps)
      ? input.heldBagDrawdownBps
      : -1;

    const walletHash = walletAddr.length > 0 ? computeDeterministicHash(`wallet:${walletAddr}`) : 0;
    const funderClusterHash =
      clusterId.length > 0 ? computeDeterministicHash(`cluster:${clusterId}`) : 0;

    const candidate: SmartWallet = {
      decidedTokens,
      realizedPnlCents,
      profitFactorBps,
      anomalousBps,
      isMarketMakerOrArb,
      avgHoldSec,
      tradesPerDay,
      walletHash,
      funderClusterHash,
      epistemicVerdict,
      ledgerCoverageBps,
      top1ConcentrationBps,
      recentClosedLots14d,
      g2CurrencyPass,
      heldBagDrawdownBps,
    };

    if (candidate.decidedTokens < minDecidedTokens) {
      reasons.push(
        `decidedTokens ${candidate.decidedTokens} is below minimum ${minDecidedTokens}`,
      );
    }
    if (candidate.realizedPnlCents < minRealizedPnlCents) {
      reasons.push(
        `realizedPnlCents ${candidate.realizedPnlCents} is below minimum ${minRealizedPnlCents}`,
      );
    }
    if (candidate.profitFactorBps < minProfitFactorBps) {
      reasons.push(
        `profitFactorBps ${candidate.profitFactorBps} is below minimum ${minProfitFactorBps}`,
      );
    }
    if (candidate.anomalousBps < 0 || candidate.anomalousBps > maxAnomalousBps) {
      reasons.push(
        `anomalousBps ${candidate.anomalousBps} must be within 0..${maxAnomalousBps}`,
      );
    }
    if (candidate.isMarketMakerOrArb) {
      reasons.push("market maker or arbitrage bot wallets are excluded");
    }
    if (candidate.avgHoldSec < minAvgHoldSec) {
      reasons.push(`avgHoldSec ${candidate.avgHoldSec} is below minimum ${minAvgHoldSec}`);
    }
    if (candidate.tradesPerDay < minTradesPerDay || candidate.tradesPerDay > maxTradesPerDay) {
      reasons.push(
        `tradesPerDay ${candidate.tradesPerDay} must be within ${minTradesPerDay}..${maxTradesPerDay}`,
      );
    }
    if (!isEpistemicVerdict(rawVerdict)) {
      reasons.push(`epistemicVerdict ${String(rawVerdict)} is not a valid EpistemicVerdict`);
    } else if (candidate.epistemicVerdict !== "ActiveVerified") {
      reasons.push(`epistemicVerdict ${candidate.epistemicVerdict} must be ActiveVerified`);
    }
    if (!Number.isSafeInteger(input.ledgerCoverageBps)) {
      reasons.push(`ledgerCoverageBps ${String(input.ledgerCoverageBps)} must be a safe integer`);
    } else if (
      candidate.ledgerCoverageBps < minLedgerCoverageBps ||
      candidate.ledgerCoverageBps > 10000
    ) {
      reasons.push(
        `ledgerCoverageBps ${candidate.ledgerCoverageBps} must be within ${minLedgerCoverageBps}..10000`,
      );
    }
    if (!Number.isSafeInteger(input.top1ConcentrationBps)) {
      reasons.push(
        `top1ConcentrationBps ${String(input.top1ConcentrationBps)} must be a safe integer`,
      );
    } else if (
      candidate.top1ConcentrationBps < 0 ||
      candidate.top1ConcentrationBps > maxTop1ConcentrationBps
    ) {
      reasons.push(
        `top1ConcentrationBps ${candidate.top1ConcentrationBps} must be within 0..${maxTop1ConcentrationBps}`,
      );
    }
    if (!Number.isSafeInteger(input.recentClosedLots14d)) {
      reasons.push(
        `recentClosedLots14d ${String(input.recentClosedLots14d)} must be a safe integer`,
      );
    } else if (candidate.recentClosedLots14d < minRecentClosedLots14d) {
      reasons.push(
        `recentClosedLots14d ${candidate.recentClosedLots14d} is below minimum ${minRecentClosedLots14d}`,
      );
    }
    if (!candidate.g2CurrencyPass) {
      reasons.push("g2CurrencyPass must be true (wallet failed G2 currency gate)");
    }
    if (!Number.isSafeInteger(input.heldBagDrawdownBps)) {
      reasons.push(
        `heldBagDrawdownBps ${String(input.heldBagDrawdownBps)} must be a safe integer`,
      );
    } else if (
      candidate.heldBagDrawdownBps < 0 ||
      candidate.heldBagDrawdownBps > maxHeldBagDrawdownBps
    ) {
      reasons.push(
        `heldBagDrawdownBps ${candidate.heldBagDrawdownBps} must be within 0..${maxHeldBagDrawdownBps}`,
      );
    }

    if (reasons.length > 0 || !validSmartWallet(candidate)) {
      return Effect.fail(new SmartWalletValidationError({ reasons, candidate }));
    }

    return Effect.succeed(candidate);
  });
}

export function buildValidatedLiquidityGate(
  input: BuildLiquidityGateInput,
): Effect.Effect<ValidLiquidityGate, LiquidityGateValidationError> {
  return Effect.suspend(() => {
    const reasons: string[] = [];
    const tokenMint = input.tokenMint.trim();
    const poolAddress = input.poolAddress.trim();

    if (tokenMint.length === 0) {
      reasons.push("tokenMint must be non-empty");
    }
    if (poolAddress.length === 0) {
      reasons.push("poolAddress must be non-empty");
    }

    const poolReserveCents = Number.isSafeInteger(input.poolReserveCents)
      ? input.poolReserveCents
      : -1;
    const roundTripImpactBps = Number.isSafeInteger(input.roundTripImpactBps)
      ? input.roundTripImpactBps
      : -1;
    const entryPriceMicroUsd = Number.isSafeInteger(input.entryPriceMicroUsd)
      ? input.entryPriceMicroUsd
      : 0;
    const blockingToken2022Flags = computeBlockingToken2022Flags(input.token2022);

    const signalHash =
      tokenMint.length > 0 && poolAddress.length > 0
        ? computeDeterministicHash({
            tokenMint,
            poolAddress,
            direction: input.direction,
            poolReserveCents,
            roundTripImpactBps,
            entryPriceMicroUsd,
            confirmedAt: input.confirmedAt,
          })
        : 0;

    const candidate: LiquidityGate = {
      poolReserveCents,
      roundTripImpactBps,
      blockingToken2022Flags,
      entryPriceMicroUsd,
      signalHash,
    };

    if (candidate.poolReserveCents < minReserveCents) {
      reasons.push(
        `poolReserveCents ${candidate.poolReserveCents} is below minimum ${minReserveCents}`,
      );
    }
    if (candidate.roundTripImpactBps < 0 || candidate.roundTripImpactBps > maxRoundTripImpactBps) {
      reasons.push(
        `roundTripImpactBps ${candidate.roundTripImpactBps} exceeds cap ${maxRoundTripImpactBps}`,
      );
    }
    if (candidate.blockingToken2022Flags !== 0) {
      reasons.push(`blocking Token-2022/safety flags active (mask=${candidate.blockingToken2022Flags})`);
    }
    if (candidate.entryPriceMicroUsd < 1) {
      reasons.push(`entryPriceMicroUsd ${candidate.entryPriceMicroUsd} must be >= 1`);
    }

    if (reasons.length > 0 || !validLiquidityGate(candidate)) {
      return Effect.fail(new LiquidityGateValidationError({ reasons, candidate }));
    }

    return Effect.succeed(candidate);
  });
}

const DEFAULT_MAX_FORMATIONS = 1024;

interface FormationEntry {
  readonly machine: Machine.Shape;
  readonly receipts: Ref.Ref<ReadonlyArray<ProofWallCommitReceipt>>;
  readonly seenWalletHashes: Ref.Ref<ReadonlySet<number>>;
  readonly seenClusterHashes: Ref.Ref<ReadonlySet<number>>;
  readonly getLatestState: () => SwarmFormation;
}

export interface SwarmFormationStoreShape {
  readonly get: (formationKey: string) => Effect.Effect<SwarmFormation>;
  readonly send: <E extends Event>(
    formationKey: string,
    event: E,
  ) => Effect.Effect<Proven<SwarmFormation, "index", E>, Rejected>;
  readonly receive: (
    formationKey: string,
    raw: unknown,
  ) => Effect.Effect<Proven<SwarmFormation, "index", Event>, NotAnEvent | Rejected>;
  readonly promoteSwarmWithReceipt: (
    formationKey: string,
    gate: LiquidityGate,
    now: number,
  ) => Effect.Effect<PromoteSwarmWithReceiptResult, Rejected>;
  readonly recordWalletArrival: (
    formationKey: string,
    wallet: ValidSmartWallet,
    dir: SwarmDirection,
    arrivalVolumeCents: number,
    tradeTs: number,
    now: number,
  ) => Effect.Effect<WalletArrivalResult, Rejected>;
  readonly rehydrateFormation: (
    formationKey: string,
    rawState: unknown,
    seenWalletHashes: ReadonlyArray<number>,
    seenClusterHashes: ReadonlyArray<number>,
  ) => Effect.Effect<SwarmFormation, NotAState>;
  readonly snapshotFormation: (
    formationKey: string,
  ) => Effect.Effect<FormationSnapshot | null>;
  readonly listFormations: () => Effect.Effect<ReadonlyArray<FormationSnapshot>>;
  readonly lastReceipts: (
    formationKey: string,
  ) => Effect.Effect<ReadonlyArray<ProofWallCommitReceipt>>;
  readonly getProofWall: () => Effect.Effect<ReadonlyArray<ProofWallEntry>>;
}

export class SwarmFormationStore extends Context.Service<
  SwarmFormationStore,
  SwarmFormationStoreShape
>()("@solaswarm/swarm-machine/SwarmFormationStore") {
  static makeLayer(maxFormations: number = DEFAULT_MAX_FORMATIONS): Layer.Layer<SwarmFormationStore> {
    return Layer.effect(
      SwarmFormationStore,
      Effect.gen(function* () {
        const cap = Math.max(1, maxFormations);
        const formations = yield* Ref.make(new Map<string, FormationEntry>());
        const proofWall = yield* Ref.make<ReadonlyArray<ProofWallEntry>>([]);

        const isEvictableState = (state: SwarmFormation): boolean =>
          state.proofWallIndex === 0 &&
          (state.phase === "Quiet" ||
            state.phase === "Watching" ||
            state.phase === "Invalidated");

        const upsertWithBoundedEviction = (formationKey: string, entry: FormationEntry) =>
          Ref.update(formations, (prev) => {
            const next = new Map(prev);
            next.set(formationKey, entry);
            while (next.size > cap) {
              let victim: string | undefined;
              for (const [key, candidate] of next.entries()) {
                if (key === formationKey) continue;
                if (isEvictableState(candidate.getLatestState())) {
                  victim = key;
                  break;
                }
              }
              if (victim === undefined) break;
              next.delete(victim);
            }
            return next;
          });

        const getOrCreate = (formationKey: string) =>
          Effect.gen(function* () {
            const current = yield* Ref.get(formations);
            const existing = current.get(formationKey);
            if (existing !== undefined) {
              return existing;
            }

            let latestState: SwarmFormation = initial;
            const stateRef = yield* Ref.make<SwarmFormation>(initial);
            const receiptsRef = yield* Ref.make<ReadonlyArray<ProofWallCommitReceipt>>([]);
            const seenWalletsRef = yield* Ref.make<ReadonlySet<number>>(new Set());
            const seenClustersRef = yield* Ref.make<ReadonlySet<number>>(new Set());
            const createdMachine = yield* machineOver(
              () => Ref.get(stateRef),
              (next) =>
                Ref.set(stateRef, next).pipe(
                  Effect.tap(() =>
                    Effect.sync(() => {
                      latestState = next;
                    }),
                  ),
                ),
            );
            const entry: FormationEntry = {
              machine: createdMachine,
              receipts: receiptsRef,
              seenWalletHashes: seenWalletsRef,
              seenClusterHashes: seenClustersRef,
              getLatestState: () => latestState,
            };

            yield* upsertWithBoundedEviction(formationKey, entry);

            return entry;
          });

        const syncProofWallOutcome = (formationKey: string, next: SwarmFormation) =>
          Effect.gen(function* () {
            if (next.proofWallIndex <= 0) {
              return;
            }
            yield* Ref.update(proofWall, (entries) =>
              entries.map((row) =>
                row.formationKey === formationKey && row.signalHash === next.signalHash
                  ? {
                      ...row,
                      phase: next.phase,
                      outcomeRecorded: next.outcomeRecorded,
                      outcomeReturnBps: next.outcomeReturnBps,
                    }
                  : row,
              ),
            );
          });

        const sendImpl = <E extends Event>(
          formationKey: string,
          event: E,
        ): Effect.Effect<Proven<SwarmFormation, "index", E>, Rejected> =>
          Effect.gen(function* () {
            const entry = yield* getOrCreate(formationKey);
            yield* Ref.set(entry.receipts, []);
            const next = yield* entry.machine.send(event);
            if (event.type === "openWatch" || event.type === "recordQualifiedEntry") {
              yield* Ref.update(entry.seenWalletHashes, (prev) => {
                const copy = new Set(prev);
                copy.add(event.wallet.walletHash);
                return copy;
              });
              yield* Ref.update(entry.seenClusterHashes, (prev) => {
                const copy = new Set(prev);
                copy.add(event.wallet.funderClusterHash);
                return copy;
              });
            }
            if (event.type === "closeSwarmOutcome" || event.type === "haltSwarm") {
              yield* syncProofWallOutcome(formationKey, next);
            }
            return next;
          });

        const promoteSwarmWithReceiptImpl = (
          formationKey: string,
          gate: LiquidityGate,
          now: number,
        ): Effect.Effect<PromoteSwarmWithReceiptResult, Rejected> =>
          Effect.gen(function* () {
            const entry = yield* getOrCreate(formationKey);
            yield* Ref.set(entry.receipts, []);
            const event: PromoteSwarmEvent = { type: "promoteSwarm", gate, now };
            const state = yield* entry.machine.send(event);
            const receipt = fileReceipt("index", "proof_wall_commit", state);
            yield* Ref.set(entry.receipts, [receipt]);
            yield* Ref.update(proofWall, (prev) => [
              ...prev,
              {
                formationKey,
                proofWallIndex: prev.length + 1,
                direction: state.direction,
                independentClusters: state.independentClusters,
                entryPriceMicroUsd: state.entryPriceMicroUsd,
                confirmedAt: state.confirmedAt,
                signalHash: state.signalHash,
                poolReserveCents: state.poolReserveCents,
                roundTripImpactBps: state.roundTripImpactBps,
                phase: state.phase,
                outcomeRecorded: state.outcomeRecorded,
                outcomeReturnBps: state.outcomeReturnBps,
              },
            ]);
            return { state, receipt };
          });

        const recordWalletArrivalImpl = (
          formationKey: string,
          wallet: ValidSmartWallet,
          dir: SwarmDirection,
          arrivalVolumeCents: number,
          tradeTs: number,
          now: number,
        ): Effect.Effect<WalletArrivalResult, Rejected> =>
          Effect.gen(function* () {
            const entry = yield* getOrCreate(formationKey);
            const current = yield* entry.machine.get();
            if (
              !Number.isSafeInteger(arrivalVolumeCents) ||
              arrivalVolumeCents < minArrivalVolumeCents
            ) {
              const rejectedEvent: Event =
                current.phase === "Quiet"
                  ? {
                      type: "openWatch",
                      wallet,
                      dir,
                      arrivalVolumeCents,
                      tradeTs,
                      now,
                    }
                  : {
                      type: "recordQualifiedEntry",
                      wallet,
                      arrivalVolumeCents,
                      tradeTs,
                      now,
                    };
              return yield* Effect.fail(new Rejected({ event: rejectedEvent, state: current }));
            }
            if (current.phase === "Quiet") {
              const opened = yield* sendImpl(formationKey, {
                type: "openWatch",
                wallet,
                dir,
                arrivalVolumeCents,
                tradeTs,
                now,
              });
              return { kind: "opened" as const, state: opened };
            }
            if (current.direction !== dir) {
              return { kind: "direction_mismatch" as const, state: current };
            }
            const seenWallets = yield* Ref.get(entry.seenWalletHashes);
            if (seenWallets.has(wallet.walletHash)) {
              return { kind: "duplicate_wallet_noop" as const, state: current };
            }
            const seenClusters = yield* Ref.get(entry.seenClusterHashes);
            if (seenClusters.has(wallet.funderClusterHash)) {
              const flagged = yield* sendImpl(formationKey, {
                type: "flagSybilCluster",
                now,
              });
              return { kind: "sybil_flagged" as const, state: flagged };
            }
            if (current.phase === "Watching" && current.independentClusters >= minClusters) {
              return { kind: "quorum_already_reached" as const, state: current };
            }
            const qualified = yield* sendImpl(formationKey, {
              type: "recordQualifiedEntry",
              wallet,
              arrivalVolumeCents,
              tradeTs,
              now,
            });
            return { kind: "qualified" as const, state: qualified };
          });

        const rehydrateFormationImpl = (
          formationKey: string,
          rawState: unknown,
          seenWalletHashes: ReadonlyArray<number>,
          seenClusterHashes: ReadonlyArray<number>,
        ): Effect.Effect<SwarmFormation, NotAState> =>
          Effect.gen(function* () {
            const decoded = yield* decodeState(rawState);
            const walletSet = new Set<number>();
            for (const h of seenWalletHashes) {
              if (Number.isSafeInteger(h) && h >= 1 && h <= maxHash) {
                walletSet.add(h);
              }
            }
            if (decoded.wallet1Hash >= 1) walletSet.add(decoded.wallet1Hash);
            if (decoded.wallet2Hash >= 1) walletSet.add(decoded.wallet2Hash);
            if (decoded.lastWalletHash >= 1) walletSet.add(decoded.lastWalletHash);

            const clusterSet = new Set<number>();
            for (const h of seenClusterHashes) {
              if (Number.isSafeInteger(h) && h >= 1 && h <= maxHash) {
                clusterSet.add(h);
              }
            }
            if (decoded.cluster1Hash >= 1) clusterSet.add(decoded.cluster1Hash);
            if (decoded.cluster2Hash >= 1) clusterSet.add(decoded.cluster2Hash);
            if (decoded.lastClusterHash >= 1) clusterSet.add(decoded.lastClusterHash);

            let latestState: SwarmFormation = decoded;
            const stateRef = yield* Ref.make<SwarmFormation>(decoded);
            const receiptsRef = yield* Ref.make<ReadonlyArray<ProofWallCommitReceipt>>([]);
            const seenWalletsRef = yield* Ref.make<ReadonlySet<number>>(walletSet);
            const seenClustersRef = yield* Ref.make<ReadonlySet<number>>(clusterSet);
            const createdMachine = yield* machineOver(
              () => Ref.get(stateRef),
              (next) =>
                Ref.set(stateRef, next).pipe(
                  Effect.tap(() =>
                    Effect.sync(() => {
                      latestState = next;
                    }),
                  ),
                ),
            );
            const entry: FormationEntry = {
              machine: createdMachine,
              receipts: receiptsRef,
              seenWalletHashes: seenWalletsRef,
              seenClusterHashes: seenClustersRef,
              getLatestState: () => latestState,
            };

            yield* upsertWithBoundedEviction(formationKey, entry);

            if (decoded.proofWallIndex > 0) {
              yield* Ref.update(proofWall, (prev) => {
                const exists = prev.some(
                  (row) => row.formationKey === formationKey && row.signalHash === decoded.signalHash,
                );
                if (exists) {
                  return prev.map((row) =>
                    row.formationKey === formationKey && row.signalHash === decoded.signalHash
                      ? {
                          ...row,
                          phase: decoded.phase,
                          outcomeRecorded: decoded.outcomeRecorded,
                          outcomeReturnBps: decoded.outcomeReturnBps,
                        }
                      : row,
                  );
                }
                return [
                  ...prev,
                  {
                    formationKey,
                    proofWallIndex: prev.length + 1,
                    direction: decoded.direction,
                    independentClusters: decoded.independentClusters,
                    entryPriceMicroUsd: decoded.entryPriceMicroUsd,
                    confirmedAt: decoded.confirmedAt,
                    signalHash: decoded.signalHash,
                    poolReserveCents: decoded.poolReserveCents,
                    roundTripImpactBps: decoded.roundTripImpactBps,
                    phase: decoded.phase,
                    outcomeRecorded: decoded.outcomeRecorded,
                    outcomeReturnBps: decoded.outcomeReturnBps,
                  },
                ];
              });
            }

            return decoded;
          });

        const buildSnapshot = (
          formationKey: string,
          entry: FormationEntry,
        ): Effect.Effect<FormationSnapshot> =>
          Effect.gen(function* () {
            const state = yield* entry.machine.get();
            const seenWallets = yield* Ref.get(entry.seenWalletHashes);
            const seenClusters = yield* Ref.get(entry.seenClusterHashes);
            return {
              formationKey,
              state,
              seenWalletHashes: [...seenWallets],
              seenClusterHashes: [...seenClusters],
            };
          });

        const snapshotFormationImpl = (
          formationKey: string,
        ): Effect.Effect<FormationSnapshot | null> =>
          Effect.gen(function* () {
            const current = yield* Ref.get(formations);
            const entry = current.get(formationKey);
            if (entry === undefined) {
              return null;
            }
            return yield* buildSnapshot(formationKey, entry);
          });

        const listFormationsImpl = (): Effect.Effect<ReadonlyArray<FormationSnapshot>> =>
          Effect.gen(function* () {
            const current = yield* Ref.get(formations);
            const snapshots: FormationSnapshot[] = [];
            for (const [key, entry] of current.entries()) {
              snapshots.push(yield* buildSnapshot(key, entry));
            }
            return snapshots;
          });

        return SwarmFormationStore.of({
          get: (formationKey) =>
            Effect.flatMap(getOrCreate(formationKey), (entry) => entry.machine.get()),

          send: sendImpl,

          receive: (formationKey, raw) =>
            Effect.gen(function* () {
              const entry = yield* getOrCreate(formationKey);
              yield* Ref.set(entry.receipts, []);
              const event = yield* decodeEvent(raw);
              if (event.type === "promoteSwarm") {
                const { state } = yield* promoteSwarmWithReceiptImpl(
                  formationKey,
                  event.gate,
                  event.now,
                );
                return state;
              }
              return yield* sendImpl(formationKey, event);
            }),

          promoteSwarmWithReceipt: promoteSwarmWithReceiptImpl,

          recordWalletArrival: recordWalletArrivalImpl,

          rehydrateFormation: rehydrateFormationImpl,

          snapshotFormation: snapshotFormationImpl,

          listFormations: listFormationsImpl,

          lastReceipts: (formationKey) =>
            Effect.flatMap(getOrCreate(formationKey), (entry) => Ref.get(entry.receipts)),

          getProofWall: () => Ref.get(proofWall),
        });
      }),
    );
  }

  static readonly layer: Layer.Layer<SwarmFormationStore> =
    SwarmFormationStore.makeLayer(DEFAULT_MAX_FORMATIONS);
}

export {
  COHORT_WINDOW_SECONDS,
  CohortIntelNotAnEvent,
  CohortIntelNotAState,
  CohortIntelRejected,
  CohortIntelStore,
  computeFreshnessStatus,
  isWithinRecencyWindow,
  maxVolumeCents,
  minVolumeCents,
  validFlow,
  validWindowSec,
  window24hSec,
  window30dSec,
  window7dSec,
  windowAllSec,
  type CohortFlowEvent,
  type CohortIntelEvent,
  type CohortIntelState,
  type CohortIntelStoreShape,
  type CohortWindowKey,
  type FreshnessStatus,
  type ValidWindowSec,
} from "./cohort-intel.ts";

export {
  canExecuteVerdict,
  copyGuardExecApply,
  copyGuardExecEnabled,
  copyGuardExecInitial,
  copyGuardExecInv,
  CopyGuardExecNotAnEvent,
  CopyGuardExecNotAState,
  CopyGuardExecRejected,
  copyGuardExecStep,
  CopyGuardExecStore,
  decodeCopyGuardExecEvent,
  decodeCopyGuardExecState,
  isValidCopyGuardFee,
  maxPlatformFeeBps,
  maxRoundTripBps,
  maxTransferFeeBps,
  validPlatformFee,
  type CopyGuardExecEvent,
  type CopyGuardExecState,
  type CopyGuardExecStoreShape,
  type ExecVerdict,
  type SettlementAsset,
  type TradeSide,
} from "./copyguard-exec.ts";

export {
  bpsDivisor,
  computeNetReturnBps,
  decodePitCrucibleEvent,
  decodePitCrucibleState,
  h15mMaxLag,
  h15mMinLag,
  h24hMaxLag,
  h24hMinLag,
  h4hMaxLag,
  h4hMinLag,
  maxExitUsdcRaw,
  notionalUsdcRaw,
  pitCrucibleApply,
  pitCrucibleEnabled,
  pitCrucibleInitial,
  pitCrucibleInv,
  PitCrucibleNotAnEvent,
  PitCrucibleNotAState,
  PitCrucibleRejected,
  pitCrucibleStep,
  PitCrucibleStore,
  validHorizonResolution,
  type CrucibleCohort,
  type CruciblePhase,
  type HorizonStatus,
  type PitCrucibleEvent,
  type PitCrucibleState,
  type PitCrucibleStoreShape,
} from "./pit-crucible.ts";
