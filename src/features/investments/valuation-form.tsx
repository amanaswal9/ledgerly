import { useState } from "react";
import { investments as investmentsApi } from "@/lib/api";
import type { Holding } from "@/lib/api";
import { today } from "@/lib/dates";
import { currencyInfo } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { readPositiveDecimal, toTypedDecimal } from "./asset-kinds";

interface ValuationFormProps {
  asset: Holding;
  onClose: () => void;
  onSaved: () => void;
}

// Stores the price of one unit on a given day. Ledgerly has no price feeds,
// so this is the only way a holding gets a market value.
export function ValuationForm({ asset, onClose, onSaved }: ValuationFormProps) {
  const toast = useToast();
  const { symbol } = currencyInfo(asset.currency);

  const [unitPrice, setUnitPrice] = useState(toTypedDecimal(asset.lastPrice ?? ""));
  const [valuedOn, setValuedOn] = useState(today());
  const [busy, setBusy] = useState(false);

  const readPrice = readPositiveDecimal(unitPrice);
  const priceError = unitPrice !== "" && readPrice === null;
  const valid = readPrice !== null && valuedOn !== "";

  const save = async () => {
    if (readPrice === null || !valid) {
      return;
    }
    setBusy(true);
    try {
      await investmentsApi.saveValuation(asset.id, readPrice, valuedOn);
      toast.success("Price saved");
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
      title={`Update the price of ${asset.name}`}
      description="Earlier prices are kept, so the history can be charted. Saving the same date again corrects that day's price."
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            Save price
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={`Price per unit (${symbol})`}
          inputMode="decimal"
          autoComplete="off"
          value={unitPrice}
          onChange={(event) => setUnitPrice(event.target.value)}
          error={priceError ? "Enter a number greater than zero." : null}
          required
          autoFocus
        />
        <DateField
          label="Price date"
          value={valuedOn}
          onChange={(event) => setValuedOn(event.target.value)}
          required
        />
      </div>
    </Dialog>
  );
}
