// Turns mapped CSV rows into entries ready to import.
//
// Nothing in this file touches the database. It only checks each row against
// the accounts and categories that exist and explains what is wrong with the
// rows it cannot use, so the preview can show problems before anything is saved.
import { z } from "zod";
import type { Account, Category, TransactionInput, TransactionKind } from "@/lib/api";
import { parseMoney } from "@/lib/money";
import { unguardCell } from "@/lib/spreadsheet";

const recordId = z.number().int().positive();

// The shape every imported entry must have before it is offered for import.
// Looking up accounts and categories by name happens first, in
// buildImportRows, because that needs the user's own data. This schema then
// checks the assembled entry as a whole, with messages written for the
// preview table. The backend validates everything again on import.
export const importedEntrySchema = z
  .object({
    id: z.null(),
    kind: z.enum(["income", "expense", "transfer"]),
    title: z
      .string()
      .trim()
      .min(1, "The title is empty.")
      .max(200, "The title is longer than 200 characters."),
    amount: z
      .number()
      .int("The amount has more decimal places than the currency allows.")
      .positive("The amount must be greater than zero.")
      .max(Number.MAX_SAFE_INTEGER, "The amount is too large."),
    accountId: recordId,
    toAccountId: recordId.nullable(),
    categoryId: recordId.nullable(),
    counterparty: z.string().max(200, "The payee is longer than 200 characters.").nullable(),
    paymentMethod: z.string().max(100, "The payment method is longer than 100 characters.").nullable(),
    occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "The date is not valid."),
    notes: z.string().max(2000, "The notes are longer than 2,000 characters.").nullable(),
    grossAmount: z.null(),
    tags: z
      .array(z.string().min(1).max(50, "A tag is longer than 50 characters."))
      .max(20, "A row can have up to 20 tags."),
  })
  .superRefine((entry, context) => {
    const problem = (message: string) => context.addIssue({ code: "custom", message });

    if (entry.kind === "transfer") {
      if (entry.toAccountId === null) {
        problem("A transfer needs a destination account that exists.");
      } else if (entry.toAccountId === entry.accountId) {
        problem("A transfer needs two different accounts.");
      }
      if (entry.categoryId !== null) {
        problem("Transfers do not have a category.");
      }
    } else if (entry.toAccountId !== null) {
      problem("Only transfers have a destination account.");
    }
  });

// The pieces of an entry a CSV column can be mapped to.
export const importFields = [
  { id: "date", label: "Date", required: true },
  { id: "title", label: "Title", required: true },
  { id: "amount", label: "Amount", required: true },
  { id: "kind", label: "Type", required: false },
  { id: "account", label: "Account", required: false },
  { id: "toAccount", label: "To account (transfers)", required: false },
  { id: "category", label: "Category", required: false },
  { id: "counterparty", label: "Paid to or received from", required: false },
  { id: "paymentMethod", label: "Payment method", required: false },
  { id: "tags", label: "Tags", required: false },
  { id: "notes", label: "Notes", required: false },
] as const;

export type ImportField = (typeof importFields)[number]["id"];

// Which CSV column feeds each field. A missing key means "not in the file".
export type ColumnMapping = Partial<Record<ImportField, number>>;

export type DateFormat = "ymd" | "dmy" | "mdy";

export interface ImportOptions {
  mapping: ColumnMapping;
  dateFormat: DateFormat;
  // True when the amount column holds minor units, as Ledgerly's export does.
  amountInMinorUnits: boolean;
  // Used when the file has no type column. "sign" reads negatives as spending.
  defaultKind: "expense" | "income" | "sign";
  // Used when the file has no account column, or a row leaves it blank.
  defaultAccountId: number | null;
}

export interface ImportRow {
  // Line number in the file, counting the header as line 1.
  line: number;
  // The entry to import, or null when the row has a problem.
  input: TransactionInput | null;
  error: string | null;
}

// Header names we recognise, including the ones Ledgerly writes on export.
const headerHints: Record<ImportField, string[]> = {
  date: ["date", "transaction date", "value date", "posted"],
  title: ["title", "description", "narration", "details", "particulars"],
  amount: ["amount", "amount_minor_units", "value"],
  kind: ["type", "kind"],
  account: ["account"],
  toAccount: ["to_account", "to account", "destination"],
  category: ["category"],
  counterparty: ["counterparty", "payee", "merchant", "source"],
  paymentMethod: ["payment_method", "payment method", "mode"],
  tags: ["tags", "labels"],
  notes: ["notes", "note", "remarks", "memo"],
};

// Proposes a mapping by matching header names. The user can change it.
export function guessMapping(header: string[]): ColumnMapping {
  const names = header.map((name) => name.trim().toLowerCase());
  const mapping: ColumnMapping = {};
  for (const field of importFields) {
    const index = names.findIndex((name) => headerHints[field.id].includes(name));
    if (index >= 0) {
      mapping[field.id] = index;
    }
  }
  return mapping;
}

