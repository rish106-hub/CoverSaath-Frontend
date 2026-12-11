// @vitest-environment jsdom
// Day|Dark toggle: pressed state follows the theme, clicking persists it, icons come from the shared set.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider, ThemeToggle } from "@/components/theme";

beforeEach(() => {
  document.documentElement.setAttribute("data-theme", "light");
  localStorage.clear();
});
afterEach(cleanup);

function renderToggle() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

describe("ThemeToggle", () => {
  it("T1 marks Day pressed and Dark not pressed in the light theme", () => {
    renderToggle();
    expect(screen.getByRole("button", { name: "Day theme" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Dark theme" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("T2 clicking Dark sets data-theme and the stored choice", () => {
    renderToggle();
    fireEvent.click(screen.getByRole("button", { name: "Dark theme" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("knowvia-theme")).toBe("dark");
    expect(screen.getByRole("button", { name: "Dark theme" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("T3 is a named group, uses shared icons, and has no text glyph", () => {
    const { container } = renderToggle();
    expect(screen.getByRole("group", { name: "Colour theme" })).not.toBeNull();
    for (const name of ["Day theme", "Dark theme"]) {
      expect(screen.getByRole("button", { name }).querySelector("svg[data-icon]")).not.toBeNull();
    }
    expect(container.innerHTML).not.toContain("◐");
  });
});
