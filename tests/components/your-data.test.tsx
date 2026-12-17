// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// Y5: Settings > Your data. Runs on the mock adapters (synthetic consents), spying on each privacy method.
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/settings/data" }));

import { adapters } from "@/adapters";
import { AdapterError } from "@/adapters/types";
import { resetMockPrivacy } from "@/adapters/mock/privacy";
import { backendPrivacy, memberPrivacy } from "@/adapters/privacy";
import { YourDataView } from "@/components/privacy/YourDataView";
import { PRIVACY_CONTACT } from "@/lib/privacy-contact";
import { MOCK_STATE_PREFIX, SESSION_STATE_PREFIX } from "@/lib/session-screen-state";

beforeEach(() => {
  sessionStorage.clear();
  resetMockPrivacy();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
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
    const trigger = screen.getByRole("button", { name: "Delete my household" });
    expect(trigger).toHaveClass("k-btn--danger");
    fireEvent.click(trigger);
    expect(erase).not.toHaveBeenCalled();
    const confirm = await screen.findByRole("button", { name: "Yes, delete my household" });
    expect(confirm).toHaveClass("k-btn--danger");
    fireEvent.click(confirm);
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

  it("a refused delete (demo household) stays on the page, shows why, and keeps session state intact", async () => {
    sessionStorage.setItem(`${SESSION_STATE_PREFIX}stress`, JSON.stringify({ bill: "1000" }));
    sessionStorage.setItem(`${MOCK_STATE_PREFIX}profile`, JSON.stringify({ placeSeq: 1 }));
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Delete my household" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, delete my household" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("demo household");
    expect(push).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(`${SESSION_STATE_PREFIX}stress`)).not.toBeNull();
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}profile`)).not.toBeNull();
  });

  it("successful household deletion flushes kv:screen:v1:* and kv:mock:v1:* before routing home", async () => {
    sessionStorage.setItem(`${SESSION_STATE_PREFIX}stress`, JSON.stringify({ bill: "500000" }));
    sessionStorage.setItem(`${MOCK_STATE_PREFIX}profile`, JSON.stringify({ placeSeq: 1 }));
    sessionStorage.setItem("other:key", "keep");
    vi.spyOn(adapters.privacy, "eraseHousehold").mockResolvedValue({ pending: 0 });
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Delete my household" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, delete my household" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(sessionStorage.getItem(`${SESSION_STATE_PREFIX}stress`)).toBeNull();
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}profile`)).toBeNull();
    expect(sessionStorage.getItem("other:key")).toBe("keep");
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

