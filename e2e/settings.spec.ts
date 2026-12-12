// Preferences, reminders and the account form.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { callsTo, fakeState, installFakeBackend } from "./fake-backend";

async function openSettings(page: Page) {
  await page.goto("/#/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings & Backup" })).toBeVisible();
}

test.describe("appearance and formats", () => {
  test("switching to AMOLED dark recolours the app and is saved", async ({ page }) => {
    await installFakeBackend(page);
    await openSettings(page);

    await page.getByLabel("Theme").selectOption("amoled");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");
    // Pure black is the point of this theme.
    await expect(page.locator("html")).toHaveCSS("background-color", "rgb(0, 0, 0)");

    const calls = await callsTo(page, "setting_set");
    expect(calls.at(-1)?.args).toEqual({ key: "theme", value: "amoled" });
  });

  test("the date format applies to dates across the app", async ({ page }) => {
    await installFakeBackend(page);
    await openSettings(page);

    await page.getByLabel("Date format").selectOption("ymd");
    const calls = await callsTo(page, "setting_set");
    expect(calls.at(-1)?.args).toEqual({ key: "date_format", value: "ymd" });

    await page.getByRole("navigation").getByRole("link", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
    // The sample entries are dated around today, so an ISO date must appear
    // in the day headings.
    await expect(page.getByRole("heading", { name: /, \d{4}-\d{2}-\d{2}$/ }).first()).toBeVisible();
  });
});

test("the dashboard can be opened when the app starts on another section", async ({ page }) => {
  await installFakeBackend(page, { settings: { landing_page: "/transactions" } });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();

  const dashboard = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard", exact: true });
  await dashboard.click();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await expect(dashboard).toHaveAttribute("aria-current", "page");
});

test.describe("auto-lock setting", () => {
  test("is switched off, with the reason, when there is no passphrase", async ({ page }) => {
    await installFakeBackend(page, { encrypted: false });
    await openSettings(page);

    await expect(page.getByLabel("Lock automatically")).toBeDisabled();
    await expect(page.getByText("Needs a passphrase.")).toBeVisible();
  });

  test("is saved when the data is encrypted", async ({ page }) => {
    await installFakeBackend(page, { encrypted: true });
    await openSettings(page);

    await page.getByLabel("Lock automatically").selectOption("5");
    const calls = await callsTo(page, "setting_set");
    expect(calls.at(-1)?.args).toEqual({ key: "auto_lock_minutes", value: "5" });
  });
});

test.describe("reminders", () => {
  test("stay off when the device refuses notifications", async ({ page }) => {
    await installFakeBackend(page, { notificationPermission: "default" });
    await openSettings(page);

    const toggle = page.getByRole("switch", { name: "Remind me about payments that are due" });
    await toggle.click();

    await expect(page.getByText("did not allow Ledgerly to show notifications")).toBeVisible();
    await expect(toggle).not.toBeChecked();
    const saved = (await callsTo(page, "setting_set")).filter(
      (call) => call.args.key === "notifications_enabled",
    );
    expect(saved).toHaveLength(0);
  });

  test("turn on when the device allows notifications", async ({ page }) => {
    await installFakeBackend(page, { notificationPermission: "granted" });
    await openSettings(page);

    const toggle = page.getByRole("switch", { name: "Remind me about payments that are due" });
    await toggle.click();
    await expect(toggle).toBeChecked();

    const calls = await callsTo(page, "setting_set");
    expect(calls.at(-1)?.args).toEqual({ key: "notifications_enabled", value: "true" });
  });

  test("announce each due payment once a day, without amounts", async ({ page }) => {
    await installFakeBackend(page, {
      notificationPermission: "granted",
      settings: { notifications_enabled: "true", notify_days_before: "3" },
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

    await expect.poll(async () => (await fakeState(page)).notifications.length).toBe(2);
    const first = await fakeState(page);
    expect(first.notifications[0]).toContain("Monthly salary was due on");
    expect(first.notifications[1]).toContain("Electricity bill is due on");
    expect(first.notifications.join(" ")).not.toMatch(/\d{3},\d{3}|₹/);

    // What is remembered outside the database holds ids and dates only.
    const remembered = await page.evaluate(() => localStorage.getItem("ledgerly.reminders"));
    expect(remembered).not.toContain("salary");
    expect(remembered).not.toContain("Electricity");

    // Opening the app again on the same day announces nothing new.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect.poll(async () => (await callsTo(page, "recurring_upcoming")).length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect((await fakeState(page)).notifications).toHaveLength(0);
  });

  test("send nothing while the setting is off", async ({ page }) => {
    await installFakeBackend(page, { notificationPermission: "granted" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await page.waitForTimeout(300);
    expect((await fakeState(page)).notifications).toHaveLength(0);
  });
});

test.describe("accounts", () => {
  test("adding an account sends the opening balance in minor units", async ({ page }) => {
    await installFakeBackend(page);
    await page.goto("/#/accounts");
    await expect(page.getByRole("heading", { level: 1, name: "Accounts & Wallets" })).toBeVisible();

    await page.getByRole("button", { name: "Add account" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Account name").fill("Emergency fund");
    await dialog.getByLabel("Opening balance").fill("1,234.50");
    await dialog.getByRole("button", { name: "Add account" }).click();

    await expect(page.getByText("Account added")).toBeVisible();
    const calls = await callsTo(page, "account_save");
    expect(calls).toHaveLength(1);
    expect(calls[0].args.input).toMatchObject({
      id: null,
      name: "Emergency fund",
      currency: "INR",
      openingBalance: 123450,
    });
    // The new account appears in the list without a reload.
    await expect(page.getByRole("cell", { name: "Emergency fund", exact: true })).toBeVisible();
  });

  test("a decimal comma is understood when the number format uses one", async ({ page }) => {
    await installFakeBackend(page);
    await openSettings(page);
    await page.getByLabel("Number format").selectOption("de-DE");

    await page.getByRole("navigation").getByRole("link", { name: "Accounts & Wallets" }).click();
    await page.getByRole("button", { name: "Add account" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Account name").fill("Girokonto");
    await dialog.getByLabel("Opening balance").fill("1.012,50");
    await dialog.getByRole("button", { name: "Add account" }).click();

    await expect.poll(async () => (await callsTo(page, "account_save")).length).toBe(1);
    const [call] = await callsTo(page, "account_save");
    expect(call.args).toMatchObject({ input: { name: "Girokonto", openingBalance: 101250 } });
  });

  test("an invalid amount cannot be saved", async ({ page }) => {
    await installFakeBackend(page);
    await page.goto("/#/accounts");
    await page.getByRole("button", { name: "Add account" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Account name").fill("Typo");
    await dialog.getByLabel("Opening balance").fill("12.345");
    await expect(dialog.getByText("Enter a valid amount.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Add account" })).toBeDisabled();
  });
});

test("every licence can be read inside the app", async ({ page }) => {
  await installFakeBackend(page);
  await openSettings(page);
  await page.getByRole("button", { name: "Read all licences" }).click();

  const dialog = page.getByRole("dialog", { name: "Licences" });
  await dialog.getByText("Ledgerly", { exact: true }).click();
  await expect(dialog.getByText("GNU GENERAL PUBLIC LICENSE").first()).toBeVisible();
  await dialog.getByText(/^react 1/).click();
  await expect(dialog.getByText(/Meta Platforms/).first()).toBeVisible();
  // Only the list scrolls. The dialog around it must not get a second bar.
  const overflow = await dialog.evaluate((element) => element.scrollHeight - element.clientHeight);
  expect(overflow).toBe(0);
});
