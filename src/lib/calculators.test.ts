// Each expected figure below can be checked by hand or against any standard
// financial table. The working is noted next to the less obvious ones.
import { describe, expect, it } from "vitest";
import {
  amortisationSchedule,
  budgetAllocation,
  compoundInterest,
  emergencyFund,
  fiftyThirtyTwenty,
  inflation,
  loanEmi,
  percentChange,
  percentOf,
  retirementPlan,
  roundToCents,
  salaryNet,
  savingsFutureValue,
  simpleInterest,
  sipFutureValue,
  whatPercent,
} from "./calculators";

describe("sipFutureValue", () => {
  it("matches the annuity formula for month-end payments", () => {
    // 5,000 x (1.01^120 - 1) / 0.01 = 5,000 x 230.038689
    const result = sipFutureValue(5000, 12, 10, "end");
    expect(result.futureValue).toBeCloseTo(1150193.45, 2);
    expect(result.invested).toBe(600000);
  });

  it("earns one extra month when paid at the start", () => {
    const end = sipFutureValue(5000, 12, 10, "end").futureValue;
    expect(sipFutureValue(5000, 12, 10, "start").futureValue).toBeCloseTo(end * 1.01, 6);
  });

  it("is just the sum of payments at zero interest", () => {
    expect(sipFutureValue(1000, 0, 2).futureValue).toBe(24000);
  });
});

describe("compoundInterest", () => {
  it("compounds yearly", () => {
    // 100,000 x 1.1 x 1.1 x 1.1
    expect(compoundInterest(100000, 10, 3, 1).futureValue).toBeCloseTo(133100, 6);
  });

  it("compounds quarterly", () => {
    // 10,000 x 1.02^4 = 10,824.3216
    expect(compoundInterest(10000, 8, 1, 4).futureValue).toBeCloseTo(10824.3216, 4);
  });
});

describe("simpleInterest", () => {
  it("is principal x rate x time", () => {
    const result = simpleInterest(50000, 8, 3);
    expect(result.gain).toBe(12000);
    expect(result.futureValue).toBe(62000);
  });
});

describe("loanEmi", () => {
  it("matches the standard EMI table", () => {
    const result = loanEmi(1000000, 12, 12);
    expect(roundToCents(result.payment)).toBe(88848.79);
    expect(result.totalInterest).toBeCloseTo(66185.46, 1);
  });

  it("divides evenly when there is no interest", () => {
    expect(loanEmi(120000, 0, 12).payment).toBe(10000);
  });
});

describe("amortisationSchedule", () => {
  const rows = amortisationSchedule(1000000, 12, 12);

  it("starts with a month of interest on the full balance", () => {
    // 1% of 1,000,000 is 10,000, so 78,848.79 goes to principal.
    expect(rows[0]).toEqual({
      period: 1,
      payment: 88848.79,
      interest: 10000,
      principal: 78848.79,
      balance: 921151.21,
    });
  });

  it("ends at exactly zero", () => {
    expect(rows).toHaveLength(12);
    expect(rows[11].balance).toBe(0);
  });

  it("repays exactly what was borrowed", () => {
    const repaid = rows.reduce((sum, row) => sum + row.principal, 0);
    expect(roundToCents(repaid)).toBe(1000000);
  });

  it("handles an interest-free loan", () => {
    const free = amortisationSchedule(1000, 0, 3);
    expect(free.map((row) => row.payment)).toEqual([333.33, 333.33, 333.34]);
    expect(free[2].balance).toBe(0);
  });
});

describe("savingsFutureValue", () => {
  it("adds growth of the lump sum to growth of the deposits", () => {
    // 10,000 x 1.005^12 + 1,000 x (1.005^12 - 1) / 0.005
    // = 10,616.78 + 12,335.56
    const result = savingsFutureValue(10000, 1000, 6, 1);
    expect(result.futureValue).toBeCloseTo(22952.34, 2);
    expect(result.invested).toBe(22000);
  });
});

describe("inflation", () => {
  it("raises costs and shrinks buying power", () => {
    // 1.06^10 = 1.790848
    const result = inflation(100000, 6, 10);
    expect(result.futureCost).toBeCloseTo(179084.77, 2);
    expect(result.realValue).toBeCloseTo(55839.48, 2);
  });
});

describe("emergencyFund", () => {
  it("reports the target, the shortfall and the cover so far", () => {
    expect(emergencyFund(40000, 6, 100000)).toEqual({
      target: 240000,
      shortfall: 140000,
      monthsCovered: 2.5,
    });
  });

  it("has no shortfall once the target is met", () => {
    expect(emergencyFund(40000, 6, 300000).shortfall).toBe(0);
  });
});

describe("retirementPlan", () => {
  it("needs expenses x years when returns only match inflation", () => {
    // No inflation, no returns: 50,000 x 12 x 20 years = 12,000,000,
    // saved evenly over 30 x 12 months.
    const result = retirementPlan({
      currentAge: 30,
      retirementAge: 60,
      lifeExpectancy: 80,
      monthlyExpensesToday: 50000,
      inflationPercent: 0,
      returnBeforePercent: 0,
      returnAfterPercent: 0,
      existingSavings: 0,
    });
    expect(result.corpus).toBe(12000000);
    expect(result.monthlySaving).toBeCloseTo(33333.33, 2);
  });

  it("inflates expenses and credits existing savings", () => {
    const result = retirementPlan({
      currentAge: 40,
      retirementAge: 50,
      lifeExpectancy: 52,
      monthlyExpensesToday: 10000,
      inflationPercent: 5,
      returnBeforePercent: 10,
      returnAfterPercent: 5,
      existingSavings: 100000,
    });
    // 120,000 x 1.05^10 = 195,467.36 a year; real return is zero, two years.
    expect(result.annualExpensesAtRetirement).toBeCloseTo(195467.36, 2);
    expect(result.corpus).toBeCloseTo(390934.71, 1);
    // 100,000 x 1.1^10
    expect(result.existingAtRetirement).toBeCloseTo(259374.25, 2);
    expect(result.gap).toBeCloseTo(131560.47, 1);
  });
});

describe("salaryNet", () => {
  it("takes off percentage and fixed deductions", () => {
    // 12% + 10% of 1,200,000 is 264,000, plus 2,400 fixed.
    expect(salaryNet(1200000, [12, 10], 2400)).toEqual({
      totalDeductions: 266400,
      netAnnual: 933600,
      netMonthly: 77800,
    });
  });
});

describe("budgetAllocation", () => {
  it("splits income by the 50/30/20 rule", () => {
    const result = budgetAllocation(80000, fiftyThirtyTwenty);
    expect(result?.map((share) => share.amount)).toEqual([40000, 24000, 16000]);
  });

  it("refuses shares that do not add up to 100", () => {
    expect(budgetAllocation(80000, [{ label: "Everything", percent: 90 }])).toBeNull();
  });
});

describe("percentages", () => {
  it("answers the three everyday questions", () => {
    expect(percentOf(18, 2500)).toBe(450);
    expect(whatPercent(45, 180)).toBe(25);
    expect(percentChange(80, 100)).toBe(25);
    expect(percentChange(100, 80)).toBe(-20);
  });

  it("does not divide by zero", () => {
    expect(whatPercent(5, 0)).toBeNull();
    expect(percentChange(0, 5)).toBeNull();
  });
});
