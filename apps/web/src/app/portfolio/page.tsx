"use client";

import { WalletUiDropdown, useWalletUi } from "@wallet-ui/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CopyGuardBadge,
  EpistemicVerdictBadge,
  Pill,
  TierBadge,
} from "@/components/Badges";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";
import { TradeTrigger } from "@/components/TradeTrigger";
import {
  fetchDiagnostic,
  fetchOverview,
  fetchPortfolio,
  formatBps,
  formatBpsAsPct,
  formatCompactUsd,
  formatMultiplier,
  formatPct,
  formatProfitFactor,
  formatSignedUsd,
  formatUsd,
  shortAddress,
  solscanAccountUrl,
} from "@/lib/api";
import {
  COINGECKO_ATTRIBUTION,
  type CopyGuardVerdict,
  type DiagnosticResponse,
  type OverviewResponse,
  type PortfolioHoldingRow,
  type PortfolioResponse,
} from "@/lib/types";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SELL_PCT_OPTIONS = [25, 50, 75, 100] as const;
const SETTLEMENT_OPTIONS = ["USDC", "SOL"] as const;
const VERDICT_FILTERS = ["ALL", "SAFE", "CAUTION", "UNMEASURED", "BLOCKED"] as const;

type SellPct = (typeof SELL_PCT_OPTIONS)[number];
type SettlementAsset = (typeof SETTLEMENT_OPTIONS)[number];
type VerdictFilter = (typeof VERDICT_FILTERS)[number];
type WhalePreset = OverviewResponse["diagnosticPresets"][number];

const FALLBACK_WHALE_PRESETS: ReadonlyArray<WhalePreset> = [
  {
    address: "3AWDTDGZiW8joyfA52LKL7GUWLoKBCBUBLUE5JoWgBCu",
    label: "Tier A Alpha Human",
    note: "Proven TRUMP trader with live spot holdings",
    tier: "A",
    realizedPnlUsd: 30_942_493.32,
  },
  {
    address: "EZopeJNmE6WQSnfRyQaxJ29psZP1KBv2WWqQzNbPZnTr",
    label: "Tier A Conviction Swing",
    note: "Fartcoin swing trader (live portfolio sample)",
    tier: "A",
    realizedPnlUsd: 7_947_661.54,
  },
  {
    address: "GiQtBSJ8utNu9qQ9seCUD6bye5AUH4sesSBP9hEHZFVx",
    label: "Developing Human Trader",
    note: "Non-bot human wallet",
    tier: "C",
    realizedPnlUsd: 40_562_033.88,
  },
];

let cachedPresets: ReadonlyArray<WhalePreset> | null = null;
let presetsPromise: Promise<ReadonlyArray<WhalePreset> | null> | null = null;

function loadWhalePresetsOnce(): Promise<ReadonlyArray<WhalePreset> | null> {
  if (cachedPresets) {
    return Promise.resolve(cachedPresets);
  }
  if (!presetsPromise) {
    presetsPromise = fetchOverview()
      .then((ov) => {
        if (ov.diagnosticPresets.length > 0) {
          cachedPresets = ov.diagnosticPresets.slice(0, 3);
          return cachedPresets;
        }
        const fromTopWallets = ov.topWallets
          .filter((w) => w.proven)
          .slice(0, 3)
          .map((w): WhalePreset => ({
            address: w.walletAddress,
            label: w.label ?? `Tier ${w.tier} Proven Whale`,
            note: `PF ${formatProfitFactor(w.profitFactor)} · WR ${Math.round(w.winRate * 100)}%`,
            tier: w.tier,
            realizedPnlUsd: w.realizedPnlUsd,
          }));
        if (fromTopWallets.length > 0) {
          cachedPresets = fromTopWallets;
          return cachedPresets;
        }
        cachedPresets = FALLBACK_WHALE_PRESETS;
        return cachedPresets;
      })
      .catch(() => {
        presetsPromise = null;
        return null;
      });
  }
  return presetsPromise;
}

