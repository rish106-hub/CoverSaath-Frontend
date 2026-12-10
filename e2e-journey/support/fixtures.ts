// Journey harness fixtures and shared steps. It exists so both persona specs use one set of PDF paths, one guarded page, and one
// way to drive the add-a-policy wizard, the setup flow, chat and erase. Selectors are by role and visible name read from the
// components under src/components/covers, src/components/chat and src/components/cover-real; never CSS classes.
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { assertGuardsClean, attachGuards, STOP_FILE, type Guards } from "./guards";

const FIXTURE_DIR = path.resolve(process.cwd(), process.env.E2E_FIXTURE_DIR ?? "../CoverSaath/.local/live-run/pdfs");

export type FixtureName = "t0-parents-schedule.pdf" | "t0-second-schedule.pdf" | "t0-family-schedule.pdf" | "t0-ecard-mother.pdf";

export function fixturePath(name: FixtureName): string {
  const file = path.join(FIXTURE_DIR, name);
  if (!existsSync(file)) throw new Error(`JOURNEY_SETUP: fixture ${name} not found; run node scripts/live-run/build-t0-pdfs.mjs in CoverSaath`);
  return file;
}

/** `test` with a guarded page: the browser is blocked from the backend, and every test ends by checking nothing leaked. */
export type JourneyState = { signedIn: boolean; erased: boolean };

export const test = base.extend<{ guards: Guards; journey: JourneyState }>({
  // Tracks whether sign-in worked and whether the household is already erased, so the afterEach erase runs once and only when useful.
  journey: [async ({}, use) => { await use({ signedIn: false, erased: false }); }, { scope: "test" }],
  guards: [
    async ({ page }, use) => {
      // Checked per test, not only in global setup: a STOP written by the previous persona must stop this one before it starts.
      if (existsSync(STOP_FILE)) throw new Error("JOURNEY_STOPPED");
      const guards = await attachGuards(page, process.env.E2E_BACKEND_ORIGIN ?? "");
      await use(guards);
      assertGuardsClean(guards);
    },
    { auto: true },
  ],
});
export { expect };

// Locators that a later task may need to correct are exported consts, so one edit fixes both personas.
export const CONSENT_READ_BUTTON = (page: Page): Locator => page.getByRole("button", { name: "Yes, read my policy" });
export const POLICY_TYPE_SELECT = (page: Page): Locator => page.getByLabel("Type of policy");
export const SCHEDULE_INPUT = (page: Page): Locator => page.getByLabel("Policy schedule PDF");
export const PLAN_HEADING = (page: Page): Locator => page.getByRole("heading", { name: "Which plan is this?" });
export const READING_FAILED_HEADING = (page: Page): Locator => page.getByText("One quick fix");
export const PLAN_CHOICES = (page: Page): Locator => page.getByRole("radiogroup", { name: "Plan choices" });
export const SEARCH_RESULTS = (page: Page): Locator => page.getByRole("radiogroup", { name: "Search results" });
export const SETUP_MAIN = (page: Page): Locator => page.locator("main[data-step]");
// The "cover profile": the ready step of setup lists one line per covered person in its first list.
export const COVER_PROFILE_PEOPLE_LINES = (page: Page): Locator => page.locator("main[data-step='ready']").getByRole("list").first().getByRole("listitem");
export const CHAT_QUESTION_BOX = (page: Page): Locator => page.getByRole("textbox", { name: "Your question" });
export const CHAT_SOURCES = (page: Page): Locator => page.getByRole("list", { name: "Sources" });

/** Opens the add-a-policy page and gets to the upload screen, passing the read-consent screen if it shows. */
export async function openUploadScreen(page: Page): Promise<void> {
  await page.goto("/covers/add");
  const consent = CONSENT_READ_BUTTON(page);
  await expect(consent.or(POLICY_TYPE_SELECT(page))).toBeVisible({ timeout: 30_000 });
  if (await consent.isVisible()) await consent.click();
  await expect(POLICY_TYPE_SELECT(page)).toBeVisible({ timeout: 30_000 });
}

export async function uploadSchedule(page: Page, file: FixtureName): Promise<void> {
  await POLICY_TYPE_SELECT(page).selectOption({ label: "Personal health" });
  await SCHEDULE_INPUT(page).setInputFiles(fixturePath(file));
}

/** Waits until reading finishes on the plan screen; a reading failure fails the step at once. */
export async function expectReadingFinishes(page: Page, guards: Guards): Promise<void> {
  await expect(PLAN_HEADING(page).or(READING_FAILED_HEADING(page))).toBeVisible({ timeout: 300_000 });
  await expect(READING_FAILED_HEADING(page)).toHaveCount(0);
  guards.assertNotStopped();
}

