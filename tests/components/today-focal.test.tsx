// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { adapters, AdapterError } from "@/adapters";
import type { CoverProfile } from "@/adapters/setup-contract";
import { TodayFocal } from "@/components/today";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const isoDaysAhead = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const renewalProfile = (page: number | null): CoverProfile => ({
  version: "cover-profile/v1", householdId: "hh1",
  holdings: [{
    holdingId: "h9", status: "parsed", insurerName: "Example Insurer", productName: "Example Plan", setupStep: "ready", people: [],
    facts: [{ factKey: "renewal_date", status: "user_confirmed", value: { iso: isoDaysAhead(5) }, page }],
  }],
});
const stubMembers = () => vi.spyOn(adapters.members, "list").mockResolvedValue([]);

describe("TodayFocal", () => {
  it("C1 falls back to the Ask card when the profile read fails, and shows no error text", async () => {
    vi.spyOn(adapters.coverProfile, "get").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE", true));
    stubMembers();
    render(<TodayFocal />);
    await waitFor(() => expect(screen.getByTestId("today-focal").getAttribute("data-kind")).toBe("ask"));
    expect(screen.getByRole("link", { name: "Ask now" }).getAttribute("href")).toContain("/chat?q=");
    expect(document.body.textContent ?? "").not.toMatch(/error|unreachable|failed/i);
  });

  it("C2 shows the renewal heading, the page chip and the policy link", async () => {
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue(renewalProfile(3));
    stubMembers();
    render(<TodayFocal />);
    expect(await screen.findByRole("heading", { name: /Example Plan renews on/ })).toBeInTheDocument();
    expect(screen.getByText("Page 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open policy" }).getAttribute("href")).toBe("/policies/h9");
    expect(screen.getByTestId("today-focal").getAttribute("data-kind")).toBe("renewal");
  });

  it("C2b shows no page chip when the page is null", async () => {
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue(renewalProfile(null));
    stubMembers();
    render(<TodayFocal />);
    await screen.findByRole("heading", { name: /renews on/ });
    expect(screen.queryByText(/^Page /)).toBeNull();
  });

  it("C3 is busy and empty of text while loading", () => {
    vi.spyOn(adapters.coverProfile, "get").mockReturnValue(new Promise(() => {}));
    vi.spyOn(adapters.members, "list").mockReturnValue(new Promise(() => {}));
    render(<TodayFocal />);
    const card = screen.getByTestId("today-focal");
    expect(card.getAttribute("aria-busy")).toBe("true");
    expect(card.textContent).toBe("");
  });

  it("C4 renders nothing for a profile with no holdings", async () => {
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue({ version: "cover-profile/v1", householdId: "hh1", holdings: [] });
    stubMembers();
    render(<TodayFocal />);
    await waitFor(() => expect(screen.queryByTestId("today-focal")).toBeNull());
  });

  it("C5 never says sample", async () => {
    vi.spyOn(adapters.coverProfile, "get").mockResolvedValue(renewalProfile(2));
    stubMembers();
    render(<TodayFocal />);
    await screen.findByTestId("today-focal");
    await screen.findByRole("heading");
    expect(document.body.textContent ?? "").not.toMatch(/sample/i);
  });
});
