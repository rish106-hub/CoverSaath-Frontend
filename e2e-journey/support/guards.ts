// Journey harness guards. They exist so a paid run can never leak: the browser must only talk to the app's own origin and Razorpay
// (never the backend directly, over HTTP or WebSocket), and the first unexpected 4xx from the app's own API stops the whole run by
// writing a STOP file and closing the browser context.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

export const STOP_FILE = path.join("test-results", "journey", "STOP");
const RAZORPAY_HOSTS = ["checkout.razorpay.com", "api.razorpay.com"];
// 401 and 404 are answers the app handles itself; 402 is allowed only while the payment step expects it.
const HANDLED_STATUSES = [401, 404];

export type Guards = {
  /** Allow the payment-required answer (402) while a payment step is running. */
  expectPaymentRequired(on: boolean): void;
  /** Throws the recorded JOURNEY_STOP error, if any. Call it at the end of every step. */
  assertNotStopped(): void;
  /** Requests and sockets that were blocked because they left the allowed hosts. */
  blockedRequests(): string[];
};

function hostAllowed(host: string, appHost: string): boolean {
  return host === appHost || RAZORPAY_HOSTS.includes(host) || host.endsWith(".razorpay.com");
}

export async function attachGuards(page: Page, backendOrigin: string): Promise<Guards> {
  const backendHost = new URL(backendOrigin).host;
  const appHost = `localhost:${process.env.KV_E2E_PORT ?? "3313"}`;
  const blocked: string[] = [];
  let paymentRequiredExpected = false;
  let stopError: Error | null = null;
  const context = page.context();

  // Context level, so popups (Razorpay bank page) and every later page are covered too.
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    // data:, blob: and about: URLs carry no host and never leave the browser.
    if (url.protocol !== "http:" && url.protocol !== "https:") return route.continue();
    if (url.host === backendHost || !hostAllowed(url.host, appHost)) {
      blocked.push(`${url.host}${url.pathname}`);
      return route.abort();
    }
    return route.continue();
  });

  // The dev server's own hot-reload socket stays allowed; any other socket is closed and recorded.
  await context.routeWebSocket(/.*/, (ws) => {
    const url = new URL(ws.url());
    if (url.host === backendHost || !hostAllowed(url.host, appHost)) {
      blocked.push(`ws:${url.host}${url.pathname}`);
      void ws.close();
      return;
    }
    ws.connectToServer();
  });

  page.on("response", (response) => {
    if (stopError) return;
    const url = new URL(response.url());
    if (url.host !== appHost || !url.pathname.startsWith("/api/app/")) return;
    const status = response.status();
    if (status < 400 || status > 499) return;
    if (HANDLED_STATUSES.includes(status)) return;
    if (status === 402 && paymentRequiredExpected) return;
    // The body is never read or logged: only status and path.
    mkdirSync(path.dirname(STOP_FILE), { recursive: true });
    writeFileSync(STOP_FILE, `${status} ${url.pathname}\n`);
    stopError = new Error(`JOURNEY_STOP: ${status} ${url.pathname}`);
    // Fail at once: closing the context makes the running step throw instead of carrying on against the backend.
    void context.close();
  });

  return {
    expectPaymentRequired(on) { paymentRequiredExpected = on; },
    assertNotStopped() { if (stopError) throw stopError; },
    blockedRequests: () => blocked,
  };
}

/** Run after each test: nothing may have been blocked and no STOP error may be pending. The STOP error is raised first so it is the reported cause. */
export function assertGuardsClean(guards: Guards): void {
  guards.assertNotStopped();
  expect(guards.blockedRequests()).toEqual([]);
}
