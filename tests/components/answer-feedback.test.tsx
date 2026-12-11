// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TurnEvent } from "@/adapters/chat-contract";

// Answer feedback and NPS in the /chat page. The `npsDue` key mirrors CoverSaath chat.js (key present only when CHAT_FEEDBACK_ENABLED is on).
// Adapters are mocked as in chat-view.test.tsx; the two feedback routes are reached through a stubbed fetch.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/chat" }));

const turn = vi.fn();
vi.mock("@/adapters", () => ({
  adapters: {
    covers: { holdings: async () => [{ id: "hold-1", status: "ready" }], hospitals: vi.fn() },
    setup: { view: async () => ({ step: "ready" }) },
    chat: { startThread: async () => ({ id: "th-1", holdingId: "hold-1" }), turn: (...a: unknown[]) => turn(...a), consent: async () => true, grantConsent: vi.fn(), revokeConsent: vi.fn() },
    voice: { supported: () => false, listen: vi.fn(), stop: vi.fn() },
  },
}));

import { ChatView } from "@/components/chat/ChatView";
import { resetFeedbackOff } from "@/adapters/threads";

const answer = (over: Record<string, unknown> = {}): TurnEvent => ({ type: "answer", data: { turnId: "turn-1", status: "evidence_found", intent: "x", answer: "Thirty days.", answerSource: "deterministic", factsUsed: [], computed: null, openConflicts: [], ...over } } as TurnEvent);

let fetched: Array<{ url: string; method: string; body: unknown }>;
let feedbackReply: { status: number; body: unknown };

async function askOne(over: Record<string, unknown>) {
  turn.mockReset().mockImplementation(async (_id: string, _in: unknown, on: (e: TurnEvent) => void) => { on(answer(over)); on({ type: "done", data: {} }); });
  render(<ChatView />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Ask" })).toBeDefined(), { timeout: 5000 });
  fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "What is my waiting period?" } });
  await waitFor(() => expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findAllByText("Thirty days.", {}, { timeout: 5000 });
}

beforeEach(() => {
  resetFeedbackOff();
  fetched = [];
  feedbackReply = { status: 200, body: { ok: true, data: { saved: true } } };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    fetched.push({ url, method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify(feedbackReply.body), { status: feedbackReply.status });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("answer feedback and NPS in chat", () => {
  it("renders no thumbs and no NPS when the answer has no npsDue key", async () => {
    await askOne({});
    expect(screen.queryByText("Was this answer helpful?")).toBeNull();
    expect(screen.queryByRole("button", { name: "Helpful" })).toBeNull();
    expect(screen.queryByText(/recommend Knowvia/)).toBeNull();
    expect(fetched).toHaveLength(0);
  });

  it("renders thumbs but not NPS when npsDue is false", async () => {
    await askOne({ npsDue: false });
    expect(screen.getByRole("button", { name: "Helpful" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Not helpful" })).toBeDefined();
    expect(screen.queryByText(/recommend Knowvia/)).toBeNull();
  });

  it("renders thumbs and NPS when npsDue is true", async () => {
    await askOne({ npsDue: true });
    expect(screen.getByRole("button", { name: "Helpful" })).toBeDefined();
    expect(screen.getByText(/recommend Knowvia/)).toBeDefined();
    expect(screen.getAllByRole("button", { name: /^(\d|10)$/ })).toHaveLength(11);
    expect(screen.getByRole("button", { name: "Not now" })).toBeDefined();
  });

  it("sends a thumbs up for the answer's turn id", async () => {
    await askOne({ npsDue: false });
    fireEvent.click(screen.getByRole("button", { name: "Helpful" }));
    await screen.findByText("Thanks for telling us.");
    expect(fetched).toEqual([{ url: "/api/app/chat/turns/turn-1/feedback", method: "PUT", body: { value: "up" } }]);
  });

  it("offers closed reasons after a thumbs down and sends the chosen ones", async () => {
    await askOne({ npsDue: false });
    fireEvent.click(screen.getByRole("button", { name: "Not helpful" }));
    fireEvent.click(screen.getByRole("button", { name: "Too long" }));
    fireEvent.click(screen.getByRole("button", { name: "Not clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Thanks for telling us.");
    expect(fetched[0]).toEqual({ url: "/api/app/chat/turns/turn-1/feedback", method: "PUT", body: { value: "down", reasons: ["too_long", "not_clear"] } });
  });

  it("sends an NPS score and a dismissal", async () => {
    await askOne({ npsDue: true });
    fireEvent.click(screen.getByRole("button", { name: "9" }));
    await waitFor(() => expect(screen.queryByText(/recommend Knowvia/)).toBeNull());
    expect(fetched).toEqual([{ url: "/api/app/chat/nps", method: "POST", body: { score: 9 } }]);
    cleanup();
    fetched = [];
    await askOne({ npsDue: true });
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByText(/recommend Knowvia/)).toBeNull());
    expect(fetched).toEqual([{ url: "/api/app/chat/nps", method: "POST", body: { dismissed: true } }]);
  });

  it("posts once when two different score chips are clicked in the same tick", async () => {
    await askOne({ npsDue: true });
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: "8" }));
    await waitFor(() => expect(screen.queryByText(/recommend Knowvia/)).toBeNull());
    expect(fetched).toEqual([{ url: "/api/app/chat/nps", method: "POST", body: { score: 3 } }]);
  });

  it("hides both for the session when the backend answers CHAT_FEEDBACK_DISABLED", async () => {
    feedbackReply = { status: 503, body: { ok: false, code: "CHAT_FEEDBACK_DISABLED", retryable: false } };
    await askOne({ npsDue: true });
    fireEvent.click(screen.getByRole("button", { name: "Helpful" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Helpful" })).toBeNull());
    expect(screen.queryByText(/recommend Knowvia/)).toBeNull();
  });

  it("keeps the controls and says so when the save fails for another reason", async () => {
    feedbackReply = { status: 502, body: { ok: false, code: "BACKEND_UNREACHABLE", retryable: true } };
    await askOne({ npsDue: false });
    fireEvent.click(screen.getByRole("button", { name: "Helpful" }));
    await screen.findByText("Saving failed. Try again.");
    expect(screen.getByRole("button", { name: "Helpful" })).toBeDefined();
  });
});
