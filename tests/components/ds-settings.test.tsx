// @vitest-environment jsdom
// ARCH-DS T-DS4: Settings groups Display, Account and Connections, with the shared Light/Dark/System control.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { adapters } from "@/adapters";
import { backendCovers } from "@/adapters/covers";
import { invalidateMe } from "@/components/shell/useMe";
import { ThemeProvider } from "@/components/theme";
import { SettingsView } from "@/components/help/SettingsView";

vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/settings" }));

const ME = { householdId: "h", householdName: "H", owner: { id: "o", displayName: "Owner" }, source: "backend" as const };

beforeEach(() => {
  invalidateMe();
  vi.spyOn(adapters.household, "me").mockResolvedValue(ME);
  vi.spyOn(adapters.members, "list").mockResolvedValue([]);
  vi.spyOn(backendCovers, "holdingsView").mockResolvedValue({ holdings: [], creationIssues: [] } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const view = async () => {
  const out = render(<ThemeProvider><SettingsView logos={{ digilocker: null, abha: null }} /></ThemeProvider>);
  await screen.findByText("Reduce motion");
  return out;
};

describe("ARCH-DS Settings", () => {
  it("theme row shows Light, Dark and System", async () => {
    await view();
    const group = screen.getByRole("group", { name: "Theme" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Light", "Dark", "System"]);
  });

  it("choosing System saves theme system through preferences.save", async () => {
    const save = vi.spyOn(adapters.preferences, "save").mockResolvedValue(undefined as never);
    await view();
    const system = within(screen.getByRole("group", { name: "Theme" })).getByRole("button", { name: "System" });
    await waitFor(() => expect(system).toBeEnabled());
    fireEvent.click(system);
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ theme: "system" })));
  });

  it("three upcoming features sit in one Connections section", async () => {
    const { container } = await view();
    expect(Array.from(container.querySelectorAll("section[aria-label]")).map((n) => n.getAttribute("aria-label"))).toEqual(["Display", "Account", "Connections"]);
    const connections = container.querySelector('section[aria-label="Connections"]') as HTMLElement;
    expect(connections.querySelectorAll('[aria-disabled="true"]')).toHaveLength(3);
    expect(container.querySelectorAll('[aria-disabled="true"]')).toHaveLength(3);
  });

  it("no Segmented theme control remains", async () => {
    await view();
    const groups = screen.getAllByRole("group", { name: "Theme" });
    expect(groups).toHaveLength(1);
    // ThemeControl marks its buttons with data-seg; the old Segmented primitive does not.
    for (const b of within(groups[0]).getAllByRole("button")) expect(b).toHaveAttribute("data-seg");
  });
});
