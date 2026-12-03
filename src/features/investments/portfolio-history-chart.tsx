import { useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { investments as investmentsApi } from "@/lib/api";
import { formatMonth } from "@/lib/dates";
import { currencyInfo, formatMoney } from "@/lib/money";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { SelectField } from "@/components/ui/field";
import { ErrorState, LoadingRows } from "@/components/ui/feedback";

interface PortfolioHistoryChartProps {
  currency: string;
  // Changes whenever the holdings were reloaded, so the chart reloads too.
  revision: unknown;
}

// What the holdings in one currency cost and what they were worth at the end
// of each month. Other currencies are left out, because they cannot be added.
export function PortfolioHistoryChart({ currency, revision }: PortfolioHistoryChartProps) {
  const { locale } = usePreferences();
  const [months, setMonths] = useState(12);
  const { data, error, loading, reload } = useAsync(
    () => investmentsApi.history(currency, months),
    [currency, months, revision],
  );

  const scale = Math.pow(10, currencyInfo(currency).minorUnits);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const empty = (data ?? []).every((point) => point.invested === 0 && point.value === 0);

  return (
    <section aria-label="Portfolio history">
      <div className="mb-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Portfolio history in {currency}</h2>
          <p className="mt-0.5 max-w-prose text-sm text-muted">
            Cost of what you held against its value at each month end. Value uses the latest price
            you had entered by then. Months before a price was entered count the holding at cost.
          </p>
        </div>
        <SelectField
          label="Show"
          value={months}
          onChange={(event) => setMonths(Number(event.target.value))}
          className="w-40"
        >
          <option value={12}>Last 12 months</option>
          <option value={24}>Last 24 months</option>
        </SelectField>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows rows={3} />
      ) : empty ? (
        <p className="border-y border-rule py-4 text-sm text-muted">
          Nothing was held in {currency} in the last {months} months.
        </p>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--rule)" vertical={false} />
              <XAxis
                dataKey="month"
                tickFormatter={(month) => formatMonth(month, locale)}
                tick={{ fill: "var(--muted)", fontSize: 12 }}
                stroke="var(--rule)"
              />
              <YAxis
                tickFormatter={(minor: number) => compact.format(minor / scale)}
                tick={{ fill: "var(--muted)", fontSize: 12 }}
                stroke="var(--rule)"
                width={56}
              />
              <Tooltip
                formatter={(value) => formatMoney(Number(value), currency, { locale })}
                labelFormatter={(month) => formatMonth(String(month), locale)}
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--rule)",
                  borderRadius: 5,
                  color: "var(--ink)",
                  fontSize: 13,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 13 }} />
              <Line
                type="monotone"
                dataKey="invested"
                name="Invested cost"
                stroke="var(--muted)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="value"
                name="Value"
                stroke="var(--accent)"
                strokeWidth={2}
                dot={{ r: 3, fill: "var(--accent)" }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
