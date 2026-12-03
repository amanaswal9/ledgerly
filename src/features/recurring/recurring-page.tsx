import { useState } from "react";
import { CircleStop, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { recurring as recurringApi } from "@/lib/api";
import type { Occurrence, RecurringRule, RuleStatus } from "@/lib/api";
import { formatDate, today } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { describeFrequency } from "./frequency";
import { RecordDialog } from "./record-dialog";
import { RuleForm } from "./rule-form";

const statusLabels: Record<RuleStatus, string> = {
  active: "Active",
  paused: "Paused",
  ended: "Ended",
};

// Expenses are shown as money going out, income as money coming in.
function signedAmount(kind: "income" | "expense", amount: number): number {
  return kind === "income" ? amount : -amount;
}

export function RecurringPage() {
  const toast = useToast();
  const rules = useAsync(() => recurringApi.list(), []);
  const due = useAsync(() => recurringApi.upcoming(today()), []);

  // `null` adds a new rule. `undefined` means the form is closed.
  const [editing, setEditing] = useState<RecurringRule | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<RecurringRule | null>(null);
  const [recording, setRecording] = useState<Occurrence | null>(null);

  const reloadAll = () => {
    rules.reload();
    due.reload();
  };

  const skip = async (occurrence: Occurrence) => {
    try {
      await recurringApi.skip(occurrence.ruleId, occurrence.dueOn);
      toast.success(`${occurrence.title} skipped for that date`);
      reloadAll();
    } catch (reason) {
      toast.error(reason);
    }
  };

  const setStatus = async (rule: RecurringRule, status: RuleStatus) => {
    const messages: Record<RuleStatus, string> = {
      active: `${rule.title} resumed`,
      paused: `${rule.title} paused`,
      ended: `${rule.title} ended`,
    };
    try {
      await recurringApi.setStatus(rule.id, status);
      toast.success(messages[status]);
      reloadAll();
    } catch (reason) {
      toast.error(reason);
    }
  };

  const remove = async () => {
    if (!deleting) {
      return;
    }
    try {
      await recurringApi.remove(deleting.id);
      toast.success(`${deleting.title} deleted`);
      reloadAll();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setDeleting(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Recurring Payments"
        description="Salary, rent, subscriptions and other payments that repeat. Nothing is added to your ledger until you record it here, so a payment can never be entered twice."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)}>
            Add recurring payment
          </Button>
        }
      />

      <section aria-label="Due for review" className="mb-10">
        <h2 className="mb-1 text-sm font-semibold">Due for review</h2>
        {due.error ? (
          <ErrorState error={due.error} onRetry={due.reload} />
        ) : !due.data && due.loading ? (
          <LoadingRows rows={2} />
        ) : due.data && due.data.length === 0 ? (
          <p className="border-y border-rule py-4 text-sm text-muted">
            Nothing is waiting. Payments appear here on the day they fall due.
          </p>
        ) : (
          <DueList occurrences={due.data ?? []} onRecord={setRecording} onSkip={skip} />
        )}
      </section>

      <section aria-label="All recurring payments">
        <h2 className="mb-1 text-sm font-semibold">All recurring payments</h2>
        {rules.error ? (
          <ErrorState error={rules.error} onRetry={rules.reload} />
        ) : !rules.data && rules.loading ? (
          <LoadingRows />
        ) : rules.data && rules.data.length === 0 ? (
          <EmptyState
            title="No recurring payments yet"
            action={
              <Button variant="primary" onClick={() => setEditing(null)}>
                Add your first recurring payment
              </Button>
            }
          >
            Add anything that repeats on a schedule. Ledgerly lists each one when it falls due
            and you confirm it with one click.
          </EmptyState>
        ) : (
          <RuleList
            rules={rules.data ?? []}
            onEdit={setEditing}
            onDelete={setDeleting}
            onStatus={setStatus}
          />
        )}
      </section>

      {editing !== undefined && (
        <RuleForm
          rule={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reloadAll();
          }}
        />
      )}

      {recording && (
        <RecordDialog
          occurrence={recording}
          onClose={() => setRecording(null)}
          onRecorded={() => {
            setRecording(null);
            reloadAll();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this recurring payment?"
        message={`"${deleting?.title}" will stop appearing for review. Transactions you already recorded from it are kept.`}
        confirmLabel="Delete recurring payment"
        destructive
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

interface DueListProps {
  occurrences: Occurrence[];
  onRecord: (occurrence: Occurrence) => void;
  onSkip: (occurrence: Occurrence) => void;
}

// Payments that are due today or earlier and still need a decision.
function DueList({ occurrences, onRecord, onSkip }: DueListProps) {
  const { locale } = usePreferences();

  return (
    <ul className="border-t border-ink">
      {occurrences.map((occurrence) => (
        <li
          key={`${occurrence.ruleId}-${occurrence.dueOn}`}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule py-3"
        >
          <div className="min-w-0">
            <p className="font-medium">
              {occurrence.title} {occurrence.overdue && <Badge tone="caution">Overdue</Badge>}
            </p>
            <p className="text-sm text-muted">
              {[
                `Due ${formatDate(occurrence.dueOn, locale)}`,
                occurrence.accountName,
                occurrence.categoryName,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Amount
              value={signedAmount(occurrence.kind, occurrence.amount)}
              currency={occurrence.currency}
              tone="flow"
              className="mr-1"
            />
            <Button size="sm" onClick={() => onSkip(occurrence)}>
              Skip
            </Button>
            <Button size="sm" variant="primary" onClick={() => onRecord(occurrence)}>
              Record
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

interface RuleListProps {
  rules: RecurringRule[];
  onEdit: (rule: RecurringRule) => void;
  onDelete: (rule: RecurringRule) => void;
  onStatus: (rule: RecurringRule, status: RuleStatus) => void;
}

function RuleList({ rules, onEdit, onDelete, onStatus }: RuleListProps) {
  const { locale } = usePreferences();

  const nextDue = (rule: RecurringRule) =>
    rule.status === "active" && rule.nextDueOn ? formatDate(rule.nextDueOn, locale) : "None";
  const statusBadge = (rule: RecurringRule) =>
    rule.status !== "active" && <Badge>{statusLabels[rule.status]}</Badge>;

  return (
    <>
      {/* A table on wide screens. */}
      <table className="ledger max-md:hidden">
        <thead>
          <tr>
            <th>Payment</th>
            <th>Repeats</th>
            <th>Account</th>
            <th>Next due</th>
            <th className="figure">Amount</th>
            <th className="w-36">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rules.map((rule) => (
            <tr key={rule.id} className={rule.status === "active" ? undefined : "text-muted"}>
              <td>
                <span className="font-medium">{rule.title}</span> {statusBadge(rule)}
                {rule.categoryName && <p className="text-[0.8rem] text-muted">{rule.categoryName}</p>}
              </td>
              <td>
                {describeFrequency(rule.frequency, rule.intervalCount)}
                {rule.endOn && (
                  <p className="text-[0.8rem] text-muted">Until {formatDate(rule.endOn, locale)}</p>
                )}
              </td>
              <td>{rule.accountName}</td>
              <td>{nextDue(rule)}</td>
              <td className="figure">
                <Amount value={signedAmount(rule.kind, rule.amount)} currency={rule.currency} tone="flow" />
              </td>
              <td>
                <RuleActions rule={rule} onEdit={onEdit} onDelete={onDelete} onStatus={onStatus} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* A list on phones, where six columns will not fit. */}
      <ul className="border-t border-ink md:hidden">
        {rules.map((rule) => (
          <li
            key={rule.id}
            className={
              rule.status === "active" ? "border-b border-rule py-3" : "border-b border-rule py-3 text-muted"
            }
          >
            <div className="flex items-baseline justify-between gap-3">
              <p>
                <span className="font-medium">{rule.title}</span> {statusBadge(rule)}
              </p>
              <Amount value={signedAmount(rule.kind, rule.amount)} currency={rule.currency} tone="flow" />
            </div>
            <p className="mt-0.5 text-sm text-muted">
              {describeFrequency(rule.frequency, rule.intervalCount)}, {rule.accountName}
            </p>
            <div className="mt-1 flex items-center justify-between">
              <p className="text-sm text-muted">Next due: {nextDue(rule)}</p>
              <RuleActions rule={rule} onEdit={onEdit} onDelete={onDelete} onStatus={onStatus} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

type RuleActionsProps = Omit<RuleListProps, "rules"> & { rule: RecurringRule };

function RuleActions({ rule, onEdit, onDelete, onStatus }: RuleActionsProps) {
  return (
    <div className="flex justify-end">
      {rule.status === "active" ? (
        <IconButton label={`Pause ${rule.title}`} onClick={() => onStatus(rule, "paused")}>
          <Pause size={15} />
        </IconButton>
      ) : (
        <IconButton label={`Resume ${rule.title}`} onClick={() => onStatus(rule, "active")}>
          <Play size={15} />
        </IconButton>
      )}
      <IconButton
        label={`End ${rule.title}`}
        onClick={() => onStatus(rule, "ended")}
        disabled={rule.status === "ended"}
      >
        <CircleStop size={15} />
      </IconButton>
      <IconButton label={`Edit ${rule.title}`} onClick={() => onEdit(rule)}>
        <Pencil size={15} />
      </IconButton>
      <IconButton label={`Delete ${rule.title}`} onClick={() => onDelete(rule)}>
        <Trash2 size={15} />
      </IconButton>
    </div>
  );
}
