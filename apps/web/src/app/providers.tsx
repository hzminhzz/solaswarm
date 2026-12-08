"use client";

import type { ReactNode } from "react";
import {
  WalletUi,
  createSolanaMainnet,
  createWalletUiConfig,
} from "@wallet-ui/react";
import { WalletDrawerProvider } from "@/components/WalletDrawerContext";
import { WalletProfileDrawer } from "@/components/WalletProfileDrawer";
import { FreshnessProvider } from "@/lib/use-freshness";

const PUBLIC_MAINNET_RPC_URL = "https://api.mainnet-beta.solana.com";

const walletUiConfig = createWalletUiConfig({
  clusters: [
    createSolanaMainnet({
      label: "Solana Mainnet",
      url: PUBLIC_MAINNET_RPC_URL,
    }),
  ],
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <WalletUi config={walletUiConfig}>
      <FreshnessProvider>
        <WalletDrawerProvider>
          {children}
          <WalletProfileDrawer />
        </WalletDrawerProvider>
      </FreshnessProvider>
    </WalletUi>
  );
}
