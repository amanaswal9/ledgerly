import type { ReactNode } from "react";
import { Paperclip, Repeat } from "lucide-react";
import type { Transaction } from "@/lib/api";
import { accountDye, categoryDye } from "@/lib/colours";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { usePreferences } from "@/app/preferences";
import { EntryCard } from "@/components/ui/entry-card";

interface TransactionCardProps {
  row: Transaction;
  // A selection checkbox, shown before the kind label.
  lead?: ReactNode;
  // Buttons for the top right corner, such as edit and delete.
  actions?: ReactNode;
  // Leave the date out when the cards are already grouped by day.
  showDate?: boolean;
}

// One entry drawn as a card. Each kind has its own shape: spending is plain
// in its category's colour, income a ticket, a transfer the two accounts'
// colours, a refund a torn receipt, money lent a folded note, an EMI and a
// split bill a bar showing how the amount is made up, and a correction a
// fine outline.
export function TransactionCard({ row, lead, actions, showDate = true }: TransactionCardProps) {
  const { locale } = usePreferences();
  const date = showDate ? formatDate(row.occurredOn) : null;
  const money = (value: number, signed = false) => formatMoney(value, row.currency, { locale, signed });
  const detail = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(", ");
  const shared = { title: row.title, lead, corner: <Corner row={row} actions={actions} /> };

  switch (row.kind) {
    case "income":
      return (
        <EntryCard
          {...shared}
          shape="ticket"
          dye="chalk"
          kind="Income"
          detail={detail(row.categoryName ?? "Uncategorised", row.accountName, date)}
          amount={money(row.amount, true)}
        />
      );

    case "refund":
      return (
        <EntryCard
          {...shared}
          shape="receipt"
          dye={categoryDye(row.categoryId)}
          kind="Refund"
          detail={detail(row.categoryName ?? "Uncategorised", `back to ${row.accountName}`, date)}
          amount={money(row.amount, true)}
        />
      );

    case "emi": {
      const principal = row.amount - row.interest;
      return (
        <EntryCard
          {...shared}
          shape="plain"
          dye="lapis"
          kind="Loan EMI"
          detail={detail(`${row.accountName} to ${row.toAccountName}`, date)}
          amount={money(-row.amount)}
          bar={[
            { dye: "chalk", value: principal, label: `${money(principal)} off the loan` },
            ...(row.interest > 0 ? [{ dye: "sindoor" as const, value: row.interest, label: `${money(row.interest)} interest` }] : []),
          ]}
        />
      );
    }

    case "adjustment":
      return (
        <EntryCard
          {...shared}
          shape="thin"
          kind="Balance correction"
          detail={detail(row.accountName, date)}
          amount={money(row.amount, true)}
        />
      );

    case "transfer": {
      // Money between you and a person: a folded note in their colour.
      const toPerson = row.toAccountKind === "person";
      if (toPerson || row.accountKind === "person") {
        const personName = toPerson ? row.toAccountName : row.accountName;
        const yours = toPerson ? row.accountName : row.toAccountName;
        return (
          <EntryCard
            {...shared}
            shape="folded"
            dye="turmeric"
            kind={toPerson ? `Money to ${personName}` : `Money from ${personName}`}
            detail={detail(toPerson ? `from ${yours}` : `into ${yours}`, date)}
            amount={money(toPerson ? -row.amount : row.amount, !toPerson)}
          />
        );
      }
      return (
        <EntryCard
          {...shared}
          shape="split"
          splitDyes={[accountDye(row.accountId), accountDye(row.toAccountId ?? row.accountId)]}
          kind="Transfer"
          detail={detail(`${row.accountName} to ${row.toAccountName}`, date)}
          amount={money(row.amount)}
        />
      );
    }

    case "expense": {
      if (row.splits.length > 0) {
        return (
          <EntryCard
            {...shared}
            shape="plain"
            dye={categoryDye(row.splits[0].categoryId)}
            kind="Split bill"
            detail={detail(
              row.splits.map((part) => `${part.categoryName ?? "Uncategorised"} ${money(part.amount)}`).join(", "),
              date,
            )}
            amount={money(-row.amount)}
            bar={row.splits.map((part) => ({
              dye: categoryDye(part.categoryId),
              value: part.amount,
              label: `${part.categoryName ?? "Uncategorised"} ${money(part.amount)}`,
            }))}
          />
        );
      }
      return (
        <EntryCard
          {...shared}
          shape="plain"
          dye={categoryDye(row.categoryId)}
          kind="Spending"
          detail={detail(row.categoryName ?? "Uncategorised", row.accountName, date)}
          amount={money(-row.amount)}
        />
      );
    }
  }
}

// Marks for recurring entries and receipts, then any buttons.
function Corner({ row, actions }: { row: Transaction; actions?: ReactNode }) {
  const receipts = row.attachmentCount === 1 ? "1 receipt attached" : `${row.attachmentCount} receipts attached`;
  return (
    <>
      {row.recurringId !== null && (
        <span title="Recurring" className="inline-flex items-center gap-1 text-[0.72rem] font-semibold opacity-85">
          <Repeat size={12} strokeWidth={2.4} aria-hidden />
          Recurring
        </span>
      )}
      {row.attachmentCount > 0 && (
        <span title={receipts} className="inline-flex items-center gap-0.5 text-[0.72rem] font-semibold opacity-85">
          <Paperclip size={12} strokeWidth={2.4} aria-hidden />
          <span aria-hidden>{row.attachmentCount}</span>
          <span className="sr-only">{receipts}</span>
        </span>
      )}
      {actions}
    </>
  );
}
