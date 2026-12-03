// The India salary structure calculator: from a cost-to-company figure to
// the parts of a payslip and an estimate of in-hand pay. Amounts are always
// in rupees, whatever currency the other calculators are set to.
import { useState } from "react";
import { formatDate } from "@/lib/dates";
import { usePreferences } from "@/app/preferences";
import { SelectField } from "@/components/ui/field";
import { CalculatorLayout, moneyFormatter, NumberField, useInputs } from "./calculator-parts";
import {
  GRATUITY_RATE_PERCENT,
  PF_MONTHLY_WAGE_CEILING,
  PF_RATE_PERCENT,
  salaryStructure,
} from "./india-salary";
import { indiaTaxRules } from "./india-tax-rules";
import type { RegimeKey } from "./india-tax-rules";

export function IndiaSalaryCalculator() {
  const { locale } = usePreferences();
  // Rupee amounts read best with lakh and crore grouping.
  const rupees = moneyFormatter("INR", locale ?? "en-IN");

  const [version, setVersion] = useState(indiaTaxRules[0].version);
  const [regime, setRegime] = useState<RegimeKey>("new");
  const [pfCapped, setPfCapped] = useState(true);
  const [gratuityInCtc, setGratuityInCtc] = useState(true);
  const { values, complete, bind } = useInputs({
    ctc: 1200000,
    basicPercent: 40,
    hraPercent: 50,
    professionalTax: 2400,
  });

  const rules = indiaTaxRules.find((entry) => entry.version === version) ?? indiaTaxRules[0];
  const structure = complete
    ? salaryStructure(
        {
          annualCtc: values.ctc,
          basicPercent: values.basicPercent,
          hraPercent: values.hraPercent,
          pfCapped,
          professionalTax: values.professionalTax,
          gratuityInCtc,
          regime,
        },
        rules,
      )
    : null;

  // Basic and HRA together cannot be more than the gross salary.
  const fits = structure !== null && structure.specialAllowance >= 0;

  const breakdown = structure && [
    { label: "Basic salary", amount: structure.basic },
    { label: "House rent allowance", amount: structure.hra },
    { label: "Special allowance", amount: structure.specialAllowance },
    { label: "Gross salary", amount: structure.grossSalary, total: true },
    { label: "Employee provident fund", amount: -structure.employeePf },
    { label: "Professional tax", amount: -structure.professionalTax },
    { label: "Estimated income tax", amount: -structure.incomeTax },
    { label: "In-hand pay", amount: structure.inHand, total: true },
  ];

  return (
    <CalculatorLayout
      title="India: salary structure"
      summary="Splits a yearly cost-to-company figure into the usual parts of an Indian payslip and estimates what reaches your account."
      inputs={
        <>
          <NumberField label="Cost to company a year (₹)" {...bind("ctc")} />
          <NumberField label="Basic salary (% of CTC)" {...bind("basicPercent")} />
          <NumberField label="HRA (% of basic salary)" {...bind("hraPercent")} />
          <NumberField label="Professional tax a year (₹)" {...bind("professionalTax")} />
          <SelectField
            label="Financial year"
            value={version}
            onChange={(event) => setVersion(event.target.value)}
          >
            {indiaTaxRules.map((entry) => (
              <option key={entry.version} value={entry.version}>
                FY {entry.financialYear}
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
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={pfCapped}
              onChange={(event) => setPfCapped(event.target.checked)}
            />
            Provident fund is worked out on the {rupees(PF_MONTHLY_WAGE_CEILING)} monthly wage
            ceiling, not on the full basic salary
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={gratuityInCtc}
              onChange={(event) => setGratuityInCtc(event.target.checked)}
            />
            Gratuity ({GRATUITY_RATE_PERCENT}% of basic) is counted as part of CTC
          </label>
        </>
      }
      results={
        structure && fits
          ? [
              { label: "In-hand pay a month", value: rupees(structure.inHand / 12), strong: true },
              { label: "In-hand pay a year", value: rupees(structure.inHand), strong: true },
              { label: "Gross salary a year", value: rupees(structure.grossSalary) },
              { label: "Employer provident fund a year", value: rupees(structure.employerPf) },
              { label: "Gratuity set aside a year", value: rupees(structure.gratuity) },
            ]
          : null
      }
      formula={
        "Basic = CTC x basic %\n" +
        "HRA = basic x HRA %\n" +
        `Provident fund, each side = ${PF_RATE_PERCENT}% of basic, or of the wage ceiling when capped\n` +
        `Gratuity = ${GRATUITY_RATE_PERCENT}% of basic\n` +
        "Gross salary = CTC - employer provident fund - gratuity\n" +
        "Special allowance = gross salary - basic - HRA\n" +
        "In-hand pay = gross salary - employee provident fund - professional tax - income tax"
      }
      assumptions={[
        `Income tax uses rule set ${rules.version} for FY ${rules.financialYear}, recorded on ${formatDate(rules.recordedOn, locale)}. A later Union Budget may have changed it.`,
        "The exemption for house rent allowance is not modelled, so tax under the old regime can be overstated if you pay rent.",
        "Under the old regime only the employee's provident fund (up to ₹1,50,000 under section 80C) and professional tax are deducted. Other deductions, such as 80D or home loan interest, are left out. The new regime allows none of these.",
        "Surcharge on high incomes and marginal relief are not modelled.",
        "Bonuses, variable pay, insurance premiums, meal cards and other employer benefits are not included. Real offers are structured in many ways.",
        "Monthly figures are the yearly ones divided by twelve. Actual payslips vary month to month as tax is adjusted.",
        "This is an estimate for planning. It is not tax advice.",
      ]}
    >
      {structure && !fits && (
        <p role="alert" className="mt-6 max-w-prose text-sm text-negative">
          Basic salary and house rent allowance add up to more than the gross salary. Lower one of
          the two percentages.
        </p>
      )}

      {breakdown && fits && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold">Breakdown</h3>
          <table className="ledger mt-1 max-w-xl">
            <thead>
              <tr>
                <th>Part</th>
                <th className="figure">A year</th>
                <th className="figure">A month</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.map((line) => (
                <tr key={line.label} className={line.total ? "font-semibold" : undefined}>
                  <td>{line.label}</td>
                  <td className="figure">{rupees(line.amount)}</td>
                  <td className="figure">{rupees(line.amount / 12)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 max-w-prose text-sm text-muted">
            Employer provident fund and gratuity are part of CTC but are not paid out with the
            salary, which is why gross salary is lower than CTC.
          </p>
        </div>
      )}
    </CalculatorLayout>
  );
}
