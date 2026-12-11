// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/covers/declarations" }));
vi.mock("@/adapters", async () => {
  const { mockCovers } = await import("@/adapters/mock/covers");
  const { mockMembers } = await import("@/adapters/mock/scenarios");
  return { adapters: { covers: mockCovers, members: mockMembers } };
});
vi.hoisted(() => { process.env.NEXT_PUBLIC_ADAPTERS = "mock"; });

import { DeclarationsView } from "@/components/covers/DeclarationsView";
import { RealMoney } from "@/components/money/RealMoney";
import { mockCovers } from "@/adapters/mock/covers";
import { mockMembers } from "@/adapters/mock/scenarios";
import { backendCovers } from "@/adapters/covers";
import { DUE_STATES, type DeclarationView, type DueView, type PremiumView } from "@/adapters/covers-contract";
import { AdapterError } from "@/adapters/types";

const year = new Date().getFullYear();
const decl = (over: Partial<DeclarationView> = {}): DeclarationView => ({ id: "decl1", memberId: "m1", holdingId: "h1", kind: "habit", label: "Smokes occasionally", declaredOn: "2026-01-05", declaredToInsurer: true, revision: 3, ...over });
const prem = (over: Partial<PremiumView> = {}): PremiumView => ({ id: "pay1", holdingId: "h1", amountPaise: 1250000, paidOn: `${year}-02-10`, channel: "upi", paidVia: "self", ...over });
const due = (over: Partial<DueView> = {}): DueView => ({ id: "due1", holdingId: "h1", dueOn: "2027-02-10", amountPaise: 1250000, state: "expected", paidPaymentId: null, ...over });

