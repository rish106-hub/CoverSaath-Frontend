import { expect, test, type Page } from "@playwright/test";

// RM3 "Your cover" profile section on the mock adapter: it shows the policies with plan details, never scrolls sideways at
// 1280x800 or 1024x768, and the mock path makes no backend request.

const SIZES = [{ width: 1280, height: 800 }, { width: 1024, height: 768 }];

async function noSideScroll(page: Page): Promise<void> {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(fits).toBe(true);
}

for (const size of SIZES) {
  test(`Your cover on /profile at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const backendCalls: string[] = [];
    page.on("request", (r) => { if (/\/api\/v1\/|\/api\/app\/covers\//.test(r.url())) backendCalls.push(r.url()); });
    await page.goto("/profile");
    const cover = page.getByRole("region", { name: "Your cover" });
    await expect(cover).toBeVisible();
    await expect(cover.getByText("Rs 5,00,000")).toBeVisible();
    await expect(cover.getByText("1 Apr 2025")).toBeVisible();
    await expect(cover.getByRole("link", { name: "Finish setup" })).toHaveCount(1);
    await noSideScroll(page);
    expect(backendCalls).toEqual([]);
  });
}
