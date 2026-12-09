import type {
  ApiEpistemicVerdict,
  CohortMatrixResponse,
  CohortWindowKey,
  CopyGuardAuditRequest,
  CopyGuardAuditResponse,
  CopyGuardSimulateRequest,
  CopyGuardSimulateResponse,
  DiagnosticResponse,
  FeedResponse,
  HealthResponse,
  HeatmapResponse,
  IntelligenceStateResponse,
  LeaderboardResponse,
  OverviewResponse,
  PitCrucibleResponse,
  PortfolioResponse,
  ProofWallResponse,
  RwasResponse,
  SearchResponse,
  SwarmsResponse,
  TapeResponse,
  TokenDetailResponse,
  TokenOhlcvResponse,
  TokenOhlcvTimeframe,
  WalletProfileResponse,
} from "./types";

const PRODUCTION_API_BASE_URL = "https://solaswarm-api.minhvh-coding.workers.dev";
const LOCAL_API_BASE_URL = "http://127.0.0.1:8787";
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (
    typeof window !== "undefined" &&
    !LOCAL_HOSTNAMES.has(window.location.hostname)
  ) {
    return PRODUCTION_API_BASE_URL;
  }
  return LOCAL_API_BASE_URL;
}

export const API_BASE_URL = getApiBaseUrl();

