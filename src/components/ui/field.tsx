import { useId, useState } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { currencies, currencyInfo, decimalSeparator, parseMoney, toInputValue } from "@/lib/money";

const control =
  "h-10 w-full rounded-lg border border-rule bg-surface px-3 text-sm text-ink " +
  "placeholder:text-muted disabled:opacity-60";

interface FieldProps {
  label: string;
  // Extra guidance shown under the control. May hold a link.
  hint?: ReactNode;
  // A validation message. Replaces the hint and marks the field invalid.
  error?: string | null;
  className?: string;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
}

// A label, a control and its hint or error, wired together for screen readers.
export function Field({ label, hint, error, className, children }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  const noteId = note ? `${id}-note` : undefined;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[0.8rem] font-medium text-ink">
        {label}
      </label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": noteId })}
      {note && (
        <p id={noteId} className={cn("text-[0.78rem]", error ? "text-negative" : "text-muted")}>
          {note}
        </p>
      )}
    </div>
  );
}

type TextFieldProps = Omit<FieldProps, "children"> & InputHTMLAttributes<HTMLInputElement>;

export function TextField({ label, hint, error, className, ...input }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(a11y) => <input className={control} {...a11y} {...input} />}
    </Field>
  );
}

// A native date input. The value is a `YYYY-MM-DD` string.
export function DateField(props: TextFieldProps) {
  return <TextField type="date" {...props} />;
}

type SelectFieldProps = Omit<FieldProps, "children"> & SelectHTMLAttributes<HTMLSelectElement>;

export function SelectField({ label, hint, error, className, children, ...select }: SelectFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(a11y) => (
        <select className={control} {...a11y} {...select}>
          {children}
        </select>
      )}
    </Field>
  );
}

type TextAreaFieldProps = Omit<FieldProps, "children"> & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function TextAreaField({ label, hint, error, className, ...textarea }: TextAreaFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(a11y) => (
        <textarea className={cn(control, "h-auto min-h-18 py-2")} rows={3} {...a11y} {...textarea} />
      )}
    </Field>
  );
}

interface CurrencyFieldProps extends Omit<SelectFieldProps, "children" | "onChange" | "value"> {
  value: string;
  onChange: (code: string) => void;
}

// A picker over the bundled ISO 4217 catalogue.
export function CurrencyField({ value, onChange, ...rest }: CurrencyFieldProps) {
  return (
    <SelectField value={value} onChange={(event) => onChange(event.target.value)} {...rest}>
      {currencies.map((currency) => (
        <option key={currency.code} value={currency.code}>
          {currency.code} {currency.name}
        </option>
      ))}
    </SelectField>
  );
}

interface MoneyFieldProps extends Omit<FieldProps, "children"> {
  // Amount in minor units, or null while the box is empty or invalid.
  value: number | null;
  currency: string;
  onChange: (minor: number | null) => void;
  // Allow a leading minus, for opening balances on credit cards.
  allowNegative?: boolean;
  required?: boolean;
  autoFocus?: boolean;
}

// An amount box. People type ordinary decimals; the parent receives minor
// units. The text is kept locally so a half-typed "12." is not wiped out.
export function MoneyField({
  value,
  currency,
  onChange,
  allowNegative = false,
  required,
  autoFocus,
  error,
  hint,
  ...field
}: MoneyFieldProps) {
  // The decimal mark people type follows the number format in Settings.
  const decimal = decimalSeparator();
  const [text, setText] = useState(() => (value === null ? "" : toInputValue(value, currency, decimal)));
  const { symbol, minorUnits } = currencyInfo(currency);

  const parsed = text.trim() === "" ? null : parseMoney(text, currency, decimal);
  const malformed = text.trim() !== "" && (parsed === null || (!allowNegative && parsed < 0));
  const decimalsHint =
    minorUnits === 0 ? `${currency} has no decimal places.` : `Up to ${minorUnits} decimal places.`;

  return (
    <Field {...field} hint={hint} error={malformed ? `Enter a valid amount. ${decimalsHint}` : error}>
      {(a11y) => (
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted">
            {symbol}
          </span>
          <input
            className={cn(control, "figure text-right")}
            style={{ paddingLeft: `${symbol.length * 0.6 + 1.2}rem` }}
            inputMode="decimal"
            autoComplete="off"
            required={required}
            autoFocus={autoFocus}
            value={text}
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              const amount = next.trim() === "" ? null : parseMoney(next, currency, decimal);
              onChange(amount !== null && (allowNegative || amount >= 0) ? amount : null);
            }}
            {...a11y}
          />
        </div>
      )}
    </Field>
  );
}
