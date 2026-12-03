import { useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { investments as investmentsApi } from "@/lib/api";
import type { Holding, Trade, Valuation } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, ErrorState, LoadingRows } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { assetKindLabels, formatUnitPrice } from "./asset-kinds";
import { TradeForm } from "./trade-form";
import { ValuationForm } from "./valuation-form";

interface AssetDetailProps {
  asset: Holding;
  onBack: () => void;
  // Called after a trade or price changes, so the holding figures refresh.
  onChanged: () => void;
}

// One asset in full: its position, every trade and its price history.
export function AssetDetail({ asset, onBack, onChanged }: AssetDetailProps) {
  const toast = useToast();
  const { locale } = usePreferences();
  const trades = useAsync(() => investmentsApi.trades(asset.id), [asset.id]);
  const valuations = useAsync(() => investmentsApi.valuations(asset.id), [asset.id]);

  const [trading, setTrading] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [deleting, setDeleting] = useState<Trade | null>(null);

  const refresh = () => {
    trades.reload();
    valuations.reload();
    onChanged();
  };

  const removeTrade = async () => {
    if (!deleting) {
      return;
    }
    try {
      await investmentsApi.removeTrade(deleting.id);
      toast.success("Trade deleted");
      refresh();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setDeleting(null);
    }
  };

  return (
    <>
      <Button variant="quiet" size="sm" icon={<ArrowLeft size={15} />} onClick={onBack}>
        All holdings
      </Button>

      <header className="mb-6 mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {asset.name} {asset.archived && <Badge>Archived</Badge>}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {[assetKindLabels[asset.kind], asset.symbol, asset.currency].filter(Boolean).join(", ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setPricing(true)}>Update price</Button>
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setTrading(true)}>
            Record trade
          </Button>
        </div>
      </header>

      <PositionSummary asset={asset} />
      {asset.notes && <p className="mt-3 max-w-prose text-sm text-muted">{asset.notes}</p>}

      <section aria-label="Trades" className="mt-8">
        <h2 className="mb-1 text-sm font-semibold">Trades</h2>
        {trades.error ? (
          <ErrorState error={trades.error} onRetry={trades.reload} />
        ) : !trades.data && trades.loading ? (
          <LoadingRows rows={3} />
        ) : trades.data && trades.data.length === 0 ? (
          <p className="border-y border-rule py-4 text-sm text-muted">
            No trades yet. Record your first purchase to start tracking this asset.
          </p>
        ) : (
          <TradeList trades={trades.data ?? []} currency={asset.currency} onDelete={setDeleting} />
        )}
      </section>

      <section aria-label="Price history" className="mt-8">
        <h2 className="mb-1 text-sm font-semibold">Price history</h2>
        {valuations.error ? (
          <ErrorState error={valuations.error} onRetry={valuations.reload} />
        ) : !valuations.data && valuations.loading ? (
          <LoadingRows rows={2} />
        ) : valuations.data && valuations.data.length === 0 ? (
          <p className="border-y border-rule py-4 text-sm text-muted">
            No price entered yet. Until you add one, this holding has no market value and is
            counted at cost.
          </p>
        ) : (
          <PriceHistory valuations={valuations.data ?? []} currency={asset.currency} />
        )}
      </section>

      {trading && (
        <TradeForm
          asset={asset}
          onClose={() => setTrading(false)}
          onSaved={() => {
            setTrading(false);
            refresh();
          }}
        />
      )}
      {pricing && (
        <ValuationForm
          asset={asset}
          onClose={() => setPricing(false)}
          onSaved={() => {
            setPricing(false);
            refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this trade?"
        message={
          deleting
            ? `The ${deleting.side === "buy" ? "purchase" : "sale"} of ${deleting.quantity} on ${formatDate(deleting.tradedOn, locale)} will be removed and the holding recalculated. A purchase cannot be deleted if a later sale depends on it.`
            : ""
        }
        confirmLabel="Delete trade"
        destructive
        onConfirm={removeTrade}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

// The headline figures for a holding, laid out as a small statement.
function PositionSummary({ asset }: { asset: Holding }) {
  const { locale } = usePreferences();
  const { currency } = asset;

  return (
    <dl className="grid gap-x-8 border-t border-ink sm:grid-cols-2">
      <SummaryRow label="Quantity held">
        <span className="figure">{asset.quantity}</span>
      </SummaryRow>
      <SummaryRow label="Average cost per unit">
        <span className="figure">
          {asset.averageCost ? formatUnitPrice(asset.averageCost, currency) : "None held"}
        </span>
      </SummaryRow>
      <SummaryRow label="Invested, fees included">
        <Amount value={asset.invested} currency={currency} />
      </SummaryRow>
      <SummaryRow label="Last price">
        <span className="figure">
          {asset.lastPrice && asset.lastValuedOn
            ? `${formatUnitPrice(asset.lastPrice, currency)} on ${formatDate(asset.lastValuedOn, locale)}`
            : "Not entered"}
        </span>
      </SummaryRow>
      <SummaryRow label="Market value">
        {asset.marketValue !== null ? <Amount value={asset.marketValue} currency={currency} /> : "No price yet"}
      </SummaryRow>
      <SummaryRow label="Unrealised gain or loss">
        {asset.unrealisedGain !== null ? (
          <Amount value={asset.unrealisedGain} currency={currency} tone="flow" />
        ) : (
          "No price yet"
        )}
      </SummaryRow>
      <SummaryRow label="Realised gain or loss">
        <Amount value={asset.realisedGain} currency={currency} tone="flow" />
      </SummaryRow>
    </dl>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

interface TradeListProps {
  trades: Trade[];
  currency: string;
  onDelete: (trade: Trade) => void;
}

function TradeList({ trades, currency, onDelete }: TradeListProps) {
  const { locale } = usePreferences();
  const sideLabel = (trade: Trade) => (trade.side === "buy" ? "Purchase" : "Sale");

  return (
    <>
      <table className="ledger max-md:hidden">
        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th className="figure">Quantity</th>
            <th className="figure">Price per unit</th>
            <th className="figure">Fees</th>
            <th>Notes</th>
            <th className="w-12">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade) => (
            <tr key={trade.id}>
              <td>{formatDate(trade.tradedOn, locale)}</td>
              <td>{sideLabel(trade)}</td>
              <td className="figure">{trade.quantity}</td>
              <td className="figure">{formatUnitPrice(trade.unitPrice, currency)}</td>
              <td className="figure">
                <Amount value={trade.fees} currency={currency} />
              </td>
              <td className="text-muted">{trade.notes ?? ""}</td>
              <td>
                <IconButton
                  label={`Delete ${sideLabel(trade).toLowerCase()} of ${formatDate(trade.tradedOn, locale)}`}
                  onClick={() => onDelete(trade)}
                >
                  <Trash2 size={15} />
                </IconButton>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="border-t border-ink md:hidden">
        {trades.map((trade) => (
          <li key={trade.id} className="flex items-center justify-between gap-3 border-b border-rule py-3">
            <div>
              <p className="font-medium">
                {sideLabel(trade)} of <span className="figure">{trade.quantity}</span>
              </p>
              <p className="text-sm text-muted">
                {formatDate(trade.tradedOn, locale)} at{" "}
                <span className="figure">{formatUnitPrice(trade.unitPrice, currency)}</span>
              </p>
            </div>
            <IconButton
              label={`Delete ${sideLabel(trade).toLowerCase()} of ${formatDate(trade.tradedOn, locale)}`}
              onClick={() => onDelete(trade)}
            >
              <Trash2 size={15} />
            </IconButton>
          </li>
        ))}
      </ul>
    </>
  );
}

// A line of the entered prices over time, with the entries listed below.
function PriceHistory({ valuations, currency }: { valuations: Valuation[]; currency: string }) {
  const { locale } = usePreferences();
  const points = valuations.map((valuation) => ({
    valuedOn: valuation.valuedOn,
    price: Number(valuation.unitPrice),
  }));
  const newestFirst = [...valuations].reverse();

  return (
    <>
      {/* One point is not a trend, so the chart waits for a second price. */}
      {points.length > 1 && (
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--rule)" vertical={false} />
              <XAxis
                dataKey="valuedOn"
                tickFormatter={(value: string) => formatDate(value, locale)}
                tick={{ fill: "var(--muted)", fontSize: 12 }}
                stroke="var(--rule)"
                minTickGap={40}
              />
              <YAxis
                domain={["auto", "auto"]}
                tick={{ fill: "var(--muted)", fontSize: 12 }}
                stroke="var(--rule)"
                width={64}
              />
              <Tooltip
                formatter={(value) => [formatUnitPrice(String(value), currency), "Price per unit"]}
                labelFormatter={(label) => formatDate(String(label), locale)}
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--rule)",
                  borderRadius: 5,
                  color: "var(--ink)",
                }}
              />
              <Line
                type="monotone"
                dataKey="price"
                stroke="var(--accent)"
                strokeWidth={2}
                dot={{ r: 3, fill: "var(--accent)" }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <ul className="mt-2 border-t border-ink">
        {newestFirst.map((valuation) => (
          <li
            key={valuation.valuedOn}
            className="flex items-baseline justify-between gap-3 border-b border-rule py-2 text-sm"
          >
            <span>{formatDate(valuation.valuedOn, locale)}</span>
            <span className="figure">{formatUnitPrice(valuation.unitPrice, currency)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
