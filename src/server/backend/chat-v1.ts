import "server-only";
import { z } from "zod";
import { AppError } from "./errors";
import { mapDocFailure, need, type Ctx } from "./documents";
import { guardedFetch } from "./resilience";
import { runtime } from "./index";
import { FEEDBACK_DISABLED_CODE, answerEvent, deltaEvent, errorEvent, hospitalsIn, metaEvent, stageEvent, storedTurnsIn, threadIn, type FeedbackInput, type NpsInput, type TurnInput } from "@/adapters/chat-contract";
import { TURN_IDLE_MS, TURN_TIMEOUT_MS } from "@/adapters/chat-timing";
import { containsUin } from "@/adapters/covers-contract";

// BFF for chat threads, streamed turns and hospitals (CoverSaath chat v1, PR #102). Server only. The backend token stays in the sealed
// session cookie. The turn stream passes through on the Node runtime, but every event is parsed against an allow-list first: a field the
// contract does not name is dropped, an event that fails the contract ends the stream with one coded `error` event, and a body that
// looks like it holds a UIN is refused. The message is never logged and never echoed in an error.

const enc = encodeURIComponent;
// TURN_TIMEOUT_MS caps the whole turn; TURN_IDLE_MS is the longest silence from the backend before the stream ends with one coded
// BACKEND_TIMEOUT error, so the page never hangs. Values and backend evidence: src/adapters/chat-timing.ts.
export { TURN_TIMEOUT_MS, TURN_IDLE_MS };
/** Largest single SSE frame (or unfinished tail) read from the backend. Larger means a broken or hostile upstream. */
const MAX_FRAME = 64 * 1024;
const out = (data: unknown): { data: unknown } => ({ data });

export async function createThread(ctx: Ctx, holdingId: string | null): Promise<{ data: unknown }> {
  need(ctx.session);
  const r = await ctx.client.send("POST", "/api/v1/chat/threads", ctx.session.t, { json: { household_id: ctx.session.h, ...(holdingId ? { holding_id: holdingId } : {}) } });
  const t = (r.body as { thread?: unknown } | null)?.thread as { id?: unknown; holding_id?: unknown } | undefined;
  const p = threadIn.safeParse({ id: t?.id, holdingId: t?.holding_id ?? null });
  if (!p.success) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return out(p.data);
}

/** Hospitals in the holding's network for one pincode. Backend route (S-C2, CoverSaath #105): off with the holdings flag (HOLDINGS_DISABLED, 503); a foreign or missing holding is a 404. */
export async function listHospitals(ctx: Ctx, holdingId: string, pincode: string): Promise<{ data: unknown }> {
  need(ctx.session);
  const r = await ctx.client.send("GET", `/api/v1/holdings/${enc(holdingId)}/hospitals?pincode=${enc(pincode)}`, ctx.session.t);
  const p = hospitalsIn.safeParse(r.body);
  if (!p.success || containsUin(p.data)) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return out(p.data);
}

/** Backend call for the two feedback routes. The generic client turns an unknown 503 code into BACKEND_UNREACHABLE; the page must tell
 *  "feature off" (hide the controls for the session) from "backend down" (try again), so this reads the code itself. Body is never logged. */
