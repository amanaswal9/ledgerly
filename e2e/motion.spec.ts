// Moving between sections should be smooth: the screen eases in, the
// highlight slides, and no frame takes much longer than the screen's refresh.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { installFakeBackend } from "./fake-backend";

// Frame timings can be thrown off by other work on the computer at the same
// moment, so a failure is tried again before it counts.
test.describe.configure({ retries: 2 });

// Records how long each frame took for a short while after an action.
async function frameTimes(page: Page, action: () => Promise<void>): Promise<number[]> {
  await page.evaluate(() => {
    const times: number[] = [];
    (window as unknown as { __frames: number[] }).__frames = times;
    let last = performance.now();
    const until = last + 700;
    const tick = (now: number) => {
      times.push(now - last);
      last = now;
      if (now < until) {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });
  await action();
  await page.waitForTimeout(800);
  return page.evaluate(() => (window as unknown as { __frames: number[] }).__frames.slice(1));
}

test("moving between sections keeps every frame short", async ({ page }) => {
  await installFakeBackend(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

  const rail = page.getByRole("navigation", { name: "Main" });
  const sections = ["Transactions", "Budgets", "Savings Goals", "Analytics & Reports", "Dashboard"];

  // A test browser starts cold: its first paint of each screen sets up
  // drawing that a running app has long since done. Visit once untimed, so
  // the timings below show the app, not the browser warming up.
  for (const name of sections) {
    await rail.getByRole("link", { name, exact: true }).click();
    await page.waitForTimeout(400);
  }

  const slowest: number[] = [];
  for (const name of sections) {
    const times = await frameTimes(page, () => rail.getByRole("link", { name, exact: true }).click());
    slowest.push(Math.max(...times));
  }
  test.info().annotations.push({ type: "slowest frames (ms)", description: slowest.map((t) => t.toFixed(1)).join(", ") });
  // Three refreshes at 60 Hz. Charts are drawn one per frame, so a screen
  // full of them may take two refreshes for one frame, but never stalls.
  for (const time of slowest) {
    expect(time).toBeLessThan(50);
  }
});

test("the highlight follows the current section", async ({ page }) => {
  await installFakeBackend(page);
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Main" });
  await rail.getByRole("link", { name: "Budgets", exact: true }).click();
  await page.waitForTimeout(500);

  const link = await rail.getByRole("link", { name: "Budgets", exact: true }).boundingBox();
  const pill = await rail.locator(".nav-highlight").boundingBox();
  expect(link && pill && Math.abs(link.y - pill.y)).toBeLessThan(2);
});

test("motion is turned off for people who ask for less of it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installFakeBackend(page);
  await page.goto("/#/dashboard");
  const duration = await page.locator(".page-enter").evaluate((element) => getComputedStyle(element).animationDuration);
  expect(parseFloat(duration)).toBeLessThan(0.001);
});
