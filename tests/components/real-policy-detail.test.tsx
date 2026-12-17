// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { backendCovers } from "@/adapters/covers";
import { factsIn, type HoldingView } from "@/adapters/covers-contract";
import { RealPolicyDetail } from "@/components/cover-real/RealPolicyDetail";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const holding = { id: "h1", documentId: "d1", kind: "policy_schedule", status: "ready", summary: { insurerName: "Example Insurer", productName: "Example Health Plan 01", wordingState: "fss", wordingReason: null, sumInsured: null, policyPeriod: null, premium: null } } as unknown as HoldingView;

const fact = (factKey: string, value: unknown, unit: string | null, group: string, page = 4) => ({
  factKey, status: "extracted_unverified", value, unit, valueType: "text", group, sourceTier: "own_pdf",
  sources: [{ id: `s-${factKey}`, tier: "own_pdf", status: "extracted_unverified", page: { pageId: `p${page}`, pageNumber: page, documentKind: "policy_schedule" } }],
});
const SEVEN = [
  fact("sum_insured", { amountMinor: 150000000, currency: "INR" }, "paise", "limits"),
  fact("waiting_initial", { days: 30, original: "30 days" }, "days", "waiting"),
  fact("waiting_ped", { days: 730, original: "2 years" }, "days", "waiting"),
  fact("pre_hospitalisation_days", { days: 60, original: "60 days" }, "days", "cover"),
  fact("post_hospitalisation_days", { days: 90, original: "90 days" }, "days", "cover"),
  fact("seller_name", { text: "X" }, null, "money"),
  fact("clause_ayush", { text: "Covered" }, null, "cover"),
];

function setup(facts: unknown[], unknownKeys: string[]) {
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [holding], creationIssues: [] });
  vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
  vi.spyOn(backendCovers, "facts").mockResolvedValue(factsIn.parse({ holdingId: "h1", status: "ready", unknownKeys, facts }));
  return render(<RealPolicyDetail id="h1" />);
}
const keys = (n: number) => Array.from({ length: n }, (_, i) => `waiting_specific_${i}`);

describe("policy detail facts", () => {
  it("shows no Not found tab, panel or count, however many facts are missing", async () => {
    const { container } = setup([], keys(64));
    await screen.findByText("Example Health Plan 01");
    expect(screen.queryByRole("tab", { name: /Not found/ })).toBeNull();
    expect(container.querySelector('[data-panel="not-found"]')).toBeNull();
    expect(container.textContent).not.toMatch(/Not found \(/);
  });
  it("provenance once per fact", async () => {
    const { container } = setup(SEVEN, []);
    await screen.findAllByText("Sum insured");
    // Each fact has its own "Page 4" citation line; the source tag appears once per fact, never beside an identical status chip.
    const cards = container.querySelectorAll('li[class*="fact"]');
    expect(cards.length).toBeGreaterThanOrEqual(7);
    for (const card of Array.from(cards)) {
      const text = card.textContent ?? "";
      expect(text.split("Page 4").length - 1).toBe(1);
    }
  });
  it("7 extracted facts render", async () => {
    const { container } = setup(SEVEN, []);
    await screen.findAllByText("Sum insured");
    const text = container.textContent ?? "";
    for (const s of ["Sum insured", "₹15,00,000", "Initial waiting period", "30 days", "Pre-existing disease wait", "Sold by", "AYUSH treatment"]) expect(text).toContain(s);
    for (const s of ["sum_insured", "waiting_ped", "See the document", "[object"]) expect(text).not.toContain(s);
    expect(container.querySelectorAll('[class*="fact"]').length).toBeGreaterThanOrEqual(7);
  });
});

describe("policy header insurer logo", () => {
  const HDFC_SLUG = "hdfc-ergo-general-insurance-company-ltd";
  const hdfc = { ...holding, summary: { ...(holding as unknown as { summary: object }).summary, insurerName: "HDFC ERGO General Insurance Company Ltd." } } as unknown as HoldingView;
  function setupWith(files: Record<string, string>) {
    vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [hdfc], creationIssues: [] });
    vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
    vi.spyOn(backendCovers, "facts").mockResolvedValue(factsIn.parse({ holdingId: "h1", status: "ready", unknownKeys: [], facts: [] }));
    return render(<RealPolicyDetail id="h1" logoFiles={files} />);
  }
  it("shows the logo before the insurer name when a file exists", async () => {
    const { container } = setupWith({ [HDFC_SLUG]: `insurer-${HDFC_SLUG}.svg` });
    await screen.findAllByRole("heading", { level: 2 });
    expect(container.querySelector("img")?.getAttribute("src")).toBe(`/logos/insurer-${HDFC_SLUG}.svg`);
    expect(screen.getByText("HDFC ERGO General Insurance Company Ltd.", { selector: "span:not(img)" })).toBeTruthy();
  });
  it("shows no image when no file exists", async () => {
    const { container } = setupWith({});
    await screen.findAllByRole("heading", { level: 2 });
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("HDFC ERGO General Insurance Company Ltd.")).toBeTruthy();
  });
});

describe("pager isolation and search placeholder", () => {
  it("keeps the pagination footer outside the rows scroll wrapper and uses concise search placeholder", async () => {
    const manyLimits = [
      fact("sum_insured", { amountMinor: 150000000, currency: "INR" }, "paise", "limits"),
      fact("room_rent_limit", { text: "Single private room" }, null, "limits"),
      fact("sub_limit", { text: "None" }, null, "limits"),
      fact("deductible", { amountMinor: 0, currency: "INR" }, "paise", "limits"),
      fact("copay_percent", 0, "percent", "limits"),
      fact("pre_hospitalisation_days", { days: 60, original: "60 days" }, "days", "cover"),
      fact("post_hospitalisation_days", { days: 90, original: "90 days" }, "days", "cover"),
      fact("clause_ayush", { text: "Covered" }, null, "cover"),
      fact("clause_restoration", { text: "Once a year" }, null, "cover"),
    ];
    const { container } = setup(manyLimits, []);
    await screen.findByText("Example Health Plan 01");
    const panel = container.querySelector('[role="tabpanel"][data-panel="limits"]');
    expect(panel).not.toBeNull();
    const list = panel!.querySelector("ul");
    const rowsWrap = list?.parentElement;
    expect(rowsWrap).not.toBe(panel);
    const pager = screen.getByRole("button", { name: "Next" }).parentElement;
    expect(pager?.parentElement).toBe(panel);
    expect(rowsWrap?.contains(pager ?? null)).toBe(false);
    const input = screen.getByPlaceholderText("e.g. waiting period");
    expect(input).toBeTruthy();
    expect(input.className).toBe("");
    expect(input.parentElement?.tagName).toBe("SPAN");
    expect(input.parentElement?.className).toContain("field");
    const detail = container.querySelector("[data-active]");
    expect(detail?.getAttribute("data-active")).toBe("limits");
    fireEvent.click(screen.getByRole("tab", { name: "Insurer terms" }));
    expect(detail?.getAttribute("data-active")).toBe("terms");
  });
});
