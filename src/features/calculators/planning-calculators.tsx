// Planning calculators: safety net, retirement, salary, budget split, percentages.
import { useState } from "react";
import {
  budgetAllocation,
  emergencyFund,
  fiftyThirtyTwenty,
  percentChange,
  percentOf,
  retirementPlan,
  salaryNet,
  whatPercent,
} from "@/lib/calculators";
import { SelectField } from "@/components/ui/field";
import { CalculatorLayout, formatPercent, NumberField, useInputs } from "./calculator-parts";
import type { CalculatorProps } from "./calculator-parts";

export function EmergencyFundCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ expenses: 40000, months: 6, existing: 100000 });
  const result = complete ? emergencyFund(values.expenses, values.months, values.existing) : null;

  return (
    <CalculatorLayout
      title="Emergency fund calculator"
      summary="How much to keep aside so a lost income or a large bill does not become a debt."
      inputs={
        <>
          <NumberField label="Essential monthly expenses" {...bind("expenses")} />
          <NumberField label="Months of cover wanted" hint="Three to six is a common range." {...bind("months")} />
          <NumberField label="Already set aside" {...bind("existing")} />
        </>
      }
      results={
        result && [
          { label: "Target fund", value: money(result.target), strong: true },
          { label: "Still to save", value: money(result.shortfall) },
          { label: "Months covered today", value: String(Number(result.monthsCovered.toFixed(1))) },
        ]
      }
      formula={"Target = monthly expenses x months of cover\nStill to save = target - already set aside"}
      assumptions={[
        "Count only costs you could not avoid: rent, food, bills, loan payments, insurance.",
        "The fund is held where it can be reached quickly, so no growth is assumed.",
      ]}
    />
  );
}

export function RetirementCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({
    currentAge: 30,
    retirementAge: 60,
    lifeExpectancy: 85,
    expenses: 50000,
    inflation: 6,
    returnBefore: 10,
    returnAfter: 7,
    existing: 0,
  });
  const agesInOrder =
    values.currentAge <= values.retirementAge && values.retirementAge < values.lifeExpectancy;
  const result =
    complete && agesInOrder
      ? retirementPlan({
          currentAge: values.currentAge,
          retirementAge: values.retirementAge,
          lifeExpectancy: values.lifeExpectancy,
          monthlyExpensesToday: values.expenses,
          inflationPercent: values.inflation,
          returnBeforePercent: values.returnBefore,
          returnAfterPercent: values.returnAfter,
          existingSavings: values.existing,
        })
      : null;

  return (
    <CalculatorLayout
      title="Retirement calculator"
      summary="The pot needed on the day you stop working, and the monthly saving that gets you there."
      inputs={
        <>
          <NumberField label="Current age" {...bind("currentAge")} />
          <NumberField label="Retirement age" {...bind("retirementAge")} />
          <NumberField
            label="Plan until age"
            hint="Must be later than the retirement age."
            {...bind("lifeExpectancy")}
          />
          <NumberField label="Monthly expenses today" {...bind("expenses")} />
          <NumberField label="Inflation (% a year)" {...bind("inflation")} />
          <NumberField label="Return before retirement (% a year)" {...bind("returnBefore")} />
          <NumberField label="Return in retirement (% a year)" {...bind("returnAfter")} />
          <NumberField label="Retirement savings so far" {...bind("existing")} />
        </>
      }
      results={
        result && [
          { label: "Pot needed at retirement", value: money(result.corpus), strong: true },
          { label: "Monthly saving needed from now", value: money(result.monthlySaving), strong: true },
          { label: "Yearly expenses in the first retired year", value: money(result.annualExpensesAtRetirement) },
          { label: "Existing savings grown to retirement", value: money(result.existingAtRetirement) },
          { label: "Gap to fill", value: money(result.gap) },
        ]
      }
      formula={
        "E = monthly expenses x 12 x (1 + inflation)^(years to retirement)\n" +
        "g = (1 + return in retirement) / (1 + inflation) - 1\n" +
        "Pot = E x (1 - (1 + g)^-N) / g x (1 + g), N = years in retirement\n" +
        "Gap = Pot - savings x (1 + return before)^(years to retirement)\n" +
        "Monthly saving = Gap x r / ((1 + r)^n - 1), r = return before / 12"
      }
      assumptions={[
        "Expenses rise with inflation every year, before and during retirement.",
        "A year of expenses is withdrawn at the start of each retired year.",
        "The pot is fully spent at the age you plan until. Nothing is left over.",
        "Returns and inflation are steady. Pensions, rent and other income are not counted.",
        "Taxes on returns and withdrawals are not deducted.",
      ]}
    />
  );
}

