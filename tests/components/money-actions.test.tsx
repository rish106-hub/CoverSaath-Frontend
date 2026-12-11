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

describe("Add a due date pre-fill from the policy", () => {
  const period = (startIso: string) => ({ factKey: "policy_period", value: { startIso, endIso: "2027-06-16", days: 365 }, status: "extracted_unverified" });
  const premium = (amountMinor: number) => ({ factKey: "premium_total", value: { amountMinor, currency: "INR" }, status: "extracted_unverified" });
  const summary = (name: string, startIso: string | null, amountMinor: number | null) => ({
    productName: name, insurerName: "Acme",
    policyPeriod: startIso ? period(startIso) : null,
    premium: amountMinor === null ? null : premium(amountMinor),
  });
  function seedHoldings(holdings: { id: string; summary: unknown }[]) {
    vi.spyOn(backendCovers, "premiums").mockResolvedValue([]);
    vi.spyOn(backendCovers, "premiumDues").mockResolvedValue([]);
    vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings, creationIssues: [] } as never);
  }
  const formOf = async () => await screen.findByRole("form", { name: "Add a due date" });

  it("fills the date one year after the period start and the last premium, with source lines", async () => {
    seedHoldings([{ id: "h1", summary: summary("Care Plus", "2026-06-17", 4731300) }]);
    render(<RealMoney />);
    const form = await formOf();
    expect(within(form).getByLabelText(/Due on/)).toHaveValue("2027-06-17");
    expect(within(form).getByLabelText(/Amount in rupees/)).toHaveValue("47313");
    expect(within(form).getByText("From your policy")).toBeInTheDocument();
    expect(within(form).getByText("Last premium from your policy. The renewal amount can change.")).toBeInTheDocument();
  });

  it("a 29 Feb start becomes 28 Feb the next year", async () => {
    seedHoldings([{ id: "h1", summary: summary("Care Plus", "2028-02-29", 100000) }]);
    render(<RealMoney />);
    expect(within(await formOf()).getByLabelText(/Due on/)).toHaveValue("2029-02-28");
  });

  it("keeps paise when they are not zero", async () => {
    seedHoldings([{ id: "h1", summary: summary("Care Plus", "2026-06-17", 1250050) }]);
    render(<RealMoney />);
    expect(within(await formOf()).getByLabelText(/Amount in rupees/)).toHaveValue("12500.50");
  });

  it("changing the policy chip resets untouched fields to that policy's defaults", async () => {
    seedHoldings([
      { id: "h1", summary: summary("Care Plus", "2026-06-17", 4731300) },
      { id: "h2", summary: summary("Star Basic", "2026-09-01", 900000) },
    ]);
    render(<RealMoney />);
    const form = await formOf();
    expect(within(form).getByLabelText(/Due on/)).toHaveValue("");
    fireEvent.click(within(form).getByRole("button", { name: /Care Plus/ }));
    expect(within(form).getByLabelText(/Due on/)).toHaveValue("2027-06-17");
    fireEvent.click(within(form).getByRole("button", { name: /Star Basic/ }));
    expect(within(form).getByLabelText(/Due on/)).toHaveValue("2027-09-01");
    expect(within(form).getByLabelText(/Amount in rupees/)).toHaveValue("9000");
  });

  it("changing the policy chip keeps a field the person already edited", async () => {
    seedHoldings([
      { id: "h1", summary: summary("Care Plus", "2026-06-17", 4731300) },
      { id: "h2", summary: summary("Star Basic", "2026-09-01", 900000) },
    ]);
    render(<RealMoney />);
    const form = await formOf();
    fireEvent.click(within(form).getByRole("button", { name: /Care Plus/ }));
    fireEvent.change(within(form).getByLabelText(/Amount in rupees/), { target: { value: "50000" } });
    fireEvent.click(within(form).getByRole("button", { name: /Star Basic/ }));
    expect(within(form).getByLabelText(/Amount in rupees/)).toHaveValue("50000");
    expect(within(form).queryByText(/Last premium from your policy/)).not.toBeInTheDocument();
    expect(within(form).getByLabelText(/Due on/)).toHaveValue("2027-09-01");
  });

  it("leaves a missing or unreadable period and premium empty with no source line", async () => {
    seedHoldings([{ id: "h1", summary: { productName: "Care Plus", insurerName: "Acme", policyPeriod: { factKey: "policy_period", value: { startIso: "soon" }, status: "extracted_unverified" }, premium: { factKey: "premium_total", value: null, status: "unknown" } } }]);
    render(<RealMoney />);
    const form = await formOf();
    expect(within(form).getByLabelText(/Due on/)).toHaveValue("");
    expect(within(form).getByLabelText(/Amount in rupees/)).toHaveValue("");
    expect(within(form).queryByText("From your policy")).not.toBeInTheDocument();
    expect(within(form).queryByText(/Last premium/)).not.toBeInTheDocument();
  });

  it("nothing is saved on load, and after Add the fields return to the defaults", async () => {
    seedHoldings([{ id: "h1", summary: summary("Care Plus", "2026-06-17", 4731300) }]);
    const add = vi.spyOn(backendCovers, "addPremiumDue").mockResolvedValue(due());
    render(<RealMoney />);
    const form = await formOf();
    expect(add).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByLabelText(/Amount in rupees/), { target: { value: "50000" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add due date" }));
    await waitFor(() => expect(add).toHaveBeenCalledWith({ holdingId: "h1", dueOn: "2027-06-17", amountPaise: 5000000 }));
    await waitFor(() => expect(within(screen.getByRole("form", { name: "Add a due date" })).getByLabelText(/Amount in rupees/)).toHaveValue("47313"));
    expect(within(screen.getByRole("form", { name: "Add a due date" })).getByLabelText(/Due on/)).toHaveValue("2027-06-17");
    expect(screen.getByText("Last premium from your policy. The renewal amount can change.")).toBeInTheDocument();
  });
});
