import { expect, test } from "@playwright/test";
import { expectNothingCutOff, shot, SIZES } from "./real-calm";

// The front door (/) in a real browser on a dev server in backend mode. No session cookie is set and
// asRealAccount is not used: this is what a first-time visitor sees. Run with playwright.real.config.ts (own port).
// Synthetic data only. Requests to any host other than the dev server are aborted, as in real-account.ts, so no real address is contacted.

const HEADLINE = "Understand your family's health cover";

test.beforeEach(async ({ page, baseURL }) => {
  const baseHost = new URL(baseURL ?? "http://localhost").host;
  await page.route((url) => url.host !== baseHost && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
});

test("the front door shows one Google link, Soon providers and the trial button", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  await expect(page.getByRole("link", { name: "Continue with Google" })).toHaveCount(1);
  for (const name of ["Microsoft Soon", "Apple Soon"]) {
    await expect(page.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
  }
  const trial = page.getByRole("button", { name: /Try it without an account/ });
  await expect(trial).toHaveAttribute("aria-expanded", "false");
  await trial.click();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
});

test("the front door looks the same at every laptop size", async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
    await expectNothingCutOff(page, "front-door");
    await shot(page, "front-door");
  }
});

test("/signin lands on the front door", async ({ page }) => {
  await page.goto("/signin");
  await expect(page).toHaveURL(/\/($|\?)/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
});

test("no beta or showcase text is on the front door", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  const text = await page.locator("body").innerText();
  for (const banned of ["Private beta", "Get access", "What you’ll see", "Trial", "Beta"]) expect(text).not.toContain(banned);
});
