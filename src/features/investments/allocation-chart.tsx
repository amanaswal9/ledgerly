import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AssetKind, Holding } from "@/lib/api";
import { formatMoney } from "@/lib/money";
import { usePreferences } from "@/app/preferences";
import { assetKindLabels } from "./asset-kinds";

interface AllocationChartProps {
  // Holdings in a single currency.
  holdings: Holding[];
  currency: string;
}

// What a holding counts for: its last entered value, or its cost if never priced.
function worth(holding: Holding): number {
  return holding.marketValue ?? holding.invested;
}

// How the portfolio in one currency splits across asset types. Holdings in
// other currencies are left out, because they cannot be added together.
export function AllocationChart({ holdings, currency }: AllocationChartProps) {
  const { locale } = usePreferences();

  const totals = new Map<AssetKind, number>();
  for (const holding of holdings) {
    if (!holding.archived && worth(holding) > 0) {
      totals.set(holding.kind, (totals.get(holding.kind) ?? 0) + worth(holding));
    }
  }
  const total = [...totals.values()].reduce((sum, value) => sum + value, 0);
  const rows = [...totals]
    .map(([kind, value]) => ({ label: assetKindLabels[kind], value }))
    .sort((a, b) => b.value - a.value);

  if (rows.length === 0) {
    return (
      <p className="border-y border-rule py-4 text-sm text-muted">
        Nothing is held in {currency} yet, so there is no allocation to show.
      </p>
    );
  }

  const share = (value: number) => `${((value / total) * 100).toFixed(1)}%`;

  return (
    <figure>
      <div style={{ height: rows.length * 40 + 24 }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
            <XAxis type="number" hide domain={[0, "dataMax"]} />
            <YAxis
              type="category"
              dataKey="label"
              width={120}
              tick={{ fill: "var(--muted)", fontSize: 13 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: "var(--sunken)" }}
              formatter={(value) => [
                `${formatMoney(Number(value), currency, { locale })} (${share(Number(value))})`,
                "Value",
              ]}
              contentStyle={{
                background: "var(--surface)",
                border: "1px solid var(--rule)",
                borderRadius: 5,
                color: "var(--ink)",
              }}
            />
            <Bar dataKey="value" fill="var(--accent)" radius={[0, 3, 3, 0]} barSize={18} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* The same figures as text, for screen readers and for print. */}
      <figcaption className="mt-1 text-sm text-muted">
        {rows.map((row) => `${row.label} ${share(row.value)}`).join(", ")}. Holdings without a price
        are counted at cost.
      </figcaption>
    </figure>
  );
}
