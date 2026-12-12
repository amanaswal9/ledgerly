// The only file that talks to the Rust backend.
//
// Each function maps to one command in `src-tauri/src/services`. Money is
// always a whole number of minor units (paise, cents) and dates are always
// `YYYY-MM-DD` strings, on both sides of the bridge.
import { invoke } from "@tauri-apps/api/core";

// The shape of every error the backend returns.
export interface ApiError {
  code: "locked" | "wrong_passphrase" | "corrupt" | "invalid" | "not_found" | "database" | "io";
  message: string;
}

// Turns anything thrown by a command into a sentence for the user.
export function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as ApiError).message);
  }
  return typeof error === "string" ? error : "Something went wrong. Please try again.";
}

// Vault

export interface VaultStatus {
  state: "new" | "locked" | "open";
  encrypted: boolean;
}

export const vault = {
  status: () => invoke<VaultStatus>("vault_status"),
  create: (passphrase: string | null) => invoke<VaultStatus>("vault_create", { passphrase }),
  unlock: (passphrase: string) => invoke<VaultStatus>("vault_unlock", { passphrase }),
  lock: () => invoke<VaultStatus>("vault_lock"),
  setPassphrase: (current: string | null, next: string | null) =>
    invoke<VaultStatus>("vault_set_passphrase", { current, next }),
};

// Settings

export type SettingKey =
  | "theme"
  | "default_currency"
  | "number_locale"
  | "date_format"
  | "financial_year_start_month"
  | "landing_page"
  | "dashboard_widgets"
  | "auto_lock_minutes"
  | "date_format"
  | "notifications_enabled"
  | "notify_days_before";

export const settings = {
  all: () => invoke<Partial<Record<SettingKey, string>>>("settings_all"),
  set: (key: SettingKey, value: string) => invoke<void>("setting_set", { key, value }),
};

// Accounts

export type AccountKind =
  | "savings"
  | "current"
  | "cash"
  | "wallet"
  | "credit_card"
  | "fixed_deposit"
  | "investment"
  // Money owed on a loan; EMIs bring its negative balance back to zero.
  | "loan"
  // Money between you and one person: positive means they owe you.
  | "person"
  | "custom";

export interface Account {
  id: number;
  name: string;
  kind: AccountKind;
  currency: string;
  openingBalance: number;
  openingDate: string;
  institution: string | null;
  description: string | null;
  archived: boolean;
  balance: number;
}

export interface AccountInput {
  id: number | null;
  name: string;
  kind: AccountKind;
  currency: string;
  openingBalance: number;
  openingDate: string;
  institution: string | null;
  description: string | null;
}

export const accounts = {
  list: (includeArchived = false) => invoke<Account[]>("accounts_list", { includeArchived }),
  save: (input: AccountInput) => invoke<number>("account_save", { input }),
  setArchived: (id: number, archived: boolean) =>
    invoke<void>("account_set_archived", { id, archived }),
  remove: (id: number) => invoke<void>("account_delete", { id }),
};

// Categories

export type EntryKind = "income" | "expense";

export interface Category {
  id: number;
  name: string;
  kind: EntryKind;
  parentId: number | null;
  archived: boolean;
}

export interface CategoryInput {
  id: number | null;
  name: string;
  kind: EntryKind;
  parentId: number | null;
}

export const categories = {
  list: () => invoke<Category[]>("categories_list"),
  save: (input: CategoryInput) => invoke<number>("category_save", { input }),
  setArchived: (id: number, archived: boolean) =>
    invoke<void>("category_set_archived", { id, archived }),
};

// Transactions

// Refunds lower their category's spending. An EMI pays a loan, with part of
// it counted as interest. A balance correction is neither income nor
// spending, and is the one kind whose amount may be negative.
export type TransactionKind = EntryKind | "transfer" | "refund" | "emi" | "adjustment";

// One part of a split bill.
export interface SplitPart {
  categoryId: number | null;
  categoryName?: string | null;
  amount: number;
  note: string | null;
}

export interface Transaction {
  id: number;
  kind: TransactionKind;
  title: string;
  amount: number;
  currency: string;
  accountId: number;
  accountName: string;
  toAccountId: number | null;
  toAccountName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  counterparty: string | null;
  paymentMethod: string | null;
  occurredOn: string;
  notes: string | null;
  grossAmount: number | null;
  recurringId: number | null;
  tags: string[];
  // Number of receipts attached.
  attachmentCount: number;
  // The interest part of an EMI; zero for every other kind.
  interest: number;
  accountKind: AccountKind;
  toAccountKind: AccountKind | null;
  // The parts of a split bill, empty otherwise.
  splits: SplitPart[];
}

