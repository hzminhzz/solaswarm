import type { RwaAssetRow } from "./contracts.ts";

export interface CuratedRwaDefinition {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  readonly issuer: string;
  readonly category: RwaAssetRow["category"];
  readonly underlyingTicker: string;
  readonly curatedRwaAllowlisted: boolean;
  readonly isNegativeControl: boolean;
}

export const CURATED_RWA_ASSETS: ReadonlyArray<CuratedRwaDefinition> = [
  {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    symbol: "NVDAx",
    name: "NVIDIA xStock",
    issuer: "xStocks",
    category: "tokenized-equity",
    underlyingTicker: "NVDA",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    symbol: "TSLAx",
    name: "Tesla xStock",
    issuer: "xStocks",
    category: "tokenized-equity",
    underlyingTicker: "TSLA",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ",
    symbol: "QQQx",
    name: "Invesco QQQ xStock",
    issuer: "xStocks",
    category: "tokenized-etf",
    underlyingTicker: "QQQ",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    symbol: "CRCLx",
    name: "Circle xStock",
    issuer: "xStocks",
    category: "tokenized-equity",
    underlyingTicker: "CRCL",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
    symbol: "AAPLx",
    name: "Apple xStock",
    issuer: "xStocks",
    category: "tokenized-equity",
    underlyingTicker: "AAPL",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    symbol: "SPYx",
    name: "SPDR S&P 500 xStock",
    issuer: "xStocks",
    category: "tokenized-etf",
    underlyingTicker: "SPY",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re",
    symbol: "GLDx",
    name: "SPDR Gold Shares xStock",
    issuer: "xStocks",
    category: "commodity",
    underlyingTicker: "GLD",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6",
    symbol: "USDY",
    name: "Ondo US Dollar Yield",
    issuer: "Ondo",
    category: "treasury",
    underlyingTicker: "USDY",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj",
    symbol: "syrupUSDC",
    name: "Maple Syrup USDC",
    issuer: "Maple",
    category: "treasury",
    underlyingTicker: "USDC",
    curatedRwaAllowlisted: true,
    isNegativeControl: false,
  },
  {
    mint: "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3",
    symbol: "NVDA",
    name: "Securitize Tokenized NVDA (KYC Frozen Control)",
    issuer: "Securitize",
    category: "tokenized-equity",
    underlyingTicker: "NVDA",
    curatedRwaAllowlisted: false,
    isNegativeControl: true,
  },
];

export const CURATED_RWA_BY_MINT: ReadonlyMap<string, CuratedRwaDefinition> = new Map(
  CURATED_RWA_ASSETS.map((asset) => [asset.mint, asset]),
);

export const CURATED_RWA_ALLOWLIST_MINTS: ReadonlySet<string> = new Set(
  CURATED_RWA_ASSETS.filter((asset) => asset.curatedRwaAllowlisted).map((asset) => asset.mint),
);

export const CURATED_RWA_ALL_MINTS: ReadonlySet<string> = new Set(
  CURATED_RWA_ASSETS.map((asset) => asset.mint),
);

export type CanonicalSettlementCategory = "stablecoin" | "wrapped-major" | "audited-lst";

export interface CanonicalSettlementAssetDefinition {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  readonly category: CanonicalSettlementCategory;
}

