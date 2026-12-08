"use client";

import type { ReactNode } from "react";
import { useWalletDrawer } from "@/components/WalletDrawerContext";
import { shortAddress } from "@/lib/api";

export function WalletTrigger({
  address,
  label,
  className,
  children,
}: {
  address: string;
  label?: string | null;
  className?: string;
  children?: ReactNode;
}) {
  const { openWallet } = useWalletDrawer();

  return (
    <button
      type="button"
      className={className ? `wallet-trigger ${className}` : "wallet-trigger"}
      onClick={(event) => {
        event.stopPropagation();
        openWallet(address);
      }}
      title={`Inspect wallet ${address}`}
    >
      {children ?? label ?? shortAddress(address)}
    </button>
  );
}
