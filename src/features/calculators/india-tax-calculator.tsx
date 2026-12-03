// The optional India section: a salary tax estimate from dated, versioned
// rules. Amounts here are always in rupees, whatever currency the other
// calculators are set to.
import { useState } from "react";
import { formatDate } from "@/lib/dates";
import { usePreferences } from "@/app/preferences";
import { SelectField } from "@/components/ui/field";
import { CalculatorLayout, moneyFormatter, NumberField, useInputs } from "./calculator-parts";
import { estimateIndiaTax, indiaTaxRules } from "./india-tax-rules";
import type { RegimeKey } from "./india-tax-rules";

export function IndiaTaxCalculator() {
  const { locale } = usePreferences();
  // Rupee amounts read best with lakh and crore grouping.
  const rupees = moneyFormatter("INR", locale ?? "en-IN");

  const [version, setVersion] = useState(indiaTaxRules[0].version);
  const [regime, setRegime] = useState<RegimeKey>("new");
  const { values, complete, bind } = useInputs({ gross: 1575000, deductions: 0 });

  const rules = indiaTaxRules.find((entry) => entry.version === version) ?? indiaTaxRules[0];
  const chosen = rules.regimes[regime];
  const estimate = complete ? estimateIndiaTax(rules, regime, values.gross, values.deductions) : null;

  return (
    <CalculatorLayout
      title="India: salary and income tax estimate"
      summary="An estimate of income tax and take-home pay for a salaried resident individual in India."
      inputs={
        <>
          <SelectField
            label="Financial year"
            value={version}
            onChange={(event) => setVersion(event.target.value)}
          >
            {indiaTaxRules.map((entry) => (
              <option key={entry.version} value={entry.version}>
                FY {entry.financialYear} (AY {entry.assessmentYear})
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Tax regime"
            value={regime}
            onChange={(event) => setRegime(event.target.value as RegimeKey)}
          >
            <option value="new">{rules.regimes.new.label}</option>
            <option value="old">{rules.regimes.old.label}</option>
          </SelectField>
          <NumberField label="Gross salary a year (₹)" {...bind("gross")} />
          <NumberField
            label="Other deductions a year (₹)"
            hint="Such as 80C or 80D under the old regime. Leave at 0 if unsure."
            {...bind("deductions")}
          />
        </>
      }
      results={
        estimate && [
          { label: "Estimated tax for the year", value: rupees(estimate.totalTax), strong: true },
          { label: "Take-home pay a month", value: rupees(estimate.netMonthly), strong: true },
          { label: "Taxable income", value: rupees(estimate.taxableIncome) },
          { label: "Tax from slabs", value: rupees(estimate.slabTax) },
          { label: "Rebate under section 87A", value: rupees(estimate.rebate) },
          { label: `Health and education cess (${rules.cessPercent}%)`, value: rupees(estimate.cess) },
        ]
      }
      formula={
        "Taxable income = salary - standard deduction - other deductions\n" +
        "Slab tax = sum over slabs of (income inside the slab x slab rate)\n" +
        "Rebate = slab tax, up to the cap, when taxable income is within the limit\n" +
        "Total tax = (slab tax - rebate) x (1 + cess %)"
      }
      assumptions={[
        `Rule set ${rules.version} for FY ${rules.financialYear}, recorded on ${formatDate(rules.recordedOn, locale)}.`,
        "A later Union Budget may have changed these rules. Check the year before relying on the figure.",
        "Surcharge on high incomes and marginal relief are not modelled, so the estimate runs low above ₹50 lakh and can run high just above the rebate limit.",
        "Provident fund, professional tax and employer benefits are not deducted from take-home pay.",
        "This is an estimate for planning. It is not tax advice.",
      ]}
    >
      <div className="mt-6">
        <h3 className="text-sm font-semibold">
          Slabs used: {chosen.label}, FY {rules.financialYear}
        </h3>
        <table className="ledger mt-1 max-w-md">
          <thead>
            <tr>
              <th>Taxable income</th>
              <th className="figure">Rate</th>
            </tr>
          </thead>
          <tbody>
            {chosen.slabs.map((slab, index) => {
              const from = index === 0 ? 0 : (chosen.slabs[index - 1].upTo ?? 0);
              return (
                <tr key={from}>
                  <td className="figure">
                    {slab.upTo === null
                      ? `Above ${rupees(from)}`
                      : `${rupees(from)} to ${rupees(slab.upTo)}`}
                  </td>
                  <td className="figure">{slab.ratePercent}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 max-w-prose text-sm text-muted">
          Standard deduction {rupees(chosen.standardDeduction)}. Rebate of up to{" "}
          {rupees(chosen.maxRebate)} when taxable income is at most {rupees(chosen.rebateIncomeLimit)}.
        </p>
      </div>
    </CalculatorLayout>
  );
}