export const CANONICAL_SETTLEMENT_ASSETS: ReadonlyArray<CanonicalSettlementAssetDefinition> = [
  // Stables
  {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin",
    category: "stablecoin",
  },
  {
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    symbol: "USDT",
    name: "Tether USD",
    category: "stablecoin",
  },
  {
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    symbol: "PYUSD",
    name: "PayPal USD",
    category: "stablecoin",
  },
  {
    mint: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
    symbol: "USDS",
    name: "Sky USDS",
    category: "stablecoin",
  },
  {
    mint: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
    symbol: "EURC",
    name: "Euro Coin",
    category: "stablecoin",
  },
  {
    mint: "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
    symbol: "USD1",
    name: "World Liberty Financial USD",
    category: "stablecoin",
  },
  {
    mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    symbol: "USDG",
    name: "Global Dollar",
    category: "stablecoin",
  },
  // Wrapped Majors
  {
    mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
    symbol: "cbBTC",
    name: "Coinbase Wrapped BTC",
    category: "wrapped-major",
  },
  {
    mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
    symbol: "WBTC",
    name: "Wrapped BTC (Portal)",
    category: "wrapped-major",
  },
  // Audited Stake-Pool / Sanctum / Lending LSTs
  {
    mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    symbol: "JitoSOL",
    name: "Jito Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
    symbol: "mSOL",
    name: "Marinade Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",
    symbol: "bSOL",
    name: "BlazeStake Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",
    symbol: "jupSOL",
    name: "Jupiter Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
    symbol: "INF",
    name: "Sanctum Infinity",
    category: "audited-lst",
  },
  {
    mint: "BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85",
    symbol: "BNSOL",
    name: "Binance Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ",
    symbol: "dSOL",
    name: "Drift Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "vSoLxydx6akxyMD9XEcPvGYNGq6Nn66oqVb3UkGkei7",
    symbol: "vSOL",
    name: "The Vault Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "Bybit2vBJGhPF52GBdNaQfUJ6ZpThSgHBobjWZpLPb4B",
    symbol: "bbSOL",
    name: "Bybit Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A",
    symbol: "hSOL",
    name: "Helius Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "7Q2afV64in6N6SeZsAAB81TJzwDoD6zpqmHkzi9Dcavn",
    symbol: "JSOL",
    name: "JPool Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "sctmAy9zFfZznZUWxEMgGtF6PHZ3gwoiCGcfwRua1AZ",
    symbol: "sctmSOL",
    name: "Sanctum Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "sctmB7GPi5L2Q5G9tUSzXvhZ4YiDMEGcRov9KfArQpx",
    symbol: "dfdvSOL",
    name: "DeFi Dev Corp Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "pSo1f9nQXWgXibFtKf7NWYxb5enAM4qfP6UJSiXRQfL",
    symbol: "PSOL",
    name: "Phantom Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "DYNoyS3x5qgbccZg7RPXagm4xQzfnm5iwd9o8pMyJtdE",
    symbol: "dynoSOL",
    name: "Dyno Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "aeroXvCT6tjGVNyTvZy86tFDwE4sYsKCh7FbNDcrcxF",
    symbol: "pdSOL",
    name: "Phase Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm",
    symbol: "fwdSOL",
    name: "Forward Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "jag58eRBC1c88LaAsRPspTMvoKJPbnzw9p9fREzHqyV",
    symbol: "jagSOL",
    name: "JAG Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "gateMurAxe4YFoUR6J63gXGKtkbTfdkMdLjZrCmThFP",
    symbol: "gtSOL",
    name: "Gate Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "stke7uu3fXHsGqKVVjKnkmj65LRPVrqr4bLG2SJg7rh",
    symbol: "STKESOL",
    name: "STKE Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "DEF1NXSZ8Th9n28hYBayrFtx9bj1EwwTiy3mhHEB9oyA",
    symbol: "definSOL",
    name: "DefiN Staked SOL",
    category: "audited-lst",
  },
  {
    mint: "9BEcn9aPEmhSPbPQeFGjidRiEKki46fVQDyPpSQXPA2D",
    symbol: "jlUSDC",
    name: "Jupiter Lend USDC",
    category: "audited-lst",
  },
  {
    mint: "2uQsyo1fXXQkDtcpXnLofWy88PxcvnfH2L8FPSE62FVU",
    symbol: "jlWSOL",
    name: "Jupiter Lend WSOL",
    category: "audited-lst",
  },
];

export const CANONICAL_SETTLEMENT_BY_MINT: ReadonlyMap<
  string,
  CanonicalSettlementAssetDefinition
> = new Map(CANONICAL_SETTLEMENT_ASSETS.map((asset) => [asset.mint, asset]));

export const CANONICAL_SETTLEMENT_ALLOWLIST_MINTS: ReadonlySet<string> = new Set(
  CANONICAL_SETTLEMENT_ASSETS.map((asset) => asset.mint),
);

const ET_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function getUsEquitiesMarketHoursStatus(
  now: Date = new Date(),
): "US Equities Open" | "Off-Hours Onchain Liquidity" {
  const parts = ET_FORMATTER.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Sat";
  if (weekday === "Sat" || weekday === "Sun") {
    return "Off-Hours Onchain Liquidity";
  }

  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const totalMinutes = hour * 60 + minute;

  // Regular NYSE/NASDAQ session: 09:30 - 16:00 America/New_York
  if (totalMinutes >= 9 * 60 + 30 && totalMinutes < 16 * 60) {
    return "US Equities Open";
  }
  return "Off-Hours Onchain Liquidity";
}
