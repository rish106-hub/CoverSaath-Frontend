// @vitest-environment jsdom
// Home rebuild (T3, reshaped by R3d): one focal card, then at most two cards. Real-account Home rendered against stubbed backend reads.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { backendCovers } from "@/adapters/covers";
import type { FactView, HoldingView } from "@/adapters/covers-contract";
import { RealHome } from "@/components/cover-real/RealHome";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const fact = (o: Partial<FactView> & { factKey: string }): FactView => ({ status: "extracted_unverified", alternatives: [], checkWithInsurer: false, sources: [], ...o });
const SUMMARY: HoldingView["summary"] = {
  insurerName: "Example Insurer", productName: "Example Health Plan 01",
  sumInsured: { factKey: "sum_insured", value: { amountMinor: 100000000, currency: "INR" }, status: "extracted_unverified" },
  policyPeriod: null, premium: null,
};
const holding = (id: string): HoldingView => ({ id, documentId: `d-${id}`, kind: "policy_wording", status: "ready", summary: SUMMARY });
const RENEWAL = fact({ factKey: "renewal_date", value: "2027-03-14", unit: "iso_date" });
const OTHER = fact({ factKey: "room_rent_limit", value: 500000, unit: "paise", valueType: "number" });

function stub(facts: FactView[], holdings: HoldingView[] = [holding("h1"), holding("h2")]) {
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings, creationIssues: [] });
  vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "ready", facts, unknownKeys: [] });
  vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
}
const fixtureA = () => stub([RENEWAL, OTHER]);
const fixtureB = () => stub([OTHER]);
// One holding: Today shows a single policy card and no Ask card (ARCH-DS T-DS5).
const fixtureOne = () => stub([RENEWAL, OTHER], [holding("h1")]);

describe("Home tiles (T3)", () => {
  it("order on Home: focal card first, then the policy cards", async () => {
    fixtureA();
    render(<RealHome />);
    const policies = await screen.findAllByTestId("home-policy");
    const focal = screen.getByTestId("today-focal");
    expect(focal.compareDocumentPosition(policies[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Your next renewal.")).toBeNull();
    expect(screen.queryByText("Your next step")).toBeNull();
  });

  it("policy cards show values", async () => {
    fixtureA();
    render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(screen.getAllByTestId("home-policy")).toHaveLength(2);
    expect(screen.getAllByTestId("home-policy")[0]).toHaveTextContent("₹10,00,000");
    expect(screen.queryByTestId("home-renewal")).toBeNull();
  });

  it("a policy without a renewal date shows no invalid text", async () => {
    fixtureB();
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(container.textContent).not.toMatch(/Invalid Date|undefined|null/);
  });

  it("one policy shows no Ask card and no prompt links", async () => {
    fixtureOne();
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(screen.queryByText("Ask about your cover")).toBeNull();
    expect(container.querySelectorAll('a[href^="/chat?q="]')).toHaveLength(0);
  });

  it("no policy cards in article form on Home", async () => {
    fixtureA();
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(container.querySelectorAll("article")).toHaveLength(0);
    expect(container.querySelectorAll('article[class*="policyCard"]')).toHaveLength(0);
    expect(screen.queryByText("Your policies")).toBeNull();
    expect(screen.queryByText("All policies")).toBeNull();
  });

  it("no next-step button on Home", async () => {
    fixtureA();
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(screen.queryByTestId("home-next")).toBeNull();
    expect(container.querySelectorAll('[data-ctl="primary"]').length).toBeLessThanOrEqual(1);
  });
});
