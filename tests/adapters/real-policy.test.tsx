// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { backendCovers } from "@/adapters/covers";
import { AdapterError } from "@/adapters/types";
import { realAdapters } from "@/adapters/real";
import { backendUploads } from "@/adapters/uploads";
import { containsUin, holdingsIn, type ConflictView, type CreationIssue, type FactView, type HoldingView } from "@/adapters/covers-contract";
import { factLine, keyFacts, loadPolicies, realPolicy, stageOf, stateOf, toPolicyView } from "@/adapters/real-policy";
import { RealHome } from "@/components/cover-real/RealHome";
import { RealPolicies } from "@/components/cover-real/RealPolicies";
import { RealPolicyDetail } from "@/components/cover-real/RealPolicyDetail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const holding = (status: HoldingView["status"] = "ready", id = "h1"): HoldingView => ({ id, documentId: "d1", kind: "policy_wording", status });
const fact = (o: Partial<FactView> & { factKey: string }): FactView => ({ status: "extracted_unverified", alternatives: [], checkWithInsurer: false, sources: [], ...o });
const own = (pageId = "page-2", quote = "Room rent up to 5000") => ({ id: "s1", tier: "own_pdf" as const, page: { pageId, pageNumber: Number(pageId.replace(/\D/g, "")) }, quote });
const FACTS: FactView[] = [
  fact({ factKey: "room_rent_limit", group: "limits", unit: "paise", valueType: "number", value: 500000, sourceTier: "own_pdf", sources: [own()] }),
  fact({ factKey: "waiting_initial", group: "waiting", unit: "days", value: 30, status: "user_confirmed", sourceTier: "own_pdf", sources: [{ id: "s2", tier: "own_pdf" }] }),
  fact({ factKey: "copay_percent", group: "limits", status: "conflicting", openConflictId: "c1" }),
  fact({ factKey: "loyalty_bonus", group: "money", status: "unknown" }),
];
const CONFLICT: ConflictView = { id: "c1", factKey: "copay_percent", reason: "tier_mismatch", resolution: "pending", checkWithInsurer: false, candidates: [] };

