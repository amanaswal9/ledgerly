// The maths behind the calculator centre.
//
// Every function is pure: numbers in, numbers out, no rounding unless the
// comment says so. Amounts are ordinary decimals in whole currency units and
// rates are percentages, so 12 means 12% a year. The formulas are written out
// above each function because the screens show them to the user as well.

// Rounds to two decimal places, the way a bank statement would.
export function roundToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// `(1 + rate)` raised to `periods`.
function growth(rate: number, periods: number): number {
  return Math.pow(1 + rate, periods);
}

// Future value of one unit paid at the end of each period.
// `((1 + r)^n - 1) / r`, or simply `n` when there is no interest.
function annuityFactor(rate: number, periods: number): number {
  return rate === 0 ? periods : (growth(rate, periods) - 1) / rate;
}

export type PaymentTiming = "start" | "end";

export interface GrowthResult {
  // Total paid in.
  invested: number;
  // What it grows to.
  futureValue: number;
  // `futureValue - invested`.
  gain: number;
}

// Systematic investment plan.
//
// With monthly rate `r = annual / 12` and `n = years x 12` instalments `P`:
// paid at the end of each month, `FV = P x ((1 + r)^n - 1) / r`.
// Paid at the start of each month, every instalment earns one more month,
// so the result is multiplied by `(1 + r)`.
export function sipFutureValue(
  monthlyAmount: number,
  annualRatePercent: number,
  years: number,
  timing: PaymentTiming = "end",
): GrowthResult {
  const rate = annualRatePercent / 100 / 12;
  const months = Math.round(years * 12);
  const atEnd = monthlyAmount * annuityFactor(rate, months);
  const futureValue = timing === "start" ? atEnd * (1 + rate) : atEnd;
  const invested = monthlyAmount * months;
  return { invested, futureValue, gain: futureValue - invested };
}

// Compound interest.
//
// `A = P x (1 + r / m)^(m x t)` where `m` is how many times a year interest
// is added: 1 yearly, 4 quarterly, 12 monthly, 365 daily.
export function compoundInterest(
  principal: number,
  annualRatePercent: number,
  years: number,
  timesPerYear: number,
): GrowthResult {
  const rate = annualRatePercent / 100 / timesPerYear;
  const futureValue = principal * growth(rate, timesPerYear * years);
  return { invested: principal, futureValue, gain: futureValue - principal };
}

// Simple interest: `I = P x r x t`. Interest never earns interest.
export function simpleInterest(
  principal: number,
  annualRatePercent: number,
  years: number,
): GrowthResult {
  const gain = (principal * annualRatePercent * years) / 100;
  return { invested: principal, futureValue: principal + gain, gain };
}

export interface LoanResult {
  // The fixed monthly instalment.
  payment: number;
  totalPaid: number;
  totalInterest: number;
}

// Equated monthly instalment on a reducing balance.
//
// `EMI = P x r x (1 + r)^n / ((1 + r)^n - 1)` with monthly rate `r` and `n`
// monthly payments. An interest-free loan is just `P / n`.
export function loanEmi(principal: number, annualRatePercent: number, months: number): LoanResult {
  const rate = annualRatePercent / 100 / 12;
  const payment =
    rate === 0
      ? principal / months
      : (principal * rate * growth(rate, months)) / (growth(rate, months) - 1);
  const totalPaid = payment * months;
  return { payment, totalPaid, totalInterest: totalPaid - principal };
}

export interface AmortisationRow {
  // 1 for the first month.
  period: number;
  payment: number;
  interest: number;
  principal: number;
  // What is still owed after this payment.
  balance: number;
}

// Month-by-month breakdown of a loan.
//
// Each month's interest is the balance times the monthly rate, rounded to two
// decimals as a lender would. The rest of the instalment repays principal.
// The final payment is adjusted by the few cents of accumulated rounding so
// the balance finishes at exactly zero.
export function amortisationSchedule(
  principal: number,
  annualRatePercent: number,
  months: number,
): AmortisationRow[] {
  const rate = annualRatePercent / 100 / 12;
  const payment = roundToCents(loanEmi(principal, annualRatePercent, months).payment);
  const rows: AmortisationRow[] = [];
  let balance = roundToCents(principal);

  for (let period = 1; period <= months; period++) {
    const interest = roundToCents(balance * rate);
    const last = period === months;
    const principalPart = last ? balance : roundToCents(Math.min(payment - interest, balance));
    balance = roundToCents(balance - principalPart);
    rows.push({
      period,
      payment: roundToCents(principalPart + interest),
      interest,
      principal: principalPart,
      balance,
    });
  }
  return rows;
}

// Savings with a starting sum and a regular monthly deposit.
//
// Interest is added monthly at `r = annual / 12`. Deposits are made at the
// end of each month: `FV = L x (1 + r)^n + D x ((1 + r)^n - 1) / r`.
export function savingsFutureValue(
  lumpSum: number,
  monthlyDeposit: number,
  annualRatePercent: number,
  years: number,
): GrowthResult {
  const rate = annualRatePercent / 100 / 12;
  const months = Math.round(years * 12);
  const futureValue =
    lumpSum * growth(rate, months) + monthlyDeposit * annuityFactor(rate, months);
  const invested = lumpSum + monthlyDeposit * months;
  return { invested, futureValue, gain: futureValue - invested };
}

export interface InflationResult {
  // What something costing `amount` today will cost later.
  futureCost: number;
  // What `amount` of money will buy later, in today's prices.
  realValue: number;
}

