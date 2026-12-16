// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { adapters } from "@/adapters";
import { backendCovers } from "@/adapters/covers";
import { invalidateMe } from "@/components/shell/useMe";
import CompareP from "@/app/(app)/compare/page";
import StressP from "@/app/(app)/stress-test/page";
import ReviewP from "@/app/(app)/review/page";
import { estimate } from "@/lib/real-cover";

const me = (source: "backend" | "demo") => ({ householdId: "h", householdName: "H", owner: { id: "o", displayName: "Owner" }, source });
const money = (r: number) => ({ amountMinor: r * 100, currency: "INR" });
const holding = (id: string, si: number, status = "ready") => ({ id, status, summary: { insurerName: "Test Insurer", productName: `Plan ${id}`, wordingState: "missing", sumInsured: { status: "extracted_unverified", value: money(si) }, policyPeriod: null, premium: null } });
const fact = (factKey: string, value: unknown, unit: string, extra = {}) => ({ factKey, status: "extracted_unverified", value, unit, group: "limits", sources: [], alternatives: [], checkWithInsurer: false, ...extra });

beforeEach(() => { window.sessionStorage.clear(); invalidateMe(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function real(holdings: unknown[], facts: unknown[] = [], conflicts: unknown[] = []) {
  vi.spyOn(adapters.household, "me").mockResolvedValue(me("backend"));
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings, creationIssues: [] } as never);
  vi.spyOn(backendCovers, "holdings").mockResolvedValue(holdings as never);
  vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "a", status: "ready", facts, unknownKeys: [] } as never);
  vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "a", status: "ready", conflicts } as never);
}

describe("estimate", () => {
  it("applies co-pay and the sum insured", () => {
    expect(estimate(300000, 500000, null).youPay).toBe(0);
    expect(estimate(300000, 500000, 20).youPay).toBe(60000);
    expect(estimate(700000, 500000, null).youPay).toBe(200000);
  });

  it("applies co-pay to the covered portion before computing over-SI excess", () => {
    const res = estimate(1500000, 1000000, 10);
    expect(res).toMatchObject({ insurerPays: 900000, youPay: 600000, limited: true });
    expect(res.lines).toEqual([
      { title: "Hospital bill", value: 1500000, kind: "bill" },
      { title: "Your co-pay, 10%", value: 100000, kind: "cut" },
      { title: "Above the sum insured", value: 500000, kind: "cut" },
      { title: "Insurer pays", value: 900000, kind: "pay" },
    ]);

    expect(estimate(600000, 500000, 20)).toMatchObject({ insurerPays: 400000, youPay: 200000, limited: true });
    expect(estimate(500000, 500000, 10)).toMatchObject({ insurerPays: 450000, youPay: 50000, limited: false });
  });
});

describe("real compare / stress / review", () => {
  it("empty real account keeps a clean empty state, no mock", async () => {
    real([]);
    const { container } = render(<CompareP />);
    expect(await screen.findByTestId("empty-state")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Meera|Kaveri|Meridian/);
  });
  it("compare shows the real policies side by side and persists the diff filter", async () => {
    real([holding("a", 500000), holding("b", 1000000)], [fact("room_rent_limit", 500000, "paise")]);
    const { container } = render(<CompareP />);
    expect(await screen.findByText(/Plan a/)).toBeInTheDocument();
    expect(screen.getByText(/Plan b/)).toBeInTheDocument();
    expect(screen.getByText("Only what differs")).toBeInTheDocument();
    expect(container.textContent).toMatch(/₹5,00,000/);
    expect(container.textContent).not.toMatch(/Meera|Kaveri|Meridian/);
    fireEvent.click(screen.getByRole("switch", { name: "Only what differs" }));
    expect(screen.getByRole("switch", { name: "Only what differs" }).getAttribute("aria-checked")).toBe("true");
    cleanup();
    invalidateMe();
    real([holding("a", 500000), holding("b", 1000000)], [fact("room_rent_limit", 500000, "paise")]);
    render(<CompareP />);
    expect((await screen.findByRole("switch", { name: "Only what differs" })).getAttribute("aria-checked")).toBe("true");
  });
  it("stress test works out who pays from the real sum insured", async () => {
    real([holding("a", 500000)], [fact("co_pay", 20, "percent")]);
    const { container } = render(<StressP />);
    fireEvent.change(await screen.findByLabelText(/Hospital bill/), { target: { value: "600000" } });
    expect(screen.getByTestId("you-pay").textContent).toBe("₹2,00,000");
    expect(screen.getByRole("status").textContent).toMatch(/₹1,00,000/);
    expect(screen.getByRole("status").textContent).toMatch(/₹4,00,000/);
    expect(container.textContent).not.toMatch(/Meera|Father|Pune/);
  });
  it("stress test persists selected policy and bill across remount, falling back when stored pick is gone", async () => {
    real([holding("a", 500000), holding("b", 1000000)], [fact("co_pay", 10, "percent")]);
    render(<StressP />);
    fireEvent.click(await screen.findByRole("button", { name: "Plan b" }));
    fireEvent.change(screen.getByLabelText(/Hospital bill/), { target: { value: "500000" } });
    cleanup();
    invalidateMe();
    real([holding("a", 500000), holding("b", 1000000)], [fact("co_pay", 10, "percent")]);
    render(<StressP />);
    expect((await screen.findByRole("button", { name: "Plan b" })).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText(/Hospital bill/) as HTMLInputElement).value).toBe("5,00,000");

    cleanup();
    invalidateMe();
    real([holding("a", 500000)], [fact("co_pay", 10, "percent")]);
    render(<StressP />);
    expect(await screen.findByText("Plan a")).toBeInTheDocument();
  });
  it("review lists real open conflicts and links to settle them", async () => {
    real([holding("a", 500000, "conflicts")], [], [{ id: "c1", factKey: "room_rent_limit", resolution: "pending", reason: "x", candidates: [], checkWithInsurer: false }]);
    render(<ReviewP />);
    const link = await screen.findByRole("link", { name: "Decide" });
    expect(link.getAttribute("href")).toBe("/covers/review?holding=a");
    expect(screen.getByText(/Room rent limit/)).toBeInTheDocument();
  });
  it("demo session still gets the demo pages", async () => {
    vi.spyOn(adapters.household, "me").mockResolvedValue(me("demo"));
    render(<ReviewP />);
    expect((await screen.findAllByText(/Knowvia handled/)).length).toBeGreaterThan(0);
  });
});
