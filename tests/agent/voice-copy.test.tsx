// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { adapters, AdapterError } from "@/adapters";
import { AgentProvider, useAgent } from "@/components/agent/AgentProvider";
import { SourceLine } from "@/components/agent/SourceLine";
import { AskPanel } from "@/components/agent/AskPanel";
import { ChatView } from "@/components/chat/ChatView";
import { ThemeProvider } from "@/components/theme";
import { FALLBACK_NOTICE, VOICE_NOTICE } from "@/agent/voice-gnani";
import { knownRoute } from "@/adapters/chat";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/home",
  useSearchParams: () => new URLSearchParams(),
}));

const BANNED = /sample|demo|preview|draft|placeholder|lorem|not advice|not an insurer|CoverSaath|Saath/i;
const MESSAGES = {
  chatOff: "Chat is not switched on yet.",
  busy: "Voice is busy. Try again in a moment.",
};

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Probe() {
  const a = useAgent();
  return (
    <div>
      <button onClick={() => a.toggleMic()}>mic</button>
      <button onClick={() => a.submit("what is covered")}>ask</button>
      <button onClick={() => a.close()}>close</button>
      <button onClick={() => a.open(null)}>open</button>
      <output data-testid="note">{a.note}</output>
      <output data-testid="ask">{String(a.consentAsk ?? null)}</output>
      <output data-testid="view">{a.view}</output>
      <output data-testid="thread">{a.thread.map((m) => m.text).join("|")}</output>
    </div>
  );
}
const mount = () => render(<ThemeProvider><AgentProvider><Probe /></AgentProvider></ThemeProvider>);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const note = () => screen.getByTestId("note").textContent;

describe("copy", () => {
  it("never claims the audio is not stored, and carries no banned word", () => {
    for (const s of [VOICE_NOTICE, FALLBACK_NOTICE, ...Object.values(MESSAGES)]) {
      expect(s).not.toMatch(BANNED);
      expect(s).not.toMatch(/not stored|never stored|deleted/i);
    }
    expect(VOICE_NOTICE).toBe("Audio is sent to a speech service to turn it into text.");
    expect(FALLBACK_NOTICE).toBe("Your browser's speech service will be used instead.");
  });
});

describe("SourceLine", () => {
  const evidence = { tier: "household_evidence", label: "Policy", page: 14, quote: "up to Rs 40,000", evidenceId: "e1" } as never;
  it("renders nothing without sources", () => {
    const { container } = render(<SourceLine />);
    expect(container.innerHTML).toBe("");
    const again = render(<SourceLine sources={[]} />);
    expect(again.container.innerHTML).toBe("");
  });
  it("shows the page and a labelled quote, at most two sources, with no banned words", () => {
    const { container } = render(<SourceLine sources={[evidence, evidence, evidence]} status={"evidence_found" as never} />);
    expect(container.querySelectorAll("p")).toHaveLength(2);
    expect(container.textContent).toContain("From your document, page 14");
    expect(container.textContent).toContain("Quote from the document: ");
    expect(container.querySelector("q")?.textContent).toBe("up to Rs 40,000");
    expect(container.textContent).not.toMatch(BANNED);
  });
  it("says not found for unknown status or when no source was found", () => {
    const a = render(<SourceLine sources={[evidence]} status={"unknown" as never} />);
    expect(a.container.textContent).toBe("Not found in your documents");
    expect(a.container.textContent).not.toMatch(BANNED);
    const b = render(<SourceLine sources={[{ tier: "none", label: "x" } as never]} />);
    expect(b.container.textContent).toBe("Not found in your documents");
  });
});

describe("knownRoute", () => {
  it("rejects control characters and colons, keeps real pages", () => {
    expect(knownRoute("/home")).toBe("/home");
    for (const bad of ["/home\n", "/home\u0000", "/home\u007f", "/home:x", "/home?next=http://x", "//evil", "/home\\x", "https://evil.test"]) expect(knownRoute(bad), bad).toBeUndefined();
  });
});

