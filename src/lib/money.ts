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
  // Written after the number, as in 100 zł. Most symbols go in front.
  symbolAfter?: boolean;
}

export const currencies: Currency[] = catalogue;

const byCode = new Map(currencies.map((currency) => [currency.code, currency]));

// The number format chosen in Settings. Undefined follows the device.
let numberLocale: string | undefined;

export function setNumberLocale(locale: string | undefined) {
  numberLocale = locale;
}

// Always uses the digits 0 to 9, so whole numbers and decimals match even where
// the device would write other numerals.
function numberFormat(locale = numberLocale, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  return new Intl.NumberFormat(locale, { ...options, numberingSystem: "latn" });
}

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
  const { minorUnits } = currencyInfo(code);
  const { negative, whole, fraction } = parts(minor, minorUnits);

  const grouped = numberFormat(options.locale).format(whole);
  const digits = fraction ? `${grouped}${decimalSeparator(options.locale)}${fraction}` : grouped;
  const sign = negative ? "−" : options.signed && minor > 0 ? "+" : "";

  return sign + (options.bare ? digits : withSymbol(digits, code));
}

// Puts the currency symbol where that currency is normally written. Symbols
// that end in a letter get a space, so "KD 100" does not run together. The
// space never breaks across lines.
function withSymbol(digits: string, code: string): string {
  const { symbol, symbolAfter } = currencyInfo(code);
  if (symbolAfter) {
    return `${digits}\u00a0${symbol}`;
  }
  return /[\p{L}.]$/u.test(symbol) ? `${symbol}\u00a0${digits}` : `${symbol}${digits}`;
}

// Formats a number in whole currency units, for figures that are not stored
// money: calculator results and unit prices. Extra decimals are rounded.
export function formatDecimalMoney(value: number, code: string, maxDecimals = 0, locale?: string): string {
  const { minorUnits } = currencyInfo(code);
  const digits = numberFormat(locale, {
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: Math.max(minorUnits, maxDecimals),
  }).format(Math.abs(value));
  return (value < 0 ? "−" : "") + withSymbol(digits, code);
}

// The decimal mark of the chosen number format: a point or a comma.
export function decimalSeparator(locale?: string): string {
  const part = numberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal");
  return part?.value ?? ".";
}

// Formats minor units as plain editable text: 123450 becomes "1234.50", or
// "1234,50" when the decimal mark is a comma.
export function toInputValue(minor: number, code: string, decimal = "."): string {
  const { minorUnits } = currencyInfo(code);
  const { negative, whole, fraction } = parts(minor, minorUnits);
  return `${negative ? "-" : ""}${whole}${fraction ? `${decimal}${fraction}` : ""}`;
}

// Turns a number as people write it into plain digits with a point: "1,234.5"
// becomes "1234.5". `decimal` is the expected decimal mark. The other mark only
// counts as grouping where it splits the digits correctly, so "12,50" is read
// as twelve and a half and never as 1250. Returns null when the text is not a
// number.
export function plainNumber(text: string, decimal = "."): string | null {
  const [, sign, body] = /^(-?)(.*)$/.exec(text.replace(/[\s'’]/g, "")) ?? [];
  if (!body) {
    return null;
  }
  const [mark, group] = decimal === "," ? [",", "\\."] : ["\\.", ","];

  // Groups of two digits are Indian lakhs and crores, as in 12,34,567.
  const grouped = new RegExp(`^[1-9]\\d{0,2}(?:${group}\\d{2,3})*${group}\\d{3}(?:${mark}\\d*)?$`);
  if (grouped.test(body)) {
    const ungrouped = body.replace(new RegExp(group, "g"), "");
    return sign + ungrouped.replace(",", ".");
  }
  return /^\d+(?:[.,]\d*)?$/.test(body) ? sign + body.replace(",", ".") : null;
}

// Reads what a person typed into minor units. Accepts grouping and a leading
// minus. Returns null when the text is not an amount, or has more decimal
// places than the currency allows.
export function parseMoney(text: string, code: string, decimal = "."): number | null {
  const { minorUnits } = currencyInfo(code);
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(plainNumber(text, decimal) ?? "");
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
