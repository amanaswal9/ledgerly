import { useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { investments as investmentsApi } from "@/lib/api";
import type { AssetKind } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { usePreferences } from "@/app/preferences";
import { detectDelimiter, parseCsv } from "@/features/transactions/csv";
import { Amount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CurrencyField, SelectField } from "@/components/ui/field";
import { Badge } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { assetKindLabels, formatUnitPrice } from "./asset-kinds";
import { buildTradeRows, EXPORTED_FEES_HEADER, guessTradeMapping, tradeFields } from "./trades-import";
import type { DateLayout, TradeField, TradeImportOptions, TradeMapping } from "./trades-import";

// How many checked rows the preview shows. Problems are always listed first.
const PREVIEW_ROWS = 12;

interface TradesImportDialogProps {
  onClose: () => void;
  onImported: () => void;
}

interface LoadedFile {
  name: string;
  header: string[];
  rows: string[][];
}

// Imports purchases and sales from a CSV file in three steps: choose the
// file, say which column is which, then check a preview. Nothing is saved
// until the last step is confirmed, and a file with any bad row is not
// imported at all.
export function TradesImportDialog({ onClose, onImported }: TradesImportDialogProps) {
  const toast = useToast();
  const { defaultCurrency, locale } = usePreferences();

  const [file, setFile] = useState<LoadedFile | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<TradeMapping>({});
  const [dateLayout, setDateLayout] = useState<DateLayout>("ymd");
  const [feesInMinorUnits, setFeesInMinorUnits] = useState(false);
  const [defaultKind, setDefaultKind] = useState<AssetKind>("stock");
  const [fallbackCurrency, setFallbackCurrency] = useState(defaultCurrency);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    if (!chosen) {
      return;
    }
    try {
      const text = await chosen.text();
      const [header, ...rows] = parseCsv(text, detectDelimiter(text));
      if (!header || rows.length === 0) {
        setReadError("That file has no rows under its header line.");
        setFile(null);
        return;
      }
      const guessed = guessTradeMapping(header);
      setFile({ name: chosen.name, header, rows });
      setMapping(guessed);
      // Ledgerly's own export names its fees column this way.
      setFeesInMinorUnits(header[guessed.fees ?? -1]?.trim().toLowerCase() === EXPORTED_FEES_HEADER);
      setReadError(null);
      setPreviewing(false);
    } catch {
      setReadError("That file could not be read.");
      setFile(null);
    }
  };

  const checked = useMemo(() => {
    if (!file || !previewing) {
      return [];
    }
    const options: TradeImportOptions = {
      mapping,
      dateLayout,
      feesInMinorUnits,
      defaultKind,
      defaultCurrency: fallbackCurrency,
    };
    return buildTradeRows(file.rows, options);
  }, [file, previewing, mapping, dateLayout, feesInMinorUnits, defaultKind, fallbackCurrency]);

  const problems = checked.filter((row) => row.error !== null);
  const valid = checked.flatMap((row) => (row.input ? [{ line: row.line, input: row.input }] : []));
  const mapped = tradeFields.every((field) => !field.required || mapping[field.id] !== undefined);

  const setColumn = (field: TradeField, value: string) => {
    setMapping((current) => {
      const next = { ...current };
      if (value === "") {
        delete next[field];
      } else {
        next[field] = Number(value);
      }
      return next;
    });
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const count = await investmentsApi.importTrades(valid.map((row) => row.input));
      toast.success(`${count} ${count === 1 ? "trade" : "trades"} imported`);
      onImported();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="Import trades from CSV"
      description={
        previewing
          ? "Check the rows below. Nothing has been saved yet."
          : "Choose a file, then tell Ledgerly which column holds what."
      }
      onClose={onClose}
      footer={
        previewing ? (
          <>
            <Button onClick={() => setPreviewing(false)}>Back to columns</Button>
            <Button
              variant="primary"
              disabled={problems.length > 0 || checked.length === 0}
              busy={busy}
              onClick={confirm}
            >
              Import {checked.length} {checked.length === 1 ? "trade" : "trades"}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!file || !mapped} onClick={() => setPreviewing(true)}>
              Preview import
            </Button>
          </>
        )
      }
    >
      {!previewing && (
        <>
          <p className="text-sm text-muted">
            Each row is one purchase or sale. A row is added to the asset with the same name and
            currency, and the asset is created if you do not have it yet. Importing the same file
            twice records every trade twice.
          </p>
          <label className="flex flex-col gap-1 text-[0.8rem] font-medium">
            CSV file
            <input type="file" accept=".csv,text/csv" onChange={readFile} className="text-sm font-normal" />
          </label>
          {readError && (
            <p role="alert" className="text-sm text-negative">
              {readError}
            </p>
          )}

          {file && (
            <>
              <p className="text-sm text-muted">
                {file.name} has {file.rows.length} {file.rows.length === 1 ? "row" : "rows"}. Asset name,
                date, quantity and unit price must each be matched to a column.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {tradeFields.map((field) => (
                  <SelectField
                    key={field.id}
                    label={field.required ? field.label : `${field.label} (optional)`}
                    value={mapping[field.id] ?? ""}
                    onChange={(event) => setColumn(field.id, event.target.value)}
                  >
                    <option value="">Not in this file</option>
                    {file.header.map((name, index) => (
                      <option key={index} value={index}>
                        {name || `Column ${index + 1}`}
                      </option>
                    ))}
                  </SelectField>
                ))}
              </div>

              <div className="grid gap-3 border-t border-rule pt-4 sm:grid-cols-2">
                <SelectField
                  label="Date layout"
                  value={dateLayout}
                  onChange={(event) => setDateLayout(event.target.value as DateLayout)}
                >
                  <option value="ymd">Year, month, day (2026-03-05)</option>
                  <option value="dmy">Day, month, year (05/03/2026)</option>
                  <option value="mdy">Month, day, year (03/05/2026)</option>
                </SelectField>
                {mapping.fees !== undefined && (
                  <SelectField
                    label="Fees are written as"
                    value={feesInMinorUnits ? "minor" : "decimal"}
                    onChange={(event) => setFeesInMinorUnits(event.target.value === "minor")}
                    hint="Ledgerly's own export writes fees in minor units, such as paise or cents."
                  >
                    <option value="decimal">Ordinary amounts (12.50)</option>
                    <option value="minor">Minor units (1250)</option>
                  </SelectField>
                )}
                <SelectField
                  label="Asset type for rows without one"
                  value={defaultKind}
                  onChange={(event) => setDefaultKind(event.target.value as AssetKind)}
                  hint="Only used when an asset has to be created."
                >
                  {Object.entries(assetKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </SelectField>
                <CurrencyField
                  label="Currency for rows without one"
                  value={fallbackCurrency}
                  onChange={setFallbackCurrency}
                />
              </div>
              {mapping.side === undefined && (
                <p className="text-sm text-muted">
                  No column says whether a row is a purchase or a sale, so every row will be read as a
                  purchase.
                </p>
              )}
            </>
          )}
        </>
      )}

      {previewing && (
        <>
          {problems.length > 0 ? (
            <div role="alert" className="rounded-md border border-negative bg-negative-soft px-3 py-2.5 text-sm">
              <p className="font-medium">
                {problems.length} of {checked.length} rows cannot be imported.
              </p>
              <p className="mt-0.5 text-muted">
                Fix them in the file or go back and change the column settings. Nothing is imported until
                every row is valid.
              </p>
              <ul className="mt-2 flex flex-col gap-1">
                {problems.slice(0, PREVIEW_ROWS).map((row) => (
                  <li key={row.line}>
                    Line {row.line}: {row.error}
                  </li>
                ))}
              </ul>
              {problems.length > PREVIEW_ROWS && (
                <p className="mt-1 text-muted">And {problems.length - PREVIEW_ROWS} more.</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">
              All {checked.length} rows can be read. Showing the first {Math.min(PREVIEW_ROWS, checked.length)}.
              Sales are checked against earlier purchases when you import, and the whole file is
              refused if one would sell more than is held.
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="ledger text-sm">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Asset</th>
                  <th className="figure">Quantity</th>
                  <th className="figure">Unit price</th>
                  <th className="figure">Fees</th>
                </tr>
              </thead>
              <tbody>
                {valid.slice(0, PREVIEW_ROWS).map(({ line, input }) => (
                  <tr key={line}>
                    <td className="whitespace-nowrap">{formatDate(input.tradedOn, locale)}</td>
                    <td>
                      {input.assetName} <Badge>{input.side === "buy" ? "Buy" : "Sell"}</Badge>
                      <p className="text-[0.8rem] text-muted">
                        {assetKindLabels[input.kind]}, {input.currency}
                      </p>
                    </td>
                    <td className="figure">{input.quantity}</td>
                    <td className="figure">{formatUnitPrice(input.unitPrice, input.currency)}</td>
                    <td className="figure">
                      <Amount value={input.fees} currency={input.currency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Dialog>
  );
}
