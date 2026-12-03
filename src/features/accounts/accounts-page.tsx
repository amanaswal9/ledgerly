import { useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { accounts as accountsApi } from "@/lib/api";
import type { Account } from "@/lib/api";
import { groupByCurrency } from "@/lib/money";
import { useAsync } from "@/lib/use-async";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { AccountForm } from "./account-form";
import { accountKindLabels } from "./account-kinds";

export function AccountsPage() {
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const { data, error, loading, reload } = useAsync(() => accountsApi.list(showArchived), [showArchived]);

  // `null` adds a new account. `undefined` means the form is closed.
  const [editing, setEditing] = useState<Account | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Account | null>(null);

  const setArchived = async (account: Account, archived: boolean) => {
    try {
      await accountsApi.setArchived(account.id, archived);
      toast.success(archived ? `${account.name} archived` : `${account.name} restored`);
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
      await accountsApi.remove(deleting.id);
      toast.success(`${deleting.name} deleted`);
      reload();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setDeleting(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Accounts & Wallets"
        description="Every place your money sits. Balances are worked out from the opening balance and the entries you record."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)}>
            Add account
          </Button>
        }
      />

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows />
      ) : data && data.length === 0 && !showArchived ? (
        <EmptyState
          title="No accounts yet"
          action={
            <Button variant="primary" onClick={() => setEditing(null)}>
              Add your first account
            </Button>
          }
        >
          Start with the account your salary lands in, or the cash in your wallet. You need at
          least one account before you can record income or spending.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-8">
          {[...groupByCurrency(data ?? [])].map(([currency, rows]) => (
            <CurrencyGroup
              key={currency}
              currency={currency}
              rows={rows}
              onEdit={setEditing}
              onDelete={setDeleting}
              onArchive={setArchived}
            />
          ))}
        </div>
      )}

      <label className="mt-6 flex w-fit items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
        />
        Show archived accounts
      </label>

      {editing !== undefined && (
        <AccountForm
          account={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this account?"
        message={`"${deleting?.name}" will be removed for good. Accounts with transactions cannot be deleted, only archived.`}
        confirmLabel="Delete account"
        destructive
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

interface CurrencyGroupProps {
  currency: string;
  rows: Account[];
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
  onArchive: (account: Account, archived: boolean) => void;
}

// Accounts in one currency with their own total. Totals are never combined
// across currencies because Ledgerly holds no exchange rates.
function CurrencyGroup({ currency, rows, onEdit, onDelete, onArchive }: CurrencyGroupProps) {
  const total = rows.filter((row) => !row.archived).reduce((sum, row) => sum + row.balance, 0);

  return (
    <section aria-label={`${currency} accounts`}>
      <div className="mb-1 flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">{currency}</h2>
        <p className="text-sm text-muted">
          Total <Amount value={total} currency={currency} className="ml-1 font-semibold text-ink" />
        </p>
      </div>

      {/* A table on wide screens. */}
      <table className="ledger max-md:hidden">
        <thead>
          <tr>
            <th>Account</th>
            <th>Type</th>
            <th>Institution</th>
            <th className="figure">Balance</th>
            <th className="w-28">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((account) => (
            <tr key={account.id} className={account.archived ? "text-muted" : undefined}>
              <td className="font-medium">
                {account.name} {account.archived && <Badge>Archived</Badge>}
              </td>
              <td>{accountKindLabels[account.kind]}</td>
              <td>{account.institution ?? ""}</td>
              <td className="figure">
                <Amount value={account.balance} currency={currency} />
              </td>
              <td>
                <RowActions account={account} onEdit={onEdit} onDelete={onDelete} onArchive={onArchive} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* A list on phones, where five columns will not fit. */}
      <ul className="border-t border-ink md:hidden">
        {rows.map((account) => (
          <li key={account.id} className="border-b border-rule py-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-medium">
                {account.name} {account.archived && <Badge>Archived</Badge>}
              </p>
              <Amount value={account.balance} currency={currency} />
            </div>
            <div className="mt-1 flex items-center justify-between">
              <p className="text-sm text-muted">
                {[accountKindLabels[account.kind], account.institution].filter(Boolean).join(", ")}
              </p>
              <RowActions account={account} onEdit={onEdit} onDelete={onDelete} onArchive={onArchive} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type RowActionsProps = Omit<CurrencyGroupProps, "currency" | "rows"> & { account: Account };

function RowActions({ account, onEdit, onDelete, onArchive }: RowActionsProps) {
  return (
    <div className="flex justify-end">
      <IconButton label={`Edit ${account.name}`} onClick={() => onEdit(account)}>
        <Pencil size={15} />
      </IconButton>
      <IconButton
        label={account.archived ? `Restore ${account.name}` : `Archive ${account.name}`}
        onClick={() => onArchive(account, !account.archived)}
      >
        {account.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
      </IconButton>
      <IconButton label={`Delete ${account.name}`} onClick={() => onDelete(account)}>
        <Trash2 size={15} />
      </IconButton>
    </div>
  );
}