// Reads a date in the chosen layout and returns it as `YYYY-MM-DD`.
export function parseDate(text: string, format: DateFormat): string | null {
  const parts = text.trim().split(/[-/.]/).map((part) => part.trim());
  if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) {
    return null;
  }

  const [first, second, third] = parts.map(Number);
  const [year, month, day] =
    format === "ymd" ? [first, second, third] : format === "dmy" ? [third, second, first] : [third, first, second];

  // Building a real date catches impossible ones such as 30 February.
  const date = new Date(year, month - 1, day);
  if (year < 1900 || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseKind(text: string): TransactionKind | null {
  const value = text.trim().toLowerCase();
  if (["income", "credit", "cr", "deposit"].includes(value)) {
    return "income";
  }
  if (["expense", "debit", "dr", "withdrawal"].includes(value)) {
    return "expense";
  }
  return value === "transfer" ? "transfer" : null;
}

// Checks every data row and builds the entries that can be imported.
export function buildImportRows(
  dataRows: string[][],
  options: ImportOptions,
  accounts: Account[],
  categories: Category[],
): ImportRow[] {
  const { mapping } = options;
  const cell = (row: string[], field: ImportField) => {
    const index = mapping[field];
    return index === undefined ? "" : unguardCell((row[index] ?? "").trim());
  };
  const accountNamed = (name: string) =>
    accounts.find((account) => account.name.toLowerCase() === name.toLowerCase());

  return dataRows.map((row, index) => {
    const line = index + 2;
    const fail = (error: string): ImportRow => ({ line, input: null, error });

    const occurredOn = parseDate(cell(row, "date"), options.dateFormat);
    if (!occurredOn) {
      return fail(`"${cell(row, "date")}" is not a date in the chosen format.`);
    }
    const accountName = cell(row, "account");
    const account = accountName
      ? accountNamed(accountName)
      : accounts.find((candidate) => candidate.id === options.defaultAccountId);
    if (!account) {
      return fail(accountName ? `There is no account called "${accountName}".` : "Choose an account for rows without one.");
    }

    // Statements write amounts with currency symbols and brackets for negatives.
    const rawAmount = cell(row, "amount").replace(/[^\d.,()-]/g, "");
    const bracketed = /^\(.*\)$/.test(rawAmount);
    const amountText = rawAmount.replace(/[()]/g, "");
    const signed = options.amountInMinorUnits
      ? /^-?\d+$/.test(amountText)
        ? Number(amountText)
        : null
      : parseMoney(amountText, account.currency);
    if (signed === null) {
      return fail(`"${cell(row, "amount")}" is not a usable amount in ${account.currency}.`);
    }
    const negative = bracketed || signed < 0;

    let kind: TransactionKind;
    if (mapping.kind !== undefined) {
      const parsed = parseKind(cell(row, "kind"));
      if (!parsed) {
        return fail(`"${cell(row, "kind")}" is not income, expense or transfer.`);
      }
      kind = parsed;
    } else if (options.defaultKind === "sign") {
      kind = negative ? "expense" : "income";
    } else {
      kind = options.defaultKind;
    }

    let toAccountId: number | null = null;
    if (kind === "transfer") {
      // A missing or identical destination is reported by the schema below.
      const target = accountNamed(cell(row, "toAccount"));
      if (target && target.currency !== account.currency) {
        return fail("Transfers between currencies cannot be imported.");
      }
      toAccountId = target?.id ?? null;
    }

    let categoryId: number | null = null;
    const categoryName = cell(row, "category");
    if (categoryName && kind !== "transfer") {
      const category = categories.find(
        (candidate) => candidate.kind === kind && candidate.name.toLowerCase() === categoryName.toLowerCase(),
      );
      if (!category) {
        return fail(`There is no ${kind} category called "${categoryName}".`);
      }
      categoryId = category.id;
    }

    const checked = importedEntrySchema.safeParse({
      id: null,
      kind,
      title: cell(row, "title"),
      amount: Math.abs(signed),
      accountId: account.id,
      toAccountId,
      categoryId,
      counterparty: cell(row, "counterparty") || null,
      paymentMethod: cell(row, "paymentMethod") || null,
      occurredOn,
      notes: cell(row, "notes") || null,
      grossAmount: null,
      tags: cell(row, "tags").split(/[;,]/).map((tag) => tag.trim()).filter(Boolean),
    });
    if (!checked.success) {
      // One clear reason per row is easier to act on than a list.
      return fail(checked.error.issues[0].message);
    }
    const input: TransactionInput = checked.data;
    return { line, error: null, input };
  });
}
