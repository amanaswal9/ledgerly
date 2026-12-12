import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { save as chooseSavePath } from "@tauri-apps/plugin-dialog";
import { Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { accounts as accountsApi, categories as categoriesApi, transactions as transactionsApi } from "@/lib/api";
import type { Transaction, TransactionFilter, TransactionKind } from "@/lib/api";
import { formatDate, fromIso, today } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { useAsync } from "@/lib/use-async";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import { CardStack } from "@/components/ui/entry-card";
import { usePreferences } from "@/app/preferences";
import { formatMoney } from "@/lib/money";
import { useToast } from "@/components/ui/toast";
import { CategoryOptions } from "./category-options";
import { ImportDialog } from "./import-dialog";
import { TransactionCard } from "./transaction-card";
import { TransactionForm, kindLabels } from "./transaction-form";

const PAGE_SIZE = 50;

// How long to wait after the last keystroke before searching.
const SEARCH_DELAY_MS = 250;

type Sort = NonNullable<TransactionFilter["sort"]>;

const sortLabels: Record<Sort, string> = {
  date_desc: "Newest first",
  date_asc: "Oldest first",
  amount_desc: "Largest amount first",
  amount_asc: "Smallest amount first",
};

export function TransactionsPage() {
  const toast = useToast();

  // Filters. An empty string means "no filter" so the controls stay simple.
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState<TransactionKind | "">("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [sort, setSort] = useState<Sort>("date_desc");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchText), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const filter: TransactionFilter = {
    search: search || undefined,
    from: from || undefined,
    to: to || undefined,
    kind: kind || undefined,
    accountId: accountId ? Number(accountId) : undefined,
    categoryId: categoryId ? Number(categoryId) : undefined,
    sort,
  };
  const filtered = Boolean(search || from || to || kind || accountId || categoryId);
  // Filters other than search, counted for the phone's filter button.
  const activeFilters = [from, to, kind, accountId, categoryId].filter(Boolean).length + (sort === "date_desc" ? 0 : 1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Any change to the filters starts again from the first page.
  useEffect(() => setPage(0), [search, from, to, kind, accountId, categoryId, sort]);

  const list = useAsync(
    () => transactionsApi.list({ ...filter, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    [search, from, to, kind, accountId, categoryId, sort, page],
  );
  const accounts = useAsync(() => accountsApi.list(true), []);
  const categories = useAsync(() => categoriesApi.list(), []);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  // `null` adds a new entry. `undefined` means the form is closed.
  const [editing, setEditing] = useState<Transaction | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  // Ids waiting for the delete confirmation.
  const [deleting, setDeleting] = useState<number[] | null>(null);
  const [bulkCategory, setBulkCategory] = useState("");

  // The add button in the bar and the rail opens the form here.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setEditing(null);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  // Selection only ever refers to rows on screen.
  useEffect(() => setSelected(new Set()), [list.data]);

  const refresh = () => {
    list.reload();
    accounts.reload();
  };

  const toggle = (id: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id)));
  };

  const remove = async () => {
    if (!deleting) {
      return;
    }
    try {
      const count = await transactionsApi.remove(deleting);
      toast.success(`${count} ${count === 1 ? "entry" : "entries"} deleted`);
      refresh();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setDeleting(null);
    }
  };

  const applyCategory = async () => {
    if (bulkCategory === "") {
      return;
    }
    try {
      const target = bulkCategory === "none" ? null : Number(bulkCategory);
      const count = await transactionsApi.setCategory([...selected], target);
      toast.success(`Category changed on ${count} ${count === 1 ? "entry" : "entries"}`);
      setBulkCategory("");
      list.reload();
    } catch (reason) {
      toast.error(reason);
    }
  };

  const exportCsv = async () => {
    try {
      const path = await chooseSavePath({
        title: "Export transactions",
        defaultPath: `ledgerly-transactions-${today()}.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (!path) {
        return;
      }
      const count = await transactionsApi.exportCsv(filter, path);
      toast.success(`${count} ${count === 1 ? "entry" : "entries"} exported`);
    } catch (reason) {
      toast.error(reason);
    }
  };

  const clearFilters = () => {
    setSearchText("");
    setFrom("");
    setTo("");
    setKind("");
    setAccountId("");
    setCategoryId("");
  };

  const allAccounts = accounts.data ?? [];
  const allCategories = categories.data ?? [];
  // Forms offer active accounts, plus an archived one the entry already uses.
  const formAccounts = allAccounts.filter(
    (account) => !account.archived || account.id === editing?.accountId || account.id === editing?.toAccountId,
  );
  const selectedKinds = new Set(rows.filter((row) => selected.has(row.id)).map((row) => row.kind));

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Income, spending and transfers between your own accounts."
        actions={
          <>
            <Button icon={<Upload size={16} />} onClick={() => setImporting(true)}>
              Import CSV
            </Button>
            <Button icon={<Download size={16} />} onClick={exportCsv} disabled={total === 0}>
              Export CSV
            </Button>
            {/* Phones have the round add button instead. */}
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)} className="max-md:hidden">
              Add entry
            </Button>
          </>
        }
      />

      <section aria-label="Filters" className="no-print mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label="Search"
          type="search"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="Title, notes, payee or tag"
          className="sm:col-span-2"
        />
        {/* On a phone the other filters fold away until asked for. */}
        <Button className="justify-self-start md:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          {filtersOpen ? "Hide filters" : activeFilters > 0 ? `Filters (${activeFilters})` : "More filters"}
        </Button>
        <div className={cn("contents", filtersOpen ? "reveal" : "max-md:hidden")}>
          <DateField label="From" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        <DateField label="To" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        <SelectField
          label="Type"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as TransactionKind | "");
            setCategoryId("");
          }}
        >
          <option value="">All types</option>
          {Object.entries(kindLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField label="Account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
          <option value="">All accounts</option>
          {allAccounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Category"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          disabled={kind === "transfer" || kind === "adjustment"}
        >
          <option value="">All categories</option>
          {kind !== "income" && (
            <optgroup label="Expense">
              <CategoryOptions categories={allCategories} kind="expense" selectedId={Number(categoryId) || null} />
            </optgroup>
          )}
          {kind !== "expense" && (
            <optgroup label="Income">
              <CategoryOptions categories={allCategories} kind="income" selectedId={Number(categoryId) || null} />
            </optgroup>
          )}
        </SelectField>
        <SelectField label="Sort by" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
          {Object.entries(sortLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        </div>
      </section>

      {selected.size > 0 && (
        <div className="no-print mb-3 flex flex-wrap items-end gap-3 rounded-md bg-accent-soft px-3 py-2.5">
          <p className="mr-auto self-center text-sm font-medium">{selected.size} selected</p>
          <SelectField
            label="Move to category"
            value={bulkCategory}
            onChange={(event) => setBulkCategory(event.target.value)}
            className="min-w-48"
          >
            <option value="">Choose a category</option>
            <option value="none">Uncategorised</option>
            {selectedKinds.has("expense") && (
              <optgroup label="Expense">
                <CategoryOptions categories={allCategories} kind="expense" />
              </optgroup>
            )}
            {selectedKinds.has("income") && (
              <optgroup label="Income">
                <CategoryOptions categories={allCategories} kind="income" />
              </optgroup>
            )}
          </SelectField>
          <Button onClick={applyCategory} disabled={bulkCategory === ""}>
            Apply
          </Button>
          <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setDeleting([...selected])}>
            Delete
          </Button>
        </div>
      )}

      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data && list.loading ? (
        <LoadingRows rows={8} />
      ) : rows.length === 0 && !filtered ? (
        <EmptyState
          title="No transactions yet"
          action={
            <Button variant="primary" onClick={() => setEditing(null)}>
              Add your first entry
            </Button>
          }
        >
          Record what comes in and what goes out, or import a CSV statement from your bank. Moving
          money between your own accounts is a transfer and is never counted as income or spending.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing matches these filters" action={<Button onClick={clearFilters}>Clear filters</Button>}>
          Try a wider date range or fewer filters.
        </EmptyState>
      ) : (
        <>
          <label className="no-print mb-3 inline-flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
            Select all on this page
          </label>

          {/* Grouped by day when sorted by date; one stack when sorted by amount. */}
          <div className="flex flex-col gap-5">
            {groupRows(rows, sort.startsWith("date")).map((group) => (
              <section key={group.key} aria-label={group.date ? dayHeading(group.date) : "Entries"}>
                {group.date && <DayHeading date={group.date} rows={group.rows} />}
                <CardStack>
                  {group.rows.map((row) => (
                    <TransactionCard
                      key={row.id}
                      row={row}
                      showDate={!group.date}
                      lead={
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.title}`}
                          checked={selected.has(row.id)}
                          onChange={() => toggle(row.id)}
                        />
                      }
                      actions={<RowActions row={row} onEdit={setEditing} onDelete={(entry) => setDeleting([entry.id])} />}
                    />
                  ))}
                </CardStack>
              </section>
            ))}
          </div>

          <footer className="no-print mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <p>
              Showing {page * PAGE_SIZE + 1} to {page * PAGE_SIZE + rows.length} of {total}
            </p>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <span>
                  Page {page + 1} of {pageCount}
                </span>
                <Button size="sm" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            )}
          </footer>
        </>
      )}

      {/* The add button can open this page and the form at once. The form picks
          its first account as it opens, so it waits until they are loaded. */}
      {editing !== undefined && accounts.data && categories.data && (
        <TransactionForm
          transaction={editing}
          accounts={formAccounts}
          categories={allCategories}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            refresh();
          }}
        />
      )}

      {importing && (
        <ImportDialog
          accounts={allAccounts.filter((account) => !account.archived)}
          categories={allCategories}
          onClose={() => setImporting(false)}
          onImported={() => {
            setImporting(false);
            refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.length === 1 ? "Delete this entry?" : `Delete ${deleting?.length} entries?`}
        message="Deleted entries cannot be brought back, and account balances will change to match."
        confirmLabel="Delete"
        destructive
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

interface RowGroup {
  key: string;
  // The shared date, or null when the rows are not grouped.
  date: string | null;
  rows: Transaction[];
}

// Splits rows into one group per day, keeping their order. The list is
// already sorted by date when this is used.
function groupRows(rows: Transaction[], byDay: boolean): RowGroup[] {
  if (!byDay) {
    return [{ key: "all", date: null, rows }];
  }
  const groups: RowGroup[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === row.occurredOn) {
      last.rows.push(row);
    } else {
      groups.push({ key: row.occurredOn, date: row.occurredOn, rows: [row] });
    }
  }
  return groups;
}

// "Thursday, 11 Dec 2026", following the date format chosen in Settings.
function dayHeading(date: string, locale?: string): string {
  const weekday = fromIso(date).toLocaleDateString(locale, { weekday: "long" });
  return `${weekday}, ${formatDate(date, locale)}`;
}

// The day's date, and what was spent that day. Spending in different
// currencies is listed separately, never added together.
function DayHeading({ date, rows }: { date: string; rows: Transaction[] }) {
  const { locale } = usePreferences();
  const spent = new Map<string, number>();
  for (const row of rows) {
    // What counts as spending: purchases, EMI interest, less any refunds.
    const amount = row.kind === "expense" ? row.amount : row.kind === "emi" ? row.interest : row.kind === "refund" ? -row.amount : 0;
    if (amount !== 0) {
      spent.set(row.currency, (spent.get(row.currency) ?? 0) + amount);
    }
  }
  const totals = [...spent]
    .filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => formatMoney(amount, currency, { locale }))
    .join(", ");

  return (
    <h2 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 px-1 text-[0.82rem] text-muted">
      <span className="font-semibold text-ink">{dayHeading(date, locale)}</span>
      {totals && <span className="figure">{totals} spent</span>}
    </h2>
  );
}

interface RowActionsProps {
  row: Transaction;
  onEdit: (row: Transaction) => void;
  onDelete: (row: Transaction) => void;
}

function RowActions({ row, onEdit, onDelete }: RowActionsProps) {
  return (
    <div className="no-print flex">
      <IconButton label={`Edit ${row.title}`} onClick={() => onEdit(row)} className="size-7 text-current! hover:bg-black/10">
        <Pencil size={14} />
      </IconButton>
      <IconButton label={`Delete ${row.title}`} onClick={() => onDelete(row)} className="size-7 text-current! hover:bg-black/10">
        <Trash2 size={14} />
      </IconButton>
    </div>
  );
}