describe("AgentProvider voice and chat error branches", () => {
  beforeEach(() => {
    vi.spyOn(adapters.voice, "supported").mockReturnValue(true);
  });
  it.each([
    ["VOICE_CONSENT_REQUIRED", VOICE_NOTICE, "stays"],
    ["VOICE_BROWSER_CONSENT_REQUIRED", FALLBACK_NOTICE, "stays"],
    ["VOICE_BAD_AUDIO", "I could not read that audio. Tap the mic and try again.", "stays"],
    ["VOICE_MIC_DENIED", "The microphone is blocked. Type your question, or allow it in your browser.", "chat"],
    ["VOICE_BUSY", MESSAGES.busy, "chat"],
    ["VOICE_RATE_LIMITED", "Voice has reached its limit for now. Type your question.", "chat"],
    ["VOICE_RATE_UNSUPPORTED", "Voice is not available here. Type your question.", "chat"],
  ])("%s shows its own note and the right view", async (code, text, view) => {
    vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError(code));
    mount();
    fireEvent.click(screen.getByText("mic"));
    await flush();
    expect(note()).toBe(text);
    const v = screen.getByTestId("view").textContent;
    if (view === "chat") expect(v).toBe("chat"); else expect(v).not.toBe("chat"); // the voice notices must not bounce the person to the text view
    expect(text).not.toMatch(BANNED);
  });
  it("shows the chat-off line when the backend says chat is not configured, and a generic retry otherwise", async () => {
    const ask = vi.spyOn(adapters.assistant, "ask").mockRejectedValueOnce(new AdapterError("CHAT_NOT_CONFIGURED")).mockRejectedValueOnce(new AdapterError("BACKEND_TIMEOUT"));
    mount();
    fireEvent.click(screen.getByText("ask")); await flush();
    expect(note()).toBe(MESSAGES.chatOff);
    fireEvent.click(screen.getByText("ask")); await flush();
    expect(note()).toBe("That did not work. Try again.");
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("releases the microphone when the provider unmounts", async () => {
    const stop = vi.spyOn(adapters.voice, "stop");
    const { unmount } = mount();
    unmount();
    expect(stop).toHaveBeenCalled();
  });
});

// V5 and V7: the Allow button next to a voice consent note records the permission and starts nothing.
describe("voice consent Allow button", () => {
  const mountPanel = () => render(<ThemeProvider><AgentProvider><Probe /><AskPanel /></AgentProvider></ThemeProvider>);
  const KINDS = [["VOICE_CONSENT_REQUIRED", "gnani", VOICE_NOTICE], ["VOICE_BROWSER_CONSENT_REQUIRED", "browser", FALLBACK_NOTICE]] as const;
  beforeEach(() => { vi.spyOn(adapters.voice, "supported").mockReturnValue(true); });

  it.each(KINDS)("%s: the panel shows Allow, a tap calls grantConsent(%s) once and no listen follows", async (code, kind, text) => {
    const listen = vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError(code));
    const grant = vi.spyOn(adapters.voice, "grantConsent").mockResolvedValue(undefined);
    mountPanel();
    fireEvent.click(screen.getByText("open"));
    await flush();
    expect(note()).toBe(text);
    expect(screen.getByTestId("ask").textContent).toBe(kind);
    expect(screen.getAllByRole("button", { name: "Allow" })).toHaveLength(1);
    expect(listen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await flush();
    expect(grant).toHaveBeenCalledTimes(1);
    expect(grant).toHaveBeenCalledWith(kind);
    expect(listen).toHaveBeenCalledTimes(1); // Allow never starts listening
    expect(note()).toBe("Allowed. Tap the mic to start.");
    expect(screen.getByTestId("ask").textContent).toBe("null");
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });
  it("a failed grant keeps the Allow button and says so", async () => {
    vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError("VOICE_CONSENT_REQUIRED"));
    const grant = vi.spyOn(adapters.voice, "grantConsent").mockRejectedValue(new AdapterError("BACKEND_UNREACHABLE"));
    mountPanel();
    fireEvent.click(screen.getByText("open"));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await flush();
    expect(grant).toHaveBeenCalledTimes(1);
    expect(note()).toBe("Could not save your choice. Try again.");
    expect(screen.getByTestId("ask").textContent).toBe("gnani");
    expect(screen.getByRole("button", { name: "Allow" })).toBeTruthy();
  });
  it("no grantConsent on the voice adapter takes the failed-grant path: note, ask kept, Allow stays", async () => {
    vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError("VOICE_CONSENT_REQUIRED"));
    const original = adapters.voice.grantConsent;
    (adapters.voice as { grantConsent?: unknown }).grantConsent = undefined;
    onTestFinished(() => { adapters.voice.grantConsent = original; });
    mountPanel();
    fireEvent.click(screen.getByText("open"));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await flush();
    expect(note()).toBe("Could not save your choice. Try again.");
    expect(screen.getByTestId("ask").textContent).toBe("gnani");
    expect(screen.getByRole("button", { name: "Allow" })).toBeTruthy();
  });
  it("chat page: no grantConsent keeps the ask and says the choice was not saved", async () => {
    vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError("VOICE_CONSENT_REQUIRED"));
    const original = adapters.voice.grantConsent;
    (adapters.voice as { grantConsent?: unknown }).grantConsent = undefined;
    onTestFinished(() => { adapters.voice.grantConsent = original; });
    render(<ChatView />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask by voice" }));
    await flush();
    fireEvent.click(await screen.findByRole("button", { name: "Allow" }));
    await flush();
    expect(screen.getByText("Could not save your choice. Try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Allow" })).toBeTruthy();
  });
  it("closing the panel or starting to listen again clears the ask", async () => {
    const listen = vi.spyOn(adapters.voice, "listen").mockRejectedValueOnce(new AdapterError("VOICE_BROWSER_CONSENT_REQUIRED")).mockResolvedValue("");
    mountPanel();
    fireEvent.click(screen.getByText("open"));
    await flush();
    expect(screen.getByTestId("ask").textContent).toBe("browser");
    fireEvent.click(screen.getByText("mic")); // the person taps the mic again
    await flush();
    expect(listen).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("ask").textContent).toBe("null");
    listen.mockRejectedValueOnce(new AdapterError("VOICE_CONSENT_REQUIRED"));
    fireEvent.click(screen.getByText("mic"));
    await flush();
    expect(screen.getByTestId("ask").textContent).toBe("gnani");
    fireEvent.click(screen.getByText("close"));
    await flush();
    expect(screen.getByTestId("ask").textContent).toBe("null");
  });
  it("no other voice error shows an Allow button", async () => {
    vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError("VOICE_MIC_DENIED"));
    mountPanel();
    fireEvent.click(screen.getByText("open"));
    await flush();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });
  it.each(KINDS)("chat page: %s shows its notice with Allow, which calls grantConsent(%s) once and does not listen", async (code, kind, text) => {
    const listen = vi.spyOn(adapters.voice, "listen").mockRejectedValue(new AdapterError(code));
    const grant = vi.spyOn(adapters.voice, "grantConsent").mockResolvedValue(undefined);
    render(<ChatView />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask by voice" }));
    await flush();
    expect(await screen.findByText(text, { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await flush();
    expect(grant).toHaveBeenCalledTimes(1);
    expect(grant).toHaveBeenCalledWith(kind);
    expect(listen).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Allowed. Tap the mic to start.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });
});
