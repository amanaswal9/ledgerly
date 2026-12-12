// Turns mapped CSV rows into trades ready to import.
//
// Nothing in this file touches the database. Each row is read into plain
// values and then checked against a schema, so the preview can explain what
// is wrong with a row before anything is saved.
import { z } from "zod";
import type { AssetKind, TradeImportRow } from "@/lib/api";
import { currencies, parseMoney, plainNumber } from "@/lib/money";
import { unguardCell } from "@/lib/spreadsheet";

// The pieces of a trade a CSV column can be mapped to.
export const tradeFields = [
  { id: "asset", label: "Asset name", required: true },
  { id: "date", label: "Date", required: true },
  { id: "quantity", label: "Quantity", required: true },
  { id: "unitPrice", label: "Unit price", required: true },
  { id: "side", label: "Buy or sell", required: false },
  { id: "kind", label: "Asset type", required: false },
  { id: "symbol", label: "Symbol", required: false },
  { id: "currency", label: "Currency", required: false },
  { id: "fees", label: "Fees", required: false },
  { id: "notes", label: "Notes", required: false },
] as const;

export type TradeField = (typeof tradeFields)[number]["id"];

// Which CSV column feeds each field. A missing key means "not in the file".
export type TradeMapping = Partial<Record<TradeField, number>>;

export type DateLayout = "ymd" | "dmy" | "mdy";

export interface TradeImportOptions {
  mapping: TradeMapping;
  dateLayout: DateLayout;
  // True when the fees column holds minor units, as Ledgerly's export does.
  feesInMinorUnits: boolean;
  // Used when the file has no column for these, or a row leaves them blank.
  defaultKind: AssetKind;
  defaultCurrency: string;
}

export interface CheckedTrade {
  // Line number in the file, counting the header as line 1.
  line: number;
  // The trade to import, or null when the row has a problem.
  input: TradeImportRow | null;
  error: string | null;
}

// The column names Ledgerly writes on export, plus common alternatives.
const headerHints: Record<TradeField, string[]> = {
  asset: ["asset", "asset name", "name", "security", "scheme", "instrument"],
  date: ["date", "trade date", "traded_on", "transaction date"],
  quantity: ["quantity", "qty", "units"],
  unitPrice: ["unit_price", "unit price", "price", "nav", "rate"],
  side: ["side", "action", "buy/sell", "transaction type"],
  kind: ["type", "asset type", "kind"],
  symbol: ["symbol", "ticker", "isin"],
  currency: ["currency"],
  fees: ["fees_minor_units", "fees", "fee", "charges", "brokerage"],
  notes: ["notes", "note", "remarks"],
};

// The header of the fees column in Ledgerly's own export.
export const EXPORTED_FEES_HEADER = "fees_minor_units";

// Proposes a mapping by matching header names. The user can change it.
export function guessTradeMapping(header: string[]): TradeMapping {
  const names = header.map((name) => name.trim().toLowerCase());
  const mapping: TradeMapping = {};
  for (const field of tradeFields) {
    const index = names.findIndex((name) => headerHints[field.id].includes(name));
    if (index >= 0) {
      mapping[field.id] = index;
    }
  }
  return mapping;
}

const assetKinds = [
  "stock",
  "mutual_fund",
  "etf",
  "bond",
  "fixed_deposit",
  "gold",
  "crypto",
  "custom",
] as const satisfies readonly AssetKind[];

// Other spellings people use for the asset types.
const kindAliases: Record<string, AssetKind> = {
  stock: "stock",
  stocks: "stock",
  share: "stock",
  shares: "stock",
  equity: "stock",
  mutual_fund: "mutual_fund",
  "mutual fund": "mutual_fund",
  fund: "mutual_fund",
  mf: "mutual_fund",
  etf: "etf",
  bond: "bond",
  bonds: "bond",
  fixed_deposit: "fixed_deposit",
  "fixed deposit": "fixed_deposit",
  fd: "fixed_deposit",
  gold: "gold",
  crypto: "crypto",
  cryptocurrency: "crypto",
  custom: "custom",
  other: "custom",
};

const sideAliases: Record<string, "buy" | "sell"> = {
  buy: "buy",
  bought: "buy",
  purchase: "buy",
  b: "buy",
  sell: "sell",
  sold: "sell",
  sale: "sell",
  redeem: "sell",
  redemption: "sell",
  s: "sell",
};

