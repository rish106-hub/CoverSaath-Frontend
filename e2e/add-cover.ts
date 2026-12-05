import { expect, type Page } from "@playwright/test";

/** Opens /covers/add, gives the reading go-ahead if asked, picks the cover type and sends the schedule PDF. */
export async function addSchedule(page: Page, file: { name: string; buffer: Buffer }): Promise<void> {
  await page.goto("/covers/add");
  // The page shows "Loading..." until it knows whether consent was given: wait for whichever step comes up, never test once.
  const agree = page.getByRole("button", { name: "Yes, read my policy" });
  const type = page.getByTestId("policy-type");
  await expect(agree.or(type)).toBeVisible();
  if (await agree.isVisible()) {
    await agree.click();
  }
  await expect(type).toBeEnabled();
  await type.selectOption("personal_health");
  await page.getByTestId("schedule-input").setInputFiles({ name: file.name, mimeType: "application/pdf", buffer: file.buffer });
}

/**
 * After the plan is confirmed the wizard hands over to /covers/setup. Walks the mock setup (policy already confirmed, so it starts
 * at the people step) to the ready summary, so a spec can carry on to chat or the review page.
 */
export async function finishSetup(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/covers\/setup\?holding=/);
  const allow = page.getByRole("button", { name: "Allow" });
  const save = page.getByRole("button", { name: "Save" });
  await expect(allow.or(save)).toBeVisible();
  if (await allow.isVisible()) await allow.click();
  await expect(page.getByRole("region", { name: "Ravi Verma" })).toBeVisible();
  for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) {
    await page.getByRole("region", { name: who }).getByRole("radio", { name: "Yes, this person is covered" }).check();
  }
  await page.getByRole("region", { name: "Sunita Verma" }).getByRole("radio", { name: "Not on this policy" }).check();
  await save.click();
  await expect(save).toBeDisabled();
  // Every region of the declared step gets "None": the backend fixture lists a condition for one person, and that person needs an answer too.
  await tickNoneInEveryRegion(page);
  await save.click();
  await expect(page.getByRole("link", { name: "Open chat" })).toBeVisible();
}

/** Ticks "None" in every region of the conditions step, whatever the number of people. */
export async function tickNoneInEveryRegion(page: Page): Promise<void> {
  const regions = page.getByRole("region").filter({ has: page.getByRole("checkbox", { name: "None" }) });
  await expect(regions.first()).toBeVisible();
  const count = await regions.count();
  for (let i = 0; i < count; i++) {
    await regions.nth(i).getByRole("checkbox", { name: "None" }).check();
  }
}
