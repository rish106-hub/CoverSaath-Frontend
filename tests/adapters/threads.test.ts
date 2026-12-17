import { afterEach, describe, expect, it, vi } from "vitest";
import { backendChat, isFeedbackOff, resetFeedbackOff, resetTurnMarks, sendAnswerFeedback, sendNps } from "@/adapters/threads";
import { BROWSER_IDLE_MS, RECONCILE_DELAYS_MS } from "@/adapters/chat-timing";
import { AdapterError } from "@/adapters/types";
import type { TurnEvent } from "@/adapters/chat-contract";

const frame = (e: string, d: unknown) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
const ANSWER = { turnId: "t1", status: "evidence_found", intent: "x", answer: "Hi", answerSource: "deterministic", factsUsed: [], computed: null, openConflicts: [] };
const stream = (chunks: string[]) => new Response(new ReadableStream<Uint8Array>({ start(c) { for (const k of chunks) c.enqueue(new TextEncoder().encode(k)); c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream" } });
const run = async (res: Response) => {
  vi.stubGlobal("fetch", vi.fn(async () => res));
  const seen: TurnEvent[] = [];
  await backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
  return seen;
};
afterEach(() => { vi.unstubAllGlobals(); resetTurnMarks(); });

describe("browser chat client", () => {
  it("reads events across chunk boundaries and stops at done", async () => {
    const all = frame("meta", { threadId: "th-1", intent: "x", retrievalMode: "facts_only" }) + frame("delta", { text: "Hi" }) + frame("answer", ANSWER) + frame("done", {});
    const seen = await run(stream([all.slice(0, 17), all.slice(17, 90), all.slice(90)]));
    expect(seen.map((e) => e.type)).toEqual(["meta", "delta", "answer", "done"]);
  });
  it("sends the turn to its own origin with the app marker and no household id", async () => {
    const f = vi.fn(async () => stream([frame("done", {})]));
    vi.stubGlobal("fetch", f);
    await backendChat.turn("th 1", { message: "hi", inputKind: "voice" }, () => undefined);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/app/chat/threads/th%201/turns");
    expect((init.headers as Record<string, string>)["x-knowvia-app"]).toBe("1");
    expect(JSON.parse(init.body as string)).toEqual({ message: "hi", inputKind: "voice" });
  });
  it("rejects when the stream ends without done, on an error event, and on a malformed frame", async () => {
    await expect(run(stream([frame("delta", { text: "x" })]))).rejects.toMatchObject({ code: "CHAT_STREAM_FAILED" });
    await expect(run(stream([frame("error", { code: "CHAT_STREAM_FAILED" })]))).rejects.toMatchObject({ code: "CHAT_STREAM_FAILED" });
    await expect(run(stream(["event: answer\ndata: {not json}\n\n"]))).rejects.toBeInstanceOf(AdapterError);
    await expect(run(stream([frame("answer", { turnId: "t" })]))).rejects.toMatchObject({ code: "CHAT_STREAM_FAILED" });
  });
  it("skips heartbeat comment lines, alone or ahead of an event", async () => {
    const seen = await run(stream([": heartbeat\n\n", ": heartbeat\n\n", frame("meta", { threadId: "th-1", intent: "x", retrievalMode: "facts_only" }), ": heartbeat\n\n", frame("answer", ANSWER), frame("done", {})]));
    expect(seen.map((e) => e.type)).toEqual(["meta", "answer", "done"]);
  });
  it("maps the backend's CHAT_TURN_TIMEOUT error event to a retryable coded error", async () => {
    const err = await run(stream([": heartbeat\n\n", frame("delta", { text: "Par" }), frame("error", { code: "CHAT_TURN_TIMEOUT" })])).catch((e) => e);
    expect(err).toBeInstanceOf(AdapterError);
    expect(err).toMatchObject({ code: "CHAT_TURN_TIMEOUT", retryable: true });
  });
  it("turns a JSON failure into its code", async () => {
    await expect(run(new Response(JSON.stringify({ code: "MEMORY_DISABLED", retryable: false }), { status: 503 }))).rejects.toMatchObject({ code: "MEMORY_DISABLED" });
  });
  it("ends quietly when aborted", async () => {
    const ac = new AbortController();
    vi.stubGlobal("fetch", vi.fn(async () => { ac.abort(); throw new DOMException("x", "AbortError"); }));
    await expect(backendChat.turn("th-1", { message: "hi" }, () => undefined, ac.signal)).resolves.toBeUndefined();
  });
});

describe("browser chat go-ahead client", () => {
  it("reads, grants with a request id, and withdraws, all on its own origin", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, consent: true }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    expect(await backendChat.consent()).toBe(true);
    await backendChat.grantConsent("req-12345678");
    await backendChat.revokeConsent();
    const calls = f.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([u, i]) => `${i.method} ${u}`)).toEqual(["GET /api/app/chat/consent", "POST /api/app/chat/consent", "DELETE /api/app/chat/consent"]);
    expect(JSON.parse(calls[1]![1].body as string)).toEqual({ accept: true, requestId: "req-12345678" });
  });
  it("codes a refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, code: "UNAUTHENTICATED" }), { status: 401 })));
    await expect(backendChat.consent()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
  it("accepts additive answer fields", async () => {
    const seen = await run(stream([frame("answer", { ...ANSWER, modelStatus: "numbers_unverified", elapsedMs: 1200 }), frame("done", {})]));
    expect(seen[0]).toMatchObject({ type: "answer", data: { modelStatus: "numbers_unverified", elapsedMs: 1200 } });
  });
  it("hands a stage event to the page and skips an event name it does not know", async () => {
    const seen = await run(stream([frame("stage", { id: "model" }), frame("surprise", { x: 1 }), frame("stage", { id: "not-a-stage" }), frame("answer", ANSWER), frame("done", {})]));
    expect(seen.map((e) => e.type)).toEqual(["stage", "answer", "done"]);
  });
  it("gives up on a stream that goes quiet and says it took too long", async () => {
    vi.useFakeTimers();
    try {
      // A real fetch errors the body when its signal aborts; the stub does the same.
      vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => new Response(new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(frame("meta", { threadId: "th-1", intent: "x", retrievalMode: "keyword" })));
          init.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        },
      }), { status: 200, headers: { "content-type": "text/event-stream" } })));
      const seen: TurnEvent[] = [];
      const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
      const outcome = expect(done).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
      await outcome;
      expect(seen.map((e) => e.type)).toEqual(["meta"]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("waits through a slow model call (about 20 s of silence) and still delivers the answer", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
        async start(c) {
          c.enqueue(new TextEncoder().encode(frame("meta", { threadId: "th-1", intent: "x", retrievalMode: "keyword" })));
          await new Promise((r) => setTimeout(r, 20_000));
          c.enqueue(new TextEncoder().encode(frame("answer", ANSWER) + frame("done", {})));
          c.close();
        },
      }), { status: 200, headers: { "content-type": "text/event-stream" } })));
      const seen: TurnEvent[] = [];
      const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
      await vi.advanceTimersByTimeAsync(21_000);
      await done;
      expect(seen.map((e) => e.type)).toEqual(["meta", "answer", "done"]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("gives up when the request never answers at all", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => { init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))); })));
      const done = backendChat.turn("th-1", { message: "hi" }, () => undefined);
      const outcome = expect(done).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });
  it("gives up when opening a thread never answers, instead of leaving the page pending", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => { init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))); })));
      const outcome = expect(backendChat.startThread("hold-1")).rejects.toMatchObject({ code: "BACKEND_TIMEOUT", retryable: true });
      await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
      await outcome;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

