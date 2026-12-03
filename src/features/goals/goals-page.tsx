import { useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { goals as goalsApi } from "@/lib/api";
import type { Goal } from "@/lib/api";
import { formatDate, formatMonth } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  Badge,
  EmptyState,
  ErrorState,
  LoadingRows,
  PageHeader,
  ProgressBar,
} from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { ContributionsDialog } from "./contributions-dialog";
import { GoalForm } from "./goal-form";
import {
  estimatedCompletion,
  isCompleted,
  monthlyAmountNeeded,
  monthlyPace,
  remainingAmount,
} from "./goal-progress";

export function GoalsPage() {
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const { data, error, loading, reload } = useAsync(() => goalsApi.list(showArchived), [showArchived]);

  // `null` adds a new goal. `undefined` means the form is closed.
  const [editing, setEditing] = useState<Goal | null | undefined>(undefined);
  // The goal whose contributions are open, tracked by id so totals stay fresh.
  const [fundingId, setFundingId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Goal | null>(null);

  const funding = data?.find((goal) => goal.id === fundingId) ?? null;

  const setArchived = async (goal: Goal, archived: boolean) => {
    try {
      await goalsApi.setArchived(goal.id, archived);
      toast.success(archived ? `${goal.name} archived` : `${goal.name} restored`);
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
      await goalsApi.remove(deleting.id);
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
        title="Savings Goals"
        description="Earmark money for the things you are saving towards. Contributions are allocations of money you already have, so they are never counted as expenses."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)}>
            Add goal
          </Button>
        }
      />

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows />
      ) : data && data.length === 0 && !showArchived ? (
        <EmptyState
          title="No goals yet"
          action={
            <Button variant="primary" onClick={() => setEditing(null)}>
              Add your first goal
            </Button>
          }
        >
          Name what you are saving for and how much it needs. Add a target date and Ledgerly
          works out how much to set aside each month.
        </EmptyState>
      ) : (
        <ul className="border-t border-ink">
          {(data ?? []).map((goal) => (
            <GoalRow
              key={goal.id}
              goal={goal}
              onFund={() => setFundingId(goal.id)}
              onEdit={() => setEditing(goal)}
              onArchive={() => void setArchived(goal, !goal.archived)}
              onDelete={() => setDeleting(goal)}
            />
          ))}
        </ul>
      )}

      <label className="mt-6 flex w-fit items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
        />
        Show archived goals
      </label>

      {editing !== undefined && (
        <GoalForm
          goal={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}

      {funding && (
        <ContributionsDialog goal={funding} onClose={() => setFundingId(null)} onChanged={reload} />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this goal?"
        message={`"${deleting?.name}" and its contribution history will be removed for good. Your account balances are not affected.`}
        confirmLabel="Delete goal"
        destructive
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

interface GoalRowProps {
  goal: Goal;
  onFund: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

function GoalRow({ goal, onFund, onEdit, onArchive, onDelete }: GoalRowProps) {
  const completed = isCompleted(goal);

  return (
    <li className={goal.archived ? "border-b border-rule py-4 text-muted" : "border-b border-rule py-4"}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-medium">
          {goal.name} {completed && <Badge>Completed</Badge>} {goal.archived && <Badge>Archived</Badge>}
        </h2>
        <p className="text-sm">
          <Amount value={goal.saved} currency={goal.currency} className="font-semibold" />
          <span className="text-muted">
            {" "}
            of <Amount value={goal.targetAmount} currency={goal.currency} />
          </span>
        </p>
      </div>

      <div className="mt-2">
        <ProgressBar value={goal.saved} max={goal.targetAmount} label={`${goal.name} progress`} />
      </div>

      <GoalOutlook goal={goal} />
      {goal.description && <p className="mt-1 text-sm text-muted">{goal.description}</p>}

      <div className="mt-2 flex items-center justify-between">
        <Button size="sm" onClick={onFund}>
          Contribute or withdraw
        </Button>
        <div className="flex">
          <IconButton label={`Edit ${goal.name}`} onClick={onEdit}>
            <Pencil size={15} />
          </IconButton>
          <IconButton
            label={goal.archived ? `Restore ${goal.name}` : `Archive ${goal.name}`}
            onClick={onArchive}
          >
            {goal.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          </IconButton>
          <IconButton label={`Delete ${goal.name}`} onClick={onDelete}>
            <Trash2 size={15} />
          </IconButton>
        </div>
      </div>
    </li>
  );
}

// The facts under the progress bar: what is left, the deadline and the pace.
function GoalOutlook({ goal }: { goal: Goal }) {
  const { locale } = usePreferences();

  if (isCompleted(goal)) {
    return <p className="mt-2 text-sm text-muted">The target has been reached.</p>;
  }

  const needed = monthlyAmountNeeded(goal);
  const pace = monthlyPace(goal);
  const estimate = estimatedCompletion(goal);

  return (
    <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
      <div className="flex justify-between gap-3 sm:justify-start">
        <dt className="text-muted">Still to save</dt>
        <dd>
          <Amount value={remainingAmount(goal)} currency={goal.currency} />
        </dd>
      </div>
      <div className="flex justify-between gap-3 sm:justify-start">
        <dt className="text-muted">Target date</dt>
        <dd>{goal.targetDate ? formatDate(goal.targetDate, locale) : "Not set"}</dd>
      </div>
      {needed !== null && (
        <div className="flex justify-between gap-3 sm:justify-start">
          <dt className="text-muted">Needed each month</dt>
          <dd>
            <Amount value={needed} currency={goal.currency} />
          </dd>
        </div>
      )}
      <div className="flex justify-between gap-3 sm:justify-start">
        <dt className="text-muted">At your current pace</dt>
        <dd>
          {estimate ? (
            <>
              {formatMonth(estimate, locale)}, saving{" "}
              <Amount value={pace} currency={goal.currency} /> a month
            </>
          ) : (
            "No recent contributions"
          )}
        </dd>
      </div>
    </dl>
  );
}
