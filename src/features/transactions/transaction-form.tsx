import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, X } from "lucide-react";
import {
  accounts as accountsApi,
  attachments as attachmentsApi,
  errorMessage,
  transactions as transactionsApi,
} from "@/lib/api";
import type { Account, Category, Frequency, Transaction, TransactionInput, TransactionKind } from "@/lib/api";
import { cn } from "@/lib/cn";
import { today } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { usePreferences } from "@/app/preferences";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, MoneyField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { isOwnAccount } from "@/features/accounts/account-kinds";
import { describeFrequency, frequencyLabels } from "@/features/recurring/frequency";
import { CategoryOptions } from "./category-options";
import { PendingReceipts, SavedReceipts, fileNameOf } from "./receipts-section";

// Names for each kind of stored entry, used by the list's type filter.
export const kindLabels: Record<TransactionKind, string> = {
  expense: "Spending",
  income: "Income",
  transfer: "Transfer",
  refund: "Refund",
  emi: "Loan EMI",
  adjustment: "Balance correction",
};

// What the form can record. Most map straight to a kind of entry; a split
// bill is spending with parts, and lending is a transfer with a person.
type Mode = "expense" | "income" | "transfer" | "refund" | "split" | "emi" | "lent" | "adjustment";

const modeLabels: Record<Mode, string> = {
  expense: "Spending",
  income: "Income",
  transfer: "Transfer",
  refund: "Refund",
  split: "Split bill",
  emi: "Loan EMI",
  lent: "Lent or borrowed",
  adjustment: "Correction",
};

const modeHints: Record<Mode, string> = {
  expense: "Money you spent.",
  income: "Money you received: salary, payments, interest, gifts.",
  transfer: "Money moved between two of your own accounts. Never counted as income or spending.",
  refund: "Money back for something you bought. It lowers that category's spending instead of counting as income.",
  split: "One payment shared across several categories, such as a supermarket bill.",
  emi: "A loan payment. What you owe goes down by the principal; the interest counts as spending.",
  lent: "Money given to or received from a person. Their balance shows what is still owed, and it is never spending.",
  adjustment: "Type the balance you actually have. The difference is recorded as a correction, not as income or spending.",
};

const paymentMethods = ["Cash", "UPI", "Debit card", "Credit card", "Bank transfer", "Cheque", "Wallet"];

// One line of a split bill while it is being typed.
interface PartDraft {
  key: number;
  categoryId: number | null;
  amount: number | null;
  note: string;
}

function modeOf(transaction: Transaction | null): Mode {
  if (!transaction) {
    return "expense";
  }
  if (transaction.kind === "expense" && transaction.splits.length > 0) {
    return "split";
  }
  if (transaction.kind === "transfer" && (transaction.accountKind === "person" || transaction.toAccountKind === "person")) {
    return "lent";
  }
  return transaction.kind;
}

interface TransactionFormProps {
  // The entry to edit, or null to add a new one.
  transaction: Transaction | null;
  // Active accounts, people and loans. An archived account is included when
  // the entry uses it.
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}

