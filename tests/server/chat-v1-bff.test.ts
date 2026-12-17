import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

const SECRET = "s".repeat(40);
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => ({ host: "app.test" })[n.toLowerCase()] ?? null }),
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined), set: (n: string, v: string) => void jar.set(n, v), delete: (n: string) => void jar.delete(n) }),
}));

import * as threads from "@/app/api/app/chat/threads/route";
import { TURN_IDLE_MS } from "@/adapters/chat-timing";
import { storedTurnsIn } from "@/adapters/chat-contract";
import storedFixture from "../fixtures/chat-stored-turns.json";
import * as turns from "@/app/api/app/chat/threads/[id]/turns/route";
import * as consent from "@/app/api/app/chat/consent/route";
import { CHAT_RECIPIENTS } from "@/server/backend/documents";
import * as hospitals from "@/app/api/app/covers/holdings/[id]/hospitals/route";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let sse: string[] | null;
let jsonReply: { status: number; body: unknown };
// Reply to the household consents list (GET .../consents); every other call uses jsonReply.
let listReply: { status: number; body: unknown };
const FAKE_UIN = "SYNTH00001V010101";

const frame = (e: string, d: unknown) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
const ANSWER = { turn_id: "t1", status: "evidence_found", intent: "waiting_period", answer: "Thirty days.", answer_source: "deterministic", model_status: "x", audio_retained: false, created_at: "now",
  facts_used: [{ fact_id: "f1", fact_key: "initial_waiting_days", label: "Initial waiting", status: "reviewed_reference", source_tier: "ida_wording", value_text: "30 days", holding_id: "h-1", check_with_insurer: true, uin: "leak" }],
  computed: null, open_conflicts: [{ conflict_id: "c1", fact_key: "room_rent_limit", holding_id: "h-1" }] };

