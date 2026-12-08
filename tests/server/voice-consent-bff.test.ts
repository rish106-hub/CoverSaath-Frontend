import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

// V2 and V6: the voice consent BFF route (GET, POST, DELETE) and the notice version in the backend grant body.
// Backend is a recording fetch stub; nothing here is real personal data.

const SECRET = "s".repeat(40);
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => ({ host: "localhost:3200" })[n.toLowerCase()] ?? null }),
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
  }),
}));

import * as voiceConsent from "@/app/api/app/voice/consent/route";
import { findVoiceGrant } from "@/server/backend/voice-consent";
import { FALLBACK_NOTICE_VERSION, VOICE_NOTICE_VERSION } from "@/agent/voice-gnani";

const H = "h1";
type Call = { path: string; method: string; headers: Record<string, string>; body: any };
let calls: Call[];
let consents: unknown[];

const grant = (id: string, recipient: string, status = "active", purpose = "voice_intake") => ({ id, purpose, status, grantedAt: "2026-12-01T00:00:00Z", scopes: [{ resourceType: "household", resourceId: null, action: "share", dataCategory: "voice_audio", recipient }] });
const REQUEST_ID = "6f1c1c8e-2f0b-4a53-9a55-0d1c1f7f4d11";
const req = (method: string, body?: unknown) =>
  new Request("http://localhost:3200/api/app/voice/consent", {
    method,
    headers: { host: "localhost:3200", "x-knowvia-app": "1", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const signIn = (extra: Record<string, unknown> = {}) => jar.set("kv_session", seal({ t: "tok-secret", h: H, m: "m1", a: "adult1", exp: Date.now() + 60_000, ...extra }, SECRET));
const writes = () => calls.filter((c) => c.method !== "GET");

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  process.env.NEXT_PUBLIC_ADAPTERS = "mock"; // lets the demo session be read so the demo refusals are exercised
  jar.clear();
  calls = [];
  consents = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ path: u.pathname, method, headers, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    if (method === "GET" && u.pathname === `/api/v1/households/${H}/consents`) return new Response(JSON.stringify({ householdId: H, consents, truncated: false }), { status: 200 });
    if (method === "POST" && u.pathname === "/api/v1/consents") return new Response(JSON.stringify({ id: "g-new" }), { status: 201 });
    if (method === "POST" && /\/consents\/[^/]+\/revoke$/.test(u.pathname)) return new Response(JSON.stringify({ status: "revoked" }), { status: 200 });
    return new Response(JSON.stringify({ error: { code: "NOT_FOUND" } }), { status: 404 });
  });
  signIn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("V2 voice consent route", () => {
  it("GET mirrors the two backend grants with one backend call", async () => {
    consents = [grant("g1", "gnani"), grant("g2", "browser_speech", "revoked"), grant("g3", "gnani", "active", "analytics")];
    const res = await voiceConsent.GET();
    expect(await res.json()).toEqual({ ok: true, gnani: true, browser: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "GET", path: `/api/v1/households/${H}/consents` });
    consents = [grant("g1", "gnani"), grant("g2", "browser_speech")];
    expect(await (await voiceConsent.GET()).json()).toEqual({ ok: true, gnani: true, browser: true });
  });
  it("findVoiceGrant counts only household share grants for the recipient", () => {
    const base = grant("g1", "gnani");
    const withScope = (over: Record<string, unknown>) => [{ ...base, scopes: [{ ...base.scopes[0], ...over }] }] as never;
    expect(findVoiceGrant([base] as never, "gnani")).toBeTruthy();
    expect(findVoiceGrant(withScope({ resourceType: "case" }), "gnani")).toBeUndefined();
    expect(findVoiceGrant(withScope({ action: "read" }), "gnani")).toBeUndefined();
    expect(findVoiceGrant(withScope({ dataCategory: "policy_document" }), "gnani")).toBeUndefined();
  });
  it("POST gnani and POST browser each make one backend grant with the P7 scope", async () => {
    for (const [kind, recipient] of [["gnani", "gnani"], ["browser", "browser_speech"]] as const) {
      calls = [];
      const res = await voiceConsent.POST(req("POST", { kind, requestId: REQUEST_ID }));
      expect(res.status).toBe(200);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ method: "POST", path: "/api/v1/consents" });
      expect(calls[0]!.headers["idempotency-key"]).toBe(`voice-${recipient}-${REQUEST_ID}`);
      expect(calls[0]!.body).toMatchObject({ householdId: H, subjectAdultId: "adult1", purpose: "voice_intake", evidenceMethod: "typed" });
      expect(calls[0]!.body.scopes).toEqual([{ resourceType: "household", resourceId: null, action: "share", dataCategory: "voice_audio", recipient }]);
    }
  });
  it("DELETE revokes only the active grants of that kind, one revoke call each", async () => {
    consents = [grant("g-gn1", "gnani"), grant("g-gn2", "gnani"), grant("g-gn-old", "gnani", "revoked"), grant("g-br", "browser_speech")];
    const res = await voiceConsent.DELETE(req("DELETE", { kind: "gnani" }));
    expect(res.status).toBe(200);
    expect(writes().map((c) => c.path)).toEqual(["/api/v1/consents/g-gn1/revoke", "/api/v1/consents/g-gn2/revoke"]);
    calls = [];
    await voiceConsent.DELETE(req("DELETE", { kind: "browser" }));
    expect(writes().map((c) => c.path)).toEqual(["/api/v1/consents/g-br/revoke"]);
  });
  it("DELETE with nothing to revoke succeeds and makes no write", async () => {
    expect((await voiceConsent.DELETE(req("DELETE", { kind: "gnani" }))).status).toBe(200);
    expect(writes()).toHaveLength(0);
  });
  it("demo session: GET says not allowed with no backend call; POST and DELETE answer 403 DEMO_READ_ONLY", async () => {
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    expect(await (await voiceConsent.GET()).json()).toEqual({ ok: true, gnani: false, browser: false });
    const post = await voiceConsent.POST(req("POST", { kind: "gnani", requestId: REQUEST_ID }));
    expect(post.status).toBe(403);
    expect((await post.json()).code).toBe("DEMO_READ_ONLY");
    expect((await voiceConsent.DELETE(req("DELETE", { kind: "gnani" }))).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("refuses a missing session, a bad body, extra keys and a foreign origin without a write", async () => {
    jar.delete("kv_session");
    expect((await voiceConsent.GET()).status).toBe(401);
    expect((await voiceConsent.POST(req("POST", { kind: "gnani", requestId: REQUEST_ID }))).status).toBe(401);
    signIn();
    for (const bad of [{}, { kind: "google", requestId: REQUEST_ID }, { kind: "gnani", requestId: "nope" }, { kind: "gnani", requestId: REQUEST_ID, extra: 1 }]) {
      expect((await voiceConsent.POST(req("POST", bad))).status).toBe(400);
    }
    expect((await voiceConsent.DELETE(req("DELETE", { kind: "all" }))).status).toBe(400);
    const foreign = new Request("http://localhost:3200/api/app/voice/consent", { method: "POST", headers: { host: "localhost:3200", origin: "http://evil.test", "x-knowvia-app": "1", "content-type": "application/json" }, body: JSON.stringify({ kind: "gnani", requestId: REQUEST_ID }) });
    expect((await voiceConsent.POST(foreign)).status).toBeGreaterThanOrEqual(400);
    expect(writes()).toHaveLength(0);
  });
  it("findVoiceGrant matches active voice_intake grants by recipient only", () => {
    const list = [grant("a", "gnani", "revoked"), grant("b", "browser_speech", "active", "analytics"), grant("c", "browser_speech")] as Parameters<typeof findVoiceGrant>[0];
    expect(findVoiceGrant(list, "gnani")).toBeUndefined();
    expect(findVoiceGrant(list, "browser_speech")?.id).toBe("c");
  });
});

describe("V6 notice version in the backend grant body", () => {
  it("gnani grant carries the voice-intake notice version, browser grant the browser one", async () => {
    await voiceConsent.POST(req("POST", { kind: "gnani", requestId: REQUEST_ID }));
    await voiceConsent.POST(req("POST", { kind: "browser", requestId: REQUEST_ID }));
    const [gnani, browser] = writes();
    expect(gnani!.body.noticeVersion).toBe(VOICE_NOTICE_VERSION);
    expect(browser!.body.noticeVersion).toBe(FALLBACK_NOTICE_VERSION);
    expect(VOICE_NOTICE_VERSION).toBe("voice-intake-notice/v1-draft");
    expect(FALLBACK_NOTICE_VERSION).toBe("voice-browser-notice/v1-draft");
    expect(gnani!.body.evidenceMethod).toBe("typed");
  });
});
