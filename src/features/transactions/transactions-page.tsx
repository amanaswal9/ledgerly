import { useEffect, useState } from "react";
import { save as chooseSavePath } from "@tauri-apps/plugin-dialog";
import { Download, Paperclip, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { accounts as accountsApi, categories as categoriesApi, transactions as transactionsApi } from "@/lib/api";
import type { Transaction, TransactionFilter, TransactionKind } from "@/lib/api";
import { formatDate, today } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { CategoryOptions } from "./category-options";
import { ImportDialog } from "./import-dialog";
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
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)}>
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
          placeholder="Title, notes or payee"
          className="sm:col-span-2"
        />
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
          disabled={kind === "transfer"}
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
          {/* A table on wide screens. */}
          <table className="ledger max-md:hidden">
            <thead>
              <tr>
                <th className="w-8">
                  <input type="checkbox" aria-label="Select all on this page" checked={allSelected} onChange={toggleAll} />
                </th>
                <th>Date</th>
                <th>Entry</th>
                <th>Category</th>
                <th>Account</th>
                <th className="figure">Amount</th>
                <th className="w-20">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.title}`}
                      checked={selected.has(row.id)}
                      onChange={() => toggle(row.id)}
                    />
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDate(row.occurredOn)}</td>
                  <td>
                    <p className="font-medium">
                      {row.title} {row.recurringId !== null && <Badge>Recurring</Badge>}{" "}
                      <ReceiptCount row={row} />
                    </p>
                    <EntryDetails row={row} />
                  </td>
                  <td>{row.kind === "transfer" ? "Transfer" : (row.categoryName ?? "Uncategorised")}</td>
                  <td>{accountLabel(row)}</td>
                  <td className="figure">
                    <EntryAmount row={row} />
                  </td>
                  <td>
                    <RowActions row={row} onEdit={setEditing} onDelete={(entry) => setDeleting([entry.id])} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* A list on phones. */}
          <ul className="border-t border-ink md:hidden">
            {rows.map((row) => (
              <li key={row.id} className="flex gap-3 border-b border-rule py-3">
                <input
                  type="checkbox"
                  aria-label={`Select ${row.title}`}
                  checked={selected.has(row.id)}
                  onChange={() => toggle(row.id)}
                  className="mt-1.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate font-medium">
                      {row.title} <ReceiptCount row={row} />
                    </p>
                    <EntryAmount row={row} />
                  </div>
                  <p className="text-sm text-muted">
                    {formatDate(row.occurredOn)}, {accountLabel(row)}
                  </p>
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted">
                      {row.kind === "transfer" ? "Transfer" : (row.categoryName ?? "Uncategorised")}
                    </p>
                    <RowActions row={row} onEdit={setEditing} onDelete={(entry) => setDeleting([entry.id])} />
                  </div>
                </div>
              </li>
            ))}
          </ul>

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

      {editing !== undefined && (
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

// "Bank" for ordinary entries, "Bank to Wallet" for transfers.
function accountLabel(row: Transaction): string {
  return row.toAccountName ? `${row.accountName} to ${row.toAccountName}` : row.accountName;
}

// Income in green with a plus, spending in red with a minus, transfers plain.
function EntryAmount({ row }: { row: Transaction }) {
  if (row.kind === "transfer") {
    return <Amount value={row.amount} currency={row.currency} />;
  }
  return <Amount value={row.kind === "income" ? row.amount : -row.amount} currency={row.currency} tone="flow" />;
}

// The smaller second line of a table row: payee, method, tags and notes.
function EntryDetails({ row }: { row: Transaction }) {
  const details = [row.counterparty, row.paymentMethod, row.notes].filter(Boolean).join(", ");
  if (!details && row.tags.length === 0) {
    return null;
  }
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-muted">
      {details}
      {row.tags.map((tag) => (
        <Badge key={tag}>{tag}</Badge>
      ))}
    </p>
  );
}

// A paperclip and a count, shown only when the entry has receipts.
function ReceiptCount({ row }: { row: Transaction }) {
  if (row.attachmentCount === 0) {
    return null;
  }
  const label = row.attachmentCount === 1 ? "1 receipt attached" : `${row.attachmentCount} receipts attached`;
  return (
    <span title={label} className="inline-flex items-center gap-0.5 align-middle text-[0.78rem] font-normal text-muted">
      <Paperclip size={13} aria-hidden />
      <span aria-hidden>{row.attachmentCount}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

interface RowActionsProps {
  row: Transaction;
  onEdit: (row: Transaction) => void;
  onDelete: (row: Transaction) => void;
}

function RowActions({ row, onEdit, onDelete }: RowActionsProps) {
  return (
    <div className="no-print flex justify-end">
      <IconButton label={`Edit ${row.title}`} onClick={() => onEdit(row)}>
        <Pencil size={15} />
      </IconButton>
      <IconButton label={`Delete ${row.title}`} onClick={() => onDelete(row)}>
        <Trash2 size={15} />
      </IconButton>
    </div>
  );
}
