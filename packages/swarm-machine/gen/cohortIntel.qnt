module cohortIntel { // # SolaSwarm Cohort Positioning & Snapshot Freshness Machine

// SolaSwarm tracks Solana smart-money cohort positioning and snapshot freshness
// behind four formal guarantees: **Monotonic Snapshot & Client Sync Freshness**
// that transitions cleanly across `Current`, `Behind`, and `Overdue` as snapshots
// advance and clients acknowledge syncs, **Validated Entry Recency Windows**
// restricting aggregation to `24h` (`86400`s), `7d` (`604800`s), `30d`
// (`2592000`s), or `all` (`0`s) while resetting flow counters on window change,
// **Strict Cohort Isolation** ensuring proven smart-wallet flows never mutate
// bot/automated counters and bot/automated flows never mutate proven counters,
// and **Bounded Positive Flow Accounting** keeping all volume and count counters
// non-negative with bounded per-event USD-cent volumes. All timestamps and
// windows are whole epoch/duration seconds and all volumes are whole USD cents.

// ## Domain

// ### Freshness status, flow event, and cohort state records

// A cohort monitor tracks snapshot freshness (`Current`, `Behind`, or `Overdue`),
// snapshot generation and schedule timestamps (`stateUpdatedAt`,
// `nextStateUpdateAt`), the last snapshot timestamp acknowledged by the client
// (`clientSyncedAt`), the active entry recency window (`windowSec`), the
// monotonic logical clock (`clock`), and separate cumulative buy/sell volume and
// event counters for proven smart-money wallets versus automated/bot cohorts.

// ```quint
type FreshnessStatus =
  | Current
  | Behind
  | Overdue

type CohortFlowEvent = {
  isProven: bool,
  isBuy: bool,
  volumeCents: int,
  tradeTs: int,
}

type CohortIntelState = {
  freshness: FreshnessStatus,
  stateUpdatedAt: int,
  nextStateUpdateAt: int,
  clientSyncedAt: int,
  windowSec: int,
  clock: int,
  provenBuyCents: int,
  provenSellCents: int,
  provenFlowCount: int,
  botBuyCents: int,
  botSellCents: int,
  botFlowCount: int,
}
// ```

// ### Entry recency window constants and flow volume bounds

// Allowed entry recency windows are 24 hours (`86400`s), 7 days (`604800`s), 30
// days (`2592000`s), and all-time (`0`s). Each recorded cohort flow event must
// carry between `$0.01` (`1` cent) and `$1,000,000,000.00` (`100000000000` cents)
// of volume.

// ```quint
pure val window24hSec = 86400
pure val window7dSec = 604800
pure val window30dSec = 2592000
pure val windowAllSec = 0
pure val minVolumeCents = 1
pure val maxVolumeCents = 100000000000
// ```

// ### Window and cohort flow validation predicates

// `validWindowSec` accepts only the four discrete entry recency windows (`86400`,
// `604800`, `2592000`, or `0`). `validFlow` checks that an incoming cohort flow
// event has volume within `minVolumeCents..maxVolumeCents`, a non-negative trade
// timestamp not in the future relative to `now`, and an age `now - f.tradeTs`
// within `w` whenever `w` is not `windowAllSec`.

// ```quint
pure def validWindowSec(w: int): bool =
  w == window24hSec or
  w == window7dSec or
  w == window30dSec or
  w == windowAllSec

pure def validFlow(f: CohortFlowEvent, w: int, now: int): bool =
  f.volumeCents >= minVolumeCents and
  f.volumeCents <= maxVolumeCents and
  f.tradeTs >= 0 and
  f.tradeTs <= now and
  (w == windowAllSec or now - f.tradeTs <= w)
// ```

// ### Inductive safety invariants

// Every reachable state maintains `nextStateUpdateAt >= stateUpdatedAt`,
// non-negative `clientSyncedAt <= stateUpdatedAt` (which also keeps
// `stateUpdatedAt >= 0`), `clock >= stateUpdatedAt`, a valid entry recency
// window, non-`Current` freshness whenever the client is behind the latest
// snapshot, and `clock > nextStateUpdateAt` whenever freshness is `Overdue`. All
// six cohort flow counters remain non-negative, and zero flow count for a cohort
// implies zero buy and sell volume for that cohort.

// ```quint
pure def alwaysClockAndFreshnessConsistent(s: CohortIntelState): bool =
  s.nextStateUpdateAt >= s.stateUpdatedAt and
  s.clientSyncedAt >= 0 and
  s.clientSyncedAt <= s.stateUpdatedAt and
  s.clock >= s.stateUpdatedAt and
  validWindowSec(s.windowSec) and
  (s.clientSyncedAt < s.stateUpdatedAt implies s.freshness != Current) and
  (s.freshness == Overdue implies s.clock > s.nextStateUpdateAt)

pure def alwaysFlowCountersNonNegative(s: CohortIntelState): bool =
  s.provenBuyCents >= 0 and
  s.provenSellCents >= 0 and
  s.provenFlowCount >= 0 and
  s.botBuyCents >= 0 and
  s.botSellCents >= 0 and
  s.botFlowCount >= 0 and
  (s.provenFlowCount == 0 implies (s.provenBuyCents == 0 and s.provenSellCents == 0)) and
  (s.botFlowCount == 0 implies (s.botBuyCents == 0 and s.botSellCents == 0))
// ```

// ### Cohort isolation and monotonic snapshot clock step laws

// Recording a proven cohort flow leaves all bot counters unchanged, recording a
// bot cohort flow leaves all proven counters unchanged, and every recorded flow
// adds a bounded positive volume delta within `minVolumeCents..maxVolumeCents`.
// Across every transition, `stateUpdatedAt`, `clock`, and `clientSyncedAt` are
// monotonically non-decreasing.

// ```quint
pure def stepCohortIsolation(
  before: CohortIntelState,
  via: str,
  after: CohortIntelState,
): bool =
  ((via == "recordCohortFlow" and after.provenFlowCount > before.provenFlowCount) implies (
    after.botBuyCents == before.botBuyCents and
    after.botSellCents == before.botSellCents and
    after.botFlowCount == before.botFlowCount
  )) and
  ((via == "recordCohortFlow" and after.botFlowCount > before.botFlowCount) implies (
    after.provenBuyCents == before.provenBuyCents and
    after.provenSellCents == before.provenSellCents and
    after.provenFlowCount == before.provenFlowCount
  )) and
  (via == "recordCohortFlow" implies (
    (after.provenBuyCents - before.provenBuyCents) +
    (after.provenSellCents - before.provenSellCents) +
    (after.botBuyCents - before.botBuyCents) +
    (after.botSellCents - before.botSellCents) >= minVolumeCents and
    (after.provenBuyCents - before.provenBuyCents) +
    (after.provenSellCents - before.provenSellCents) +
    (after.botBuyCents - before.botBuyCents) +
    (after.botSellCents - before.botSellCents) <= maxVolumeCents
  ))

pure def stepSnapshotClockMonotonic(
  before: CohortIntelState,
  after: CohortIntelState,
): bool =
  after.stateUpdatedAt >= before.stateUpdatedAt and
  after.clock >= before.clock and
  after.clientSyncedAt >= before.clientSyncedAt
// ```

// ## Story: Monotonic Snapshot Advancement, Client Sync, and Overdue Freshness

// > As a dashboard operator monitoring Solana cohort snapshots, I want snapshot
// > timestamps and client sync acknowledgements to advance monotonically and
// > surface `Behind` or `Overdue` freshness states whenever the client lags or a
// > scheduled refresh deadline passes.

// ### Cohort intelligence starts Current at epoch zero in the 24h window

// ```quint
pure val initial: CohortIntelState = {
  freshness: Current,
  stateUpdatedAt: 0,
  nextStateUpdateAt: 0,
  clientSyncedAt: 0,
  windowSec: window24hSec,
  clock: 0,
  provenBuyCents: 0,
  provenSellCents: 0,
  provenFlowCount: 0,
  botBuyCents: 0,
  botSellCents: 0,
  botFlowCount: 0,
}
// ```

// ### Advancing a snapshot moves stateUpdatedAt and clock forward and marks Behind when client lags

// ```quint
pure def canAdvanceSnapshot(
  s: CohortIntelState,
  newStateAt: int,
  newNextAt: int,
): bool =
  newNextAt >= newStateAt and
  newStateAt >= s.clock

pure def advanceSnapshot(
  s: CohortIntelState,
  newStateAt: int,
  newNextAt: int,
): CohortIntelState = {
  ...s,
  stateUpdatedAt: newStateAt,
  nextStateUpdateAt: newNextAt,
  clock: newStateAt,
  freshness: if (s.clientSyncedAt < newStateAt) Behind else Current,
}
// ```

// ### Acknowledging client sync catches up to stateUpdatedAt and sets Current or Overdue

// ```quint
pure def canAckClientSync(s: CohortIntelState, syncedAt: int): bool =
  syncedAt == s.stateUpdatedAt

pure def ackClientSync(s: CohortIntelState, syncedAt: int): CohortIntelState = {
  ...s,
  clientSyncedAt: syncedAt,
  freshness: if (s.clock > s.nextStateUpdateAt) Overdue else Current,
}
// ```

// ### Marking overdue requires the logical clock to move past nextStateUpdateAt

// ```quint
pure def canMarkOverdue(s: CohortIntelState, now: int): bool =
  now > s.nextStateUpdateAt and
  now >= s.clock

pure def markOverdue(s: CohortIntelState, now: int): CohortIntelState = {
  ...s,
  clock: now,
  freshness: Overdue,
}
// ```

// ### Behind and Overdue freshness states are both reachable

// ```quint
pure def sometimesBehind(s: CohortIntelState): bool =
  s.freshness == Behind and s.clientSyncedAt < s.stateUpdatedAt

pure def sometimesOverdue(s: CohortIntelState): bool =
  s.freshness == Overdue and s.clock > s.nextStateUpdateAt
// ```

// ## Story: Entry Recency Window Filtering and Isolated Cohort Flow Accounting

// > As a smart-money analyst comparing proven wallets against bot flow, I want to
// > switch between validated entry recency windows with clean counter resets and
// > accumulate proven and automated flows in completely isolated buckets.

// ### Switching the entry recency window requires a valid window and resets all six flow counters

// ```quint
pure def canSetRecencyWindow(s: CohortIntelState, w: int): bool =
  validWindowSec(w)

pure def setRecencyWindow(s: CohortIntelState, w: int): CohortIntelState = {
  ...s,
  windowSec: w,
  provenBuyCents: 0,
  provenSellCents: 0,
  provenFlowCount: 0,
  botBuyCents: 0,
  botSellCents: 0,
  botFlowCount: 0,
}
// ```

// ### Recording a cohort flow enforces monotonic clock, valid flow bounds, and strict cohort isolation

// ```quint
pure def canRecordCohortFlow(
  s: CohortIntelState,
  flow: CohortFlowEvent,
  now: int,
): bool =
  now >= s.clock and
  validFlow(flow, s.windowSec, now)

pure def recordCohortFlow(
  s: CohortIntelState,
  flow: CohortFlowEvent,
  now: int,
): CohortIntelState = {
  ...s,
  clock: now,
  provenBuyCents: if (flow.isProven and flow.isBuy) s.provenBuyCents + flow.volumeCents else s.provenBuyCents,
  provenSellCents: if (flow.isProven and not(flow.isBuy)) s.provenSellCents + flow.volumeCents else s.provenSellCents,
  provenFlowCount: if (flow.isProven) s.provenFlowCount + 1 else s.provenFlowCount,
  botBuyCents: if (not(flow.isProven) and flow.isBuy) s.botBuyCents + flow.volumeCents else s.botBuyCents,
  botSellCents: if (not(flow.isProven) and not(flow.isBuy)) s.botSellCents + flow.volumeCents else s.botSellCents,
  botFlowCount: if (not(flow.isProven)) s.botFlowCount + 1 else s.botFlowCount,
}
// ```

// ### Proven flows, bot flows, and all-time recency window aggregation are reachable

// ```quint
pure def sometimesProvenFlow(s: CohortIntelState): bool =
  s.provenFlowCount >= 1 and (s.provenBuyCents > 0 or s.provenSellCents > 0)

pure def sometimesBotFlow(s: CohortIntelState): bool =
  s.botFlowCount >= 1 and (s.botBuyCents > 0 or s.botSellCents > 0)

pure def sometimesAllTimeWindow(s: CohortIntelState): bool =
  s.windowSec == windowAllSec and s.provenFlowCount >= 1
// ```

// ## Domain: Simulation Bounds and Witnesses

// ### Simulator parameter domains and deterministic reachability witnesses

// Simulation domains live only in `<param>Values` and deterministic
// `eval_witness_*` paths, including valid and invalid timestamps, windows, and
// cohort flow events so every guard branch is exercised without adding artificial
// caps to production guards.

// ```quint
pure val provenBuyRecent: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 250000,
  tradeTs: 99900,
}

