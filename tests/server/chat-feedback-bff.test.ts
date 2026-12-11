import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

// BFF for chat answer feedback and the one-time NPS prompt. Backend shapes: CoverSaath src/contracts/chat.js
// (CHAT_FEEDBACK_VALUES, CHAT_FEEDBACK_REASONS, REASONS_MAX 3) and chat-v1-routes.js (PUT /turns/{id}/feedback, POST /nps). Synthetic data only.

const SECRET = "s".repeat(40);
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => ({ host: "app.test" })[n.toLowerCase()] ?? null }),
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined), set: (n: string, v: string) => void jar.set(n, v), delete: (n: string) => void jar.delete(n) }),
}));

import * as feedback from "@/app/api/app/chat/turns/[id]/feedback/route";
import * as nps from "@/app/api/app/chat/nps/route";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let jsonReply: { status: number; body: unknown };

const req = (path: string, method: string, json?: unknown) => {
  const raw = json === undefined ? undefined : JSON.stringify(json);
  return new Request(`http://app.test${path}`, { method, headers: { host: "app.test", "x-knowvia-app": "1", ...(raw ? { "content-type": "application/json", "content-length": String(new TextEncoder().encode(raw).length) } : { "content-length": "0" }) }, body: raw });
};
const P = (id: string) => ({ params: Promise.resolve({ id }) });
const put = (id: string, json?: unknown) => feedback.PUT(req(`/api/app/chat/turns/${id}/feedback`, "PUT", json), P(id));
const post = (json?: unknown) => nps.POST(req("/api/app/chat/nps", "POST", json));

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  calls = [];
  jsonReply = { status: 200, body: { secret_backend_field: "x" } };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push({ url: u.pathname + u.search, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    return new Response(JSON.stringify(jsonReply.body), { status: jsonReply.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("chat feedback", () => {
  it("forwards a thumbs-up as a PUT with the exact body and answers {ok:true} only", async () => {
    const res = await put("turn-1", { value: "up" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PUT", url: "/api/v1/chat/turns/turn-1/feedback", body: { value: "up" } });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("forwards a thumbs-down with up to 3 closed reasons", async () => {
    const body = { value: "down", reasons: ["wrong_answer", "not_clear", "too_long"] };
    expect((await put("turn-1", body)).status).toBe(200);
    expect(calls[0]?.body).toEqual(body);
  });
  it("refuses 4 reasons, an unknown reason, a free-text key and a bad value", async () => {
    expect((await put("turn-1", { value: "down", reasons: ["wrong_answer", "not_clear", "did_not_answer", "wrong_source"] })).status).toBe(400);
    expect((await put("turn-1", { value: "down", reasons: ["rude"] })).status).toBe(400);
    expect((await put("turn-1", { value: "down", text: "free words" })).status).toBe(400);
    expect((await put("turn-1", { value: "sideways" })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("refuses a bad turn id and a body over 512 bytes", async () => {
    const bad = await put("../x", { value: "up" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("INVALID_INPUT");
    expect((await put("turn-1", { value: "up", reasons: [], pad: "x".repeat(600) })).status).toBeGreaterThanOrEqual(400);
    expect(calls).toHaveLength(0);
  });
  it("passes a backend 404 through the same coded error as the other cover routes", async () => {
    jsonReply = { status: 404, body: { error: { code: "NOT_FOUND", message: "backend words" } } };
    const res = await put("turn-1", { value: "up" });
    expect(res.status).toBe(404);
    const t = await res.text();
    expect(t).not.toContain("backend words");
    expect(JSON.parse(t).code).toBeTruthy();
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await put("turn-1", { value: "up" })).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});

describe("chat nps", () => {
  it("forwards a score", async () => {
    const res = await post({ score: 7 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/chat/nps", body: { score: 7 } });
  });
  it("forwards a dismissal", async () => {
    expect((await post({ dismissed: true })).status).toBe(200);
    expect(calls[0]?.body).toEqual({ dismissed: true });
  });
  it("refuses a score out of range, a fraction, both keys, dismissed:false and extra keys", async () => {
    expect((await post({ score: 11 })).status).toBe(400);
    expect((await post({ score: -1 })).status).toBe(400);
    expect((await post({ score: 5.5 })).status).toBe(400);
    expect((await post({ score: 5, dismissed: true })).status).toBe(400);
    expect((await post({ dismissed: false })).status).toBe(400);
    expect((await post({ score: 5, comment: "hi" })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("passes a backend 404 through as a coded error", async () => {
    jsonReply = { status: 404, body: { error: { code: "NOT_FOUND", message: "backend words" } } };
    const res = await post({ score: 3 });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("backend words");
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await post({ score: 3 })).status).toBe(401);
  });
});
