// @vitest-environment jsdom
// Home: greeting, one focal card from Today, then at most two cards. Real-account Home against stubbed backend reads.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { adapters } from "@/adapters";
import { backendCovers } from "@/adapters/covers";
import { AdapterError } from "@/adapters/types";
import type { FactView, HoldingView } from "@/adapters/covers-contract";
import { RealHome } from "@/components/cover-real/RealHome";
import { HomeGreeting } from "@/components/shell/HomeGreeting";

const me = vi.hoisted(() => ({ state: { status: "ready", me: { owner: { displayName: "Asha Example" } } } as unknown }));
vi.mock("@/components/shell/useMe", () => ({ useMe: () => ({ state: me.state, retry: vi.fn() }), invalidateMe: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const fact = (o: Partial<FactView> & { factKey: string }): FactView => ({ status: "extracted_unverified", alternatives: [], checkWithInsurer: false, sources: [], ...o });
const WITH_SUM: HoldingView["summary"] = {
  insurerName: "Example Insurer", productName: "Example Health Plan 01",
  sumInsured: { factKey: "sum_insured", value: { amountMinor: 100000000, currency: "INR" }, status: "extracted_unverified" },
  policyPeriod: null, premium: null,
};
const NO_SUM: HoldingView["summary"] = { insurerName: "Example Insurer", productName: "Example Health Plan 01", sumInsured: null, policyPeriod: null, premium: null };
const holding = (id: string, summary = WITH_SUM): HoldingView => ({ id, documentId: `d-${id}`, kind: "policy_wording", status: "ready", summary });
const RENEWAL = fact({ factKey: "renewal_date", value: "2027-03-14", unit: "iso_date" });
const OTHER = fact({ factKey: "room_rent_limit", value: 500000, unit: "paise", valueType: "number" });

function stub(holdings: HoldingView[], facts: FactView[] = [OTHER]) {
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings, creationIssues: [] });
  vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "ready", facts, unknownKeys: [] });
  vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
  // The focal card reads its own adapters; a failed read makes it fall back to the Ask kind.
  vi.spyOn(adapters.coverProfile, "get").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE", true));
  vi.spyOn(adapters.members, "list").mockResolvedValue([]);
}
const focalReady = () => waitFor(() => expect(screen.getByTestId("today-focal").getAttribute("data-kind")).not.toBe("loading"));

