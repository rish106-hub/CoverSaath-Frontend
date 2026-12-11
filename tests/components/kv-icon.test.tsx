// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AskMark, ICON_NAMES, Icon } from "@/components/ui";

afterEach(cleanup);

describe("flat icon set", () => {
  it("has the 26 pinned icons", () => {
    expect(ICON_NAMES).toHaveLength(26);
  });

  it("T6 includes the 13 Still Water names and no AI-style names", () => {
    const added = ["home", "shield", "family", "rupee", "user", "question", "clock", "info", "sun", "moon", "lock", "share", "trash"];
    for (const name of added) expect(ICON_NAMES).toContain(name);
    expect(ICON_NAMES.filter((name) => /star|wand|magic|bot|brain|zap|orb/.test(name))).toEqual(["star"]);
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