// B6-T3: a reply the backend saved but the stream lost is read back from the stored turns before the page shows an error.
const META = { threadId: "th-1", intent: "x", retrievalMode: "keyword" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stored = (turns: unknown[], state: "answered" | "pending" = "answered") => json({ ok: true, data: { state, turns: turns.map((t) => ({ ...(t as object), recovered: true })) } });
const STORED_ANSWER = { ...ANSWER, turnId: "t-stored" };
// A stream that sends its frames, then stays silent until the request is aborted (a real fetch errors the body on abort).
const stalled = (init: RequestInit, ...frames: string[]) => new Response(new ReadableStream<Uint8Array>({
  start(c) {
    for (const f of frames) c.enqueue(new TextEncoder().encode(f));
    init.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
  },
}), { status: 200, headers: { "content-type": "text/event-stream" } });
type Route = { post: (init: RequestInit) => Response | Promise<Response>; get?: () => Response | Promise<Response> };
const stub = (r: Route) => {
  const gets: string[] = [];
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => {
    if (init.method === "GET") { gets.push(u); return r.get ? r.get() : stored([], "pending"); }
    posts.push(u);
    return r.post(init);
  }));
  return { gets, posts };
};
const withClock = async (fn: () => Promise<void>) => { vi.useFakeTimers(); try { await fn(); } finally { vi.useRealTimers(); } };
const BUDGET_MS = RECONCILE_DELAYS_MS.reduce((a, b) => a + b, 0) + 1_000;
const types = (seen: TurnEvent[]) => seen.map((e) => e.type);

