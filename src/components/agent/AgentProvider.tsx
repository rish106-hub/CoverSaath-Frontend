"use client";

import { voiceOnHold } from "./voice-hold";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { adapters, AdapterError, type AssistantReply } from "@/adapters";
import { resolveNavigation } from "@/agent/navigate";
import { holdReducer, initialHold, type Hold } from "@/agent/hold";
import { isEditable, PAGE_SHORTCUT_EVENT, SHORTCUTS, useShortcuts } from "@/lib/shortcuts";
import { pageFor, realRouteFor } from "@/lib/ia";
import { useTheme } from "@/components/theme";
import { FALLBACK_NOTICE, VOICE_NOTICE } from "@/agent/voice-gnani";
import { useBackend } from "@/adapters/mode";
import { isDemoSession } from "@/adapters/demo";
import { errorText } from "@/adapters/documents-contract";
import { CHAT_MESSAGE_MAX, type TurnAnswer, type TurnEvent } from "@/adapters/chat-contract";

export type Anchor = "dock" | "strip";
export type Mode = "voice" | "text";
/** One panel, three states: closed, voice (primary) and chat (the same panel expanded upward). */
export type View = "closed" | "voice" | "chat";
export type ChatMessage = { id: number; role: "user" | "assistant"; text: string; route?: string; goLabel?: string; answerStatus?: AssistantReply["answerStatus"]; sources?: AssistantReply["sources"]; answer?: TurnAnswer; error?: string };

type Ctx = {
  hold: Hold;
  mode: Mode;
  anchor: Anchor;
  anchorRect: DOMRect | null;
  transcript: string;
  reply: AssistantReply | null;
  /** The last chat v1 answer, for the voice view extras. Null for demo sessions and before the first answer. */
  answer: TurnAnswer | null;
  done: number;
  note: string;
  /** Which voice permission the note is asking for, or null. AskPanel shows an Allow button next to the note while it is set. */
  consentAsk?: "gnani" | "browser" | null;
  /** Records the permission named by consentAsk. Nothing starts listening: the person taps the mic again. */
  grantVoiceConsent?: () => Promise<void>;
  paletteOpen: boolean;
  helpOpen: boolean;
  view: View;
  /** Shared conversation for voice and chat. Kept while the panel is closed. */
  chatOpen: boolean;
  thread: ChatMessage[];
  thinking: boolean;
  speaking: boolean;
  /** Expand to chat (true), fold back to voice (false), or flip when omitted. */
  setChat: (on?: boolean) => void;
  closeChat: () => void;
  /** Tap the mic: start listening, or stop and send what was heard. */
  toggleMic: () => void;
  dictate: () => void;
  open: (trigger: HTMLElement | null, opts?: { mode?: Mode; anchor?: Anchor }) => void;
  close: () => void;
  submit: (text: string) => void;
  setPaletteOpen: (v: boolean) => void;
  setHelpOpen: (v: boolean) => void;
};

const AgentContext = createContext<Ctx | null>(null);
export function useAgent(): Ctx {
  const c = useContext(AgentContext);
  if (!c) throw new Error("useAgent must be used inside AgentProvider");
  return c;
}


