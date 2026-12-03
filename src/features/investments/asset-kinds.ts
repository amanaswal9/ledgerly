import type { AssetKind } from "@/lib/api";
import { currencyInfo } from "@/lib/money";

// Display names for the asset types, in the order the picker shows them.
export const assetKindLabels: Record<AssetKind, string> = {
  stock: "Stock",
  mutual_fund: "Mutual fund",
  etf: "ETF",
  bond: "Bond",
  fixed_deposit: "Fixed deposit",
  gold: "Gold",
  crypto: "Cryptocurrency",
  custom: "Other",
};

// Unit prices and average costs arrive as decimal text in whole currency
// units. They are shown with digit grouping and at least the usual number of
// decimals for the currency, so 7000 reads as 7,000.00. Up to four decimals
// are kept, which is enough for fund NAVs; anything finer is rounded for
// display only.
export function formatUnitPrice(text: string, currency: string): string {
  const { symbol, minorUnits } = currencyInfo(currency);
  const formatted = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: Math.max(minorUnits, 4),
  }).format(Number(text));
  return `${symbol}${formatted}`;
}

// True for a positive decimal such as "12", "0.015" or "1523.45".
export function isPositiveDecimal(text: string): boolean {
  const trimmed = text.trim();
  return /^\d+(\.\d+)?$/.test(trimmed) && Number(trimmed) > 0;
}
