// @vitest-environment jsdom
/*
 * Covers the phone-only "Policy by person" list in FamilyView.
 * Exists so the 375px list keeps one block per person and the same status wording as the laptop grid.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("@/components/shell", () => ({ FamilyOwner: () => <div data-testid="owner-card" /> }));

import { FamilyView } from "@/components/family/FamilyView";
import { familyPeople, familyPolicies } from "@/data/mock/family";

afterEach(cleanup);

const statusTexts = (root: Element, selector: string) =>
  Array.from(root.querySelectorAll(selector)).map((n) => n.textContent);

describe("family phone list", () => {
  it("renders one block per person with a line per policy", () => {
    const { container } = render(<FamilyView />);
    const list = container.querySelector('[class*="phoneList"]')!;
    expect(list).not.toBeNull();
    const blocks = list.querySelectorAll('[class*="phonePerson"]');
    expect(blocks).toHaveLength(familyPeople.length);
    blocks.forEach((b) => expect(b.querySelectorAll('[class*="phoneLine"]')).toHaveLength(familyPolicies.length));
  });

  it("shows the same policy names and status strings as the grid", () => {
    const { container } = render(<FamilyView />);
    const grid = container.querySelector('[class*="matrix"]')!;
    const list = container.querySelector('[class*="phoneList"]')!;
    expect(statusTexts(list, '[class*="cellT"]')).toEqual(statusTexts(grid, '[class*="cellT"]'));
    const lineNames = statusTexts(list, '[class*="colName"]');
    expect(lineNames).toEqual(familyPeople.flatMap(() => familyPolicies.map((p) => p.name)));
    expect(list.querySelectorAll("a").length).toBe(grid.querySelectorAll("a").length);
  });
});
