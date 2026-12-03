// Loan calculators: the monthly instalment and the full repayment schedule.
import { amortisationSchedule, loanEmi } from "@/lib/calculators";
import { CalculatorLayout, NumberField, useInputs } from "./calculator-parts";
import type { CalculatorProps } from "./calculator-parts";

// Longest schedule drawn on screen: fifty years of monthly payments.
const MAX_MONTHS = 600;

const loanAssumptions = [
  "The interest rate is fixed for the whole loan.",
  "Interest is charged monthly on the balance still owed.",
  "Processing fees, insurance and prepayments are not included.",
];

const emiFormula = "r = yearly rate / 12, n = months\nEMI = P x r x (1 + r)^n / ((1 + r)^n - 1)";

// True when the term is a whole number of months the schedule can handle.
function validTerm(months: number): boolean {
  return Number.isInteger(months) && months >= 1 && months <= MAX_MONTHS;
}

export function EmiCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ principal: 1000000, rate: 12, months: 12 });
  const result =
    complete && validTerm(values.months) ? loanEmi(values.principal, values.rate, values.months) : null;

  return (
    <CalculatorLayout
      title="Loan EMI calculator"
      summary="The fixed monthly payment on a loan, and what the borrowing costs in total."
      inputs={
        <>
          <NumberField label="Loan amount" {...bind("principal")} />
          <NumberField label="Interest rate (% a year)" {...bind("rate")} />
          <NumberField label="Term in months" hint={`A whole number up to ${MAX_MONTHS}.`} {...bind("months")} />
        </>
      }
      results={
        result && [
          { label: "Monthly instalment", value: money(result.payment), strong: true },
          { label: "Total interest", value: money(result.totalInterest) },
          { label: "Total repaid", value: money(result.totalPaid) },
        ]
      }
      formula={`${emiFormula}\nWith no interest, EMI = P / n`}
      assumptions={loanAssumptions}
    />
  );
}

export function AmortisationCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ principal: 500000, rate: 9, months: 24 });
  const rows =
    complete && validTerm(values.months)
      ? amortisationSchedule(values.principal, values.rate, values.months)
      : null;
  const totalInterest = rows?.reduce((sum, row) => sum + row.interest, 0) ?? 0;

  return (
    <CalculatorLayout
      title="Loan amortisation calculator"
      summary="How each payment splits between interest and principal, month by month."
      inputs={
        <>
          <NumberField label="Loan amount" {...bind("principal")} />
          <NumberField label="Interest rate (% a year)" {...bind("rate")} />
          <NumberField label="Term in months" hint={`A whole number up to ${MAX_MONTHS}.`} {...bind("months")} />
        </>
      }
      results={
        rows && [
          { label: "Monthly instalment", value: money(rows[0].payment), strong: true },
          { label: "Total interest", value: money(totalInterest) },
          { label: "Final payment", value: money(rows[rows.length - 1].payment) },
        ]
      }
      formula={
        `${emiFormula}\n` +
        "Each month: interest = balance x r, principal = EMI - interest,\n" +
        "new balance = balance - principal"
      }
      assumptions={[
        ...loanAssumptions,
        "Every figure is rounded to two decimals, as a lender would. The final payment absorbs the rounding so the balance ends at exactly zero.",
      ]}
    >
      {rows && (
        <div className="mt-6 max-h-96 overflow-auto border-b border-rule">
          <table className="ledger">
            <thead className="sticky top-0 bg-paper">
              <tr>
                <th>Month</th>
                <th className="figure">Payment</th>
                <th className="figure">Interest</th>
                <th className="figure">Principal</th>
                <th className="figure">Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.period}>
                  <td>{row.period}</td>
                  <td className="figure">{money(row.payment)}</td>
                  <td className="figure">{money(row.interest)}</td>
                  <td className="figure">{money(row.principal)}</td>
                  <td className="figure">{money(row.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </CalculatorLayout>
  );
}
