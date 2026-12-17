import { AdapterError, type ChatAdapter } from "./types";
import { FEEDBACK_DISABLED_CODE, answerEvent, deltaEvent, errorEvent, metaEvent, stageEvent, storedTurnsIn, threadIn, type FeedbackInput, type NpsInput, type TurnEvent } from "./chat-contract";
import { coverOut } from "./covers-contract";
import { consentOut } from "./documents-contract";
import type { z } from "zod";
import { BROWSER_IDLE_MS, RECONCILE_CALL_MS, RECONCILE_DELAYS_MS, TURN_IDLE_MS, TURN_WATCHDOG_MS } from "./chat-timing";

// Browser client for the same-origin chat BFF (/api/app/chat/threads). It reads the streamed turn (text/event-stream) and hands each
// event to the page. It never sees the backend token or the backend. Every event is parsed again here, so a malformed frame is an error,
// not a half-drawn answer.

const HEADERS = { "x-knowvia-app": "1" };

// Per-thread bookkeeping for reading a lost reply back from the stored turns. `after` is the last turn this page saw answered (the BFF
// route returns turns after it); `unsettled` counts turns the backend may have stored that this page never saw answered. A recovered reply
// is shown only when the stored count equals `unsettled`, so a turn from another tab or an earlier lost turn can never be passed off as
// the answer to this question.
const marks = new Map<string, { after: string; unsettled: number }>();
const markOf = (threadId: string) => marks.get(threadId) ?? { after: "start", unsettled: 0 };
/** Test hook: forget every thread's reconcile bookkeeping. */
export const resetTurnMarks = (): void => { marks.clear(); };

// The backend stores nothing for any other error code, so only these two can hide a saved reply.
const isReconcilable = (code: string): boolean => code === "BACKEND_TIMEOUT" || code === "CHAT_STREAM_FAILED";

/** A turn never waits longer than TURN_WATCHDOG_MS in total, or TURN_IDLE_MS for the next bytes (chat-timing.ts). Past either the page shows "That took too long" and offers a retry. */
export { TURN_WATCHDOG_MS, TURN_IDLE_MS };

async function failedWith(res: Response): Promise<AdapterError> {
  const b = ((await res.json().catch(() => null)) ?? {}) as { code?: unknown; retryable?: unknown };
  return new AdapterError(typeof b.code === "string" ? b.code : res.status === 401 ? "UNAUTHENTICATED" : "BACKEND_UNREACHABLE", b.retryable === true || res.status >= 500);
}

const SCHEMAS: Record<string, z.ZodType | null> = { meta: metaEvent, stage: stageEvent, delta: deltaEvent, answer: answerEvent, error: errorEvent, done: null };

function parseFrame(raw: string): TurnEvent | null {
  let name = "";
  const data: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) name = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (!name) return null;
  // The BFF already drops names it does not know; a name that still arrives here is skipped, not fatal.
  if (!Object.hasOwn(SCHEMAS, name)) return null;
  const schema = SCHEMAS[name];
  if (!schema) return { type: "done", data: {} };
  let value: unknown;
  try { value = JSON.parse(data.join("\n")); } catch { if (name === "stage") return null; throw new AdapterError("CHAT_STREAM_FAILED"); }
  const r = schema.safeParse(value);
  if (!r.success && name === "stage") return null; // progress only; a stage id added later must not end the turn
  if (!r.success) throw new AdapterError("CHAT_STREAM_FAILED");
  return { type: name, data: r.data } as TurnEvent;
}