describe("toPolicyView", () => {
  it("maps a holding with facts: value, honest status, citation", () => {
    const v = toPolicyView(holding(), { facts: FACTS, unknownKeys: ["x"], conflicts: [CONFLICT] });
    const room = v.facts.find((f) => f.key === "room_rent_limit");
    expect(room).toMatchObject({ value: "₹5,000", status: "extracted_unverified", statusText: "Read from your document", citation: "Your document, Page 2" });
    expect(room?.statusText).not.toMatch(/verified|confirmed/i);
    expect(v.notFound).toBe(1);
    expect(v.pending).toEqual([{ id: "c1", label: "Co-pay" }]);
    expect(containsUin(v)).toBe(false);
  });
  it("maps a holding with no facts to an empty list, not an error", () => {
    const v = toPolicyView(holding("uploaded"), null);
    expect(v).toMatchObject({ facts: [], pending: [], stage: "reading", error: null, title: "Health policy", insurer: null });
  });
  it("shows a conflicting fact as two readings and an unknown one as not found", () => {
    const v = toPolicyView(holding("conflicts"), { facts: FACTS, unknownKeys: [], conflicts: [CONFLICT] });
    expect(v.facts.find((f) => f.key === "copay_percent")).toMatchObject({ value: "Two readings", open: true, conflictId: "c1" });
    expect(v.facts.find((f) => f.key === "loyalty_bonus")).toMatchObject({ value: "Not found", open: true });
  });
  it("leaves the citation null when the backend returned none", () => {
    const v = toPolicyView(holding(), { facts: [fact({ factKey: "copay_percent", value: 10, unit: "percent" })], unknownKeys: [], conflicts: [] });
    expect(v.facts[0]).toMatchObject({ citation: null, quote: null, value: "10%" });
  });
  it("ignores guessed product and insurer facts; names come only from the summary", () => {
    const guessed = [fact({ factKey: "product_name", status: "user_confirmed", value: "Care Plan" }), fact({ factKey: "insurer_name", status: "user_confirmed", value: "Guess Ltd" })];
    const v = toPolicyView(holding(), { facts: guessed, unknownKeys: [], conflicts: [] });
    expect(v).toMatchObject({ title: "Health policy", insurer: null, productName: null });
  });
  it("takes insurer and product from the summary", () => {
    const v = toPolicyView({ ...holding(), summary: { insurerName: "Example Insurer", productName: "Example Health Plan 01" } }, { facts: [], unknownKeys: [], conflicts: [] });
    expect(v).toMatchObject({ title: "Example Health Plan 01", insurer: "Example Insurer", productName: "Example Health Plan 01" });
  });
  it("insurer and product stay null before confirmation", () => {
    const v = toPolicyView({ ...holding("insurer_pending"), summary: { insurerName: null, productName: null, sumInsured: null, policyPeriod: null, premium: null } }, null);
    expect(v).toMatchObject({ title: "Health policy", insurer: null, productName: null, stage: "choose_plan", headlines: [] });
  });
  it("tolerates a missing summary (older backend)", () => {
    const v = toPolicyView(holding(), { facts: [], unknownKeys: [], conflicts: [] });
    expect(v.headlines).toEqual([]);
    expect(v.insurer).toBeNull();
  });
  it("shows a partial summary: present headlines and not-found for the rest", () => {
    const v = toPolicyView({ ...holding(), summary: { sumInsured: { factKey: "sum_insured", value: { amountMinor: 50000000, currency: "INR" }, status: "extracted_unverified" } } }, { facts: [], unknownKeys: [], conflicts: [] });
    expect(v.headlines.map((h) => [h.key, h.tone, h.value])).toEqual([["sum_insured", "read", "₹5,00,000"], ["policy_period", "missing", "Not found yet"], ["premium_total", "missing", "Not found yet"]]);
  });
  it("shows each headline status honestly and formats money from minor units", () => {
    const summary = {
      sumInsured: { factKey: "sum_insured" as const, value: { amountMinor: 50000000, currency: "INR" }, status: "extracted_unverified" as const },
      policyPeriod: { factKey: "policy_period" as const, value: { startIso: "2026-04-01", endIso: "2027-03-31", days: 365 }, status: "user_confirmed" as const },
      premium: { factKey: "premium_total" as const, value: null, status: "conflicting" as const },
    };
    const [si, pp, pr] = toPolicyView({ ...holding(), summary }, { facts: [], unknownKeys: [], conflicts: [] }).headlines;
    expect(si).toMatchObject({ value: "₹5,00,000", tone: "read", statusText: "Read from your document" });
    expect(pp).toMatchObject({ value: "1 Apr 2026 to 31 Mar 2027", tone: "confirmed" });
    expect(pr).toMatchObject({ value: "Two readings", tone: "review", status: "conflicting" });
    const rr = toPolicyView({ ...holding(), summary: { premium: { factKey: "premium_total", value: { amountMinor: 1850000, currency: "INR" }, status: "reviewed_reference" } } }, null).headlines[2];
    expect(rr).toMatchObject({ value: "₹18,500", tone: "confirmed" });
    const un = toPolicyView({ ...holding(), summary: { premium: { factKey: "premium_total", value: null, status: "unknown" } } }, null).headlines[2];
    expect(un).toMatchObject({ value: "Not found yet", tone: "missing", status: "unknown" });
    expect(containsUin(si)).toBe(false);
  });
  it("labels a citation with its document kind and page", () => {
    const src = (documentKind: string | null) => ({ id: "s", tier: "own_pdf" as const, page: { pageId: "chunk-75", pageNumber: 4, documentKind }, quote: "q" });
    expect(factLine(fact({ factKey: "a", sourceTier: "own_pdf", sources: [src("policy_schedule")] })).citation).toBe("Your document, Policy schedule, Page 4");
    expect(factLine(fact({ factKey: "a", sourceTier: "own_pdf", sources: [src("policy_wording")] })).citation).toBe("Your document, Policy terms and conditions, Page 4");
    expect(factLine(fact({ factKey: "a", sourceTier: "own_pdf", sources: [src(null)] })).citation).toBe("Your document, Page 4");
  });
  it("fills the Policy typed fields only from confirmed headlines", async () => {
    const summary = {
      insurerName: "Example Insurer", productName: "Example Health Plan 01",
      sumInsured: { factKey: "sum_insured" as const, value: { amountMinor: 50000000, currency: "INR" }, status: "user_confirmed" as const },
      policyPeriod: { factKey: "policy_period" as const, value: { startIso: "2026-04-01", endIso: "2027-03-31", days: 365 }, status: "reviewed_reference" as const },
      premium: { factKey: "premium_total" as const, value: { amountMinor: 1850000, currency: "INR" }, status: "extracted_unverified" as const },
    };
    vi.spyOn(backendCovers, "holdings").mockResolvedValue([{ ...holding(), summary }]);
    vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "ready", facts: [], unknownKeys: [] });
    vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
    const p = await realPolicy.get("h1");
    expect(p).toMatchObject({ name: "Example Health Plan 01", insurer: "Example Insurer", sumInsuredRs: 500000, premiumRs: 0, renewsOn: "2027-03-31" });
  });
  it("suppresses citation and quote when status is unknown or value is template junk, and normalizes ALL-CAPS names", () => {
    const src = { id: "s1", tier: "own_pdf" as const, page: { pageId: "p3", pageNumber: 3, documentKind: "policy_schedule" }, quote: "raw" };
    const unk = factLine(fact({ factKey: "tpa_name", status: "unknown", sourceTier: "own_pdf", sources: [src] }));
    expect(unk).toMatchObject({ value: "Not found", citation: null, quote: null });
    const junk = factLine(fact({ factKey: "seller_name", status: "extracted_unverified", value: "Name | Code | Phone | Email", sourceTier: "own_pdf", sources: [src] }));
    expect(junk).toMatchObject({ value: "Not found", citation: null, quote: null });
    const seller = factLine(fact({ factKey: "seller_name", status: "extracted_unverified", value: "RAMESH KUMAR SHARMA", sourceTier: "own_pdf", sources: [src] }));
    expect(seller.value).toBe("Ramesh Kumar Sharma");
    expect(seller.citation).toBe("Your document, Policy schedule, Page 3");
  });
  it("orders key facts with limits first and skips unknown ones", () => {
    const v = toPolicyView(holding(), { facts: FACTS, unknownKeys: [], conflicts: [] });
    expect(keyFacts(v).map((f) => f.key)).toEqual(["room_rent_limit", "copay_percent", "waiting_initial"]);
  });
});

