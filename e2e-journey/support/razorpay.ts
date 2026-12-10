// Razorpay test Checkout driver for journey step A9. Every locator is one exported const so the T0.6 run can correct a wrong
// one in this file alone. The labels below are not yet confirmed against the live Checkout; T0.6 is where they get proved.
import type { FrameLocator, Locator, Page } from "@playwright/test";

export const CHECKOUT_FRAME_SELECTOR = "iframe.razorpay-checkout-frame";

export const checkoutFrame = (page: Page): FrameLocator => page.frameLocator(CHECKOUT_FRAME_SELECTOR);
export const CARD_METHOD = (frame: FrameLocator): Locator => frame.getByRole("button", { name: /card/i }).first();
export const CARD_NUMBER = (frame: FrameLocator): Locator => frame.getByLabel("Card number");
export const CARD_EXPIRY = (frame: FrameLocator): Locator => frame.getByLabel(/expiry/i);
export const CARD_CVV = (frame: FrameLocator): Locator => frame.getByLabel("CVV");
export const PAY_BUTTON = (frame: FrameLocator): Locator => frame.getByRole("button", { name: /^pay/i });
// The test bank page opens as a popup window and offers Success and Failure.
export const BANK_SUCCESS = (bank: Page): Locator => bank.getByRole("button", { name: "Success" });

export const TEST_CARD = { number: "4111 1111 1111 1111", cvv: "123" } as const;

/** Any future expiry works for the test card; five years ahead never rolls over during a run. */
export function futureExpiry(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const year = String((now.getFullYear() + 5) % 100).padStart(2, "0");
  return `${month}/${year}`;
}

/** Watches the page console for the browser refusing the payment feature, so the step can fail with a precise reason. */
function watchPermissionsPolicy(page: Page): () => boolean {
  let blocked = false;
  page.on("console", (msg) => {
    if (/permissions policy|permissions-policy/i.test(msg.text()) && /payment/i.test(msg.text())) blocked = true;
  });
  return () => blocked;
}

/** Drives test Checkout with the test card and the bank page "Success" button. Call right after clicking the app's Pay button. */
export async function payWithTestCard(page: Page): Promise<void> {
  const policyBlocked = watchPermissionsPolicy(page);
  const frame = checkoutFrame(page);
  try {
    await frame.locator("body").waitFor({ state: "visible", timeout: 30_000 });
  } catch {
    if (policyBlocked()) throw new Error("PERMISSIONS_POLICY_PAYMENT");
    throw new Error("RAZORPAY_CHECKOUT_NOT_SHOWN");
  }
  if (policyBlocked()) throw new Error("PERMISSIONS_POLICY_PAYMENT");
  if (await CARD_METHOD(frame).isVisible().catch(() => false)) await CARD_METHOD(frame).click();
  await CARD_NUMBER(frame).fill(TEST_CARD.number);
  await CARD_EXPIRY(frame).fill(futureExpiry());
  await CARD_CVV(frame).fill(TEST_CARD.cvv);
  const popup = page.waitForEvent("popup", { timeout: 30_000 }).catch(() => null);
  await PAY_BUTTON(frame).click();
  const bank = await popup;
  if (bank) {
    await bank.waitForLoadState("domcontentloaded");
    await BANK_SUCCESS(bank).click();
  } else {
    // Some test flows render the bank page inside Checkout instead of a popup.
    await frame.getByRole("button", { name: "Success" }).click();
  }
}