async function consentCall(method: "GET" | "POST" | "DELETE", body?: unknown): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch("/api/app/chat/consent", { method, cache: "no-store", headers: { ...HEADERS, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new AdapterError("BACKEND_UNREACHABLE", true);
  }
  if (!res.ok) throw await failedWith(res);
  const r = consentOut.safeParse(await res.json().catch(() => null));
  if (!r.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
  return r.data.consent;
}

// Answer feedback and NPS. Not on ChatAdapter: they exist only against the real backend, and the mock never sends the `npsDue` key that
// shows them. Both rejects carry the BFF code; FEEDBACK_DISABLED_CODE means the backend flag is off and the page hides the controls.
let feedbackOff = false;
/** True once either route has answered CHAT_FEEDBACK_DISABLED in this browser session. */
export const isFeedbackOff = (): boolean => feedbackOff;
/** Test hook: forget the "off" answer. */
export const resetFeedbackOff = (): void => { feedbackOff = false; };

async function feedbackRequest(method: "PUT" | "POST", url: string, body: unknown): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { method, cache: "no-store", headers: { ...HEADERS, "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new AdapterError("BACKEND_UNREACHABLE", true);
  }
  if (!res.ok) {
    const err = await failedWith(res);
    if (err.code === FEEDBACK_DISABLED_CODE) feedbackOff = true;
    throw err;
  }
}

/** Thumbs up or down for one answered turn; reasons only after a thumbs down. */
export const sendAnswerFeedback = (turnId: string, input: FeedbackInput): Promise<void> => feedbackRequest("PUT", `/api/app/chat/turns/${encodeURIComponent(turnId)}/feedback`, input);
/** One NPS score (0..10) or a dismissal. */
export const sendNps = (input: NpsInput): Promise<void> => feedbackRequest("POST", "/api/app/chat/nps", input);

export const backendChat: ChatAdapter = {
  consent: () => consentCall("GET"),
  async grantConsent(requestId) { await consentCall("POST", { accept: true, requestId }); },
  async revokeConsent() { await consentCall("DELETE"); },
  async startThread(holdingId) {
    // Opening a thread comes before every first question; without a deadline a stalled request would leave the page on "pending" for good.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TURN_IDLE_MS);
    let res: Response;
    let json: unknown;
    try {
      res = await fetch("/api/app/chat/threads", { method: "POST", cache: "no-store", signal: ctl.signal, headers: { ...HEADERS, "content-type": "application/json" }, body: JSON.stringify(holdingId ? { holdingId } : {}) });
      if (!res.ok) throw await failedWith(res);
      json = await res.json().catch(() => null);
    } catch (e) {
      if (e instanceof AdapterError) throw e;
      throw new AdapterError(ctl.signal.aborted ? "BACKEND_TIMEOUT" : "BACKEND_UNREACHABLE", true);
    } finally {
      clearTimeout(timer);
    }
    const outer = coverOut.safeParse(json);
    const t = threadIn.safeParse(outer.success ? outer.data.data : null);
    if (!t.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
    return t.data;
  },

  async turn(threadId, input, onEvent, signal) {
    // The caller's signal and our own watchdog share one controller, so either can end the request and the read.
    const ctl = new AbortController();
    let timedOut = false;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const trip = () => { timedOut = true; ctl.abort(); };
    const total = setTimeout(trip, TURN_WATCHDOG_MS);
    const armIdle = () => { clearTimeout(idle); idle = setTimeout(trip, BROWSER_IDLE_MS); };
    const onCaller = () => ctl.abort();
    if (signal?.aborted) return;
    signal?.addEventListener("abort", onCaller, { once: true });
    armIdle();
    const stop = () => { clearTimeout(total); clearTimeout(idle); signal?.removeEventListener("abort", onCaller); };
    let res: Response;
    try {
      res = await fetch(`/api/app/chat/threads/${encodeURIComponent(threadId)}/turns`, { method: "POST", cache: "no-store", headers: { ...HEADERS, "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify(input), signal: ctl.signal });
    } catch (e) {
      stop();
      if (signal?.aborted) return;
      void e;
      throw new AdapterError(timedOut ? "BACKEND_TIMEOUT" : "BACKEND_UNREACHABLE", true);
    }
    if (!res.ok) { stop(); throw await failedWith(res); }
    if (!(res.headers.get("content-type") ?? "").toLowerCase().startsWith("text/event-stream") || !res.body) { stop(); throw new AdapterError("BACKEND_BAD_RESPONSE"); }
    // Headers are in, so the backend may have started and stored this turn.
    marks.set(threadId, { ...markOf(threadId), unsettled: markOf(threadId).unsettled + 1 });
    const reader = res.body.getReader();
    const text = new TextDecoder();
    let buf = "";
    let finished = false;
    let answered = false;
    let failure: AdapterError | null = null;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        armIdle();
        buf += text.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let at = buf.indexOf("\n\n");
        while (at >= 0) {
          const ev = parseFrame(buf.slice(0, at));
          buf = buf.slice(at + 2);
          if (ev?.type === "error") {
            if (!isReconcilable(ev.data.code)) { const m = markOf(threadId); marks.set(threadId, { ...m, unsettled: Math.max(0, m.unsettled - 1) }); }
            throw new AdapterError(ev.data.code, true);
          }
          if (ev?.type === "answer") { marks.set(threadId, { after: ev.data.turnId, unsettled: 0 }); answered = true; }
          if (ev) onEvent(ev);
          if (ev?.type === "done") finished = true;
          at = buf.indexOf("\n\n");
        }
      }
      if (!finished) failure = new AdapterError(timedOut ? "BACKEND_TIMEOUT" : "CHAT_STREAM_FAILED", true);
    } catch (e) {
      if (signal?.aborted) return;
      failure = e instanceof AdapterError ? e : new AdapterError(timedOut ? "BACKEND_TIMEOUT" : "CHAT_STREAM_FAILED", true);
    } finally {
      stop();
      reader.cancel().catch(() => undefined);
    }
    if (!failure || signal?.aborted) return;
    if (!isReconcilable(failure.code)) throw failure;
    if (answered) return; // the text is already on screen; the cut only lost the closing frames
    await reconcileStoredTurn(threadId, failure, onEvent, signal);
  },
};

const waitOrAbort = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve) => {
  if (ms <= 0 || signal?.aborted) return resolve();
  const onAbort = () => { clearTimeout(timer); resolve(); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
  signal?.addEventListener("abort", onAbort, { once: true });
});

/**
 * The stream was cut after the headers, but the backend may have saved the reply. Read the stored turns after the last answered one and show
 * the last of them only when their count equals the turns this page is waiting on; any other count throws the original error rather than
 * risk showing someone else's turn. Resolves silently if the caller aborts.
 */
async function reconcileStoredTurn(threadId: string, original: AdapterError, onEvent: (e: TurnEvent) => void, signal?: AbortSignal): Promise<void> {
  const enc = encodeURIComponent;
  for (const delay of RECONCILE_DELAYS_MS) {
    await waitOrAbort(delay, signal);
    if (signal?.aborted) return;
    const mark = markOf(threadId);
    let stored: z.infer<typeof storedTurnsIn>;
    try {
      const guard = AbortSignal.timeout(RECONCILE_CALL_MS);
      const res = await fetch(`/api/app/chat/threads/${enc(threadId)}/turns?after=${enc(mark.after)}`, { method: "GET", cache: "no-store", headers: HEADERS, signal: signal ? AbortSignal.any([signal, guard]) : guard });
      if (!res.ok) throw original;
      const outer = coverOut.safeParse(await res.json().catch(() => null));
      const parsed = storedTurnsIn.safeParse(outer.success ? outer.data.data : null);
      if (!parsed.success) throw original;
      stored = parsed.data;
    } catch {
      if (signal?.aborted) return;
      throw original;
    }
    if (stored.state === "pending" || stored.turns.length < mark.unsettled) continue;
    if (stored.turns.length > mark.unsettled) throw original; // another tab or device stored a turn too
    const last = stored.turns[stored.turns.length - 1];
    if (!last) continue;
    marks.set(threadId, { after: last.turnId, unsettled: 0 });
    onEvent({ type: "answer", data: last });
    onEvent({ type: "done", data: {} });
    return;
  }
  throw original;
}