export interface TransactionInput {
  id: number | null;
  kind: TransactionKind;
  title: string;
  amount: number;
  accountId: number;
  toAccountId: number | null;
  categoryId: number | null;
  counterparty: string | null;
  paymentMethod: string | null;
  occurredOn: string;
  notes: string | null;
  grossAmount: number | null;
  interest?: number;
  splits?: SplitPart[];
  tags: string[];
  // Only for a new income or expense entry: also create a recurring rule
  // with this entry as its first occurrence.
  recurrence?: RecurrenceInput | null;
}

export interface RecurrenceInput {
  frequency: Frequency;
  intervalCount: number;
  endOn: string | null;
}

export interface TransactionFilter {
  from?: string;
  to?: string;
  kind?: TransactionKind;
  accountId?: number;
  categoryId?: number;
  currency?: string;
  search?: string;
  sort?: "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
  limit?: number;
  offset?: number;
}

export interface TransactionPage {
  rows: Transaction[];
  total: number;
}

export const transactions = {
  list: (filter: TransactionFilter = {}) =>
    invoke<TransactionPage>("transactions_list", { filter }),
  save: (input: TransactionInput) => invoke<number>("transaction_save", { input }),
  importRows: (rows: TransactionInput[]) => invoke<number>("transactions_import", { rows }),
  remove: (ids: number[]) => invoke<number>("transactions_delete", { ids }),
  setCategory: (ids: number[], categoryId: number | null) =>
    invoke<number>("transactions_set_category", { ids, categoryId }),
  exportCsv: (filter: TransactionFilter, path: string) =>
    invoke<number>("transactions_export_csv", { filter, path }),
};

// Receipts

export interface Attachment {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  addedAt: string;
}

export const attachments = {
  list: (transactionId: number) => invoke<Attachment[]>("attachments_list", { transactionId }),
  // Copies the file at `path` into the database. JPEG, PNG, WebP or PDF, up to 5 MB.
  add: (transactionId: number, path: string) =>
    invoke<number>("attachment_add", { transactionId, path }),
  // The raw bytes, for an on-screen preview.
  content: (id: number) => invoke<ArrayBuffer>("attachment_content", { id }),
  saveCopy: (id: number, path: string) => invoke<void>("attachment_save_copy", { id, path }),
  remove: (id: number) => invoke<void>("attachment_delete", { id }),
};

// Budgets

export type BudgetPeriod = "weekly" | "monthly" | "custom";

export interface BudgetProgress {
  id: number;
  name: string;
  period: BudgetPeriod;
  startOn: string;
  endOn: string | null;
  currency: string;
  categoryId: number | null;
  categoryName: string | null;
  carryForward: boolean;
  amount: number;
  carried: number;
  allocated: number;
  spent: number;
  remaining: number;
  periodStart: string;
  periodEnd: string;
}

export interface BudgetInput {
  id: number | null;
  name: string;
  period: BudgetPeriod;
  startOn: string;
  endOn: string | null;
  currency: string;
  categoryId: number | null;
  amount: number;
  carryForward: boolean;
}

export const budgets = {
  list: (on: string) => invoke<BudgetProgress[]>("budgets_list", { on }),
  // Up to twelve periods of one budget, ending with the one that contains `on`.
  // The newest comes first.
  history: (id: number, on: string) => invoke<BudgetProgress[]>("budget_history", { id, on }),
  save: (input: BudgetInput) => invoke<number>("budget_save", { input }),
  remove: (id: number) => invoke<void>("budget_delete", { id }),
};

// Budget templates

export interface BudgetTemplateLine {
  name: string;
  period: "weekly" | "monthly";
  currency: string;
  categoryId: number | null;
  categoryName: string | null;
  amount: number;
  carryForward: boolean;
}

export interface BudgetTemplate {
  id: number;
  name: string;
  lines: BudgetTemplateLine[];
}

export const budgetTemplates = {
  list: () => invoke<BudgetTemplate[]>("budget_templates_list"),
  // Saves the current weekly and monthly budgets under a name.
  saveFromBudgets: (name: string) => invoke<number>("budget_template_save", { name }),
  // Creates the template's budgets from `startOn`, skipping any that already
  // exist. Resolves to the number created.
  apply: (templateId: number, startOn: string) =>
    invoke<number>("budget_template_apply", { templateId, startOn }),
  remove: (templateId: number) => invoke<void>("budget_template_delete", { templateId }),
};

