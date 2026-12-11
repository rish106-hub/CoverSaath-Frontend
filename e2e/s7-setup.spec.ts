import { expect, test } from "@playwright/test";
import { addSchedule, finishSetup, tickNoneInEveryRegion } from "./add-cover";

// F1a walk of /covers/setup against the mock adapter (NEXT_PUBLIC_ADAPTERS=mock, no backend): confirm the policy, allow consent,
// answer every person, answer conditions, reach the ready summary and its "Open chat" link. Any other holding id walks the full flow.

test("walk the setup steps to the ready summary", async ({ page }) => {
  const backendCalls: string[] = [];
  page.on("request", (r) => { if (/\/api\/v1\/|\/api\/app\/covers\//.test(r.url())) backendCalls.push(r.url()); });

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
  await tickNoneInEveryRegion(page);
  await expect(page.locator("body")).not.toContainText(/SYNTH|\bUIN\b/);
  await save.click();

  // Ready step.
  const chat = page.getByRole("link", { name: "Open chat" });
  await expect(chat).toHaveAttribute("href", "/chat?holding=holding-s7-walk");
  await expect(page.getByRole("link", { name: "See what we found" })).toHaveAttribute("href", "/covers/review?holding=holding-s7-walk");
  await expect(page.locator("body")).not.toContainText(/SYNTH|\bUIN\b/);
  expect(backendCalls).toEqual([]);
});

// F1b: the add-a-policy wizard hands over to setup after the plan is confirmed, and chat shows a "Finish setup" gate until setup is ready.
const SYNTHETIC_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

test("wizard lands on setup, chat gates until setup is ready", async ({ page }) => {
  const backendCalls: string[] = [];
  page.on("request", (r) => { if (/\/api\/v1\/|\/api\/app\/covers\//.test(r.url())) backendCalls.push(r.url()); });

  await addSchedule(page, { name: "policy.pdf", buffer: SYNTHETIC_PDF });
  await expect(page.getByText(/We think this is/)).toBeVisible();
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: /Yes, it is/ }).click();
  await expect(page).toHaveURL(/\/covers\/setup\?holding=/);
  const setupUrl = new URL(page.url());

  // Chat before finishing setup (palette navigation stays client-side, so the in-memory mock holdings survive): the gate, not the composer.
  await page.getByRole("button", { name: /Search or jump to/ }).click();
  await page.getByRole("option", { name: "Ask about your cover", exact: true }).click();
  await expect(page).toHaveURL(/\/chat/);
  await expect(page.getByRole("link", { name: "Finish setup" })).toHaveAttribute("href", `/covers/setup${setupUrl.search}`);
  await expect(page.getByLabel("Your question")).toHaveCount(0);

  // Skip opens chat and a seeded question is answered.
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your question").fill("What are my waiting periods?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("log", { name: "Conversation" }).getByText(/36 months for pre-existing diseases/)).toBeVisible();

  // Finish setup, then chat opens with no gate.
  // Browser back is a client-side move, so the mock holdings (kept in page memory) survive; a fresh goto would reset them.
  await page.goBack();
  await finishSetup(page);
  await page.getByRole("link", { name: "Open chat" }).click();
  await expect(page.getByLabel("Your question")).toBeVisible();
  await expect(page.getByRole("link", { name: "Finish setup" })).toHaveCount(0);

  expect(backendCalls).toEqual([]);
});
