import { useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { transactions as transactionsApi } from "@/lib/api";
import type { Account, Category } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { Amount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField } from "@/components/ui/field";
import { Badge } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { isOwnAccount } from "@/features/accounts/account-kinds";
import { detectDelimiter, parseCsv } from "./csv";
import { buildImportRows, guessMapping, importFields } from "./csv-import";
import type { ColumnMapping, DateFormat, ImportField, ImportOptions } from "./csv-import";
import { kindLabels } from "./transaction-form";

// How many checked rows the preview shows. Problems are always listed first.
const PREVIEW_ROWS = 12;

interface ImportDialogProps {
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onImported: () => void;
}

interface LoadedFile {
  name: string;
  header: string[];
  rows: string[][];
}

// Imports entries from a CSV file in three steps: choose the file, say which
// column is which, then check a preview. Nothing is saved until the last step
// is confirmed, and a file with any bad row is not imported at all.
export function ImportDialog({ accounts, categories, onClose, onImported }: ImportDialogProps) {
  const toast = useToast();
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [dateFormat, setDateFormat] = useState<DateFormat>("ymd");
  const [amountInMinorUnits, setAmountInMinorUnits] = useState(false);
  const [defaultKind, setDefaultKind] = useState<ImportOptions["defaultKind"]>("expense");
  const [defaultAccountId, setDefaultAccountId] = useState<number | null>(accounts.find(isOwnAccount)?.id ?? null);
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
      const guessed = guessMapping(header);
      setFile({ name: chosen.name, header, rows });
      setMapping(guessed);
      // Ledgerly's own export names its amount column this way.
      setAmountInMinorUnits(header[guessed.amount ?? -1]?.trim().toLowerCase() === "amount_minor_units");
      setReadError(null);
      setPreviewing(false);
    } catch {
      setReadError("That file could not be read.");
      setFile(null);
    }
  };

  const options: ImportOptions = { mapping, dateFormat, amountInMinorUnits, defaultKind, defaultAccountId };
  const checked = useMemo(
    () => (file && previewing ? buildImportRows(file.rows, options, accounts, categories) : []),
    // The options object is rebuilt on every render, so list what it is made of.
    [file, previewing, mapping, dateFormat, amountInMinorUnits, defaultKind, defaultAccountId, accounts, categories],
  );
  const problems = checked.filter((row) => row.error !== null);
  const valid = checked.flatMap((row) => (row.input ? [{ line: row.line, input: row.input }] : []));
  const mapped = importFields.every((field) => !field.required || mapping[field.id] !== undefined);

  const setColumn = (field: ImportField, value: string) => {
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
      const count = await transactionsApi.importRows(valid.map((row) => row.input));
      toast.success(`${count} ${count === 1 ? "entry" : "entries"} imported`);
      onImported();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  const accountName = (id: number) => accounts.find((account) => account.id === id)?.name ?? "";
  const currencyOf = (id: number) => accounts.find((account) => account.id === id)?.currency ?? "INR";

  return (
    <Dialog
      open
      title="Import from CSV"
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
              Import {checked.length} {checked.length === 1 ? "entry" : "entries"}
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
                {file.name} has {file.rows.length} {file.rows.length === 1 ? "row" : "rows"}. Date, title and
                amount must each be matched to a column.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {importFields.map((field) => (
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
                  value={dateFormat}
                  onChange={(event) => setDateFormat(event.target.value as DateFormat)}
                >
                  <option value="ymd">Year, month, day (2026-03-05)</option>
                  <option value="dmy">Day, month, year (05/03/2026)</option>
                  <option value="mdy">Month, day, year (03/05/2026)</option>
                </SelectField>
                <SelectField
                  label="Amounts are written as"
                  value={amountInMinorUnits ? "minor" : "decimal"}
                  onChange={(event) => setAmountInMinorUnits(event.target.value === "minor")}
                  hint="Ledgerly's own exports use minor units."
                >
                  <option value="decimal">Ordinary amounts (1,234.50)</option>
                  <option value="minor">Minor units (123450)</option>
                </SelectField>
                {mapping.kind === undefined && (
                  <SelectField
                    label="Rows are"
                    value={defaultKind}
                    onChange={(event) => setDefaultKind(event.target.value as ImportOptions["defaultKind"])}
                    hint="Used because no type column is matched."
                  >
                    <option value="expense">All expenses</option>
                    <option value="income">All income</option>
                    <option value="sign">Expenses when negative, income otherwise</option>
                  </SelectField>
                )}
                <SelectField
                  label="Account for rows without one"
                  value={defaultAccountId ?? ""}
                  onChange={(event) => setDefaultAccountId(event.target.value ? Number(event.target.value) : null)}
                >
                  {accounts.filter(isOwnAccount).map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({account.currency})
                    </option>
                  ))}
                </SelectField>
              </div>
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
              All {checked.length} rows are valid. Showing the first {Math.min(PREVIEW_ROWS, checked.length)}.
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="ledger text-sm">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entry</th>
                  <th>Account</th>
                  <th className="figure">Amount</th>
                </tr>
              </thead>
              <tbody>
                {valid.slice(0, PREVIEW_ROWS).map(({ line, input }) => (
                  <tr key={line}>
                    <td className="whitespace-nowrap">{formatDate(input.occurredOn)}</td>
                    <td>
                      {input.title} <Badge>{kindLabels[input.kind]}</Badge>
                    </td>
                    <td>{accountName(input.accountId)}</td>
                    <td className="figure">
                      <Amount value={input.amount} currency={currencyOf(input.accountId)} />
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
