// Writing and reading amounts in the formats of different countries.
import { describe, expect, it } from "vitest";
import { currencies, formatDecimalMoney, formatMoney, formatRate, parseMoney, plainNumber, toInputValue } from "./money";

describe("formatMoney", () => {
  it("uses the minor units of each currency", () => {
    expect(formatMoney(123450, "INR", { locale: "en-IN" })).toBe("₹1,234.50");
    expect(formatMoney(1234, "JPY", { locale: "en-US" })).toBe("¥1,234");
    expect(formatMoney(1234567, "KWD", { locale: "en-US" })).toBe("KD\u00a01,234.567");
  });

  it("groups Indian amounts in lakhs", () => {
    expect(formatMoney(12345678900, "INR", { locale: "en-IN" })).toBe("₹12,34,56,789.00");
  });

  it("keeps the leading zero of small fractions", () => {
    expect(formatMoney(5, "USD", { locale: "en-US" })).toBe("$0.05");
  });

  it("shows a real minus sign and an optional plus", () => {
    expect(formatMoney(-2500, "USD", { locale: "en-US" })).toBe("−$25.00");
    expect(formatMoney(2500, "USD", { locale: "en-US", signed: true })).toBe("+$25.00");
  });
});

describe("symbol placement", () => {
  it("puts the symbol where the currency is normally written", () => {
    expect(formatMoney(123450, "PLN", { locale: "en-US" })).toBe("1,234.50\u00a0zł");
    expect(formatMoney(-123450, "SEK", { locale: "de-DE" })).toBe("−1.234,50\u00a0kr");
    expect(formatMoney(100, "CHF", { locale: "en-US" })).toBe("CHF\u00a01.00");
    expect(formatMoney(100, "USD", { locale: "en-US", bare: true })).toBe("1.00");
  });

  it("keeps the extra decimals of a unit price", () => {
    expect(formatDecimalMoney(246.1234, "USD", 4)).toBe("$246.1234");
    expect(formatDecimalMoney(-7, "USD")).toBe("−$7.00");
  });

  it("uses the same digits for the whole and the decimals", () => {
    expect(formatMoney(123450, "EGP", { locale: "ar-EG" })).toMatch(/1.?234.50/);
  });
});

describe("decimal commas", () => {
  it("never reads a decimal comma as grouping", () => {
    expect(parseMoney("12,50", "EUR")).toBe(1250);
    expect(parseMoney("12,50", "EUR", ",")).toBe(1250);
    expect(parseMoney("12,5", "EUR", ",")).toBe(1250);
    expect(plainNumber("0,015")).toBe("0.015");
  });

  it("follows the chosen format when the text could mean either", () => {
    expect(parseMoney("1.234", "EUR", ",")).toBe(123400);
    expect(parseMoney("1,234", "EUR", ".")).toBe(123400);
    expect(parseMoney("1.234", "KWD", ".")).toBe(1234);
    expect(parseMoney("1,234", "KWD", ",")).toBe(1234);
  });

  it("accepts the grouping of each format", () => {
    expect(parseMoney("1.234.567,89", "EUR", ",")).toBe(123456789);
    expect(parseMoney("1 234 567,89", "EUR", ",")).toBe(123456789);
    expect(parseMoney("1’234’567.89", "CHF")).toBe(123456789);
    expect(parseMoney("12,34,567.89", "INR")).toBe(123456789);
  });

  it("refuses marks that do not add up", () => {
    expect(parseMoney("1,23,4", "INR")).toBeNull();
    expect(parseMoney("1.234,50", "EUR")).toBeNull();
    expect(parseMoney("1234,567", "USD")).toBeNull();
  });

  it("round trips through an editable value", () => {
    expect(toInputValue(1234, "KWD", ",")).toBe("1,234");
    expect(parseMoney(toInputValue(1234, "KWD", ","), "KWD", ",")).toBe(1234);
  });
});

describe("parseMoney", () => {
  it("reads typed amounts into minor units", () => {
    expect(parseMoney("1,234.5", "INR")).toBe(123450);
    expect(parseMoney("1234", "INR")).toBe(123400);
    expect(parseMoney("0.07", "USD")).toBe(7);
    expect(parseMoney("-12.30", "USD")).toBe(-1230);
    expect(parseMoney("500", "JPY")).toBe(500);
  });

  it("does not suffer from binary rounding", () => {
    // 0.1 + 0.2 and 1.15 * 100 both go wrong with floating point.
    expect(parseMoney("0.30", "USD")).toBe(30);
    expect(parseMoney("1.15", "USD")).toBe(115);
    expect(parseMoney("4.35", "USD")).toBe(435);
  });

  it("rejects text that is not an amount", () => {
    expect(parseMoney("", "INR")).toBeNull();
    expect(parseMoney("abc", "INR")).toBeNull();
    expect(parseMoney("1.2.3", "INR")).toBeNull();
  });

  it("rejects more decimals than the currency has", () => {
    expect(parseMoney("1.234", "INR")).toBeNull();
    expect(parseMoney("1.5", "JPY")).toBeNull();
    expect(parseMoney("1.234", "KWD")).toBe(1234);
  });
});

describe("toInputValue", () => {
  it("round trips through parseMoney", () => {
    for (const [minor, code] of [[123450, "INR"], [-7, "USD"], [500, "JPY"], [1001, "KWD"]] as const) {
      expect(parseMoney(toInputValue(minor, code), code)).toBe(minor);
    }
  });
});

describe("formatRate", () => {
  it("shows hundredths of a percent", () => {
    expect(formatRate(2550)).toBe("25.5%");
    expect(formatRate(7500)).toBe("75%");
    expect(formatRate(-500)).toBe("-5%");
  });
});

describe("currency catalogue", () => {
  it("has unique three letter codes", () => {
    const codes = currencies.map((currency) => currency.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.every((code) => /^[A-Z]{3}$/.test(code))).toBe(true);
  });

  it("gives every currency a name, a symbol and a precision", () => {
    for (const currency of currencies) {
      expect(currency.name.length, currency.code).toBeGreaterThan(0);
      expect(currency.symbol.length, currency.code).toBeGreaterThan(0);
      expect([0, 2, 3], currency.code).toContain(currency.minorUnits);
      // Right-to-left symbols rearrange the digits next to them.
      expect(currency.symbol, currency.code).not.toMatch(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/);
    }
  });
});