describe("browser reconcile of a stalled stream (B6-T3)", () => {
  it("shows the stored answer when the stream stalls after meta", () => withClock(async () => {
    const net = stub({ post: (i) => stalled(i, frame("meta", META)), get: () => stored([STORED_ANSWER]) });
    const seen: TurnEvent[] = [];
    const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
    await expect(done).resolves.toBeUndefined();
    expect(types(seen)).toEqual(["meta", "answer", "done"]);
    expect(seen[1]).toMatchObject({ type: "answer", data: { turnId: "t-stored", recovered: true } });
    expect(net.gets).toEqual(["/api/app/chat/threads/th-1/turns?after=start"]);
  }));
  it("rejects with the original code after four pending reads", () => withClock(async () => {
    const net = stub({ post: (i) => stalled(i, frame("meta", META)), get: () => stored([], "pending") });
    const seen: TurnEvent[] = [];
    const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    const outcome = expect(done).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + BUDGET_MS);
    await outcome;
    expect(net.gets).toHaveLength(4);
    expect(types(seen)).toEqual(["meta"]);
  }));
  it("keeps polling past a pending read and resolves on the second read", () => withClock(async () => {
    let n = 0;
    const net = stub({ post: (i) => stalled(i, frame("meta", META)), get: () => (++n === 1 ? stored([], "pending") : stored([STORED_ANSWER])) });
    const seen: TurnEvent[] = [];
    const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + BUDGET_MS);
    await expect(done).resolves.toBeUndefined();
    expect(net.gets).toHaveLength(2);
    expect(types(seen)).toEqual(["meta", "answer", "done"]);
  }));
  it("reconciles on a BFF BACKEND_TIMEOUT error frame without waiting for the browser idle trip", async () => {
    const net = stub({ post: () => stream([frame("meta", META), frame("error", { code: "BACKEND_TIMEOUT" })]), get: () => stored([STORED_ANSWER]) });
    const seen: TurnEvent[] = [];
    await backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    expect(types(seen)).toEqual(["meta", "answer", "done"]);
    expect(net.gets).toHaveLength(1);
  });
  it("reconciles when the stream ends without done", async () => {
    const net = stub({ post: () => stream([frame("meta", META)]), get: () => stored([STORED_ANSWER]) });
    const seen: TurnEvent[] = [];
    await backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    expect(types(seen)).toEqual(["meta", "answer", "done"]);
    expect(net.gets).toHaveLength(1);
  });
  it("does not read stored turns after a backend CHAT_TURN_TIMEOUT frame", async () => {
    const net = stub({ post: () => stream([frame("meta", META), frame("error", { code: "CHAT_TURN_TIMEOUT" })]) });
    await expect(backendChat.turn("th-1", { message: "hi" }, () => undefined)).rejects.toMatchObject({ code: "CHAT_TURN_TIMEOUT" });
    expect(net.gets).toEqual([]);
  });
  it("does not read stored turns for a failure before the headers", async () => {
    const net = stub({ post: () => { throw new TypeError("network down"); } });
    await expect(backendChat.turn("th-1", { message: "hi" }, () => undefined)).rejects.toMatchObject({ code: "BACKEND_UNREACHABLE" });
    const net500 = stub({ post: () => json({ code: "MEMORY_DISABLED", retryable: false }, 500) });
    await expect(backendChat.turn("th-1", { message: "hi" }, () => undefined)).rejects.toMatchObject({ code: "MEMORY_DISABLED" });
    expect(net.gets).toEqual([]);
    expect(net500.gets).toEqual([]);
  });
  it("returns without a read when the answer already reached the screen", () => withClock(async () => {
    const net = stub({ post: (i) => stalled(i, frame("meta", META), frame("answer", ANSWER)) });
    const seen: TurnEvent[] = [];
    const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
    await expect(done).resolves.toBeUndefined();
    expect(types(seen)).toEqual(["meta", "answer"]);
    expect(net.gets).toEqual([]);
  }));
  it("asks only for turns after the previous answered turn in the same thread", () => withClock(async () => {
    let posts = 0;
    const net = stub({ post: (i) => (++posts === 1 ? stream([frame("answer", ANSWER), frame("done", {})]) : stalled(i, frame("meta", META))), get: () => stored([STORED_ANSWER]) });
    await backendChat.turn("th-1", { message: "one" }, () => undefined);
    const done = backendChat.turn("th-1", { message: "two" }, () => undefined);
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
    await done;
    expect(net.gets).toEqual(["/api/app/chat/threads/th-1/turns?after=t1"]);
  }));
  it("never shows an answer when an earlier unrecovered stall leaves one turn too few", () => withClock(async () => {
    let n = 0;
    const net = stub({ post: (i) => stalled(i, frame("meta", META)), get: () => (++n <= 4 ? stored([], "pending") : stored([STORED_ANSWER])) });
    const first = expect(backendChat.turn("th-1", { message: "one" }, () => undefined)).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + BUDGET_MS);
    await first;
    const seen: TurnEvent[] = [];
    const second = expect(backendChat.turn("th-1", { message: "two" }, (e) => seen.push(e))).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + BUDGET_MS);
    await second;
    expect(net.gets).toHaveLength(8);
    expect(types(seen)).toEqual(["meta"]);
  }));
  it("never shows an answer when more turns than expected are stored", () => withClock(async () => {
    const net = stub({ post: (i) => stalled(i, frame("meta", META)), get: () => stored([STORED_ANSWER, { ...ANSWER, turnId: "t-other-tab" }]) });
    const seen: TurnEvent[] = [];
    const done = backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    const outcome = expect(done).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 1_000);
    await outcome;
    expect(net.gets).toHaveLength(1);
    expect(types(seen)).toEqual(["meta"]);
  }));
  it("stops after one read and throws the original code on a 404 or an event-stream reply", () => withClock(async () => {
    for (const get of [() => json({ code: "NOT_FOUND" }, 404), () => stream([frame("done", {})])]) {
      const net = stub({ post: (i) => stalled(i, frame("meta", META)), get });
      const outcome = expect(backendChat.turn("th-1", { message: "hi" }, () => undefined)).rejects.toMatchObject({ code: "BACKEND_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + BUDGET_MS);
      await outcome;
      expect(net.gets).toHaveLength(1);
      resetTurnMarks();
    }
  }));
  it("returns silently when the caller aborts during the reconcile delay", () => withClock(async () => {
    const ac = new AbortController();
    let n = 0;
    const net = stub({ post: (i) => stalled(i, frame("meta", META)), get: () => { n += 1; return stored([], "pending"); } });
    const done = backendChat.turn("th-1", { message: "hi" }, () => undefined, ac.signal);
    await vi.advanceTimersByTimeAsync(BROWSER_IDLE_MS + 500);
    expect(n).toBe(1);
    ac.abort();
    await vi.advanceTimersByTimeAsync(BUDGET_MS);
    await expect(done).resolves.toBeUndefined();
    expect(net.gets).toHaveLength(1);
  }));
  it("makes no stored-turns read on a normal streamed turn", async () => {
    const net = stub({ post: () => stream([frame("meta", META), frame("delta", { text: "Hi" }), frame("answer", ANSWER), frame("done", {})]) });
    const seen: TurnEvent[] = [];
    await backendChat.turn("th-1", { message: "hi" }, (e) => seen.push(e));
    expect(types(seen)).toEqual(["meta", "delta", "answer", "done"]);
    expect(net.gets).toEqual([]);
  });
});

