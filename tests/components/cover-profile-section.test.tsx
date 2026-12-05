// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { adapters, AdapterError } from "@/adapters";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/profile",
}));

import { CoverProfileSection } from "@/components/profile/CoverProfileSection";
import { ProfileView } from "@/components/profile/ProfileView";
import { invalidateMe } from "@/components/shell/useMe";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  invalidateMe();
});

describe("Your cover section (E19)", () => {
  it("shows money, dates, unknown facts, page and the Finish setup link from the mock cover profile", async () => {
    render(<CoverProfileSection logoFiles={{}} />);
    const first = (await screen.findAllByRole("listitem", { name: "Your policy" }))[0];
    expect(within(first).getByText("Sum insured")).toBeInTheDocument();
    expect(within(first).getByText("Rs 5,00,000")).toBeInTheDocument();
    expect(within(first).getByText("page 2")).toBeInTheDocument();
    expect(within(first).getByText("1 Apr 2025")).toBeInTheDocument();
    expect(within(first).getAllByText("Not found in your policy").length).toBeGreaterThan(0);
    expect(within(first).getByText(/Ravi Verma/)).toBeInTheDocument();
    const finish = within(first).getByRole("link", { name: "Finish setup" });
    expect(finish.getAttribute("href")).toMatch(/^\/covers\/setup\?holding=/);
  });

  it("has no Finish setup link on a ready holding and renders no addable prompt", async () => {
    render(<CoverProfileSection logoFiles={{}} />);
    const items = await screen.findAllByRole("listitem", { name: "Your policy" });
    expect(items).toHaveLength(2);
    expect(within(items[1]).queryByRole("link", { name: "Finish setup" })).toBeNull();
    expect(screen.queryByText(/Add more details/i)).toBeNull();
    expect(screen.queryByText("Purchase channel")).toBeNull();
  });

  it("formats enum values with spaces and names the holding by product, then insurer", async () => {
    const base = await adapters.coverProfile.get();
    const h = structuredClone(base.holdings[0]);
    h.productName = "Family Floater";
    h.insurerName = "Example Insurer";
    h.insurerSlug = "example-insurer";
    h.facts = h.facts.map((f) => (f.factKey === "seller_type" ? { ...f, status: "extracted_unverified" as const, value: { value: "direct_online" } } : f));
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue({ ...base, holdings: [h] });
    render(<CoverProfileSection logoFiles={{ "example-insurer": "insurer-example-insurer.svg" }} />);
    const item = await screen.findByRole("listitem", { name: "Family Floater" });
    expect(within(item).getByText("direct online")).toBeInTheDocument();
    expect(item.querySelector("img")?.getAttribute("src")).toBe("/logos/insurer-example-insurer.svg");
  });

  it("shows the insurer name tile when no logo file is approved", async () => {
    const base = await adapters.coverProfile.get();
    const h = { ...structuredClone(base.holdings[0]), insurerName: "Example Insurer", insurerSlug: "example-insurer" };
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue({ ...base, holdings: [h] });
    render(<CoverProfileSection logoFiles={{}} />);
    const item = await screen.findByRole("listitem", { name: "Example Insurer" });
    expect(item.querySelector("img")).toBeNull();
    expect(within(item).getAllByText("Example Insurer").length).toBeGreaterThan(0);
  });

  it("shows a conflicting fact with no value as different values, never as not found", async () => {
    const base = await adapters.coverProfile.get();
    const h = structuredClone(base.holdings[0]);
    h.facts = h.facts.filter((f) => f.factKey === "end_date");
    expect(h.facts[0].status).toBe("conflicting");
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue({ ...base, holdings: [h] });
    render(<CoverProfileSection logoFiles={{}} />);
    const item = await screen.findByRole("listitem", { name: "Your policy" });
    expect(within(item).getByText("Your documents show different values")).toBeInTheDocument();
    expect(within(item).queryByText("Not found in your policy")).toBeNull();
  });

  it("never calls fetch in mock mode", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    render(<CoverProfileSection logoFiles={{}} />);
    await screen.findAllByRole("listitem", { name: "Your policy" });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("Your cover load failure (E20)", () => {
  it("shows the error line with Reload, and the other sections still render", async () => {
    const get = vi.spyOn(adapters.coverProfile, "get").mockRejectedValueOnce(new AdapterError("BACKEND_DOWN", true));
    render(<ProfileView logos={{ digilocker: <i>DL</i>, abha: <i>AB</i> }} />);
    expect(await screen.findByText("Couldn't load your cover. Try again.")).toBeInTheDocument();
    for (const h of ["You", "Address", "Location", "Account"]) expect(screen.getByRole("heading", { name: h })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your cover" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByText("Couldn't load your cover. Try again.")).toBeNull());
    expect(get).toHaveBeenCalledTimes(2);
    expect((await screen.findAllByText("Rs 5,00,000")).length).toBeGreaterThan(0);
  });

  it("puts Your cover first", () => {
    render(<ProfileView logos={{ digilocker: <i>DL</i>, abha: <i>AB</i> }} />);
    const heads = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads[0]).toBe("Your cover");
  });
});