export function SalaryCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({
    gross: 1200000,
    tax: 10,
    retirement: 12,
    other: 0,
    fixed: 2400,
  });
  const result = complete
    ? salaryNet(values.gross, [values.tax, values.retirement, values.other], values.fixed)
    : null;

  return (
    <CalculatorLayout
      title="Salary calculator"
      summary="Take-home pay after the deductions you enter. It works for any country because no tax rules are built in."
      inputs={
        <>
          <NumberField label="Gross salary a year" {...bind("gross")} />
          <NumberField label="Income tax (% of gross)" hint="Your average rate, not the top slab." {...bind("tax")} />
          <NumberField label="Retirement contribution (% of gross)" {...bind("retirement")} />
          <NumberField label="Other deductions (% of gross)" {...bind("other")} />
          <NumberField label="Fixed deductions a year" hint="Flat amounts such as professional tax." {...bind("fixed")} />
        </>
      }
      results={
        result && [
          { label: "Take-home pay a month", value: money(result.netMonthly), strong: true },
          { label: "Take-home pay a year", value: money(result.netAnnual) },
          { label: "Total deductions a year", value: money(result.totalDeductions) },
        ]
      }
      formula={
        "Deductions = gross x (tax % + retirement % + other %) / 100 + fixed deductions\n" +
        "Net = gross - deductions, monthly = net / 12"
      }
      assumptions={[
        "Every percentage is applied to the full gross salary.",
        "The year is paid in twelve equal months, with no bonus or arrears.",
        "For slab-based Indian income tax, use the India calculator instead.",
      ]}
    />
  );
}

export function BudgetAllocationCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ income: 80000, needs: 50, wants: 30, savings: 20 });
  const shares = [
    { label: fiftyThirtyTwenty[0].label, percent: values.needs },
    { label: fiftyThirtyTwenty[1].label, percent: values.wants },
    { label: fiftyThirtyTwenty[2].label, percent: values.savings },
  ];
  const result = complete ? budgetAllocation(values.income, shares) : null;
  const total = values.needs + values.wants + values.savings;

  return (
    <CalculatorLayout
      title="Budget allocation calculator"
      summary="Splits monthly income into needs, wants and savings. It starts at 50/30/20; change the shares to suit you."
      inputs={
        <>
          <NumberField label="Monthly income after tax" {...bind("income")} />
          <NumberField label="Needs (%)" {...bind("needs")} />
          <NumberField label="Wants (%)" {...bind("wants")} />
          <NumberField
            label="Savings and debt repayment (%)"
            hint={
              complete && !result ? `The three shares add up to ${Number(total.toFixed(2))}. They must add up to 100.` : undefined
            }
            {...bind("savings")}
          />
        </>
      }
      results={
        result &&
        result.map((share) => ({
          label: `${share.label} (${formatPercent(share.percent)})`,
          value: money(share.amount),
        }))
      }
      formula={"Amount for a share = income x share % / 100\nThe shares must total 100%"}
      assumptions={[
        "Needs are costs you cannot skip. Wants are everything you could cut.",
        "50/30/20 is a rule of thumb, not a target everyone can meet.",
      ]}
    />
  );
}

type PercentageQuestion = "of" | "what" | "change";

const percentageQuestions: Record<PercentageQuestion, { label: string; first: string; second: string }> = {
  of: { label: "What is X% of Y?", first: "Percentage (X)", second: "Value (Y)" },
  what: { label: "X is what percent of Y?", first: "Part (X)", second: "Whole (Y)" },
  change: { label: "Percentage change from X to Y", first: "From (X)", second: "To (Y)" },
};

// Works on plain numbers, so it has no use for the currency picker.
export function PercentageCalculator() {
  const [question, setQuestion] = useState<PercentageQuestion>("of");
  const { values, complete, bind } = useInputs({ first: 18, second: 2500 });
  const labels = percentageQuestions[question];

  let answer: string | null = null;
  if (complete) {
    if (question === "of") {
      answer = String(Number(percentOf(values.first, values.second).toFixed(4)));
    } else {
      const percent =
        question === "what"
          ? whatPercent(values.first, values.second)
          : percentChange(values.first, values.second);
      answer = percent === null ? "Not defined when dividing by zero" : formatPercent(percent);
    }
  }

  return (
    <CalculatorLayout
      title="Percentage calculator"
      summary="Three everyday percentage questions. It works on plain numbers, so no currency is involved."
      inputs={
        <>
          <SelectField
            label="Question"
            className="sm:col-span-2"
            value={question}
            onChange={(event) => setQuestion(event.target.value as PercentageQuestion)}
          >
            {Object.entries(percentageQuestions).map(([value, option]) => (
              <option key={value} value={value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <NumberField label={labels.first} {...bind("first")} />
          <NumberField label={labels.second} {...bind("second")} />
        </>
      }
      results={answer === null ? null : [{ label: labels.label, value: answer, strong: true }]}
      formula={
        "X% of Y = Y x X / 100\n" +
        "X as a percent of Y = X / Y x 100\n" +
        "Change from X to Y = (Y - X) / X x 100"
      }
      assumptions={["Results are shown to at most four decimal places."]}
    />
  );
}
