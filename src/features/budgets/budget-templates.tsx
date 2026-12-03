// Budget templates: save the current budgets under a name, and bring a saved
// set back later.
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { budgetTemplates as templatesApi } from "@/lib/api";
import type { BudgetTemplate } from "@/lib/api";
import { startOfMonth, today } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, TextField } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

const REPEATING_ONLY_NOTE =
  "Only weekly and monthly budgets are saved in templates. A custom budget has fixed dates, so it is left out.";

interface SaveTemplateDialogProps {
  onClose: () => void;
}

// Asks for a name and saves the current weekly and monthly budgets under it.
export function SaveTemplateDialog({ onClose }: SaveTemplateDialogProps) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const valid = name.trim() !== "";

  const save = async () => {
    if (!valid) {
      return;
    }
    setBusy(true);
    try {
      await templatesApi.saveFromBudgets(name);
      toast.success(`Template "${name.trim()}" saved`);
      onClose();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="Save as template"
      description="Keeps a copy of your current budgets that you can apply again later."
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            Save template
          </Button>
        </>
      }
    >
      <TextField
        label="Template name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Normal month"
        required
        autoFocus
        hint={REPEATING_ONLY_NOTE}
      />
    </Dialog>
  );
}

interface TemplatesDialogProps {
  onClose: () => void;
  // Called after a template created budgets, so the page can reload.
  onApplied: () => void;
}

// Lists the saved templates and lets the user apply or delete each one.
export function TemplatesDialog({ onClose, onApplied }: TemplatesDialogProps) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => templatesApi.list(), []);

  // New budgets start from this date. The first of this month is the usual choice.
  const [startOn, setStartOn] = useState(startOfMonth(today()));
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const apply = async (template: BudgetTemplate) => {
    if (!startOn) {
      return;
    }
    setApplyingId(template.id);
    try {
      const created = await templatesApi.apply(template.id, startOn);
      if (created === 0) {
        toast.success("Nothing to add. Every budget in this template already exists.");
      } else {
        toast.success(created === 1 ? "1 budget created" : `${created} budgets created`);
        onApplied();
      }
    } catch (reason) {
      toast.error(reason);
    } finally {
      setApplyingId(null);
    }
  };

  const remove = async (template: BudgetTemplate) => {
    try {
      await templatesApi.remove(template.id);
      toast.success(`Template "${template.name}" deleted`);
      reload();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <Dialog
      open
      title="Budget templates"
      description="Applying a template creates its budgets. Budgets that already exist are left as they are."
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows rows={3} />
      ) : data && data.length === 0 ? (
        <EmptyState title="No templates yet">
          Set up your budgets the way you like them, then choose "Save as template" on the Budgets page.{" "}
          {REPEATING_ONLY_NOTE}
        </EmptyState>
      ) : (
        <>
          <DateField
            label="Start the new budgets on"
            className="max-w-xs"
            value={startOn}
            onChange={(event) => setStartOn(event.target.value)}
            required
          />
          <ul className="border-t border-ink">
            {(data ?? []).map((template) => (
              <li key={template.id} className="border-b border-rule py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{template.name}</p>
                  {confirmingId === template.id ? (
                    <div className="flex items-center gap-2">
                      <Button size="sm" onClick={() => setConfirmingId(null)}>
                        Keep
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => void remove(template)}>
                        Delete template
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!startOn}
                        busy={applyingId === template.id}
                        onClick={() => void apply(template)}
                      >
                        Apply
                      </Button>
                      <IconButton label={`Delete template ${template.name}`} onClick={() => setConfirmingId(template.id)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </div>
                  )}
                </div>
                {confirmingId === template.id && (
                  <p className="mt-1 text-sm text-muted">
                    Deleting a template does not touch budgets it already created.
                  </p>
                )}
                <ul className="mt-2 flex flex-col gap-1">
                  {template.lines.map((line, index) => (
                    <li key={index} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate text-muted">
                        {line.name}, {line.categoryName ?? "all spending"},{" "}
                        {line.period === "weekly" ? "every week" : "every month"}
                        {line.carryForward ? ", carries forward" : ""}
                      </span>
                      <Amount value={line.amount} currency={line.currency} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="text-[0.78rem] text-muted">{REPEATING_ONLY_NOTE}</p>
        </>
      )}
    </Dialog>
  );
}
