// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SegmentedNav } from "@/components/ui/SegmentedNav";

const items = [
  { href: "/money", label: "Overview" },
  { href: "/money/compare", label: "Compare" },
];

describe("SegmentedNav", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("scrolls the selected item into view on mount and when the selection changes", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { getByText, rerender } = render(<SegmentedNav label="Money" items={items} current="/money/compare" />);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(getByText("Compare"));
    expect(scroll).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    rerender(<SegmentedNav label="Money" items={items} current="/money" />);
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll.mock.instances[1]).toBe(getByText("Overview"));
  });

  it("exposes item count on the nav element for balanced mobile wrapping", () => {
    const four = [
      { href: "/money", label: "Premiums" },
      { href: "/tools", label: "Calculators" },
      { href: "/stress-test", label: "Stress test" },
      { href: "/compare", label: "Compare" },
    ];
    const { getByTestId } = render(<SegmentedNav label="Money" testId="space-nav" items={four} current="/money" />);
    expect(getByTestId("space-nav")).toHaveAttribute("data-count", "4");
  });
});
