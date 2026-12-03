// Date helpers. Dates are plain `YYYY-MM-DD` strings everywhere, which keeps
// time zones out of the picture: a transaction dated the 3rd stays on the 3rd.

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function toIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Parses an ISO date at local midnight.
export function fromIso(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function today(): string {
  return toIso(new Date());
}

export function addDays(iso: string, days: number): string {
  const date = fromIso(iso);
  date.setDate(date.getDate() + days);
  return toIso(date);
}

// First day of the month `offset` months away from the one containing `iso`.
export function startOfMonth(iso: string, offset = 0): string {
  const date = fromIso(iso);
  return toIso(new Date(date.getFullYear(), date.getMonth() + offset, 1));
}

export function endOfMonth(iso: string, offset = 0): string {
  const date = fromIso(iso);
  return toIso(new Date(date.getFullYear(), date.getMonth() + offset + 1, 0));
}

// Whole months from `from` to `to`, rounded up, never less than zero.
export function monthsBetween(from: string, to: string): number {
  const start = fromIso(from);
  const end = fromIso(to);
  const months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
  return Math.max(0, end.getDate() > start.getDate() ? months + 1 : months);
}

export interface DateRange {
  from: string;
  to: string;
}

export type RangePreset =
  | "this_month"
  | "previous_month"
  | "last_3_months"
  | "last_6_months"
  | "this_year"
  | "previous_year"
  | "this_financial_year"
  | "previous_financial_year";

export const rangePresets: { id: RangePreset; label: string }[] = [
  { id: "this_month", label: "This month" },
  { id: "previous_month", label: "Previous month" },
  { id: "last_3_months", label: "Last 3 months" },
  { id: "last_6_months", label: "Last 6 months" },
  { id: "this_year", label: "This year" },
  { id: "previous_year", label: "Previous year" },
  { id: "this_financial_year", label: "This financial year" },
  { id: "previous_financial_year", label: "Previous financial year" },
];

// Display preferences. They are set once by the preferences provider when
// the settings load, and again whenever the user changes them. Keeping them
// here means every screen formats dates the same way without passing the
// choice through each component.
export type DateStyle = "locale" | "dmy" | "mdy" | "ymd";

let dateStyle: DateStyle = "locale";
let financialYearStartMonth = 4;

export function setDateStyle(style: DateStyle) {
  dateStyle = style;
}

// `month` is 1 for January through 12 for December.
export function setFinancialYearStart(month: number) {
  financialYearStartMonth = month >= 1 && month <= 12 ? month : 4;
}

// The financial year containing `reference`, shifted by `offset` years.
// With an April start, 3 December 2026 falls in 1 April 2026 to 31 March 2027.
export function financialYearRange(reference = today(), offset = 0): DateRange {
  const date = fromIso(reference);
  const startMonth = financialYearStartMonth - 1;
  const startYear = (date.getMonth() >= startMonth ? date.getFullYear() : date.getFullYear() - 1) + offset;
  return {
    from: toIso(new Date(startYear, startMonth, 1)),
    to: toIso(new Date(startYear + 1, startMonth, 0)),
  };
}

// Resolves a preset to concrete dates, relative to `reference`.
export function presetRange(preset: RangePreset, reference = today()): DateRange {
  const year = fromIso(reference).getFullYear();
  switch (preset) {
    case "this_month":
      return { from: startOfMonth(reference), to: endOfMonth(reference) };
    case "previous_month":
      return { from: startOfMonth(reference, -1), to: endOfMonth(reference, -1) };
    case "last_3_months":
      return { from: startOfMonth(reference, -2), to: endOfMonth(reference) };
    case "last_6_months":
      return { from: startOfMonth(reference, -5), to: endOfMonth(reference) };
    case "this_year":
      return { from: `${year}-01-01`, to: `${year}-12-31` };
    case "previous_year":
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case "this_financial_year":
      return financialYearRange(reference);
    case "previous_financial_year":
      return financialYearRange(reference, -1);
  }
}

// Formats a date in the style chosen in Settings. The default follows the
// locale and reads like "3 Dec 2026".
export function formatDate(iso: string, locale?: string): string {
  const [year, month, day] = iso.split("-");
  switch (dateStyle) {
    case "dmy":
      return `${day}/${month}/${year}`;
    case "mdy":
      return `${month}/${day}/${year}`;
    case "ymd":
      return iso;
    case "locale":
      return fromIso(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  }
}

// "Dec 2026" from either a full date or a `YYYY-MM` month.
export function formatMonth(iso: string, locale?: string): string {
  const date = fromIso(iso.length === 7 ? `${iso}-01` : iso);
  return date.toLocaleDateString(locale, { month: "short", year: "numeric" });
}
