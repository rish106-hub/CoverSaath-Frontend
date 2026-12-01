// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AskMark, ICON_NAMES, Icon } from "@/components/ui";

afterEach(cleanup);

describe("flat icon set", () => {
  it("has the 13 pinned icons", () => {
    expect(ICON_NAMES).toHaveLength(13);
  });

  it.each(ICON_NAMES)("%s renders an aria-hidden svg", (name) => {
    const { container } = render(<Icon name={name} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("stroke")).toBe("currentColor");
    expect(svg?.getAttribute("fill")).toBe("none");
  });

  it("matches the pinned drawing of every icon", () => {
    const drawings = Object.fromEntries(
      ICON_NAMES.map((name) => [name, render(<Icon name={name} />).container.innerHTML]),
    );
    expect(drawings).toMatchSnapshot();
  });
});

describe("AskMark", () => {
  it("is flat: no gradient, orb or halo class, and carries the chat icon", () => {
    const { container } = render(<AskMark />);
    expect(container.innerHTML).not.toMatch(/gradient|orb|halo/i);
    expect(container.querySelector('svg[data-icon="chat"]')).not.toBeNull();
  });

  it("marks the live state", () => {
    const { container } = render(<AskMark live />);
    expect(container.querySelector('[data-live="true"]')).not.toBeNull();
  });
});
