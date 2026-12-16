import { expect, test } from "@playwright/test";

test("mock profile edits survive reload and sign-out purges session screen/mock storage", async ({ page }) => {
  await page.goto("/profile");

  const mobileInput = page.getByLabel("Mobile number");
  await mobileInput.fill("9876543210");
  await page.getByRole("button", { name: "Save mobile number" }).click();
  await expect(page.getByText("Saved")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Mobile number")).toHaveValue("+919876543210");

  const storedProfile = await page.evaluate(() => window.sessionStorage.getItem("kv:mock:v1:profile"));
  expect(storedProfile).toContain("+919876543210");

  await page.evaluate(() => {
    window.sessionStorage.setItem("kv:screen:v1:test-draft", JSON.stringify({ x: 1 }));
    window.sessionStorage.setItem("unrelated:key", "keep");
  });

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/");

  const afterSignOut = await page.evaluate(() => ({
    draft: window.sessionStorage.getItem("kv:screen:v1:test-draft"),
    profile: window.sessionStorage.getItem("kv:mock:v1:profile"),
    unrelated: window.sessionStorage.getItem("unrelated:key"),
  }));
  expect(afterSignOut.draft).toBeNull();
  expect(afterSignOut.profile).toBeNull();
  expect(afterSignOut.unrelated).toBe("keep");
});
