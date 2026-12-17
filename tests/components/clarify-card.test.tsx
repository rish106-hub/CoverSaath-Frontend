// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CHAT_MESSAGE_MAX, type ClarificationsView, type TurnEvent } from "@/adapters/chat-contract";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/chat" }));

const turn = vi.fn();
const startThread = vi.fn();
const consentGet = vi.fn();
vi.mock("@/adapters", () => ({
  adapters: {
    covers: { holdings: async () => [{ id: "hold-1", status: "ready" }], hospitals: vi.fn() },
    setup: { view: async () => ({ step: "ready" }) },
    chat: {
      startThread: (...a: unknown[]) => startThread(...a),
      turn: (...a: unknown[]) => turn(...a),
      consent: () => consentGet(),
      grantConsent: vi.fn(),
      revokeConsent: vi.fn(),
    },
    voice: { supported: () => false, listen: vi.fn(), stop: vi.fn(), notice: "" },
  },
}));

vi.mock("@/adapters/mode", () => ({ useBackend: true }));
vi.mock("@/adapters/demo", () => ({ isDemoSession: () => false }));
vi.mock("@/agent/page-context", () => ({ usePageContext: () => ({ examples: [{ say: "What is covered?" }] }) }));

const agentSubmit = vi.fn();
let mockAgent = {
  chatOpen: true,
  thread: [] as Array<{ id: number; role: "user" | "assistant"; text: string; answer?: Record<string, unknown>; error?: string }>,
  thinking: false,
  hold: { state: "idle" as const },
  submit: agentSubmit,
  close: vi.fn(),
  toggleMic: vi.fn(),
};
vi.mock("@/components/agent/AgentProvider", () => ({
  useAgent: () => mockAgent,
}));

import { ClarifyCard, formatClarificationReply } from "@/components/chat/ClarifyCard";
import { ChatView } from "@/components/chat/ChatView";
import { AskChatPane } from "@/components/agent/AskChatPane";

const CLARIFICATIONS: ClarificationsView = {
  intro: "A couple of details will help check the exact terms.",
  questions: [
    {
      id: "q1",
      header: "Patient",
      prompt: "Who is the surgery for?",
      multiSelect: false,
      options: [
        { label: "Self", description: "Primary member" },
        { label: "Spouse", description: "Covered spouse" },
      ],
    },
    {
      id: "q2",
      header: "Hospital",
      prompt: "Which care settings apply?",
      multiSelect: true,
      options: [
        { label: "Network hospital", description: "Cashless eligible" },
        { label: "Day-care centre", description: "Same-day discharge" },
      ],
    },
  ],
};

beforeEach(() => {
  startThread.mockReset().mockResolvedValue({ id: "th-1", holdingId: "hold-1" });
  turn.mockReset();
  consentGet.mockReset().mockResolvedValue(true);
  agentSubmit.mockReset();
  mockAgent = {
    chatOpen: true,
    thread: [],
    thinking: false,
    hold: { state: "idle" },
    submit: agentSubmit,
    close: vi.fn(),
    toggleMic: vi.fn(),
  };
});
afterEach(cleanup);

