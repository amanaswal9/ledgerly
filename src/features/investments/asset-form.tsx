import { useState } from "react";
import { accounts as accountsApi, investments as investmentsApi } from "@/lib/api";
import type { AssetKind, Holding } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CurrencyField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { assetKindLabels } from "./asset-kinds";

interface AssetFormProps {
  // The asset to edit, or null to add a new one.
  asset: Holding | null;
  onClose: () => void;
  onSaved: () => void;
}

// Adds an asset, or edits the one it is given. What was bought or sold is
// recorded separately, in the trade form.
export function AssetForm({ asset, onClose, onSaved }: AssetFormProps) {
  const toast = useToast();
  const { defaultCurrency } = usePreferences();
  const accounts = useAsync(() => accountsApi.list(), []);

  const [name, setName] = useState(asset?.name ?? "");
  const [kind, setKind] = useState<AssetKind>(asset?.kind ?? "stock");
  const [symbol, setSymbol] = useState(asset?.symbol ?? "");
  const [currency, setCurrency] = useState(asset?.currency ?? defaultCurrency);
  const [accountId, setAccountId] = useState<number | null>(asset?.accountId ?? null);
  const [notes, setNotes] = useState(asset?.notes ?? "");
  const [busy, setBusy] = useState(false);

  const valid = name.trim() !== "";

  const save = async () => {
    if (!valid) {
      return;
    }
    setBusy(true);
    try {
      await investmentsApi.saveAsset({
        id: asset?.id ?? null,
        name,
        kind,
        symbol: symbol || null,
        currency,
        accountId,
        notes: notes || null,
      });
      toast.success(asset ? "Asset updated" : "Asset added");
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
      title={asset ? "Edit asset" : "Add asset"}
      description={asset ? undefined : "Add the asset first, then record what you bought."}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {asset ? "Save changes" : "Add asset"}
          </Button>
        </>
      }
    >
      <TextField
        label="Asset name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Nifty 50 index fund"
        required
        autoFocus
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Type"
          value={kind}
          onChange={(event) => setKind(event.target.value as AssetKind)}
        >
          {Object.entries(assetKindLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Symbol (optional)"
          value={symbol}
          onChange={(event) => setSymbol(event.target.value)}
          placeholder="Ticker or scheme code"
        />
        <CurrencyField
          label="Currency"
          value={currency}
          onChange={setCurrency}
          hint="Fixed once the asset has trades."
        />
        <SelectField
          label="Held in (optional)"
          value={accountId ?? ""}
          onChange={(event) => setAccountId(event.target.value ? Number(event.target.value) : null)}
          hint="For your own reference. Trades do not change the account balance."
        >
          <option value="">Not linked</option>
          {(accounts.data ?? []).map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </SelectField>
      </div>
      <TextAreaField
        label="Notes (optional)"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
    </Dialog>
  );
}