// Savings goals

export interface Goal {
  id: number;
  name: string;
  targetAmount: number;
  currency: string;
  targetDate: string | null;
  accountId: number | null;
  accountName: string | null;
  description: string | null;
  archived: boolean;
  saved: number;
  savedLast90Days: number;
}

export interface GoalInput {
  id: number | null;
  name: string;
  targetAmount: number;
  currency: string;
  targetDate: string | null;
  accountId: number | null;
  description: string | null;
}

export interface GoalContribution {
  id: number;
  amount: number;
  occurredOn: string;
  note: string | null;
}

export const goals = {
  list: (includeArchived = false) => invoke<Goal[]>("goals_list", { includeArchived }),
  save: (input: GoalInput) => invoke<number>("goal_save", { input }),
  contribute: (goalId: number, amount: number, occurredOn: string, note: string | null) =>
    invoke<number>("goal_contribute", { goalId, amount, occurredOn, note }),
  contributions: (goalId: number) => invoke<GoalContribution[]>("goal_contributions", { goalId }),
  removeContribution: (id: number) => invoke<void>("goal_contribution_delete", { id }),
  setArchived: (id: number, archived: boolean) =>
    invoke<void>("goal_set_archived", { id, archived }),
  remove: (id: number) => invoke<void>("goal_delete", { id }),
};

// Recurring payments

export type Frequency =
  | "daily"
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly"
  | "half_yearly"
  | "annually"
  | "custom_days";

export type RuleStatus = "active" | "paused" | "ended";

export interface RecurringRule {
  id: number;
  kind: EntryKind;
  title: string;
  amount: number;
  currency: string;
  accountId: number;
  accountName: string;
  categoryId: number | null;
  categoryName: string | null;
  frequency: Frequency;
  intervalCount: number;
  startOn: string;
  endOn: string | null;
  nextDueOn: string | null;
  status: RuleStatus;
}

export interface RecurringRuleInput {
  id: number | null;
  kind: EntryKind;
  title: string;
  amount: number;
  accountId: number;
  categoryId: number | null;
  frequency: Frequency;
  intervalCount: number;
  startOn: string;
  endOn: string | null;
}

export interface Occurrence {
  ruleId: number;
  kind: EntryKind;
  title: string;
  amount: number;
  currency: string;
  accountName: string;
  categoryName: string | null;
  dueOn: string;
  overdue: boolean;
}

export const recurring = {
  list: () => invoke<RecurringRule[]>("recurring_list"),
  upcoming: (until: string) => invoke<Occurrence[]>("recurring_upcoming", { until }),
  save: (input: RecurringRuleInput) => invoke<number>("recurring_save", { input }),
  post: (ruleId: number, dueOn: string, amount: number | null = null) =>
    invoke<number>("recurring_post", { ruleId, dueOn, amount }),
  skip: (ruleId: number, dueOn: string) => invoke<void>("recurring_skip", { ruleId, dueOn }),
  setStatus: (ruleId: number, status: RuleStatus) =>
    invoke<void>("recurring_set_status", { ruleId, status }),
  remove: (ruleId: number) => invoke<void>("recurring_delete", { ruleId }),
};

// Investments

export type AssetKind =
  | "stock"
  | "mutual_fund"
  | "etf"
  | "bond"
  | "fixed_deposit"
  | "gold"
  | "crypto"
  | "custom";

export interface Holding {
  id: number;
  name: string;
  kind: AssetKind;
  symbol: string | null;
  currency: string;
  accountId: number | null;
  notes: string | null;
  archived: boolean;
  // Decimal text, because units can be fractional.
  quantity: string;
  invested: number;
  averageCost: string | null;
  lastPrice: string | null;
  lastValuedOn: string | null;
  marketValue: number | null;
  unrealisedGain: number | null;
  realisedGain: number;
}

export interface AssetInput {
  id: number | null;
  name: string;
  kind: AssetKind;
  symbol: string | null;
  currency: string;
  accountId: number | null;
  notes: string | null;
}

export interface Trade {
  id: number;
  side: "buy" | "sell";
  quantity: string;
  unitPrice: string;
  fees: number;
  tradedOn: string;
  notes: string | null;
}

