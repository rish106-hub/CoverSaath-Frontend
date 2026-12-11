// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SwButton, SwCard, SwChip, SwSoonTile } from "@/components/sw";

afterEach(cleanup);

describe("SwButton", () => {
  it("R1 renders a button by default, a link with href, a variant class, and honours disabled", () => {
    const { rerender } = render(<SwButton>Go</SwButton>);
    const button = screen.getByRole("button", { name: "Go" });
    expect(button.tagName).toBe("BUTTON");
    expect(button.className).toContain("primary");

    rerender(<SwButton variant="secondary">Go</SwButton>);
    expect(screen.getByRole("button", { name: "Go" }).className).toContain("secondary");
    rerender(<SwButton variant="quiet">Go</SwButton>);
    expect(screen.getByRole("button", { name: "Go" }).className).toContain("quiet");

    rerender(<SwButton href="/next">Go</SwButton>);
    const link = screen.getByRole("link", { name: "Go" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/next");

    const onClick = vi.fn();
    rerender(<SwButton disabled onClick={onClick}>Go</SwButton>);
    const disabled = screen.getByRole("button", { name: "Go" }) as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);
    fireEvent.click(disabled);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("SwButton soon", () => {
  it("T4 soon is focusable, inert, badged, and drops href", () => {
    const onClick = vi.fn();
    const { container, rerender } = render(<SwButton soon onClick={onClick}>Microsoft</SwButton>);
    const button = screen.getByRole("button", { name: "Microsoft Soon" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.textContent).toContain("Soon");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();

    rerender(<SwButton soon href="/x">Microsoft</SwButton>);
    expect(container.querySelector("a")).toBeNull();
  });

  it("T4b soon keeps its class set and fires no click, keydown or mouse handler", () => {
    const handlers = { onClick: vi.fn(), onKeyDown: vi.fn(), onMouseDown: vi.fn() };
    render(<SwButton soon variant="secondary" {...handlers}>Microsoft</SwButton>);
    const button = screen.getByRole("button", { name: "Microsoft Soon" });
    expect(button.className).toContain("secondary");
    expect(button.className).toContain("soonButton");
    fireEvent.mouseDown(button);
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Enter" });
    expect(handlers.onClick).not.toHaveBeenCalled();
    expect(handlers.onKeyDown).not.toHaveBeenCalled();
    expect(handlers.onMouseDown).not.toHaveBeenCalled();
  });

  it("T4c soon with disabled stays focusable and aria-disabled", () => {
    render(<SwButton soon disabled>Microsoft</SwButton>);
    const button = screen.getByRole("button", { name: "Microsoft Soon" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    button.focus();
    expect(document.activeElement).toBe(button);
  });

  it("T5 without soon has no aria-disabled and still fires onClick", () => {
    const onClick = vi.fn();
    render(<SwButton onClick={onClick}>Go</SwButton>);
    const button = screen.getByRole("button", { name: "Go" });
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("SwChip", () => {
  it("R2 aria-pressed follows selected, selected shows a check glyph, click calls onSelect", () => {
    const onSelect = vi.fn();
    const { rerender, container } = render(<SwChip selected={false} onSelect={onSelect}>Mum</SwChip>);
    const chip = screen.getByRole("button", { name: "Mum" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector("[aria-hidden='true']")).toBeNull();

    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledTimes(1);

    rerender(<SwChip selected onSelect={onSelect}>Mum</SwChip>);
    const selected = screen.getByRole("button", { name: "Mum" });
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
  });
});

describe("SwCard", () => {
  it("R3 applies tone classes and renders a link with href", () => {
    const { rerender } = render(<SwCard>Body</SwCard>);
    expect(screen.getByText("Body").className).toContain("tint");
    rerender(<SwCard tone="raised">Body</SwCard>);
    expect(screen.getByText("Body").className).toContain("raised");
    rerender(<SwCard href="/cover">Body</SwCard>);
    const link = screen.getByRole("link", { name: "Body" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/cover");
  });
});

describe("SwSoonTile", () => {
  it("R4 is aria-disabled, says coming soon, and has no focusable element", () => {
    const { container } = render(<SwSoonTile title="Claims" line="Track every claim." />);
    const tile = container.querySelector("[aria-disabled='true']");
    expect(tile).not.toBeNull();
    expect(screen.getByText(/coming soon/i)).toBeTruthy();
    expect(screen.getByText("Soon").tagName).toBe("SPAN");
    expect(container.querySelectorAll("a, button, input, select, textarea, [tabindex]").length).toBe(0);
  });
});

describe("sw.module.css", () => {
  const css = readFileSync(join(process.cwd(), "src/components/sw/sw.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("R5 has no hex, no box-shadow, no gradient, and spacing only from --sw-s* or 0", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/box-shadow\s*:\s*(?!none)/);
    expect(css).not.toMatch(/gradient\(/);
    const spacing = [...css.matchAll(/(?:^|[;{\s])(padding|margin|gap)[a-z-]*\s*:\s*([^;}]+)/g)];
    expect(spacing.length).toBeGreaterThan(0);
    for (const [, , value] of spacing) {
      for (const part of value.trim().split(/\s+/)) {
        expect(part, `spacing value "${value}"`).toMatch(/^(0|var\(--sw-s(-half|\d+)\))$/);
      }
    }
  });
});
