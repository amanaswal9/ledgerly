import { useState } from "react";
import { Link } from "react-router-dom";
import { attachments as attachmentsApi, errorMessage, transactions as transactionsApi } from "@/lib/api";
import type { Account, Category, Frequency, Transaction, TransactionKind } from "@/lib/api";
import { cn } from "@/lib/cn";
import { today } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, MoneyField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { describeFrequency, frequencyLabels } from "@/features/recurring/frequency";
import { CategoryOptions } from "./category-options";
import { PendingReceipts, SavedReceipts, fileNameOf } from "./receipts-section";

export const kindLabels: Record<TransactionKind, string> = {
  expense: "Expense",
  income: "Income",
  transfer: "Transfer",
};

const paymentMethods = ["Cash", "UPI", "Debit card", "Credit card", "Bank transfer", "Cheque", "Wallet"];

interface TransactionFormProps {
  // The entry to edit, or null to add a new one.
  transaction: Transaction | null;
  // Active accounts. An archived account is included when the entry uses it.
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}

// Adds or edits one income, expense or transfer entry.
export function TransactionForm({ transaction, accounts, categories, onClose, onSaved }: TransactionFormProps) {
  const toast = useToast();

  const [kind, setKind] = useState<TransactionKind>(transaction?.kind ?? "expense");
  const [title, setTitle] = useState(transaction?.title ?? "");
  const [amount, setAmount] = useState<number | null>(transaction?.amount ?? null);
  const [accountId, setAccountId] = useState<number | null>(transaction?.accountId ?? accounts[0]?.id ?? null);
  const [toAccountId, setToAccountId] = useState<number | null>(transaction?.toAccountId ?? null);
  const [categoryId, setCategoryId] = useState<number | null>(transaction?.categoryId ?? null);
  const [counterparty, setCounterparty] = useState(transaction?.counterparty ?? "");
  const [paymentMethod, setPaymentMethod] = useState(transaction?.paymentMethod ?? "");
  const [occurredOn, setOccurredOn] = useState(transaction?.occurredOn ?? today());
  const [notes, setNotes] = useState(transaction?.notes ?? "");
  const [tags, setTags] = useState(transaction?.tags.join(", ") ?? "");
  const [grossAmount, setGrossAmount] = useState<number | null>(transaction?.grossAmount ?? null);
  const [busy, setBusy] = useState(false);

  // Repeating is only offered while adding. An existing schedule is changed
  // under Recurring Payments.
  const [repeats, setRepeats] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [intervalText, setIntervalText] = useState("1");
  const [repeatUntil, setRepeatUntil] = useState("");

  // Files chosen for a new entry, attached once it has an id.
  const [pendingReceipts, setPendingReceipts] = useState<string[]>([]);
  // Set when receipts of an existing entry changed, so closing refreshes the list.
  const [receiptsChanged, setReceiptsChanged] = useState(false);

  const account = accounts.find((candidate) => candidate.id === accountId);

  if (accounts.length === 0) {
    return (
      <Dialog open title="Add an account first" onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
        <p className="text-sm">
          Every entry belongs to an account, and you do not have one yet.{" "}
          <Link to="/accounts" className="font-medium text-accent underline">
            Add an account
          </Link>{" "}
          and come back to record this.
        </p>
      </Dialog>
    );
  }

  // A transfer can only go to another account in the same currency.
  const transferTargets = accounts.filter(
    (candidate) => candidate.id !== accountId && candidate.currency === account?.currency,
  );

  const changeKind = (next: TransactionKind) => {
    setKind(next);
    // Categories belong to one type, so the old choice no longer applies.
    setCategoryId(null);
    if (next !== "transfer") {
      setToAccountId(null);
    }
  };

  const changeAccount = (id: number) => {
    setAccountId(id);
    setToAccountId(null);
  };

  const canRepeat = transaction === null && kind !== "transfer";
  const willRepeat = canRepeat && repeats;
  const intervalCount = /^\d+$/.test(intervalText.trim()) ? Number(intervalText) : 0;
  const intervalError = willRepeat && intervalCount < 1 ? "Enter a whole number of 1 or more." : null;
  const repeatUntilError =
    willRepeat && repeatUntil !== "" && repeatUntil < occurredOn ? "This is before the entry date." : null;

  const valid =
    title.trim() !== "" &&
    amount !== null &&
    amount > 0 &&
    account !== undefined &&
    occurredOn !== "" &&
    (kind !== "transfer" || toAccountId !== null) &&
    intervalError === null &&
    repeatUntilError === null;

  // Attaches the files chosen for a new entry and reports any that failed.
  // The entry itself is already saved by the time this runs.
  const attachPending = async (transactionId: number) => {
    for (const path of pendingReceipts) {
      try {
        await attachmentsApi.add(transactionId, path);
      } catch (reason) {
        toast.error(`${fileNameOf(path)} was not attached. ${errorMessage(reason)}`);
      }
    }
  };

  // Closing after a receipt was added or removed counts as a change.
  const close = receiptsChanged ? onSaved : onClose;

  const save = async () => {
    if (!valid || amount === null || !account) {
      return;
    }
    setBusy(true);
    try {
      const id = await transactionsApi.save({
        id: transaction?.id ?? null,
        kind,
        title,
        amount,
        accountId: account.id,
        toAccountId: kind === "transfer" ? toAccountId : null,
        categoryId: kind === "transfer" ? null : categoryId,
        counterparty: counterparty || null,
        paymentMethod: paymentMethod || null,
        occurredOn,
        notes: notes || null,
        grossAmount: kind === "income" ? grossAmount : null,
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        recurrence: willRepeat ? { frequency, intervalCount, endOn: repeatUntil || null } : null,
      });
      if (!transaction) {
        await attachPending(id);
      }
      toast.success(transaction ? "Entry updated" : willRepeat ? "Entry added and set to repeat" : "Entry added");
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
      title={transaction ? "Edit entry" : "Add entry"}
      onClose={close}
      onSubmit={save}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {transaction ? "Save changes" : "Add entry"}
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Type of entry" className="flex rounded-md border border-rule p-0.5">
        {(Object.keys(kindLabels) as TransactionKind[]).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={kind === option}
            onClick={() => changeKind(option)}
            className={cn(
              "h-8 flex-1 rounded-sm text-sm",
              kind === option ? "bg-accent-soft font-medium text-ink" : "text-muted hover:text-ink",
            )}
          >
            {kindLabels[option]}
          </button>
        ))}
      </div>

      <TextField
        label="Title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder={kind === "income" ? "March salary" : kind === "expense" ? "Weekly groceries" : "Cash withdrawal"}
        required
        autoFocus
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={kind === "transfer" ? "From account" : "Account"}
          value={accountId ?? ""}
          onChange={(event) => changeAccount(Number(event.target.value))}
        >
          {accounts.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} ({option.currency})
            </option>
          ))}
        </SelectField>

        {kind === "transfer" ? (
          <SelectField
            label="To account"
            value={toAccountId ?? ""}
            onChange={(event) => setToAccountId(event.target.value ? Number(event.target.value) : null)}
            hint={
              transferTargets.length === 0
                ? `No other ${account?.currency ?? ""} account. Ledgerly does not convert between currencies.`
                : undefined
            }
          >
            <option value="">Choose an account</option>
            {transferTargets.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <SelectField
            label="Category"
            value={categoryId ?? ""}
            onChange={(event) => setCategoryId(event.target.value ? Number(event.target.value) : null)}
          >
            <option value="">Uncategorised</option>
            <CategoryOptions categories={categories} kind={kind} selectedId={transaction?.categoryId} />
          </SelectField>
        )}

        {/* Remount when the currency changes so the box re-reads its decimals. */}
        {account && (
          <MoneyField
            key={account.currency}
            label="Amount"
            value={amount}
            currency={account.currency}
            onChange={setAmount}
            required
          />
        )}
        <DateField label="Date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} required />
      </div>

      {kind !== "transfer" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={kind === "income" ? "Source (optional)" : "Paid to (optional)"}
            value={counterparty}
            onChange={(event) => setCounterparty(event.target.value)}
            placeholder={kind === "income" ? "Employer or client" : "Shop or person"}
          />
          <TextField
            label="Payment method (optional)"
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value)}
            list="payment-methods"
          />
          <datalist id="payment-methods">
            {paymentMethods.map((method) => (
              <option key={method} value={method} />
            ))}
          </datalist>
        </div>
      )}

      {kind === "income" && account && (
        <MoneyField
          key={`gross-${account.currency}`}
          label="Gross amount (optional)"
          value={grossAmount}
          currency={account.currency}
          onChange={setGrossAmount}
          hint="For salary: the figure before deductions. Kept for reference and never used in totals."
        />
      )}

      <TextField
        label="Tags (optional)"
        value={tags}
        onChange={(event) => setTags(event.target.value)}
        hint="Separate tags with commas."
      />
      <TextAreaField label="Notes (optional)" value={notes} onChange={(event) => setNotes(event.target.value)} />

      {canRepeat && (
        <section aria-label="Repeat" className="flex flex-col gap-3 border-t border-rule pt-4">
          <label className="flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" checked={repeats} onChange={(event) => setRepeats(event.target.checked)} />
            Repeat this entry
          </label>
          {repeats && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <SelectField
                  label="How often"
                  value={frequency}
                  onChange={(event) => setFrequency(event.target.value as Frequency)}
                >
                  {(Object.keys(frequencyLabels) as Frequency[]).map((option) => (
                    <option key={option} value={option}>
                      {frequencyLabels[option]}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label={frequency === "custom_days" ? "Number of days" : "Interval"}
                  inputMode="numeric"
                  value={intervalText}
                  onChange={(event) => setIntervalText(event.target.value)}
                  error={intervalError}
                />
                <DateField
                  label="Until (optional)"
                  value={repeatUntil}
                  min={occurredOn}
                  onChange={(event) => setRepeatUntil(event.target.value)}
                  error={repeatUntilError}
                />
              </div>
              <p className="text-[0.78rem] text-muted">
                {intervalCount >= 1 ? `${describeFrequency(frequency, intervalCount)}, starting on the entry date. ` : ""}
                This entry counts as the first one. Later ones wait under Recurring Payments for you to record
                or skip, and nothing is added on its own.
              </p>
            </>
          )}
        </section>
      )}

      {transaction !== null && transaction.recurringId !== null && (
        <p className="border-t border-rule pt-4 text-sm text-muted">
          This entry came from a repeating schedule. The schedule is managed under{" "}
          <Link to="/recurring" className="font-medium text-accent underline">
            Recurring Payments
          </Link>
          .
        </p>
      )}

      {transaction === null ? (
        <PendingReceipts paths={pendingReceipts} onChange={setPendingReceipts} />
      ) : (
        <SavedReceipts transactionId={transaction.id} onChanged={() => setReceiptsChanged(true)} />
      )}
    </Dialog>
  );
}
