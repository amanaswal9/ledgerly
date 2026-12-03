import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MonthTotal } from "@/lib/api";
import { formatMonth } from "@/lib/dates";
import { currencyInfo, formatMoney } from "@/lib/money";
import { usePreferences } from "@/app/preferences";

interface MonthlyChartProps {
  months: MonthTotal[];
  currency: string;
}

// Income and spending side by side for each month, in one currency.
// Colours come from the theme tokens so the chart follows light and dark mode.
export function MonthlyChart({ months, currency }: MonthlyChartProps) {
  const { locale } = usePreferences();
  const scale = Math.pow(10, currencyInfo(currency).minorUnits);

  // The axis works in whole currency units. Exact figures are in the tooltip.
  const data = months.map((month) => ({
    month: formatMonth(month.month, locale),
    Income: month.income / scale,
    Spending: month.expense / scale,
  }));
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const exact = (value: unknown) => formatMoney(Math.round(Number(value) * scale), currency, { locale });

  return (
    <div className="h-64 w-full" role="img" aria-label={`Monthly income and spending in ${currency}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--rule)" />
          <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: "var(--rule)" }} tick={{ fill: "var(--muted)", fontSize: 12 }} />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--muted)", fontSize: 12 }}
            tickFormatter={(value: number) => compact.format(value)}
          />
          <Tooltip
            cursor={{ fill: "var(--sunken)" }}
            formatter={(value) => exact(value)}
            contentStyle={{
              background: "var(--surface)",
              border: "1px solid var(--rule)",
              borderRadius: 5,
              color: "var(--ink)",
              fontSize: 13,
            }}
          />
          <Legend iconType="square" wrapperStyle={{ fontSize: 13, color: "var(--muted)" }} />
          <Bar dataKey="Income" fill="var(--accent)" radius={[2, 2, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          <Bar dataKey="Spending" fill="var(--negative)" radius={[2, 2, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