// Inflation at a steady yearly rate `i` over `t` years.
// Future cost is `amount x (1 + i)^t`; buying power is `amount / (1 + i)^t`.
export function inflation(amount: number, annualRatePercent: number, years: number): InflationResult {
  const factor = growth(annualRatePercent / 100, years);
  return { futureCost: amount * factor, realValue: amount / factor };
}

export interface EmergencyFundResult {
  target: number;
  // How much is still to be saved. Never negative.
  shortfall: number;
  // How many months the existing savings would cover.
  monthsCovered: number;
}

// Emergency fund: `target = monthly expenses x months of cover`.
export function emergencyFund(
  monthlyExpenses: number,
  monthsOfCover: number,
  existingSavings: number,
): EmergencyFundResult {
  const target = monthlyExpenses * monthsOfCover;
  return {
    target,
    shortfall: Math.max(0, target - existingSavings),
    monthsCovered: monthlyExpenses > 0 ? existingSavings / monthlyExpenses : 0,
  };
}

export interface RetirementInput {
  currentAge: number;
  retirementAge: number;
  lifeExpectancy: number;
  // Living costs per month in today's prices.
  monthlyExpensesToday: number;
  inflationPercent: number;
  // Yearly return expected while still working.
  returnBeforePercent: number;
  // Yearly return expected once retired.
  returnAfterPercent: number;
  existingSavings: number;
}

export interface RetirementResult {
  // Yearly living costs in the first year of retirement.
  annualExpensesAtRetirement: number;
  // The pot needed on the day of retirement.
  corpus: number;
  // What existing savings will have grown to by then.
  existingAtRetirement: number;
  // Corpus not covered by existing savings. Never negative.
  gap: number;
  // Monthly saving, starting now, that closes the gap.
  monthlySaving: number;
}

// Retirement corpus.
//
// 1. Today's yearly expenses are inflated to the retirement year.
// 2. In retirement the pot earns the after-retirement return while expenses
//    keep rising with inflation, so it is valued with the real return
//    `g = (1 + return) / (1 + inflation) - 1`. Withdrawals happen at the
//    start of each year for `N = life expectancy - retirement age` years:
//    `corpus = E x (1 - (1 + g)^-N) / g x (1 + g)`, or `E x N` when `g` is 0.
// 3. Existing savings grow at the before-retirement return until then.
// 4. The remaining gap is filled by equal month-end savings at the monthly
//    before-retirement rate.
export function retirementPlan(input: RetirementInput): RetirementResult {
  const yearsToRetirement = Math.max(0, input.retirementAge - input.currentAge);
  const yearsInRetirement = Math.max(0, input.lifeExpectancy - input.retirementAge);
  const inflationRate = input.inflationPercent / 100;
  const before = input.returnBeforePercent / 100;
  const after = input.returnAfterPercent / 100;

  const annualExpensesAtRetirement =
    input.monthlyExpensesToday * 12 * growth(inflationRate, yearsToRetirement);

  const real = (1 + after) / (1 + inflationRate) - 1;
  const corpus =
    real === 0
      ? annualExpensesAtRetirement * yearsInRetirement
      : ((annualExpensesAtRetirement * (1 - Math.pow(1 + real, -yearsInRetirement))) / real) *
        (1 + real);

  const existingAtRetirement = input.existingSavings * growth(before, yearsToRetirement);
  const gap = Math.max(0, corpus - existingAtRetirement);
  const months = yearsToRetirement * 12;
  const monthlySaving = months === 0 ? gap : gap / annuityFactor(before / 12, months);

  return { annualExpensesAtRetirement, corpus, existingAtRetirement, gap, monthlySaving };
}

export interface SalaryResult {
  totalDeductions: number;
  netAnnual: number;
  netMonthly: number;
}

// Gross to net salary with deductions the user supplies.
// `net = gross - gross x (sum of percentages) / 100 - fixed deductions`.
// No tax rules are built in here; see the India section for those.
export function salaryNet(
  grossAnnual: number,
  deductionPercents: number[],
  fixedAnnualDeductions: number,
): SalaryResult {
  const percent = deductionPercents.reduce((sum, value) => sum + value, 0);
  const totalDeductions = (grossAnnual * percent) / 100 + fixedAnnualDeductions;
  const netAnnual = grossAnnual - totalDeductions;
  return { totalDeductions, netAnnual, netMonthly: netAnnual / 12 };
}

export interface AllocationShare {
  label: string;
  percent: number;
}

export interface AllocationResult {
  label: string;
  percent: number;
  amount: number;
}

// The 50/30/20 rule: needs, wants, then savings and debt repayment.
export const fiftyThirtyTwenty: AllocationShare[] = [
  { label: "Needs", percent: 50 },
  { label: "Wants", percent: 30 },
  { label: "Savings and debt repayment", percent: 20 },
];

// Splits income by percentage: `amount = income x percent / 100`.
// Returns null unless the shares add up to exactly 100.
export function budgetAllocation(
  income: number,
  shares: AllocationShare[],
): AllocationResult[] | null {
  const total = shares.reduce((sum, share) => sum + share.percent, 0);
  if (Math.abs(total - 100) > 1e-9) {
    return null;
  }
  return shares.map((share) => ({ ...share, amount: (income * share.percent) / 100 }));
}

// `percent`% of `value`.
export function percentOf(percent: number, value: number): number {
  return (value * percent) / 100;
}

// What percentage `part` is of `whole`. Null when `whole` is zero.
export function whatPercent(part: number, whole: number): number | null {
  return whole === 0 ? null : (part / whole) * 100;
}

// Percentage change from one value to another. Null when starting from zero.
export function percentChange(from: number, to: number): number | null {
  return from === 0 ? null : ((to - from) / Math.abs(from)) * 100;
}
