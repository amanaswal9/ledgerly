import { useState } from "react";
import { accounts as accountsApi } from "@/lib/api";
import type { Account, AccountKind } from "@/lib/api";
import { today } from "@/lib/dates";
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
import { accountKindLabels } from "./account-kinds";

// Accounts where the sign of the opening balance is easy to get wrong.
const balanceHints: Partial<Record<AccountKind, string>> = {
  credit_card: "Enter what you owe as a negative amount.",
  loan: "Enter what you owe as a negative amount.",
  person: "Positive if they owe you, negative if you owe them.",
};

interface AccountFormProps {
  // The account to edit, or null to add a new one.
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}

// Adds an account, or edits the one it is given.
export function AccountForm({ account, onClose, onSaved }: AccountFormProps) {
  const toast = useToast();
  const { defaultCurrency } = usePreferences();

  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? "savings");
  const [currency, setCurrency] = useState(account?.currency ?? defaultCurrency);
  const [openingBalance, setOpeningBalance] = useState<number | null>(account?.openingBalance ?? 0);
  const [openingDate, setOpeningDate] = useState(account?.openingDate ?? today());
  const [institution, setInstitution] = useState(account?.institution ?? "");
  const [description, setDescription] = useState(account?.description ?? "");
  const [busy, setBusy] = useState(false);

  const valid = name.trim() !== "" && openingBalance !== null && openingDate !== "";

  const save = async () => {
    if (!valid || openingBalance === null) {
      return;
    }
    setBusy(true);
    try {
      await accountsApi.save({
        id: account?.id ?? null,
        name,
        kind,
        currency,
        openingBalance,
        openingDate,
        institution: institution || null,
        description: description || null,
      });
      toast.success(account ? "Account updated" : "Account added");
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
      title={account ? "Edit account" : "Add account"}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {account ? "Save changes" : "Add account"}
          </Button>
        </>
      }
    >
      <TextField
        label="Account name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Salary account"
        required
        autoFocus
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Type"
          value={kind}
          onChange={(event) => setKind(event.target.value as AccountKind)}
        >
          {Object.entries(accountKindLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <CurrencyField
          label="Currency"
          value={currency}
          onChange={setCurrency}
          hint="Fixed once the account has transactions."
        />
        {/* Remount when the currency changes so the box re-reads its decimals. */}
        <MoneyField
          key={currency}
          label="Opening balance"
          value={openingBalance}
          currency={currency}
          onChange={setOpeningBalance}
          allowNegative
          hint={balanceHints[kind]}
        />
        <DateField
          label="Opening date"
          value={openingDate}
          onChange={(event) => setOpeningDate(event.target.value)}
          required
        />
      </div>
      <TextField
        label="Institution (optional)"
        value={institution}
        onChange={(event) => setInstitution(event.target.value)}
        placeholder="Bank or provider"
      />
      <TextAreaField
        label="Description (optional)"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
    </Dialog>
  );
}
