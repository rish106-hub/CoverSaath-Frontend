import { expect, test, type Page } from "@playwright/test";
import { asRealAccount } from "./real-account";
import { expectAligned, expectCalm, expectMoves, expectNoFindings, shot, SIZES, type Sink } from "./real-calm";

// Symmetry and movement of every real-account screen and the opening page in a real browser (spec R7.5), on a dev server in backend mode with
// no backend behind it: the browser's own /api/app/* calls are answered with synthetic data by asRealAccount. Each screen test runs the calm rules,
// the symmetry rules and the movement rules at 1440x900 and 1366x650 and fails with one `finding:` line per broken rule. A rule the product breaks
// is a finding to fix in the layout, never a rule to loosen. Run with playwright.real.config.ts (own port).

const LAPTOPS = [SIZES[0], SIZES[2]] as const;
const POLICY_TABS = ["Limits", "Waiting", "Exclusions", /Not found/, "Insurer terms"] as const;
const SCREEN_TIMEOUT = 420_000;

/** The three measured rules of R7, one after the other, on the screen as it is now. */
async function measureScreen(page: Page, name: string, found: Sink): Promise<void> {
  await expectCalm(page, name, found);
  await expectAligned(page, name, found);
  await expectMoves(page, name, found);
}

/** Runs `visit` once per laptop size; it measures the screens it reaches. */
async function atEveryLaptopSize(page: Page, visit: (size: (typeof LAPTOPS)[number]) => Promise<void>): Promise<void> {
  for (const size of LAPTOPS) {
    await page.setViewportSize(size);
    await visit(size);
  }
}

/**
 * Clicks `trigger` and reports what the new `content` is animating within the first frames after the click (spec R7.3): the running animations'
 * names and how many milliseconds passed. A change that shows its new content with no animation is dead feedback.
 */
async function animationsAfterClick(page: Page, trigger: string, content: string): Promise<{ names: string[]; ms: number; found: boolean }> {
  return page.evaluate(async ({ clickSel, contentSel }) => {
    const started = performance.now();
    (document.querySelector(clickSel) as HTMLElement).click();
    await new Promise((done) => setTimeout(done, 0));
    const el = document.querySelector(contentSel);
    const names = el ? el.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName ?? "transition") : [];
    return { names, ms: performance.now() - started, found: el !== null };
  }, { clickSel: trigger, contentSel: content });
}

test("the opening page is aligned and moves at both laptop sizes", async ({ page, baseURL }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  const baseHost = new URL(baseURL ?? "http://localhost").host;
  await page.route((url) => url.host !== baseHost && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/signin");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Health cover, finally clear.");
    await expect.poll(() => page.locator('img[src*="family.jpg"]').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await measureScreen(page, "opening", found);
    await shot(page, "opening");
  });
  expectNoFindings(found, "the opening page breaks symmetry or movement rules");
});

test("home with two policies is aligned and moves at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page, { policies: 2 });
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/home");
    await expect(page.getByTestId("home-next")).toBeVisible();
    await measureScreen(page, "home (two policies)", found);
    await shot(page, "home");
  });
  expectNoFindings(found, "home with two policies breaks symmetry or movement rules");
});

test("home with one policy is aligned and moves at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page, { policies: 1 });
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/home");
    await expect(page.getByTestId("home-policy")).toHaveCount(1);
    await measureScreen(page, "home (one policy)", found);
    await shot(page, "home-one-policy");
  });
  expectNoFindings(found, "home with one policy breaks symmetry or movement rules");
});

test("my policies is aligned and moves on both pages at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page, { policies: 5 });
  const found: Sink = [];
  await atEveryLaptopSize(page, async (size) => {
    await page.goto("/policies");
    await expect(page.getByTestId("policy-card")).toHaveCount(size.height < 700 ? 2 : 4);
    await measureScreen(page, "my policies / page 1", found);
    await shot(page, "policies");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText(/Page 2 of \d/)).toBeVisible();
    await measureScreen(page, "my policies / page 2", found);
  });
  expectNoFindings(found, "my policies breaks symmetry or movement rules");
});

test("the policy page is aligned and moves on every tab at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page);
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/policies/h1");
    await expect(page.getByRole("heading", { name: "Example Health Plan 01", level: 1 })).toBeVisible();
    for (const tab of POLICY_TABS) {
      await page.getByRole("tab", { name: tab }).click();
      const name = typeof tab === "string" ? tab : "Not found";
      if (name === "Insurer terms") await expect(page.getByTestId("memory-document")).toBeVisible();
      await measureScreen(page, `policy page / ${name}`, found);
      await shot(page, `policy-detail-${name.toLowerCase().replace(/ /g, "-")}`);
    }
    await page.getByRole("tab", { name: "Limits" }).click();
    await page.locator('[data-panel="limits"]').getByRole("button", { name: "Next", exact: true }).click();
    await measureScreen(page, "policy page / Limits page 2", found);
  });
  expectNoFindings(found, "the policy page breaks symmetry or movement rules");
});