export function AgentProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/home";
  const router = useRouter();
  const { toggle } = useTheme();
  const [hold, dispatch] = useReducer(holdReducer, initialHold);
  const [view, setViewState] = useState<View>("closed");
  const [anchor, setAnchor] = useState<Anchor>("dock");
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState<AssistantReply | null>(null);
  const [answer, setAnswer] = useState<TurnAnswer | null>(null);
  const [done, setDone] = useState(0);
  const [note, setNote] = useState("");
  const [consentAsk, setConsentAsk] = useState<"gnani" | "browser" | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [thread, setThread] = useState<ChatMessage[]>([]);
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const viewRef = useRef<View>("closed");
  const msgId = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const holdRef = useRef(hold);
  const triggerRef = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const run = useRef(0);
  const threadRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const consentRef = useRef<boolean | null>(null);
  const v1 = useBackend && !isDemoSession();
  const pathRef = useRef(pathname);
  const spokenRef = useRef(false);
  useEffect(() => { holdRef.current = hold; pathRef.current = pathname; });

  const mode: Mode = view === "chat" ? "text" : "voice";
  const chatOpen = view === "chat";
  const setView = useCallback((v: View) => { viewRef.current = v; setViewState(v); }, []);

  const clearTimer = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  const stopSpeech = () => {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel?.();
    setSpeaking(false);
  };
  useEffect(() => () => { run.current += 1; clearTimer(); adapters.voice.stop?.(); }, []); // unmount: release the microphone and any pending capture

  const speak = useCallback((text: string) => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.onend = () => { if (alive.current) setSpeaking(false); };
    u.onerror = u.onend;
    setSpeaking(true);
    synth.speak(u);
  }, []);

  /**
   * Real accounts ask through chat v1, the same threads and turns as /chat, so the panel and the page give the same answer. The household-wide
   * thread is opened once and kept. The backend owns the answer text: it is shown as sent, and no lead or "check with the insurer" is added here.
   */
  const askV1 = useCallback(async (message: string, id: number, fromVoice: boolean) => {
    // A newer question ends an older turn, so one thread never runs two turns.
    abortRef.current?.abort();
    const fail = (aid: number, code: string, line: string) => {
      setThread((t) => t.map((m) => (m.id === aid ? { ...m, text: line, error: code } : m)));
      setNote(line);
      setThinking(false);
      dispatch({ type: "rest" });
    };
    // Without the question go-ahead the backend still answers, but rules-only. Ask for it first, as the chat page does.
    if (consentRef.current !== true) {
      consentRef.current = await adapters.chat.consent().catch(() => false);
      if (id !== run.current || !alive.current) return;
      if (consentRef.current !== true) {
        const line = errorText("CONSENT_REQUIRED");
        setThread((t) => [...t, { id: ++msgId.current, role: "assistant", text: line, error: "CONSENT_REQUIRED" }]);
        setView("chat");
        setThinking(false);
        dispatch({ type: "rest" });
        return;
      }
    }
    const aid = ++msgId.current;
    setThread((t) => [...t, { id: aid, role: "assistant", text: "" }]);
    const ac = new AbortController();
    abortRef.current = ac;
    let settled = false; // true once the message has its answer or its error
    const onEvent = (e: TurnEvent) => {
      if (id !== run.current || !alive.current) return;
      if (e.type === "delta") {
        setThread((t) => t.map((m) => (m.id === aid ? { ...m, text: m.text + e.data.text } : m)));
        setThinking(false);
      } else if (e.type === "answer") {
        settled = true;
        setThread((t) => t.map((m) => (m.id === aid ? { ...m, text: e.data.answer, answer: e.data } : m)));
        setAnswer(e.data);
        setReply({ reply: e.data.answer, steps: ["Read your question", "Looked in your documents", "Answer ready"] });
        setThinking(false);
        setDone(3);
        dispatch({ type: "finish" });
        if (fromVoice) speak(e.data.answer);
      }
    };
    try {
      if (!threadRef.current) threadRef.current = (await adapters.chat.startThread()).id;
      await adapters.chat.turn(threadRef.current, { message, inputKind: fromVoice ? "voice" : "text" }, onEvent, ac.signal);
    } catch (e) {
      const code = e instanceof AdapterError ? e.code : "BACKEND_UNREACHABLE";
      if (code === "NOT_FOUND") threadRef.current = null; // the thread is gone: the next question opens a new one
      if (code === "CONSENT_REQUIRED") consentRef.current = null; // withdrawn or expired: check again next time
      if (id === run.current && alive.current) {
        settled = true;
        if (code === "CONSENT_REQUIRED") setView("chat");
        fail(aid, code, code === "CONSENT_REQUIRED" ? errorText("CONSENT_REQUIRED") : code === "MEMORY_DISABLED" || code === "CHAT_NOT_CONFIGURED" ? "Chat is not switched on yet." : "That did not work. Try again.");
      }
    } finally {
      // No partial streamed text is kept, the same as /chat: a turn that ended without an answer or an error leaves no message behind.
      if (!settled && alive.current) {
        setThread((t) => t.filter((m) => m.id !== aid));
        if (id === run.current) setThinking(false);
      }
    }
  }, [speak, setView]);

  /** One path for typed and spoken questions: the thread keeps both, the voice view also ticks its steps. */
  const submit = useCallback((text: string) => {
    const said = text.trim();
    if (!said) return;
    const id = ++run.current;
    clearTimer();
    stopSpeech();
    const fromVoice = spokenRef.current;
    spokenRef.current = false;
    setThread((t) => [...t, { id: ++msgId.current, role: "user", text: said }]);
    setTranscript(said);
    setReply(null);
    setAnswer(null);
    setDone(0);
    setNote("");
    setThinking(true);
    dispatch({ type: "show" });
    dispatch({ type: "submit" });
    const nav = resolveNavigation(said);
    if (nav) {
      const href = realRouteFor(nav.href, v1);
      const label = href !== nav.href ? (pageFor(href)?.tab ?? nav.label) : nav.label;
      const line = `Opening ${label}`;
      const r: AssistantReply = { reply: line, steps: ["Navigate", "Found the page", line], pageRef: label };
      setThread((t) => [...t, { id: ++msgId.current, role: "assistant", text: line }]);
      setReply(r);
      setThinking(false);
      setDone(3);
      dispatch({ type: "finish" });
      if (fromVoice) speak(line);
      router.push(href);
      return;
    }
    if (v1) {
      void askV1(said.slice(0, CHAT_MESSAGE_MAX), id, fromVoice);
      return;
    }
    adapters.assistant.ask(said, pathRef.current).then((r) => {
      if (id !== run.current || !alive.current) return;
      setThread((t) => [...t, { id: ++msgId.current, role: "assistant", text: r.reply, route: r.route, goLabel: r.goLabel, answerStatus: r.answerStatus, sources: r.sources }]);
      setReply(r);
      setThinking(false);
      if (fromVoice) speak(r.reply);
      // The answer is already back, so its steps are all done: no timed replay of work that has finished.
      setDone(3);
      dispatch({ type: "finish" });
    }).catch((e: unknown) => {
      if (id !== run.current || !alive.current) return;
      setThinking(false);
      const line = e instanceof AdapterError && e.code === "CHAT_NOT_CONFIGURED" ? "Chat is not switched on yet." : "That did not work. Try again.";
      setThread((t) => [...t, { id: ++msgId.current, role: "assistant", text: line }]);
      setNote(line);
      dispatch({ type: "rest" });
    });
  }, [speak, router, v1, askV1]);

  const listen = useCallback((held = false) => {
    if (!adapters.voice.supported()) {
      setView("chat");
      setNote("Voice is not available here. Type your question.");
      dispatch({ type: "rest" });
      return;
    }
    stopSpeech();
    setNote("");
    setConsentAsk(null);
    dispatch({ type: "show" });
    if (!held) dispatch({ type: "open" });
    adapters.voice.listen().then((heard) => {
      if (!alive.current) return;
      if (heard) { spokenRef.current = true; submit(heard); }
      else { setNote("I did not catch that. Tap the mic and try again."); dispatch({ type: "rest" }); }
    }).catch((e: unknown) => {
      if (!alive.current) return;
      const code = e instanceof AdapterError ? e.code : "";
      // FOR LEGAL REVIEW: each notice names where the audio goes and waits for the person's Allow. The panel stays on voice; nothing starts until the mic is tapped again.
      if (code === "VOICE_CONSENT_REQUIRED") { setNote(VOICE_NOTICE); setConsentAsk("gnani"); dispatch({ type: "rest" }); return; }
      if (code === "VOICE_BROWSER_CONSENT_REQUIRED") { setNote(FALLBACK_NOTICE); setConsentAsk("browser"); dispatch({ type: "rest" }); return; }
      if (code === "VOICE_BAD_AUDIO") { setNote("I could not read that audio. Tap the mic and try again."); dispatch({ type: "rest" }); return; }
      setNote(code === "VOICE_MIC_DENIED" ? "The microphone is blocked. Type your question, or allow it in your browser."
        : code === "VOICE_BUSY" ? "Voice is busy. Try again in a moment."
        : code === "VOICE_RATE_LIMITED" ? "Voice has reached its limit for now. Type your question."
        : "Voice is not available here. Type your question.");
      setView("chat");
      dispatch({ type: "rest" });
    });
  }, [submit, setView]);

  const open = useCallback((trigger: HTMLElement | null, opts: { mode?: Mode; anchor?: Anchor } = {}) => {
    triggerRef.current = trigger;
    setAnchor(opts.anchor ?? "dock");
    setAnchorRect(trigger?.getBoundingClientRect() ?? null);
    dispatch({ type: "show" });
    if (opts.mode === "text") { setView("chat"); return; }
    if (viewRef.current === "closed") { setTranscript(""); setReply(null); setDone(0); setNote(""); }
    setView("voice");
    listen();
  }, [listen, setView]);

  const setChat = useCallback((on?: boolean) => {
    const next = on ?? viewRef.current !== "chat";
    if (viewRef.current === "closed") return;
    if (next && viewRef.current !== "chat") {
      clearTimer();
      if (holdRef.current.state === "working") { setDone(3); dispatch({ type: "finish" }); }
    }
    setView(next ? "chat" : "voice");
  }, [setView]);

  const close = useCallback(() => {
    run.current += 1;
    abortRef.current?.abort();
    clearTimer();
    stopSpeech();
    adapters.voice.stop?.();
    dispatch({ type: "escape" });
    setView("closed");
    setThinking(false);
    setTranscript(""); setReply(null); setDone(0); setNote(""); setConsentAsk(null);
    const t = triggerRef.current;
    if (t && t.isConnected) t.focus();
  }, [setView]);

  const closeChat = useCallback(() => setChat(false), [setChat]);

  const toggleMic = useCallback(() => {
    if (holdRef.current.state === "listening") { adapters.voice.stop?.(); return; }
    listen();
  }, [listen]);

  // Voice dictation from the chat view: same path as the mic.
  const dictate = toggleMic;

  // Pages ask the panel to open with a phrase (e.g. the /assistant try-saying chips): window event "knowvia:ask".
  useEffect(() => {
    const onAsk = (e: Event) => {
      const text = (e as CustomEvent<{ text?: string }>).detail?.text;
      if (!text) return;
      const active = document.activeElement as HTMLElement | null;
      open(active && active !== document.body ? active : document.querySelector<HTMLElement>("[data-ask-trigger]"), { mode: "text" });
      submit(text);
    };
    window.addEventListener("knowvia:ask", onAsk);
    return () => window.removeEventListener("knowvia:ask", onAsk);
  }, [open, submit]);

  // Hold V: keydown opens and listens, keyup submits. Ignored while an input is focused.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (voiceOnHold()) return;
      if (e.key.toLowerCase() !== "v" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.repeat || isEditable(e.target)) return;
      if (holdRef.current.held) return;
      if (!adapters.voice.supported() && viewRef.current === "closed") {
        open(document.querySelector<HTMLElement>("[data-ask-trigger]"), { mode: "text" });
        return;
      }
      if (viewRef.current === "closed") {
        const trigger = (document.activeElement as HTMLElement | null) ?? null;
        triggerRef.current = trigger && trigger !== document.body ? trigger : document.querySelector<HTMLElement>("[data-ask-trigger]");
        setAnchor("dock"); setAnchorRect(null);
        setTranscript(""); setReply(null); setDone(0); setNote("");
        setView("voice");
      }
      dispatch({ type: "keydown", key: e.key });
      listen(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "v" || !holdRef.current.held) return;
      if (!adapters.voice.supported()) return; // text fallback: stay open and wait for typing
      dispatch({ type: "keyup", key: e.key });
      adapters.voice.stop?.();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [listen, open, setView]);

  // One Esc closes the topmost layer: help overlay, then palette, then the Ask sheet (from voice or chat). Works from inside the input too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (helpOpen) setHelpOpen(false);
      else if (paletteOpen) setPaletteOpen(false);
      else if (viewRef.current !== "closed") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, helpOpen, paletteOpen]);

  // Command palette: Cmd K / Ctrl K, from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useShortcuts(pathname, (id) => {
    if (paletteOpen) return;
    const s = SHORTCUTS.find((x) => x.id === id);
    if (!s) return;
    if (s.href) { router.push(realRouteFor(s.href, v1)); return; }
    if (id === "theme") toggle();
    else if (id === "help") setHelpOpen((v) => !v);
    else if (id === "type") open(document.querySelector<HTMLElement>("[data-ask-trigger]"), { mode: "text" });
    else if (id === "close") return;
    else window.dispatchEvent(new CustomEvent(PAGE_SHORTCUT_EVENT, { detail: { id } }));
  });

  const grantVoiceConsent = useCallback(async () => {
    if (!consentAsk) return;
    try {
      // No way to record the grant means no grant: take the failure path and keep the ask.
      if (!adapters.voice.grantConsent) throw new Error("VOICE_GRANT_UNAVAILABLE");
      await adapters.voice.grantConsent(consentAsk);
      if (!alive.current) return;
      setConsentAsk(null);
      setNote("Allowed. Tap the mic to start.");
    } catch {
      if (!alive.current) return;
      setNote("Could not save your choice. Try again.");
    }
  }, [consentAsk]);

  const value = useMemo<Ctx>(
    () => ({ hold, mode, view, anchor, anchorRect, transcript, reply, answer, done, note, consentAsk, grantVoiceConsent, paletteOpen, helpOpen, chatOpen, thread, thinking, speaking, setChat, closeChat, toggleMic, dictate, open, close, submit, setPaletteOpen, setHelpOpen }),
    [hold, mode, view, anchor, anchorRect, transcript, reply, answer, done, note, consentAsk, grantVoiceConsent, paletteOpen, helpOpen, chatOpen, thread, thinking, speaking, setChat, closeChat, toggleMic, dictate, open, close, submit],
  );
  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}