export interface TradeInput {
  assetId: number;
  side: "buy" | "sell";
  quantity: string;
  unitPrice: string;
  fees: number;
  tradedOn: string;
  notes: string | null;
}

export interface Valuation {
  unitPrice: string;
  valuedOn: string;
}

export interface PortfolioPoint {
  month: string;
  // Cost of what was held at month end.
  invested: number;
  // Value at month end, at the latest price entered on or before that day.
  value: number;
}

// One line of an imported trades file. Assets are matched by name and
// currency and created when missing.
export interface TradeImportRow {
  assetName: string;
  kind: AssetKind;
  symbol: string | null;
  currency: string;
  side: "buy" | "sell";
  quantity: string;
  unitPrice: string;
  fees: number;
  tradedOn: string;
  notes: string | null;
}

export const investments = {
  list: (includeArchived = false) => invoke<Holding[]>("assets_list", { includeArchived }),
  saveAsset: (input: AssetInput) => invoke<number>("asset_save", { input }),
  setArchived: (id: number, archived: boolean) =>
    invoke<void>("asset_set_archived", { id, archived }),
  removeAsset: (id: number) => invoke<void>("asset_delete", { id }),
  trades: (assetId: number) => invoke<Trade[]>("asset_trades", { assetId }),
  saveTrade: (input: TradeInput) => invoke<number>("asset_trade_save", { input }),
  removeTrade: (id: number) => invoke<void>("asset_trade_delete", { id }),
  valuations: (assetId: number) => invoke<Valuation[]>("asset_valuations", { assetId }),
  saveValuation: (assetId: number, unitPrice: string, valuedOn: string) =>
    invoke<void>("asset_valuation_save", { assetId, unitPrice, valuedOn }),
  history: (currency: string, months: number) =>
    invoke<PortfolioPoint[]>("portfolio_history", { currency, months }),
  exportTradesCsv: (path: string) => invoke<number>("asset_trades_export_csv", { path }),
  importTrades: (rows: TradeImportRow[]) => invoke<number>("asset_trades_import", { rows }),
};

// Reports

export interface CashFlow {
  currency: string;
  income: number;
  expense: number;
  net: number;
  // Hundredths of a percent: 2550 means 25.50%. Null when there was no income.
  savingsRate: number | null;
}

export interface MonthTotal {
  month: string;
  income: number;
  expense: number;
}

export interface CategoryTotal {
  categoryId: number | null;
  name: string;
  total: number;
}

export interface NetWorth {
  currency: string;
  assets: number;
  liabilities: number;
  investments: number;
  net: number;
}

export interface BalancePoint {
  month: string;
  balance: number;
}

export interface YearTotal {
  year: string;
  income: number;
  expense: number;
}

export interface NetWorthPoint {
  month: string;
  accounts: number;
  investments: number;
  net: number;
}

// Narrows a report to one account, one category (with its subcategories), or both.
export interface ReportScope {
  accountId?: number;
  categoryId?: number;
}

export const reports = {
  cashFlow: (from: string, to: string) => invoke<CashFlow[]>("report_cash_flow", { from, to }),
  monthly: (from: string, to: string, currency: string, scope: ReportScope = {}) =>
    invoke<MonthTotal[]>("report_monthly", { from, to, currency, ...scope }),
  yearly: (currency: string, scope: ReportScope = {}) =>
    invoke<YearTotal[]>("report_yearly", { currency, ...scope }),
  byCategory: (from: string, to: string, currency: string, kind: EntryKind, accountId?: number) =>
    invoke<CategoryTotal[]>("report_by_category", { from, to, currency, kind, accountId }),
  netWorthHistory: (currency: string, months: number) =>
    invoke<NetWorthPoint[]>("report_net_worth_history", { currency, months }),
  netWorth: () => invoke<NetWorth[]>("report_net_worth"),
  balanceHistory: (currency: string, months: number) =>
    invoke<BalancePoint[]>("report_balance_history", { currency, months }),
};

// Backup

export interface DatabaseInfo {
  schemaVersion: number;
  encrypted: boolean;
  sizeBytes: number;
  location: string;
  accounts: number;
  transactions: number;
}

export const backup = {
  exportTo: (path: string, passphrase: string) =>
    invoke<void>("backup_export", { path, passphrase }),
  restoreFrom: (path: string, passphrase: string) =>
    invoke<void>("backup_restore", { path, passphrase }),
  info: () => invoke<DatabaseInfo>("database_info"),
};