test("compare is aligned and moves with and without Only what differs at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page);
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/compare");
    await expect(page.getByTestId("compare-table")).toBeVisible();
    await measureScreen(page, "compare", found);
    await shot(page, "compare");
    await page.getByRole("switch", { name: "Only what differs" }).click();
    await expect(page.getByRole("switch", { name: "Only what differs" })).toHaveAttribute("aria-checked", "true");
    await measureScreen(page, "compare / only what differs", found);
  });
  expectNoFindings(found, "compare breaks symmetry or movement rules");
});

test("stress test is aligned and moves empty and with a bill at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page);
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/stress-test");
    await expect(page.getByTestId("you-pay")).toHaveText("Rs 0");
    await measureScreen(page, "stress test (empty)", found);
    await page.getByLabel("Hospital bill, in rupees").fill("1500000");
    await expect(page.getByTestId("you-pay")).toHaveAttribute("data-over", "true");
    await measureScreen(page, "stress test (with a bill)", found);
    await shot(page, "stress");
  });
  expectNoFindings(found, "stress test breaks symmetry or movement rules");
});

test("hospitals is aligned and moves before and after a search at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page);
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/hospitals");
    await expect(page.getByText("Type a pincode to see which hospitals take your policy without cash.")).toBeVisible();
    await measureScreen(page, "hospitals (before a search)", found);
    await page.getByLabel("Pincode").fill("560038");
    await page.getByRole("button", { name: "Find hospitals" }).click();
    await expect(page.getByTestId("hospital-count")).toBeVisible();
    await measureScreen(page, "hospitals (after a search)", found);
    await shot(page, "hospitals");
  });
  expectNoFindings(found, "hospitals breaks symmetry or movement rules");
});

// The wizard keeps its state in the synthetic account (consent, upload), so every size starts from a fresh browser context and account.
test("every wizard step is aligned and moves at both laptop sizes", async ({ browser }) => {
  test.setTimeout(SCREEN_TIMEOUT * 2);
  const found: Sink = [];
  for (const size of LAPTOPS) {
    const context = await browser.newContext({ viewport: size, baseURL: `http://localhost:${process.env.KV_E2E_PORT ?? "3312"}` });
    try {
      const page = await context.newPage();
      const account = await asRealAccount(page, { policies: 1 });
      await page.goto("/covers/add");
      await expect(page.getByRole("heading", { name: "Can Knowvia read your policy?" })).toBeVisible();
      await measureScreen(page, "wizard step / consent", found);
      await page.getByRole("button", { name: "Yes, read my policy" }).click();

      await expect(page.getByRole("heading", { name: "Drop your policy PDF here." })).toBeVisible();
      await measureScreen(page, "wizard step / find", found);
      // The reading screen is held on one stage while it is measured, so a slow measurement never sees the next screen.
      account.pinStage("checking");
      await page.getByTestId("schedule-input").setInputFiles({ name: "schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%% synthetic schedule\n%%EOF\n") });

      await expect(page.locator('[data-screen="reading"]')).toBeVisible();
      await measureScreen(page, "wizard step / reading (checking)", found);
      account.pinStage("reading");
      await expect(page.locator('[data-stage="reading"]')).toBeVisible({ timeout: 15_000 });
      await measureScreen(page, "wizard step / reading (reading)", found);
      account.pinStage(null);

      await expect(page.getByRole("heading", { name: "Which plan is this?" })).toBeVisible({ timeout: 30_000 });
      await measureScreen(page, "wizard step / plan", found);
      await page.getByRole("radio").first().check();
      await page.getByRole("button", { name: /^Yes, it is/ }).click();

      await expect(page.getByRole("heading", { name: "Who is in your family?" })).toBeVisible();
      await measureScreen(page, "wizard step / family", found);
      await page.getByRole("button", { name: "Continue" }).click();

      await expect(page.getByText("Your cover is saved.")).toBeVisible();
      await measureScreen(page, "wizard step / done", found);
      await shot(page, "wizard-done");
    } finally {
      await context.close();
    }
  }
  expectNoFindings(found, "the wizard breaks symmetry or movement rules");
});

test("the pay screen is aligned and moves at both laptop sizes", async ({ page }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  await asRealAccount(page, { canAdd: false });
  const found: Sink = [];
  await atEveryLaptopSize(page, async () => {
    await page.goto("/covers/add");
    const consent = page.getByRole("button", { name: "Yes, read my policy" });
    const pay = page.getByTestId("pay-card");
    await expect(consent.or(pay)).toBeVisible();
    if (await consent.isVisible()) await consent.click();
    await expect(page.getByRole("button", { name: "Pay Rs 199" })).toBeVisible();
    await measureScreen(page, "pay screen", found);
    await shot(page, "pay");
  });
  expectNoFindings(found, "the pay screen breaks symmetry or movement rules");
});