// Reads a date in the chosen layout and returns it as `YYYY-MM-DD`.
export function parseTradeDate(text: string, layout: DateLayout): string | null {
  const parts = text.trim().split(/[-/.]/).map((part) => part.trim());
  if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) {
    return null;
  }

  const [first, second, third] = parts.map(Number);
  const [year, month, day] =
    layout === "ymd" ? [first, second, third] : layout === "dmy" ? [third, second, first] : [third, first, second];

  // Building a real date catches impossible ones such as 30 February.
  const date = new Date(year, month - 1, day);
  if (year < 1900 || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isKnownCurrency(code: string): boolean {
  return currencies.some((currency) => currency.code === code);
}

// A plain positive decimal such as "12", "0.015" or "1523.45".
const decimalText = /^\d+(\.\d+)?$/;

function positiveDecimal(label: string) {
  return z
    .string()
    .regex(decimalText, `${label} must be a plain number, such as 12 or 0.015.`)
    .refine((value) => Number(value) > 0, `${label} must be greater than zero.`);
}

// What a row must look like before it is sent to the backend. The backend
// checks everything again, including whether a sale is covered by earlier
// purchases, which cannot be known from one row alone.
const tradeRowSchema = z.object({
  assetName: z.string().trim().min(1, "The asset name is missing."),
  kind: z.enum(assetKinds, { error: "The asset type is not one Ledgerly knows." }),
  symbol: z.string().nullable(),
  currency: z.string().refine(isKnownCurrency, "The currency is not a known three letter code."),
  side: z.enum(["buy", "sell"], { error: "The side must say buy or sell." }),
  quantity: positiveDecimal("The quantity"),
  unitPrice: positiveDecimal("The unit price"),
  fees: z
    .number({ error: "The fees are not a valid amount." })
    .int("The fees are not a valid amount.")
    .min(0, "Fees cannot be negative."),
  tradedOn: z.string({ error: "The date is missing or does not match the chosen date layout." }),
  notes: z.string().nullable(),
});

// Removes spaces and grouping from a number: "1,250.50" becomes "1250.50". Text
// that is not a number is passed through so the schema can reject it.
function tidyNumber(text: string): string {
  return plainNumber(text) ?? text.trim();
}

// Reads the fees cell into minor units. Returns null when it is not an amount.
function readFees(text: string, inMinorUnits: boolean, currency: string): number | null {
  const cleaned = tidyNumber(text);
  if (cleaned === "") {
    return 0;
  }
  if (inMinorUnits) {
    return /^-?\d+$/.test(cleaned) ? Number(cleaned) : null;
  }
  return isKnownCurrency(currency) ? parseMoney(cleaned, currency) : null;
}

// Checks every data row and builds the trades that can be imported.
export function buildTradeRows(dataRows: string[][], options: TradeImportOptions): CheckedTrade[] {
  const { mapping } = options;
  const cell = (row: string[], field: TradeField): string => {
    const column = mapping[field];
    return column === undefined ? "" : unguardCell((row[column] ?? "").trim());
  };

  return dataRows.map((row, index) => {
    const kindText = cell(row, "kind").toLowerCase();
    const sideText = cell(row, "side").toLowerCase();
    const currency = cell(row, "currency").toUpperCase() || options.defaultCurrency;

    const candidate = {
      assetName: cell(row, "asset"),
      // An unrecognised value is passed through so the schema can reject it.
      kind: kindText === "" ? options.defaultKind : (kindAliases[kindText] ?? kindText),
      symbol: cell(row, "symbol") || null,
      currency,
      side: sideText === "" ? "buy" : (sideAliases[sideText] ?? sideText),
      quantity: tidyNumber(cell(row, "quantity")),
      unitPrice: tidyNumber(cell(row, "unitPrice")),
      fees: readFees(cell(row, "fees"), options.feesInMinorUnits, currency),
      tradedOn: parseTradeDate(cell(row, "date"), options.dateLayout),
      notes: cell(row, "notes") || null,
    };

    const result = tradeRowSchema.safeParse(candidate);
    // The header is line 1, so the first data row is line 2.
    const line = index + 2;
    return result.success
      ? { line, input: result.data, error: null }
      : { line, input: null, error: result.error.issues[0]?.message ?? "This row is not valid." };
  });
}
