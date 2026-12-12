import { useState } from "react";
import { budgets as budgetsApi } from "@/lib/api";
import type { BudgetPeriod, BudgetProgress, Category } from "@/lib/api";
import { startOfMonth, today } from "@/lib/dates";
import { usePreferences } from "@/app/preferences";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CurrencyField, DateField, MoneyField, SelectField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { CategoryOptions } from "@/features/transactions/category-options";

export const periodLabels: Record<BudgetPeriod, string> = {
  monthly: "Every month",
  weekly: "Every week",
  custom: "One set period",
};

interface BudgetFormProps {
  // The budget to edit, or null to add a new one.
  budget: BudgetProgress | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}

// Adds a budget, or edits the one it is given.
export function BudgetForm({ budget, categories, onClose, onSaved }: BudgetFormProps) {
  const toast = useToast();
  const { defaultCurrency } = usePreferences();

  const [name, setName] = useState(budget?.name ?? "");
  const [categoryId, setCategoryId] = useState<number | null>(budget?.categoryId ?? null);
  const [period, setPeriod] = useState<BudgetPeriod>(budget?.period ?? "monthly");
  const [startOn, setStartOn] = useState(budget?.startOn ?? startOfMonth(today()));
  const [endOn, setEndOn] = useState(budget?.endOn ?? "");
  const [currency, setCurrency] = useState(budget?.currency ?? defaultCurrency);
  const [amount, setAmount] = useState<number | null>(budget?.amount ?? null);
  const [carryForward, setCarryForward] = useState(budget?.carryForward ?? false);
  const [busy, setBusy] = useState(false);

  // Only a one-off budget has an end date. The others repeat.
  const custom = period === "custom";
  const endsBeforeStart = custom && endOn !== "" && endOn < startOn;
  const valid =
    name.trim() !== "" && amount !== null && amount > 0 && startOn !== "" && (!custom || (endOn !== "" && !endsBeforeStart));

  const save = async () => {
    if (!valid || amount === null) {
      return;
    }
    setBusy(true);
    try {
      await budgetsApi.save({
        id: budget?.id ?? null,
        name,
        period,
        startOn,
        endOn: custom ? endOn : null,
        currency,
        categoryId,
        amount,
        // A one-off budget has no earlier period to carry anything over from.
        carryForward: custom ? false : carryForward,
      });
      toast.success(budget ? "Budget updated" : "Budget added");
      onSaved();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={budget ? "Edit budget" : "Add budget"}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {budget ? "Save changes" : "Add budget"}
          </Button>
        </>
      }
    >
      <TextField
        label="Budget name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Groceries"
        required
        autoFocus
      />
      <SelectField
        label="Applies to"
        value={categoryId ?? ""}
        onChange={(event) => setCategoryId(event.target.value ? Number(event.target.value) : null)}
        hint="A category budget also counts spending in its subcategories."
      >
        <option value="">All spending in this currency</option>
        <CategoryOptions categories={categories} kind="expense" selectedId={budget?.categoryId} />
      </SelectField>

      <div className="grid gap-4 sm:grid-cols-2">
        <CurrencyField label="Currency" value={currency} onChange={setCurrency} />
        {/* Remount when the currency changes so the box re-reads its decimals. */}
        <MoneyField
          key={currency}
          label={custom ? "Amount for the period" : "Amount per period"}
          value={amount}
          currency={currency}
          onChange={setAmount}
          required
        />
        <SelectField label="Repeats" value={period} onChange={(event) => setPeriod(event.target.value as BudgetPeriod)}>
          {Object.entries(periodLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <DateField
          label={custom ? "Starts on" : "Applies from"}
          value={startOn}
          onChange={(event) => setStartOn(event.target.value)}
          required
        />
        {custom && (
          <DateField
            label="Ends on"
            value={endOn}
            min={startOn}
            onChange={(event) => setEndOn(event.target.value)}
            error={endsBeforeStart ? "The end date is before the start date." : null}
            required
          />
        )}
      </div>

      {!custom && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={carryForward}
            onChange={(event) => setCarryForward(event.target.checked)}
          />
          <span>
            Carry the previous period forward
            <span className="block text-[0.78rem] text-muted">
              Money left over is added to the next period, and overspending is taken off it.
            </span>
          </span>
        </label>
      )}
    </Dialog>
  );
}