test("the guidance screen is aligned and moves at both laptop sizes", async ({ browser }) => {
  test.setTimeout(SCREEN_TIMEOUT);
  const found: Sink = [];
  for (const size of LAPTOPS) {
    const context = await browser.newContext({ viewport: size, baseURL: `http://localhost:${process.env.KV_E2E_PORT ?? "3312"}` });
    try {
      const page = await context.newPage();
      await asRealAccount(page, { policies: 1, upload: "protected" });
      await page.goto("/covers/add");
      await page.getByRole("button", { name: "Yes, read my policy" }).click();
      await expect(page.getByRole("heading", { name: "Drop your policy PDF here." })).toBeVisible();
      await page.getByTestId("schedule-input").setInputFiles({ name: "locked.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%% synthetic locked schedule\n%%EOF\n") });
      await expect(page.locator('[data-state="failed"]')).toBeVisible({ timeout: 30_000 });
      await measureScreen(page, "guidance screen", found);
      await shot(page, "guidance");
    } finally {
      await context.close();
    }
  }
  expectNoFindings(found, "the guidance screen breaks symmetry or movement rules");
});

test("a tab, a pager and a switch each animate their new content", async ({ page }) => {
  test.setTimeout(120_000);
  await asRealAccount(page);
  await page.goto("/policies/h1");
  await expect(page.getByRole("heading", { name: "Example Health Plan 01", level: 1 })).toBeVisible();
  await page.waitForTimeout(600);

  const tab = await animationsAfterClick(page, '[role="tab"]:nth-of-type(2)', '[data-panel="waiting"]');
  expect(tab.found, "the new tab panel exists").toBe(true);
  expect(tab.names, "the new tab panel animates").toContain("kv-rise");
  expect(tab.ms, "the tab panel starts animating within 50ms").toBeLessThan(50);

  await page.getByRole("tab", { name: "Limits" }).click();
  await page.waitForTimeout(600);
  const pager = await animationsAfterClick(page, '[data-panel="limits"] button:not([disabled]):last-of-type', '[data-panel="limits"] ul');
  expect(pager.found, "the new page of facts exists").toBe(true);
  expect(pager.names, "the new page of facts animates").toContain("kv-rise");
  expect(pager.ms, "the page of facts starts animating within 50ms").toBeLessThan(50);

  await page.goto("/compare");
  await expect(page.getByTestId("compare-table")).toBeVisible();
  await page.waitForTimeout(600);
  const toggle = await animationsAfterClick(page, '[role="switch"]', '[data-testid="compare-table"] [data-enter]');
  expect(toggle.found, "the new compare rows exist").toBe(true);
  expect(toggle.names, "the new compare rows animate").toContain("kv-rise");
  expect(toggle.ms, "the compare rows start animating within 50ms").toBeLessThan(50);
});

test("moving between pages animates the new page", async ({ page }) => {
  test.setTimeout(120_000);
  await asRealAccount(page);
  await page.goto("/home");
  await expect(page.getByTestId("home-next")).toBeVisible();
  await page.waitForTimeout(600);
  // Every element that joins `main` records what it is animating the moment it appears.
  await page.evaluate(() => {
    const seen: { tag: string; names: string[] }[] = [];
    (window as unknown as { __kvArrivals: typeof seen }).__kvArrivals = seen;
    new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach((n) => {
        if (n instanceof HTMLElement && n.parentElement?.tagName === "MAIN") seen.push({ tag: n.tagName, names: n.getAnimations().map((a) => (a as CSSAnimation).animationName ?? "transition") });
      });
    }).observe(document.querySelector("main") as HTMLElement, { childList: true });
  });
  await page.getByRole("link", { name: "My policies", exact: true }).first().click();
  await expect(page.getByTestId("policy-card").first()).toBeVisible();
  const arrivals = await page.evaluate(() => (window as unknown as { __kvArrivals: { tag: string; names: string[] }[] }).__kvArrivals);
  expect(arrivals.length, "a new page joined main").toBeGreaterThan(0);
  expect(arrivals.some((a) => a.names.includes("kv-rise")), `the new page animates on arrival: ${JSON.stringify(arrivals)}`).toBe(true);
});

test("reduced motion keeps fades and drops transforms", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await asRealAccount(page);
  await page.goto("/policies/h1");
  await expect(page.getByRole("heading", { name: "Example Health Plan 01", level: 1 })).toBeVisible();
  await page.waitForTimeout(600);
  const tab = await animationsAfterClick(page, '[role="tab"]:nth-of-type(2)', '[data-panel="waiting"]');
  expect(tab.names, "a new panel fades in").toContain("kv-fade");
  expect(tab.names, "and does not rise").not.toContain("kv-rise");

  const link = page.getByRole("link", { name: "Ask about this policy" });
  const box = await link.boundingBox();
  if (!box) throw new Error("the Ask about this policy link has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(300);
  const pressed = await link.evaluate((el) => ({ transform: getComputedStyle(el).transform, opacity: getComputedStyle(el).opacity }));
  await page.mouse.move(0, 0);
  await page.mouse.up();
  expect(pressed.transform, "no transform while pressed").toBe("none");
  expect(Number(pressed.opacity), "pressed feedback is an opacity change").toBeLessThan(1);
});
