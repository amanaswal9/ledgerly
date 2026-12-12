import { useState } from "react";
import { accounts as accountsApi, categories as categoriesApi, recurring as recurringApi } from "@/lib/api";
import type { EntryKind, Frequency, RecurringRule } from "@/lib/api";
import { today } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, MoneyField, SelectField, TextField } from "@/components/ui/field";
import { ErrorState, LoadingRows } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { isOwnAccount } from "@/features/accounts/account-kinds";
import { describeFrequency, frequencyLabels } from "./frequency";

interface RuleFormProps {
  // The rule to edit, or null to add a new one.
  rule: RecurringRule | null;
  onClose: () => void;
  onSaved: () => void;
}

export function RuleForm({ rule, onClose, onSaved }: RuleFormProps) {
  const toast = useToast();
  const lookups = useAsync(
    async () => ({ accounts: await accountsApi.list(), categories: await categoriesApi.list() }),
    [],
  );

  const [kind, setKind] = useState<EntryKind>(rule?.kind ?? "expense");
  const [title, setTitle] = useState(rule?.title ?? "");
  const [amount, setAmount] = useState<number | null>(rule?.amount ?? null);
  const [accountId, setAccountId] = useState<number | null>(rule?.accountId ?? null);
  const [categoryId, setCategoryId] = useState<number | null>(rule?.categoryId ?? null);
  const [frequency, setFrequency] = useState<Frequency>(rule?.frequency ?? "monthly");
  const [interval, setIntervalText] = useState(String(rule?.intervalCount ?? 1));
  const [startOn, setStartOn] = useState(rule?.startOn ?? today());
  const [endOn, setEndOn] = useState(rule?.endOn ?? "");
  const [busy, setBusy] = useState(false);

  const accounts = (lookups.data?.accounts ?? []).filter((item) => isOwnAccount(item) || item.id === rule?.accountId);
  const categories = (lookups.data?.categories ?? []).filter(
    (category) => category.kind === kind && (!category.archived || category.id === categoryId),
  );

  // Until the user picks, the first account stands in so the amount has a currency.
  const account = accounts.find((item) => item.id === accountId) ?? accounts[0];
  const intervalCount = Number(interval);
  const intervalValid = Number.isInteger(intervalCount) && intervalCount >= 1;
  const endsBeforeStart = endOn !== "" && endOn < startOn;
  const valid =
    title.trim() !== "" &&
    amount !== null &&
    amount > 0 &&
    account !== undefined &&
    intervalValid &&
    startOn !== "" &&
    !endsBeforeStart;

  const changeKind = (next: EntryKind) => {
    setKind(next);
    // A category belongs to one kind, so the old choice no longer applies.
    setCategoryId(null);
  };

  const save = async () => {
    if (!valid || amount === null || !account) {
      return;
    }
    setBusy(true);
    try {
      await recurringApi.save({
        id: rule?.id ?? null,
        kind,
        title,
        amount,
        accountId: account.id,
        categoryId,
        frequency,
        intervalCount,
        startOn,
        endOn: endOn || null,
      });
      toast.success(rule ? "Recurring payment updated" : "Recurring payment added");
      onSaved();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  const body = () => {
    if (lookups.error) {
      return <ErrorState error={lookups.error} onRetry={lookups.reload} />;
    }
    if (!lookups.data) {
      return <LoadingRows rows={3} />;
    }
    if (!account) {
      return (
        <p className="text-sm text-muted">
          A recurring payment needs an account to be paid from or into. Add one under Accounts
          &amp; Wallets first.
        </p>
      );
    }
    return (
      <>
        <fieldset className="flex gap-5 text-sm">
          <legend className="sr-only">Type</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="kind"
              checked={kind === "expense"}
              onChange={() => changeKind("expense")}
            />
            Expense
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="kind"
              checked={kind === "income"}
              onChange={() => changeKind("income")}
            />
            Income
          </label>
        </fieldset>

        <TextField
          label="Title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={kind === "expense" ? "Rent" : "Salary"}
          required
          autoFocus
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={kind === "expense" ? "Paid from" : "Paid into"}
            value={account.id}
            onChange={(event) => setAccountId(Number(event.target.value))}
            hint={`Amounts are in ${account.currency}, the currency of this account.`}
          >
            {accounts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.currency})
              </option>
            ))}
          </SelectField>
          {/* Remount when the currency changes so the box re-reads its decimals. */}
          <MoneyField
            key={account.currency}
            label="Amount"
            value={amount}
            currency={account.currency}
            onChange={setAmount}
            hint="You can correct the figure each time you record it."
            required
          />
          <SelectField
            label="Category (optional)"
            value={categoryId ?? ""}
            onChange={(event) => setCategoryId(event.target.value ? Number(event.target.value) : null)}
          >
            <option value="">None</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.parentId === null ? category.name : ` ${category.name}`}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Repeats"
            value={frequency}
            onChange={(event) => setFrequency(event.target.value as Frequency)}
          >
            {Object.entries(frequencyLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextField
            label={frequency === "custom_days" ? "Number of days" : "Interval"}
            type="number"
            min={1}
            step={1}
            value={interval}
            onChange={(event) => setIntervalText(event.target.value)}
            error={intervalValid ? null : "Enter a whole number of 1 or more."}
            hint={intervalValid ? `${describeFrequency(frequency, intervalCount)}.` : undefined}
            required
          />
          <DateField
            label="First due date"
            value={startOn}
            onChange={(event) => setStartOn(event.target.value)}
            hint="Later dates are counted from this one."
            required
          />
          <DateField
            label="End date (optional)"
            value={endOn}
            onChange={(event) => setEndOn(event.target.value)}
            error={endsBeforeStart ? "The end date is before the first due date." : null}
          />
        </div>
      </>
    );
  };

  return (
    <Dialog
      open
      title={rule ? "Edit recurring payment" : "Add recurring payment"}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {rule ? "Save changes" : "Add recurring payment"}
          </Button>
        </>
      }
    >
      {body()}
    </Dialog>
  );
}
