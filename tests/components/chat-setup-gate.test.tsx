// @vitest-environment jsdom
// The "Finish setup" gate on /chat: shown while the holding's setup step is not ready, and fails open on every fault.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PROFILE_SETUP_STEPS } from "@/adapters/setup-contract";
import { AdapterError } from "@/adapters/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/chat" }));

const h = vi.hoisted(() => ({
  view: vi.fn(),
  startThread: vi.fn(),
  turn: vi.fn(),
  holdings: [] as { id: string; status: string }[],
}));
vi.mock("@/adapters", () => ({
  adapters: {
    covers: { holdings: async () => h.holdings },
    setup: { view: (...a: unknown[]) => h.view(...a) },
    chat: { startThread: (...a: unknown[]) => h.startThread(...a), turn: (...a: unknown[]) => h.turn(...a), consent: async () => true, grantConsent: vi.fn(), revokeConsent: vi.fn() },
    voice: { supported: () => false, listen: vi.fn(), stop: vi.fn() },
  },
}));

import { ChatView } from "@/components/chat/ChatView";

const stepView = (step: string) => ({ step, holdingId: "hold-1", revision: 0 });
const gateLink = () => screen.queryByRole("link", { name: "Finish setup" });
const composer = () => screen.queryByRole("textbox", { name: "Your question" });

beforeEach(() => {
  h.holdings = [{ id: "hold-1", status: "ready" }];
  h.view.mockReset().mockResolvedValue(stepView("confirm_people"));
  h.startThread.mockReset().mockResolvedValue({ id: "th-1", holdingId: "hold-1" });
  h.turn.mockReset().mockImplementation(async (_id: string, _in: unknown, on: (e: unknown) => void) => {
    on({ type: "answer", data: { turnId: "t1", status: "evidence_found", intent: "x", answer: "Thirty days.", answerSource: "deterministic", factsUsed: [], computed: null, openConflicts: [] } });
    on({ type: "done", data: {} });
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("chat setup gate", () => {
  it("shows the gate and no composer for every setup step except ready", async () => {
    const notReady = PROFILE_SETUP_STEPS.filter((s) => s !== "ready");
    expect(notReady.length).toBeGreaterThan(0);
    for (const step of notReady) {
      h.view.mockResolvedValue(stepView(step));
      render(<ChatView />);
      const link = await screen.findByRole("link", { name: "Finish setup" });
      expect(link.getAttribute("href")).toBe("/covers/setup?holding=hold-1");
      expect(screen.getByText("Answers about illnesses are more exact once you finish setup.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Skip for now" })).toBeInTheDocument();
      expect(composer()).toBeNull();
      cleanup();
    }
  });

  it("skip opens chat for this visit only, writes nothing to storage, and another holding shows the gate again", async () => {
    const local = vi.spyOn(Storage.prototype, "setItem");
    const cookie = vi.spyOn(document, "cookie", "set");
    h.holdings = [{ id: "hold-1", status: "ready" }, { id: "hold-2", status: "ready" }];
    const first = render(<ChatView />);
    await screen.findByRole("link", { name: "Finish setup" });
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    const box = await screen.findByRole("textbox", { name: "Your question" });
    fireEvent.change(box, { target: { value: "What are my waiting periods?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect((await screen.findAllByText("Thirty days.")).length).toBeGreaterThan(0);
    // Another holding: the gate is back.
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "hold-1" } });
    await waitFor(() => expect(gateLink()).not.toBeNull());
    expect(composer()).toBeNull();
    expect(local).not.toHaveBeenCalled();
    expect(cookie).not.toHaveBeenCalled();
    // A fresh mount: the gate is back.
    first.unmount();
    render(<ChatView />);
    await screen.findByRole("link", { name: "Finish setup" });
    expect(composer()).toBeNull();
  });

  it("opens chat with no gate when setup is ready", async () => {
    h.view.mockResolvedValue(stepView("ready"));
    render(<ChatView />);
    expect(await screen.findByRole("textbox", { name: "Your question" })).toBeInTheDocument();
    expect(gateLink()).toBeNull();
  });

  it("fails open on every refusal the setup read can give", async () => {
    for (const code of ["HOLDING_NOT_FOUND", "HOLDINGS_DISABLED", "BACKEND_UNREACHABLE", "BACKEND_BAD_RESPONSE", "SOMETHING_ELSE"]) {
      h.view.mockReset().mockRejectedValue(new AdapterError(code));
      render(<ChatView />);
      expect(await screen.findByRole("textbox", { name: "Your question" })).toBeInTheDocument();
      expect(gateLink()).toBeNull();
      cleanup();
    }
  });

  it("fails open when the setup read has not answered after 3000 ms", async () => {
    h.view.mockReturnValue(new Promise(() => undefined));
    vi.useFakeTimers();
    render(<ChatView />);
    // First flush: the holdings load and the setup check (and its 3000 ms clock) starts.
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2900); });
    expect(composer()).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(composer()).not.toBeNull();
    expect(gateLink()).toBeNull();
  });

  it("never reads setup when there is no current holding", async () => {
    h.holdings = [];
    render(<ChatView />);
    await screen.findByText("No policy yet");
    expect(h.view).not.toHaveBeenCalled();
  });
});
