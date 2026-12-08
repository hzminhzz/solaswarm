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
