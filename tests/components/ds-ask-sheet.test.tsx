// @vitest-environment jsdom
// ARCH-DS T-DS4: the Ask sheet is one modal right-side sheet with a backdrop, one Escape, a focus trap and focus return.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "@/components/theme";
import { AppShell } from "@/components/shell";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/home",
  useSearchParams: () => new URLSearchParams(),
}));

// cmdk measures its list with ResizeObserver, which jsdom does not provide.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = vi.fn();

afterEach(() => { cleanup(); document.documentElement.setAttribute("data-theme", "light"); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const shell = async () => {
  render(<ThemeProvider><AppShell pathname="/home"><p>body</p></AppShell></ThemeProvider>);
  await flush();
};
const openFromTopBar = async () => {
  await shell();
  const ask = screen.getByTestId("topbar-ask");
  ask.focus();
  fireEvent.click(ask);
  return { ask, dialog: await screen.findByRole("dialog", { name: "Ask Knowvia" }) };
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask Knowvia" })).toBeNull());

describe("ARCH-DS Ask sheet", () => {
  it("top-bar Ask opens a modal dialog with a backdrop", async () => {
    const { dialog } = await openFromTopBar();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByTestId("ask-backdrop")).toBeInTheDocument();
  });

  it("one Escape in chat closes the sheet and focus returns to the top-bar Ask", async () => {
    const { ask, dialog } = await openFromTopBar();
    await waitFor(() => expect(dialog.getAttribute("data-view")).toBe("chat"));
    fireEvent.keyDown(window, { key: "Escape" });
    await closed();
    await waitFor(() => expect(ask).toHaveFocus());
  });

  it("with the palette open, Escape closes the palette first, then the sheet", async () => {
    await openFromTopBar();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const search = await screen.findByPlaceholderText("Go to a page, ask, or do something");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(search).not.toBeInTheDocument());
    expect(screen.getByRole("dialog", { name: "Ask Knowvia" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await closed();
  });

  it("clicking the backdrop closes the sheet", async () => {
    await openFromTopBar();
    fireEvent.click(screen.getByTestId("ask-backdrop"));
    await closed();
  });

  it("Saathi opens the same dialog", async () => {
    await shell();
    fireEvent.click(screen.getByTestId("saathi-ask"));
    const dialog = await screen.findByRole("dialog", { name: "Ask Knowvia" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getAllByRole("dialog", { name: "Ask Knowvia" })).toHaveLength(1);
  });

  it("Tab from the last control wraps to the first", async () => {
    const { dialog } = await openFromTopBar();
    const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.closest('[aria-hidden="true"]'));
    expect(focusables.length).toBeGreaterThan(1);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
  });
});
