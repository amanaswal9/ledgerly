import type { AssetKind } from "@/lib/api";
import { decimalSeparator, formatDecimalMoney } from "@/lib/money";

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
  return formatDecimalMoney(Number(text), currency, 4);
}

// Reads a typed quantity or unit price, such as "12" or "0.015", into plain
// decimal text. Returns null unless it is a number above zero. Grouping is not
// accepted: with fractions of a unit, "1,234" could mean two different things.
export function readPositiveDecimal(text: string): string | null {
  const [whole, fraction, ...rest] = text.trim().split(decimalSeparator());
  const plain = fraction === undefined ? whole : `${whole}.${fraction}`;
  const valid = rest.length === 0 && /^\d+(\.\d+)?$/.test(plain) && Number(plain) > 0;
  return valid ? plain : null;
}

// Shows plain decimal text with the decimal mark the user types.
export function toTypedDecimal(plain: string): string {
  return plain.replace(".", decimalSeparator());
}
