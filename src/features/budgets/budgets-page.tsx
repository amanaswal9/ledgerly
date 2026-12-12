import { useState } from "react";
import { History, Pencil, Plus, Trash2 } from "lucide-react";
import { budgets as budgetsApi, categories as categoriesApi } from "@/lib/api";
import type { BudgetProgress } from "@/lib/api";
import { addDays, endOfMonth, formatDate, startOfMonth, today } from "@/lib/dates";
import { groupByCurrency } from "@/lib/money";
import { useAsync } from "@/lib/use-async";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DateField } from "@/components/ui/field";
import { Badge, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import { Ring } from "@/components/ui/ring";
import { categoryDye, dyeColour } from "@/lib/colours";
import { useToast } from "@/components/ui/toast";
import { BudgetForm, periodLabels } from "./budget-form";
import { BudgetHistoryDialog } from "./budget-history-dialog";
import { SaveTemplateDialog, TemplatesDialog } from "./budget-templates";

export function BudgetsPage() {
  const toast = useToast();
  // Progress is shown for the period that contains this date.
  const [on, setOn] = useState(today());
  const { data, error, loading, reload } = useAsync(() => budgetsApi.list(on), [on]);
  const categories = useAsync(() => categoriesApi.list(), []);

  // `null` adds a new budget. `undefined` means the form is closed.
  const [editing, setEditing] = useState<BudgetProgress | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<BudgetProgress | null>(null);
  const [comparing, setComparing] = useState<BudgetProgress | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [showingTemplates, setShowingTemplates] = useState(false);

  const viewingToday = on === today();

  const remove = async () => {
    if (!deleting) {
      return;
    }
    try {
      await budgetsApi.remove(deleting.id);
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
        title="Budgets"
        description="What you planned to spend next to what you actually spent. Only expenses count; transfers and savings goals do not."
        actions={
          <>
            <Button onClick={() => setShowingTemplates(true)}>Templates</Button>
            <Button onClick={() => setSavingTemplate(true)}>Save as template</Button>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(null)}>
              Add budget
            </Button>
          </>
        }
      />

      <section aria-label="Period" className="no-print mb-6 flex flex-wrap items-end gap-2">
        <DateField
          label="Show the period containing"
          value={on}
          onChange={(event) => event.target.value && setOn(event.target.value)}
        />
        <Button onClick={() => setOn(endOfMonth(on, -1))}>Previous month</Button>
        <Button onClick={() => setOn(addDays(on, -7))}>Previous week</Button>
        <Button onClick={() => setOn(startOfMonth(on, 1))}>Next month</Button>
        {!viewingToday && (
          <Button variant="quiet" onClick={() => setOn(today())}>
            Back to today
          </Button>
        )}
      </section>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows />
      ) : data && data.length === 0 ? (
        <EmptyState
          title={viewingToday ? "No budgets yet" : "No budget covered this date"}
          action={
            viewingToday ? (
              <Button variant="primary" onClick={() => setEditing(null)}>
                Add your first budget
              </Button>
            ) : (
              <Button onClick={() => setOn(today())}>Back to today</Button>
            )
          }
        >
          {viewingToday
            ? "Set a limit for all spending or for one category, such as groceries. Ledgerly then shows how much of it is used as you record expenses."
            : "Budgets only appear from the date they start. Pick a later date, or go back to today."}
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-8">
          {[...groupByCurrency(data ?? [])].map(([currency, rows]) => (
            <section key={currency} aria-label={`${currency} budgets`}>
              <h2 className="border-b border-ink pb-1 text-sm font-semibold">{currency}</h2>
              <ul>
                {rows.map((budget) => (
                  <BudgetRow
                    key={budget.id}
                    budget={budget}
                    onCompare={setComparing}
                    onEdit={setEditing}
                    onDelete={setDeleting}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {editing !== undefined && (
        <BudgetForm
          budget={editing}
          categories={categories.data ?? []}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}

      {comparing && <BudgetHistoryDialog budget={comparing} on={on} onClose={() => setComparing(null)} />}
      {savingTemplate && <SaveTemplateDialog onClose={() => setSavingTemplate(false)} />}
      {showingTemplates && <TemplatesDialog onClose={() => setShowingTemplates(false)} onApplied={reload} />}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this budget?"
        message={`"${deleting?.name}" will be removed. Your transactions are not affected.`}
        confirmLabel="Delete budget"
        destructive
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

interface BudgetRowProps {
  budget: BudgetProgress;
  onCompare: (budget: BudgetProgress) => void;
  onEdit: (budget: BudgetProgress) => void;
  onDelete: (budget: BudgetProgress) => void;
}

// One budget: its period, a usage bar and the three figures behind it.
function BudgetRow({ budget, onCompare, onEdit, onDelete }: BudgetRowProps) {
  const { currency } = budget;
  const overspent = budget.remaining < 0;
  const nearLimit = !overspent && budget.allocated > 0 && budget.spent / budget.allocated >= 0.85;

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-b border-rule py-4">
      <Ring
        value={budget.spent}
        max={budget.allocated}
        colour={dyeColour(categoryDye(budget.categoryId))}
        label={`${budget.name} budget used`}
        size={68}
        className="row-span-3"
      />
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <p className="font-medium">
            {budget.name} {overspent && <Badge tone="negative">Over budget</Badge>}
            {nearLimit && <Badge tone="caution">Nearly used</Badge>}
          </p>
          <p className="text-sm text-muted">
            {budget.categoryName ?? "All spending"}, {periodLabels[budget.period].toLowerCase()},{" "}
            {formatDate(budget.periodStart)} to {formatDate(budget.periodEnd)}
          </p>
        </div>
        <div className="no-print flex">
          {/* A custom budget covers one period, so it has nothing to compare. */}
          {budget.period !== "custom" && (
            <IconButton label={`Compare past periods of ${budget.name}`} onClick={() => onCompare(budget)}>
              <History size={15} />
            </IconButton>
          )}
          <IconButton label={`Edit ${budget.name}`} onClick={() => onEdit(budget)}>
            <Pencil size={15} />
          </IconButton>
          <IconButton label={`Delete ${budget.name}`} onClick={() => onDelete(budget)}>
            <Trash2 size={15} />
          </IconButton>
        </div>
      </div>

      <dl className="mt-2 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-muted">Allocated</dt>
          <dd>
            <Amount value={budget.allocated} currency={currency} />
          </dd>
        </div>
        <div>
          <dt className="text-muted">Spent</dt>
          <dd>
            <Amount value={budget.spent} currency={currency} />
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-muted">{overspent ? "Over by" : "Remaining"}</dt>
          <dd className={overspent ? "text-negative" : undefined}>
            <Amount value={Math.abs(budget.remaining)} currency={currency} className="font-semibold" />
          </dd>
        </div>
      </dl>

      {budget.carryForward && budget.carried !== 0 && (
        <p className="mt-2 text-[0.8rem] text-muted">
          Set at <Amount value={budget.amount} currency={currency} /> per period.{" "}
          <Amount value={Math.abs(budget.carried)} currency={currency} />{" "}
          {budget.carried > 0 ? "left over from the previous period was added." : "overspent in the previous period was taken off."}
        </p>
      )}
    </li>
  );
}
