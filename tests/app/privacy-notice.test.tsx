// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

import Privacy from "@/app/privacy/page";
import Contact from "@/app/contact/page";
import { PRIVACY_CONTACT } from "@/lib/privacy-contact";
import { PRIVACY_NOTICE, PRIVACY_NOTICE_VERSION } from "@/lib/privacy-notice";

afterEach(cleanup);

// Pinned by the plan (A4 C8): every provider that touches personal data is on the notice, nothing more, nothing less.
const PROCESSOR_IDS = [
  "aws", "sarvam", "google_gemini", "anthropic", "openai", "voyage", "gnani", "google_browser_speech", "posthog", "cloudflare", "vercel", "razorpay", "google_sign_in",
];

describe("N1 privacy page renders from the notice module", () => {
  it("lists exactly the pinned processor ids, once each", () => {
    const { container } = render(<Privacy />);
    const ids = [...container.querySelectorAll("[data-processor]")].map((el) => el.getAttribute("data-processor"));
    expect([...ids].sort()).toEqual([...PROCESSOR_IDS].sort());
    expect(PRIVACY_NOTICE.processors.map((p) => p.id).sort()).toEqual([...PROCESSOR_IDS].sort());
  });
  it("has a rights section, a withdraw section, a retention section and the grievance email", () => {
    const { container } = render(<Privacy />);
    for (const key of ["rights", "withdraw", "retention", "transfers", "grievance"]) {
      const section = container.querySelector(`[data-section="${key}"]`);
      expect(section, key).not.toBeNull();
      expect((section!.textContent ?? "").trim().length, key).toBeGreaterThan(0);
    }
    expect(container.querySelectorAll('[data-section="rights"] li').length).toBe(PRIVACY_NOTICE.rights.length);
    expect(container.querySelector('[data-section="grievance"]')!.textContent).toContain(PRIVACY_CONTACT.email);
  });
  it("names every processor with a role and a region, and Sarvam's retained copy", () => {
    for (const p of PRIVACY_NOTICE.processors) {
      expect(p.name.length, p.id).toBeGreaterThan(0);
      expect(p.role.length, p.id).toBeGreaterThan(0);
      expect(p.region.length, p.id).toBeGreaterThan(0);
    }
    expect(PRIVACY_NOTICE.processors.find((p) => p.id === "aws")!.region).toContain("ap-southeast-2");
    expect(PRIVACY_NOTICE.processors.find((p) => p.id === "sarvam")!.region).toMatch(/copy may stay/i);
  });
  it("shows no legal or draft label on screen", () => {
    const { container } = render(<Privacy />);
    expect(container.textContent).not.toMatch(/legal review|draft/i);
    expect(PRIVACY_NOTICE.version).toBe(PRIVACY_NOTICE_VERSION);
  });
});

describe("N2 contact page", () => {
  it("shows the grievance officer title and email from the one constant", () => {
    const { container, getByRole } = render(<Contact />);
    expect(container.textContent).toContain(PRIVACY_CONTACT.officerTitle);
    expect(getByRole("link", { name: PRIVACY_CONTACT.email }).getAttribute("href")).toBe(`mailto:${PRIVACY_CONTACT.email}`);
  });
});
