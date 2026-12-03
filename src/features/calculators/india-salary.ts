// Breaks an Indian cost-to-company figure into its usual parts and estimates
// in-hand pay. All amounts are yearly rupees.
//
// The structure follows the common private-sector pattern: a basic salary, a
// house rent allowance tied to it, provident fund on both sides, gratuity set
// aside by the employer, and a special allowance that absorbs the remainder.
// Real offers differ, so every percentage is an input.
import { estimateIndiaTax } from "./india-tax-rules";
import type { RegimeKey, TaxRuleSet } from "./india-tax-rules";

// Provident fund contribution rate, for employer and employee alike.
export const PF_RATE_PERCENT = 12;

// The statutory monthly wage ceiling for provident fund. Employers may limit
// contributions to 12% of this instead of 12% of the full basic salary.
export const PF_MONTHLY_WAGE_CEILING = 15000;

// Gratuity accrues at 15 days of basic pay for each year of 26 working days,
// which is 15 / 26 / 12 of yearly basic: about 4.81%.
export const GRATUITY_RATE_PERCENT = 4.81;

// Most that section 80C lets the old regime deduct for provident fund.
export const SECTION_80C_LIMIT = 150000;

export interface SalaryStructureInput {
  annualCtc: number;
  // Basic salary as a percentage of CTC.
  basicPercent: number;
  // House rent allowance as a percentage of basic.
  hraPercent: number;
  // True when provident fund is worked out on the wage ceiling, not on basic.
  pfCapped: boolean;
  professionalTax: number;
  // True when the employer counts gratuity as part of CTC.
  gratuityInCtc: boolean;
  regime: RegimeKey;
}

export interface SalaryStructure {
  basic: number;
  hra: number;
  // What is left of gross salary after basic and HRA. Negative when the two
  // percentages ask for more than the gross salary holds.
  specialAllowance: number;
  employerPf: number;
  gratuity: number;
  // CTC minus the employer's provident fund and gratuity: the pay before
  // the employee's own deductions.
  grossSalary: number;
  employeePf: number;
  professionalTax: number;
  incomeTax: number;
  inHand: number;
}

// Works out the structure.
//
//   basic             = CTC x basic %
//   HRA               = basic x HRA %
//   PF wage           = basic, or 15,000 x 12 when capped and basic is higher
//   employer PF       = employee PF = 12% of PF wage
//   gratuity          = 4.81% of basic, when it is part of CTC
//   gross salary      = CTC - employer PF - gratuity
//   special allowance = gross salary - basic - HRA
//   in-hand pay       = gross salary - employee PF - professional tax - income tax
//
// Income tax comes from the dated rule set. Under the old regime the
// employee's provident fund (up to the 80C limit) and professional tax are
// deducted before tax; the new regime allows neither.
export function salaryStructure(input: SalaryStructureInput, rules: TaxRuleSet): SalaryStructure {
  const basic = (input.annualCtc * input.basicPercent) / 100;
  const hra = (basic * input.hraPercent) / 100;

  const wageCeiling = PF_MONTHLY_WAGE_CEILING * 12;
  const pfWage = input.pfCapped ? Math.min(basic, wageCeiling) : basic;
  const employerPf = (pfWage * PF_RATE_PERCENT) / 100;
  const employeePf = employerPf;
  const gratuity = input.gratuityInCtc ? (basic * GRATUITY_RATE_PERCENT) / 100 : 0;

  const grossSalary = input.annualCtc - employerPf - gratuity;
  const specialAllowance = grossSalary - basic - hra;

  const deductions =
    input.regime === "old" ? Math.min(employeePf, SECTION_80C_LIMIT) + input.professionalTax : 0;
  const incomeTax = estimateIndiaTax(rules, input.regime, grossSalary, deductions).totalTax;

  return {
    basic,
    hra,
    specialAllowance,
    employerPf,
    gratuity,
    grossSalary,
    employeePf,
    professionalTax: input.professionalTax,
    incomeTax,
    inHand: grossSalary - employeePf - input.professionalTax - incomeTax,
  };
}
