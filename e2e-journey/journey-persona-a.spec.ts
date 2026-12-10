// Journey persona A: a signed-in adult adds a parents' policy, finishes setup for two people, asks one question, pays for a second
// policy through Razorpay test Checkout, tries an e-card and erases the household. It exists to prove the real app joins the real
// backend end to end before the redesign builds on it. Paid run: OCR and chat model calls happen every time.
import path from "node:path";
import { expect, test, askAndExpectCitedSource, answerHealthSteps, confirmPeople, confirmPlan, eraseAfterTest, eraseHousehold, expectCoverProfilePeople, expectReadingFinishes, fixturePath, openUploadScreen, uploadSchedule, PLAN_HEADING, SCHEDULE_INPUT, POLICY_TYPE_SELECT } from "./support/fixtures";
import { payWithTestCard } from "./support/razorpay";

test.use({ storageState: path.join("test-results", "journey", "state-a.json") });

test.afterEach(async ({ page, journey }) => {
  await eraseAfterTest(page, journey);
});

test("persona A: parents policy, chat, second policy payment, e-card, erase", async ({ page, guards, journey }) => {
  await test.step("A1 sign in lands on welcome or home", async () => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/(welcome|home)(\/|\?|$)/, { timeout: 30_000 });
    journey.signedIn = true;
  });

  await test.step("A2 upload the parents schedule on /covers/add", async () => {
    await openUploadScreen(page);
    await uploadSchedule(page, "t0-parents-schedule.pdf");
    guards.assertNotStopped();
  });

  await test.step("A3 reading finishes", async () => {
    await expectReadingFinishes(page, guards);
  }, { timeout: 300_000 });

  await test.step("A4 confirm the insurer: Star Health Assure", async () => {
    await confirmPlan(page, "Star Health Assure");
  }, { timeout: 120_000 });

  await test.step("A5 consent and people: mother and father", async () => {
    await confirmPeople(page, ["father", "mother"]);
  }, { timeout: 300_000 });

  await test.step("A6 health: one declared condition, setup reaches ready", async () => {
    await answerHealthSteps(page);
  }, { timeout: 60_000 });

  await test.step("A7 cover profile shows 2 people", async () => {
    await expectCoverProfilePeople(page, 2);
  }, { timeout: 60_000 });

  await test.step("A8 chat: waiting period question with a cited source", async () => {
    await askAndExpectCitedSource(page, "Is there a waiting period for pre-existing diseases?");
    guards.assertNotStopped();
  }, { timeout: 120_000 });

  await test.step("A9 second policy: payment required, pay in test Checkout, upload proceeds", async () => {
    guards.expectPaymentRequired(true);
    // The wizard may show the pay card straight away (the backend already knows the free slot is used) or only after the upload.
    const payCard = page.getByTestId("pay-card");
    await page.goto("/covers/add");
    await expect(POLICY_TYPE_SELECT(page).or(payCard)).toBeVisible({ timeout: 30_000 });
    if (await POLICY_TYPE_SELECT(page).isVisible()) await uploadSchedule(page, "t0-second-schedule.pdf");
    await expect(payCard).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /^Pay Rs/ }).click();
    try {
      await payWithTestCard(page);
    } catch (e) {
      test.info().annotations.push({ type: "payment", description: e instanceof Error ? e.message : "unknown" });
      throw e;
    }
    guards.expectPaymentRequired(false);
    await expect(page.getByText("Paid. You can add your policy now.")).toBeVisible({ timeout: 120_000 });
    // After payment the wizard asks for the file again when it is on the upload screen; reading starts from either path.
    if (await SCHEDULE_INPUT(page).count() > 0 && await POLICY_TYPE_SELECT(page).isVisible()) await uploadSchedule(page, "t0-second-schedule.pdf");
    await expect(PLAN_HEADING(page)).toBeVisible({ timeout: 300_000 });
    guards.assertNotStopped();
  }, { timeout: 600_000 });

  await test.step("A10 e-card: upload through the only picker offered", async () => {
    // Outcome is recorded, never asserted: the e-card path is not guaranteed to read.
    await page.goto("/covers/add");
    const pickers = page.locator("input[type='file']");
    const offered = await pickers.count();
    if (offered === 1) {
      await pickers.first().setInputFiles(fixturePath("t0-ecard-mother.pdf"));
      await page.waitForTimeout(15_000);
      test.info().annotations.push({ type: "ecard", description: "uploaded through the only picker" });
    } else {
      test.info().annotations.push({ type: "ecard", description: `${offered} pickers offered; nothing uploaded` });
    }
  }, { timeout: 120_000 });

  await test.step("A11 erase the household", async () => {
    const status = await eraseHousehold(page, journey);
    test.info().annotations.push({ type: "erased", description: `status ${status}` });
  }, { timeout: 60_000 });
});
