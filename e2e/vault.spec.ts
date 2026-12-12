// First run, unlocking and locking.
import { expect, test } from "@playwright/test";
import { callsTo, installFakeBackend, TEST_PASSPHRASE } from "./fake-backend";

test.describe("first run", () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBackend(page, { vault: "new" });
    await page.goto("/");
  });

  test("refuses a passphrase that is too short", async ({ page }) => {
    await page.getByLabel("Passphrase", { exact: true }).fill("eleven char");
    await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Encrypt and start" })).toBeDisabled();
  });

  test("refuses two passphrases that differ", async ({ page }) => {
    await page.getByLabel("Passphrase", { exact: true }).fill(TEST_PASSPHRASE);
    await page.getByLabel("Repeat passphrase").fill("something else entirely");
    await expect(page.getByText("The two passphrases do not match.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Encrypt and start" })).toBeDisabled();
  });

  test("creates an encrypted vault with the passphrase", async ({ page }) => {
    await page.getByLabel("Passphrase", { exact: true }).fill(TEST_PASSPHRASE);
    await page.getByLabel("Repeat passphrase").fill(TEST_PASSPHRASE);
    await page.getByRole("button", { name: "Encrypt and start" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    const calls = await callsTo(page, "vault_create");
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual({ passphrase: TEST_PASSPHRASE });
  });

  test("can start without a passphrase", async ({ page }) => {
    await page.getByRole("button", { name: "Start without a passphrase" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    const calls = await callsTo(page, "vault_create");
    expect(calls[0].args).toEqual({ passphrase: null });
  });
});

test.describe("locked", () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBackend(page, { vault: "locked", encrypted: true });
    await page.goto("/");
  });

  test("shows the unlock screen and nothing else", async ({ page }) => {
    await expect(page.getByText("Enter your passphrase to open your data.")).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
    // No data may be requested before the passphrase has been accepted.
    expect(await callsTo(page, "accounts_list")).toHaveLength(0);
  });

  test("reports a wrong passphrase and clears the box", async ({ page }) => {
    const box = page.getByLabel("Passphrase");
    await box.fill("not the right one");
    await page.getByRole("button", { name: "Unlock" }).click();

    await expect(page.getByText("That passphrase is not correct.")).toBeVisible();
    await expect(box).toHaveValue("");
  });

  test("opens with the right passphrase", async ({ page }) => {
    await page.getByLabel("Passphrase").fill(TEST_PASSPHRASE);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  });
});

test.describe("locking", () => {
  test("the Lock now button returns to the unlock screen", async ({ page }) => {
    await installFakeBackend(page, { vault: "open", encrypted: true });
    await page.goto("/");

    await page.getByRole("button", { name: "Lock now" }).click();
    await expect(page.getByText("Enter your passphrase to open your data.")).toBeVisible();
  });

  test("locks by itself after the chosen idle time", async ({ page }) => {
    await installFakeBackend(page, {
      vault: "open",
      encrypted: true,
      settings: { auto_lock_minutes: "1" },
    });
    // Take control of the clock so a minute passes instantly.
    await page.clock.install();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

    await page.clock.fastForward("02:00");
    await expect(page.getByText("Enter your passphrase to open your data.")).toBeVisible();
    expect(await callsTo(page, "vault_lock")).toHaveLength(1);
  });

  test("does not lock by itself when the setting is off", async ({ page }) => {
    await installFakeBackend(page, { vault: "open", encrypted: true });
    await page.clock.install();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

    await page.clock.fastForward("45:00");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    expect(await callsTo(page, "vault_lock")).toHaveLength(0);
  });
});
