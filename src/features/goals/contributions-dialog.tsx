import { useState } from "react";
import { Trash2 } from "lucide-react";
import { goals as goalsApi } from "@/lib/api";
import type { Goal } from "@/lib/api";
import { formatDate, today } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, MoneyField, TextField } from "@/components/ui/field";
import { ErrorState, LoadingRows } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

interface ContributionsDialogProps {
  goal: Goal;
  onClose: () => void;
  // Called after any change so the goal list can refresh its totals.
  onChanged: () => void;
}

type Direction = "add" | "withdraw";

// Sets money aside for a goal, takes it back out, and shows the history.
// A withdrawal is stored as a negative contribution.
export function ContributionsDialog({ goal, onClose, onChanged }: ContributionsDialogProps) {
  const toast = useToast();
  const { locale } = usePreferences();
  const history = useAsync(() => goalsApi.contributions(goal.id), [goal.id]);

  const [direction, setDirection] = useState<Direction>("add");
  const [amount, setAmount] = useState<number | null>(null);
  const [occurredOn, setOccurredOn] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Bumped after each save to clear the amount box.
  const [formVersion, setFormVersion] = useState(0);

  const overdrawn = direction === "withdraw" && amount !== null && amount > goal.saved;
  const valid = amount !== null && amount > 0 && occurredOn !== "" && !overdrawn;

  const refresh = () => {
    history.reload();
    onChanged();
  };

  const save = async () => {
    if (!valid || amount === null) {
      return;
    }
    setBusy(true);
    try {
      const signed = direction === "add" ? amount : -amount;
      await goalsApi.contribute(goal.id, signed, occurredOn, note || null);
      toast.success(direction === "add" ? "Contribution added" : "Withdrawal recorded");
      setAmount(null);
      setNote("");
      setFormVersion((current) => current + 1);
      refresh();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    try {
      await goalsApi.removeContribution(id);
      toast.success("Entry removed");
      refresh();
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <Dialog
      open
      title={goal.name}
      description="Contributions earmark money you already have. They are not expenses and do not change any account balance."
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {direction === "add" ? "Add contribution" : "Record withdrawal"}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        Set aside so far{" "}
        <Amount value={goal.saved} currency={goal.currency} className="font-semibold text-ink" /> of{" "}
        <Amount value={goal.targetAmount} currency={goal.currency} />
      </p>

      <fieldset className="flex gap-5 text-sm">
        <legend className="sr-only">Direction</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="direction"
            checked={direction === "add"}
            onChange={() => setDirection("add")}
          />
          Add to goal
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="direction"
            checked={direction === "withdraw"}
            onChange={() => setDirection("withdraw")}
            disabled={goal.saved <= 0}
          />
          Withdraw
        </label>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <MoneyField
          key={formVersion}
          label="Amount"
          value={amount}
          currency={goal.currency}
          onChange={setAmount}
          error={overdrawn ? "You cannot withdraw more than the goal holds." : null}
          required
          autoFocus
        />
        <DateField
          label="Date"
          value={occurredOn}
          onChange={(event) => setOccurredOn(event.target.value)}
          required
        />
      </div>
      <TextField
        label="Note (optional)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />

      <section aria-label="History">
        <h3 className="mb-1 text-sm font-semibold">History</h3>
        {history.error ? (
          <ErrorState error={history.error} onRetry={history.reload} />
        ) : !history.data && history.loading ? (
          <LoadingRows rows={2} />
        ) : history.data && history.data.length === 0 ? (
          <p className="border-y border-rule py-3 text-sm text-muted">
            Nothing has been set aside for this goal yet.
          </p>
        ) : (
          <ul className="border-t border-ink">
            {(history.data ?? []).map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 border-b border-rule py-2 text-sm"
              >
                <div className="min-w-0">
                  <p>{formatDate(entry.occurredOn, locale)}</p>
                  {entry.note && <p className="truncate text-muted">{entry.note}</p>}
                </div>
                <div className="flex items-center gap-1">
                  <Amount value={entry.amount} currency={goal.currency} tone="flow" />
                  <IconButton
                    label={`Remove entry of ${formatDate(entry.occurredOn, locale)}`}
                    onClick={() => void remove(entry.id)}
                  >
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Dialog>
  );
}