pure val provenSellRecent: CohortFlowEvent = {
  isProven: true,
  isBuy: false,
  volumeCents: 150000,
  tradeTs: 99950,
}

pure val botBuyRecent: CohortFlowEvent = {
  isProven: false,
  isBuy: true,
  volumeCents: 80000,
  tradeTs: 99920,
}

pure val botSellRecent: CohortFlowEvent = {
  isProven: false,
  isBuy: false,
  volumeCents: 60000,
  tradeTs: 99960,
}

pure val provenBuyStale5d: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 500000,
  tradeTs: 268000,
}

pure val provenBuyAncient: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 300000,
  tradeTs: 100,
}

pure val futureTradeFlow: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 100000,
  tradeTs: 9999999,
}

pure val negativeTsFlow: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 100000,
  tradeTs: -10,
}

pure val zeroVolumeFlow: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 0,
  tradeTs: 100,
}

pure val negativeVolumeFlow: CohortFlowEvent = {
  isProven: false,
  isBuy: true,
  volumeCents: -500,
  tradeTs: 100,
}

pure val hugeVolumeFlow: CohortFlowEvent = {
  isProven: true,
  isBuy: true,
  volumeCents: 100000000001,
  tradeTs: 100,
}

pure val newStateAtValues = Set(-1, 0, 100, 1000, 100000, 700000)
pure val newNextAtValues = Set(-1, 0, 50, 400, 1300, 100300, 700300)
pure val syncedAtValues = Set(-1, 0, 50, 100, 1000, 100000, 700000)
pure val nowValues = Set(-1, 0, 100, 500, 1000, 100000, 500000, 700000, 700500)
pure val wValues = Set(-1, 3600, windowAllSec, window24hSec, window7dSec, window30dSec)
pure val flowValues = Set(
  provenBuyRecent,
  provenSellRecent,
  botBuyRecent,
  botSellRecent,
  provenBuyStale5d,
  provenBuyAncient,
  futureTradeFlow,
  negativeTsFlow,
  zeroVolumeFlow,
  negativeVolumeFlow,
  hugeVolumeFlow,
)

pure val eval_witness_sometimesBehind = (
  ("advanceSnapshot", 100, 400),
  ("advanceSnapshot", 1000, 1300),
)

pure val eval_witness_sometimesOverdue = (
  ("advanceSnapshot", 1000, 1300),
  ("ackClientSync", 1000),
  ("markOverdue", 100000),
)

pure val eval_witness_sometimesProvenFlow = (
  ("advanceSnapshot", 100000, 100300),
  ("ackClientSync", 100000),
  ("recordCohortFlow", provenBuyRecent, 100000),
)

pure val eval_witness_sometimesBotFlow = (
  ("advanceSnapshot", 100000, 100300),
  ("ackClientSync", 100000),
  ("recordCohortFlow", botBuyRecent, 100000),
)

pure val eval_witness_sometimesAllTimeWindow = (
  ("setRecencyWindow", windowAllSec),
  ("recordCohortFlow", provenBuyAncient, 700000),
)
// ```

}
