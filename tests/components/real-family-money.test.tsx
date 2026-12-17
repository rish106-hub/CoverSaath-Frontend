// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { backendCovers } from "@/adapters/covers";
import { backendUploads } from "@/adapters/uploads";
import { realDocuments } from "@/adapters/real-documents";
import { adapters } from "@/adapters";

vi.mock("@/components/shell", () => ({ FamilyOwner: () => <div data-testid="owner-card" /> }));
import { RealFamily } from "@/components/family/RealFamily";
import { RealMoney } from "@/components/money/RealMoney";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("real family, money, documents", () => {
  it("family shows stored members, no invites", async () => {
    vi.spyOn(adapters.members, "list").mockResolvedValue([
      { id: "o", name: "Owner One", relation: null, ageYears: null, isOwner: true, isYou: true },
      { id: "m1", name: "Asha Test", relation: "Spouse", ageYears: 34, isOwner: false, isYou: false },
    ]);
    render(<RealFamily />);
    expect(await screen.findByText("Asha Test")).toBeInTheDocument();
    expect(screen.queryByText("Family on Knowvia")).toBeNull();
  });
  it("money shows real dues and premiums, no mock receipts", async () => {
    vi.spyOn(backendCovers, "premiums").mockResolvedValue([
      { id: "p1", holdingId: "h1", amountPaise: 1250000, paidOn: `${new Date().getFullYear()}-02-10`, channel: "upi", paidVia: "self" },
      { id: "p2", holdingId: "h1", amountPaise: 600000, paidOn: `${new Date().getFullYear()}-01-09`, channel: "card", paidVia: "agent" },
      { id: "p3", holdingId: "h1", amountPaise: 300000, paidOn: `${new Date().getFullYear()}-01-05`, channel: "salary_deduction", paidVia: "employer" },
      { id: "p4", holdingId: "h1", amountPaise: 200000, paidOn: `${new Date().getFullYear()}-01-01`, channel: "netbanking", paidVia: "bank" },
    ]);
    vi.spyOn(backendCovers, "premiumDues").mockResolvedValue([
      { id: "d-exp", holdingId: "h1", dueOn: "2027-02-10", amountPaise: 1250000, state: "expected" },
      { id: "d-over", holdingId: "h1", dueOn: "2026-04-01", amountPaise: 500000, state: "overdue" },
    ]);
    vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [], creationIssues: [] });
    render(<RealMoney />);
    expect(await screen.findByText("Premiums due")).toBeInTheDocument();
    expect(screen.getAllByText("₹12,500").length).toBeGreaterThan(0);
    expect(screen.getByText("10 Feb 2027")).toBeInTheDocument();
    expect(screen.getByText("1 Apr 2026")).toBeInTheDocument();
    expect(screen.queryByText("2027-02-10")).toBeNull();
    expect(screen.getByText("Paid directly")).toBeInTheDocument();
    expect(screen.getByText("Through agent")).toBeInTheDocument();
    expect(screen.getByText("Employer")).toBeInTheDocument();
    expect(screen.getByText("Bank auto-debit")).toBeInTheDocument();
    // Overdue due renders ahead of expected due.
    const dueButtons = screen.getAllByRole("button", { name: /^Mark paid:/ });
    expect(dueButtons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Mark paid: Your policy due 2026-04-01",
      "Mark paid: Your policy due 2027-02-10",
    ]);
    expect(screen.queryByText(/Gmail/)).toBeNull();
  });
  it("money with no payments or dues still offers to add a due date", async () => {
    vi.spyOn(backendCovers, "premiums").mockResolvedValue([]);
    vi.spyOn(backendCovers, "premiumDues").mockResolvedValue([]);
    vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [{ id: "h1", summary: { productName: "Care Plus", insurerName: "Acme" } }], creationIssues: [] } as never);
    render(<RealMoney />);
    expect(await screen.findByText("No money activity yet")).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Add a due date" })).toBeInTheDocument();
  });
  it("documents list maps stored documents", async () => {
    vi.spyOn(backendUploads, "list").mockResolvedValue({ consent: true, largeUpload: false, policyType: null, documents: [
      { id: "d1", kind: "policy_schedule", sizeBytes: 1, uploadedAt: "2026-11-01T00:00:00Z", steps: { uploaded: "done", scanned: "done", reading: "done", structured: "done" }, note: null, busy: false },
    ] });
    expect(await realDocuments.list()).toEqual([{ id: "d1", name: "Policy schedule · 2026-11-01", status: "read" }]);
  });
});
