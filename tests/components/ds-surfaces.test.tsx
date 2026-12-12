// @vitest-environment jsdom
// Design-system surfaces (ARCH-DS T-DS5): Today without a duplicate Ask card, Emergency call actions, flat policy grid,
// the wizard step strip at 960px (Δ6) and the Money "Duplicate" chip contrast. Exists so the flat-surface rules stay asserted in CI.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { backendCovers } from "@/adapters/covers";
import type { FactView, HoldingView } from "@/adapters/covers-contract";
import { RealHome } from "@/components/cover-real/RealHome";
import { EmergencyLive } from "@/components/soon/EmergencyLive";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const css = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const rule = (source: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(source);
  return match ? match[1] : "";
};

const fact = (o: Partial<FactView> & { factKey: string }): FactView => ({ status: "extracted_unverified", alternatives: [], checkWithInsurer: false, sources: [], ...o });
const holding: HoldingView = {
  id: "h1", documentId: "d-h1", kind: "policy_wording", status: "ready",
  summary: {
    insurerName: "Example Insurer", productName: "Example Health Plan 01",
    sumInsured: { factKey: "sum_insured", value: { amountMinor: 100000000, currency: "INR" }, status: "extracted_unverified" },
    policyPeriod: null, premium: null,
  },
};

describe("ARCH-DS surfaces", () => {
  it("Today with one policy renders one policy card and no Ask card", async () => {
    vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [holding], creationIssues: [] });
    vi.spyOn(backendCovers, "facts").mockResolvedValue({ holdingId: "h1", status: "ready", facts: [fact({ factKey: "renewal_date", value: "2027-03-14", unit: "iso_date" })], unknownKeys: [] });
    vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
    const { container } = render(<RealHome />);
    await screen.findAllByTestId("home-policy");
    expect(screen.getAllByTestId("home-policy")).toHaveLength(1);
    expect(screen.queryByText("Ask about your cover")).toBeNull();
    expect(container.querySelectorAll('a[href^="/chat?q="]')).toHaveLength(0);
  });

  it("Emergency shows a Call for help now heading and three actions", () => {
    render(<EmergencyLive />);
    expect(screen.getByRole("heading", { name: "Call for help now" })).toBeTruthy();
    for (const [text, href] of [["Call 112", "tel:112"], ["Call 108 (ambulance)", "tel:108"]] as const) {
      const link = screen.getByRole("link", { name: text });
      expect(link.getAttribute("href")).toBe(href);
      expect(link.getAttribute("data-btn")).toBe(text === "Call 112" ? "primary" : "secondary");
      if (text !== "Call 112") expect(link.getAttribute("data-btn-tone")).toBe("danger");
    }
    const find = screen.getByRole("link", { name: "Find network hospitals" });
    expect(find.getAttribute("href")).toBe("/hospitals");
    expect(find.getAttribute("data-btn")).toBe("secondary");
    expect(screen.getByTestId("emergency-live")).toBeTruthy();
  });

  it("Emergency has no orange signal tone", () => {
    const source = css("src/components/soon/soon.module.css");
    expect(source).not.toMatch(/--signal/);
    expect(source).not.toMatch(/--orange/);
  });

  it("policy grid does not stretch rows", () => {
    const grid = rule(css("src/components/cover-real/policies.module.css"), ".grid");
    expect(grid).toMatch(/grid-auto-rows:\s*auto/);
    expect(grid).not.toMatch(/grid-auto-rows:\s*minmax/);
  });

  it("Home cards are as tall as their content", () => {
    const source = css("src/components/cover-real/RealHome.module.css");
    expect(rule(source, ".page")).toMatch(/flex:\s*none/);
    expect(rule(source, ".cards")).toMatch(/align-items:\s*start/);
  });

  it("wizard step strip keeps only the current label at 960px (Δ6)", () => {
    const source = css("src/components/covers/wizard.module.css");
    expect(source).toContain("@media (max-width: 960px) {");
    expect(source).toContain(".top { grid-template-columns: auto minmax(0, 1fr) auto; padding: 0 20px; }");
    expect(source).toContain(".steps { width: auto; min-width: 0; overflow: hidden; }");
    expect(source).toContain('.step:not([aria-current="step"]) { font-size: 0; gap: 0; }');
  });

  it("Money Duplicate chip uses red text on the soft red tint", () => {
    const chip = rule(css("src/components/money/money.module.css"), ".stateDup");
    expect(chip).toMatch(/background:\s*var\(--ds-error-soft\)/);
    expect(chip).toMatch(/color:\s*var\(--ds-error-text\)/);
    expect(chip).not.toMatch(/--signal|--ink-fixed/);
  });
});