// T4: "One person's data". Member list is faked on the mock adapter; export and erase are spied, so no request leaves the test.
describe("T4 one person's data", () => {
  const MEMBERS = [
    { id: "o1", name: "Owner One", relation: null, ageYears: null, isOwner: true, isYou: true },
    { id: "m2", name: "Asha Test", relation: "Spouse", ageYears: 34, isOwner: false, isYou: false },
  ];
  const readyWithMembers = async () => {
    vi.spyOn(adapters.members, "list").mockResolvedValue(MEMBERS);
    await ready();
    await screen.findByRole("button", { name: "Asha Test" });
  };

  it("adds a One person's data section with one chip per member", async () => {
    await readyWithMembers();
    expect(screen.getByRole("heading", { name: "One person's data" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Owner One" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Asha Test" })).toBeInTheDocument();
  });

  it("downloads one person's file through member export and names it without an id", async () => {
    const exportMember = vi.spyOn(memberPrivacy, "exportMember").mockResolvedValue(new Blob(["{}"]));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    await readyWithMembers();
    fireEvent.click(screen.getByRole("button", { name: "Asha Test" }));
    fireEvent.click(screen.getByRole("button", { name: "Download Asha Test's data" }));
    await waitFor(() => expect(exportMember).toHaveBeenCalledTimes(1));
    expect(exportMember).toHaveBeenCalledWith("m2");
    expect(names).toEqual(["knowvia-person-data.json"]);
  });

  it("erase stays off until DELETE is typed, then calls member erase once with the typed word", async () => {
    const eraseMember = vi.spyOn(memberPrivacy, "eraseMember").mockResolvedValue({ status: "erased", pending: 0 });
    await readyWithMembers();
    fireEvent.click(screen.getByRole("button", { name: "Asha Test" }));
    const erase = screen.getByRole("button", { name: "Erase Asha Test's data" });
    expect(erase).toBeDisabled();
    const box = screen.getByRole("textbox", { name: "Type DELETE to erase Asha Test's data" });
    for (const wrong of ["delete", "DELET", "DELETE "]) {
      fireEvent.change(box, { target: { value: wrong } });
      expect(erase).toBeDisabled();
    }
    fireEvent.click(erase);
    expect(eraseMember).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "DELETE" } });
    fireEvent.click(erase);
    await waitFor(() => expect(eraseMember).toHaveBeenCalledTimes(1));
    expect(eraseMember).toHaveBeenCalledWith("m2", "DELETE");
    expect(await screen.findByText("Asha Test's data has been erased.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Asha Test" })).toBeNull();
    expect(push).not.toHaveBeenCalled(); // a person's erasure never signs the household out
  });

  it("says erasure has started, with the count, when the backend reports pending files", async () => {
    vi.spyOn(memberPrivacy, "eraseMember").mockResolvedValue({ status: "erasure_pending_storage", pending: 2 });
    await readyWithMembers();
    fireEvent.click(screen.getByRole("button", { name: "Asha Test" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Type DELETE to erase Asha Test's data" }), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Erase Asha Test's data" }));
    expect(await screen.findByText(/has started\. 2 stored files are still being removed/)).toBeInTheDocument();
    expect(screen.queryByText(/has been erased/)).toBeNull();
  });

  it("treats a 401/404 household erase retry as already erased and completes sign-out navigation (#639)", async () => {
    for (const code of ["NOT_FOUND", "UNAUTHENTICATED"] as const) {
      vi.spyOn(adapters.privacy, "eraseHousehold").mockRejectedValueOnce(new AdapterError(code));
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Delete my household" }));
      fireEvent.click(await screen.findByRole("button", { name: "Yes, delete my household" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
      cleanup();
      push.mockClear();
    }
  });

  it("hides 'You have no active permissions.' when analytics is granted (#641)", async () => {
    vi.spyOn(adapters.privacy, "listConsents").mockResolvedValue([]);
    vi.spyOn(adapters.privacy, "analytics").mockResolvedValue("granted");
    render(<YourDataView />);
    await screen.findByRole("switch", { name: "Usage analytics" });
    await waitFor(() => expect(screen.getByRole("switch", { name: "Usage analytics" })).toHaveAttribute("aria-checked", "true"));
    expect(screen.queryByText("You have no active permissions.")).toBeNull();

    cleanup();
    vi.spyOn(adapters.privacy, "listConsents").mockResolvedValue([]);
    vi.spyOn(adapters.privacy, "analytics").mockResolvedValue("denied");
    render(<YourDataView />);
    expect(await screen.findByText("You have no active permissions.")).toBeInTheDocument();
  });

  it("keeps the person and says so when erasure fails", async () => {
    vi.spyOn(memberPrivacy, "eraseMember").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE", true));
    await readyWithMembers();
    fireEvent.click(screen.getByRole("button", { name: "Asha Test" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Type DELETE to erase Asha Test's data" }), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Erase Asha Test's data" }));
    expect(await screen.findByText("Could not erase Asha Test's data. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Asha Test" })).toBeInTheDocument();
  });

  it("a retry after the person is already gone says already erased, not failure", async () => {
    vi.spyOn(memberPrivacy, "eraseMember").mockRejectedValue(new AdapterError("NOT_FOUND"));
    await readyWithMembers();
    fireEvent.click(screen.getByRole("button", { name: "Asha Test" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Type DELETE to erase Asha Test's data" }), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Erase Asha Test's data" }));
    expect(await screen.findByText("Asha Test's data was already erased.")).toBeInTheDocument();
    expect(screen.queryByText(/Could not erase/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Asha Test" })).toBeNull();
  });

  it("revokes the download URL after the click, not inside it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.spyOn(memberPrivacy, "exportMember").mockResolvedValue(new Blob(["{}"]));
      const revoke = vi.fn();
      Object.assign(URL, { createObjectURL: vi.fn(() => "blob:person"), revokeObjectURL: revoke });
      let revokedDuringClick = true;
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
        revokedDuringClick = revoke.mock.calls.length > 0;
      });
      await readyWithMembers();
      fireEvent.click(screen.getByRole("button", { name: "Asha Test" }));
      fireEvent.click(screen.getByRole("button", { name: "Download Asha Test's data" }));
      await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:person"));
      expect(revokedDuringClick).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the owner member has no Erase control", async () => {
    await readyWithMembers();
    fireEvent.click(screen.getByRole("button", { name: "Owner One" }));
    expect(screen.getByRole("button", { name: "Download Owner One's data" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Erase / })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /Type DELETE/ })).toBeNull();
    expect(screen.getByText(/Delete my household below/)).toBeInTheDocument();
  });

  it("a failed member list hides only that section, not the permissions", async () => {
    vi.spyOn(adapters.members, "list").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE", true));
    await ready();
    expect(screen.getByRole("button", { name: "Withdraw Reading your policy documents" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Asha Test" })).toBeNull();
    expect(screen.queryByText(/Could not load your data settings/)).toBeNull();
  });
});