describe("state selection", () => {
  it("picks loading, error, empty and ready", () => {
    expect(stateOf(null, null)).toEqual({ kind: "loading" });
    expect(stateOf(null, "HOLDINGS_DISABLED")).toEqual({ kind: "error", code: "HOLDINGS_DISABLED" });
    expect(stateOf([], null)).toEqual({ kind: "empty" });
    expect(stateOf([toPolicyView(holding(), null)], null).kind).toBe("ready");
  });
  it("maps holding status to a stage", () => {
    expect(["uploaded", "product_reported", "insurer_pending", "parsed", "conflicts", "ready"].map((s) => stageOf(s as HoldingView["status"]))).toEqual(["reading", "reading", "choose_plan", "ready", "needs_review", "ready"]);
  });
});

describe("loading from the backend routes", () => {
  it("does not ask for facts of a holding still being read", async () => {
    vi.spyOn(backendCovers, "holdings").mockResolvedValue([holding("uploaded")]);
    const facts = vi.spyOn(backendCovers, "facts");
    const [p] = await loadPolicies();
    expect(p?.stage).toBe("reading");
    expect(facts).not.toHaveBeenCalled();
  });
  it("keeps the holding and sets a code when its facts fail", async () => {
    vi.spyOn(backendCovers, "holdings").mockResolvedValue([holding()]);
    vi.spyOn(backendCovers, "facts").mockRejectedValue(new AdapterError("BACKEND_TIMEOUT", true));
    vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
    expect((await loadPolicies())[0]?.error).toBe("BACKEND_TIMEOUT");
  });
  it("real adapters serve the same holdings and findings", async () => {
    vi.spyOn(backendCovers, "holdings").mockResolvedValue([holding()]);
    vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "ready", facts: FACTS, unknownKeys: [] });
    vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [CONFLICT] });
    expect((await realAdapters.policy.list()).map((p) => p.id)).toEqual(["h1"]);
    expect(await realAdapters.policy.get("nope")).toBeNull();
    const f = await realAdapters.reading.findings("h1");
    expect(f.find((x) => x.label === "Co-pay")?.disagrees).toBe(true);
    vi.spyOn(backendCovers, "facts").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE"));
    expect(await realAdapters.reading.findings("h1")).toEqual([]);
  });
});

