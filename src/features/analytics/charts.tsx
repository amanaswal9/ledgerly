// The charts on the analytics screen.
//
// Every chart works in one currency and takes amounts in minor units. Colours
// come from the design tokens through CSS variables, so the same code draws
// correctly in the light and dark themes and when printed.
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CategoryTotal, MonthTotal, NetWorthPoint, PortfolioPoint, YearTotal } from "@/lib/api";
import { formatMonth } from "@/lib/dates";
import { currencyInfo, formatMoney } from "@/lib/money";
import { usePreferences } from "@/app/preferences";

const axisTick = { fill: "var(--muted)", fontSize: 12 };

const tooltipStyle = {
  background: "var(--surface)",
  border: "1px solid var(--rule)",
  borderRadius: 5,
  color: "var(--ink)",
  fontSize: 13,
};

// Formatters for one currency: full amounts for tooltips, short ones for axes.
function useFormatters(currency: string) {
  const { locale } = usePreferences();
  const scale = Math.pow(10, currencyInfo(currency).minorUnits);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });

  return {
    locale,
    full: (minor: unknown) => formatMoney(Number(minor), currency, { locale }),
    short: (minor: number) => compact.format(minor / scale),
  };
}

interface ChartPanelProps {
  title: string;
  // One sentence on how to read the chart.
  description: string;
  // Shown instead of the chart when there is nothing to draw.
  emptyMessage: string;
  empty: boolean;
  height?: number;
  children: ReactNode;
}

