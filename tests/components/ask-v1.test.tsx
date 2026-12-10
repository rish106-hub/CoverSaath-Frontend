// @vitest-environment jsdom
// The Ask panel answers from chat v1 (threads + turns) for real accounts, with the same answer parts as /chat. Demo and mock sessions stay on v0.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AdapterError } from "@/adapters/types";
import { answerEvent, type TurnEvent } from "@/adapters/chat-contract";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/home",
  useSearchParams: () => new URLSearchParams(),
}));
const routerPush = vi.fn();
const demo = vi.fn(() => false);
vi.mock("@/adapters/mode", () => ({ useBackend: true }));
vi.mock("@/adapters/demo", () => ({ isDemoSession: () => demo() }));

const consent = vi.fn();
const startThread = vi.fn();
const turn = vi.fn();
const ask = vi.fn();
vi.mock("@/adapters", async () => {
  const { AdapterError: Err } = await import("@/adapters/types");
  return {
    AdapterError: Err,
    adapters: {
      chat: { consent: () => consent(), startThread: (...a: unknown[]) => startThread(...a), turn: (...a: unknown[]) => turn(...a), grantConsent: vi.fn(), revokeConsent: vi.fn() },
      assistant: { ask: (...a: unknown[]) => ask(...a) },
      voice: { supported: () => false, listen: vi.fn(), stop: vi.fn(), notice: undefined },
    },
  };
});

import { AgentProvider, useAgent } from "@/components/agent/AgentProvider";
import { AskPanel } from "@/components/agent/AskPanel";
import { ThemeProvider } from "@/components/theme";

function Probe() {
  const a = useAgent();
  return (
    <div>
      <button onClick={() => a.submit("Is cataract covered?")}>ask1</button>
      <button onClick={() => a.submit("What is my room rent limit?")}>ask2</button>
      <button onClick={() => a.submit("open hospitals")}>nav</button>
      <button onClick={() => a.close()}>close</button>
      <button onClick={() => a.open(null, { mode: "text" })}>open</button>
      <output data-testid="note">{a.note}</output>
      <output data-testid="view">{a.view}</output>
      <output data-testid="thread">{a.thread.filter((m) => m.role === "assistant").map((m) => m.text).join("|")}</output>
    </div>
  );
}
const mount = () => render(<ThemeProvider><AgentProvider><Probe /><AskPanel /></AgentProvider></ThemeProvider>);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await flush(); };
const reply = () => screen.getByTestId("thread").textContent;

const base = { turnId: "t1", status: "evidence_found", intent: "x", answer: "Yes. Cataract is covered after 24 months.", answerSource: "model", factsUsed: [], computed: null, openConflicts: [] };
const answer = (over: Record<string, unknown> = {}): TurnEvent => ({ type: "answer", data: answerEvent.parse({ ...base, ...over }) });
const onAnswer = (a: TurnEvent) => async (_id: string, _in: unknown, on: (e: TurnEvent) => void) => { on(a); on({ type: "done", data: {} }); };

beforeEach(() => {
  demo.mockReset().mockReturnValue(false);
  routerPush.mockReset();
  consent.mockReset().mockResolvedValue(true);
  startThread.mockReset().mockResolvedValue({ id: "th-1", holdingId: null });
  turn.mockReset().mockImplementation(onAnswer(answer()));
  ask.mockReset().mockResolvedValue({ reply: "v0 reply", steps: ["a", "b", "c"] });
});
afterEach(cleanup);

