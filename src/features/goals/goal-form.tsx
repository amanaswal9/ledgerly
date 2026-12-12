import { useState } from "react";
import { accounts as accountsApi, goals as goalsApi } from "@/lib/api";
import type { Goal } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  CurrencyField,
  DateField,
  MoneyField,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

interface GoalFormProps {
  // The goal to edit, or null to add a new one.
  goal: Goal | null;
  onClose: () => void;
  onSaved: () => void;
}

// Adds a savings goal, or edits the one it is given.
export function GoalForm({ goal, onClose, onSaved }: GoalFormProps) {
  const toast = useToast();
  const { defaultCurrency } = usePreferences();
  const accounts = useAsync(() => accountsApi.list(), []);

  const [name, setName] = useState(goal?.name ?? "");
  const [currency, setCurrency] = useState(goal?.currency ?? defaultCurrency);
  const [targetAmount, setTargetAmount] = useState<number | null>(goal?.targetAmount ?? null);
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [accountId, setAccountId] = useState<number | null>(goal?.accountId ?? null);
  const [description, setDescription] = useState(goal?.description ?? "");
  const [busy, setBusy] = useState(false);

  // A goal can only be linked to an account held in the same currency.
  const linkable = (accounts.data ?? []).filter((account) => account.currency === currency);
  const valid = name.trim() !== "" && targetAmount !== null && targetAmount > 0;

  // The linked account is cleared because it was in the old currency.
  const changeCurrency = (code: string) => {
    setCurrency(code);
    setAccountId(null);
  };

  const save = async () => {
    if (!valid || targetAmount === null) {
      return;
    }
    setBusy(true);
    try {
      await goalsApi.save({
        id: goal?.id ?? null,
        name,
        targetAmount,
        currency,
        targetDate: targetDate || null,
        accountId,
        description: description || null,
      });
      toast.success(goal ? "Goal updated" : "Goal added");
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
      title={goal ? "Edit goal" : "Add goal"}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {goal ? "Save changes" : "Add goal"}
          </Button>
        </>
      }
    >
      <TextField
        label="Goal name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Emergency fund"
        required
        autoFocus
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <CurrencyField
          label="Currency"
          value={currency}
          onChange={changeCurrency}
          hint="Fixed once the goal has contributions."
        />
        {/* Remount when the currency changes so the box re-reads its decimals. */}
        <MoneyField
          key={currency}
          label="Target amount"
          value={targetAmount}
          currency={currency}
          onChange={setTargetAmount}
          required
        />
        <DateField
          label="Target date (optional)"
          value={targetDate}
          onChange={(event) => setTargetDate(event.target.value)}
        />
        <SelectField
          label="Linked account (optional)"
          value={accountId ?? ""}
          onChange={(event) => setAccountId(event.target.value ? Number(event.target.value) : null)}
          hint="For your own reference. Linking does not move any money."
        >
          <option value="">None</option>
          {linkable.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </SelectField>
      </div>
      <TextAreaField
        label="Description (optional)"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
    </Dialog>
  );
}
