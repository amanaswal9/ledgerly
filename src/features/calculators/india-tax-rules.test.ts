import { describe, expect, it } from "vitest";
import { estimateIndiaTax, indiaTaxRules } from "./india-tax-rules";

const rules = indiaTaxRules[0];

describe("FY 2025-26, new regime", () => {
  it("charges nothing on a salary of 12,75,000", () => {
    // Taxable income is 12,00,000; slab tax of 60,000 is fully rebated.
    const estimate = estimateIndiaTax(rules, "new", 1275000);
    expect(estimate.taxableIncome).toBe(1200000);
    expect(estimate.slabTax).toBe(60000);
    expect(estimate.totalTax).toBe(0);
  });

  it("charges 1,09,200 on a salary of 15,75,000", () => {
    // Taxable 15,00,000: 20,000 + 40,000 + 45,000 = 1,05,000, plus 4% cess.
    const estimate = estimateIndiaTax(rules, "new", 1575000);
    expect(estimate.taxBeforeCess).toBe(105000);
    expect(estimate.cess).toBe(4200);
    expect(estimate.totalTax).toBe(109200);
    expect(estimate.netAnnual).toBe(1465800);
  });

  it("reaches the top slab", () => {
    // Taxable 30,00,000: 3,00,000 up to 24 lakh, plus 30% of 6,00,000.
    const estimate = estimateIndiaTax(rules, "new", 3075000);
    expect(estimate.taxBeforeCess).toBe(480000);
  });
});

describe("FY 2025-26, old regime", () => {
  it("rebates the tax at a taxable income of 5,00,000", () => {
    const estimate = estimateIndiaTax(rules, "old", 550000);
    expect(estimate.slabTax).toBe(12500);
    expect(estimate.totalTax).toBe(0);
  });

  it("applies other deductions before the slabs", () => {
    // 12,00,000 - 50,000 - 1,50,000 = 10,00,000 taxable:
    // 12,500 + 1,00,000 = 1,12,500, plus 4% cess.
    const estimate = estimateIndiaTax(rules, "old", 1200000, 150000);
    expect(estimate.taxBeforeCess).toBe(112500);
    expect(estimate.totalTax).toBe(117000);
  });
});

describe("edge cases", () => {
  it("never reports negative income or tax", () => {
    const estimate = estimateIndiaTax(rules, "new", 50000);
    expect(estimate.taxableIncome).toBe(0);
    expect(estimate.totalTax).toBe(0);
  });
});
