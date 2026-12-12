import { expect, test, type Page } from "@playwright/test";

// The front door at / against the mock-adapter dev server (rows F1-F6, F10 of the front-door spec) at the three
// sizes the product is judged at. Mock state lives in the page, so no test here moves between pages with page.goto
// once mock state matters.

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1536, height: 864 },
  { width: 390, height: 844 },
];

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
}

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test("F1 one Continue with Google control and no second primary", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Understand your family's health cover");
      await expect(page.getByRole("button", { name: /Continue with Google/ })).toHaveCount(1);
      await expect(page.getByLabel("Your name")).toHaveCount(0);
      await noHorizontalScroll(page);
    });

    test("F2 Microsoft and Apple are Soon and keep the URL at /", async ({ page }) => {
      await page.goto("/");
      for (const name of ["Microsoft Soon", "Apple Soon"]) {
        const button = page.getByRole("button", { name });
        await expect(button).toHaveAttribute("aria-disabled", "true");
        // aria-disabled buttons fail the "enabled" actionability check, so the click is forced on purpose.
        await button.click({ force: true });
      }
      await expect(page).toHaveURL(/\/$/);
    });

    test("F3 picking Maa shows three rows quickly; nothing shows before", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByText("Covered after 2-year wait (ended Mar 2026)")).toHaveCount(0);
      await page.getByRole("button", { name: "Maa" }).click();
      await expect(page.getByRole("button", { name: "Maa" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Covered after 2-year wait (ended Mar 2026)")).toBeVisible({ timeout: 250 });
      await expect(page.getByText("Page 11")).toBeVisible();
      await expect(page.getByText("Room limit may cut the bill")).toBeVisible();
      await expect(page.getByText("Next: check the room rent before admission")).toBeVisible();
    });

    test("F4 the trial button toggles the name and email form", async ({ page }) => {
      await page.goto("/");
      const trial = page.getByRole("button", { name: /Try it without an account/ });
      await expect(trial).toHaveAttribute("aria-expanded", "false");
      await trial.click();
      await expect(trial).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByLabel("Your name")).toBeVisible();
      await expect(page.getByLabel("Email")).toBeVisible();
      await expect(page.getByRole("button", { name: /Continue with Google/ })).toHaveCount(1);
    });
  });
}

test("F5 /signin keeps its query string and shows the Google failure once", async ({ page }) => {
  await page.goto("/signin?next=%2Fpolicies&error=google_failed");
  await expect(page).toHaveURL(/\/\?next=%2Fpolicies&error=google_failed$/);
  await expect(page.getByText("Google sign-in didn’t complete. Try again.")).toHaveCount(1);
});

test("F6 a waitlist hand-off mounts the form at load and scrubs the email from the URL", async ({ page }) => {
  await page.goto("/?email=a%40b.co&name=Asha");
  await expect(page.getByRole("button", { name: /Try it without an account/ })).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => new URL(page.url()).search).not.toContain("email");
  await expect.poll(() => new URL(page.url()).search).not.toContain("name");
});

test("F6 plain / never signs anyone in by itself", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/$/);
});

test("F10 keyboard order: theme, sample chips, Google, Microsoft, Apple, trial", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const order = [
    page.getByRole("button", { name: "Day theme" }),
    page.getByRole("button", { name: "Dark theme" }),
    page.getByRole("button", { name: "Maa" }),
    page.getByRole("button", { name: "Papa" }),
    page.getByRole("button", { name: "You" }),
    page.getByRole("button", { name: /Continue with Google/ }),
    page.getByRole("button", { name: "Microsoft Soon" }),
    page.getByRole("button", { name: "Apple Soon" }),
    page.getByRole("button", { name: /Try it without an account/ }),
  ];
  // Brand link comes first in the page; skip it, then every stop must follow in this order.
  await page.getByRole("link", { name: "Knowvia home" }).focus();
  for (const stop of order) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }
  // Enter on a chip picks it.
  await page.getByRole("button", { name: "Papa" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Papa" })).toHaveAttribute("aria-pressed", "true");
  // Esc does nothing harmful.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
});
