// Journey persona B: a signed-in adult adds a family policy (self, spouse, son), checks the cover profile, asks one question and
// erases the household. No payment. It exists to prove a three-person household reads and sets up end to end against the real backend.
import path from "node:path";
import { expect, test, askAndExpectCitedSource, answerHealthSteps, confirmPeople, confirmPlan, eraseAfterTest, eraseHousehold, expectCoverProfilePeople, expectReadingFinishes, openUploadScreen, uploadSchedule } from "./support/fixtures";

test.use({ storageState: path.join("test-results", "journey", "state-b.json") });

test.afterEach(async ({ page, journey }) => {
  await eraseAfterTest(page, journey);
});

test("persona B: family policy, chat, erase", async ({ page, guards, journey }) => {
  await test.step("B1 sign in lands on welcome or home", async () => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/(welcome|home)(\/|\?|$)/, { timeout: 30_000 });
    journey.signedIn = true;
  });

  await test.step("B2 upload the family schedule", async () => {
    await openUploadScreen(page);
    await uploadSchedule(page, "t0-family-schedule.pdf");
    guards.assertNotStopped();
  });

  await test.step("B3 reading finishes", async () => {
    await expectReadingFinishes(page, guards);
  }, { timeout: 300_000 });

  await test.step("B4 confirm the insurer: ReAssure", async () => {
    await confirmPlan(page, "ReAssure");
  }, { timeout: 120_000 });

  await test.step("B5 people: self, spouse, son", async () => {
    await confirmPeople(page, ["self", "son", "spouse"]);
    await answerHealthSteps(page);
  }, { timeout: 360_000 });

  await test.step("B6 cover profile shows 3 people", async () => {
    await expectCoverProfilePeople(page, 3);
  }, { timeout: 60_000 });

  await test.step("B7 chat: one question with a cited source", async () => {
    await askAndExpectCitedSource(page, "Is there a waiting period for pre-existing diseases?");
    guards.assertNotStopped();
  }, { timeout: 120_000 });

  await test.step("B8 erase the household", async () => {
    const status = await eraseHousehold(page, journey);
    test.info().annotations.push({ type: "erased", description: `status ${status}` });
  }, { timeout: 60_000 });
});
