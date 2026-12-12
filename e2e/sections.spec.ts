// Every section opens, loads its data and logs no errors, on a wide window
// and on a phone-sized one.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fakeState, installFakeBackend } from "./fake-backend";

// The eleven sections: the sidebar label, the page heading and a short name
// used for screenshot files.
const sections = [
  { label: "Dashboard", heading: "Dashboard", file: "dashboard" },
  { label: "Transactions", heading: "Transactions", file: "transactions" },
  { label: "Accounts & Wallets", heading: "Accounts & Wallets", file: "accounts" },
  { label: "Budgets", heading: "Budgets", file: "budgets" },
  { label: "Savings Goals", heading: "Savings Goals", file: "goals" },
  { label: "Investments", heading: "Investments", file: "investments" },
  { label: "Recurring Payments", heading: "Recurring Payments", file: "recurring" },
  { label: "Financial Calendar", heading: "Financial Calendar", file: "calendar" },
  { label: "Analytics & Reports", heading: "Analytics & Reports", file: "analytics" },
  { label: "Financial Calculators", heading: "Financial Calculators", file: "calculators" },
  { label: "Settings & Backup", heading: "Settings & Backup", file: "settings" },
];

// Set LEDGERLY_SHOTS to a folder to save a full-page picture of each section.
const shotsFolder = process.env.LEDGERLY_SHOTS;

// Collects anything the page reports as an error while a test runs.
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    // A browser asks for a tab icon, which the app does not ship because the
    // desktop window never shows one. That one missing file is not a fault.
    const tabIcon = message.location().url.endsWith("/favicon.ico");
    if (message.type() === "error" && !tabIcon) {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

// Waits until the section has finished loading its data.
async function settled(page: Page, heading: string) {
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

test.describe("wide window", () => {
  for (const section of sections) {
    test(`${section.label} opens from the sidebar`, async ({ page }) => {
      const errors = watchForErrors(page);
      await installFakeBackend(page);
      await page.goto("/");
      await settled(page, "Dashboard");

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: section.label, exact: true })
        .click();
      await settled(page, section.heading);

      // A failed request shows this message where the data would be.
      await expect(page.getByText("This could not be loaded.")).toHaveCount(0);
      const state = await fakeState(page);
      expect(state.unknown, "commands the fake backend does not know").toEqual([]);
      expect(errors, "errors logged by the page").toEqual([]);

      if (shotsFolder) {
        mkdirSync(shotsFolder, { recursive: true });
        await page.screenshot({ path: join(shotsFolder, `${section.file}.png`), fullPage: true });
      }
    });
  }
});

test("the add button opens a new entry from any section", async ({ page }) => {
  const errors = watchForErrors(page);
  await installFakeBackend(page);
  await page.goto("/#/goals");
  await settled(page, "Savings Goals");

  await page.getByRole("link", { name: "Add an entry" }).click();
  await expect(page.getByRole("dialog", { name: "Add entry" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a budget can be compared with its past periods", async ({ page }) => {
  const errors = watchForErrors(page);
  await installFakeBackend(page);
  await page.goto("/#/budgets");
  await settled(page, "Budgets");

  await page.getByRole("button", { name: "Compare past periods of Groceries" }).click();
  const dialog = page.getByRole("dialog", { name: "Groceries: past periods" });
  await expect(dialog.getByRole("listitem")).toHaveCount(3);
  // The current period is not over, so only the two before it are averaged.
  await expect(dialog.getByText("Average spent in the 2 earlier periods")).toContainText("15,000.00");

  if (shotsFolder) {
    mkdirSync(shotsFolder, { recursive: true });
    await page.screenshot({ path: join(shotsFolder, "budget-history.png") });
  }
  expect(errors).toEqual([]);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows the bottom bar and hides the sidebar", async ({ page }) => {
    await installFakeBackend(page);
    await page.goto("/");
    await settled(page, "Dashboard");

    await expect(page.locator("aside")).toBeHidden();
    const bar = page.getByRole("navigation", { name: "Main" });
    await expect(bar).toBeVisible();
    // Three sections and More in the capsule; the add button sits beside it.
    await expect(bar.getByRole("link")).toHaveCount(3);
    await expect(bar.getByRole("button", { name: "More" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add an entry" })).toBeVisible();
  });

  test("reaches the other sections through More", async ({ page }) => {
    const errors = watchForErrors(page);
    await installFakeBackend(page);
    await page.goto("/");
    await settled(page, "Dashboard");

    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("link", { name: "Savings Goals" }).click();
    await settled(page, "Savings Goals");
    expect(errors).toEqual([]);
  });

  test("budget rings line up with the page", async ({ page }) => {
    await installFakeBackend(page);
    await page.goto("/");
    // Wide enough that the two sample rings have to scroll.
    await page.addStyleTag({ content: ".ring-row > * { min-width: 300px }" });
    const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
    const ring = await page.locator(".ring-row > *").first().boundingBox();
    expect(Math.round(ring!.x)).toBe(Math.round(heading!.x));
  });

  test("does not scroll sideways on any section", async ({ page }) => {
    await installFakeBackend(page);
    await page.goto("/");
    await settled(page, "Dashboard");

    for (const section of sections) {
      // Phones have no sidebar, so move between sections by address.
      const path = section.file === "dashboard" ? "" : section.file;
      await page.goto(`/#/${path}`);
      await settled(page, section.heading);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${section.label} is wider than the screen`).toBeLessThanOrEqual(0);
    }
  });
});
