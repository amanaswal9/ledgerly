// The kinds of entry beyond income, spending and transfers: refunds, split
// bills, loan EMIs, money lent or borrowed, and balance corrections. Checks
// what the form sends and how each kind is drawn in the list.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { callsTo, installFakeBackend } from "./fake-backend";

async function openForm(page: Page, mode: string) {
  await installFakeBackend(page);
  await page.goto("/#/transactions?new=1");
  const dialog = page.getByRole("dialog", { name: "Add entry" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: mode, exact: true }).click();
  return dialog;
}

async function savedInput(page: Page) {
  await expect.poll(async () => (await callsTo(page, "transaction_save")).length).toBe(1);
  const [call] = await callsTo(page, "transaction_save");
  return call.args.input as Record<string, unknown>;
}

test("a refund lowers a spending category", async ({ page }) => {
  const dialog = await openForm(page, "Refund");
  await dialog.getByLabel("Amount").fill("1299");
  await dialog.getByLabel("Category").selectOption({ label: "Restaurants" });
  await dialog.getByLabel("Title").fill("Returned shoes");
  await dialog.getByRole("button", { name: "Save refund" }).click();

  expect(await savedInput(page)).toMatchObject({ kind: "refund", amount: 129900, categoryId: 11, toAccountId: null });
});

test("a split bill sends its parts, which must add up", async ({ page }) => {
  const dialog = await openForm(page, "Split bill");
  await dialog.getByLabel("Total paid").fill("2500");
  await dialog.getByLabel("Part 1 category").selectOption({ label: "Groceries" });
  await dialog.getByLabel("Amount").nth(0).fill("1450");
  await dialog.getByLabel("Part 2 category").selectOption({ label: "Housing" });
  await dialog.getByLabel("Amount").nth(1).fill("1000");
  await dialog.getByLabel("Title").fill("Supermarket");

  await expect(dialog.getByText("₹50.00 left to share out")).toBeVisible();
  const save = dialog.getByRole("button", { name: "Save split bill" });
  await expect(save).toBeDisabled();

  await dialog.getByLabel("Amount").nth(1).fill("1050");
  await expect(dialog.getByText("The parts add up")).toBeVisible();
  await save.click();

  expect(await savedInput(page)).toMatchObject({
    kind: "expense",
    amount: 250000,
    categoryId: null,
    splits: [
      { categoryId: 10, amount: 145000 },
      { categoryId: 9, amount: 105000 },
    ],
  });
});

test("an EMI goes to a loan with its interest part", async ({ page }) => {
  const dialog = await openForm(page, "Loan EMI");
  await dialog.getByLabel("Amount").fill("18400");
  await dialog.getByLabel("Loan").selectOption({ label: "Home loan, ₹24,81,600.00 owed" });
  await dialog.getByLabel("Interest part (optional)").fill("16000");
  await expect(dialog.getByText("₹2,400.00 reduces the loan.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save loan emi" }).click();

  expect(await savedInput(page)).toMatchObject({ kind: "emi", amount: 1840000, toAccountId: 6, interest: 1600000, title: "EMI" });
});

test("lending to someone new adds them, then records a transfer to them", async ({ page }) => {
  const dialog = await openForm(page, "Lent or borrowed");
  await dialog.getByLabel("Amount").fill("3000");
  await dialog.getByLabel("Person").selectOption({ label: "Someone new" });
  await dialog.getByLabel("Their name").fill("Priya");
  await dialog.getByRole("button", { name: "Save lent or borrowed" }).click();

  await expect.poll(async () => (await callsTo(page, "account_save")).length).toBe(1);
  const [person] = await callsTo(page, "account_save");
  expect(person.args.input).toMatchObject({ name: "Priya", kind: "person", currency: "INR", openingBalance: 0 });
  // The fake gives the new person the next id, 7.
  expect(await savedInput(page)).toMatchObject({ kind: "transfer", accountId: 1, toAccountId: 7, title: "Money to Priya" });
});

test("a correction records the difference from the counted balance", async ({ page }) => {
  const dialog = await openForm(page, "Correction");
  await dialog.getByLabel("Account").selectOption({ label: "Wallet cash (INR)" });
  // The wallet shows ₹3,420.00; ₹3,300.00 was counted.
  await dialog.getByLabel("Balance you counted").fill("3300");
  await expect(dialog.getByText("A correction of −₹120.00 will be recorded.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save correction" }).click();

  expect(await savedInput(page)).toMatchObject({ kind: "adjustment", amount: -12000, accountId: 2, title: "Balance correction" });
});

test("each kind of entry has its own card", async ({ page }) => {
  await installFakeBackend(page);
  await page.goto("/#/transactions");
  for (const kind of ["Income", "Spending", "Transfer", "Refund", "Split bill", "Loan EMI", "Money to Ravi", "Balance correction"]) {
    await expect(page.locator("article").filter({ hasText: kind }).first()).toBeVisible();
  }
  await expect(page.locator(".entry-card-receipt")).toHaveCount(1);
  await expect(page.locator(".entry-card-folded")).toHaveCount(1);
  await expect(page.getByRole("img", { name: "Groceries ₹1,450.00, Housing ₹1,050.00" })).toBeVisible();
  await expect(page.getByRole("img", { name: "₹2,400.00 off the loan, ₹16,000.00 interest" })).toBeVisible();
});

test("the add button works from another section while the accounts are still loading", async ({ page }) => {
  await installFakeBackend(page, { delay: 250 });
  await page.goto("/#/goals");
  await page.getByRole("link", { name: "Add an entry" }).click();

  const dialog = page.getByRole("dialog", { name: "Add entry" });
  await dialog.getByLabel("Amount").fill("120");
  await dialog.getByLabel("Title").fill("Tea");
  // The account on show is the one that is used, without choosing it again.
  await dialog.getByRole("button", { name: "Save spending" }).click();
  expect(await savedInput(page)).toMatchObject({ kind: "expense", amount: 12000, accountId: 1 });
});
