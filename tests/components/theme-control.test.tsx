// @vitest-environment jsdom
// Light | Dark | System control: names, System following the OS, persistence switch and the change callback.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { adapters } from "@/adapters";
import { THEME_KEY, ThemeControl, ThemeProvider } from "@/components/theme";

function stubOsDark(dark: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("dark") && dark,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function renderControl(props: Parameters<typeof ThemeControl>[0] = {}) {
  return render(
    <ThemeProvider>
      <ThemeControl {...props} />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  document.documentElement.setAttribute("data-theme", "light");
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ThemeControl", () => {
  it("renders Light, Dark and System in a group named Theme", () => {
    renderControl();
    const group = screen.getByRole("group", { name: "Theme" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Light", "Dark", "System"]);
  });

  it("System follows matchMedia and stores system", () => {
    stubOsDark(true);
    vi.spyOn(adapters.preferences, "update").mockResolvedValue(undefined as never);
    renderControl();
    fireEvent.click(screen.getByRole("button", { name: "System" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("system");
    expect(screen.getByRole("button", { name: "System" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("persist false does not call preferences.update", () => {
    const update = vi.spyOn(adapters.preferences, "update").mockResolvedValue(undefined as never);
    renderControl({ persist: false });
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(update).not.toHaveBeenCalled();
  });

  it("persists the choice by default", () => {
    const update = vi.spyOn(adapters.preferences, "update").mockResolvedValue(undefined as never);
    renderControl();
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(update).toHaveBeenCalledWith({ theme: "dark" });
  });

  it("onChange receives the pref", () => {
    vi.spyOn(adapters.preferences, "update").mockResolvedValue(undefined as never);
    const onChange = vi.fn();
    renderControl({ onChange });
    fireEvent.click(screen.getByRole("button", { name: "System" }));
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["system", "light"]);
  });
});
