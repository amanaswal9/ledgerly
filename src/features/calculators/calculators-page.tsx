// The calculator centre. Pick a calculator from the list; it shows its
// inputs, the result, the formula it used and what it assumes.
import { useMemo, useState } from "react";
import type { ComponentType } from "react";
import { cn } from "@/lib/cn";
import { usePreferences } from "@/app/preferences";
import { CurrencyField, SelectField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/feedback";
import { moneyFormatter } from "./calculator-parts";
import type { CalculatorProps } from "./calculator-parts";
import {
  CompoundInterestCalculator,
  InflationCalculator,
  SavingsCalculator,
  SimpleInterestCalculator,
  SipCalculator,
} from "./growth-calculators";
import { IndiaSalaryCalculator } from "./india-salary-calculator";
import { IndiaTaxCalculator } from "./india-tax-calculator";
import { AmortisationCalculator, EmiCalculator } from "./loan-calculators";
import {
  BudgetAllocationCalculator,
  EmergencyFundCalculator,
  PercentageCalculator,
  RetirementCalculator,
  SalaryCalculator,
} from "./planning-calculators";

interface CalculatorEntry {
  id: string;
  label: string;
  group: "Investing and saving" | "Loans" | "Planning" | "Regional";
  component: ComponentType<CalculatorProps>;
}

const calculators: CalculatorEntry[] = [
  { id: "sip", label: "SIP", group: "Investing and saving", component: SipCalculator },
  { id: "compound", label: "Compound interest", group: "Investing and saving", component: CompoundInterestCalculator },
  { id: "simple", label: "Simple interest", group: "Investing and saving", component: SimpleInterestCalculator },
  { id: "savings", label: "Savings", group: "Investing and saving", component: SavingsCalculator },
  { id: "inflation", label: "Inflation", group: "Investing and saving", component: InflationCalculator },
  { id: "emi", label: "Loan EMI", group: "Loans", component: EmiCalculator },
  { id: "amortisation", label: "Loan amortisation", group: "Loans", component: AmortisationCalculator },
  { id: "emergency", label: "Emergency fund", group: "Planning", component: EmergencyFundCalculator },
  { id: "retirement", label: "Retirement", group: "Planning", component: RetirementCalculator },
  { id: "salary", label: "Salary", group: "Planning", component: SalaryCalculator },
  { id: "allocation", label: "Budget allocation", group: "Planning", component: BudgetAllocationCalculator },
  { id: "percentage", label: "Percentage", group: "Planning", component: PercentageCalculator },
  { id: "india-tax", label: "India: income tax", group: "Regional", component: IndiaTaxCalculator },
  { id: "india-salary", label: "India: salary structure", group: "Regional", component: IndiaSalaryCalculator },
];

const groups = [...new Set(calculators.map((entry) => entry.group))];

export function CalculatorsPage() {
  const { defaultCurrency, locale } = usePreferences();
  const [currency, setCurrency] = useState(defaultCurrency);
  const [activeId, setActiveId] = useState(calculators[0].id);

  const money = useMemo(() => moneyFormatter(currency, locale), [currency, locale]);
  const active = calculators.find((entry) => entry.id === activeId) ?? calculators[0];
  const Active = active.component;

  return (
    <>
      <PageHeader
        title="Financial Calculators"
        description="Work things out before you commit. Nothing typed here is saved or added to your records."
      />

      <div className="grid gap-8 md:grid-cols-[13rem_1fr]">
        <div className="flex flex-col gap-4">
          {/* A dropdown on phones, where a long list would push the calculator off screen. */}
          <SelectField
            label="Calculator"
            className="md:hidden"
            value={activeId}
            onChange={(event) => setActiveId(event.target.value)}
          >
            {groups.map((group) => (
              <optgroup key={group} label={group}>
                {calculators
                  .filter((entry) => entry.group === group)
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </SelectField>

          <nav aria-label="Calculators" className="hidden flex-col gap-4 md:flex">
            {groups.map((group) => (
              <div key={group}>
                <p className="px-2.5 text-[0.78rem] font-medium text-muted">{group}</p>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {calculators
                    .filter((entry) => entry.group === group)
                    .map((entry) => (
                      <li key={entry.id}>
                        <button
                          type="button"
                          aria-current={entry.id === activeId ? "page" : undefined}
                          onClick={() => setActiveId(entry.id)}
                          className={cn(
                            "w-full rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                            entry.id === activeId
                              ? "bg-accent-soft font-medium text-ink"
                              : "text-muted hover:bg-sunken hover:text-ink",
                          )}
                        >
                          {entry.label}
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </nav>

          <CurrencyField
            label="Show amounts in"
            value={currency}
            onChange={setCurrency}
            hint="Only changes the symbol and decimals. Nothing is converted."
          />
        </div>

        {/* The key resets a calculator's inputs when another one is chosen. */}
        <Active key={active.id} money={money} />
      </div>
    </>
  );
}