describe("ClarifyCard", () => {
  it("renders intro, headers, prompts, option buttons with type/aria-pressed, Other input maxLength=160, and initially disabled Continue (FE-04)", () => {
    render(<ClarifyCard clarifications={CLARIFICATIONS} originalQuestion="Is robotic knee surgery covered?" onSubmit={vi.fn()} />);
    expect(screen.getByText(CLARIFICATIONS.intro)).toBeDefined();
    expect(screen.getByText("Patient")).toBeDefined();
    expect(screen.getByText("Who is the surgery for?")).toBeDefined();
    expect(screen.getByText("Hospital")).toBeDefined();
    expect(screen.getByText("Which care settings apply?")).toBeDefined();

    for (const label of ["Self", "Spouse", "Network hospital", "Day-care centre"]) {
      const btn = screen.getByRole("button", { name: new RegExp(label) }) as HTMLButtonElement;
      expect(btn.type).toBe("button");
      expect(btn.getAttribute("aria-pressed")).toBe("false");
    }

    const other = screen.getByLabelText("Other (optional)") as HTMLInputElement;
    expect(other.maxLength).toBe(160);

    const cont = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    expect(cont.disabled).toBe(true);
  });

  it("enforces single-select on multiSelect=false and independent multi-select on multiSelect=true (FE-05)", () => {
    render(<ClarifyCard clarifications={CLARIFICATIONS} originalQuestion="Is robotic knee surgery covered?" onSubmit={vi.fn()} />);

    const optA = screen.getByRole("button", { name: /Self/ });
    const optB = screen.getByRole("button", { name: /Spouse/ });
    fireEvent.click(optA);
    expect(optA.getAttribute("aria-pressed")).toBe("true");
    expect(optB.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(optB);
    expect(optA.getAttribute("aria-pressed")).toBe("false");
    expect(optB.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(optB);
    expect(optB.getAttribute("aria-pressed")).toBe("false");

    const optC = screen.getByRole("button", { name: /Network hospital/ });
    const optD = screen.getByRole("button", { name: /Day-care centre/ });
    fireEvent.click(optC);
    fireEvent.click(optD);
    expect(optC.getAttribute("aria-pressed")).toBe("true");
    expect(optD.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(optC);
    expect(optC.getAttribute("aria-pressed")).toBe("false");
    expect(optD.getAttribute("aria-pressed")).toBe("true");
  });

  it("gates Continue on selection/trimmed custom text, enforces maxLength, respects disabled prop, and locks after submit (FE-06)", () => {
    const onSubmit = vi.fn();
    const { rerender } = render(
      <ClarifyCard clarifications={CLARIFICATIONS} originalQuestion="Is knee surgery covered?" onSubmit={onSubmit} />,
    );
    const other = screen.getByLabelText("Other (optional)") as HTMLInputElement;
    const cont = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;

    expect(other.maxLength).toBe(160);
    fireEvent.change(other, { target: { value: "   " } });
    expect(cont.disabled).toBe(true);

    const optA = screen.getByRole("button", { name: /Self/ }) as HTMLButtonElement;
    fireEvent.click(optA);
    expect(cont.disabled).toBe(false);
    fireEvent.click(optA);
    expect(cont.disabled).toBe(true);

    fireEvent.change(other, { target: { value: "Planned next month" } });
    expect(cont.disabled).toBe(false);

    rerender(<ClarifyCard clarifications={CLARIFICATIONS} originalQuestion="Is knee surgery covered?" onSubmit={onSubmit} disabled />);
    expect(cont.disabled).toBe(true);
    expect(optA.disabled).toBe(true);
    expect(other.disabled).toBe(true);

    rerender(<ClarifyCard clarifications={CLARIFICATIONS} originalQuestion="Is knee surgery covered?" onSubmit={onSubmit} disabled={false} />);
    expect(cont.disabled).toBe(false);

    fireEvent.click(cont);
    fireEvent.click(cont);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(cont.disabled).toBe(true);
    expect(optA.disabled).toBe(true);
    expect(other.disabled).toBe(true);
  });

  it("formats replies cleanly and truncates safely within CHAT_MESSAGE_MAX preserving closing ')' (FE-07)", () => {
    const formatted = formatClarificationReply(
      "  Is robotic knee surgery covered?  ",
      CLARIFICATIONS,
      { q1: ["Self"], q2: ["Network hospital", "Day-care centre"] },
      "  Planned in Mumbai  ",
    );
    expect(formatted).toBe(
      "Is robotic knee surgery covered? (Details: Patient: Self; Hospital: Network hospital, Day-care centre; Other: Planned in Mumbai)",
    );

    const noOriginal = formatClarificationReply("   ", CLARIFICATIONS, { q1: ["Spouse"] }, "");
    expect(noOriginal).toBe("Patient: Spouse");

    const hugeClarifications: ClarificationsView = {
      intro: "More details",
      questions: [
        {
          id: "q1",
          header: "Category",
          prompt: "Pick items",
          multiSelect: true,
          options: [
            { label: "A".repeat(48), description: "" },
            { label: "B".repeat(48), description: "" },
            { label: "C".repeat(48), description: "" },
            { label: "D".repeat(48), description: "" },
          ],
        },
        {
          id: "q2",
          header: "Extra",
          prompt: "Pick more",
          multiSelect: true,
          options: [
            { label: "E".repeat(48), description: "" },
            { label: "F".repeat(48), description: "" },
            { label: "G".repeat(48), description: "" },
            { label: "H".repeat(48), description: "" },
          ],
        },
        {
          id: "q3",
          header: "More",
          prompt: "Pick final",
          multiSelect: true,
          options: [
            { label: "I".repeat(48), description: "" },
            { label: "J".repeat(48), description: "" },
            { label: "K".repeat(48), description: "" },
            { label: "L".repeat(48), description: "" },
          ],
        },
      ],
    };
    const longReply = formatClarificationReply(
      "  Is robotic knee surgery covered?  ",
      hugeClarifications,
      {
        q1: ["A".repeat(48), "B".repeat(48), "C".repeat(48), "D".repeat(48)],
        q2: ["E".repeat(48), "F".repeat(48), "G".repeat(48), "H".repeat(48)],
        q3: ["I".repeat(48), "J".repeat(48), "K".repeat(48), "L".repeat(48)],
      },
      "Z".repeat(500),
    );
    expect(longReply.length).toBeLessThanOrEqual(CHAT_MESSAGE_MAX);
    expect(longReply.startsWith("Is robotic knee surgery covered? (Details: ")).toBe(true);
    expect(longReply.endsWith(")")).toBe(true);

    const longPrefixReply = formatClarificationReply(
      "Q".repeat(995),
      CLARIFICATIONS,
      { q1: ["Self"] },
      "Extra detail",
    );
    expect(longPrefixReply.length).toBeLessThanOrEqual(CHAT_MESSAGE_MAX);
    expect(longPrefixReply.endsWith(")")).toBe(true);
  });
});

describe("ClarifyCard integration (FE-08)", () => {
  it("renders ClarifyCard inside ChatView and submits formatted follow-up with previous user turn", async () => {
    turn.mockImplementation(async (_id: string, input: { message: string }, on: (e: TurnEvent) => void) => {
      if (input.message === "Is knee surgery covered?") {
        on({
          type: "answer",
          data: {
            turnId: "t1",
            status: "unknown",
            intent: "clause_lookup",
            answer: "Need a quick detail first.",
            answerSource: "deterministic",
            factsUsed: [],
            computed: null,
            openConflicts: [],
            card: { conditions: [], sources: [], actions: [], followups: [], clarifications: CLARIFICATIONS },
          },
        });
      } else {
        on({
          type: "answer",
          data: {
            turnId: "t2",
            status: "evidence_found",
            intent: "clause_lookup",
            answer: "Covered after waiting period.",
            answerSource: "deterministic",
            factsUsed: [],
            computed: null,
            openConflicts: [],
          },
        });
      }
      on({ type: "done", data: {} });
    });

    render(<ChatView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Ask" })).toBeDefined());
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Is knee surgery covered?" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText(CLARIFICATIONS.intro)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Self/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => expect(turn).toHaveBeenCalledTimes(2));
    expect(turn.mock.calls[1]![1]).toEqual({
      message: "Is knee surgery covered? (Details: Patient: Self)",
      inputKind: "text",
    });
  });

  it("renders ClarifyCard inside AskChatPane via AnswerExtras and submits via useAgent().submit", async () => {
    mockAgent.thread = [
      { id: 1, role: "user", text: "Is knee surgery covered?" },
      {
        id: 2,
        role: "assistant",
        text: "Need a quick detail first.",
        answer: {
          turnId: "t1",
          status: "unknown",
          intent: "clause_lookup",
          answer: "Need a quick detail first.",
          answerSource: "deterministic",
          factsUsed: [],
          computed: null,
          openConflicts: [],
          card: { conditions: [], sources: [], actions: [], followups: [], clarifications: CLARIFICATIONS },
        },
      },
    ];

    const { rerender } = render(<AskChatPane />);
    expect(await screen.findByText(CLARIFICATIONS.intro)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Spouse/ }));
    fireEvent.click(screen.getByRole("button", { name: /Network hospital/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(agentSubmit).toHaveBeenCalledTimes(1);
    expect(agentSubmit).toHaveBeenCalledWith("Is knee surgery covered? (Details: Patient: Spouse; Hospital: Network hospital)");

    mockAgent.thinking = true;
    mockAgent.thread = [
      { id: 3, role: "user", text: "Another question?" },
      {
        id: 4,
        role: "assistant",
        text: "Need more details.",
        answer: {
          turnId: "t2",
          status: "unknown",
          intent: "clause_lookup",
          answer: "Need more details.",
          answerSource: "deterministic",
          factsUsed: [],
          computed: null,
          openConflicts: [],
          card: {
            conditions: [],
            sources: [],
            actions: [],
            followups: [],
            clarifications: { ...CLARIFICATIONS, intro: "Second clarification prompt." },
          },
        },
      },
    ];
    rerender(<AskChatPane />);
    expect(await screen.findByText("Second clarification prompt.")).toBeDefined();
    const busyContinue = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    const busyChip = screen.getByRole("button", { name: /Self/ }) as HTMLButtonElement;
    expect(busyContinue.disabled).toBe(true);
    expect(busyChip.disabled).toBe(true);
  });
});
