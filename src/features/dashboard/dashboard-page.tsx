import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { SlidersHorizontal } from "lucide-react";
import {
  accounts as accountsApi,
  budgets as budgetsApi,
  recurring as recurringApi,
  reports,
  settings as settingsApi,
  transactions as transactionsApi,
} from "@/lib/api";
import type { Account, BudgetProgress, CashFlow, NetWorth, Occurrence, Transaction } from "@/lib/api";
import { addDays, endOfMonth, formatDate, presetRange, rangePresets, startOfMonth, today } from "@/lib/dates";
import type { DateRange, RangePreset } from "@/lib/dates";
import { formatRate, groupByCurrency } from "@/lib/money";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, SelectField } from "@/components/ui/field";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader, ProgressBar } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { MonthlyChart } from "./monthly-chart";
import { parseVisible, sections, serializeVisible } from "./sections";
import type { SectionId } from "./sections";

// How far ahead the upcoming list looks.
const UPCOMING_DAYS = 30;
const RECENT_COUNT = 8;
const TREND_MONTHS = 12;

export function DashboardPage() {
  const toast = useToast();
  const { update } = usePreferences();

  const [preset, setPreset] = useState<RangePreset | "custom">("this_month");
  const [custom, setCustom] = useState<DateRange>(() => presetRange("this_month"));
  const range = preset === "custom" ? custom : presetRange(preset);

  const [visible, setVisible] = useState<Set<SectionId>>(() => parseVisible(undefined));
  const [customising, setCustomising] = useState(false);

  // The saved layout lives in the settings table with the other preferences.
  useEffect(() => {
    settingsApi
      .all()
      .then((saved) => setVisible(parseVisible(saved.dashboard_widgets)))
      .catch(toast.error);
  }, [toast]);

  const accounts = useAsync(() => accountsApi.list(), []);

  const toggleSection = async (id: SectionId) => {
    const next = new Set(visible);
    if (!next.delete(id)) {
      next.add(id);
    }
    setVisible(next);
    try {
      await update("dashboard_widgets", serializeVisible(next));
    } catch (reason) {
      toast.error(reason);
    }
  };

  // A brand new ledger gets one clear next step instead of seven empty panels.
  if (accounts.data && accounts.data.length === 0) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <EmptyState
          title="Start by adding an account"
          action={
            <Link to="/accounts" className="font-medium text-accent underline">
              Go to Accounts & Wallets
            </Link>
          }
        >
          Add the bank account, wallet or cash you want to track. Once you record income and
          spending against it, this page shows where your money is and where it went.
        </EmptyState>
      </>
    );
  }

  const show = (id: SectionId) => visible.has(id);

  return (
    <>
      <PageHeader
        title="Dashboard"
        actions={
          <Button icon={<SlidersHorizontal size={16} />} onClick={() => setCustomising(true)}>
            Customise
          </Button>
        }
      />

      <div className="flex flex-col gap-10">
        {show("cash_flow") && (
          <Section title="Cash flow" note={`${formatDate(range.from)} to ${formatDate(range.to)}`}>
            <div className="no-print mb-4 flex flex-wrap items-end gap-3">
              <SelectField
                label="Period"
                value={preset}
                onChange={(event) => setPreset(event.target.value as RangePreset | "custom")}
              >
                {rangePresets.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
                <option value="custom">Custom range</option>
              </SelectField>
              {preset === "custom" && (
                <>
                  <DateField
                    label="From"
                    value={custom.from}
                    max={custom.to}
                    onChange={(event) => event.target.value && setCustom({ ...custom, from: event.target.value })}
                  />
                  <DateField
                    label="To"
                    value={custom.to}
                    min={custom.from}
                    onChange={(event) => event.target.value && setCustom({ ...custom, to: event.target.value })}
                  />
                </>
              )}
            </div>
            <CashFlowStatement range={range} />
          </Section>
        )}

        {show("net_worth") && (
          <Section title="Net worth" note="As of today">
            <NetWorthStatement />
          </Section>
        )}

        {show("trend") && accounts.data && (
          <Section title="Monthly income and spending" note={`Last ${TREND_MONTHS} months`}>
            <Trend accounts={accounts.data} />
          </Section>
        )}

        {show("accounts") && (
          <Section title="Account balances" link={{ to: "/accounts", label: "All accounts" }}>
            {accounts.error ? (
              <ErrorState error={accounts.error} onRetry={accounts.reload} />
            ) : !accounts.data ? (
              <LoadingRows rows={3} />
            ) : (
              <AccountBalances accounts={accounts.data} />
            )}
          </Section>
        )}

        {show("budgets") && (
          <Section title="Budgets" note="Current period" link={{ to: "/budgets", label: "All budgets" }}>
            <BudgetUse />
          </Section>
        )}

        {show("upcoming") && (
          <Section
            title="Upcoming bills and income"
            note={`Next ${UPCOMING_DAYS} days`}
            link={{ to: "/recurring", label: "Recurring payments" }}
          >
            <Upcoming />
          </Section>
        )}

        {show("recent") && (
          <Section title="Recent transactions" link={{ to: "/transactions", label: "All transactions" }}>
            <Recent />
          </Section>
        )}

        {visible.size === 0 && (
          <EmptyState title="Every section is hidden" action={<Button onClick={() => setCustomising(true)}>Choose sections</Button>}>
            Pick what you want to see on this page.
          </EmptyState>
        )}
      </div>

      <Dialog
        open={customising}
        title="Customise the dashboard"
        description="Choose which sections appear. Your choice is saved straight away."
        onClose={() => setCustomising(false)}
        footer={
          <Button variant="primary" onClick={() => setCustomising(false)}>
            Done
          </Button>
        }
      >
        <ul className="flex flex-col gap-2">
          {sections.map((section) => (
            <li key={section.id}>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={visible.has(section.id)} onChange={() => void toggleSection(section.id)} />
                {section.label}
              </label>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}

interface SectionProps {
  title: string;
  // A short qualifier beside the title, such as the period covered.
  note?: string;
  link?: { to: string; label: string };
  children: ReactNode;
}

function Section({ title, note, link, children }: SectionProps) {
  return (
    <section aria-label={title}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-semibold">
          {title}
          {note && <span className="ml-2 text-sm font-normal text-muted">{note}</span>}
        </h2>
        {link && (
          <Link to={link.to} className="no-print text-sm text-accent underline">
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

// A quiet line for sections that have nothing to show yet.
function Nothing({ children }: { children: ReactNode }) {
  return <p className="border-y border-rule py-4 text-sm text-muted">{children}</p>;
}

const separateCurrenciesNote =
  "Each currency is shown on its own line. Ledgerly keeps no exchange rates, so it never adds different currencies together.";

// Income, spending, what was kept and the savings rate, one row per currency.
function CashFlowStatement({ range }: { range: DateRange }) {
  const { data, error, reload } = useAsync(() => reports.cashFlow(range.from, range.to), [range.from, range.to]);

  if (error) {
    return <ErrorState error={error} onRetry={reload} />;
  }
  if (!data) {
    return <LoadingRows rows={2} />;
  }
  if (data.length === 0) {
    return <Nothing>No income or spending was recorded in this period.</Nothing>;
  }

  const rate = (row: CashFlow) => (row.savingsRate === null ? "No income" : formatRate(row.savingsRate));

  return (
    <>
      <table className="ledger max-sm:hidden">
        <thead>
          <tr>
            <th>Currency</th>
            <th className="figure">Income</th>
            <th className="figure">Spending</th>
            <th className="figure">Net cash flow</th>
            <th className="figure">Savings rate</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.currency}>
              <td className="font-medium">{row.currency}</td>
              <td className="figure">
                <Amount value={row.income} currency={row.currency} />
              </td>
              <td className="figure">
                <Amount value={row.expense} currency={row.currency} />
              </td>
              <td className="figure text-lg font-semibold">
                <Amount value={row.net} currency={row.currency} tone="flow" />
              </td>
              <td className="figure">{rate(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="border-t border-ink sm:hidden">
        {data.map((row) => (
          <li key={row.currency} className="border-b border-rule py-3">
            <div className="flex items-baseline justify-between">
              <p className="font-medium">{row.currency}</p>
              <Amount value={row.net} currency={row.currency} tone="flow" className="text-lg font-semibold" />
            </div>
            <dl className="mt-1 grid grid-cols-3 gap-2 text-sm">
              <StatementFigure label="Income">
                <Amount value={row.income} currency={row.currency} />
              </StatementFigure>
              <StatementFigure label="Spending">
                <Amount value={row.expense} currency={row.currency} />
              </StatementFigure>
              <StatementFigure label="Savings rate">{rate(row)}</StatementFigure>
            </dl>
          </li>
        ))}
      </ul>
      {data.length > 1 && <p className="mt-2 text-[0.8rem] text-muted">{separateCurrenciesNote}</p>}
    </>
  );
}

function StatementFigure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="figure">{children}</dd>
    </div>
  );
}

function NetWorthStatement() {
  const { data, error, reload } = useAsync(() => reports.netWorth(), []);

  if (error) {
    return <ErrorState error={error} onRetry={reload} />;
  }
  if (!data) {
    return <LoadingRows rows={2} />;
  }
  if (data.length === 0) {
    return <Nothing>Add an account or an investment to see your net worth.</Nothing>;
  }

  const figures = (row: NetWorth) => [
    { label: "In accounts", value: row.assets },
    { label: "Investments", value: row.investments },
    { label: "Owed", value: row.liabilities },
  ];

  return (
    <>
      <table className="ledger max-sm:hidden">
        <thead>
          <tr>
            <th>Currency</th>
            <th className="figure">In accounts</th>
            <th className="figure">Investments</th>
            <th className="figure">Owed</th>
            <th className="figure">Net worth</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.currency}>
              <td className="font-medium">{row.currency}</td>
              {figures(row).map((figure) => (
                <td key={figure.label} className="figure">
                  <Amount value={figure.value} currency={row.currency} />
                </td>
              ))}
              <td className="figure text-lg font-semibold">
                <Amount value={row.net} currency={row.currency} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="border-t border-ink sm:hidden">
        {data.map((row) => (
          <li key={row.currency} className="border-b border-rule py-3">
            <div className="flex items-baseline justify-between">
              <p className="font-medium">{row.currency}</p>
              <Amount value={row.net} currency={row.currency} className="text-lg font-semibold" />
            </div>
            <dl className="mt-1 grid grid-cols-3 gap-2 text-sm">
              {figures(row).map((figure) => (
                <StatementFigure key={figure.label} label={figure.label}>
                  <Amount value={figure.value} currency={row.currency} />
                </StatementFigure>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[0.8rem] text-muted">
        {separateCurrenciesNote} Investments use the last price you entered, or their cost when no
        price has been entered.
      </p>
    </>
  );
}

function Trend({ accounts }: { accounts: Account[] }) {
  const { defaultCurrency } = usePreferences();
  const available = [...new Set(accounts.map((account) => account.currency))];
  const [currency, setCurrency] = useState(available.includes(defaultCurrency) ? defaultCurrency : available[0]);

  const from = startOfMonth(today(), 1 - TREND_MONTHS);
  const to = endOfMonth(today());
  const { data, error, reload } = useAsync(() => reports.monthly(from, to, currency), [from, to, currency]);

  return (
    <>
      {available.length > 1 && (
        <SelectField
          label="Currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value)}
          className="no-print mb-3 w-40"
        >
          {available.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </SelectField>
      )}
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <LoadingRows rows={3} />
      ) : data.length === 0 ? (
        <Nothing>No {currency} income or spending in the last {TREND_MONTHS} months.</Nothing>
      ) : (
        <MonthlyChart months={data} currency={currency} />
      )}
    </>
  );
}

function AccountBalances({ accounts }: { accounts: Account[] }) {
  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
      {[...groupByCurrency(accounts)].map(([currency, rows]) => (
        <div key={currency}>
          <h3 className="border-b border-ink pb-1 text-sm font-medium text-muted">{currency}</h3>
          <ul>
            {rows.map((account) => (
              <li key={account.id} className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
                <span className="truncate">{account.name}</span>
                <Amount value={account.balance} currency={currency} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function BudgetUse() {
  const { data, error, reload } = useAsync(() => budgetsApi.list(today()), []);

  if (error) {
    return <ErrorState error={error} onRetry={reload} />;
  }
  if (!data) {
    return <LoadingRows rows={2} />;
  }
  if (data.length === 0) {
    return <Nothing>No budgets apply today. Set one up to see how much of it is used.</Nothing>;
  }

  return (
    <ul className="border-t border-ink">
      {data.map((budget: BudgetProgress) => (
        <li key={budget.id} className="border-b border-rule py-3">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="font-medium">
              {budget.name} {budget.remaining < 0 && <Badge tone="negative">Over budget</Badge>}
            </p>
            <p className="text-sm text-muted">
              <Amount value={budget.spent} currency={budget.currency} className="text-ink" /> of{" "}
              <Amount value={budget.allocated} currency={budget.currency} />
            </p>
          </div>
          <ProgressBar value={budget.spent} max={budget.allocated} label={`${budget.name} budget used`} />
        </li>
      ))}
    </ul>
  );
}

function Upcoming() {
  const until = addDays(today(), UPCOMING_DAYS);
  const { data, error, reload } = useAsync(() => recurringApi.upcoming(until), [until]);

  if (error) {
    return <ErrorState error={error} onRetry={reload} />;
  }
  if (!data) {
    return <LoadingRows rows={3} />;
  }
  if (data.length === 0) {
    return <Nothing>Nothing is due. Recurring bills and salary appear here once you set them up.</Nothing>;
  }

  return (
    <ul className="border-t border-ink">
      {data.map((item: Occurrence) => (
        <li key={`${item.ruleId}-${item.dueOn}`} className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
          <div className="min-w-0">
            <p className="truncate">
              {item.title} {item.overdue && <Badge tone="caution">Overdue</Badge>}
            </p>
            <p className="text-sm text-muted">
              {formatDate(item.dueOn)}, {item.accountName}
            </p>
          </div>
          <Amount value={item.kind === "income" ? item.amount : -item.amount} currency={item.currency} tone="flow" />
        </li>
      ))}
    </ul>
  );
}

function Recent() {
  const { data, error, reload } = useAsync(() => transactionsApi.list({ limit: RECENT_COUNT }), []);

  if (error) {
    return <ErrorState error={error} onRetry={reload} />;
  }
  if (!data) {
    return <LoadingRows rows={4} />;
  }
  if (data.rows.length === 0) {
    return <Nothing>No transactions yet. Record your first income or expense to see it here.</Nothing>;
  }

  return (
    <ul className="border-t border-ink">
      {data.rows.map((row: Transaction) => (
        <li key={row.id} className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
          <div className="min-w-0">
            <p className="truncate">{row.title}</p>
            <p className="text-sm text-muted">
              {formatDate(row.occurredOn)},{" "}
              {row.kind === "transfer"
                ? `${row.accountName} to ${row.toAccountName}`
                : (row.categoryName ?? "Uncategorised")}
            </p>
          </div>
          {row.kind === "transfer" ? (
            <Amount value={row.amount} currency={row.currency} />
          ) : (
            <Amount value={row.kind === "income" ? row.amount : -row.amount} currency={row.currency} tone="flow" />
          )}
        </li>
      ))}
    </ul>
  );
}