// A titled frame that gives its chart a fixed height, or explains why it is empty.
export function ChartPanel({ title, description, emptyMessage, empty, height = 260, children }: ChartPanelProps) {
  return (
    <section aria-label={title} className="break-inside-avoid">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-0.5 max-w-prose text-sm text-muted">{description}</p>
      {empty ? (
        <p className="mt-3 border-y border-rule py-6 text-sm text-muted">{emptyMessage}</p>
      ) : (
        <div className="mt-3" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

interface MonthlyProps {
  months: MonthTotal[];
  currency: string;
}

const noEntries = "No income or spending was recorded in this currency for these dates.";

// Income next to spending for each month.
export function IncomeSpendingChart({ months, currency }: MonthlyProps) {
  const { locale, full, short } = useFormatters(currency);

  return (
    <ChartPanel
      title="Income and spending by month"
      description="Two bars per month. When the spending bar is the taller one, more went out than came in."
      emptyMessage={noEntries}
      empty={months.length === 0}
    >
      <BarChart data={months} barGap={2}>
        <CartesianGrid stroke="var(--rule)" vertical={false} />
        <XAxis dataKey="month" tickFormatter={(month) => formatMonth(month, locale)} tick={axisTick} stroke="var(--rule)" />
        <YAxis tickFormatter={short} tick={axisTick} stroke="var(--rule)" width={56} />
        <Tooltip
          formatter={(value) => full(value)}
          labelFormatter={(month) => formatMonth(String(month), locale)}
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--sunken)" }}
        />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <Bar dataKey="income" name="Income" fill="var(--accent)" isAnimationActive={false} />
        <Bar dataKey="expense" name="Spending" fill="var(--negative)" isAnimationActive={false} />
      </BarChart>
    </ChartPanel>
  );
}

// Income minus spending for each month.
export function NetCashFlowChart({ months, currency }: MonthlyProps) {
  const { locale, full, short } = useFormatters(currency);
  const data = months.map((month) => ({ month: month.month, net: month.income - month.expense }));

  return (
    <ChartPanel
      title="Net cash flow by month"
      description="Income minus spending. Bars below the line are months that ended in the red."
      emptyMessage={noEntries}
      empty={data.length === 0}
    >
      <BarChart data={data}>
        <CartesianGrid stroke="var(--rule)" vertical={false} />
        <XAxis dataKey="month" tickFormatter={(month) => formatMonth(month, locale)} tick={axisTick} stroke="var(--rule)" />
        <YAxis tickFormatter={short} tick={axisTick} stroke="var(--rule)" width={56} />
        <Tooltip
          formatter={(value) => full(value)}
          labelFormatter={(month) => formatMonth(String(month), locale)}
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--sunken)" }}
        />
        <ReferenceLine y={0} stroke="var(--muted)" />
        <Bar dataKey="net" name="Net cash flow" isAnimationActive={false}>
          {data.map((entry) => (
            <Cell key={entry.month} fill={entry.net < 0 ? "var(--negative)" : "var(--accent)"} />
          ))}
        </Bar>
      </BarChart>
    </ChartPanel>
  );
}

// What was kept each month, with a line adding the months up.
export function SavingsChart({ months, currency }: MonthlyProps) {
  const { locale, full, short } = useFormatters(currency);
  let runningTotal = 0;
  const data = months.map((month) => {
    const saved = month.income - month.expense;
    runningTotal += saved;
    return { month: month.month, saved, total: runningTotal };
  });

  return (
    <ChartPanel
      title="Savings by month"
      description="Each bar is what was left of the income of that month after spending. The line adds the months up, starting from zero at the first month shown."
      emptyMessage={noEntries}
      empty={data.length === 0}
    >
      <ComposedChart data={data}>
        <CartesianGrid stroke="var(--rule)" vertical={false} />
        <XAxis dataKey="month" tickFormatter={(month) => formatMonth(month, locale)} tick={axisTick} stroke="var(--rule)" />
        <YAxis tickFormatter={short} tick={axisTick} stroke="var(--rule)" width={56} />
        <Tooltip
          formatter={(value) => full(value)}
          labelFormatter={(month) => formatMonth(String(month), locale)}
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--sunken)" }}
        />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <ReferenceLine y={0} stroke="var(--muted)" />
        <Bar dataKey="saved" name="Saved in the month" isAnimationActive={false}>
          {data.map((entry) => (
            <Cell key={entry.month} fill={entry.saved < 0 ? "var(--negative)" : "var(--accent)"} />
          ))}
        </Bar>
        <Line
          type="monotone"
          dataKey="total"
          name="Saved so far"
          stroke="var(--ink)"
          strokeWidth={2}
          dot={{ r: 3, fill: "var(--ink)" }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartPanel>
  );
}

// Income next to spending for each calendar year on record.
export function AnnualComparisonChart({ years, currency }: { years: YearTotal[]; currency: string }) {
  const { full, short } = useFormatters(currency);

  return (
    <ChartPanel
      title="Year by year"
      description="Income and spending for every calendar year you have entries for. This chart covers all years, whatever period is chosen above."
      emptyMessage="No income or spending matching these filters has been recorded in this currency yet."
      empty={years.length === 0}
    >
      <BarChart data={years} barGap={2}>
        <CartesianGrid stroke="var(--rule)" vertical={false} />
        <XAxis dataKey="year" tick={axisTick} stroke="var(--rule)" />
        <YAxis tickFormatter={short} tick={axisTick} stroke="var(--rule)" width={56} />
        <Tooltip formatter={(value) => full(value)} contentStyle={tooltipStyle} cursor={{ fill: "var(--sunken)" }} />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <Bar dataKey="income" name="Income" fill="var(--accent)" isAnimationActive={false} />
        <Bar dataKey="expense" name="Spending" fill="var(--negative)" isAnimationActive={false} />
      </BarChart>
    </ChartPanel>
  );
}

interface CategoryChartProps {
  title: string;
  description: string;
  emptyMessage: string;
  totals: CategoryTotal[];
  currency: string;
  // A CSS colour for the bars.
  colour: string;
}

// One horizontal bar per top-level category, largest first.
export function CategoryChart({ title, description, emptyMessage, totals, currency, colour }: CategoryChartProps) {
  const { full, short } = useFormatters(currency);

  return (
    <ChartPanel
      title={title}
      description={description}
      emptyMessage={emptyMessage}
      empty={totals.length === 0}
      height={Math.max(120, totals.length * 34 + 40)}
    >
      <BarChart data={totals} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid stroke="var(--rule)" horizontal={false} />
        <XAxis type="number" tickFormatter={short} tick={axisTick} stroke="var(--rule)" />
        <YAxis type="category" dataKey="name" tick={axisTick} stroke="var(--rule)" width={116} />
        <Tooltip formatter={(value) => full(value)} contentStyle={tooltipStyle} cursor={{ fill: "var(--sunken)" }} />
        <Bar dataKey="total" name="Total" fill={colour} barSize={16} isAnimationActive={false} />
      </BarChart>
    </ChartPanel>
  );
}

// Month-end account balances plus investments, in one currency.
export function NetWorthHistoryChart({ points, currency }: { points: NetWorthPoint[]; currency: string }) {
  const { locale, full, short } = useFormatters(currency);
  const flat = points.every((point) => point.accounts === 0 && point.investments === 0);

  return (
    <ChartPanel
      title="Net worth over the last 12 months"
      description={`Month-end balance of your ${currency} accounts plus your ${currency} investments. Accounts that are owed, such as credit cards, count as negative. Investments use the latest price entered by each month end, or their cost when none was. Money in other currencies is not included.`}
      emptyMessage={`You held no ${currency} balance or investments in the last 12 months.`}
      empty={flat}
    >
      <LineChart data={points}>
        <CartesianGrid stroke="var(--rule)" vertical={false} />
        <XAxis dataKey="month" tickFormatter={(month) => formatMonth(month, locale)} tick={axisTick} stroke="var(--rule)" />
        <YAxis tickFormatter={short} tick={axisTick} stroke="var(--rule)" width={56} />
        <Tooltip
          formatter={(value) => full(value)}
          labelFormatter={(month) => formatMonth(String(month), locale)}
          contentStyle={tooltipStyle}
        />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <ReferenceLine y={0} stroke="var(--muted)" />
        <Line type="monotone" dataKey="accounts" name="Accounts" stroke="var(--muted)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="investments" name="Investments" stroke="var(--caution)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="net" name="Net worth" stroke="var(--ink)" strokeWidth={2.5} dot={{ r: 3, fill: "var(--ink)" }} isAnimationActive={false} />
      </LineChart>
    </ChartPanel>
  );
}

// What the holdings cost against what they were worth, with the gap as bars.
export function InvestmentPerformanceChart({ points, currency }: { points: PortfolioPoint[]; currency: string }) {
  const { locale, full, short } = useFormatters(currency);
  const data = points.map((point) => ({ ...point, gain: point.value - point.invested }));
  const empty = points.every((point) => point.invested === 0 && point.value === 0);

  return (
    <ChartPanel
      title="Investment performance over the last 12 months"
      description={`Cost of your ${currency} holdings against their value at each month end. The bars are the difference: a gain above the line, a loss below it. Gains already taken by selling are not part of this chart.`}
      emptyMessage={`You held no ${currency} investments in the last 12 months.`}
      empty={empty}
    >
      <ComposedChart data={data}>
        <CartesianGrid stroke="var(--rule)" vertical={false} />
        <XAxis dataKey="month" tickFormatter={(month) => formatMonth(month, locale)} tick={axisTick} stroke="var(--rule)" />
        <YAxis tickFormatter={short} tick={axisTick} stroke="var(--rule)" width={56} />
        <Tooltip
          formatter={(value) => full(value)}
          labelFormatter={(month) => formatMonth(String(month), locale)}
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--sunken)" }}
        />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <ReferenceLine y={0} stroke="var(--muted)" />
        <Bar dataKey="gain" name="Unrealised gain or loss" barSize={14} isAnimationActive={false}>
          {data.map((entry) => (
            <Cell key={entry.month} fill={entry.gain < 0 ? "var(--negative)" : "var(--accent)"} />
          ))}
        </Bar>
        <Line type="monotone" dataKey="invested" name="Invested cost" stroke="var(--muted)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="value" name="Value" stroke="var(--ink)" strokeWidth={2} dot={{ r: 3, fill: "var(--ink)" }} isAnimationActive={false} />
      </ComposedChart>
    </ChartPanel>
  );
}
