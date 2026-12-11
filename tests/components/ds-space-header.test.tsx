// @vitest-environment jsdom
// ARCH-DS T-DS3: every space page shows one h1 equal to its rail label, one SegmentedNav under it, and a top bar with search, Ask and theme.
// Runs the real AppShell and AgentProvider on the mock adapters, so the palette and header are proven through the real path.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { ThemeProvider } from "@/components/theme";
import { AppShell } from "@/components/shell";
import { PageTitle } from "@/components/type";
import { RAIL } from "@/lib/ia";

const nav = vi.hoisted(() => ({ path: "/home" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(),
}));

beforeAll(() => {
  // cmdk (the palette) needs these browser APIs, which jsdom does not provide.
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver = class { constructor(_onResize: ResizeObserverCallback) {} observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  nav.path = "/home";
  window.localStorage.clear();
});
afterEach(cleanup);

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const shellAt = async (path: string, body: React.ReactNode = <p>body</p>) => {
  nav.path = path;
  const view = render(<ThemeProvider><AppShell pathname={path}>{body}</AppShell></ThemeProvider>);
  await flush();
  return view;
};
const h1s = () => Array.from(document.querySelectorAll("h1")).map((h) => h.textContent);

describe("ARCH-DS space header", () => {
  it("each RAIL href and tab route renders one h1 equal to the space label", async () => {
    for (const place of RAIL) {
      for (const route of [place.href, ...place.tabs.map((t) => t.route)]) {
        cleanup();
        await shellAt(route);
        expect(h1s(), route).toEqual([place.label]);
      }
    }
  });

  it("SegmentedNav marks the current segment with aria-current page", async () => {
    await shellAt("/stress-test");
    const nav1 = screen.getByTestId("space-nav");
    expect(nav1.tagName).toBe("NAV");
    expect(nav1).toHaveAttribute("aria-label", "Money");
    const current = within(nav1).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual(["Stress test"]);
    expect(document.querySelectorAll('[data-testid="space-nav"]')).toHaveLength(1);
  });

  it("/policies/x shows h1 Policies and marks All policies", async () => {
    await shellAt("/policies/x");
    expect(h1s()).toEqual(["Policies"]);
    const current = within(screen.getByTestId("space-nav")).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual(["All policies"]);
  });

  it("/emergency and /covers/setup have an h1", async () => {
    await shellAt("/emergency");
    expect(h1s()).toEqual(["Help"]);
    cleanup();
    await shellAt("/covers/setup");
    expect(h1s()).toEqual(["Policies"]);
  });

  it("Today has no segmented nav", async () => {
    await shellAt("/home");
    expect(screen.queryByTestId("space-nav")).toBeNull();
    expect(h1s()).toEqual(["Today"]);
  });

  it("PageTitle is h2 inside the shell and h1 outside", async () => {
    await shellAt("/family", <PageTitle>Lead line</PageTitle>);
    expect(screen.getByRole("heading", { level: 2, name: "Lead line" })).toBeInTheDocument();
    expect(h1s()).toEqual(["Family"]);
    cleanup();
    render(<PageTitle>Public title</PageTitle>);
    expect(screen.getByRole("heading", { level: 1, name: "Public title" })).toBeInTheDocument();
  });

  it("page metadata titles match the ARCH-DS table", () => {
    const table: Record<string, string> = {
      "home": "Today",
      "policies": "Policies",
      "family": "Family",
      "money": "Money",
      "hospitals": "Help",
      "profile": "You",
      "covers/declarations": "Health details · Policies",
      "policies/[id]": "Policy details · Policies",
      "covers/add": "Add a policy · Policies",
      "covers/setup": "Finish setup · Policies",
      "covers/review": "What we found · Policies",
      "chat": "Ask · Policies",
      "review": "Things to check · Policies",
      "family/memory": "Cover memory · Family",
      "cards": "Cards and wallet · Family",
      "tools": "Calculators · Money",
      "stress-test": "Stress test · Money",
      "compare": "Compare · Money",
      "emergency": "Emergency · Help",
      "desk": "Claims · Help",
      "shortcuts": "Shortcuts · Help",
      "settings": "Settings · You",
      "settings/data": "Your data · You",
    };
    for (const [route, title] of Object.entries(table)) {
      const source = readFileSync(`src/app/(app)/${route}/page.tsx`, "utf8");
      const found = source.match(/metadata\s*=\s*\{\s*title:\s*"([^"]*)"/)?.[1];
      expect(found, route).toBe(title);
    }
  });

  it("no element carries data-testid page-subtabs", async () => {
    for (const route of ["/home", "/policies", "/money", "/hospitals", "/you", "/profile"]) {
      cleanup();
      await shellAt(route);
      expect(document.querySelector('[data-testid="page-subtabs"]'), route).toBeNull();
    }
  });

  it("palette groups Go to by the six spaces", async () => {
    await shellAt("/home");
    fireEvent.click(screen.getByRole("button", { name: /Search or jump to/ }));
    // The palette is a dynamic import mounted by AgentLayer, so wait for its input before reading the groups.
    await screen.findByPlaceholderText(/Go to a page/);
    const headings = Array.from(document.querySelectorAll("[cmdk-group-heading]")).map((h) => h.textContent);
    for (const place of RAIL) expect(headings, place.label).toContain(`Go to · ${place.label}`);
    expect(headings.join("|")).not.toContain("My family");
    expect(headings.join("|")).not.toContain("My cover");
    expect(headings.join("|")).not.toContain("My money");
  });

  it("no old space names render as headings in the shell", async () => {
    const old = ["My policies", "Your household", "Premiums and bills", "Calculators", "Network hospitals", "Declarations and money", "Settings", "Your profile"];
    for (const route of ["/policies", "/family", "/money", "/tools", "/hospitals", "/covers/declarations", "/settings", "/profile"]) {
      cleanup();
      await shellAt(route);
      const names = screen.queryAllByRole("heading").map((h) => h.textContent);
      for (const name of old) expect(names, `${route} ${name}`).not.toContain(name);
    }
    // The page-level leads that repeated those names are removed from the sources.
    const has = (file: string, re: RegExp) => re.test(readFileSync(file, "utf8"));
    expect(has("src/app/(app)/money/page.tsx", /<PageTitle>/)).toBe(false);
    expect(has("src/app/(app)/tools/page.tsx", /<PageTitle>/)).toBe(false);
    for (const route of ["settings", "settings/data", "profile"]) expect(has(`src/app/(app)/${route}/page.tsx`, /<HelpHead/), route).toBe(false);
    expect(has("src/components/cover-real/RealPolicies.tsx", /<PageTitle>My policies<\/PageTitle>/)).toBe(false);
  });
});
