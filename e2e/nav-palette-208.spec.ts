import { expect, test } from "@playwright/test";

// Issue #208: Command Palette dialog semantics, setup exclusion, Tools deep-links, /help redirect, and /family/memory route.

test("Command Palette dialog a11y, excludes setup route, and deep-links to Room rent tab", async ({ page }) => {
  await page.goto("/home");
  await expect(page.locator("#main-content")).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByText("Finish policy setup")).toHaveCount(0);

  await dialog.getByText("Room rent calculator", { exact: true }).click();
  await page.waitForURL(/\/tools\?tab=room$/);
  await expect(page.getByRole("heading", { name: "Room rent" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Room rent check/ })).toHaveAttribute("aria-pressed", "true");
});

test("Tools query tab selection and Top-up finder anchor via Command Palette", async ({ page }) => {
  await page.goto("/tools?tab=job");
  await expect(page.getByRole("heading", { name: "Exit checklist" })).toBeVisible();
  await expect(page.getByRole("button", { name: /When does my cover end\?/ })).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();
  await dialog.getByText("Top-up finder", { exact: true }).click();

  await page.waitForURL(/\/tools#top-up-finder$/);
  await expect(page.locator("#top-up-finder")).toBeVisible();
});

test("/help redirects to /emergency and /family/memory renders in shell", async ({ page }) => {
  const helpResp = await page.goto("/help");
  await expect(page).toHaveURL(/\/emergency$/);
  expect(helpResp?.status()).toBe(200);

  const memResp = await page.goto("/family/memory");
  expect(memResp?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
