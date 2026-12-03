// Indian income tax rules for salaried individuals, kept as dated data.
//
// Tax law changes with most Union Budgets. Each entry below records the year
// it applies to and when it was written down, and the screen shows both, so
// an old rule set is never passed off as current. To support a new year, add
// another entry; do not edit an existing one.
//
// Deliberately left out: surcharge on high incomes, marginal relief, special
// rates for capital gains, and every deduction other than the standard one.

export interface TaxSlab {
  // Upper edge of the slab in rupees. Null for the last, open-ended slab.
  upTo: number | null;
  ratePercent: number;
}

export interface TaxRegime {
  label: string;
  standardDeduction: number;
  slabs: TaxSlab[];
  // Section 87A: tax is waived, up to `maxRebate`, at or below this income.
  rebateIncomeLimit: number;
  maxRebate: number;
}

export interface TaxRuleSet {
  // Identifier shown on screen, so users can tell which rules ran.
  version: string;
  financialYear: string;
  assessmentYear: string;
  // The date these figures were recorded in the app.
  recordedOn: string;
  cessPercent: number;
  regimes: { new: TaxRegime; old: TaxRegime };
}

export type RegimeKey = keyof TaxRuleSet["regimes"];

export const indiaTaxRules: TaxRuleSet[] = [
  {
    version: "IN-2025-26.1",
    financialYear: "2025-26",
    assessmentYear: "2026-27",
    recordedOn: "2026-12-03",
    cessPercent: 4,
    regimes: {
      new: {
        label: "New regime",
        standardDeduction: 75000,
        slabs: [
          { upTo: 400000, ratePercent: 0 },
          { upTo: 800000, ratePercent: 5 },
          { upTo: 1200000, ratePercent: 10 },
          { upTo: 1600000, ratePercent: 15 },
          { upTo: 2000000, ratePercent: 20 },
          { upTo: 2400000, ratePercent: 25 },
          { upTo: null, ratePercent: 30 },
        ],
        rebateIncomeLimit: 1200000,
        maxRebate: 60000,
      },
      old: {
        label: "Old regime",
        standardDeduction: 50000,
        slabs: [
          { upTo: 250000, ratePercent: 0 },
          { upTo: 500000, ratePercent: 5 },
          { upTo: 1000000, ratePercent: 20 },
          { upTo: null, ratePercent: 30 },
        ],
        rebateIncomeLimit: 500000,
        maxRebate: 12500,
      },
    },
  },
];

export interface TaxEstimate {
  taxableIncome: number;
  // Tax from the slabs, before rebate and cess.
  slabTax: number;
  rebate: number;
  // Tax after the rebate, before cess.
  taxBeforeCess: number;
  cess: number;
  totalTax: number;
  netAnnual: number;
  netMonthly: number;
}

// Estimates income tax on a yearly salary.
//
// 1. Taxable income is salary minus the standard deduction and any other
//    deductions the user enters.
// 2. Each slab taxes only the part of the income that falls inside it.
// 3. The section 87A rebate cancels the tax, up to its cap, for incomes at or
//    below the limit.
// 4. Health and education cess is charged on what remains.
export function estimateIndiaTax(
  rules: TaxRuleSet,
  regimeKey: RegimeKey,
  grossSalary: number,
  otherDeductions = 0,
): TaxEstimate {
  const regime = rules.regimes[regimeKey];
  const taxableIncome = Math.max(0, grossSalary - regime.standardDeduction - otherDeductions);

  let slabTax = 0;
  let lowerEdge = 0;
  for (const slab of regime.slabs) {
    const upperEdge = slab.upTo ?? Infinity;
    const inSlab = Math.min(taxableIncome, upperEdge) - lowerEdge;
    if (inSlab <= 0) {
      break;
    }
    slabTax += (inSlab * slab.ratePercent) / 100;
    lowerEdge = upperEdge;
  }

  const rebate =
    taxableIncome <= regime.rebateIncomeLimit ? Math.min(slabTax, regime.maxRebate) : 0;
  const taxBeforeCess = slabTax - rebate;
  const cess = (taxBeforeCess * rules.cessPercent) / 100;
  const totalTax = taxBeforeCess + cess;
  const netAnnual = grossSalary - totalTax;

  return {
    taxableIncome,
    slabTax,
    rebate,
    taxBeforeCess,
    cess,
    totalTax,
    netAnnual,
    netMonthly: netAnnual / 12,
  };
}
