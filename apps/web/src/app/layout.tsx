import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { NavBar } from "@/components/NavBar";
import "./globals.css";
import { Providers } from "./providers";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SolaSwarm · Solana TradeGuard Terminal & On-Chain Forensics",
  description:
    "Pre-trade execution safety for Solana tokens and tokenized stocks, real-time candlestick terminal, wallet edge diagnostics, and an immutable live forward audit.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body>
        <Providers>
          <NavBar />
          <main className="page-shell">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
