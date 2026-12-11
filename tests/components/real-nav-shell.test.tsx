// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const me = vi.hoisted(() => ({ state: { status: "ready", me: { source: "backend" } } as unknown }));
vi.mock("@/components/shell/useMe", () => ({ useMe: () => ({ state: me.state, retry: vi.fn() }) }));
vi.mock("@/components/shell/UserChip", () => ({ UserChip: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/policies", useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { AppSidebar } from "@/components/shell/AppSidebar";
import { PageHeader } from "@/components/shell/PageHeader";

afterEach(cleanup);
const hrefs = () => Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));

describe("shell nav by account kind", () => {
  it("real account: no dead-end links in the rail or the Covers tabs", async () => {
    me.state = { status: "ready", me: { source: "backend" } };
    render(<AppSidebar pathname="/policies" />);
    render(<PageHeader pathname="/chat" />);
    await act(async () => {});
    const h = hrefs();
    for (const x of ["/assistant", "/cards", "/desk", "/shortcuts", "/review"]) expect(h).not.toContain(x);
    expect(h).toContain("/hospitals");
    // Help sub-tab Emergency keeps /emergency for real accounts: the page shows the live call numbers.
    cleanup();
    render(<PageHeader pathname="/hospitals" />);
    expect(screen.getByRole("link", { name: "Emergency" })).toHaveAttribute("href", "/emergency");
    expect(screen.queryByRole("button", { name: "Help" })).toBeNull();
  });

  it("session still loading: demo-only links do not flash", async () => {
    me.state = { status: "loading" };
    render(<AppSidebar pathname="/policies" />);
    await act(async () => {});
    expect(hrefs()).not.toContain("/assistant");
  });

  it("demo account: nav unchanged", async () => {
    me.state = { status: "ready", me: { source: "mock" } };
    render(<AppSidebar pathname="/policies" />);
    await act(async () => {});
    const h = hrefs();
    // The rail is the same six spaces for every audience.
    for (const x of ["/home", "/policies", "/family", "/money", "/hospitals", "/profile", "/covers/add"]) expect(h).toContain(x);
  });
});
