// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/policies/h1" }));
vi.mock("@/components/shell", () => ({
  FamilyOwner: () => <div data-testid="owner-card" />,
  invalidateMe: vi.fn(),
  useMe: () => ({ state: { status: "ready", me: { householdId: "h", householdName: "H", owner: { id: "o", displayName: "Owner" }, source: "backend" } }, retry: vi.fn() }),
}));

import { adapters } from "@/adapters";
import { AdapterError } from "@/adapters/types";
import { PassageSearch } from "@/components/cover-real/PassageSearch";
import { RealFamily } from "@/components/family/RealFamily";
import { YourDataView } from "@/components/privacy/YourDataView";
import { RealStress } from "@/components/cover-real/RealStress";
import { backendCovers } from "@/adapters/covers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("live UX, formatting, logo, and alignment fixes", () => {
  it("PassageSearch stays mounted with a status message when NOT_FOUND is returned", async () => {
    vi.spyOn(adapters.evidence, "holdingPassages").mockRejectedValueOnce(new AdapterError("NOT_FOUND"));
    render(<PassageSearch holdingId="h1" />);
    const input = screen.getByLabelText("Search the policy wording");
    fireEvent.change(input, { target: { value: "waiting" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Word search isn't ready for this policy yet.")).toBeInTheDocument();
    expect(screen.getByLabelText("Search the policy wording")).toBeDisabled();
  });

  it("RealFamily normalizes ALL-CAPS member names into Title Case inside card footers", async () => {
    vi.spyOn(adapters.members, "list").mockResolvedValue([
      { id: "o1", name: "Owner One", relation: null, ageYears: null, isOwner: true, isYou: true },
      { id: "m1", name: "RAMKRISHNA DEWAN", relation: "Father", ageYears: 62, isOwner: false, isYou: false },
    ]);
    render(<RealFamily />);
    expect(await screen.findByText("Ramkrishna Dewan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notes and contacts for Ramkrishna Dewan" })).toBeInTheDocument();
  });

  it("YourDataView maps google-gemini, anthropic, openai and formats ALL-CAPS member chips", async () => {
    vi.spyOn(adapters.privacy, "listConsents").mockResolvedValue([
      { id: "c1", purpose: "ai_chat", label: "Cover assistant", recipients: ["google-gemini", "anthropic", "openai"], grantedAt: "2026-12-01T00:00:00Z" },
    ]);
    vi.spyOn(adapters.privacy, "analytics").mockResolvedValue("granted");
    vi.spyOn(adapters.members, "list").mockResolvedValue([
      { id: "m1", name: "SUDESHNA DEWAN", relation: "Mother", ageYears: 58, isOwner: false, isYou: false },
    ]);
    render(<YourDataView />);
    expect(await screen.findByText(/Google Gemini, Anthropic, OpenAI/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Sudeshna Dewan" })).toBeInTheDocument();
  });

  it("RealStress shows a 4th dynamic over-cap quick chip when sum insured >= 15,00,000", async () => {
    vi.spyOn(backendCovers, "holdings").mockResolvedValue([{
      id: "h1", documentId: "d1", kind: "policy_schedule", status: "ready",
      summary: {
        insurerName: "Example", productName: "Optima",
        sumInsured: { factKey: "sum_insured", value: { amountMinor: 150000000, currency: "INR" }, status: "user_confirmed" },
        policyPeriod: null, premium: null,
      },
    }]);
    vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "ready", facts: [], unknownKeys: [] });
    render(<RealStress />);
    expect(await screen.findByRole("button", { name: "₹25,00,000" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "₹25,00,000" }));
    expect(screen.getByTestId("you-pay").textContent).toBe("₹10,00,000");
  });
});
