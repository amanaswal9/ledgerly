import { describe, expect, it } from "vitest";
import { salaryStructure } from "./india-salary";
import type { SalaryStructureInput } from "./india-salary";
import { indiaTaxRules } from "./india-tax-rules";

const rules = indiaTaxRules[0];

// A CTC of 12,00,000 with the default percentages.
const twelveLakh: SalaryStructureInput = {
  annualCtc: 1200000,
  basicPercent: 40,
  hraPercent: 50,
  pfCapped: true,
  professionalTax: 2400,
  gratuityInCtc: true,
  regime: "new",
};

describe("salary structure, FY 2025-26", () => {
  it("splits a CTC of 12,00,000 with capped provident fund", () => {
    // basic 4,80,000; HRA 2,40,000; PF 12% of 1,80,000 = 21,600 each side;
    // gratuity 4.81% of 4,80,000 = 23,088;
    // gross 12,00,000 - 21,600 - 23,088 = 11,55,312;
    // special allowance 11,55,312 - 7,20,000 = 4,35,312.
    const result = salaryStructure(twelveLakh, rules);
    expect(result.basic).toBe(480000);
    expect(result.hra).toBe(240000);
    expect(result.employerPf).toBe(21600);
    expect(result.employeePf).toBe(21600);
    expect(result.gratuity).toBeCloseTo(23088, 6);
    expect(result.grossSalary).toBeCloseTo(1155312, 6);
    expect(result.specialAllowance).toBeCloseTo(435312, 6);

    // Taxable income 10,80,312 is within the rebate limit, so no tax.
    expect(result.incomeTax).toBe(0);
    // 11,55,312 - 21,600 - 2,400 = 11,31,312 a year, 94,276 a month.
    expect(result.inHand).toBeCloseTo(1131312, 6);
    expect(result.inHand / 12).toBeCloseTo(94276, 6);
  });

  it("uses the full basic for provident fund when not capped", () => {
    // CTC 24,00,000: basic 9,60,000; HRA 4,80,000; PF 1,15,200 each side;
    // gratuity 46,176; gross 22,38,624; special allowance 7,98,624.
    // Taxable 21,63,624: 20,000 + 40,000 + 60,000 + 80,000 + 25% of 1,63,624
    // = 2,40,906; with 4% cess 2,50,542.24.
    const result = salaryStructure({ ...twelveLakh, annualCtc: 2400000, pfCapped: false }, rules);
    expect(result.employerPf).toBe(115200);
    expect(result.grossSalary).toBeCloseTo(2238624, 6);
    expect(result.specialAllowance).toBeCloseTo(798624, 6);
    expect(result.incomeTax).toBeCloseTo(250542.24, 2);
    // 22,38,624 - 1,15,200 - 2,400 - 2,50,542.24 = 18,70,481.76.
    expect(result.inHand).toBeCloseTo(1870481.76, 2);
  });

  it("deducts provident fund and professional tax under the old regime", () => {
    // Gross 11,55,312; taxable 11,55,312 - 50,000 - 21,600 - 2,400 = 10,81,312.
    // 12,500 + 1,00,000 + 30% of 81,312 = 1,36,893.60; with cess 1,42,369.34.
    const result = salaryStructure({ ...twelveLakh, regime: "old" }, rules);
    expect(result.incomeTax).toBeCloseTo(142369.34, 2);
    expect(result.inHand).toBeCloseTo(988942.66, 2);
  });

  it("leaves gratuity out when it is not part of CTC", () => {
    // Gross is then 12,00,000 - 21,600 = 11,78,400.
    const result = salaryStructure({ ...twelveLakh, gratuityInCtc: false }, rules);
    expect(result.gratuity).toBe(0);
    expect(result.grossSalary).toBe(1178400);
  });

  it("reports a negative special allowance when basic and HRA ask for too much", () => {
    // Basic 80% and HRA 50% of it come to 120% of CTC.
    const result = salaryStructure({ ...twelveLakh, basicPercent: 80 }, rules);
    expect(result.specialAllowance).toBeLessThan(0);
  });

  it("adds back up to the CTC", () => {
    const result = salaryStructure(twelveLakh, rules);
    const total =
      result.basic + result.hra + result.specialAllowance + result.employerPf + result.gratuity;
    expect(total).toBeCloseTo(twelveLakh.annualCtc, 6);
  });
});
