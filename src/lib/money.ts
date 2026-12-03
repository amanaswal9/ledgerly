// Money helpers.
//
// Amounts travel as integers in the currency's minor unit, so 1,234.50 INR is
// 123450 and 1,234 JPY is 1234. These functions convert between that and what
// a person types or reads. Nothing here converts between currencies.
import catalogue from "@shared/currencies.json";

export interface Currency {
  code: string;
  name: string;
  symbol: string;
  minorUnits: number;
}

export const currencies: Currency[] = catalogue;

const byCode = new Map(currencies.map((currency) => [currency.code, currency]));

// 10 raised to the number of decimal places: 100 for INR, 1 for JPY.
function scaleOf(minorUnits: number): number {
  return Math.pow(10, minorUnits);
}

export function currencyInfo(code: string): Currency {
  const found = byCode.get(code);
  if (!found) {
    throw new Error(`Unknown currency code ${code}`);
  }
  return found;
}

// Splits minor units into sign, whole part and fraction without using floats.
function parts(minor: number, minorUnits: number) {
  const scale = scaleOf(minorUnits);
  const absolute = Math.abs(minor);
  return {
    negative: minor < 0,
    whole: Math.trunc(absolute / scale),
    fraction: minorUnits === 0 ? "" : String(absolute % scale).padStart(minorUnits, "0"),
  };
}

export interface FormatOptions {
  // BCP 47 locale for digit grouping, such as "en-IN" for lakhs and crores.
  locale?: string;
  // Show a plus sign on positive amounts, for gains and changes.
  signed?: boolean;
  // Leave the currency symbol off, for table columns that state it once.
  bare?: boolean;
}

// Formats minor units for display: 123450 INR becomes "₹1,234.50".
export function formatMoney(minor: number, code: string, options: FormatOptions = {}): string {
  const { symbol, minorUnits } = currencyInfo(code);
  const { negative, whole, fraction } = parts(minor, minorUnits);

  const grouped = new Intl.NumberFormat(options.locale).format(whole);
  const digits = fraction ? `${grouped}${decimalSeparator(options.locale)}${fraction}` : grouped;
  const sign = negative ? "−" : options.signed && minor > 0 ? "+" : "";

  return options.bare ? `${sign}${digits}` : `${sign}${symbol}${digits}`;
}

function decimalSeparator(locale?: string): string {
  const part = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal");
  return part?.value ?? ".";
}

// Formats minor units as plain editable text: 123450 becomes "1234.50".
export function toInputValue(minor: number, code: string): string {
  const { minorUnits } = currencyInfo(code);
  const { negative, whole, fraction } = parts(minor, minorUnits);
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

// Reads what a person typed into minor units. Accepts grouping commas and a
// leading minus. Returns null when the text is not an amount, or has more
// decimal places than the currency allows.
export function parseMoney(text: string, code: string): number | null {
  const { minorUnits } = currencyInfo(code);
  const cleaned = text.replace(/[\s,]/g, "");
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) {
    return null;
  }

  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > minorUnits) {
    return null;
  }

  const minor = Number(whole) * scaleOf(minorUnits) + Number(fraction.padEnd(minorUnits, "0") || 0);
  if (!Number.isSafeInteger(minor)) {
    return null;
  }
  return sign ? -minor : minor;
}

// Formats a rate held in hundredths of a percent: 2550 becomes "25.5%".
export function formatRate(hundredths: number): string {
  return `${(hundredths / 100).toFixed(1).replace(/\.0$/, "")}%`;
}

// Groups rows by their currency, keeping first-seen order.
export function groupByCurrency<T extends { currency: string }>(rows: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.currency);
    if (group) {
      group.push(row);
    } else {
      groups.set(row.currency, [row]);
    }
  }
  return groups;
}
