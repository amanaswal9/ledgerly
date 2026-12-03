import { useState } from "react";
import { Archive, ArchiveRestore, Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { investments as investmentsApi } from "@/lib/api";
import type { Holding } from "@/lib/api";
import { formatDate, today } from "@/lib/dates";
import { groupByCurrency } from "@/lib/money";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { SelectField } from "@/components/ui/field";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { AllocationChart } from "./allocation-chart";
import { AssetDetail } from "./asset-detail";
import { AssetForm } from "./asset-form";
import { assetKindLabels, formatUnitPrice } from "./asset-kinds";
import { PortfolioHistoryChart } from "./portfolio-history-chart";
import { TradesImportDialog } from "./trades-import-dialog";

export function InvestmentsPage() {
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const { data, error, loading, reload } = useAsync(
    () => investmentsApi.list(showArchived),
    [showArchived],
  );

  // `null` adds a new asset. `undefined` means the form is closed.
  const [editing, setEditing] = useState<Holding | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Holding | null>(null);
  // The asset shown in full, tracked by id so its figures stay fresh.
  const [openId, setOpenId] = useState<number | null>(null);
  const [chartCurrency, setChartCurrency] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const groups = groupByCurrency(data ?? []);
  const currencyCodes = [...groups.keys()];
  const shownCurrency =
    chartCurrency && groups.has(chartCurrency) ? chartCurrency : (currencyCodes[0] ?? null);
  const opened = data?.find((holding) => holding.id === openId) ?? null;

  const setArchived = async (holding: Holding, archived: boolean) => {
    try {
      await investmentsApi.setArchived(holding.id, archived);
      toast.success(archived ? `${holding.name} archived` : `${holding.name} restored`);
      reload();
    } catch (reason) {
      toast.error(reason);
    }
  };

  const remove = async () => {
    if (!deleting) {
      return;
    }
    try {
      await investmentsApi.removeAsset(deleting.id);
      toast.success(`${deleting.name} deleted`);
      reload();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setDeleting(null);
    }
  };

  // Writes every trade of every asset to a file the user picks.
  const exportTrades = async () => {
    setExporting(true);
    try {
      const path = await save({
        title: "Export trades",
        defaultPath: `ledgerly-trades-${today()}.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (path) {
        const count = await investmentsApi.exportTradesCsv(path);
        toast.success(count === 1 ? "1 trade written to the file" : `${count} trades written to the file`);
      }
    } catch (reason) {
      toast.error(reason);
    } finally {
      setExporting(false);
    }
  };

  if (opened) {
    return <AssetDetail asset={opened} onBack={() => setOpenId(null)} onChanged={reload} />;
  }

  return (
    <>
      <PageHeader
        title="Investments"
        description="What you hold, what it cost and what it is worth at the last price you entered."
        actions={
          <>
            <Button icon={<Upload size={16} />} onClick={() => setImporting(true)}>
              Import trades from CSV
            </Button>
            <Button
              icon={<Download size={16} />}
              onClick={exportTrades}
              busy={exporting}
              disabled={!data || data.length === 0}
            >
              Export trades as CSV
            </Button>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)}>
              Add asset
            </Button>
          </>
        }
      />

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows />
      ) : data && data.length === 0 && !showArchived ? (
        <EmptyState
          title="No investments yet"
          action={
            <Button variant="primary" onClick={() => setEditing(null)}>
              Add your first asset
            </Button>
          }
        >
          Add a stock, fund, deposit, gold or any other asset, then record what you bought and
          the price it trades at today. If you already keep your trades in a spreadsheet, import
          them from a CSV file with the button above.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-10">
          {[...groups].map(([currency, rows]) => (
            <CurrencyGroup
              key={currency}
              currency={currency}
              rows={rows}
              onOpen={(holding) => setOpenId(holding.id)}
              onEdit={setEditing}
              onDelete={setDeleting}
              onArchive={setArchived}
            />
          ))}

          {shownCurrency && (
            <>
              {/* One picker drives both charts, since each works in a single currency. */}
              {currencyCodes.length > 1 && (
                <SelectField
                  label="Currency for the charts"
                  value={shownCurrency}
                  onChange={(event) => setChartCurrency(event.target.value)}
                  className="w-44"
                  hint="Charts never mix currencies."
                >
                  {currencyCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </SelectField>
              )}
              <section aria-label="Allocation by asset type">
                <h2 className="mb-3 text-sm font-semibold">Allocation by asset type in {shownCurrency}</h2>
                <AllocationChart holdings={groups.get(shownCurrency) ?? []} currency={shownCurrency} />
              </section>
              <PortfolioHistoryChart currency={shownCurrency} revision={data} />
            </>
          )}
        </div>
      )}

      <label className="mt-6 flex w-fit items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
        />
        Show archived assets
      </label>

      <p className="mt-6 max-w-prose border-t border-rule pt-3 text-[0.8rem] text-muted">
        Ledgerly uses the weighted average cost method for every asset type: a sale removes cost
        at the average cost per unit held just before it. There are no price feeds, so market
        values come only from the prices you enter. These figures are for tracking and are not
        tax advice. The trades export lists every purchase and sale, with fees in minor units
        (paise, cents), and can be imported again on another device.
      </p>

      {importing && (
        <TradesImportDialog
          onClose={() => setImporting(false)}
          onImported={() => {
            setImporting(false);
            reload();
          }}
        />
      )}

      {editing !== undefined && (
        <AssetForm
          asset={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this asset?"
        message={`"${deleting?.name}" will be removed for good, together with all of its trades and price history. To keep the history, archive it instead.`}
        confirmLabel="Delete asset"
        destructive
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

interface CurrencyGroupProps {
  currency: string;
  rows: Holding[];
  onOpen: (holding: Holding) => void;
  onEdit: (holding: Holding) => void;
  onDelete: (holding: Holding) => void;
  onArchive: (holding: Holding, archived: boolean) => void;
}

// Holdings in one currency with their own totals. Nothing is added across
// currencies because Ledgerly holds no exchange rates.
function CurrencyGroup({ currency, rows, onOpen, onEdit, onDelete, onArchive }: CurrencyGroupProps) {
  const { locale } = usePreferences();
  const active = rows.filter((row) => !row.archived);
  const priced = active.filter((row) => row.marketValue !== null);
  const unpriced = active.length - priced.length;

  const sum = (pick: (row: Holding) => number, from = active) =>
    from.reduce((total, row) => total + pick(row), 0);
  const invested = sum((row) => row.invested);
  const marketValue = sum((row) => row.marketValue ?? 0, priced);
  const unrealised = sum((row) => row.unrealisedGain ?? 0, priced);
  const realised = sum((row) => row.realisedGain);

  const openButton = (holding: Holding) => (
    <button
      type="button"
      onClick={() => onOpen(holding)}
      className="text-left font-medium underline decoration-rule underline-offset-4 hover:decoration-ink"
    >
      {holding.name}
    </button>
  );

  return (
    <section aria-label={`${currency} holdings`}>
      <h2 className="mb-1 text-sm font-semibold">{currency}</h2>

      {/* A table on wide screens. */}
      <div className="overflow-x-auto max-md:hidden">
        <table className="ledger">
          <thead>
            <tr>
              <th>Asset</th>
              <th className="figure">Quantity</th>
              <th className="figure">Invested</th>
              <th className="figure">Average cost</th>
              <th className="figure">Last price</th>
              <th className="figure">Market value</th>
              <th className="figure">Unrealised</th>
              <th className="figure">Realised</th>
              <th className="w-28">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((holding) => (
              <tr key={holding.id} className={holding.archived ? "text-muted" : undefined}>
                <td>
                  {openButton(holding)} {holding.archived && <Badge>Archived</Badge>}
                  <p className="text-[0.8rem] text-muted">
                    {[assetKindLabels[holding.kind], holding.symbol].filter(Boolean).join(", ")}
                  </p>
                </td>
                <td className="figure">{holding.quantity}</td>
                <td className="figure">
                  <Amount value={holding.invested} currency={currency} />
                </td>
                <td className="figure">
                  {holding.averageCost ? formatUnitPrice(holding.averageCost, currency) : ""}
                </td>
                <td className="figure">
                  {holding.lastPrice && holding.lastValuedOn ? (
                    <>
                      {formatUnitPrice(holding.lastPrice, currency)}
                      <p className="text-[0.8rem] text-muted">
                        {formatDate(holding.lastValuedOn, locale)}
                      </p>
                    </>
                  ) : (
                    <span className="text-muted">Not entered</span>
                  )}
                </td>
                <td className="figure">
                  {holding.marketValue !== null && (
                    <Amount value={holding.marketValue} currency={currency} />
                  )}
                </td>
                <td className="figure">
                  {holding.unrealisedGain !== null && (
                    <Amount value={holding.unrealisedGain} currency={currency} tone="flow" />
                  )}
                </td>
                <td className="figure">
                  <Amount value={holding.realisedGain} currency={currency} tone="flow" />
                </td>
                <td>
                  <RowActions holding={holding} onEdit={onEdit} onDelete={onDelete} onArchive={onArchive} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td>Total in {currency}</td>
              <td />
              <td className="figure">
                <Amount value={invested} currency={currency} />
              </td>
              <td />
              <td />
              <td className="figure">
                <Amount value={marketValue} currency={currency} />
              </td>
              <td className="figure">
                <Amount value={unrealised} currency={currency} tone="flow" />
              </td>
              <td className="figure">
                <Amount value={realised} currency={currency} tone="flow" />
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* A list on phones, where nine columns will not fit. */}
      <ul className="border-t border-ink md:hidden">
        {rows.map((holding) => (
          <li key={holding.id} className={holding.archived ? "border-b border-rule py-3 text-muted" : "border-b border-rule py-3"}>
            <div className="flex items-baseline justify-between gap-3">
              <p>
                {openButton(holding)} {holding.archived && <Badge>Archived</Badge>}
              </p>
              {holding.marketValue !== null ? (
                <Amount value={holding.marketValue} currency={currency} />
              ) : (
                <span className="text-sm text-muted">No price yet</span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-muted">
              <span className="figure">{holding.quantity}</span> units, invested{" "}
              <Amount value={holding.invested} currency={currency} />
            </p>
            <div className="mt-1 flex items-center justify-between">
              <p className="text-sm">
                {holding.unrealisedGain !== null && (
                  <>
                    <span className="text-muted">Unrealised </span>
                    <Amount value={holding.unrealisedGain} currency={currency} tone="flow" />
                  </>
                )}
              </p>
              <RowActions holding={holding} onEdit={onEdit} onDelete={onDelete} onArchive={onArchive} />
            </div>
          </li>
        ))}
        <li className="flex flex-col gap-1 py-3 text-sm">
          <p className="flex justify-between gap-3">
            <span className="text-muted">Invested in {currency}</span>
            <Amount value={invested} currency={currency} className="font-semibold" />
          </p>
          <p className="flex justify-between gap-3">
            <span className="text-muted">Market value</span>
            <Amount value={marketValue} currency={currency} className="font-semibold" />
          </p>
          <p className="flex justify-between gap-3">
            <span className="text-muted">Unrealised</span>
            <Amount value={unrealised} currency={currency} tone="flow" />
          </p>
          <p className="flex justify-between gap-3">
            <span className="text-muted">Realised</span>
            <Amount value={realised} currency={currency} tone="flow" />
          </p>
        </li>
      </ul>

      {unpriced > 0 && (
        <p className="mt-2 text-[0.8rem] text-muted">
          {unpriced === 1
            ? "1 holding has no price yet and is left out of the market value and unrealised totals."
            : `${unpriced} holdings have no price yet and are left out of the market value and unrealised totals.`}
        </p>
      )}
    </section>
  );
}

type RowActionsProps = Pick<CurrencyGroupProps, "onEdit" | "onDelete" | "onArchive"> & {
  holding: Holding;
};

function RowActions({ holding, onEdit, onDelete, onArchive }: RowActionsProps) {
  return (
    <div className="flex justify-end">
      <IconButton label={`Edit ${holding.name}`} onClick={() => onEdit(holding)}>
        <Pencil size={15} />
      </IconButton>
      <IconButton
        label={holding.archived ? `Restore ${holding.name}` : `Archive ${holding.name}`}
        onClick={() => onArchive(holding, !holding.archived)}
      >
        {holding.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
      </IconButton>
      <IconButton label={`Delete ${holding.name}`} onClick={() => onDelete(holding)}>
        <Trash2 size={15} />
      </IconButton>
    </div>
  );
}
