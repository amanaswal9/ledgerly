// Pieces shared by every calculator: the input state hook, the number box and
// the layout that puts inputs, results, formula and assumptions side by side.
import { useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { currencyInfo } from "@/lib/money";
import { TextField } from "@/components/ui/field";

// Formats a decimal amount with the currency's symbol and decimal places.
export type MoneyFormatter = (value: number) => string;

export interface CalculatorProps {
  money: MoneyFormatter;
}

// Builds a formatter for calculator results. The currency only decides the
// symbol and the number of decimals; no amounts are converted.
export function moneyFormatter(currency: string, locale: string | undefined): MoneyFormatter {
  const { symbol, minorUnits } = currencyInfo(currency);
  const format = new Intl.NumberFormat(locale, {
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
  });
  return (value) => `${value < 0 ? "−" : ""}${symbol}${format.format(Math.abs(value))}`;
}

// Formats a percentage with up to two decimals.
export function formatPercent(value: number): string {
  return `${Number(value.toFixed(2))}%`;
}

// Holds a calculator's inputs as text, so a half-typed "7." survives, and
// hands back the parsed numbers. `complete` is true once every box holds a
// number that is zero or more.
export function useInputs<K extends string>(initial: Record<K, number>) {
  const keys = Object.keys(initial) as K[];
  const [text, setText] = useState(
    () => Object.fromEntries(keys.map((key) => [key, String(initial[key])])) as Record<K, string>,
  );

  const values = Object.fromEntries(
    keys.map((key) => [key, text[key].trim() === "" ? NaN : Number(text[key])]),
  ) as Record<K, number>;
  const complete = keys.every((key) => Number.isFinite(values[key]) && values[key] >= 0);

  // Props that connect one number box to its entry in the state.
  const bind = (key: K) => ({
    value: text[key],
    onChange: (event: ChangeEvent<HTMLInputElement>) =>
      setText((current) => ({ ...current, [key]: event.target.value })),
  });

  return { values, complete, bind };
}

interface NumberFieldProps {
  label: string;
  hint?: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

export function NumberField(props: NumberFieldProps) {
  return <TextField type="number" inputMode="decimal" min={0} step="any" {...props} />;
}

export interface ResultLine {
  label: string;
  value: string;
  // Marks the headline figure.
  strong?: boolean;
}

interface CalculatorLayoutProps {
  title: string;
  // One sentence on what the calculator answers.
  summary: string;
  inputs: ReactNode;
  // Null while the inputs are incomplete.
  results: ResultLine[] | null;
  // The formula in plain notation.
  formula: string;
  assumptions: string[];
  // Extra output under the results, such as a schedule.
  children?: ReactNode;
}

export function CalculatorLayout({
  title,
  summary,
  inputs,
  results,
  formula,
  assumptions,
  children,
}: CalculatorLayoutProps) {
  return (
    <section aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-0.5 max-w-prose text-sm text-muted">{summary}</p>

      <div className="mt-5 grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-4 sm:grid-cols-2">{inputs}</div>

        <div>
          <h3 className="border-b border-ink pb-1.5 text-sm font-medium text-muted">Result</h3>
          {results ? (
            <dl aria-live="polite">
              {results.map((line) => (
                <div
                  key={line.label}
                  className="flex items-baseline justify-between gap-4 border-b border-rule py-2"
                >
                  <dt className="text-sm">{line.label}</dt>
                  <dd className={cn("figure", line.strong && "text-lg font-semibold")}>{line.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="border-b border-rule py-3 text-sm text-muted">
              Fill in every box with a number of zero or more to see the result.
            </p>
          )}
        </div>
      </div>

      {children}

      <div className="mt-8 grid gap-6 border-t border-rule pt-5 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Formula</h3>
          <p className="figure mt-1 whitespace-pre-wrap text-sm text-muted">{formula}</p>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Assumptions</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-muted">
            {assumptions.map((assumption) => (
              <li key={assumption}>{assumption}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
