// Reading CSV files, and turning their rows into entries.
import { describe, expect, it } from "vitest";
import type { Account, Category } from "@/lib/api";
import { detectDelimiter, parseCsv } from "./csv";
import { buildImportRows, guessMapping, importedEntrySchema, parseDate } from "./csv-import";
import type { ImportOptions } from "./csv-import";

describe("parseCsv", () => {
  it("splits plain rows", () => {
    expect(parseCsv("a,b,c\n1,2,3\n")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
  });

  it("keeps commas and line breaks inside quoted fields", () => {
    expect(parseCsv('title,notes\n"Rent, March","line one\nline two"')).toEqual([
      ["title", "notes"],
      ["Rent, March", "line one\nline two"],
    ]);
  });

  it("reads doubled quotes as one quote", () => {
    expect(parseCsv('"He said ""hi""",x')).toEqual([['He said "hi"', "x"]]);
  });

  it("handles Windows line endings and a byte order mark", () => {
    expect(parseCsv("﻿a,b\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("keeps empty fields and drops blank lines", () => {
    expect(parseCsv("a,,c\n\n,,\n1,2,")).toEqual([["a", "", "c"], ["1", "2", ""]]);
  });

  it("supports other delimiters", () => {
    expect(detectDelimiter("date;title;amount\n1;2;3")).toBe(";");
    expect(parseCsv("a;b\n1;2", ";")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("parseDate", () => {
  it("reads the three supported layouts", () => {
    expect(parseDate("2026-03-05", "ymd")).toBe("2026-03-05");
    expect(parseDate("05/03/2026", "dmy")).toBe("2026-03-05");
    expect(parseDate("3/5/2026", "mdy")).toBe("2026-03-05");
  });

  it("rejects impossible dates", () => {
    expect(parseDate("30/02/2026", "dmy")).toBeNull();
    expect(parseDate("yesterday", "ymd")).toBeNull();
  });
});

describe("importedEntrySchema", () => {
  const entry = {
    id: null,
    kind: "expense",
    title: "  Vegetables  ",
    amount: 12550,
    accountId: 1,
    toAccountId: null,
    categoryId: 10,
    counterparty: null,
    paymentMethod: null,
    occurredOn: "2026-03-05",
    notes: null,
    grossAmount: null,
    tags: ["market"],
  };
  const firstProblem = (candidate: unknown) => {
    const result = importedEntrySchema.safeParse(candidate);
    return result.success ? null : result.error.issues[0].message;
  };

  it("accepts a complete entry and trims its title", () => {
    const result = importedEntrySchema.safeParse(entry);
    expect(result.success && result.data.title).toBe("Vegetables");
  });

  it("rejects blank titles and amounts that are not positive whole minor units", () => {
    expect(firstProblem({ ...entry, title: "   " })).toBe("The title is empty.");
    expect(firstProblem({ ...entry, amount: 0 })).toBe("The amount must be greater than zero.");
    expect(firstProblem({ ...entry, amount: -5 })).toBe("The amount must be greater than zero.");
    expect(firstProblem({ ...entry, amount: 12.5 })).toBe(
      "The amount has more decimal places than the currency allows.",
    );
  });

  it("rejects dates that are not in ISO form and unknown types", () => {
    expect(firstProblem({ ...entry, occurredOn: "05/03/2026" })).toBe("The date is not valid.");
    expect(firstProblem({ ...entry, kind: "refund" })).not.toBeNull();
  });

  it("applies the transfer rules", () => {
    const transfer = { ...entry, kind: "transfer", categoryId: null, toAccountId: 2 };
    expect(firstProblem(transfer)).toBeNull();
    expect(firstProblem({ ...transfer, toAccountId: null })).toBe(
      "A transfer needs a destination account that exists.",
    );
    expect(firstProblem({ ...transfer, toAccountId: 1 })).toBe("A transfer needs two different accounts.");
    expect(firstProblem({ ...transfer, categoryId: 10 })).toBe("Transfers do not have a category.");
    expect(firstProblem({ ...entry, toAccountId: 2 })).toBe("Only transfers have a destination account.");
  });

  it("limits the number of tags", () => {
    const tags = Array.from({ length: 21 }, (_, index) => `tag${index}`);
    expect(firstProblem({ ...entry, tags })).toBe("A row can have up to 20 tags.");
  });
});

describe("buildImportRows", () => {
  const account = (id: number, name: string, currency: string): Account => ({
    id,
    name,
    kind: "savings",
    currency,
    openingBalance: 0,
    openingDate: "2026-01-01",
    institution: null,
    description: null,
    archived: false,
    balance: 0,
  });
  const accounts = [account(1, "Bank", "INR"), account(2, "Wallet", "INR"), account(3, "Card", "USD")];
  const categories: Category[] = [
    { id: 10, name: "Groceries", kind: "expense", parentId: null, archived: false },
    { id: 11, name: "Salary", kind: "income", parentId: null, archived: false },
  ];

  const header = ["date", "type", "title", "amount", "account", "to_account", "category"];
  const options: ImportOptions = {
    mapping: guessMapping(header),
    dateFormat: "ymd",
    amountInMinorUnits: false,
    defaultKind: "expense",
    defaultAccountId: 1,
  };

  it("maps Ledgerly's own header names", () => {
    expect(options.mapping).toEqual({ date: 0, kind: 1, title: 2, amount: 3, account: 4, toAccount: 5, category: 6 });
  });

  it("builds entries in minor units", () => {
    const [row] = buildImportRows(
      [["2026-03-05", "expense", "Vegetables", "1,234.50", "bank", "", "groceries"]],
      options,
      accounts,
      categories,
    );
    expect(row.error).toBeNull();
    expect(row.input).toMatchObject({ kind: "expense", amount: 123450, accountId: 1, categoryId: 10 });
  });

  it("explains rows it cannot use", () => {
    const rows = buildImportRows(
      [
        ["05/03/2026", "expense", "Bad date", "10", "Bank", "", ""],
        ["2026-03-05", "expense", "Bad amount", "ten", "Bank", "", ""],
        ["2026-03-05", "expense", "Unknown account", "10", "Nowhere", "", ""],
        ["2026-03-05", "expense", "Wrong category type", "10", "Bank", "", "Salary"],
        ["2026-03-05", "transfer", "Across currencies", "10", "Bank", "Card", ""],
        ["2026-03-05", "transfer", "Fine", "10", "Bank", "Wallet", ""],
      ],
      options,
      accounts,
      categories,
    );
    expect(rows.map((row) => row.error === null)).toEqual([false, false, false, false, false, true]);
    expect(rows[0].line).toBe(2);
    expect(rows[5].input?.toAccountId).toBe(2);
  });

  it("reports an empty title and a zero amount through the schema", () => {
    const rows = buildImportRows(
      [
        ["2026-03-05", "expense", "", "10", "Bank", "", ""],
        ["2026-03-05", "expense", "Nothing", "0", "Bank", "", ""],
        ["2026-03-05", "transfer", "To itself", "10", "Bank", "Bank", ""],
        ["2026-03-05", "transfer", "To nowhere", "10", "Bank", "Elsewhere", ""],
      ],
      options,
      accounts,
      categories,
    );
    expect(rows.map((row) => row.error)).toEqual([
      "The title is empty.",
      "The amount must be greater than zero.",
      "A transfer needs two different accounts.",
      "A transfer needs a destination account that exists.",
    ]);
  });

  it("reads the sign when there is no type column", () => {
    const rows = buildImportRows(
      [["2026-03-05", "Coffee", "-250"], ["2026-03-06", "Refund", "250"], ["2026-03-07", "Fee", "(99)"]],
      { ...options, mapping: { date: 0, title: 1, amount: 2 }, defaultKind: "sign", amountInMinorUnits: true },
      accounts,
      categories,
    );
    expect(rows.map((row) => [row.input?.kind, row.input?.amount])).toEqual([
      ["expense", 250],
      ["income", 250],
      ["expense", 99],
    ]);
  });
});
