// Turning CSV rows into trades, including files Ledgerly exported itself.
import { describe, expect, it } from "vitest";
import { parseCsv } from "@/features/transactions/csv";
import { buildTradeRows, guessTradeMapping, parseTradeDate } from "./trades-import";
import type { TradeImportOptions } from "./trades-import";

// The header line Ledgerly writes when it exports trades.
const exportHeader = [
  "asset",
  "type",
  "symbol",
  "currency",
  "date",
  "side",
  "quantity",
  "unit_price",
  "fees_minor_units",
  "notes",
];

function options(overrides: Partial<TradeImportOptions> = {}): TradeImportOptions {
  return {
    mapping: guessTradeMapping(exportHeader),
    dateLayout: "ymd",
    feesInMinorUnits: true,
    defaultKind: "stock",
    defaultCurrency: "INR",
    ...overrides,
  };
}

describe("guessTradeMapping", () => {
  it("recognises every column of Ledgerly's own export", () => {
    expect(guessTradeMapping(exportHeader)).toEqual({
      asset: 0,
      kind: 1,
      symbol: 2,
      currency: 3,
      date: 4,
      side: 5,
      quantity: 6,
      unitPrice: 7,
      fees: 8,
      notes: 9,
    });
  });

  it("recognises common broker headings", () => {
    const mapping = guessTradeMapping(["Trade Date", "Scheme", "Units", "NAV", "Action"]);
    expect(mapping).toEqual({ date: 0, asset: 1, quantity: 2, unitPrice: 3, side: 4 });
  });
});

describe("parseTradeDate", () => {
  it("reads each layout", () => {
    expect(parseTradeDate("2026-03-05", "ymd")).toBe("2026-03-05");
    expect(parseTradeDate("05/03/2026", "dmy")).toBe("2026-03-05");
    expect(parseTradeDate("03/05/2026", "mdy")).toBe("2026-03-05");
  });

  it("rejects impossible dates", () => {
    expect(parseTradeDate("30/02/2026", "dmy")).toBeNull();
    expect(parseTradeDate("soon", "ymd")).toBeNull();
  });
});

describe("buildTradeRows", () => {
  it("reads an exported file back unchanged", () => {
    const text = `${exportHeader.join(",")}\nIndex fund,mutual_fund,,INR,2026-01-10,buy,2.5,100.1,1500,First purchase\n`;
    const [, ...rows] = parseCsv(text);

    expect(buildTradeRows(rows, options())).toEqual([
      {
        line: 2,
        error: null,
        input: {
          assetName: "Index fund",
          kind: "mutual_fund",
          symbol: null,
          currency: "INR",
          side: "buy",
          quantity: "2.5",
          unitPrice: "100.1",
          fees: 1500,
          tradedOn: "2026-01-10",
          notes: "First purchase",
        },
      },
    ]);
  });

  it("fills in defaults when the file has only the required columns", () => {
    const header = ["Scheme", "Trade Date", "Units", "NAV"];
    const rows = [["Gold bond", "05/03/2026", "1,000", "6,250.50"]];
    const checked = buildTradeRows(
      rows,
      options({ mapping: guessTradeMapping(header), dateLayout: "dmy", defaultKind: "gold", defaultCurrency: "USD" }),
    );

    expect(checked[0].input).toMatchObject({
      kind: "gold",
      currency: "USD",
      side: "buy",
      quantity: "1000",
      unitPrice: "6250.50",
      fees: 0,
      tradedOn: "2026-03-05",
    });
  });

  it("reads decimal fees in the currency of the row", () => {
    const rows = [["Acme", "stock", "ACME", "INR", "2026-01-10", "Sold", "4", "120", "12.50", ""]];
    const checked = buildTradeRows(rows, options({ feesInMinorUnits: false }));
    expect(checked[0].input).toMatchObject({ side: "sell", fees: 1250 });
  });

  it("explains what is wrong with a row", () => {
    const row = (changes: Record<number, string>) => {
      const cells = ["Acme", "stock", "", "INR", "2026-01-10", "buy", "4", "120", "0", ""];
      for (const [index, value] of Object.entries(changes)) {
        cells[Number(index)] = value;
      }
      return cells;
    };
    const errorFor = (changes: Record<number, string>) =>
      buildTradeRows([row(changes)], options())[0].error;

    expect(errorFor({ 0: " " })).toBe("The asset name is missing.");
    expect(errorFor({ 1: "painting" })).toBe("The asset type is not one Ledgerly knows.");
    expect(errorFor({ 3: "ZZZ" })).toBe("The currency is not a known three letter code.");
    expect(errorFor({ 4: "10/01/2026" })).toBe("The date is missing or does not match the chosen date layout.");
    expect(errorFor({ 5: "hold" })).toBe("The side must say buy or sell.");
    expect(errorFor({ 6: "-4" })).toBe("The quantity must be a plain number, such as 12 or 0.015.");
    expect(errorFor({ 6: "0" })).toBe("The quantity must be greater than zero.");
    expect(errorFor({ 7: "abc" })).toBe("The unit price must be a plain number, such as 12 or 0.015.");
    expect(errorFor({ 8: "1.5" })).toBe("The fees are not a valid amount.");
    expect(errorFor({ 8: "-10" })).toBe("Fees cannot be negative.");
    expect(errorFor({})).toBeNull();
  });

  it("numbers lines from the header", () => {
    const rows = [
      ["Acme", "stock", "", "INR", "2026-01-10", "buy", "4", "120", "0", ""],
      ["", "stock", "", "INR", "2026-01-11", "buy", "4", "120", "0", ""],
    ];
    expect(buildTradeRows(rows, options()).map((checked) => checked.line)).toEqual([2, 3]);
  });
});
