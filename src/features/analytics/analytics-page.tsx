// Analytics and reports for one currency at a time.
//
// Everything on this screen is worked out on the device from the user's own
// records. Printing the page, or saving it as a PDF from the print dialog,
// produces the report.
import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  accounts as accountsApi,
  budgets as budgetsApi,
  categories as categoriesApi,
  investments as investmentsApi,
  reports,
  transactions,
} from "@/lib/api";
import type { BudgetProgress, Category, MonthTotal, ReportScope } from "@/lib/api";
import { formatDate, presetRange, rangePresets } from "@/lib/dates";
import type { RangePreset } from "@/lib/dates";
import { formatRate } from "@/lib/money";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { DateField, SelectField } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingRows, PageHeader, ProgressBar } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import {
  AnnualComparisonChart,
  CategoryChart,
  IncomeSpendingChart,
  InvestmentPerformanceChart,
  NetCashFlowChart,
  NetWorthHistoryChart,
  SavingsChart,
} from "./charts";

const HISTORY_MONTHS = 12;

export function AnalyticsPage() {
  const toast = useToast();
  const { defaultCurrency, locale } = usePreferences();

  const accountList = useAsync(() => accountsApi.list(true), []);
  const categoryList = useAsync(() => categoriesApi.list(), []);
  // Only currencies the user actually holds are offered.
  const currencies = [...new Set((accountList.data ?? []).map((account) => account.currency))].sort();

  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
  const currency =
    chosenCurrency ?? (currencies.includes(defaultCurrency) ? defaultCurrency : currencies[0]);

  const [preset, setPreset] = useState<RangePreset | "custom">("last_6_months");
  const [custom, setCustom] = useState(() => presetRange("last_6_months"));
  const range = preset === "custom" ? custom : presetRange(preset);
  const rangeValid = range.from !== "" && range.to !== "" && range.from <= range.to;

  // An account belongs to one currency, so the choice only counts while that
  // currency is on screen.
  const [chosenAccountId, setChosenAccountId] = useState<number | null>(null);
  const accountsInCurrency = (accountList.data ?? []).filter((account) => account.currency === currency);
  const account = accountsInCurrency.find((candidate) => candidate.id === chosenAccountId);

  const [chosenCategoryId, setChosenCategoryId] = useState<number | null>(null);
  const categories = categoryList.data ?? [];
  const category = categories.find((candidate) => candidate.id === chosenCategoryId);

  const accountId = account?.id;
  const categoryId = category?.id;

  const report = useAsync(async () => {
    if (!currency || !rangeValid) {
      return null;
    }
    const scope: ReportScope = { accountId, categoryId };
    const [months, years, spending, income, netWorth, portfolio, budgetList] = await Promise.all([
      reports.monthly(range.from, range.to, currency, scope),
      reports.yearly(currency, scope),
      reports.byCategory(range.from, range.to, currency, "expense", accountId),
      reports.byCategory(range.from, range.to, currency, "income", accountId),
      reports.netWorthHistory(currency, HISTORY_MONTHS),
      investmentsApi.history(currency, HISTORY_MONTHS),
      // Budgets are shown for the period that contains the end of the range.
      budgetsApi.list(range.to),
    ]);
    return {
      months,
      years,
      spending,
      income,
      netWorth,
      portfolio,
      budgets: budgetList.filter((budget) => budget.currency === currency),
    };
  }, [currency, range.from, range.to, rangeValid, accountId, categoryId]);

  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    if (!currency || !rangeValid) {
      return;
    }
    setExporting(true);
    try {
      const path = await save({
        title: "Export transactions",
        defaultPath: `ledgerly-${currency}-${range.from}-to-${range.to}.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (path) {
        const count = await transactions.exportCsv({ ...range, currency, accountId, categoryId }, path);
        toast.success(count === 1 ? "1 transaction exported" : `${count} transactions exported`);
      }
    } catch (reason) {
      toast.error(reason);
    } finally {
      setExporting(false);
    }
  };

  const header = (
    <PageHeader
      title="Analytics & Reports"
      description="Trends in your income, spending and net worth, one currency at a time."
      actions={
        currency && (
          <>
            <Button icon={<Download size={16} />} onClick={exportCsv} busy={exporting} disabled={!rangeValid}>
              Export transactions as CSV
            </Button>
            <Button icon={<Printer size={16} />} onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          </>
        )
      }
    />
  );

  if (accountList.error) {
    return (
      <>
        {header}
        <ErrorState error={accountList.error} onRetry={accountList.reload} />
      </>
    );
  }
  if (!accountList.data) {
    return (
      <>
        {header}
        <LoadingRows />
      </>
    );
  }
  if (!currency) {
    return (
      <>
        {header}
        <EmptyState title="Nothing to analyse yet">
          Reports are drawn from your accounts and the entries recorded against them. Add an
          account under Accounts & Wallets, record some income and spending, and the charts will
          appear here.
        </EmptyState>
      </>
    );
  }

  // What the report covers, in words. This line is kept when printing.
  const coverage = [
    currency,
    `${formatDate(range.from, locale)} to ${formatDate(range.to, locale)}`,
    account ? `account ${account.name}` : "all accounts",
    category ? `category ${categoryLabel(category, categories)}` : "all categories",
  ].join(", ");

  return (
    <>
      {header}

      <div className="no-print mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          label="Currency"
          value={currency}
          onChange={(event) => setChosenCurrency(event.target.value)}
          hint="Amounts in other currencies are left out, not converted."
        >
          {currencies.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Period"
          value={preset}
          onChange={(event) => {
            const next = event.target.value as RangePreset | "custom";
            // Start a custom range from whatever was on screen.
            if (next === "custom") {
              setCustom(range);
            }
            setPreset(next);
          }}
        >
          {rangePresets.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
          <option value="custom">Custom dates</option>
        </SelectField>
        <SelectField
          label="Account"
          value={account?.id ?? ""}
          onChange={(event) => setChosenAccountId(event.target.value ? Number(event.target.value) : null)}
        >
          <option value="">All {currency} accounts</option>
          {accountsInCurrency.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.archived ? `${candidate.name} (archived)` : candidate.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Category"
          value={category?.id ?? ""}
          onChange={(event) => setChosenCategoryId(event.target.value ? Number(event.target.value) : null)}
          hint={category ? "Subcategories are included." : undefined}
        >
          <option value="">All categories</option>
          <CategoryOptions kind="expense" label="Spending" categories={categories} />
          <CategoryOptions kind="income" label="Income" categories={categories} />
        </SelectField>
        {preset === "custom" && (
          <>
            <DateField
              label="From"
              value={custom.from}
              max={custom.to}
              onChange={(event) => setCustom({ ...custom, from: event.target.value })}
            />
            <DateField
              label="To"
              value={custom.to}
              min={custom.from}
              onChange={(event) => setCustom({ ...custom, to: event.target.value })}
              error={rangeValid ? null : "Choose an end date on or after the start date."}
            />
          </>
        )}
      </div>

      {categoryList.error ? (
        <p role="alert" className="no-print mb-4 text-sm text-negative">
          The category list could not be loaded, so the category filter is empty.
        </p>
      ) : null}

      {rangeValid && <p className="mb-6 text-sm text-muted">{coverage}</p>}

      {report.error ? (
        <ErrorState error={report.error} onRetry={report.reload} />
      ) : !report.data ? (
        report.loading && <LoadingRows rows={6} />
      ) : (
        <div className="flex flex-col gap-10">
          <PeriodStatement months={report.data.months} currency={currency} />
          <IncomeSpendingChart months={report.data.months} currency={currency} />
          <NetCashFlowChart months={report.data.months} currency={currency} />
          <SavingsChart months={report.data.months} currency={currency} />
          <AnnualComparisonChart years={report.data.years} currency={currency} />
          <div className="grid gap-10 lg:grid-cols-2">
            <CategoryChart
              title="Spending by category"
              description="Where the money went. Subcategories are counted under their parent."
              emptyMessage="No spending was recorded in this currency for these dates."
              totals={report.data.spending}
              currency={currency}
              colour="var(--negative)"
            />
            <CategoryChart
              title="Income by category"
              description="Where the money came from."
              emptyMessage="No income was recorded in this currency for these dates."
              totals={report.data.income}
              currency={currency}
              colour="var(--accent)"
            />
          </div>
          {category && (
            <p className="-mt-6 max-w-prose text-sm text-muted">
              The two category charts always show every category, so you can see how the chosen one
              compares. They do follow the account filter.
            </p>
          )}
          <NetWorthHistoryChart points={report.data.netWorth} currency={currency} />
          <InvestmentPerformanceChart points={report.data.portfolio} currency={currency} />
          {(account || category) && (
            <p className="-mt-6 max-w-prose text-sm text-muted">
              Net worth and investment performance cover everything you hold in {currency}. The
              account and category filters do not apply to them.
            </p>
          )}
          <BudgetPerformance budgets={report.data.budgets} currency={currency} asOf={range.to} />
        </div>
      )}
    </>
  );
}

// A parent category on its own, or "Parent / Child" for a subcategory.
function categoryLabel(category: Category, all: Category[]): string {
  const parent = all.find((candidate) => candidate.id === category.parentId);
  return parent ? `${parent.name} / ${category.name}` : category.name;
}

interface CategoryOptionsProps {
  kind: Category["kind"];
  label: string;
  categories: Category[];
}

// One group of the category picker: parents with their subcategories under them.
function CategoryOptions({ kind, label, categories }: CategoryOptionsProps) {
  const ofKind = categories.filter((category) => category.kind === kind);
  const parents = ofKind.filter((category) => category.parentId === null);
  if (parents.length === 0) {
    return null;
  }

  return (
    <optgroup label={label}>
      {parents.flatMap((parent) => [
        <option key={parent.id} value={parent.id}>
          {parent.name}
        </option>,
        ...ofKind
          .filter((child) => child.parentId === parent.id)
          .map((child) => (
            <option key={child.id} value={child.id}>
              {parent.name} / {child.name}
            </option>
          )),
      ])}
    </optgroup>
  );
}

// Totals for the chosen dates, laid out like the foot of a ledger page.
function PeriodStatement({ months, currency }: { months: MonthTotal[]; currency: string }) {
  const income = months.reduce((sum, month) => sum + month.income, 0);
  const expense = months.reduce((sum, month) => sum + month.expense, 0);
  const net = income - expense;
  // Hundredths of a percent, the unit formatRate expects.
  const savingsRate = income > 0 ? Math.round((net * 10000) / income) : null;

  const lines = [
    { label: "Income", value: <Amount value={income} currency={currency} /> },
    { label: "Spending", value: <Amount value={expense} currency={currency} /> },
    { label: "Net cash flow", value: <Amount value={net} currency={currency} tone="flow" className="font-semibold" /> },
    {
      label: "Savings rate",
      value: <span className="figure">{savingsRate === null ? "No income in this period" : formatRate(savingsRate)}</span>,
    },
  ];

  return (
    <section aria-label="Totals for the period">
      <h2 className="text-base font-semibold">Totals for the period</h2>
      <dl className="mt-2 max-w-md border-t border-ink">
        {lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-4 border-b border-rule py-2">
            <dt className="text-sm">{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Transfers between your own accounts are not counted as income or spending.
      </p>
    </section>
  );
}

interface BudgetPerformanceProps {
  budgets: BudgetProgress[];
  currency: string;
  // The date whose budget periods are shown: the end of the chosen range.
  asOf: string;
}

// How much of each budget was used in the period that contains `asOf`.
function BudgetPerformance({ budgets, currency, asOf }: BudgetPerformanceProps) {
  const { locale } = usePreferences();

  return (
    <section aria-label="Budget performance" className="break-inside-avoid">
      <h2 className="text-base font-semibold">Budget performance</h2>
      <p className="mt-0.5 max-w-prose text-sm text-muted">
        Spending against each {currency} budget in the budget period that contains{" "}
        {formatDate(asOf, locale)}, the last day of the dates chosen above. Each line states the
        period it covers. Budgets are not narrowed by the account and category filters.
      </p>
      {budgets.length === 0 ? (
        <p className="mt-3 border-y border-rule py-6 text-sm text-muted">
          No {currency} budget was running on {formatDate(asOf, locale)}. Create one under Budgets,
          or choose dates that end inside a budget period.
        </p>
      ) : (
        <ul className="mt-3 border-t border-ink">
          {budgets.map((budget) => (
            <li key={budget.id} className="border-b border-rule py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <p className="font-medium">{budget.name}</p>
                <p className="text-sm">
                  <Amount value={budget.spent} currency={currency} /> of{" "}
                  <Amount value={budget.allocated} currency={currency} />
                </p>
              </div>
              <div className="mt-2">
                <ProgressBar value={budget.spent} max={budget.allocated} label={`${budget.name} budget used`} />
              </div>
              <p className="mt-1.5 text-sm text-muted">
                {formatDate(budget.periodStart, locale)} to {formatDate(budget.periodEnd, locale)}.{" "}
                {budget.remaining >= 0 ? (
                  <>
                    <Amount value={budget.remaining} currency={currency} /> left.
                  </>
                ) : (
                  <span className="text-negative">
                    Over by <Amount value={-budget.remaining} currency={currency} />.
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