describe("feedback and NPS client", () => {
  afterEach(() => resetFeedbackOff());
  it("keeps npsDue on the answer event, present or absent", async () => {
    const seen = await run(stream([frame("answer", { ...ANSWER, npsDue: false }), frame("answer", ANSWER), frame("done", {})]));
    const answers = seen.filter((e) => e.type === "answer").map((e) => (e.data as { npsDue?: boolean }));
    expect(answers[0]!.npsDue).toBe(false);
    expect("npsDue" in answers[1]!).toBe(false);
  });
  it("puts feedback on its own origin with the app marker, and encodes the turn id", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await sendAnswerFeedback("t 1", { value: "down", reasons: ["too_long"] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/app/chat/turns/t%201/feedback");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>)["x-knowvia-app"]).toBe("1");
    expect(JSON.parse(init.body as string)).toEqual({ value: "down", reasons: ["too_long"] });
  });
  it("posts an NPS score or a dismissal", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await sendNps({ score: 7 });
    await sendNps({ dismissed: true });
    expect(f.mock.calls.map((c) => ((c as unknown as [string, RequestInit])[1].body))).toEqual(['{"score":7}', '{"dismissed":true}']);
  });
  it("remembers CHAT_FEEDBACK_DISABLED from either route, and not a plain failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "BACKEND_UNREACHABLE", retryable: true }), { status: 502 })));
    await expect(sendNps({ score: 1 })).rejects.toMatchObject({ code: "BACKEND_UNREACHABLE" });
    expect(isFeedbackOff()).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "CHAT_FEEDBACK_DISABLED", retryable: false }), { status: 503 })));
    await expect(sendAnswerFeedback("t1", { value: "up" })).rejects.toMatchObject({ code: "CHAT_FEEDBACK_DISABLED" });
    expect(isFeedbackOff()).toBe(true);
  });
});
