import { describe, expect, it } from "vitest";
import { currencies, formatMoney, formatRate, parseMoney, toInputValue } from "./money";

describe("formatMoney", () => {
  it("uses the minor units of each currency", () => {
    expect(formatMoney(123450, "INR", { locale: "en-IN" })).toBe("₹1,234.50");
    expect(formatMoney(1234, "JPY", { locale: "en-US" })).toBe("¥1,234");
    expect(formatMoney(1234567, "KWD", { locale: "en-US" })).toBe("KD1,234.567");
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
});
