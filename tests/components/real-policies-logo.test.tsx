// @vitest-environment jsdom
// Policy cards show the insurer's logo when a file is approved for it, otherwise the initial badge. Synthetic holdings only.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { backendCovers } from "@/adapters/covers";
import type { HoldingView } from "@/adapters/covers-contract";
import { RealPolicies } from "@/components/cover-real/RealPolicies";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const HDFC_SLUG = "hdfc-ergo-general-insurance-company-ltd";
const FILES = { [HDFC_SLUG]: `insurer-${HDFC_SLUG}.svg` };
const holdingFor = (insurerName: string) => ({ id: "h1", documentId: "d1", kind: "policy_wording", status: "ready", summary: { insurerName, productName: "Example Health Plan 01", wordingState: "fss", wordingReason: null, sumInsured: null, policyPeriod: null, premium: null } }) as unknown as HoldingView;
function stub(insurerName: string) {
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [holdingFor(insurerName)], creationIssues: [] });
  vi.spyOn(backendCovers, "conflicts").mockResolvedValue({ holdingId: "h1", status: "ready", conflicts: [] });
}

describe("policy card insurer logo", () => {
  it("shows the logo image when the slug has a file", async () => {
    stub("HDFC ERGO General Insurance Company Ltd.");
    const { container } = render(<RealPolicies logoFiles={FILES} />);
    await screen.findByTestId("policy-card");
    const img = container.querySelector('img[alt="HDFC ERGO General Insurance Company Ltd."]');
    expect(img?.getAttribute("src")).toBe(`/logos/insurer-${HDFC_SLUG}.svg`);
    expect(screen.queryByText("H", { selector: "span[aria-hidden]" })).toBeNull();
  });
  it("keeps the initial badge and renders no image when no file is approved", async () => {
    stub("HDFC ERGO General Insurance Company Ltd.");
    const { container } = render(<RealPolicies />);
    await screen.findByTestId("policy-card");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("H", { selector: "span[aria-hidden]" })).toBeTruthy();
  });
  it("keeps the initial badge for an insurer outside the registry", async () => {
    stub("Example Insurer");
    const { container } = render(<RealPolicies logoFiles={FILES} />);
    await screen.findByTestId("policy-card");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("E", { selector: "span[aria-hidden]" })).toBeTruthy();
  });
});
