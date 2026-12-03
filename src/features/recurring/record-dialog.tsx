import { useState } from "react";
import { recurring as recurringApi } from "@/lib/api";
import type { Occurrence } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { usePreferences } from "@/app/preferences";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { MoneyField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

interface RecordDialogProps {
  occurrence: Occurrence;
  onClose: () => void;
  onRecorded: () => void;
}

// Confirms one due payment before it becomes a transaction. The amount can be
// corrected here for bills that differ from month to month.
export function RecordDialog({ occurrence, onClose, onRecorded }: RecordDialogProps) {
  const toast = useToast();
  const { locale } = usePreferences();
  const [amount, setAmount] = useState<number | null>(occurrence.amount);
  const [busy, setBusy] = useState(false);

  const valid = amount !== null && amount > 0;
  const income = occurrence.kind === "income";

  const record = async () => {
    if (!valid || amount === null) {
      return;
    }
    setBusy(true);
    try {
      // Send the amount only when it differs, so the rule's own figure is used otherwise.
      const corrected = amount === occurrence.amount ? null : amount;
      await recurringApi.post(occurrence.ruleId, occurrence.dueOn, corrected);
      toast.success(`${occurrence.title} recorded`);
      onRecorded();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={`Record ${occurrence.title}`}
      description={`${income ? "Income into" : "Expense from"} ${occurrence.accountName}, dated ${formatDate(occurrence.dueOn, locale)}.`}
      onClose={onClose}
      onSubmit={record}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            Record transaction
          </Button>
        </>
      }
    >
      <MoneyField
        label="Amount"
        value={amount}
        currency={occurrence.currency}
        onChange={setAmount}
        hint="Change this if the actual amount was different. The recurring payment itself keeps its usual amount."
        required
        autoFocus
      />
    </Dialog>
  );
}