describe("Home (R3d)", () => {
  it("one ready policy shows one focal card, no headline, no renewal card, no next-step card", async () => {
    stub([holding("h1")], [RENEWAL]);
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    await focalReady();
    expect(screen.getAllByTestId("today-focal")).toHaveLength(1);
    expect(screen.queryByTestId("home-cover")).toBeNull();
    expect(screen.queryByTestId("home-renewal")).toBeNull();
    expect(screen.queryByTestId("home-next")).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: /of health cover|policies on Knowvia|on Knowvia/ })).toBeNull();
    expect(screen.queryByText("Your next step")).toBeNull();
    // The greeting is a plain line (the space header owns the h1), so the focal card comes first, then the cards row.
    const order = Array.from(container.querySelectorAll('h1, [data-testid="today-focal"], [data-testid="home-policy"]')).map((n) => n.getAttribute("data-testid") ?? n.tagName);
    expect(order).toEqual(["today-focal", "home-policy"]);
    // One policy: the row holds the policy card only; Today has no Ask card (ARCH-DS T-DS5).
    expect(screen.getAllByTestId("home-policy")).toHaveLength(1);
    expect(screen.queryByText("What are my waiting periods?")).toBeNull();
    // The focal card may link to chat itself (pick-focal.ts Ask kind); the cards row must not.
    const rowLinks = Array.from(container.querySelectorAll('a[href^="/chat?q="]')).filter((l) => !l.closest('[data-testid="today-focal"]'));
    expect(rowLinks).toHaveLength(0);
  });

  it("the focal card renders for the Ask kind too", async () => {
    stub([holding("h1")]);
    render(<RealHome />);
    await focalReady();
    expect(screen.getByTestId("today-focal").getAttribute("data-kind")).toBe("ask");
  });

  it("home has no button elements, so links are the only actions", async () => {
    stub([holding("h1")]);
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("each of the first two policies is a card that links to its page", async () => {
    stub([holding("h1"), holding("h2")]);
    render(<RealHome />);
    const cards = await screen.findAllByTestId("home-policy");
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => c.getAttribute("href"))).toEqual(["/policies/h1", "/policies/h2"]);
    expect(cards[0]).toHaveAttribute("aria-label", "Example Health Plan 01");
    expect(cards[0]).toHaveTextContent("Example Insurer");
    expect(cards[0]).toHaveTextContent("₹10,00,000");
    expect(cards[0].querySelector('[data-kind="ok"]')).toHaveTextContent("Read and ready");
    expect(cards[0]).not.toHaveTextContent("more");
    // Two policies leave no room for the Ask card: its prompts are not on the page,.
    expect(screen.queryByRole("link", { name: "What are my waiting periods?" })).toBeNull();
  });

  it("a third policy shows and 1 more on the second card", async () => {
    stub([holding("h1"), holding("h2"), holding("h3")]);
    render(<RealHome />);
    const cards = await screen.findAllByTestId("home-policy");
    expect(cards).toHaveLength(2);
    expect(cards[1]).toHaveTextContent("and 1 more");
    expect(cards[0]).not.toHaveTextContent("and 1 more");
  });

  it("no prompt links to chat on Today", async () => {
    stub([holding("h1")]);
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    // The focal card may link to chat itself (pick-focal.ts Ask kind); the cards row must not.
    // This covers both the link check and the "Ask about your cover" text check below.
    const rowLinks = Array.from(container.querySelectorAll('a[href^="/chat?q="]')).filter((l) => !l.closest('[data-testid="today-focal"]'));
    expect(rowLinks).toHaveLength(0);
    const askCardsOutsideFocal = screen
      .queryAllByText("Ask about your cover")
      .filter((el) => !el.closest('[data-testid="today-focal"]'));
    expect(askCardsOutsideFocal).toHaveLength(0);
  });

  it("home has no Soon tile and no Cover per person", async () => {
    stub([holding("h1")]);
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(container).not.toHaveTextContent("Cover per person");
    expect(container).not.toHaveTextContent("Soon");
    expect(container).not.toHaveTextContent("Your cover at a glance");
    expect(container.querySelector('[aria-disabled="true"]')).toBeNull();
  });

  it("loading, error and empty states are unchanged", async () => {
    stub([]);
    const empty = render(<RealHome />);
    expect(empty.container.textContent).toContain("Loading");
    expect(await screen.findByTestId("empty-state")).toHaveTextContent("Add your first policy");
    expect(screen.getByRole("link", { name: "Add a policy" })).toHaveAttribute("href", "/covers/add");
    empty.unmount();
    vi.spyOn(backendCovers, "holdingsView").mockRejectedValue(new AdapterError("HOLDINGS_DISABLED"));
    render(<RealHome />);
    expect(await screen.findByTestId("real-error")).toHaveTextContent("Cover details are not switched on yet.");
  });

  it("the greeting has no date line", async () => {
    const { container } = render(<HomeGreeting />);
    const h1 = await screen.findByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent(/^Good (morning|afternoon|evening), Asha\.$/);
    expect(container.textContent).not.toMatch(/(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/);
    expect(container.querySelector(".k-no-fade")).not.toBeNull();
  });

  it("HomeGreeting loading state with size=line renders a span shimmer inside <p> with zero div descendants", () => {
    const prev = me.state;
    me.state = { status: "loading" };
    try {
      const { container } = render(<HomeGreeting size="line" />);
      const p = container.querySelector("p");
      expect(p).not.toBeNull();
      expect(p?.querySelectorAll("div")).toHaveLength(0);
      expect(p?.querySelector('span[aria-hidden="true"]')).not.toBeNull();
    } finally {
      me.state = prev;
    }
  });

  it("RealHome renders insurer logo when logoFiles matches and falls back otherwise", async () => {
    const SLUG = "hdfc-ergo-general-insurance-company-ltd";
    const hdfc = holding("h1", { ...WITH_SUM, insurerName: "HDFC ERGO General Insurance Company Ltd." });
    const other = holding("h2", WITH_SUM);
    stub([hdfc, other]);
    render(<RealHome logoFiles={{ [SLUG]: `insurer-${SLUG}.svg` }} />);
    const cards = await screen.findAllByTestId("home-policy");
    expect(cards[0].querySelector("img")?.getAttribute("src")).toBe(`/logos/insurer-${SLUG}.svg`);
    expect(cards[1].querySelector("img")).toBeNull();
    expect(cards[1]).toHaveTextContent("E");
  });
});