function stub(list: HoldingView[] | AdapterError, creationIssues: CreationIssue[] = []) {
  if (list instanceof AdapterError) vi.spyOn(backendCovers, "holdingsView").mockRejectedValue(list);
  else vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: list, creationIssues });
  vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "conflicts", facts: FACTS, unknownKeys: ["a", "b"] });
  vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "conflicts", conflicts: [CONFLICT] });
}

const SUMMARY: HoldingView["summary"] = {
  insurerName: "Example Insurer", productName: "Example Health Plan 01",
  sumInsured: { factKey: "sum_insured", value: { amountMinor: 50000000, currency: "INR" }, status: "extracted_unverified" },
  policyPeriod: { factKey: "policy_period", value: null, status: "conflicting" },
  premium: { factKey: "premium_total", value: null, status: "unknown" },
};

describe("screens", () => {
  it("home shows the sum insured on the policy card; detail shows insurer, product and honest headlines", async () => {
    stub([{ ...holding("ready"), summary: SUMMARY }]);
    const home = render(<RealHome />);
    expect(await screen.findByTestId("home-policy")).toHaveTextContent("₹5,00,000");
    home.unmount();
    render(<RealPolicyDetail id="h1" />);
    expect(await screen.findByText("Example Health Plan 01")).toBeInTheDocument();
    expect(screen.getByText(/Example Insurer/)).toBeInTheDocument();
    expect(await screen.findByTestId("headline-sum_insured")).toHaveTextContent("₹5,00,000");
    // The header card shows a found value on its own (R5b.3); the status text stays on the list and on rows that still need a decision.
    expect(screen.getByTestId("headline-sum_insured")).not.toHaveTextContent("Read from your document");
    expect(screen.getByTestId("headline-policy_period")).toHaveTextContent("Two readings");
    expect(screen.getByTestId("headline-premium_total")).toHaveTextContent("Not found yet");
    expect(screen.getAllByRole("link", { name: "Review and decide" }).some((a) => a.getAttribute("href") === "/covers/review?holding=h1")).toBe(true);
  });
  it("before confirmation the choose-plan note shows and no headlines", async () => {
    stub([{ ...holding("insurer_pending"), summary: { insurerName: null, productName: null, sumInsured: null, policyPeriod: null, premium: null } }]);
    render(<RealPolicies />);
    expect(await screen.findByTestId("policy-card")).toHaveTextContent(/Tell us which plan this is/);
    expect(screen.queryByTestId("headlines")).toBeNull();
  });
  it("home shows a document that is still retrying as still being read, next to the ready policy", async () => {
    stub([holding("ready")], [{ documentId: "d2", state: "retrying", code: null }]);
    render(<RealHome />);
    expect(await screen.findByTestId("creation-retrying")).toHaveTextContent(/still being read/i);
    expect(screen.queryByTestId("creation-failed")).toBeNull();
    expect((await screen.findAllByTestId("home-policy")).length).toBe(1);
  });
  it("home shows a failed document with an add-again action, and no empty state", async () => {
    stub([], [{ documentId: "d2", state: "failed", code: "HOLDING_CREATE_FAILED" }]);
    render(<RealHome />);
    expect(await screen.findByTestId("creation-failed")).toHaveTextContent(/could not read a document/i);
    expect(screen.getByRole("link", { name: "Add the document again" })).toHaveAttribute("href", "/covers/add");
    expect(screen.queryByTestId("empty-state")).toBeNull();
  });
  it("policies list shows a failed document too", async () => {
    stub([holding("ready")], [{ documentId: "d2", state: "failed", code: "HOLDING_CREATE_FAILED" }]);
    render(<RealPolicies />);
    expect(await screen.findByTestId("creation-failed")).toBeInTheDocument();
  });
  it("policy page offers chat about this policy", async () => {
    stub([holding("ready", "h1")]);
    render(<RealPolicyDetail id="h1" />);
    expect(await screen.findByRole("link", { name: "Ask about this policy" })).toHaveAttribute("href", "/chat?holding=h1");
  });
  it("home with no holdings shows the empty state with a link to /covers/add", async () => {
    stub([]);
    render(<RealHome />);
    expect(await screen.findByTestId("empty-state")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a policy" })).toHaveAttribute("href", "/covers/add");
  });
  it("policies list shows the coded error in plain words, never raw text", async () => {
    stub(new AdapterError("HOLDINGS_DISABLED"));
    const { container } = render(<RealPolicies />);
    expect(await screen.findByTestId("real-error")).toHaveTextContent("Cover details are not switched on yet.");
    expect(container.textContent).not.toMatch(/HOLDINGS_DISABLED/);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
  it("policy list offers retry on a backend error and says what to do for a document still being read", async () => {
    stub(new AdapterError("BACKEND_UNREACHABLE", true));
    render(<RealPolicies />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    cleanup();
    stub([holding("uploaded")]);
    render(<RealPolicies />);
    expect(await screen.findByText(/Still being read/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Health policy" })).toHaveAttribute("href", "/policies/h1");
  });
  it("detail shows grouped facts, no not-found count and unknown id as not found", async () => {
    stub([holding("conflicts")]);
    render(<RealPolicyDetail id="h1" />);
    fireEvent.click(await screen.findByRole("tab", { name: "Waiting" }));
    expect(screen.getByText("Initial waiting period")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Not found/ })).toBeNull();
    cleanup();
    stub([holding("ready", "other")]);
    render(<RealPolicyDetail id="h1" />);
    expect(await screen.findByText("Policy not found")).toBeInTheDocument();
  });
  it("labels each fact with where it came from", () => {
    const l = (o: Partial<FactView>) => factLine(fact({ factKey: "a", ...o })).sourceText;
    expect(l({ sourceTier: "own_pdf" })).toBe("Your schedule");
    expect(l({ status: "reviewed_reference", sourceTier: "ida_wording" })).toBe("Insurer terms (verified)");
    expect(l({ status: "reviewed_reference" })).toBe("Insurer terms (verified)");
    expect(l({ status: "conflicting" })).toBe("Conflicting");
    expect(l({ status: "user_confirmed", sourceTier: "own_pdf" })).toBe("Confirmed by you");
  });
  it("reads wordingState from the summary; a missing or unknown value is missing", () => {
    const parse = (summary: unknown) => holdingsIn.parse({ holdings: [{ id: "h1", status: "ready", summary }] }).holdings[0]!;
    expect(toPolicyView(parse({ wordingState: "fss", wordingReason: "not_checked" }), null)).toMatchObject({ wordingState: "fss", wordingReason: "not_checked" });
    expect(toPolicyView(parse({ wordingState: "manual" }), null)).toMatchObject({ wordingState: "manual", wordingReason: null });
    expect(toPolicyView(parse({}), null)).toMatchObject({ wordingState: "missing", wordingReason: null });
    expect(toPolicyView(parse({ wordingState: "later", wordingReason: "other" }), null)).toMatchObject({ wordingState: "missing", wordingReason: null });
    expect(toPolicyView(holding(), null)).toMatchObject({ wordingState: "missing" });
  });
  it("detail shows a source label on each fact", async () => {
    stub([holding("conflicts")]);
    render(<RealPolicyDetail id="h1" />);
    await screen.findByRole("tab", { name: "Waiting" });
    // A row shows where the fact was read (the citation); a fact with no citation shows its source label instead (R5b.3).
    const shown = (key: string) => { const l = factLine(FACTS.find((f) => f.factKey === key) as FactView); return l.citation ?? l.sourceText; };
    expect(screen.getAllByTestId("fact-source").map((n) => n.textContent)).toEqual(expect.arrayContaining([shown("room_rent_limit"), shown("waiting_initial"), shown("copay_percent")]));
  });
  it.each([
    ["fss", "Insurer terms attached (verified)"],
    ["manual", "Insurer terms added by you"],
    ["missing", "Insurer terms not attached yet"],
  ] as const)("detail shows the terms line for %s", async (state, text) => {
    stub([{ ...holding("ready"), summary: { ...SUMMARY, wordingState: state } }]);
    const { container } = render(<RealPolicyDetail id="h1" />);
    fireEvent.click(await screen.findByRole("tab", { name: "Insurer terms" }));
    expect(await screen.findByTestId("terms-status")).toHaveTextContent(text);
    expect(screen.queryByRole("button", { name: "Add the terms yourself" }) !== null).toBe(state === "missing");
    expect(container.textContent).not.toMatch(/sample|draft|disclaimer|inaccurate|\bUIN\b/i);
  });
  it("Add the terms yourself uploads the wording, links it to this holding, then reloads", async () => {
    stub([{ ...holding("ready"), summary: { ...SUMMARY, wordingState: "missing" } }]);
    vi.spyOn(backendUploads, "list").mockResolvedValue({ consent: true, documents: [], largeUpload: false, policyType: "personal_health" });
    const up = vi.spyOn(backendCovers, "uploadDocument").mockResolvedValue({ documentId: "doc-w" });
    const link = vi.spyOn(backendCovers, "linkDocument").mockResolvedValue({ holdingId: "h1", documentId: "doc-w", kind: "wording", linked: true });
    render(<RealPolicyDetail id="h1" />);
    await screen.findByTestId("terms-status");
    const holdingsCalls = vi.mocked(backendCovers.holdingsView).mock.calls.length;
    fireEvent.change(screen.getByTestId("terms-input"), { target: { files: [new File([new Uint8Array(8)], "terms.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(link).toHaveBeenCalledWith("h1", { documentId: "doc-w", kind: "wording" }));
    expect(up).toHaveBeenCalledWith(expect.anything(), expect.any(String), "policy_wording", "personal_health");
    await waitFor(() => expect(vi.mocked(backendCovers.holdingsView).mock.calls.length).toBeGreaterThan(holdingsCalls));
  });
});

describe("real home and list visual structure (#105)", () => {
  const headingLevels = (root: HTMLElement) => Array.from(root.querySelectorAll("h1,h2,h3,h4")).map((h) => `${h.tagName.toLowerCase()}:${h.textContent}`);
  it("home: no headline sentence, and only real headline values are shown", async () => {
    stub([{ ...holding("ready"), summary: SUMMARY }]);
    const { container } = render(<RealHome />);
    expect(await screen.findByTestId("home-policy")).toHaveTextContent("₹5,00,000");
    // The greeting is the h1; the cover sentence and the next-step card are gone from Home.
    expect(headingLevels(container).filter((h) => h.startsWith("h2") && /health cover|on Knowvia/.test(h))).toEqual([]);
    expect(screen.queryByTestId("home-cover")).toBeNull();
    expect(screen.queryByTestId("home-next")).toBeNull();
    // Conflicting period and unknown premium are not a number to headline: left out, not faked.
    expect(container).not.toHaveTextContent("Policy period");
    expect(container).not.toHaveTextContent("Premium");
    expect(container).not.toHaveTextContent("Not found yet");
  });
  it("policies: no repeated 'Your policies' h2; the page title is the h1 and the count stands in", async () => {
    stub([holding("ready")]);
    const { container } = render(<RealPolicies />);
    expect(await screen.findByTestId("policy-count")).toHaveTextContent("1 policy");
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(headingLevels(container)).toEqual([expect.stringMatching(/^h3:/)]);
  });
  it("empty holdings still show the empty state on the list", async () => {
    stub([]);
    render(<RealPolicies />);
    expect(await screen.findByTestId("empty-state")).toBeInTheDocument();
    expect(screen.queryByTestId("glance")).toBeNull();
  });
});
