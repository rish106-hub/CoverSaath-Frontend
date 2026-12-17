import { expect, test } from "@playwright/test";

// #84: on a touch phone the shared controls reach 44px, the welcome page keeps a 16px gutter and a long title stays inside the viewport.
// Runs against the mock-adapter dev server from playwright.config.ts.

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

test("sidebar-free pages: theme and mic icon buttons are at least 44px", async ({ page }) => {
  await page.goto("/home");
  await page.waitForLoadState("networkidle");
  for (const name of [/theme/i, /voice|microphone|mic/i]) {
    const btn = page.getByRole("button", { name }).first();
    if (await btn.count()) {
      const box = (await btn.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  }
});

test("/welcome keeps a 16px gutter", async ({ page }) => {
  await page.goto("/welcome");
  await page.waitForLoadState("networkidle");
  const left = await page.locator("main").first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
  expect(left).toBe(16);
});

test("long title wraps inside the viewport on /policies", async ({ page }) => {
  await page.goto("/policies");
  await page.waitForLoadState("networkidle");
  const { w, c } = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(w).toBeLessThanOrEqual(c);
});

test("core app routes stay free of horizontal overflow at 375x812", async ({ page }) => {
  for (const route of ["/home", "/policies", "/money", "/tools", "/compare", "/stress-test", "/family", "/profile"]) {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const { w, c } = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
    expect(w, route).toBeLessThanOrEqual(c);
  }
});

test("Money segmented nav forms a balanced 2x2 grid with 44px+ targets and accessible shell controls", async ({ page }) => {
  await page.goto("/money");
  await page.waitForLoadState("networkidle");
  const nav = page.getByTestId("space-nav");
  await expect(nav).toHaveAttribute("data-count", "4");
  const links = nav.locator("a");
  await expect(links).toHaveCount(4);
  const boxes = [];
  for (let i = 0; i < 4; i++) {
    const box = (await links.nth(i).boundingBox())!;
    expect(box.height, `tab ${i} height`).toBeGreaterThanOrEqual(44);
    boxes.push(box);
  }
  expect(Math.abs(boxes[0]!.y - boxes[1]!.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(boxes[2]!.y - boxes[3]!.y)).toBeLessThanOrEqual(2);
  expect(boxes[2]!.y).toBeGreaterThan(boxes[0]!.y + 20);

  const railLinks = page.locator("#app-sidebar nav a");
  const railCount = await railLinks.count();
  expect(railCount).toBe(6);
  for (let i = 0; i < railCount; i++) {
    const box = (await railLinks.nth(i).boundingBox())!;
    expect(box.height, `rail link ${i} height`).toBeGreaterThanOrEqual(44);
  }

  const askBtn = page.getByTestId("topbar-ask");
  expect((await askBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const themeBtns = page.getByRole("group", { name: "Theme" }).locator("button");
  const themeCount = await themeBtns.count();
  expect(themeCount).toBe(3);
  for (let i = 0; i < themeCount; i++) {
    expect((await themeBtns.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});