/** Picks the candidate whose product name matches, falling back to the search box, then confirms it. */
export async function confirmPlan(page: Page, productName: string): Promise<void> {
  const guess = PLAN_CHOICES(page).getByRole("radio", { name: new RegExp(productName, "i") });
  if (await guess.count() > 0) {
    await guess.first().check();
  } else {
    await page.getByRole("button", { name: "Something else" }).click();
    await page.getByLabel("Insurer or plan name").fill(productName);
    await page.getByRole("button", { name: "Search" }).click();
    await SEARCH_RESULTS(page).getByRole("radio", { name: new RegExp(productName, "i") }).first().check();
  }
  await page.getByRole("button", { name: /^Yes, it is/ }).click();
  await page.waitForURL(/\/covers\/setup\?holding=/, { timeout: 120_000 });
}

/** The people step: allow the intake consent if asked, confirm every printed person, check the backend's relations, then save. */
export async function confirmPeople(page: Page, expectedRelations: readonly string[]): Promise<void> {
  const main = SETUP_MAIN(page);
  const allow = main.getByRole("button", { name: "Allow" });
  const save = main.getByRole("button", { name: "Save" });
  await expect(allow.or(save)).toBeVisible({ timeout: 240_000 });
  if (await allow.isVisible()) {
    await allow.click();
    await expect(save).toBeVisible({ timeout: 240_000 });
  }
  const cards = main.getByRole("region");
  await expect(cards).toHaveCount(expectedRelations.length, { timeout: 60_000 });
  const confirms = main.locator("input[type='radio'][value='confirm']");
  for (let i = 0; i < await confirms.count(); i++) await confirms.nth(i).check();
  const checkedRelations = await main.locator("input[type='radio'][name^='relation-']:checked").evaluateAll((nodes) => nodes.map((n) => (n as HTMLInputElement).value));
  expect([...checkedRelations].sort()).toEqual([...expectedRelations].sort());
  await save.click();
  await expect(save).toBeHidden({ timeout: 60_000 }).catch(() => undefined);
}

/** The health steps: one condition answered per person from what the backend offers, then the optional step skipped. */
export async function answerHealthSteps(page: Page): Promise<void> {
  const main = SETUP_MAIN(page);
  await expect(main).toHaveAttribute("data-step", "declared_conditions", { timeout: 60_000 });
  const sections = main.getByRole("region");
  const count = await sections.count();
  for (let i = 0; i < count; i++) {
    const options = sections.nth(i).locator("input[type='checkbox'][name^='added-']");
    const none = options.and(page.locator("[value='none']"));
    // The first person declares one real condition; everyone else answers "none" when the backend offers it.
    const real = options.and(page.locator(":not([value='none']):not([value='other'])"));
    if (i === 0 && await real.count() > 0) await real.first().check();
    else if (await none.count() > 0) await none.first().check();
    else await options.first().check();
  }
  await main.getByRole("button", { name: "Save" }).click();
  await expect(main).not.toHaveAttribute("data-step", "declared_conditions", { timeout: 60_000 });
  if (await main.getAttribute("data-step") === "other_conditions") {
    await main.getByRole("button", { name: /skip/i }).click();
  }
  await expect(main).toHaveAttribute("data-step", "ready", { timeout: 60_000 });
}

export async function expectCoverProfilePeople(page: Page, count: number): Promise<void> {
  await expect(COVER_PROFILE_PEOPLE_LINES(page)).toHaveCount(count, { timeout: 60_000 });
}

/** Opens chat from the ready step, passes the chat consent if shown, asks one question and expects a cited source. */
export async function askAndExpectCitedSource(page: Page, question: string): Promise<void> {
  await page.getByRole("link", { name: "Open chat" }).click();
  await page.waitForURL(/\/chat/, { timeout: 30_000 });
  const box = CHAT_QUESTION_BOX(page);
  const agree = page.getByRole("checkbox");
  await expect(box.or(agree)).toBeVisible({ timeout: 30_000 });
  if (await agree.isVisible()) {
    await agree.check();
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await box.fill(question);
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(CHAT_SOURCES(page).getByRole("listitem").first()).toBeVisible({ timeout: 60_000 });
}

/** Erases the signed-in household through the app route, with the marker header and the literal confirmation it requires. */
export async function eraseHousehold(page: Page, journey: JourneyState): Promise<number> {
  const res = await page.request.post("/api/app/my-data/erase", { headers: { "x-knowvia-app": "1" }, data: { confirm: "DELETE" } });
  expect(res.ok()).toBe(true);
  journey.erased = true;
  return res.status();
}

/** afterEach cleanup: erase the synthetic household even when the test failed. Never throws, so it cannot hide the real failure. */
export async function eraseAfterTest(page: Page, journey: JourneyState): Promise<void> {
  if (!journey.signedIn || journey.erased) return;
  try {
    const res = await page.request.post("/api/app/my-data/erase", { headers: { "x-knowvia-app": "1" }, data: { confirm: "DELETE" } });
    journey.erased = res.ok();
    test.info().annotations.push({ type: "erase", description: String(res.status()) });
  } catch {
    test.info().annotations.push({ type: "erase", description: "failed" });
  }
}