// Adds or edits one entry of any kind.
export function TransactionForm({ transaction, accounts, categories, onClose, onSaved }: TransactionFormProps) {
  const toast = useToast();
  const { locale } = usePreferences();

  // People and loans are not accounts you spend from, so they get their own pickers.
  const own = accounts.filter(isOwnAccount);
  const loans = accounts.filter((account) => account.kind === "loan");
  const people = accounts.filter((account) => account.kind === "person");

  const startMode = modeOf(transaction);
  // For lending, "your" account is whichever side is not the person.
  const personSide = startMode === "lent" && transaction?.accountKind === "person";

  const [mode, setMode] = useState<Mode>(startMode);
  const [title, setTitle] = useState(transaction?.title ?? "");
  const [amount, setAmount] = useState<number | null>(transaction?.amount ?? null);
  const [accountId, setAccountId] = useState<number | null>(
    (personSide ? transaction?.toAccountId : transaction?.accountId) ?? own[0]?.id ?? null,
  );
  const [toAccountId, setToAccountId] = useState<number | null>(
    startMode === "transfer" || startMode === "emi" ? (transaction?.toAccountId ?? null) : null,
  );
  const [categoryId, setCategoryId] = useState<number | null>(transaction?.categoryId ?? null);
  const [counterparty, setCounterparty] = useState(transaction?.counterparty ?? "");
  const [paymentMethod, setPaymentMethod] = useState(transaction?.paymentMethod ?? "");
  const [occurredOn, setOccurredOn] = useState(transaction?.occurredOn ?? today());
  const [notes, setNotes] = useState(transaction?.notes ?? "");
  const [tags, setTags] = useState(transaction?.tags.join(", ") ?? "");
  const [grossAmount, setGrossAmount] = useState<number | null>(transaction?.grossAmount ?? null);
  const [interest, setInterest] = useState<number | null>(transaction?.interest || null);
  const [parts, setParts] = useState<PartDraft[]>(() =>
    transaction && transaction.splits.length > 0
      ? transaction.splits.map((part, index) => ({ key: index, categoryId: part.categoryId, amount: part.amount, note: part.note ?? "" }))
      : [
          { key: 0, categoryId: null, amount: null, note: "" },
          { key: 1, categoryId: null, amount: null, note: "" },
        ],
  );
  // Lending: whether money went to the person or came from them.
  const [direction, setDirection] = useState<"gave" | "received">(personSide ? "received" : "gave");
  const [personId, setPersonId] = useState<number | "new" | null>(
    startMode === "lent" ? ((personSide ? transaction?.accountId : transaction?.toAccountId) ?? null) : (people[0]?.id ?? "new"),
  );
  const [personName, setPersonName] = useState("");
  // Correction: the balance counted by hand, for a new correction.
  const [counted, setCounted] = useState<number | null>(null);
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

  if (own.length === 0) {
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

  const currency = account?.currency ?? own[0].currency;
  const money = (value: number) => formatMoney(value, currency, { locale });
  const sameCurrency = (candidate: Account) => candidate.id !== accountId && candidate.currency === currency;
  const transferTargets = own.filter(sameCurrency);
  const loanTargets = loans.filter(sameCurrency);
  const personChoices = people.filter((person) => person.currency === currency);
  const person = typeof personId === "number" ? people.find((candidate) => candidate.id === personId) : undefined;

  const changeMode = (next: Mode) => {
    setMode(next);
    // Categories and second accounts belong to one kind, so they reset.
    setCategoryId(null);
    setToAccountId(null);
  };

  const changeAccount = (id: number) => {
    setAccountId(id);
    setToAccountId(null);
  };

  // Split bill: what is still to be shared out.
  const partsTotal = parts.reduce((sum, part) => sum + (part.amount ?? 0), 0);
  const leftToSplit = (amount ?? 0) - partsTotal;
  const updatePart = (key: number, change: Partial<PartDraft>) =>
    setParts((current) => current.map((part) => (part.key === key ? { ...part, ...change } : part)));

  // Correction: a new one is typed as the counted balance, an existing one
  // as the correction itself.
  const correction = transaction ? amount : counted === null || !account ? null : counted - account.balance;

  const defaultTitle: Partial<Record<Mode, string>> = {
    emi: "EMI",
    adjustment: "Balance correction",
    lent: direction === "gave" ? `Money to ${person?.name ?? personName.trim()}` : `Money from ${person?.name ?? personName.trim()}`,
  };
  const finalTitle = title.trim() || defaultTitle[mode] || "";

  const canRepeat = transaction === null && (mode === "expense" || mode === "income");
  const willRepeat = canRepeat && repeats;
  const intervalCount = /^\d+$/.test(intervalText.trim()) ? Number(intervalText) : 0;
  const intervalError = willRepeat && intervalCount < 1 ? "Enter a whole number of 1 or more." : null;
  const repeatUntilError =
    willRepeat && repeatUntil !== "" && repeatUntil < occurredOn ? "This is before the entry date." : null;

  const amountOk = mode === "adjustment" ? correction !== null && correction !== 0 : amount !== null && amount > 0;
  const modeOk: Record<Mode, boolean> = {
    expense: true,
    income: true,
    refund: true,
    transfer: toAccountId !== null,
    split: parts.length >= 2 && parts.every((part) => part.amount !== null && part.amount > 0) && leftToSplit === 0,
    emi: toAccountId !== null && (interest === null || (interest >= 0 && interest <= (amount ?? 0))),
    lent: (personId === "new" ? personName.trim() !== "" : person !== undefined),
    adjustment: true,
  };
  const valid =
    finalTitle !== "" &&
    amountOk &&
    account !== undefined &&
    occurredOn !== "" &&
    modeOk[mode] &&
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

  // The person for a loan between people, added first if they are new.
  const personAccount = async (): Promise<number> => {
    if (typeof personId === "number") {
      return personId;
    }
    return accountsApi.save({
      id: null,
      name: personName.trim(),
      kind: "person",
      currency,
      openingBalance: 0,
      openingDate: occurredOn,
      institution: null,
      description: null,
    });
  };

  // Closing after a receipt was added or removed counts as a change.
  const close = receiptsChanged ? onSaved : onClose;

  const save = async () => {
    if (!valid || !account) {
      return;
    }
    setBusy(true);
    try {
      const base: TransactionInput = {
        id: transaction?.id ?? null,
        kind: "expense",
        title: finalTitle,
        amount: amount ?? 0,
        accountId: account.id,
        toAccountId: null,
        categoryId: null,
        counterparty: counterparty || null,
        paymentMethod: paymentMethod || null,
        occurredOn,
        notes: notes || null,
        grossAmount: null,
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      };
      let input: TransactionInput;
      switch (mode) {
        case "expense":
        case "income":
          input = {
            ...base,
            kind: mode,
            categoryId,
            grossAmount: mode === "income" ? grossAmount : null,
            recurrence: willRepeat ? { frequency, intervalCount, endOn: repeatUntil || null } : null,
          };
          break;
        case "refund":
          input = { ...base, kind: "refund", categoryId };
          break;
        case "split":
          input = {
            ...base,
            kind: "expense",
            splits: parts.map((part) => ({ categoryId: part.categoryId, amount: part.amount ?? 0, note: part.note.trim() || null })),
          };
          break;
        case "transfer":
          input = { ...base, kind: "transfer", toAccountId, counterparty: null, paymentMethod: null };
          break;
        case "emi":
          input = { ...base, kind: "emi", toAccountId, categoryId, interest: interest ?? 0 };
          break;
        case "lent": {
          const personAccountId = await personAccount();
          const [from, to] = direction === "gave" ? [account.id, personAccountId] : [personAccountId, account.id];
          input = { ...base, kind: "transfer", accountId: from, toAccountId: to, counterparty: null };
          break;
        }
        case "adjustment":
          input = { ...base, kind: "adjustment", amount: correction ?? 0, counterparty: null, paymentMethod: null };
          break;
      }
      const id = await transactionsApi.save(input);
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

  const titlePlaceholder: Record<Mode, string> = {
    expense: "Weekly groceries",
    income: "March salary",
    transfer: "Cash withdrawal",
    refund: "Returned shoes",
    split: "Supermarket",
    emi: "EMI",
    lent: defaultTitle.lent ?? "",
    adjustment: "Balance correction",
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
            {transaction ? "Save changes" : `Save ${modeLabels[mode].toLowerCase()}`}
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Type of entry" className="flex flex-wrap gap-1.5">
        {(Object.keys(modeLabels) as Mode[]).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            onClick={() => changeMode(option)}
            className={cn(
              "h-8 rounded-full border px-3 text-[0.82rem]",
              mode === option ? "border-ink bg-ink font-semibold text-paper" : "border-rule text-muted hover:text-ink",
            )}
          >
            {modeLabels[option]}
          </button>
        ))}
      </div>
      <p className="-mt-1 text-[0.8rem] text-muted">{modeHints[mode]}</p>

      {/* The amount comes first: it is what people came to record. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={mode === "transfer" ? "From account" : mode === "emi" ? "Paid from" : mode === "lent" ? "Your account" : "Account"}
          value={accountId ?? ""}
          onChange={(event) => changeAccount(Number(event.target.value))}
          hint={mode === "adjustment" && account ? `Ledgerly shows ${money(account.balance)} now.` : undefined}
        >
          {own.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} ({option.currency})
            </option>
          ))}
        </SelectField>

        {/* Remount when the currency changes so the box re-reads its decimals. */}
        {mode === "adjustment" && !transaction ? (
          <MoneyField
            key={`counted-${currency}`}
            label="Balance you counted"
            value={counted}
            currency={currency}
            onChange={setCounted}
            allowNegative
            required
            autoFocus
            hint={
              correction === null
                ? undefined
                : correction === 0
                  ? "This matches already. Nothing needs correcting."
                  : `A correction of ${formatMoney(correction, currency, { locale, signed: true })} will be recorded.`
            }
          />
        ) : (
          <MoneyField
            key={`amount-${currency}`}
            label={mode === "split" ? "Total paid" : mode === "adjustment" ? "Correction" : "Amount"}
            value={amount}
            currency={currency}
            onChange={setAmount}
            allowNegative={mode === "adjustment"}
            required
            autoFocus
          />
        )}
      </div>

      {mode === "lent" && (
        <>
          <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <legend className="sr-only">Which way the money went</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="direction" checked={direction === "gave"} onChange={() => setDirection("gave")} />
              I gave money (lent, or paid back)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="direction" checked={direction === "received"} onChange={() => setDirection("received")} />
              I received money (borrowed, or was paid back)
            </label>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Person"
              value={personId ?? ""}
              onChange={(event) => setPersonId(event.target.value === "new" ? "new" : Number(event.target.value))}
              hint={person ? describePerson(person.balance, money) : undefined}
            >
              {personChoices.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
              <option value="new">Someone new</option>
            </SelectField>
            {personId === "new" && (
              <TextField label="Their name" value={personName} onChange={(event) => setPersonName(event.target.value)} required />
            )}
          </div>
        </>
      )}

      {mode === "transfer" && (
        <SelectField
          label="To account"
          value={toAccountId ?? ""}
          onChange={(event) => setToAccountId(event.target.value ? Number(event.target.value) : null)}
          hint={
            transferTargets.length === 0
              ? `No other ${currency} account. Ledgerly does not convert between currencies.`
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
      )}

      {mode === "emi" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Loan"
            value={toAccountId ?? ""}
            onChange={(event) => setToAccountId(event.target.value ? Number(event.target.value) : null)}
            hint={
              loanTargets.length === 0 ? (
                <>
                  Add the loan under{" "}
                  <Link to="/accounts" className="font-medium text-accent underline">
                    Accounts & Wallets
                  </Link>{" "}
                  first, with what you owe as a negative opening balance.
                </>
              ) : undefined
            }
          >
            <option value="">Choose a loan</option>
            {loanTargets.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}, {money(-option.balance)} owed
              </option>
            ))}
          </SelectField>
          <MoneyField
            key={`interest-${currency}`}
            label="Interest part (optional)"
            value={interest}
            currency={currency}
            onChange={setInterest}
            error={interest !== null && amount !== null && interest > amount ? "The interest cannot be more than the EMI." : null}
            hint={
              amount !== null && interest !== null && interest <= amount
                ? `${money(amount - interest)} reduces the loan.`
                : "From your loan statement. Leave empty if you do not know it."
            }
          />
        </div>
      )}

      {mode === "split" && (
        <section aria-label="Parts" className="flex flex-col gap-2 rounded-2xl border border-rule p-3">
          {parts.map((part, index) => (
            <div key={part.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto] items-end gap-2">
              <SelectField
                label={`Part ${index + 1} category`}
                value={part.categoryId ?? ""}
                onChange={(event) => updatePart(part.key, { categoryId: event.target.value ? Number(event.target.value) : null })}
              >
                <option value="">Uncategorised</option>
                <CategoryOptions categories={categories} kind="expense" />
              </SelectField>
              <MoneyField
                key={`part-${part.key}-${currency}`}
                label="Amount"
                value={part.amount}
                currency={currency}
                onChange={(value) => updatePart(part.key, { amount: value })}
              />
              <IconButton
                label={`Remove part ${index + 1}`}
                disabled={parts.length <= 2}
                onClick={() => setParts((current) => current.filter((candidate) => candidate.key !== part.key))}
                className="mb-1"
              >
                <X size={16} />
              </IconButton>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              size="sm"
              icon={<Plus size={14} />}
              onClick={() =>
                setParts((current) => [...current, { key: Math.max(...current.map((p) => p.key)) + 1, categoryId: null, amount: leftToSplit > 0 ? leftToSplit : null, note: "" }])
              }
            >
              Add a part
            </Button>
            <p className={cn("figure text-sm", leftToSplit === 0 ? "text-accent" : "text-muted")} aria-live="polite">
              {/* Nothing to say until an amount has been typed. */}
              {leftToSplit === 0
                ? partsTotal > 0 && "The parts add up"
                : leftToSplit > 0
                  ? `${money(leftToSplit)} left to share out`
                  : `${money(-leftToSplit)} more than the total`}
            </p>
          </div>
        </section>
      )}

      {(mode === "expense" || mode === "income" || mode === "refund" || mode === "emi") && (
        <SelectField
          label={mode === "emi" ? "Count the interest under (optional)" : "Category"}
          value={categoryId ?? ""}
          onChange={(event) => setCategoryId(event.target.value ? Number(event.target.value) : null)}
          hint={mode === "refund" ? "The category of what you bought. Its spending goes down by the refund." : undefined}
        >
          <option value="">Uncategorised</option>
          <CategoryOptions
            categories={categories}
            kind={mode === "income" ? "income" : "expense"}
            selectedId={transaction?.categoryId}
          />
        </SelectField>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={defaultTitle[mode] ? "Title (optional)" : "Title"}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={titlePlaceholder[mode]}
          required={!defaultTitle[mode]}
        />
        <DateField label="Date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} required />
      </div>

      {(mode === "expense" || mode === "income" || mode === "refund" || mode === "split") && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={mode === "income" ? "Source (optional)" : mode === "refund" ? "Refunded by (optional)" : "Paid to (optional)"}
            value={counterparty}
            onChange={(event) => setCounterparty(event.target.value)}
            placeholder={mode === "income" ? "Employer or client" : "Shop or person"}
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

      {mode === "income" && (
        <MoneyField
          key={`gross-${currency}`}
          label="Gross amount (optional)"
          value={grossAmount}
          currency={currency}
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

// "Owes you ₹2,000", "You owe ₹500" or "All settled".
function describePerson(balance: number, money: (value: number) => string): string {
  if (balance > 0) {
    return `Owes you ${money(balance)}.`;
  }
  if (balance < 0) {
    return `You owe ${money(-balance)}.`;
  }
  return "All settled.";
}