export function getStreamWsUrl(opts?: {
  readonly mint?: string | null;
  readonly poolAddress?: string | null;
}): string {
  const base = getApiBaseUrl();
  const wsBase = base.startsWith("https://")
    ? `wss://${base.slice("https://".length)}`
    : base.startsWith("http://")
      ? `ws://${base.slice("http://".length)}`
      : base;
  const params = new URLSearchParams();
  if (opts?.mint && opts.mint.trim().length > 0) {
    params.set("mint", opts.mint.trim());
  }
  if (opts?.poolAddress && opts.poolAddress.trim().length > 0) {
    params.set("pool", opts.poolAddress.trim());
  }
  const qs = params.toString();
  return `${wsBase}/v1/stream/trades${qs ? `?${qs}` : ""}`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `API request failed with HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as {
        message?: unknown;
        error?: unknown;
      };
      if (typeof payload.message === "string" && payload.message.trim().length > 0) {
        message = payload.message.trim();
      } else if (typeof payload.error === "string" && payload.error.trim().length > 0) {
        message = payload.error.trim();
      }
    } catch {
      // Retain HTTP status fallback if error body is non-JSON.
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// API Fetchers
// ---------------------------------------------------------------------------

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/v1/health", { method: "GET" });
}

export function fetchIntelligenceState(): Promise<IntelligenceStateResponse> {
  return requestJson<IntelligenceStateResponse>("/v1/state", { method: "GET" });
}

export function fetchCohortMatrix(
  window: CohortWindowKey = "24h",
): Promise<CohortMatrixResponse> {
  const params = new URLSearchParams({ window });
  return requestJson<CohortMatrixResponse>(`/v1/intel/matrix?${params.toString()}`, {
    method: "GET",
  });
}

export function fetchOverview(): Promise<OverviewResponse> {
  return requestJson<OverviewResponse>("/v1/overview", { method: "GET" });
}

export function fetchLeaderboard(opts?: {
  tier?: string;
  verdict?: ApiEpistemicVerdict | "ALL";
  sort?: string;
  includeRejected?: boolean;
}): Promise<LeaderboardResponse> {
  const params = new URLSearchParams();
  if (opts?.tier) params.set("tier", opts.tier);
  if (opts?.verdict && opts.verdict !== "ALL") params.set("verdict", opts.verdict);
  if (opts?.sort) params.set("sort", opts.sort);
  if (opts?.includeRejected !== undefined) {
    params.set("includeRejected", opts.includeRejected ? "true" : "false");
  }
  const qs = params.toString();
  return requestJson<LeaderboardResponse>(
    qs ? `/v1/leaderboard?${qs}` : "/v1/leaderboard",
    { method: "GET" },
  );
}

export function fetchResearchCrucible(): Promise<PitCrucibleResponse> {
  return requestJson<PitCrucibleResponse>("/v1/research/crucible", { method: "GET" });
}

export function fetchSwarms(): Promise<SwarmsResponse> {
  return requestJson<SwarmsResponse>("/v1/swarms", { method: "GET" });
}

export function fetchProofWall(): Promise<ProofWallResponse> {
  return requestJson<ProofWallResponse>("/v1/proof-wall", { method: "GET" });
}

export function fetchTape(opts?: {
  limit?: number;
  kind?: "buy" | "sell";
}): Promise<TapeResponse> {
  const params = new URLSearchParams();
  if (opts?.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts?.kind) params.set("kind", opts.kind);
  const qs = params.toString();
  return requestJson<TapeResponse>(qs ? `/v1/tape?${qs}` : "/v1/tape", {
    method: "GET",
  });
}

export function fetchRwas(): Promise<RwasResponse> {
  return requestJson<RwasResponse>("/v1/rwas", { method: "GET" });
}

export function fetchHeatmap(): Promise<HeatmapResponse> {
  return requestJson<HeatmapResponse>("/v1/heatmap", { method: "GET" });
}

export function fetchFeed(): Promise<FeedResponse> {
  return requestJson<FeedResponse>("/v1/feed", { method: "GET" });
}

export function fetchSearch(
  query: string,
  opts?: { readonly limit?: number; readonly signal?: AbortSignal },
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query.trim() });
  if (opts?.limit !== undefined) {
    params.set("limit", String(opts.limit));
  }
  return requestJson<SearchResponse>(`/v1/search?${params.toString()}`, {
    method: "GET",
    ...(opts?.signal ? { signal: opts.signal } : {}),
  });
}

export function fetchTokenDetail(mint: string): Promise<TokenDetailResponse> {
  return requestJson<TokenDetailResponse>(
    `/v1/token/${encodeURIComponent(mint.trim())}`,
    { method: "GET" },
  );
}

export function fetchTokenOhlcv(
  mint: string,
  tf: TokenOhlcvTimeframe,
  poolAddress?: string | null,
  signal?: AbortSignal,
): Promise<TokenOhlcvResponse> {
  const params = new URLSearchParams({ tf });
  if (poolAddress && poolAddress.trim().length > 0) {
    params.set("pool", poolAddress.trim());
  }
  return requestJson<TokenOhlcvResponse>(
    `/v1/token/${encodeURIComponent(mint.trim())}/ohlcv?${params.toString()}`,
    {
      method: "GET",
      ...(signal ? { signal } : {}),
    },
  );
}

export function fetchWalletProfile(address: string): Promise<WalletProfileResponse> {
  return requestJson<WalletProfileResponse>(
    `/v1/wallet/${encodeURIComponent(address.trim())}`,
    { method: "GET" },
  );
}

export function fetchDiagnostic(address: string): Promise<DiagnosticResponse> {
  return requestJson<DiagnosticResponse>(
    `/v1/diagnose/${encodeURIComponent(address.trim())}`,
    { method: "GET" },
  );
}

export function fetchPortfolio(address: string): Promise<PortfolioResponse> {
  return requestJson<PortfolioResponse>(
    `/v1/portfolio/${encodeURIComponent(address.trim())}`,
    { method: "GET" },
  );
}

export function fetchCopyGuardSchema(): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>("/v1/copyguard/schema", {
    method: "GET",
  });
}

export function postCopyGuardSimulate(
  req: CopyGuardSimulateRequest,
): Promise<CopyGuardSimulateResponse> {
  const payload: CopyGuardSimulateRequest = {
    tokenMint: req.tokenMint,
    amountUsd: req.amountUsd,
    ...(req.side ? { side: req.side } : {}),
    ...(req.inputMint ? { inputMint: req.inputMint } : {}),
    ...(req.tokenAmountRaw ? { tokenAmountRaw: req.tokenAmountRaw } : {}),
    ...(req.userPublicKey ? { userPublicKey: req.userPublicKey } : {}),
    ...(req.slippageBps !== undefined ? { slippageBps: req.slippageBps } : {}),
  };
  return requestJson<CopyGuardSimulateResponse>("/v1/copyguard/simulate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function postCopyGuardAudit(
  req: CopyGuardAuditRequest,
): Promise<CopyGuardAuditResponse> {
  const payload: CopyGuardAuditRequest = {
    tokenMint: req.tokenMint,
    ...(req.tradeSizeUsd !== undefined ? { tradeSizeUsd: req.tradeSizeUsd } : {}),
    ...(req.inputMint ? { inputMint: req.inputMint } : {}),
    ...(req.slippageBps !== undefined ? { slippageBps: req.slippageBps } : {}),
  };
  return requestJson<CopyGuardAuditResponse>("/v1/copyguard/audit", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Formatting & Explorer Helpers
// ---------------------------------------------------------------------------

export function formatUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  const abs = Math.abs(val);
  if (abs > 0 && abs < 0.01) {
    return `${val < 0 ? "-" : ""}$${abs.toPrecision(4)}`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: abs >= 1000 ? 0 : 2,
    maximumFractionDigits: abs >= 1000 ? 0 : abs >= 1 ? 2 : 4,
  }).format(val);
}

export function formatCompactUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  return formatUsd(val);
}

export function formatSignedUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  const abs = Math.abs(val);
  const prefix = val > 0 ? "+" : val < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${prefix}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 10_000) {
    return `${prefix}$${(abs / 1_000).toFixed(1)}K`;
  }
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: abs >= 100 ? 0 : 2,
    maximumFractionDigits: abs >= 100 ? 0 : 2,
  }).format(abs);
  return `${prefix}${formatted}`;
}

export function formatPct(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(1)}%`;
}

