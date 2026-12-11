import { expect, test, type Page } from "@playwright/test";

test.use({ channel: "chrome" });

// App shell: a six-space rail, one row of sub-tabs where a space has them, a labelled Ask button in the top bar, Saathi bottom-right,
// and the same six links as a bottom bar under 1024px. Runs against the mock adapter server started by playwright.config.ts.

const SPACES = ["Today", "Policies", "Family", "Money", "Help", "You"];

async function railPlaces(page: Page): Promise<string[]> {
  return page.getByRole("navigation", { name: "Knowvia sections" }).getByRole("link").allInnerTexts();
}

// Geometry of the shell regions in one in-page pass, so a re-render between calls cannot give mixed readings.
async function shellRegions(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el) throw new Error("shell region missing");
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    return {
      rail: rect(document.querySelector("#app-sidebar")),
      page: rect(document.querySelector("#main-content")),
      saathi: rect(document.querySelector('[data-testid="saathi-ask"]')),
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
}

test("E1 segmented nav shown at 1280 under the one h1 of a space that has pages", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/policies");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Policies");
  const tabs = page.getByTestId("space-nav");
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("link", { name: "All policies" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Health details" })).toBeVisible();
  // Today has no segments, so the row is not drawn there; its h1 is still the rail label.
  await page.goto("/home");
  await expect(page.getByRole("navigation", { name: "Knowvia sections" })).toBeVisible();
  await expect(page.getByTestId("space-nav")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Today");
});

test("under 1024px the rail becomes a bottom bar with six large targets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/home");
  const bar = page.getByRole("navigation", { name: "Knowvia sections" });
  await expect(bar).toBeVisible();
  await expect(page.getByTestId("viewport-gate")).toHaveCount(0);
  const links = bar.getByRole("link");
  await expect(links).toHaveCount(6);
  const viewportHeight = 844;
  const aside = await page.locator("#app-sidebar").boundingBox();
  expect(aside, "bottom bar drawn").not.toBeNull();
  expect(Math.round((aside as { y: number; height: number }).y + (aside as { y: number; height: number }).height)).toBe(viewportHeight);
  for (let i = 0; i < 6; i++) {
    const box = (await links.nth(i).boundingBox()) as { width: number; height: number };
    expect(box.width, `link ${i} width`).toBeGreaterThanOrEqual(44);
    expect(box.height, `link ${i} height`).toBeGreaterThanOrEqual(44);
  }
  // Back at laptop width the rail returns on the left.
  await page.setViewportSize({ width: 1280, height: 800 });
  const rail = await page.locator("#app-sidebar").boundingBox();
  expect((rail as { x: number }).x).toBe(0);
});

test("H8 no sideways scroll at 390px on Today and Covers", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/home", "/policies"]) {
    await page.goto(route);
    await expect(page.getByRole("navigation", { name: "Knowvia sections" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} horizontal overflow`).toBeLessThanOrEqual(0);
  }
});

test("E5 top-bar Ask opens the panel, Esc closes it and focus returns to the button", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const route of ["/home", "/chat"]) {
    await page.goto(route);
    const ask = page.getByTestId("topbar-ask");
    await expect(ask).toBeVisible();
    await expect(ask).toHaveAccessibleName("Ask a question");
    await ask.click();
    const dialog = page.getByRole("dialog", { name: "Ask Knowvia" });
    await expect(dialog).toBeVisible();
    // Esc folds the chat view back to the voice view first; a second Esc closes the panel.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(ask, `${route} focus returns to the Ask button`).toBeFocused();
  }
});

test("E7 six spaces, Saathi clear of content at 1280", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/home");
  expect(await railPlaces(page)).toEqual(SPACES);
  for (const route of ["/home", "/tools", "/policies"]) {
    await page.goto(route);
    await expect(page.getByTestId("saathi-ask")).toBeVisible();
    // There is no floating Ask button of the old kind and no ask bar under the page.
    await expect(page.getByTestId("ask-fab")).toHaveCount(0);
    await expect(page.getByRole("search", { name: "Ask about your cover" })).toHaveCount(0);
    const main = page.locator("#main-content");
    // Only the page scrolls. Content keeps arriving after first paint, so scroll to the end on every poll: the last block must end above Saathi.
    const saathiTop = (await shellRegions(page)).saathi.top;
    await expect
      .poll(async () => main.evaluate((el) => { el.scrollTop = el.scrollHeight; return ((el.lastElementChild as HTMLElement | null) ?? el).getBoundingClientRect().bottom; }), { message: `${route} last block above Saathi` })
      .toBeLessThanOrEqual(saathiTop);
    const r = await shellRegions(page);
    expect(r.rail.right, `${route} rail left of the page`).toBeLessThanOrEqual(r.page.left);
    // The segmented nav sits directly under the h1, at the top of the page, on the spaces that have them.
    await expect(page.getByRole("heading", { level: 1 }), `${route} one h1`).toHaveCount(1);
    const tabs = page.getByTestId("space-nav");
    if (await tabs.count()) {
      const h1 = (await page.getByRole("heading", { level: 1 }).boundingBox()) as { y: number; height: number };
      const box = (await tabs.boundingBox()) as { y: number };
      expect(box.y, `${route} segmented nav under the h1`).toBeGreaterThanOrEqual(h1.y + h1.height - 1);
    }
  }
});

test("H9 keyboard: the skip link leads through six spaces to Ask a question; slash opens Ask and Esc closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/home");
  await page.locator("body").press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Knowvia home" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("rail-add")).toBeFocused();
  // Order: skip link, brand, add a policy, then the six spaces top to bottom.
  for (const space of SPACES) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("navigation", { name: "Knowvia sections" }).getByRole("link", { name: space })).toBeFocused();
  }
  await page.getByTestId("topbar-ask").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("group", { name: "Theme" }).getByRole("button").first()).toBeFocused();
  await page.locator("body").click({ position: { x: 700, y: 400 } });
  await page.keyboard.press("/");
  const dialog = page.getByRole("dialog", { name: "Ask Knowvia" });
  await expect(dialog).toBeVisible();
  // Two Esc presses: the first folds the chat view back to voice, the second closes the panel (existing Ask panel behaviour).
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("topbar-ask")).toBeFocused();
});
