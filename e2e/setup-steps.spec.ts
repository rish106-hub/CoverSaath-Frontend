import { expect, test, type Page } from "@playwright/test";
import { tickNoneInEveryRegion } from "./add-cover";

// RM3 setup screens on the mock adapter: the mandatory path needs zero typing, the optional step skips in one tap, and no step
// scrolls sideways at 1280x800 or 1024x768 (the app does not run below 1024 px). Vertical scroll is not asserted (decision Q4).

const SIZES = [{ width: 1280, height: 800 }, { width: 1024, height: 768 }];

async function noSideScroll(page: Page): Promise<void> {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(fits).toBe(true);
}

async function walk(page: Page, holding: string, backendCalls: string[]): Promise<void> {
  page.on("request", (r) => { if (/\/api\/v1\/|\/api\/app\/covers\//.test(r.url())) backendCalls.push(r.url()); });
  await page.goto(`/covers/setup?holding=${holding}`);
  await expect(page.getByRole("button", { name: "Yes, this is my policy" })).toBeVisible();
  await expect(page.locator("main").getByRole("textbox")).toHaveCount(0);
  await noSideScroll(page);
  await page.getByRole("button", { name: "Yes, this is my policy" }).click();

  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByRole("region", { name: "Ravi Verma" })).toBeVisible();
  for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) {
    await page.getByRole("region", { name: who }).getByRole("radio", { name: "Yes, this person is covered" }).check();
  }
  await page.getByRole("region", { name: "Sunita Verma" }).getByRole("radio", { name: "Not on this policy" }).check();
  await expect(page.locator("main").getByRole("textbox")).toHaveCount(0);
  await noSideScroll(page);
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("checkbox", { name: "None" }).first()).toBeVisible();
  await tickNoneInEveryRegion(page);
  await expect(page.locator("main").getByRole("textbox")).toHaveCount(0);
  await noSideScroll(page);
  await page.getByRole("button", { name: "Save" }).click();
}

for (const size of SIZES) {
  test(`default flow: zero typing, no side scroll at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const backendCalls: string[] = [];
    await walk(page, "holding-rm3-default", backendCalls);
    await expect(page.getByRole("link", { name: "Open chat" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /anything else/i })).toHaveCount(0);
    await noSideScroll(page);
    expect(backendCalls).toEqual([]);
  });

  test(`optional step: Skip first, one tap reaches ready at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const backendCalls: string[] = [];
    // Conditions step is answered with None for every person, then the optional step comes up.
    page.on("request", (r) => { if (/\/api\/v1\/|\/api\/app\/covers\//.test(r.url())) backendCalls.push(r.url()); });
    await page.goto("/covers/setup?holding=holding-optional-x");
    await page.getByRole("button", { name: "Yes, this is my policy" }).click();
    await page.getByRole("button", { name: "Allow" }).click();
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) {
      await page.getByRole("region", { name: who }).getByRole("radio", { name: "Yes, this person is covered" }).check();
    }
    await page.getByRole("region", { name: "Sunita Verma" }).getByRole("radio", { name: "Not on this policy" }).check();
    await page.getByRole("button", { name: "Save" }).click();
    await tickNoneInEveryRegion(page);
    await page.getByRole("button", { name: "Save" }).click();

    const buttons = page.getByRole("button", { name: /^(Skip|Save)$/ });
    await expect(buttons.first()).toHaveText("Skip");
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await noSideScroll(page);
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(page.getByRole("link", { name: "Open chat" })).toBeVisible();
    expect(backendCalls).toEqual([]);
  });
}
