// A stand-in for the Rust backend, for end-to-end tests only.
//
// The real app reaches the backend through window.__TAURI_INTERNALS__.invoke.
// `installFakeBackend` runs inside the page before the app starts and puts an
// in-memory fake there instead. It answers the read commands with a small,
// fixed set of sample records, handles the few writes the tests exercise, and
// records every call so a test can check what the interface sent.
//
// A command the fake does not know is rejected and listed under `unknown`,
// so a screen that starts calling something new fails loudly here.
import type { Page } from "@playwright/test";

export interface FakeOptions {
  // What the vault looks like when the app starts.
  vault: "new" | "locked" | "open";
  encrypted: boolean;
  // Saved settings, as the backend would return them.
  settings: Record<string, string>;
  // What the operating system says about notification permission.
  notificationPermission: "default" | "granted" | "denied";
  // How long each command takes to answer, in milliseconds.
  delay: number;
}

export interface RecordedCall {
  command: string;
  args: Record<string, unknown>;
}

// What the fake leaves on the window for tests to read back.
export interface FakeState {
  calls: RecordedCall[];
  unknown: string[];
  // Titles of notifications the app raised.
  notifications: string[];
}

declare global {
  interface Window {
    __ledgerlyFake: FakeState;
    __TAURI_INTERNALS__: unknown;
  }
}

// The passphrase the fake accepts when unlocking.
export const TEST_PASSPHRASE = "correct horse battery";

const defaults: FakeOptions = {
  vault: "open",
  encrypted: false,
  settings: { default_currency: "INR", number_locale: "en-IN" },
  notificationPermission: "default",
  delay: 0,
};

// Installs the fake before any page script runs. Call it before page.goto.
export async function installFakeBackend(page: Page, options: Partial<FakeOptions> = {}) {
  await page.addInitScript(fakeBackend, {
    ...defaults,
    ...options,
    // Settings given by a test are added to the defaults, not swapped for them.
    settings: { ...defaults.settings, ...options.settings },
    passphrase: TEST_PASSPHRASE,
  });
}

// Everything the app has asked the backend so far, for one command.
export async function callsTo(page: Page, command: string): Promise<RecordedCall[]> {
  return page.evaluate(
    (name) => window.__ledgerlyFake.calls.filter((call) => call.command === name),
    command,
  );
}

export async function fakeState(page: Page): Promise<FakeState> {
  return page.evaluate(() => window.__ledgerlyFake);
}

