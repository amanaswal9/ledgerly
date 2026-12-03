import { useState } from "react";
import { investments as investmentsApi } from "@/lib/api";
import type { Holding } from "@/lib/api";
import { today } from "@/lib/dates";
import { currencyInfo } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DateField, MoneyField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { isPositiveDecimal } from "./asset-kinds";

interface TradeFormProps {
  asset: Holding;
  onClose: () => void;
  onSaved: () => void;
}

// Records one purchase or sale of an asset.
export function TradeForm({ asset, onClose, onSaved }: TradeFormProps) {
  const toast = useToast();
  const { symbol } = currencyInfo(asset.currency);

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [fees, setFees] = useState<number | null>(0);
  const [tradedOn, setTradedOn] = useState(today());
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const quantityError = quantity !== "" && !isPositiveDecimal(quantity);
  const priceError = unitPrice !== "" && !isPositiveDecimal(unitPrice);
  const valid =
    isPositiveDecimal(quantity) && isPositiveDecimal(unitPrice) && fees !== null && tradedOn !== "";

  const save = async () => {
    if (!valid || fees === null) {
      return;
    }
    setBusy(true);
    try {
      await investmentsApi.saveTrade({
        assetId: asset.id,
        side,
        quantity: quantity.trim(),
        unitPrice: unitPrice.trim(),
        fees,
        tradedOn,
        notes: notes || null,
      });
      toast.success(side === "buy" ? "Purchase recorded" : "Sale recorded");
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
      title={`Record a trade in ${asset.name}`}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            {side === "buy" ? "Record purchase" : "Record sale"}
          </Button>
        </>
      }
    >
      <fieldset className="flex gap-5 text-sm">
        <legend className="sr-only">Trade type</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="side" checked={side === "buy"} onChange={() => setSide("buy")} />
          Purchase
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="side" checked={side === "sell"} onChange={() => setSide("sell")} />
          Sale
        </label>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Quantity"
          inputMode="decimal"
          autoComplete="off"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          error={quantityError ? "Enter a number greater than zero." : null}
          hint={side === "sell" ? `You hold ${asset.quantity}.` : "Fractions are fine, such as 0.015."}
          required
          autoFocus
        />
        <TextField
          label={`Price per unit (${symbol})`}
          inputMode="decimal"
          autoComplete="off"
          value={unitPrice}
          onChange={(event) => setUnitPrice(event.target.value)}
          error={priceError ? "Enter a number greater than zero." : null}
          required
        />
        <MoneyField
          label="Fees and charges"
          value={fees}
          currency={asset.currency}
          onChange={setFees}
          hint="Brokerage, taxes and other costs of this trade."
        />
        <DateField
          label="Trade date"
          value={tradedOn}
          onChange={(event) => setTradedOn(event.target.value)}
          required
        />
      </div>
      <TextField
        label="Notes (optional)"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
    </Dialog>
  );
}
