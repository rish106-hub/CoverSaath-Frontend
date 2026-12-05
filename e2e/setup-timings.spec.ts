import { expect, test, type Page } from "@playwright/test";

// RM3.3 (T4 of #346): measures taps and elapsed ms per setup screen on the mock adapter, for the default flow and the
// holding-optional-* flow, and prints one `flow | screen | taps | median_ms` row per screen. It exists so the cost of setup is
// evidenced with numbers. It asserts only that each flow reaches "Open chat"; it never asserts a time, so CI load cannot flake it.
// Note: the Playwright config serves a dev server (next dev), so these are dev-mode numbers; the warm-up pass absorbs route compile.

const WARM_UP_PASSES = 1;
const MEASURED_PASSES = 3;

type ScreenSample = { screen: string; taps: number; ms: number };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Runs one screen's taps and times it from the screen being visible to the next screen being visible. */
async function timeScreen(
  samples: ScreenSample[],
  screen: string,
  act: () => Promise<number>,
  nextVisible: () => Promise<void>,
): Promise<void> {
  const startedAt = performance.now();
  const taps = await act();
  await nextVisible();
  samples.push({ screen, taps, ms: Math.round(performance.now() - startedAt) });
}

async function walkSetup(page: Page, holdingId: string, withOptionalStep: boolean): Promise<ScreenSample[]> {
  const samples: ScreenSample[] = [];
  const confirmPolicy = page.getByRole("button", { name: "Yes, this is my policy" });
  const allow = page.getByRole("button", { name: "Allow" });
  const save = page.getByRole("button", { name: "Save" });
  const ravi = page.getByRole("region", { name: "Ravi Verma" });
  const noneBox = page.getByRole("checkbox", { name: "None" }).first();
  const skip = page.getByRole("button", { name: "Skip" });
  const openChat = page.getByRole("link", { name: "Open chat" });

  await page.goto(`/covers/setup?holding=${holdingId}`);
  await expect(confirmPolicy).toBeVisible();
  await timeScreen(samples, "1 policy confirm", async () => { await confirmPolicy.click(); return 1; }, () => expect(allow).toBeVisible());
  await timeScreen(samples, "2 reading consent", async () => { await allow.click(); return 1; }, () => expect(ravi).toBeVisible());
  await timeScreen(samples, "3 people", async () => {
    let taps = 0;
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) {
      await page.getByRole("region", { name: who }).getByRole("radio", { name: "Yes, this person is covered" }).check();
      taps++;
    }
    await page.getByRole("region", { name: "Sunita Verma" }).getByRole("radio", { name: "Not on this policy" }).check();
    await save.click();
    return taps + 2;
  }, () => expect(noneBox).toBeVisible());
  await timeScreen(samples, "4 conditions", async () => {
    const regions = page.getByRole("region").filter({ has: page.getByRole("checkbox", { name: "None" }) });
    const count = await regions.count();
    for (let i = 0; i < count; i++) await regions.nth(i).getByRole("checkbox", { name: "None" }).check();
    await save.click();
    return count + 1;
  }, () => (withOptionalStep ? expect(skip) : expect(openChat)).toBeVisible());
  if (withOptionalStep) {
    await timeScreen(samples, "5 optional details (Skip)", async () => { await skip.click(); return 1; }, () => expect(openChat).toBeVisible());
  }
  await expect(openChat).toBeVisible();
  return samples;
}

const FLOWS = [
  { name: "default", holdingId: "holding-rm3-default", withOptionalStep: false },
  { name: "holding-optional-*", holdingId: "holding-optional-timing", withOptionalStep: true },
];

test("RM3.3 per-screen taps and median ms on the mock flows", async ({ page }) => {
  test.setTimeout(300_000);
  const rows: string[] = ["flow | screen | taps | median_ms"];
  for (const flow of FLOWS) {
    for (let i = 0; i < WARM_UP_PASSES; i++) await walkSetup(page, flow.holdingId, flow.withOptionalStep);
    const passes: ScreenSample[][] = [];
    for (let i = 0; i < MEASURED_PASSES; i++) passes.push(await walkSetup(page, flow.holdingId, flow.withOptionalStep));
    let totalTaps = 0;
    let totalMs = 0;
    passes[0].forEach((first, idx) => {
      const ms = median(passes.map((p) => p[idx].ms));
      totalTaps += first.taps;
      totalMs += ms;
      rows.push(`${flow.name} | ${first.screen} | ${first.taps} | ${ms}`);
    });
    rows.push(`${flow.name} | TOTAL | ${totalTaps} | ${totalMs}`);
  }
  console.log(`\n[setup-timings dev server]\n${rows.join("\n")}`);
});