function computeSellRaw(balanceRaw: string, pct: number): string | undefined {
  try {
    const raw = BigInt(balanceRaw);
    if (raw <= 0n) return undefined;
    const part = (raw * BigInt(pct)) / 100n;
    return (part > 0n ? part : 1n).toString();
  } catch {
    return undefined;
  }
}

function formatBalance(val: number): string {
  if (!Number.isFinite(val)) return "—";
  if (val === 0) return "0";
  const abs = Math.abs(val);
  if (abs >= 10_000) {
    return val.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (abs >= 1) {
    return val.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
  if (abs >= 0.0001) {
    return val.toLocaleString("en-US", { maximumFractionDigits: 6 });
  }
  return val.toPrecision(4);
}

function holdingCopyGuardNote(h: PortfolioHoldingRow): string | null {
  const parts: string[] = [];
  if (h.frozen) {
    parts.push("Account frozen");
  } else if (h.defaultAccountStateFrozen) {
    parts.push("Default state frozen");
  }
  const isSalvageable =
    h.copyGuardVerdict === "BLOCKED" &&
    !h.frozen &&
    (h.sellBlocked === false || (h.sellBlocked === undefined && h.canQuickSell));
  if (isSalvageable) {
    parts.push("Salvage sell allowed");
  } else if (h.copyGuardVerdict === "UNMEASURED") {
    parts.push("Quote unmeasured");
  }
  if (h.transferFeeBps > 0) {
    parts.push(`Transfer fee ${formatBps(h.transferFeeBps)}`);
  }
  if (h.scaledUiMultiplier !== null && Math.abs(h.scaledUiMultiplier - 1) > 1e-6) {
    parts.push(`Scaled ${formatMultiplier(h.scaledUiMultiplier)}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function diagnosticVerdictMeta(verdict: DiagnosticResponse["verdict"]): {
  label: string;
  tone: "good" | "warn" | "bad" | "cyan";
} {
  switch (verdict) {
    case "PROVEN_EDGE":
      return { label: "Proven edge", tone: "good" };
    case "BOT_OR_MM_FILTERED":
      return { label: "Bot / MM filtered", tone: "bad" };
    case "NEGATIVE_SKEW_LEAK":
      return { label: "Negative-skew leak", tone: "bad" };
    case "DEVELOPING":
      return { label: "Developing edge", tone: "cyan" };
    case "SMALL_SAMPLE":
      return { label: "Small sample", tone: "warn" };
  }
}

function verdictFilterLabel(filter: VerdictFilter): string {
  switch (filter) {
    case "ALL":
      return "All";
    case "SAFE":
      return "Safe";
    case "CAUTION":
      return "Caution";
    case "UNMEASURED":
      return "Unmeasured";
    case "BLOCKED":
      return "Blocked";
  }
}

function matchesVerdict(
  verdict: CopyGuardVerdict,
  filter: VerdictFilter,
): boolean {
  return filter === "ALL" || verdict === filter;
}

function PortfolioClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { account } = useWalletUi();

  const addressParam = (searchParams.get("address") ?? "").trim();
  const connectedAddress = account?.address?.trim() ?? "";

  const [selectedPresetAddress, setSelectedPresetAddress] = useState("");
  const activeAddress = addressParam || connectedAddress || selectedPresetAddress;
  const isViewingConnectedWallet =
    Boolean(connectedAddress) && activeAddress === connectedAddress;

  const [inputAddr, setInputAddr] = useState(addressParam);
  const [inputError, setInputError] = useState<string | null>(null);
  const [presets, setPresets] = useState<ReadonlyArray<WhalePreset>>(
    () => cachedPresets ?? FALLBACK_WHALE_PRESETS,
  );

  const [reloadSeq, setReloadSeq] = useState(0);
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick % sell toolbar state
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [sellPct, setSellPct] = useState<SellPct>(50);
  const [settlement, setSettlement] = useState<SettlementAsset>("USDC");

  // On-demand wallet PnL & skew diagnosis state
  const [diagData, setDiagData] = useState<DiagnosticResponse | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const diagReqIdRef = useRef(0);

  // Lazy-fetch live proven whale presets once
  useEffect(() => {
    if (cachedPresets) {
      setPresets(cachedPresets);
      return;
    }
    let active = true;
    void loadWhalePresetsOnce().then((loaded) => {
      if (active && loaded && loaded.length > 0) {
        setPresets(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep lookup input aligned when URL address changes
  useEffect(() => {
    if (addressParam) {
      setInputAddr(addressParam);
    }
  }, [addressParam]);

  // Reset on-demand diagnosis whenever activeAddress changes
  useEffect(() => {
    diagReqIdRef.current += 1;
    setDiagData(null);
    setDiagError(null);
    setDiagLoading(false);
  }, [activeAddress]);

  // Fetch portfolio whenever activeAddress or reloadSeq changes
  useEffect(() => {
    if (!activeAddress) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (!BASE58_RE.test(activeAddress)) {
      setData(null);
      setError("Invalid Solana wallet address (expected base58, 32–44 characters).");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchPortfolio(activeAddress)
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setData(null);
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load Solana portfolio balances.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeAddress, reloadSeq]);

  const handleLookupSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = inputAddr.trim();
    if (!BASE58_RE.test(trimmed)) {
      setInputError("Enter a valid Solana base58 wallet address (32–44 characters).");
      return;
    }
    setInputError(null);
    setSelectedPresetAddress(trimmed);
    router.push(`/portfolio?address=${encodeURIComponent(trimmed)}`);
  };

  const handleSelectPreset = (address: string) => {
    setInputError(null);
    setInputAddr(address);
    setSelectedPresetAddress(address);
    router.push(`/portfolio?address=${encodeURIComponent(address)}`);
  };

  const handleUseConnectedWallet = () => {
    if (!connectedAddress) return;
    setInputError(null);
    setInputAddr("");
    setSelectedPresetAddress("");
    router.push("/portfolio");
  };

  const handleRunDiagnosis = () => {
    if (!activeAddress || !BASE58_RE.test(activeAddress)) return;
    const reqId = diagReqIdRef.current + 1;
    diagReqIdRef.current = reqId;
    setDiagLoading(true);
    setDiagError(null);
    void fetchDiagnostic(activeAddress)
      .then((res) => {
        if (diagReqIdRef.current === reqId) {
          setDiagData(res);
        }
      })
      .catch((err: unknown) => {
        if (diagReqIdRef.current === reqId) {
          setDiagError(
            err instanceof Error
              ? err.message
              : "Failed to run wallet PnL & skew diagnosis.",
          );
        }
      })
      .finally(() => {
        if (diagReqIdRef.current === reqId) {
          setDiagLoading(false);
        }
      });
  };

  const filteredHoldings = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.holdings.filter((h) => {
      if (!matchesVerdict(h.copyGuardVerdict, verdictFilter)) return false;
      if (!q) return true;
      return (
        h.symbol.toLowerCase().includes(q) ||
        (h.name?.toLowerCase().includes(q) ?? false) ||
        h.mint.toLowerCase().includes(q)
      );
    });
  }, [data, searchQuery, verdictFilter]);

  const diagMeta = diagData ? diagnosticVerdictMeta(diagData.verdict) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header, Trust Strip & Wallet Lookup */}
      <section className="card">
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1 className="hero-title">Non-custodial Solana portfolio</h1>
          <p className="hero-sub">
            Live SOL, SPL, and Token-2022 holdings with per-token CopyGuard checks and instant
            percentage sells — zero custody, zero 2FA withdrawal locks.
          </p>
          <div className="meta-strip" style={{ marginTop: 2 }}>
            <span>Solana Mainnet RPC (SPL + Token-2022)</span>
            <span>Zero withdrawal delays</span>
            <span>{COINGECKO_ATTRIBUTION}</span>
          </div>
        </div>

        {/* Disconnected Wallet Connect Callout when no address is active */}
        {!connectedAddress && !activeAddress ? (
          <div
            className="alert-callout"
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ flex: "1 1 280px", minWidth: 0 }}>
              Connect a Solana wallet to view live balances and execute non-custodial sells, or
              inspect any public Solana address below.
            </div>
            <div className="wallet-slot">
              <WalletUiDropdown />
            </div>
          </div>
        ) : null}

        {/* Address Lookup Form */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label htmlFor="portfolio-address-input" className="caption">
            Inspect any Solana wallet&apos;s live SPL &amp; Token-2022 balances
          </label>
          <form onSubmit={handleLookupSubmit} className="diag-form">
            <input
              id="portfolio-address-input"
              type="text"
              className="input mono"
              value={inputAddr}
              onChange={(e) => {
                setInputAddr(e.target.value);
                if (inputError) setInputError(null);
              }}
              placeholder="Paste any Solana wallet address (base58)..."
              style={{ flex: "1 1 280px", minWidth: 0 }}
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Loading…" : "Inspect portfolio"}
            </button>
            {connectedAddress && !isViewingConnectedWallet ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleUseConnectedWallet}
              >
                My wallet ({shortAddress(connectedAddress)})
              </button>
            ) : null}
          </form>
          {inputError ? <div className="text-short">{inputError}</div> : null}
        </div>

        {/* Live Proven Whale Preset Chips */}
        <div className="preset-row">
          <span className="caption">Live proven whales:</span>
          {presets.slice(0, 3).map((preset) => {
            const isSelected = activeAddress === preset.address;
            return (
              <button
                key={preset.address}
                type="button"
                className="preset-link"
                onClick={() => handleSelectPreset(preset.address)}
                title={preset.note}
                style={{
                  backgroundColor: isSelected ? "var(--bg-elevated)" : "transparent",
                  borderColor: isSelected ? "var(--cyan)" : undefined,
                  color: isSelected ? "var(--ink)" : undefined,
                  cursor: "pointer",
                }}
              >
                <TierBadge tier={preset.tier} />
                <span>{preset.label}</span>
                <span
                  className={`mono num ${
                    preset.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                  }`}
                >
                  {formatSignedUsd(preset.realizedPnlUsd)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Loading Skeleton */}
      {loading ? (
        <section className="card" aria-busy="true">
          <div className="card-header">
            <div>
              <div className="card-title">Loading Solana RPC holdings…</div>
              <p className="card-subtitle mono">
                Scanning native SOL, SPL, and Token-2022 accounts for{" "}
                {shortAddress(activeAddress, 6, 6)}
              </p>
            </div>
          </div>
          <div className="stat-strip">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="stat-cell">
                <span className="skeleton" style={{ height: 14, width: 96 }} />
                <span className="skeleton" style={{ height: 24, width: 132, marginTop: 4 }} />
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="skeleton" style={{ height: 34, width: "100%" }} />
            <span className="skeleton" style={{ height: 42, width: "100%" }} />
            <span className="skeleton" style={{ height: 42, width: "100%" }} />
            <span className="skeleton" style={{ height: 42, width: "100%" }} />
          </div>
        </section>
      ) : null}

      {/* Error State */}
      {error && !loading ? (
        <section className="empty-state">
          <div className="text-short" style={{ fontWeight: 600 }}>
            Portfolio unavailable
          </div>
          <p className="text-muted" style={{ margin: 0, maxWidth: "60ch" }}>
            {error}
          </p>
          {activeAddress && BASE58_RE.test(activeAddress) ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setReloadSeq((n) => n + 1)}
            >
              Retry RPC scan
            </button>
          ) : null}
        </section>
      ) : null}

      {/* Loaded Portfolio Workspace */}
      {data && !loading ? (
        <>
          {/* Active Wallet Header + 4-Cell Hairline KPI Strip */}
          <section className="card" style={{ paddingBottom: 0 }}>
            <div className="card-header">
              <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="title-lg mono">
                    {shortAddress(data.walletAddress, 6, 6)}
                  </span>
                  <span className="caption">
                    {isViewingConnectedWallet ? "Connected wallet" : "Public address view"}
                  </span>
                </div>
                <div className="meta-strip">
                  <a
                    href={solscanAccountUrl(data.walletAddress)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link mono"
                  >
                    Solscan ↗
                  </a>
                  <Link
                    href={`/wallet?address=${encodeURIComponent(data.walletAddress)}`}
                    className="text-link"
                  >
                    Wallet profile →
                  </Link>
                  <Link
                    href={`/diagnose?address=${encodeURIComponent(data.walletAddress)}`}
                    className="text-link"
                  >
                    Full diagnosis →
                  </Link>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {!connectedAddress ? (
                  <div className="wallet-slot">
                    <WalletUiDropdown />
                  </div>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setReloadSeq((n) => n + 1)}
                >
                  Refresh balances
                </button>
              </div>
            </div>

            <div className="stat-strip">
              <div className="stat-cell">
                <div className="kpi-label">Total portfolio value</div>
                <div className="stat-value stat-value-xl">
                  {formatUsd(data.totalValueUsd)}
                </div>
                <div className="kpi-sub">Priced spot holdings</div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">SOL balance</div>
                <div className="stat-value">
                  {Number.isFinite(data.solBalance) ? `${data.solBalance.toFixed(4)} SOL` : "—"}
                </div>
                <div className="kpi-sub">{formatUsd(data.solValueUsd)}</div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">Active holdings</div>
                <div className="stat-value">{data.holdingsCount}</div>
                <div className="kpi-sub">{data.token2022Count} Token-2022</div>
              </div>

              <div className="stat-cell">
                <div className="kpi-label">CopyGuard health</div>
                <div
                  className="mono num"
                  style={{
                    fontSize: "var(--text-base)",
                    fontWeight: 600,
                    lineHeight: 1.35,
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "2px 6px",
                    alignItems: "baseline",
                  }}
                >
                  <span className="text-long">{data.safeCount} Safe</span>
                  <span className="text-muted">·</span>
                  <span className="text-amber">{data.cautionCount} Caution</span>
                  {(() => {
                    const unmeasuredCount =
                      data.unmeasuredCount ??
                      data.holdings.filter((h) => h.copyGuardVerdict === "UNMEASURED").length;
                    return unmeasuredCount > 0 ? (
                      <>
                        <span className="text-muted">·</span>
                        <span className="text-muted">{unmeasuredCount} Unmeasured</span>
                      </>
                    ) : null;
                  })()}
                  <span className="text-muted">·</span>
                  <span className="text-short">{data.blockedCount} Blocked</span>
                </div>
                <div className="kpi-sub">Pre-sell Token-2022 &amp; liquidity screen</div>
              </div>
            </div>
          </section>

          {/* GMGN-Inspired Quick % Sell Toolbar + Holdings Table */}
          <section className="card">
            <div className="portfolio-toolbar">
              <div className="control-group">
                <div className="tab-strip" role="tablist" aria-label="Filter holdings by CopyGuard verdict">
                  {VERDICT_FILTERS.map((filter) => {
                    const active = verdictFilter === filter;
                    return (
                      <button
                        key={filter}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={active ? "tab-btn tab-btn-active" : "tab-btn"}
                        onClick={() => setVerdictFilter(filter)}
                      >
                        {verdictFilterLabel(filter)}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="search"
                  className="input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by symbol or mint..."
                  aria-label="Filter holdings by symbol or mint"
                  style={{ width: "min(230px, 100%)", height: 34 }}
                />
              </div>

              <div className="control-group">
                <div className="control-group">
                  <span className="control-label">Quick sell</span>
                  <div className="tab-strip" role="group" aria-label="Quick sell percentage">
                    {SELL_PCT_OPTIONS.map((pct) => {
                      const active = sellPct === pct;
                      return (
                        <button
                          key={pct}
                          type="button"
                          aria-pressed={active}
                          className={
                            active ? "tab-btn trade-side-sell-active" : "tab-btn"
                          }
                          onClick={() => setSellPct(pct)}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="control-group">
                  <span className="control-label">Settle in</span>
                  <div className="tab-strip" role="group" aria-label="Settlement asset">
                    {SETTLEMENT_OPTIONS.map((asset) => {
                      const active = settlement === asset;
                      return (
                        <button
                          key={asset}
                          type="button"
                          aria-pressed={active}
                          className={active ? "tab-btn tab-btn-active" : "tab-btn"}
                          onClick={() => setSettlement(asset)}
                        >
                          {asset}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {data.holdings.length === 0 ? (
              <div className="empty-state">
                <div>No active SOL, SPL, or Token-2022 balances found on this wallet.</div>
              </div>
            ) : filteredHoldings.length === 0 ? (
              <div className="empty-state">
                <div>No holdings match the current verdict or search filter.</div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setVerdictFilter("ALL");
                    setSearchQuery("");
                  }}
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Token</th>
                      <th className="num">Balance</th>
                      <th className="num">Price / 24h</th>
                      <th className="num">Value (USD)</th>
                      <th>CopyGuard</th>
                      <th className="num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHoldings.map((h) => {
                      const pctTone =
                        h.h24PriceChangePercentage === null
                          ? "text-muted"
                          : h.h24PriceChangePercentage >= 0
                            ? "text-long"
                            : "text-short";
                      const cgNote = holdingCopyGuardNote(h);
                      const sellAmountUsd = Math.max(
                        1,
                        Math.round(((h.valueUsd ?? 100) * sellPct) / 100),
                      );
                      const sellRaw = computeSellRaw(h.balanceRaw, sellPct);
                      const sellHardBlocked = h.sellBlocked === true;
                      const allowQuickSell =
                        !h.frozen &&
                        !sellHardBlocked &&
                        (h.canQuickSell ||
                          (!h.isSettlementAsset &&
                            h.sellBlocked === false &&
                            h.balanceUi > 0));

                      return (
                        <tr key={h.mint}>
                          <td>
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <Link
                                  href={`/token?mint=${encodeURIComponent(h.mint)}`}
                                  style={{ fontWeight: 600 }}
                                >
                                  {h.symbol}
                                </Link>
                                <span
                                  className="mono caption"
                                  style={{ color: "var(--ink-dim)" }}
                                >
                                  {h.tokenProgramLabel}
                                </span>
                              </div>
                              <span className="mono caption">
                                {shortAddress(h.mint, 4, 4)}
                                {h.name ? ` · ${h.name}` : ""}
                              </span>
                            </div>
                          </td>

                          <td className="num">{formatBalance(h.balanceUi)}</td>

                          <td className="num">
                            <div>{formatUsd(h.priceUsd)}</div>
                            <div className={`caption ${pctTone}`}>
                              {formatPct(h.h24PriceChangePercentage, true)}
                            </div>
                          </td>

                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatCompactUsd(h.valueUsd)}
                          </td>

                          <td>
                            <div style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "flex-start" }}>
                              <CopyGuardBadge verdict={h.copyGuardVerdict} />
                              {cgNote ? (
                                <span className="caption mono">{cgNote}</span>
                              ) : null}
                            </div>
                          </td>

                          <td className="num">
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "flex-end",
                                gap: 6,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {allowQuickSell ? (
                                <>
                                  <TradeTrigger
                                    variant="sell"
                                    side="sell"
                                    label={`Sell ${sellPct}%`}
                                    title={
                                      h.copyGuardVerdict === "BLOCKED"
                                        ? `Salvage sell ${sellPct}% of ${h.symbol} via ExitGuard (buys blocked)`
                                        : `Quick sell ${sellPct}% of ${h.symbol} via CopyGuard`
                                    }
                                    tokenMint={h.mint}
                                    symbol={h.symbol}
                                    settlement={settlement}
                                    tokenAmountRaw={sellRaw}
                                    holdingBalanceRaw={h.balanceRaw}
                                    holdingBalanceUi={h.balanceUi}
                                    holdingDecimals={h.decimals}
                                    amountUsd={sellAmountUsd}
                                    priceUsd={h.priceUsd}
                                  />
                                  {h.copyGuardVerdict === "BLOCKED" ||
                                  h.copyGuardVerdict === "UNMEASURED" ? (
                                    <TradeTrigger
                                      variant="inline"
                                      side="buy"
                                      label="Inspect"
                                      tokenMint={h.mint}
                                      symbol={h.symbol}
                                      priceUsd={h.priceUsd}
                                    />
                                  ) : (
                                    <TradeTrigger
                                      variant="inline"
                                      side="buy"
                                      label="Buy"
                                      tokenMint={h.mint}
                                      symbol={h.symbol}
                                      priceUsd={h.priceUsd}
                                    />
                                  )}
                                </>
                              ) : h.copyGuardVerdict === "BLOCKED" || sellHardBlocked || h.frozen ? (
                                <TradeTrigger
                                  variant="inline"
                                  side="sell"
                                  label="Inspect block"
                                  tokenMint={h.mint}
                                  symbol={h.symbol}
                                  priceUsd={h.priceUsd}
                                />
                              ) : h.isSettlementAsset ? (
                                <Link
                                  href={`/token?mint=${encodeURIComponent(h.mint)}`}
                                  className="text-link"
                                >
                                  Inspect →
                                </Link>
                              ) : (
                                <Link
                                  href={`/token?mint=${encodeURIComponent(h.mint)}`}
                                  className="text-link"
                                >
                                  Inspect →
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* On-Demand Wallet PnL & Skew Diagnosis Card */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Wallet PnL, skew &amp; anti-bot diagnosis</h2>
                <p className="card-subtitle">
                  Audit realized edge, profit factor, negative-skew leaks, and bot fingerprints on
                  demand for {shortAddress(data.walletAddress, 6, 4)}.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={diagLoading}
                  onClick={handleRunDiagnosis}
                >
                  {diagLoading
                    ? "Running diagnosis…"
                    : diagData
                      ? "Refresh diagnosis"
                      : "Run PnL & skew diagnosis"}
                </button>
                <Link
                  href={`/diagnose?address=${encodeURIComponent(data.walletAddress)}`}
                  className="text-link"
                >
                  Full diagnosis →
                </Link>
              </div>
            </div>

            {diagError ? (
              <div className="alert-callout alert-callout-bad">
                <div className="text-short" style={{ fontWeight: 600 }}>
                  Diagnosis failed
                </div>
                <div className="text-muted">{diagError}</div>
              </div>
            ) : null}

            {diagData ? (
              <>
                <div className="stat-strip">
                  <div className="stat-cell">
                    <div className="kpi-label">Realized PnL</div>
                    <div
                      className={`stat-value ${
                        diagData.score.realizedPnlUsd >= 0 ? "text-long" : "text-short"
                      }`}
                    >
                      {formatSignedUsd(diagData.score.realizedPnlUsd)}
                    </div>
                    <div className="kpi-sub">
                      {diagData.score.heldBagMtmStatus === "VERIFIED"
                        ? `RPC MTM ${formatSignedUsd(diagData.score.verifiedHeldUnrealizedPnlUsd)}`
                        : `Unrealized ${formatSignedUsd(diagData.score.unrealizedPnlUsd)}`}
                    </div>
                  </div>

                  <div className="stat-cell">
                    <div className="kpi-label">Epistemic verdict &amp; tier</div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                      title={`Legacy skill score: ${
                        Number.isFinite(diagData.score.skillScore)
                          ? diagData.score.skillScore.toFixed(1)
                          : "—"
                      }`}
                    >
                      <EpistemicVerdictBadge verdict={diagData.score.epistemicVerdict} />
                      <TierBadge tier={diagData.score.tier} />
                    </div>
                    <div className="kpi-sub">
                      {diagData.score.decidedTokens} decided ·{" "}
                      {diagData.score.recentClosedLots14d ?? "—"} lots (14d) · G2{" "}
                      {diagData.score.g2CurrencyStatus ?? "UNMEASURED"}
                    </div>
                  </div>

                  <div className="stat-cell">
                    <div className="kpi-label">Profit factor / Win rate</div>
                    <div className="stat-value text-cyan">
                      {formatProfitFactor(diagData.score.profitFactor)} ·{" "}
                      {formatPct(diagData.score.winRate * 100)}
                    </div>
                    <div className="kpi-sub">
                      {diagData.score.winningTokens}W / {diagData.score.losingTokens}L · Cov{" "}
                      {formatBpsAsPct(diagData.score.ledgerCoverageBps)} · Top-1{" "}
                      {formatBpsAsPct(diagData.score.top1ConcentrationBps)}
                    </div>
                  </div>

                  <div className="stat-cell">
                    <div className="kpi-label">RPC held-bag MTM / archetype</div>
                    <div
                      style={{
                        fontSize: "var(--text-base)",
                        fontWeight: 600,
                        lineHeight: 1.3,
                        color: "var(--ink)",
                      }}
                    >
                      {diagData.score.heldBagMtmStatus === "VERIFIED"
                        ? `DD ${formatBpsAsPct(diagData.score.heldBagDrawdownBps)}`
                        : "Held-bag MTM unmeasured"}
                    </div>
                    <div className="kpi-sub">
                      {diagMeta ? <Pill tone={diagMeta.tone}>{diagMeta.label}</Pill> : null}{" "}
                      <span>
                        {diagData.score.leakArchetype === "below_pnl_floor"
                          ? "Below $5K Floor"
                          : diagData.archetypeLabel}
                      </span>
                    </div>
                  </div>
                </div>

                {diagData.score.epistemicVerdict === "PARTIAL_OFF_DEX" ||
                diagData.score.heldBagMtmStatus === "UNMEASURED" ? (
                  <div className="alert-callout alert-callout-warn" style={{ gap: 6 }}>
                    {diagData.score.epistemicVerdict === "PARTIAL_OFF_DEX" ? (
                      <div>
                        <span className="text-amber" style={{ fontWeight: 600 }}>
                          Transfer-blind off-DEX inventory warning:{" "}
                        </span>
                        <span className="text-muted">
                          Ledger coverage is below 65% due to off-DEX token transfers; cost basis
                          and held drawdown are partially unobservable.
                        </span>
                      </div>
                    ) : null}
                    {diagData.score.heldBagMtmStatus === "UNMEASURED" ? (
                      <div>
                        <span className="text-amber" style={{ fontWeight: 600 }}>
                          RPC held-bag MTM unmeasured:{" "}
                        </span>
                        <span className="text-muted">
                          Some open token balances lacked RPC mark-to-market pricing; treat
                          unrealized drawdown cautiously.
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="alert-callout">
                  <div style={{ fontWeight: 600 }}>{diagData.insight.headline}</div>
                  {diagData.insight.subInsights.length > 0 ? (
                    <div className="text-muted">
                      {diagData.insight.subInsights.slice(0, 2).join(" ")}
                    </div>
                  ) : null}
                </div>
              </>
            ) : !diagLoading && !diagError ? (
              <div className="caption">
                Click <strong>Run PnL &amp; skew diagnosis</strong> to evaluate realized edge and
                behavioral leaks without leaving your portfolio view.
              </div>
            ) : null}
          </section>

          <ProvenanceFooter provenance={data.provenance} />
        </>
      ) : null}
    </div>
  );
}

export default function PortfolioPage() {
  return (
    <Suspense
      fallback={
        <div className="card">
          <span className="skeleton" style={{ height: 24, width: 260 }} />
          <span className="skeleton" style={{ height: 16, width: "65%" }} />
          <span className="skeleton" style={{ height: 120, width: "100%" }} />
        </div>
      }
    >
      <PortfolioClient />
    </Suspense>
  );
}