describe("Ask panel on chat v1 (real session)", () => {
  it("1: opens one household thread and sends a text turn; v0 is not called", async () => {
    mount();
    await click("ask1");
    expect(startThread).toHaveBeenCalledTimes(1);
    expect(startThread).toHaveBeenCalledWith();
    expect(turn).toHaveBeenCalledTimes(1);
    expect(turn.mock.calls[0].slice(0, 2)).toEqual(["th-1", { message: "Is cataract covered?", inputKind: "text" }]);
    expect(ask).not.toHaveBeenCalled();
  });

  it("2: shows the backend answer text as sent, with no app-built lead", async () => {
    mount();
    await click("open");
    await click("ask1");
    const log = await screen.findByRole("log", { name: "Conversation" });
    const paragraphs = Array.from(log.querySelectorAll("p")).map((p) => p.textContent);
    expect(paragraphs).toContain("Yes. Cataract is covered after 24 months.");
    expect(paragraphs.filter((t) => t?.includes("Yes."))).toHaveLength(1);
    expect(reply()).toBe("Yes. Cataract is covered after 24 months.");
  });

  it("3: shows page chips for wording and insurer-tier sources", async () => {
    turn.mockImplementation(onAnswer(answer({
      sources: [{ kind: "wording", page: 3 }],
      card: { conditions: [], sources: [{ tier: "ida_wording", status: "extracted_unverified", page: 9, quote: "Pre-hospitalisation cover is 60 days." }], followups: [], actions: [] },
    })));
    mount();
    await click("open");
    await click("ask1");
    const sources = await screen.findByRole("list", { name: "Sources" });
    expect(within(sources).getByText("Policy terms and conditions, page 3")).toBeTruthy();
    expect(within(sources).getByText("From the insurer's wording, not checked, page 9")).toBeTruthy();
  });

  it("4: a second question reuses the thread", async () => {
    mount();
    await click("ask1");
    await click("ask2");
    expect(startThread).toHaveBeenCalledTimes(1);
    expect(turn).toHaveBeenCalledTimes(2);
  });

  it("5: NOT_FOUND shows the generic line and the next question opens a new thread", async () => {
    turn.mockRejectedValueOnce(new AdapterError("NOT_FOUND"));
    mount();
    await click("ask1");
    expect(screen.getByTestId("note").textContent).toBe("That did not work. Try again.");
    await click("ask2");
    expect(startThread).toHaveBeenCalledTimes(2);
  });

  it("6: MEMORY_DISABLED says chat is not switched on", async () => {
    turn.mockRejectedValueOnce(new AdapterError("MEMORY_DISABLED"));
    mount();
    await click("ask1");
    expect(screen.getByTestId("note").textContent).toBe("Chat is not switched on yet.");
  });

  it("7: no consent sends nothing, switches to chat and says why", async () => {
    consent.mockResolvedValue(false);
    mount();
    await click("open");
    await click("ask1");
    expect(turn).not.toHaveBeenCalled();
    expect(startThread).not.toHaveBeenCalled();
    expect(screen.getByTestId("view").textContent).toBe("chat");
    expect(reply()).toContain("We need your go-ahead first.");
  });

  it("8: close during a pending turn aborts it and a late answer adds nothing", async () => {
    let emit: ((e: TurnEvent) => void) | undefined;
    let signal: AbortSignal | undefined;
    turn.mockImplementation((_id: string, _in: unknown, on: (e: TurnEvent) => void, s: AbortSignal) => new Promise<void>((resolve) => {
      emit = on; signal = s;
      s.addEventListener("abort", () => resolve());
    }));
    mount();
    await click("ask1");
    expect(signal?.aborted).toBe(false);
    await click("close");
    expect(signal?.aborted).toBe(true);
    await act(async () => { emit?.(answer()); });
    expect(reply()).toBe("");
  });

  it("8b: close after one delta leaves no partial assistant text", async () => {
    let signal: AbortSignal | undefined;
    turn.mockImplementation((_id: string, _in: unknown, on: (e: TurnEvent) => void, s: AbortSignal) => new Promise<void>((resolve) => {
      signal = s;
      on({ type: "delta", data: { text: "Yes." } });
      s.addEventListener("abort", () => resolve());
    }));
    mount();
    await click("ask1");
    expect(reply()).toBe("Yes.");
    await click("close");
    expect(signal?.aborted).toBe(true);
    expect(reply()).not.toContain("Yes.");
  });

  it("8c: a second question aborts the first turn", async () => {
    const signals: AbortSignal[] = [];
    turn.mockImplementation((_id: string, _in: unknown, _on: unknown, s: AbortSignal) => new Promise<void>((resolve) => {
      signals.push(s);
      s.addEventListener("abort", () => resolve());
    }));
    mount();
    await click("ask1");
    await click("ask2");
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  it("9: streamed deltas show before the answer arrives", async () => {
    let emit: ((e: TurnEvent) => void) | undefined;
    turn.mockImplementation((_id: string, _in: unknown, on: (e: TurnEvent) => void) => new Promise<void>(() => { emit = on; }));
    mount();
    await click("ask1");
    await act(async () => { emit?.({ type: "delta", data: { text: "Yes." } }); emit?.({ type: "delta", data: { text: " Covered." } }); });
    expect(reply()).toBe("Yes. Covered.");
  });
});

describe("Ask panel stays as it was where it must", () => {
  it("10: a demo session keeps the v0 assistant", async () => {
    demo.mockReturnValue(true);
    mount();
    await click("ask1");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(startThread).not.toHaveBeenCalled();
    expect(turn).not.toHaveBeenCalled();
    expect(reply()).toBe("v0 reply");
  });

  it("11: adds no check-with-insurer text and no call wording to a contact row", async () => {
    turn.mockImplementation(onAnswer(answer({
      factsUsed: [{ factId: "f1", factKey: "room_rent_limit", label: "Room rent limit", status: "conflicting", checkWithInsurer: true }],
      card: { conditions: [], sources: [], followups: [], actions: [{ kind: "show_contact", label: "Call your insurer", contactId: "c-1", contact: { kind: "phone", value: "1800 123 4567" } }] },
    })));
    mount();
    await click("open");
    await click("ask1");
    const rows = await screen.findByRole("list", { name: "Insurer contact" });
    expect(within(rows).getByText("1800 123 4567")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/check with the insurer/i);
  });

  it("12: a call_insurer action renders nothing", async () => {
    const parsed = answer({ card: { conditions: [], sources: [], followups: [], actions: [{ kind: "call_insurer", label: "Call insurer now", contact: { kind: "phone", value: "1800 123 4567" } }] } });
    if (parsed.type !== "answer") throw new Error("fixture");
    expect(parsed.data.card?.actions).toEqual([]);
    turn.mockImplementation(onAnswer(parsed));
    mount();
    await click("open");
    await click("ask1");
    await screen.findByRole("log", { name: "Conversation" });
    expect(screen.queryByRole("list", { name: "Insurer contact" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Call insurer now/);
  });

  it("13: an open-page phrase still navigates locally", async () => {
    mount();
    await click("nav");
    expect(routerPush).toHaveBeenCalledTimes(1);
    expect(turn).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });
});
