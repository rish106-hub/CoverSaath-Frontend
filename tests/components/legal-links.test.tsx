// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

import Privacy from "@/app/privacy/page";
import Terms from "@/app/terms/page";
import Contact from "@/app/contact/page";
import Refund from "@/app/cancellation-and-refund/page";
import Shipping from "@/app/shipping-and-exchange/page";

afterEach(cleanup);

describe("legal pages", () => {
  it.each([["Privacy", Privacy], ["Terms", Terms], ["Contact", Contact], ["Cancellation and refund policy", Refund], ["Shipping and exchange policy", Shipping]] as const)("%s page renders a heading", (title, Page) => {
    const { getByRole } = render(<Page />);
    expect(getByRole("heading", { name: title })).toBeTruthy();
  });
  it("refund page carries the pinned correction sentence and no contrast framing", () => {
    const { container } = render(<Refund />);
    const text = container.textContent ?? "";
    expect(text).toContain("We return it in full as a correction under section 6.");
    expect(text).not.toContain("not a refund");
  });
  it.each([["refund", Refund], ["shipping", Shipping]] as const)("%s page text has no contrast framing", (_name, Page) => {
    const { container } = render(<Page />);
    const text = container.textContent ?? "";
    expect(text).not.toContain(", not ");
    expect(text).not.toContain("instead");
  });
  it.each([["refund", Refund], ["shipping", Shipping]] as const)("%s page uses the legal contact email and never a personal address", (_name, Page) => {
    const { container } = render(<Page />);
    expect(container.innerHTML).toContain("policies@knowvia.in");
    expect(container.innerHTML).not.toContain("gmail");
  });
  it.each(["src/components/public/Landing.tsx", "src/components/public/SignIn.tsx", "src/components/access/AccessCard.tsx"])("%s has no dead # links", (f) => {
    expect(readFileSync(f, "utf8")).not.toMatch(/href="#"/);
  });
});
