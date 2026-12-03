// The India salary structure calculator, checked against hand-worked figures.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { installFakeBackend } from "./fake-backend";

const shotsFolder = process.env.LEDGERLY_SHOTS;

test.beforeEach(async ({ page }) => {
  await installFakeBackend(page);
  await page.goto("/#/calculators");
  await page.getByRole("button", { name: "India: salary structure" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "India: salary structure" })).toBeVisible();
});

test("shows in-hand pay for the default CTC of 12,00,000", async ({ page }) => {
  // Gross 11,55,312, less 21,600 provident fund and 2,400 professional tax,
  // with no income tax: 11,31,312 a year and 94,276 a month.
  const result = page.locator("dl");
  await expect(result.getByText("₹94,276.00")).toBeVisible();
  await expect(result.getByText("₹11,31,312.00")).toBeVisible();

  const breakdown = page.getByRole("table");
  await expect(breakdown.getByRole("row", { name: /Special allowance/ })).toContainText("₹4,35,312.00");
  await expect(breakdown.getByRole("row", { name: /Estimated income tax/ })).toContainText("₹0.00");

  if (shotsFolder) {
    mkdirSync(shotsFolder, { recursive: true });
    await page.screenshot({ path: join(shotsFolder, "salary-structure.png"), fullPage: true });
  }
});

test("recalculates when the provident fund cap is removed", async ({ page }) => {
  // Provident fund becomes 12% of the full basic, 57,600 on each side, so
  // gross falls to 11,19,312 and in-hand pay to 10,59,312 a year.
  await page.getByRole("checkbox", { name: /Provident fund is worked out on/ }).uncheck();
  await expect(page.locator("dl").getByText("₹10,59,312.00")).toBeVisible();
});

test("explains when basic and HRA do not fit in the gross salary", async ({ page }) => {
  await page.getByLabel("Basic salary (% of CTC)").fill("80");
  await expect(page.getByText("add up to more than the gross salary")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("shows nothing rather than a wrong figure while a box is empty", async ({ page }) => {
  await page.getByLabel("Cost to company a year (₹)").fill("");
  await expect(page.getByText("Fill in every box")).toBeVisible();
});