export function formatBps(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  const rounded = Math.round(val);
  const prefix = signed && rounded > 0 ? "+" : "";
  return `${prefix}${rounded.toLocaleString("en-US")} bps`;
}

export function formatMultiplier(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  return `${Number(val.toFixed(4))}x`;
}

export function formatProfitFactor(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  return `${val.toFixed(2)}x`;
}

export function formatTradesPerDay(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  return `${val.toFixed(1)}/d`;
}

export function formatBpsAsPct(bps: number | null | undefined, signed = false): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) {
    return "—";
  }
  const pct = bps / 100;
  const prefix = signed && pct > 0 ? "+" : "";
  return `${prefix}${pct.toFixed(1)}%`;
}

export function sanitizeReasonText(text: string): string {
  return text.replace(/(\d+\.\d{4})\d+(x\b)/g, "$1$2");
}

export function shortAddress(addr: string, head = 4, tail = 4): string {
  if (!addr) {
    return "—";
  }
  if (addr.length <= head + tail + 3) {
    return addr;
  }
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function formatDurationSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) {
    return "—";
  }
  if (sec < 60) {
    return `${Math.round(sec)}s`;
  }
  if (sec < 3600) {
    return `${Math.round(sec / 60)}m`;
  }
  if (sec < 86_400) {
    return `${(sec / 3600).toFixed(1)}h`;
  }
  return `${(sec / 86_400).toFixed(1)}d`;
}

export function formatRelativeTime(
  isoOrEpoch: string | number | null | undefined,
): string {
  if (isoOrEpoch === null || isoOrEpoch === undefined) {
    return "—";
  }
  let ms: number;
  if (typeof isoOrEpoch === "number") {
    if (!Number.isFinite(isoOrEpoch) || isoOrEpoch <= 0) {
      return "—";
    }
    ms = isoOrEpoch < 1_000_000_000_000 ? isoOrEpoch * 1000 : isoOrEpoch;
  } else {
    const asNum = Number(isoOrEpoch);
    if (Number.isFinite(asNum) && asNum > 0) {
      ms = asNum < 1_000_000_000_000 ? asNum * 1000 : asNum;
    } else {
      ms = Date.parse(isoOrEpoch);
    }
  }
  if (!Number.isFinite(ms)) {
    return "—";
  }
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (Math.abs(diffSec) < 5) return "just now";
  if (diffSec < 0) {
    const ahead = Math.abs(diffSec);
    if (ahead < 60) return `in ${ahead}s`;
    if (ahead < 3600) return `in ${Math.round(ahead / 60)}m`;
    return `in ${Math.round(ahead / 3600)}h`;
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86_400);
  return `${days}d ago`;
}

export function formatFutureTime(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) {
    return "—";
  }
  const aheadSec = Math.round((ms - Date.now()) / 1000);
  if (aheadSec <= 0) {
    return "due now";
  }
  if (aheadSec < 60) {
    return `in ${aheadSec}s`;
  }
  if (aheadSec < 3600) {
    const mins = Math.floor(aheadSec / 60);
    const remSec = aheadSec % 60;
    return remSec > 0 ? `in ${mins}m ${remSec}s` : `in ${mins}m`;
  }
  if (aheadSec < 86_400) {
    const hours = Math.floor(aheadSec / 3600);
    const remMins = Math.floor((aheadSec % 3600) / 60);
    return remMins > 0 ? `in ${hours}h ${remMins}m` : `in ${hours}h`;
  }
  const days = Math.floor(aheadSec / 86_400);
  return `in ${days}d`;
}

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function solscanAccountUrl(addr: string): string {
  return `https://solscan.io/account/${encodeURIComponent(addr.trim())}`;
}

export function solscanTokenUrl(mint: string): string {
  return `https://solscan.io/token/${encodeURIComponent(mint.trim())}`;
}

export function solscanTxUrl(sig: string): string {
  return `https://solscan.io/tx/${encodeURIComponent(sig.trim())}`;
}
