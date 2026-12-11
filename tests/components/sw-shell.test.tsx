// @vitest-environment jsdom
// Still Water app shell: six-space rail, top-bar Ask button, Saathi mounted once, bottom bar from one nav.
// Runs the real AgentProvider on the mock adapters so "Ask opens the chat view" is proven through the real path.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ThemeProvider } from "@/components/theme";
import { AppShell } from "@/components/shell";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { RAIL, railFor } from "@/lib/ia";
import { useSaathiVisible } from "@/components/saathi";

const nav = vi.hoisted(() => ({ path: "/home" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  nav.path = "/home";
  window.localStorage.clear();
});
afterEach(cleanup);

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const shellAt = async (path: string) => {
  nav.path = path;
  const view = render(<ThemeProvider><AppShell pathname={path}><p>body</p></AppShell></ThemeProvider>);
  await flush();
  return view;
};

describe("H1 railFor places every route in exactly one space", () => {
  it("returns its own space for every tab route and every href", () => {
    for (const place of RAIL) {
      expect(railFor(place.href)?.id, place.href).toBe(place.id);
      for (const t of place.tabs) expect(railFor(t.route)?.id, t.route).toBe(place.id);
    }
    for (const path of ["/policies/x", "/covers/add"]) expect(railFor(path)?.id, path).toBe("covers");
  });
  it("lists /chat once and keeps /settings out of Help", () => {
    const owners = RAIL.filter((p) => p.tabs.some((t) => t.route === "/chat"));
    expect(owners.map((p) => p.id)).toEqual(["covers"]);
    expect(railFor("/settings")?.id).toBe("you");
    expect(railFor("/settings")?.id).not.toBe("help");
    const everyRoute = RAIL.flatMap((p) => p.tabs.map((t) => t.route));
    expect(new Set(everyRoute).size).toBe(everyRoute.length);
  });
});

describe("H2 rail rows", () => {
  it("renders label, icon and area colour for every RAIL entry", () => {
    render(<AppSidebar pathname="/home" />);
    const navEl = screen.getByRole("navigation", { name: "Knowvia sections" });
    for (const p of RAIL) {
      const link = within(navEl).getByRole("link", { name: p.label });
      expect(link).toHaveAttribute("href", p.href);
      expect(link).toHaveAttribute("data-area", p.area);
      expect(link.querySelector(`svg[data-icon="${p.icon}"]`), p.id).not.toBeNull();
      // No text glyph: the only text in the link is the label.
      expect(link.textContent).toBe(p.label);
    }
  });
});

describe("H3 current space", () => {
  it("marks only Family on /family/memory", () => {
    render(<AppSidebar pathname="/family/memory" />);
    const navEl = screen.getByRole("navigation", { name: "Knowvia sections" });
    const current = within(navEl).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual(["Family"]);
  });
});

describe("H4 top-bar Ask", () => {
  it("has a labelled Ask a question trigger that opens the chat view", async () => {
    await shellAt("/home");
    const ask = screen.getByRole("button", { name: "Ask a question" });
    expect(ask).toHaveAttribute("data-ask-trigger");
    expect(ask).toHaveAttribute("data-testid", "topbar-ask");
    fireEvent.click(ask);
    const dialog = await screen.findByRole("dialog", { name: "Ask Knowvia" });
    expect(dialog.getAttribute("data-view")).toBe("chat");
  });
  it("has no button named exactly Ask in the shell", async () => {
    await shellAt("/home");
    expect(screen.queryByRole("button", { name: "Ask" })).toBeNull();
  });
});

describe("H5 Saathi is mounted once", () => {
  it("renders once on /home and disappears when the visitor hides Saathi", async () => {
    function Hider() {
      const [, setVisible] = useSaathiVisible();
      return <button type="button" onClick={() => setVisible(false)}>hide saathi</button>;
    }
    nav.path = "/home";
    render(<ThemeProvider><AppShell pathname="/home"><Hider /></AppShell></ThemeProvider>);
    await flush();
    expect(screen.getAllByTestId("saathi-ask")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "hide saathi" }));
    await waitFor(() => expect(screen.queryByTestId("saathi-ask")).toBeNull());
  });
  it("is not rendered in the bare add-a-policy wizard", async () => {
    await shellAt("/covers/add");
    expect(screen.queryByTestId("saathi-ask")).toBeNull();
  });
});

describe("H6 Saathi steps aside while Ask is open", () => {
  it("is hidden once the chat view is open", async () => {
    await shellAt("/home");
    expect(screen.getByTestId("saathi-ask")).toHaveAttribute("data-hidden", "false");
    fireEvent.click(screen.getByTestId("saathi-ask"));
    await screen.findByRole("dialog", { name: "Ask Knowvia" });
    expect(screen.getByTestId("saathi-ask")).toHaveAttribute("data-hidden", "true");
  });
});

describe("H7 retired shell parts", () => {
  it("renders no AskBar form and no viewport gate", async () => {
    await shellAt("/home");
    expect(screen.queryByRole("search", { name: "Ask about your cover" })).toBeNull();
    expect(screen.queryByTestId("viewport-gate")).toBeNull();
  });
});
