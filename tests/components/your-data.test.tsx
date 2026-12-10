// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// Y5: Settings > Your data. Runs on the mock adapters (synthetic consents), spying on each privacy method.
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/settings/data" }));

import { adapters } from "@/adapters";
import { AdapterError } from "@/adapters/types";
import { resetMockPrivacy } from "@/adapters/mock/privacy";
import { backendPrivacy } from "@/adapters/privacy";
import { YourDataView } from "@/components/privacy/YourDataView";
import { PRIVACY_CONTACT } from "@/lib/privacy-contact";

beforeEach(() => {
  resetMockPrivacy();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ready = async () => {
  render(<YourDataView />);
  await screen.findByRole("button", { name: "Withdraw Reading your policy documents" }, { timeout: 8000 });
};

describe("Y5 YourDataView", () => {
  it("shows the four sections and one row per active permission", async () => {
    await ready();
    for (const h of ["Download your data", "Permissions", "Delete", "Questions"]) expect(screen.getByRole("heading", { name: h })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Withdraw / })).toHaveLength(2);
    expect(screen.getByRole("switch", { name: "Usage analytics" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("link", { name: PRIVACY_CONTACT.email })).toHaveAttribute("href", `mailto:${PRIVACY_CONTACT.email}`);
    expect(screen.getByText(new RegExp(PRIVACY_CONTACT.officerTitle))).toBeInTheDocument();
  });

  it("download calls exportData once and saves knowvia-data.json", async () => {
    const exportData = vi.spyOn(adapters.privacy, "exportData");
    const create = vi.fn(() => "blob:test");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download my data" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(exportData).toHaveBeenCalledTimes(1);
    expect(names).toEqual(["knowvia-data.json"]);
    expect(revoke).toHaveBeenCalledWith("blob:test");
  });

  it("withdrawing a permission calls withdrawConsent once and removes its row", async () => {
    const withdraw = vi.spyOn(adapters.privacy, "withdrawConsent");
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Withdraw Reading your policy documents" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Withdraw Reading your policy documents" })).toBeNull());
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith("demo-consent-1");
    expect(screen.getByRole("button", { name: "Withdraw Answering your questions about your cover" })).toBeInTheDocument();
  });

  it("keeps the row and says so when a withdrawal fails", async () => {
    vi.spyOn(adapters.privacy, "withdrawConsent").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE", true));
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Withdraw Reading your policy documents" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not withdraw this permission");
    expect(screen.getByRole("button", { name: "Withdraw Reading your policy documents" })).toBeInTheDocument();
  });

  it("the analytics switch calls setAnalytics once per tap and fires knowvia:analytics-consent", async () => {
    const set = vi.spyOn(adapters.privacy, "setAnalytics");
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener("knowvia:analytics-consent", listen);
    await ready();
    const sw = screen.getByRole("switch", { name: "Usage analytics" });
    fireEvent.click(sw);
    await waitFor(() => expect(seen).toEqual(["granted"]));
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenLastCalledWith("granted");
    await waitFor(() => expect(screen.getByRole("switch", { name: "Usage analytics" })).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByRole("switch", { name: "Usage analytics" }));
    await waitFor(() => expect(seen).toEqual(["granted", "denied"]));
    expect(set).toHaveBeenCalledTimes(2);
    window.removeEventListener("knowvia:analytics-consent", listen);
  });

  it("a failed opt-in leaves the switch off", async () => {
    vi.spyOn(adapters.privacy, "setAnalytics").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE", true));
    await ready();
    fireEvent.click(screen.getByRole("switch", { name: "Usage analytics" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("switch", { name: "Usage analytics" })).toHaveAttribute("aria-checked", "false"));
  });

  it("delete needs two taps and routes home on success", async () => {
    const erase = vi.spyOn(adapters.privacy, "eraseHousehold").mockResolvedValue({ pending: 0 });
    await ready();
    expect(screen.queryByRole("button", { name: "Yes, delete my household" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete my household" }));
    expect(erase).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Yes, delete my household" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(erase).toHaveBeenCalledTimes(1);
  });

  it("Keep my data backs out of the delete without a call", async () => {
    const erase = vi.spyOn(adapters.privacy, "eraseHousehold");
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Delete my household" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep my data" }));
    expect(screen.getByRole("button", { name: "Delete my household" })).toBeInTheDocument();
    expect(erase).not.toHaveBeenCalled();
  });

  it("a refused delete (demo household) stays on the page and shows why", async () => {
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Delete my household" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, delete my household" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("demo household");
    expect(push).not.toHaveBeenCalled();
  });
});

describe("A2F analytics withdrawal and the permission rows", () => {
  const listenForAnalyticsEvents = () => {
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener("knowvia:analytics-consent", listen);
    return { seen, stop: () => window.removeEventListener("knowvia:analytics-consent", listen) };
  };

  it("T1 withdrawing analytics fires the event even when the backend fails, and still rejects", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: false, code: "BACKEND_UNREACHABLE" }), { status: 500 }));
    const { seen, stop } = listenForAnalyticsEvents();
    try {
      await expect(backendPrivacy.setAnalytics("denied")).rejects.toBeInstanceOf(AdapterError);
      expect(seen).toEqual(["denied"]);
    } finally {
      stop();
      vi.unstubAllGlobals();
    }
  });

  it("T2 opting in fires no event when the backend fails", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: false, code: "BACKEND_UNREACHABLE" }), { status: 500 }));
    const { seen, stop } = listenForAnalyticsEvents();
    try {
      await expect(backendPrivacy.setAnalytics("granted")).rejects.toBeInstanceOf(AdapterError);
      expect(seen).toEqual([]);
    } finally {
      stop();
      vi.unstubAllGlobals();
    }
  });

  it("T8 an active analytics permission has no Withdraw row; the switch still renders", async () => {
    vi.spyOn(adapters.privacy, "listConsents").mockResolvedValue([
      { id: "c-doc", purpose: "document_processing", label: "Reading your policy documents", recipients: [], grantedAt: "2026-12-01T00:00:00Z" },
      { id: "c-an", purpose: "analytics", label: "Usage analytics", recipients: [], grantedAt: "2026-12-01T00:00:00Z" },
    ]);
    await ready();
    expect(screen.queryByRole("button", { name: "Withdraw Usage analytics" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Withdraw / })).toHaveLength(1);
    expect(screen.getByRole("switch", { name: "Usage analytics" })).toBeInTheDocument();
  });
});
