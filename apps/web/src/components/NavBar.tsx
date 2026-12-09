"use client";

import { WalletUiDropdown } from "@wallet-ui/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { GlobalSearchBar } from "@/components/GlobalSearchBar";
import { useFreshness } from "@/lib/use-freshness";

const NAV_LINKS = [
  { href: "/", label: "Overview" },
  { href: "/token", label: "Trade" },
  { href: "/diagnose", label: "Diagnose" },
  { href: "/research", label: "Research" },
  { href: "/agents", label: "Agents" },
] as const;

export function NavBar() {
  const pathname = usePathname() ?? "/";
  const { state, status, nextSyncLabel, loading, error, refreshNow } = useFreshness();
  const activeLinkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    activeLinkRef.current?.scrollIntoView({
      inline: "center",
      block: "nearest",
    });
  }, [pathname]);

  const isOffline = !state && error && !loading;

  const dotTone: "current" | "behind" | "overdue" =
    isOffline || status === "overdue"
      ? "overdue"
      : loading || status === "behind"
        ? "behind"
        : "current";

  const pillLabel = loading
    ? "Syncing…"
    : isOffline
      ? "Offline"
      : status === "overdue"
        ? "Overdue"
        : `Sync · ${nextSyncLabel}`;

  const tooltip = state
    ? `Solana slot ${state.solanaSlot ?? "—"} · Tick #${state.tickCount} · Live proven ${state.liveProvenCount} · Live flows ${state.liveFlowCount}. Click to refresh.`
    : isOffline
      ? "Unable to reach the SolaSwarm API. Click to retry."
      : "Fetching live Solana intelligence state. Click to refresh.";

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <div className="navbar-left">
          <Link href="/" className="brand-mark" aria-label="SolaSwarm Home">
            <span className="brand-glyph" aria-hidden="true">
              SS
            </span>
            <span className="brand-word">SolaSwarm</span>
          </Link>

          <nav className="nav-links" aria-label="Primary navigation">
            {NAV_LINKS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : item.href === "/token"
                    ? pathname === "/token" ||
                      pathname.startsWith("/token/") ||
                      pathname === "/rwas"
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  ref={isActive ? activeLinkRef : undefined}
                  href={item.href}
                  className={isActive ? "nav-link nav-link-active" : "nav-link"}
                  aria-current={isActive ? "page" : undefined}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="navbar-right">
          <GlobalSearchBar />

          <button
            type="button"
            className="freshness-pill"
            onClick={refreshNow}
            title={tooltip}
            aria-label={`Intelligence sync status: ${pillLabel}. Click to refresh.`}
          >
            <span
              className={`freshness-dot freshness-dot-${dotTone} ${dotTone}`}
              aria-hidden="true"
            />
            <span>{pillLabel}</span>
          </button>

          <Link
            href="/portfolio"
            className={pathname === "/portfolio" ? "nav-link nav-link-active" : "nav-link"}
            aria-current={pathname === "/portfolio" ? "page" : undefined}
            title="Non-custodial Solana portfolio with TradeGuard exit checks"
          >
            Portfolio
          </Link>

          <div className="wallet-slot">
            <WalletUiDropdown />
          </div>
        </div>
      </div>
    </header>
  );
}