// This function is serialised and run in the browser, so it cannot use
// anything from the surrounding file.
function fakeBackend(options: FakeOptions & { passphrase: string }) {
  const pad = (value: number) => String(value).padStart(2, "0");
  const iso = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  // A date `days` away from today, so the sample data never goes stale.
  const day = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return iso(date);
  };
  // The month `back` months ago, as YYYY-MM.
  const month = (back: number) => {
    const now = new Date();
    return iso(new Date(now.getFullYear(), now.getMonth() - back, 1)).slice(0, 7);
  };

  const fake: FakeState = { calls: [], unknown: [], notifications: [] };
  window.__ledgerlyFake = fake;

  // The notification API the Tauri plugin calls into. A plain function is
  // used, not a class, so nothing here depends on compiler helpers that would
  // be missing once this code is copied into the page.
  function FakeNotification(title: string) {
    fake.notifications.push(title);
  }
  FakeNotification.permission = options.notificationPermission;
  FakeNotification.requestPermission = async () => {
    // Asking turns "not decided yet" into a refusal, as a cautious user would.
    if (FakeNotification.permission === "default") {
      FakeNotification.permission = "denied";
    }
    return FakeNotification.permission;
  };
  Object.defineProperty(window, "Notification", { value: FakeNotification, writable: true });

  let vaultState = options.vault;
  let encrypted = options.encrypted;
  const settings = { ...options.settings };
  const status = () => ({ state: vaultState, encrypted });

  const accounts = [
    { id: 1, name: "Salary account", kind: "savings", currency: "INR", openingBalance: 12500000, openingDate: day(-300), institution: "State Bank", description: null, archived: false, balance: 18432550 },
    { id: 2, name: "Wallet cash", kind: "cash", currency: "INR", openingBalance: 500000, openingDate: day(-300), institution: null, description: null, archived: false, balance: 342000 },
    { id: 3, name: "Credit card", kind: "credit_card", currency: "INR", openingBalance: 0, openingDate: day(-300), institution: "HDFC", description: null, archived: false, balance: -1865000 },
    { id: 4, name: "Travel card", kind: "wallet", currency: "USD", openingBalance: 50000, openingDate: day(-300), institution: null, description: null, archived: false, balance: 41250 },
    { id: 5, name: "Ravi", kind: "person", currency: "INR", openingBalance: 0, openingDate: day(-30), institution: null, description: null, archived: false, balance: 300000 },
    { id: 6, name: "Home loan", kind: "loan", currency: "INR", openingBalance: -250000000, openingDate: day(-300), institution: "SBI", description: null, archived: false, balance: -248160000 },
  ];

  const categories = [
    { id: 1, name: "Salary", kind: "income", parentId: null, archived: false },
    { id: 2, name: "Freelance", kind: "income", parentId: null, archived: false },
    { id: 9, name: "Housing", kind: "expense", parentId: null, archived: false },
    { id: 10, name: "Groceries", kind: "expense", parentId: null, archived: false },
    { id: 26, name: "Vegetables", kind: "expense", parentId: 10, archived: false },
    { id: 11, name: "Restaurants", kind: "expense", parentId: null, archived: false },
    { id: 14, name: "Utilities", kind: "expense", parentId: null, archived: false },
  ];

  const entry = (
    id: number,
    kind: string,
    title: string,
    amount: number,
    categoryId: number | null,
    occurredOn: string,
    accountId = 1,
    extra: Record<string, unknown> = {},
  ) => {
    const account = accounts[accountId - 1];
    const category = categories.find((item) => item.id === categoryId);
    const target = typeof extra.toAccountId === "number" ? accounts[extra.toAccountId - 1] : kind === "transfer" ? accounts[1] : null;
    return {
      id,
      kind,
      title,
      amount,
      currency: account.currency,
      accountId,
      accountName: account.name,
      toAccountId: target ? target.id : null,
      toAccountName: target ? target.name : null,
      categoryId,
      categoryName: category ? category.name : null,
      counterparty: null,
      paymentMethod: null,
      occurredOn,
      notes: null,
      grossAmount: null,
      recurringId: null,
      tags: [],
      attachmentCount: 0,
      interest: 0,
      accountKind: account.kind,
      toAccountKind: target ? target.kind : null,
      splits: [],
      ...extra,
    };
  };

  const transactions = [
    entry(1, "income", "Monthly salary", 8500000, 1, day(-2)),
    entry(2, "expense", "Rent", 2500000, 9, day(-1)),
    entry(3, "expense", "Weekly groceries", 345050, 10, day(-1)),
    entry(4, "transfer", "Cash withdrawal", 500000, null, day(-1)),
    entry(5, "expense", "Dinner with family", 228000, 11, day(0), 3),
    entry(6, "expense", "Airport coffee", 875, 11, day(-5), 4),
    entry(7, "refund", "Returned shoes", 129900, 11, day(-3), 3),
    entry(8, "expense", "Supermarket", 250000, null, day(-3), 3, {
      splits: [
        { categoryId: 10, categoryName: "Groceries", amount: 145000, note: null },
        { categoryId: 9, categoryName: "Housing", amount: 105000, note: null },
      ],
    }),
    entry(9, "emi", "Home loan EMI", 1840000, 9, day(-4), 1, { toAccountId: 6, interest: 1600000 }),
    entry(10, "transfer", "Money to Ravi", 300000, null, day(-6), 2, { toAccountId: 5 }),
    entry(11, "adjustment", "Balance correction", -12000, null, day(-6), 2),
  ];

  const budgets = [
    { id: 1, name: "Groceries", period: "monthly", startOn: day(-300), endOn: null, currency: "INR", categoryId: 10, categoryName: "Groceries", carryForward: false, amount: 1500000, carried: 0, allocated: 1500000, spent: 345050, remaining: 1154950, periodStart: day(-2), periodEnd: day(27) },
    { id: 2, name: "Eating out", period: "monthly", startOn: day(-300), endOn: null, currency: "INR", categoryId: 11, categoryName: "Restaurants", carryForward: false, amount: 200000, carried: 0, allocated: 200000, spent: 228000, remaining: -28000, periodStart: day(-2), periodEnd: day(27) },
  ];

  const goals = [
    { id: 1, name: "Emergency fund", targetAmount: 30000000, currency: "INR", targetDate: day(400), accountId: 1, accountName: "Salary account", description: null, archived: false, saved: 12500000, savedLast90Days: 3000000 },
    { id: 2, name: "New laptop", targetAmount: 9000000, currency: "INR", targetDate: null, accountId: null, accountName: null, description: null, archived: false, saved: 9000000, savedLast90Days: 0 },
  ];

  const rules = [
    { id: 1, kind: "expense", title: "Electricity bill", amount: 184000, currency: "INR", accountId: 1, accountName: "Salary account", categoryId: 14, categoryName: "Utilities", frequency: "monthly", intervalCount: 1, startOn: day(-200), endOn: null, nextDueOn: day(3), status: "active" },
    { id: 2, kind: "income", title: "Monthly salary", amount: 8500000, currency: "INR", accountId: 1, accountName: "Salary account", categoryId: 1, categoryName: "Salary", frequency: "monthly", intervalCount: 1, startOn: day(-300), endOn: null, nextDueOn: day(-1), status: "active" },
  ];

  const occurrences = [
    { ruleId: 2, kind: "income", title: "Monthly salary", amount: 8500000, currency: "INR", accountName: "Salary account", categoryName: "Salary", dueOn: day(-1), overdue: true },
    { ruleId: 1, kind: "expense", title: "Electricity bill", amount: 184000, currency: "INR", accountName: "Salary account", categoryName: "Utilities", dueOn: day(3), overdue: false },
  ];

  const holdings = [
    { id: 1, name: "Nifty index fund", kind: "mutual_fund", symbol: null, currency: "INR", accountId: null, notes: null, archived: false, quantity: "412.5", invested: 9000000, averageCost: "218.181818", lastPrice: "246.1", lastValuedOn: day(-3), marketValue: 10151625, unrealisedGain: 1151625, realisedGain: 0 },
    { id: 2, name: "Gold", kind: "gold", symbol: null, currency: "INR", accountId: null, notes: null, archived: false, quantity: "20", invested: 14000000, averageCost: "7000", lastPrice: null, lastValuedOn: null, marketValue: null, unrealisedGain: null, realisedGain: 250000 },
  ];

  const monthly = [5, 4, 3, 2, 1, 0].map((back, index) => ({
    month: month(back),
    income: 8200000 + index * 60000,
    expense: [5100000, 6350000, 4800000, 7120000, 5560000, 3073050][index],
  }));

  // Hands back a copy, so the app can never change the fake's own records.
  const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  type Args = Record<string, unknown>;
  const handlers: Record<string, (args: Args) => unknown> = {
    vault_status: () => status(),
    vault_create: (args) => {
      vaultState = "open";
      encrypted = args.passphrase !== null;
      return status();
    },
    vault_unlock: (args) => {
      if (args.passphrase !== options.passphrase) {
        throw { code: "wrong_passphrase", message: "That passphrase is not correct." };
      }
      vaultState = "open";
      return status();
    },
    vault_lock: () => {
      vaultState = "locked";
      return status();
    },

    settings_all: () => ({ ...settings }),
    setting_set: (args) => {
      settings[String(args.key)] = String(args.value);
      return null;
    },

    accounts_list: () => accounts,
    account_save: (args) => {
      const input = args.input as Record<string, unknown>;
      const id = accounts.length + 1;
      accounts.push({
        id,
        name: String(input.name),
        kind: String(input.kind),
        currency: String(input.currency),
        openingBalance: Number(input.openingBalance),
        openingDate: String(input.openingDate),
        institution: null,
        description: null,
        archived: false,
        balance: Number(input.openingBalance),
      });
      return id;
    },

    categories_list: () => categories,
    transactions_list: () => ({ rows: transactions, total: transactions.length }),
    // Saved entries are recorded as calls; the list itself stays the same.
    transaction_save: () => 1000 + transactions.length,
    attachments_list: () => [],
    budgets_list: () => budgets,
    budget_history: () => [
      budgets[0],
      { ...budgets[0], spent: 1620000, remaining: -120000, periodStart: day(-33), periodEnd: day(-3) },
      { ...budgets[0], spent: 1380000, remaining: 120000, periodStart: day(-63), periodEnd: day(-34) },
    ],
    budget_templates_list: () => [],
    goals_list: () => goals,
    goal_contributions: () => [],
    recurring_list: () => rules,
    recurring_upcoming: () => occurrences,
    assets_list: () => holdings,
    asset_trades: () => [],
    asset_valuations: () => [],
    portfolio_history: () =>
      monthly.map((row, index) => ({
        month: row.month,
        invested: 20000000 + index * 600000,
        value: 20500000 + index * 760000,
      })),

    report_cash_flow: () => [
      { currency: "INR", income: 8500000, expense: 3073050, net: 5426950, savingsRate: 6385 },
      { currency: "USD", income: 0, expense: 875, net: -875, savingsRate: null },
    ],
    report_monthly: () => monthly,
    report_yearly: () => [
      { year: String(new Date().getFullYear() - 1), income: 96000000, expense: 71200000 },
      { year: String(new Date().getFullYear()), income: 99800000, expense: 68400000 },
    ],
    report_by_category: (args) =>
      args.kind === "income"
        ? [{ categoryId: 1, name: "Salary", total: 8500000 }]
        : [
            { categoryId: 9, name: "Housing", total: 2500000 },
            { categoryId: 10, name: "Groceries", total: 345050 },
            { categoryId: 11, name: "Restaurants", total: 228000 },
          ],
    report_net_worth: () => [
      { currency: "INR", assets: 18774550, liabilities: 1865000, investments: 24151625, net: 41061175 },
      { currency: "USD", assets: 41250, liabilities: 0, investments: 0, net: 41250 },
    ],
    report_balance_history: () =>
      monthly.map((row, index) => ({ month: row.month, balance: 14000000 + index * 580000 })),
    report_net_worth_history: () =>
      monthly.map((row, index) => ({
        month: row.month,
        accounts: 14000000 + index * 580000,
        investments: 20500000 + index * 760000,
        net: 34500000 + index * 1340000,
      })),

    // Asked by the notification plugin while permission is still undecided.
    "plugin:notification|is_permission_granted": () => FakeNotification.permission === "granted",

    database_info: () => ({
      schemaVersion: 2,
      encrypted,
      sizeBytes: 204800,
      location: "In memory, for tests",
      accounts: accounts.length,
      transactions: transactions.length,
    }),
  };

  window.__TAURI_INTERNALS__ = {
    invoke: async (command: string, args: Args = {}) => {
      fake.calls.push({ command, args: copy(args) });
      if (options.delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, options.delay));
      }
      const handler = handlers[command];
      if (!handler) {
        fake.unknown.push(command);
        throw { code: "invalid", message: `The fake backend has no "${command}" command.` };
      }
      return copy(handler(args));
    },
    // Used by Tauri for event callbacks, which these tests never trigger.
    transformCallback: () => 0,
  };
}