const req = (path: string, method: string, o: { json?: unknown; marker?: boolean } = {}) => {
  const raw = o.json === undefined ? undefined : JSON.stringify(o.json);
  return new Request(`http://app.test${path}`, { method, headers: { host: "app.test", ...(o.marker === false ? {} : { "x-knowvia-app": "1" }), ...(raw ? { "content-type": "application/json", "content-length": String(new TextEncoder().encode(raw).length) } : { "content-length": "0" }) }, body: raw });
};
const chatGrant = (id: string, recipients: string[]) => ({ id, purpose: "coverage_reconstruction", status: "active", scopes: recipients.map((recipient) => ({ resourceType: "household", resourceId: null, action: "derive", dataCategory: "insurance_question", recipient })) });
const P = (id: string) => ({ params: Promise.resolve({ id }) });
const streamOf = (chunks: string[]) => new ReadableStream<Uint8Array>({ start(c) { for (const k of chunks) c.enqueue(new TextEncoder().encode(k)); c.close(); } });

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  calls = [];
  sse = null;
  jsonReply = { status: 200, body: {} };
  listReply = { status: 200, body: { consents: [] } };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push({ url: u.pathname + u.search, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    if (sse && u.pathname.endsWith("/turns")) return new Response(streamOf(sse), { status: 200, headers: { "content-type": "text/event-stream" } });
    if ((init.method ?? "GET") === "GET" && u.pathname.endsWith("/consents")) return new Response(JSON.stringify(listReply.body), { status: listReply.status });
    return new Response(JSON.stringify(jsonReply.body), { status: jsonReply.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("chat threads", () => {
  it("opens a thread with the household from the session, never from the page", async () => {
    jsonReply = { status: 201, body: { thread: { id: "th-1", household_id: "h1", holding_id: "hold-1", created_at: "now" } } };
    const res = await threads.POST(req("/api/app/chat/threads", "POST", { json: { holdingId: "hold-1" } }));
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual({ id: "th-1", holdingId: "hold-1" });
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/chat/threads", body: { household_id: "h1", holding_id: "hold-1" } });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("refuses a page-supplied household and a bad holding id", async () => {
    expect((await threads.POST(req("/x", "POST", { json: { householdId: "other" } }))).status).toBe(400);
    expect((await threads.POST(req("/x", "POST", { json: { holdingId: "../x" } }))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("needs a session and the app marker", async () => {
    expect((await threads.POST(req("/x", "POST", { json: {}, marker: false }))).status).toBe(403);
    jar.delete("kv_session");
    expect((await threads.POST(req("/x", "POST", { json: {} }))).status).toBe(401);
  });
  it("codes MEMORY_DISABLED without leaking the backend message", async () => {
    jsonReply = { status: 503, body: { error: { code: "MEMORY_DISABLED", message: "backend words" } } };
    const res = await threads.POST(req("/x", "POST", { json: {} }));
    expect(res.status).toBe(503);
    const t = await res.text();
    expect(JSON.parse(t).code).toBe("MEMORY_DISABLED");
    expect(t).not.toContain("backend words");
  });
});

describe("chat go-ahead", () => {
  it("grants one household grant naming every chat provider and the embedding service, with a replay-safe key, and remembers it", async () => {
    jsonReply = { status: 201, body: { id: "grant-chat-1" } };
    const res = await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).consent).toBe(true);
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/consents", body: { householdId: "h1", subjectAdultId: "adult1", purpose: "coverage_reconstruction" } });
    expect(calls[0]?.headers["idempotency-key"]).toBe("chat-req-12345678");
    const scopes = (calls[0]?.body as { scopes: { recipient: string; resourceType: string; action: string; dataCategory: string }[] }).scopes;
    expect(scopes.map((s) => s.recipient)).toEqual(["gemini", "anthropic", "openai", "voyage"]);
    expect(scopes.map((s) => s.recipient)).toEqual([...CHAT_RECIPIENTS]);
    for (const s of scopes) expect(s).toMatchObject({ resourceType: "household", action: "derive", dataCategory: "insurance_question" });
    const cookie = jar.get("kv_docs");
    expect(cookie).toBeTruthy();
    listReply = { status: 200, body: { consents: [chatGrant("grant-chat-1", [...CHAT_RECIPIENTS])] } };
    const status = await consent.GET(req("/x", "GET"));
    expect((await status.json()).consent).toBe(true);
  });
  it("names the backend chat providers it may use, in backend order, plus the embedding service", async () => {
    // Fixture copy of backend CHAT_PROVIDERS, model-routing/index.js:19. deepseek and kimi are routed by the backend but never named in the grant.
    const CHAT_PROVIDERS = ["gemini", "anthropic", "openai", "deepseek", "kimi"];
    const allowed = ["gemini", "anthropic", "openai"];
    expect([...CHAT_RECIPIENTS]).toEqual([...allowed.filter((p) => CHAT_PROVIDERS.includes(p)), "voyage"]);
    expect([...CHAT_RECIPIENTS]).toEqual([...CHAT_PROVIDERS.filter((p) => allowed.includes(p)), "voyage"]);
    for (const r of CHAT_RECIPIENTS.filter((x) => x !== "voyage")) expect(CHAT_PROVIDERS).toContain(r);
    jsonReply = { status: 201, body: { id: "grant-chat-1" } };
    await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    expect((calls[0]?.body as { scopes: { recipient: string }[] }).scopes.map((s) => s.recipient)).toEqual([...CHAT_RECIPIENTS]);
  });
  it("reads an older gemini + voyage grant as not consented, even when the cookie knows it", async () => {
    jsonReply = { status: 201, body: { id: "grant-chat-1" } };
    await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    listReply = { status: 200, body: { consents: [chatGrant("grant-chat-1", ["gemini", "voyage"])] } };
    expect((await (await consent.GET(req("/x", "GET"))).json()).consent).toBe(false);
  });
  it("reads a grant covering all four recipients as consented", async () => {
    listReply = { status: 200, body: { consents: [chatGrant("grant-chat-2", [...CHAT_RECIPIENTS])] } };
    expect((await (await consent.GET(req("/x", "GET"))).json()).consent).toBe(true);
  });
  it("reads a failed consents lookup as not consented, even when the cookie knows a grant", async () => {
    jsonReply = { status: 201, body: { id: "grant-chat-1" } };
    await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    listReply = { status: 500, body: { error: { code: "INTERNAL", message: "backend words" } } };
    const res = await consent.GET(req("/x", "GET"));
    expect(res.status).toBe(200);
    expect((await res.json()).consent).toBe(false);
  });
  it("reads a grant whose scopes are not household-level as not consented", async () => {
    const odd = chatGrant("grant-odd", [...CHAT_RECIPIENTS]);
    odd.scopes = odd.scopes.map((sc) => ({ ...sc, resourceType: "document" }));
    listReply = { status: 200, body: { consents: [odd] } };
    expect((await (await consent.GET(req("/x", "GET"))).json()).consent).toBe(false);
  });
  describe("every chat grant", () => {
    const revokes = () => calls.filter((c) => c.method === "POST" && c.url.endsWith("/revoke")).map((c) => c.url.split("/")[4]);
    const withRoutes = (list: unknown, fail: string[] = []) => vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const u = new URL(url);
      calls.push({ url: u.pathname + u.search, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
      if (u.pathname.endsWith("/revoke")) return new Response(JSON.stringify(fail.some((f) => u.pathname.includes(f)) ? { error: { code: "INTERNAL", message: "x" } } : {}), { status: fail.some((f) => u.pathname.includes(f)) ? 500 : 200 });
      if (init.method === "POST") return new Response(JSON.stringify({ id: "grant-new" }), { status: 201 });
      return new Response(JSON.stringify(list), { status: 200 });
    });
    const old = chatGrant("grant-old", ["gemini", "voyage"]);
    it("(a) withdraw revokes the old narrow grant and the new one", async () => {
      withRoutes({ consents: [chatGrant("grant-new", [...CHAT_RECIPIENTS]), old] });
      const res = await consent.DELETE(req("/x", "DELETE"));
      expect((await res.json()).consent).toBe(false);
      expect(revokes().sort()).toEqual(["grant-new", "grant-old"]);
    });
    it("(b) withdraw on a device with no cookie still revokes the old grant", async () => {
      expect(jar.has("kv_docs")).toBe(false);
      withRoutes({ consents: [old] });
      expect((await (await consent.DELETE(req("/x", "DELETE"))).json()).consent).toBe(false);
      expect(revokes()).toEqual(["grant-old"]);
    });
    it("(c) a new grant revokes the older narrow grant it replaces, and only that", async () => {
      withRoutes({ consents: [chatGrant("grant-new", [...CHAT_RECIPIENTS]), old, { ...chatGrant("grant-gone", ["gemini"]), status: "revoked" }] });
      const res = await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" } }));
      expect(res.status).toBe(200);
      expect(revokes()).toEqual(["grant-old"]);
    });
    it("(d) a failed revoke of one grant is an error, never reported as withdrawn, and the others are still tried", async () => {
      withRoutes({ consents: [chatGrant("grant-new", [...CHAT_RECIPIENTS]), old] }, ["grant-old"]);
      const res = await consent.DELETE(req("/x", "DELETE"));
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect((await res.json()).consent).not.toBe(false);
      expect(revokes().sort()).toEqual(["grant-new", "grant-old"]);
    });
    it("(d2) a failed consents lookup on withdraw is an error, not withdrawn", async () => {
      listReply = { status: 500, body: { error: { code: "INTERNAL", message: "x" } } };
      const res = await consent.DELETE(req("/x", "DELETE"));
      expect(res.status).toBeGreaterThanOrEqual(500);
    });
  });
  it("withdraws it: revokes the grant and the next status is false", async () => {
    jsonReply = { status: 201, body: { id: "grant-chat-1" } };
    await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    calls.length = 0;
    jsonReply = { status: 200, body: {} };
    const res = await consent.DELETE(req("/x", "DELETE"));
    expect((await res.json()).consent).toBe(false);
    expect(calls.find((c) => c.url.endsWith("/revoke"))).toMatchObject({ method: "POST", url: "/api/v1/consents/grant-chat-1/revoke" });
    listReply = { status: 200, body: { consents: [] } };
    expect((await (await consent.GET(req("/x", "GET"))).json()).consent).toBe(false);
  });
  it("refuses a bad body, a missing marker and a missing session before any backend call", async () => {
    expect((await consent.POST(req("/x", "POST", { json: { accept: false, requestId: "req-12345678" } }))).status).toBe(400);
    expect((await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "x" } }))).status).toBe(400);
    expect((await consent.POST(req("/x", "POST", { json: { accept: true, requestId: "req-12345678" }, marker: false }))).status).toBe(403);
    jar.delete("kv_session");
    jar.delete("__Host-kv_session"); // a request that read the session re-sealed it under the secure name
    expect((await consent.GET(req("/x", "GET"))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("turns a turn refused for missing go-ahead into the coded CONSENT_REQUIRED", async () => {
    jsonReply = { status: 403, body: { error: { code: "CONSENT_REQUIRED", message: "backend words" } } };
    const res = await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-1"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("CONSENT_REQUIRED");
  });
});

describe("additive backend fields", () => {
  it("passes model_status on the answer, and still drops other unknown keys", async () => {
    sse = [frame("meta", { thread_id: "th-1", intent: "x", retrieval_mode: "keyword" }), frame("answer", { ...ANSWER, model_status: "numbers_unverified", truncated: true, extra: "no" }), frame("done", {})];
    const text = await (await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-1"))).text();
    expect(text).toContain('"modelStatus":"numbers_unverified"');
    expect(text).not.toContain("truncated");
    expect(text).not.toContain("extra");
  });
});

describe("chat turns (SSE pass-through)", () => {
  it("streams allow-listed camelCase events, even when a frame is split across chunks, and drops unknown keys", async () => {
    const all = frame("meta", { thread_id: "th-1", intent: "waiting_period", retrieval_mode: "facts_only", facts_available: 3, open_conflicts: 1, secret: "x" }) + frame("delta", { text: "Thirty " }) + frame("answer", ANSWER) + frame("done", {});
    sse = [all.slice(0, 40), all.slice(40, 200), all.slice(200)];
    const res = await turns.POST(req("/x", "POST", { json: { message: " Waiting? ", inputKind: "voice" } }), P("th-1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await res.text();
    expect(text.indexOf("event: meta")).toBeLessThan(text.indexOf("event: delta"));
    expect(text.indexOf("event: delta")).toBeLessThan(text.indexOf("event: answer"));
    expect(text.trimEnd().endsWith("event: done\ndata: {}")).toBe(true);
    expect(text).toContain('"turnId":"t1"');
    expect(text).toContain('"checkWithInsurer":true');
    expect(text).not.toMatch(/leak|secret|model_status|audio_retained|holding_id|"uin"/);
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/chat/threads/th-1/turns", body: { message: "Waiting?", input_kind: "voice" } });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("ends with one coded error event when an event carries a UIN", async () => {
    sse = [frame("meta", { thread_id: "th-1", intent: "x", retrieval_mode: "keyword" }), frame("answer", { ...ANSWER, answer: `Plan ${FAKE_UIN}` }), frame("done", {})];
    const text = await (await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-1"))).text();
    expect(text).not.toContain(FAKE_UIN);
    expect(text).toContain('event: error\ndata: {"code":"CHAT_STREAM_FAILED"}');
    expect(text).not.toContain("event: done");
  });
  it("ends with a coded error when the backend closes without done", async () => {
    sse = [frame("meta", { thread_id: "th-1", intent: "x", retrieval_mode: "keyword" })];
    expect(await (await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-1"))).text()).toContain("CHAT_STREAM_FAILED");
  });
  it("passes a backend error event through as a code only", async () => {
    sse = [frame("meta", { thread_id: "th-1", intent: "x", retrieval_mode: "keyword" }), frame("error", { code: "CHAT_MODEL_FAILED", detail: "no" })];
    const text = await (await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-1"))).text();
    expect(text).toContain('event: error\ndata: {"code":"CHAT_MODEL_FAILED"}');
    expect(text).not.toContain("detail");
  });
  it("maps failures before the stream opens to coded JSON errors", async () => {
    jsonReply = { status: 404, body: { error: { code: "CHAT_THREAD_NOT_FOUND", message: "m" } } };
    const res = await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-9"));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("NOT_FOUND");
    jsonReply = { status: 503, body: { error: { code: "MEMORY_DISABLED" } } };
    expect((await (await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("th-1"))).json()).code).toBe("MEMORY_DISABLED");
  });
  it("validates the body before any backend call: size, kind, audio ids, unknown keys, thread id, content type", async () => {
    for (const json of [{ message: "" }, { message: "x".repeat(1001) }, { message: "hi", inputKind: "audio" }, { message: "hi", audioDocumentId: "d1" }, { message: "hi", householdId: "h2" }]) {
      expect((await turns.POST(req("/x", "POST", { json }), P("th-1"))).status, JSON.stringify(json).slice(0, 40)).toBe(400);
    }
    expect((await turns.POST(req("/x", "POST", { json: { message: "hi" } }), P("../x"))).status).toBe(400);
    expect((await turns.POST(new Request("http://app.test/x", { method: "POST", headers: { host: "app.test", "x-knowvia-app": "1", "content-type": "text/plain", "content-length": "2" }, body: "hi" }), P("th-1"))).status).toBe(415);
    expect(calls).toHaveLength(0);
  });
  it("maps a procedure block to the backend names", async () => {
    sse = [frame("done", {})];
    await turns.POST(req("/x", "POST", { json: { message: "knee", procedure: { plannedDate: "2027-01-15", estimatedCostInr: 300000, roomRentPerDayInr: 6000, stayDays: 4 } } }), P("th-1"));
    expect((calls[0]?.body as { procedure: unknown }).procedure).toEqual({ planned_date: "2027-01-15", estimated_cost_inr: 300000, room_rent_per_day_inr: 6000, stay_days: 4 });
  });
  it("is a Node runtime route", () => {
    expect(turns.runtime).toBe("nodejs");
  });
});

describe("hospitals", () => {
  it("returns the agreed shape and keeps only contract fields", async () => {
    jsonReply = { status: 200, body: { hospitals: [{ id: "h1", name: "Example City Hospital", address: "1 Road", city: "Mumbai", pincode: "400053", cashless: true, tpa_code: "x" }] } };
    const res = await hospitals.GET(req("/api/app/covers/holdings/hold-1/hospitals?pincode=400053", "GET"), P("hold-1"));
    expect(res.status).toBe(200);
    expect((await res.json()).data.hospitals).toEqual([{ id: "h1", name: "Example City Hospital", address: "1 Road", city: "Mumbai", pincode: "400053", cashless: true }]);
    expect(calls[0]).toMatchObject({ method: "GET", url: "/api/v1/holdings/hold-1/hospitals?pincode=400053" });
  });
  it("refuses a bad pincode and a UIN in the body", async () => {
    expect((await hospitals.GET(req("/x?pincode=12", "GET"), P("hold-1"))).status).toBe(400);
    expect((await hospitals.GET(req("/x", "GET"), P("hold-1"))).status).toBe(400);
    jsonReply = { status: 200, body: { hospitals: [{ id: "h1", name: `Plan ${FAKE_UIN}`, cashless: true }] } };
    expect((await hospitals.GET(req("/x?pincode=400053", "GET"), P("hold-1"))).status).toBe(502);
  });
  it("answers 503 HOLDINGS_DISABLED while the flag is off, and the same 404 for a foreign holding", async () => {
    jsonReply = { status: 503, body: { error: { code: "HOLDINGS_DISABLED" } } };
    const off = await hospitals.GET(req("/x?pincode=400053", "GET"), P("hold-1"));
    expect([off.status, (await off.json()).code]).toEqual([503, "HOLDINGS_DISABLED"]);
    jsonReply = { status: 404, body: { error: { code: "HOLDING_NOT_FOUND" } } };
    const res = await hospitals.GET(req("/x?pincode=400053", "GET"), P("hold-1"));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("NOT_FOUND");
  });
});

describe("a stalled backend stream", () => {
  it("ends with one coded BACKEND_TIMEOUT error instead of hanging", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
        // Sends the meta event, then goes quiet until the request is aborted.
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(frame("meta", { thread_id: "th-1", intent: "x", retrieval_mode: "keyword", facts_available: 0, open_conflicts: 0 })));
            init.signal?.addEventListener("abort", () => { try { c.error(new Error("aborted")); } catch { /* already closed */ } });
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      });
      const res = await turns.POST(req("/x", "POST", { json: { message: "What is the room rent limit?" } }), { params: Promise.resolve({ id: "th-1" }) });
      const reading = res.text();
      await vi.advanceTimersByTimeAsync(TURN_IDLE_MS + 1_000);
      const text = await reading;
      expect(text).toContain("event: meta");
      expect(text).toContain('event: error\ndata: {"code":"BACKEND_TIMEOUT"}');
      expect(text).not.toContain("event: done");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the backend's per-turn deadline", () => {
  it("passes heartbeats on and forwards the one CHAT_TURN_TIMEOUT error", async () => {
    const enc = (t: string) => new TextEncoder().encode(t);
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc(": heartbeat\n\n"));
        c.enqueue(enc(frame("meta", { thread_id: "th-1", intent: "x", retrieval_mode: "keyword", facts_available: 0, open_conflicts: 0 })));
        c.enqueue(enc(": heartbeat\n\n"));
        c.enqueue(enc(frame("error", { code: "CHAT_TURN_TIMEOUT" })));
        c.close();
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const res = await turns.POST(req("/x", "POST", { json: { message: "What is the room rent limit?" } }), { params: Promise.resolve({ id: "th-1" }) });
    const text = await res.text();
    expect(text.startsWith(": heartbeat\n\n")).toBe(true);
    expect(text).toContain('event: error\ndata: {"code":"CHAT_TURN_TIMEOUT"}');
    expect(text).not.toContain("event: done");
  });
  it("keeps the route's maxDuration at 30 s or more", async () => {
    expect(turns.maxDuration).toBeGreaterThanOrEqual(30);
  });
});

describe("stored turns read", () => {
  const get = (after = "start", o: { marker?: boolean } = {}) => turns.GET(req(`/api/app/chat/threads/th-1/turns?after=${after}`, "GET", o), P("th-1"));
  it("proxies the backend answer as camelCase that passes the schema", async () => {
    jsonReply = storedFixture.answered;
    const res = await get("t0");
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(storedTurnsIn.safeParse(data).success).toBe(true);
    expect(data.state).toBe("answered");
    expect(data.turns[0]).toMatchObject({ turnId: "<turnId>", recovered: true, intent: "waiting_period" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "GET", url: "/api/v1/chat/threads/th-1/turns?after=t0" });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("passes a pending state through", async () => {
    jsonReply = storedFixture.pending;
    const res = await get();
    expect((await res.json()).data).toEqual({ state: "pending", turns: [] });
  });
  it("maps a backend thread-not-found to a coded 404", async () => {
    jsonReply = { status: 404, body: { error: { code: "CHAT_THREAD_NOT_FOUND" } } };
    const res = await get();
    expect(res.status).toBe(404);
  });
  it("refuses a bad after value without calling the backend", async () => {
    const res = await get("a%20b");
    expect(res.status).toBe(400);
    expect((await turns.GET(req("/api/app/chat/threads/th-1/turns", "GET"), P("th-1"))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await get()).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("refuses a turn that holds a UIN-shaped string and more than five turns", async () => {
    const turn = storedFixture.answered.body.turns[0];
    jsonReply = { status: 200, body: { state: "answered", turns: [{ ...turn, answer: `Plan ${FAKE_UIN} applies.` }] } };
    expect((await get()).status).toBe(502);
    jsonReply = { status: 200, body: { state: "answered", turns: Array.from({ length: 6 }, () => turn) } };
    expect((await get()).status).toBe(502);
  });
});

describe("the idle cut log", () => {
  const META = { thread_id: "th-1", intent: "x", retrieval_mode: "keyword", facts_available: 0, open_conflicts: 0 };
  it("warns once with only counters after a stall, never the message", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => new Response(new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(": heartbeat\n\n"));
          c.enqueue(new TextEncoder().encode(frame("meta", META)));
          init.signal?.addEventListener("abort", () => { try { c.error(new Error("aborted")); } catch { /* already closed */ } });
        },
      }), { status: 200, headers: { "content-type": "text/event-stream" } }));
      const res = await turns.POST(req("/x", "POST", { json: { message: "Secret question text here?" } }), P("th-1"));
      const reading = res.text();
      await vi.advanceTimersByTimeAsync(TURN_IDLE_MS + 1_000);
      expect(await reading).toContain('event: error\ndata: {"code":"BACKEND_TIMEOUT"}');
      const cuts = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("CHAT_BFF_IDLE_CUT"));
      expect(cuts).toHaveLength(1);
      const logged = JSON.parse(cuts[0] as string);
      expect(Object.keys(logged).sort()).toEqual(["answerSeen", "bytes", "chunks", "event", "idleMs", "metaSeen", "sinceStartMs"]);
      expect(logged).toMatchObject({ event: "CHAT_BFF_IDLE_CUT", metaSeen: true, answerSeen: false, idleMs: TURN_IDLE_MS });
      expect(Number.isInteger(logged.bytes) && logged.bytes > 0).toBe(true);
      expect(Number.isInteger(logged.chunks) && logged.chunks >= 2).toBe(true);
      expect(Number.isInteger(logged.sinceStartMs)).toBe(true);
      expect(cuts[0]).not.toContain("Secret question");
      expect(cuts[0]).not.toContain("th-1");
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
  it("does not warn on a normal stream", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      sse = [frame("meta", META), frame("answer", ANSWER), frame("done", {})];
      const res = await turns.POST(req("/x", "POST", { json: { message: "What is the room rent limit?" } }), P("th-1"));
      const text = await res.text();
      expect(text).toContain("event: answer");
      expect(warn.mock.calls.filter((c) => String(c[0]).includes("CHAT_BFF_IDLE_CUT"))).toHaveLength(0);
    } finally {
      warn.mockRestore();
    }
  });
});