async function feedbackCall(ctx: Ctx, method: "PUT" | "POST", path: string, payload: unknown): Promise<unknown> {
  need(ctx.session);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let res: Response;
  try {
    res = await guardedFetch(`${runtime().config.apiUrl.replace(/\/+$/, "")}${path}`, {
      method,
      headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${ctx.session.t}` },
      body: JSON.stringify(payload), signal: controller.signal, cache: "no-store", redirect: "error",
    });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw controller.signal.aborted ? new AppError(504, "BACKEND_TIMEOUT", true) : new AppError(503, "BACKEND_UNREACHABLE", true);
  } finally {
    clearTimeout(timer);
  }
  let parsed: unknown = null;
  try { parsed = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const code = (parsed as { error?: { code?: unknown } } | null)?.error?.code;
    if (res.status === 503 && code === FEEDBACK_DISABLED_CODE) throw new AppError(503, FEEDBACK_DISABLED_CODE);
    throw mapDocFailure(res.status, parsed, true);
  }
  return parsed;
}

const feedbackOut = z.object({ feedback: z.unknown(), changed: z.boolean().optional() });
const npsOut = z.object({ nps: z.object({ closed: z.enum(["answered", "dismissed"]) }) });

/** Thumbs (and up to three closed reasons after a thumbs down) for one answered turn. */
export async function putTurnFeedback(ctx: Ctx, turnId: string, input: FeedbackInput): Promise<{ data: unknown }> {
  const body = await feedbackCall(ctx, "PUT", `/api/v1/chat/turns/${enc(turnId)}/feedback`, input);
  if (!feedbackOut.safeParse(body).success) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return out({ saved: true });
}

/** One NPS answer (0..10) or a dismissal. The score is passed through and never stored or logged here. */
export async function postNps(ctx: Ctx, input: NpsInput): Promise<{ data: unknown }> {
  const body = await feedbackCall(ctx, "POST", "/api/v1/chat/nps", input);
  const p = npsOut.safeParse(body);
  if (!p.success) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return out({ closed: p.data.nps.closed });
}

const AFTER = /^(start|[A-Za-z0-9_.:-]{1,100})$/;

/** Answers the backend stored for a thread after the given turn id ("start" = from the beginning). Used to recover a turn whose stream was cut. */
export async function storedTurns(ctx: Ctx, threadId: string, after: string): Promise<{ data: unknown }> {
  need(ctx.session);
  if (!AFTER.test(after)) throw new AppError(400, "INVALID_INPUT");
  const r = await ctx.client.send("GET", `/api/v1/chat/threads/${enc(threadId)}/turns?after=${enc(after)}`, ctx.session.t);
  const p = storedTurnsIn.safeParse(snake(r.body));
  if (!p.success || containsUin(p.data)) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return out(p.data);
}

const frame = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const snake = (o: unknown): unknown => {
  if (Array.isArray(o)) return o.map(snake);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase()), snake(v)]));
  return o;
};

const SCHEMAS: Record<string, z.ZodType | null> = { meta: metaEvent, stage: stageEvent, delta: deltaEvent, answer: answerEvent, error: errorEvent, done: null };
/** Events that only report progress. One that fails its schema (a stage id added later) is dropped, never fatal: the answer does not depend on it. */
const OPTIONAL_EVENTS: ReadonlySet<string> = new Set(["stage"]);

/** Parses backend SSE frames and re-emits only allow-listed, camelCased events. Exported for tests. */
export function sanitiseSse(): TransformStream<string, string> {
  let buf = "";
  let ended = false;
  // An event name this app does not know is skipped, so a backend that adds one never kills a live turn. Logged once per stream, name only.
  const ignored = new Set<string>();
  const bad = (c: TransformStreamDefaultController<string>) => {
    ended = true;
    c.enqueue(frame("error", { code: "CHAT_STREAM_FAILED" }));
    c.terminate();
  };
  const one = (raw: string, c: TransformStreamDefaultController<string>) => {
    let name = "";
    const data: string[] = [];
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    // A comment line (the backend's `: heartbeat`, written at once and about every 5 s) carries no data. Pass one bare heartbeat on so the browser
    // and any proxy see bytes while the model works; nothing from the comment text itself is forwarded.
    if (!name && data.length === 0) { if (raw.trimStart().startsWith(":")) c.enqueue(": heartbeat\n\n"); return; }
    if (!Object.hasOwn(SCHEMAS, name)) {
      if (!ignored.has(name)) {
        ignored.add(name);
        console.warn(JSON.stringify({ event: "CHAT_SSE_EVENT_IGNORED", name: name.slice(0, 40).replace(/[^\w.-]/g, "_") }));
      }
      return;
    }
    const schema = SCHEMAS[name];
    let payload: unknown = {};
    if (schema) {
      let parsed: unknown;
      try { parsed = JSON.parse(data.join("\n")); } catch { return OPTIONAL_EVENTS.has(name) ? undefined : bad(c); }
      const r = schema.safeParse(snake(parsed));
      if (!r.success && OPTIONAL_EVENTS.has(name)) return;
      if (!r.success || containsUin(r.data)) return bad(c);
      payload = r.data;
    }
    c.enqueue(frame(name, payload));
    if (name === "error" || name === "done") {
      ended = true;
      c.terminate();
    }
  };
  return new TransformStream<string, string>({
    transform(chunk, c) {
      if (ended) return;
      buf += chunk.replace(/\r\n/g, "\n");
      let at = buf.indexOf("\n\n");
      while (at >= 0 && !ended) {
        one(buf.slice(0, at), c);
        buf = buf.slice(at + 2);
        at = buf.indexOf("\n\n");
      }
      if (!ended && buf.length > MAX_FRAME) bad(c);
    },
    flush(c) {
      // The backend closed without `done`: tell the page the answer is incomplete rather than leaving it hanging.
      if (!ended) c.enqueue(frame("error", { code: "CHAT_STREAM_FAILED" }));
    },
  });
}

/** Opens a turn on the backend and returns its stream, sanitised. Failures before the stream opens are ordinary coded errors. */
export async function streamTurn(ctx: Ctx, threadId: string, turn: TurnInput & { inputKind: "text" | "voice" }): Promise<Response> {
  need(ctx.session);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TURN_TIMEOUT_MS);
  const body = {
    message: turn.message,
    input_kind: turn.inputKind,
    ...(turn.procedure ? { procedure: { planned_date: turn.procedure.plannedDate, estimated_cost_inr: turn.procedure.estimatedCostInr, room_rent_per_day_inr: turn.procedure.roomRentPerDayInr, stay_days: turn.procedure.stayDays } } : {}),
  };
  let res: Response;
  try {
    res = await guardedFetch(`${runtime().config.apiUrl.replace(/\/+$/, "")}/api/v1/chat/threads/${enc(threadId)}/turns`, {
      method: "POST",
      headers: { accept: "text/event-stream", "content-type": "application/json", authorization: `Bearer ${ctx.session.t}` },
      body: JSON.stringify(body), signal: controller.signal, cache: "no-store", redirect: "error",
    });
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof AppError) throw e;
    throw controller.signal.aborted ? new AppError(504, "BACKEND_TIMEOUT", true) : new AppError(503, "BACKEND_UNREACHABLE", true);
  }
  if (!res.ok || !(res.headers.get("content-type") ?? "").toLowerCase().startsWith("text/event-stream") || !res.body) {
    clearTimeout(timer);
    let parsed: unknown = null;
    try { parsed = await res.json(); } catch { /* not JSON */ }
    if (res.ok) throw new AppError(502, "BACKEND_BAD_RESPONSE");
    throw mapDocFailure(res.status, parsed, true);
  }
  const stream = res.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(sanitiseSse())
    .pipeThrough(new TextEncoderStream());
  // The timer ends the upstream read if the turn runs past its budget; the page then sees the stream end without `done` and shows a coded error.
  const reader = stream.getReader();
  // Counters for the idle-cut log line: sizes and flags only, never ids or text.
  const startedAt = Date.now();
  let lastByteAt = startedAt;
  let bytes = 0;
  let chunks = 0;
  let metaSeen = false;
  let answerSeen = false;
  const body2 = new ReadableStream<Uint8Array>({
    async pull(c) {
      let idle: ReturnType<typeof setTimeout> | undefined;
      try {
        const quiet = new Promise<"idle">((resolve) => { idle = setTimeout(() => resolve("idle"), TURN_IDLE_MS); });
        const got = await Promise.race([reader.read(), quiet]);
        clearTimeout(idle);
        if (got === "idle") {
          clearTimeout(timer);
          const now = Date.now();
          console.warn(JSON.stringify({ event: "CHAT_BFF_IDLE_CUT", idleMs: now - lastByteAt, sinceStartMs: now - startedAt, bytes, chunks, metaSeen, answerSeen }));
          controller.abort();
          c.enqueue(new TextEncoder().encode(frame("error", { code: "BACKEND_TIMEOUT" })));
          c.close();
          void reader.cancel().catch(() => undefined);
          return;
        }
        if (got.done) { clearTimeout(timer); c.close(); } else {
          lastByteAt = Date.now();
          bytes += got.value.byteLength;
          chunks += 1;
          const text = new TextDecoder().decode(got.value);
          if (/^event: meta$/m.test(text)) metaSeen = true;
          if (/^event: answer$/m.test(text)) answerSeen = true;
          c.enqueue(got.value);
        }
      } catch {
        clearTimeout(idle);
        clearTimeout(timer);
        c.close();
      }
    },
    cancel() {
      clearTimeout(timer);
      controller.abort();
      return reader.cancel().catch(() => undefined);
    },
  });
  return new Response(body2, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-accel-buffering": "no" } });
}
