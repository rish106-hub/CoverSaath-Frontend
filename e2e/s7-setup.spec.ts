import { expect, test } from "@playwright/test";

// F1a walk of /covers/setup against the mock adapter (NEXT_PUBLIC_ADAPTERS=mock, no backend): confirm the policy, allow consent,
// answer every person, answer conditions, reach the ready summary and its "Open chat" link. Any other holding id walks the full flow.

test("walk the setup steps to the ready summary", async ({ page }) => {
  const backendCalls: string[] = [];
  page.on("request", (r) => { if (/\/api\/v1\//.test(r.url())) backendCalls.push(r.url()); });

  await page.goto("/covers/setup?holding=holding-s7-walk");

  // Policy step: the registry number shows on this card only.
  await expect(page.getByRole("button", { name: "Yes, this is my policy" })).toBeVisible();
  await expect(page.locator("body")).toContainText("SYNTH");
  await page.getByRole("button", { name: "Yes, this is my policy" }).click();

  // People step: the consent card comes first.
  await expect(page.getByRole("button", { name: "Allow" })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByRole("button", { name: "Allow" }).click();

  const save = page.getByRole("button", { name: "Save" });
  await expect(page.getByRole("region", { name: "Ravi Verma" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/SYNTH|\bUIN\b/);
  for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) {
    await page.getByRole("region", { name: who }).getByRole("radio", { name: "Yes, this person is covered" }).check();
  }
  await page.getByRole("region", { name: "Sunita Verma" }).getByRole("radio", { name: "Not on this policy" }).check();
  await expect(save).toBeEnabled();
  await save.click();

  // Conditions step: None for each person.
  await expect(page.getByRole("region", { name: "Ravi Verma" })).toBeVisible();
  await expect(save).toBeDisabled();
  for (const who of ["Ravi Verma", "Asha Verma"]) {
    await page.getByRole("region", { name: who }).getByRole("checkbox", { name: "None" }).check();
  }
  await expect(page.locator("body")).not.toContainText(/SYNTH|\bUIN\b/);
  await save.click();

  // Ready step.
  const chat = page.getByRole("link", { name: "Open chat" });
  await expect(chat).toHaveAttribute("href", "/chat?holding=holding-s7-walk");
  await expect(page.getByRole("link", { name: "See what we found" })).toHaveAttribute("href", "/covers/review?holding=holding-s7-walk");
  await expect(page.locator("body")).not.toContainText(/SYNTH|\bUIN\b/);
  expect(backendCalls).toEqual([]);
});