function seedDeclarations(decls: DeclarationView[], pays: PremiumView[] = []) {
  vi.spyOn(mockMembers, "list").mockResolvedValue([{ id: "m1", name: "Asha", relation: "self", ageYears: 40, isOwner: true, isYou: true }]);
  vi.spyOn(mockCovers, "holdings").mockResolvedValue([{ id: "h1" } as never]);
  vi.spyOn(mockCovers, "declarations").mockResolvedValue(decls);
  vi.spyOn(mockCovers, "premiums").mockResolvedValue(pays);
}
function seedMoney(dues: DueView[], premiums: PremiumView[] = [prem()]) {
  vi.spyOn(backendCovers, "premiums").mockResolvedValue(premiums);
  vi.spyOn(backendCovers, "premiumDues").mockResolvedValue(dues);
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [{ id: "h1", summary: { productName: "Care Plus", insurerName: "Acme" } }], creationIssues: [] } as never);
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("declaration edit and delete", () => {
  it("edit sends the row revision as ifMatch and shows the saved row", async () => {
    seedDeclarations([decl()]);
    const update = vi.spyOn(mockCovers, "updateDeclaration").mockResolvedValue(decl({ label: "Quit smoking", revision: 4 }));
    render(<DeclarationsView />);
    fireEvent.click(await screen.findByRole("button", { name: /^Edit Asha/ }));
    fireEvent.change(screen.getByDisplayValue("Smokes occasionally"), { target: { value: "Quit smoking" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Declaration updated.")).toBeInTheDocument();
    expect(screen.getByText("Quit smoking")).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith("decl1", { label: "Quit smoking", declaredOn: "2026-01-05", declaredToInsurer: true, ifMatch: 3 });
  });

  it("a 409 reloads the list and shows the conflict message", async () => {
    seedDeclarations([decl()]);
    vi.spyOn(mockCovers, "updateDeclaration").mockRejectedValue(new AdapterError("REVISION_CONFLICT"));
    const list = vi.spyOn(mockCovers, "declarations");
    render(<DeclarationsView />);
    fireEvent.click(await screen.findByRole("button", { name: /^Edit Asha/ }));
    const callsBefore = list.mock.calls.length;
    list.mockResolvedValue([decl({ label: "Smokes daily", revision: 4 })]);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument();
    expect(await screen.findByText("Smokes daily")).toBeInTheDocument();
    expect(list.mock.calls.length).toBe(callsBefore + 1);
  });

  it("cancelling the delete confirm sends nothing, confirming deletes the row", async () => {
    seedDeclarations([decl()]);
    const del = vi.spyOn(mockCovers, "deleteDeclaration").mockResolvedValue(undefined);
    render(<DeclarationsView />);
    fireEvent.click(await screen.findByRole("button", { name: /^Delete Asha/ }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByText("Smokes occasionally")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Delete Asha/ }));
    expect(del).not.toHaveBeenCalled(); // first press only asks
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(screen.queryByText("Smokes occasionally")).toBeNull());
    expect(del).toHaveBeenCalledExactlyOnceWith("decl1");
  });
});

describe("premium delete", () => {
  it("asks once, cancel sends nothing, confirm deletes", async () => {
    seedDeclarations([], [prem()]);
    const del = vi.spyOn(mockCovers, "deletePremium").mockResolvedValue(undefined);
    render(<DeclarationsView />);
    fireEvent.click(await screen.findByRole("button", { name: /^Delete premium/ }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Delete premium/ }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(screen.queryByLabelText("Saved premiums")).toBeNull());
    expect(del).toHaveBeenCalledExactlyOnceWith("pay1");
  });
});

describe("dues on /money", () => {
  it("adds a due for the chosen policy", async () => {
    seedMoney([]);
    const add = vi.spyOn(backendCovers, "addPremiumDue").mockResolvedValue(due());
    render(<RealMoney />);
    const form = await screen.findByRole("form", { name: "Add a due date" });
    fireEvent.click(within(form).getByRole("button", { name: /Care Plus/ }));
    fireEvent.change(within(form).getByLabelText(/Due on/), { target: { value: "2027-03-01" } });
    fireEvent.change(within(form).getByLabelText(/Amount in rupees/), { target: { value: "12,500" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add due date" }));
    await waitFor(() => expect(add).toHaveBeenCalledWith({ holdingId: "h1", dueOn: "2027-03-01", amountPaise: 1250000 }));
  });

  it("mark paid stores the payment first, then pays the due with that payment id", async () => {
    seedMoney([due()]);
    const order: string[] = [];
    const addPremium = vi.spyOn(backendCovers, "addPremium").mockImplementation(async () => { order.push("addPremium"); return prem({ id: "pay-new" }); });
    const pay = vi.spyOn(backendCovers, "payPremiumDue").mockImplementation(async () => { order.push("payPremiumDue"); return due({ state: "paid", paidPaymentId: "pay-new" }); });
    render(<RealMoney />);
    fireEvent.click(await screen.findByRole("button", { name: /^Mark paid/ }));
    await waitFor(() => expect(pay).toHaveBeenCalled());
    expect(order).toEqual(["addPremium", "payPremiumDue"]);
    expect(addPremium).toHaveBeenCalledWith(expect.objectContaining({ holdingId: "h1", amountPaise: 1250000 }));
    expect(pay).toHaveBeenCalledWith("due1", { paymentId: "pay-new" });
  });

  it("when the pay call fails, retry calls only payPremiumDue", async () => {
    seedMoney([due()]);
    const addPremium = vi.spyOn(backendCovers, "addPremium").mockResolvedValue(prem({ id: "pay-new" }));
    const pay = vi.spyOn(backendCovers, "payPremiumDue").mockRejectedValueOnce(new AdapterError("BACKEND_UNREACHABLE"));
    render(<RealMoney />);
    fireEvent.click(await screen.findByRole("button", { name: /^Mark paid/ }));
    const retry = await screen.findByRole("button", { name: /^Retry/ });
    expect(screen.getByText(/Your payment is saved/)).toBeInTheDocument();
    pay.mockResolvedValue(due({ state: "paid", paidPaymentId: "pay-new" }));
    fireEvent.click(retry);
    await waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
    expect(addPremium).toHaveBeenCalledTimes(1);
    expect(pay).toHaveBeenLastCalledWith("due1", { paymentId: "pay-new" });
  });

  it.each([...DUE_STATES])("a %s due gets the right control", async (state) => {
    seedMoney([due({ state })]);
    render(<RealMoney />);
    await screen.findByText("Premiums due");
    const markPaid = screen.queryByRole("button", { name: /^Mark paid/ });
    if (state === "paid") expect(markPaid).toBeNull();
    else expect(markPaid).not.toBeNull();
  });
});
