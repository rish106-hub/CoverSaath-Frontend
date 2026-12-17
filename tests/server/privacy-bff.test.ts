import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal, sealValue } from "@/server/backend/session";

// Y1-Y4: the "Your data" BFF routes (export, erase, permissions list and withdraw, analytics opt-in).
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

const blob = vi.hoisted(() => ({ list: vi.fn(), del: vi.fn(), get: vi.fn() }));
vi.mock("@vercel/blob", () => ({ get: blob.get, del: blob.del, list: blob.list }));
vi.mock("@vercel/blob/client", () => ({ handleUpload: vi.fn() }));

import * as exportRoute from "@/app/api/app/my-data/export/route";
import * as eraseRoute from "@/app/api/app/my-data/erase/route";
import * as memberExport from "@/app/api/app/my-data/members/[memberId]/export/route";
import * as memberErase from "@/app/api/app/my-data/members/[memberId]/erase/route";
import * as consentsRoute from "@/app/api/app/my-data/consents/route";
import * as consentOne from "@/app/api/app/my-data/consents/[id]/route";
import * as analyticsConsent from "@/app/api/app/analytics/consent/route";
import { POST as ingest } from "@/app/api/app/ingest/route";
import { blobPrefix, forgetGrant, DOCS_COOKIE, type DocsState } from "@/server/backend/documents";
import { BACKEND_ANALYTICS_CONSENT_SCOPE } from "@/lib/analytics-allowlist";

const H = "h1";
const ANON = "a".repeat(32);
type Call = { path: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let routes: Record<string, { status: number; body: unknown }>;
const backendCalls = (method: string, prefix: string) => calls.filter((c) => c.method === method && c.path.startsWith(prefix));

const analyticsGrant = (id: string, status = "active") => ({ id, purpose: "analytics", status, grantedAt: "2026-12-01T00:00:00Z", scopes: [{ ...BACKEND_ANALYTICS_CONSENT_SCOPE }] });
const CONSENTS = {
  consents: [
    { id: "g-doc", purpose: "document_processing", status: "active", grantedAt: "2026-12-01T00:00:00Z", scopes: [{ resourceType: "case", resourceId: "c1", action: "read", dataCategory: "policy_document", recipient: "sarvam" }, { resourceType: "case", resourceId: "c1", action: "read", dataCategory: "policy_document", recipient: "sarvam" }, { resourceType: "case", resourceId: "c1", action: "read", dataCategory: "policy_document", recipient: null }] },
    { id: "g-old", purpose: "profile_intake", status: "revoked", grantedAt: "2026-11-01T00:00:00Z", scopes: [] },
    analyticsGrant("g-an1"),
    analyticsGrant("g-an2"),
    analyticsGrant("g-an-gone", "revoked"),
  ],
};

const req = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3200${path}`, {
    method,
    headers: { host: "localhost:3200", "x-knowvia-app": "1", ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const signIn = (extra: Record<string, unknown> = {}) => jar.set("kv_session", seal({ t: "tok-secret", h: H, m: "m1", a: "adult1", exp: Date.now() + 60_000, ...extra }, SECRET));
const docsState = (over: Partial<DocsState> = {}): DocsState => ({ h: H, exp: Date.now() + 60_000, d: {}, ...over });
const setDocs = (s: DocsState) => jar.set(DOCS_COOKIE, sealValue(s, SECRET));

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  process.env.NEXT_PUBLIC_ADAPTERS = "mock"; // lets the demo session be read so the demo refusals are exercised
  jar.clear();
  calls = [];
  blob.list.mockReset().mockResolvedValue({ blobs: [], hasMore: false });
  blob.del.mockReset().mockResolvedValue(undefined);
  routes = {
    [`GET /api/v1/households/${H}/export`]: { status: 200, body: { household: { id: H }, members: [] } },
    [`POST /api/v1/households/${H}/erasure`]: { status: 200, body: { status: "erased", documents: { total: 0, bytesRemoved: 0, pending: 0 } } },
    [`GET /api/v1/households/${H}/consents`]: { status: 200, body: { householdId: H, consents: CONSENTS.consents, truncated: false } },
    "POST /api/v1/consents": { status: 201, body: { id: "g-new" } },
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ path: u.pathname, method, headers, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const hit = routes[`${method} ${u.pathname}`] ?? (method === "POST" && /\/consents\/[^/]+\/revoke$/.test(u.pathname) ? { status: 200, body: { status: "revoked" } } : undefined);
    const r = hit ?? { status: 404, body: { error: { code: "NOT_FOUND" } } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
  signIn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete process.env.BLOB_READ_WRITE_TOKEN;
});

describe("Y1 export", () => {
  it("makes one backend GET with the bearer and answers an attachment, no-store", async () => {
    const res = await exportRoute.GET(req("/api/app/my-data/export"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="knowvia-data.json"');
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ household: { id: H }, members: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "GET", path: `/api/v1/households/${H}/export` });
    expect(calls[0]!.headers.authorization).toBe("Bearer tok-secret");
  });
  it("refuses the demo session without a backend call", async () => {
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    const res = await exportRoute.GET(req("/api/app/my-data/export"));
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("answers 401 without a session and a coded error when the backend fails", async () => {
    jar.delete("kv_session");
    expect((await exportRoute.GET(req("/api/app/my-data/export"))).status).toBe(401);
    signIn();
    routes[`GET /api/v1/households/${H}/export`] = { status: 403, body: { error: { code: "HOUSEHOLD_WRITE_FORBIDDEN" } } };
    const res = await exportRoute.GET(req("/api/app/my-data/export"));
    expect(res.status).toBe(403);
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(await res.json()).toEqual({ ok: false, code: "FORBIDDEN", retryable: false });
  });
});

describe("Y2 erase", () => {
  const erase = (body: unknown = { confirm: "DELETE" }) => eraseRoute.POST(req("/api/app/my-data/erase", "POST", body));
  it("sends one backend POST with the household id, then expires session, docs and analytics cookies", async () => {
    jar.set("kv_analytics", `granted.${ANON}`);
    setDocs(docsState({ g: "g-1" }));
    const res = await erase();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "erased", pending: 0 });
    expect(backendCalls("POST", `/api/v1/households/${H}/erasure`)).toHaveLength(1);
    expect(calls.find((c) => c.path.endsWith("/erasure"))!.body).toEqual({ confirm: H });
    expect(calls).toHaveLength(1);
    expect(jar.get("kv_session")).toBe("");
    expect(jar.get(DOCS_COOKIE)).toBe("");
    expect(jar.get("kv_analytics")).toBe("");
  });
  it("reports the documents still pending storage removal", async () => {
    routes[`POST /api/v1/households/${H}/erasure`] = { status: 202, body: { status: "erasure_pending_storage", documents: { total: 3, bytesRemoved: 1, pending: 2 } } };
    expect(await (await erase()).json()).toEqual({ ok: true, status: "erasure_pending_storage", pending: 2 });
  });
  it("deletes the household's blobs when the store token is set, and only then", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    blob.list.mockResolvedValueOnce({ blobs: [{ url: "https://b.test/1", pathname: "a" }, { url: "https://b.test/2", pathname: "b" }], hasMore: false });
    await erase();
    expect(blob.list).toHaveBeenCalledWith(expect.objectContaining({ prefix: blobPrefix({ t: "x", h: H, m: "m", exp: 0 }) }));
    expect(blob.del).toHaveBeenCalledWith(["https://b.test/1", "https://b.test/2"]);
    delete process.env.BLOB_READ_WRITE_TOKEN;
    blob.list.mockClear();
    blob.del.mockClear();
    signIn();
    await erase();
    expect(blob.list).not.toHaveBeenCalled();
    expect(blob.del).not.toHaveBeenCalled();
  });
  it("still erases when the blob store fails", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    blob.list.mockRejectedValue(new Error("store down"));
    const res = await erase();
    expect(res.status).toBe(200);
    expect(backendCalls("POST", `/api/v1/households/${H}/erasure`)).toHaveLength(1);
  });
  it("rejects any body other than exactly {confirm:'DELETE'} with no backend call", async () => {
    for (const body of [{}, { confirm: "delete" }, { confirm: "DELETE", extra: 1 }, { confirm: H }, "DELETE", null]) {
      const res = await erase(body);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("INVALID_INPUT");
    }
    expect(calls).toHaveLength(0);
    expect(jar.get("kv_session")).not.toBe("");
  });
  it("keeps the session and answers FORBIDDEN when the backend refuses", async () => {
    routes[`POST /api/v1/households/${H}/erasure`] = { status: 403, body: { error: { code: "ERASURE_FORBIDDEN" } } };
    const res = await erase();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, code: "FORBIDDEN", retryable: false });
    expect(jar.get("kv_session")).not.toBe("");
  });
  it("treats a 401 or 404 retry as already erased and clears session, docs and analytics cookies (#639)", async () => {
    for (const status of [401, 404] as const) {
      signIn();
      jar.set("kv_analytics", `granted.${ANON}`);
      setDocs(docsState({ g: "g-1" }));
      routes[`POST /api/v1/households/${H}/erasure`] = { status, body: { error: { code: status === 401 ? "UNAUTHENTICATED" : "NOT_FOUND" } } };
      const res = await erase();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, status: "erased", pending: 0 });
      expect(jar.get("kv_session")).toBe("");
      expect(jar.get(DOCS_COOKIE)).toBe("");
      expect(jar.get("kv_analytics")).toBe("");
    }
  });
  it("T3 keeps the blobs and the session when the backend erasure fails", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    blob.list.mockResolvedValue({ blobs: [{ url: "https://b.test/1", pathname: "a" }], hasMore: false });
    routes[`POST /api/v1/households/${H}/erasure`] = { status: 500, body: { error: { code: "INTERNAL" } } };
    const res = await erase();
    expect(res.ok).toBe(false);
    expect(blob.list).not.toHaveBeenCalled();
    expect(blob.del).not.toHaveBeenCalled();
    expect(jar.get("kv_session")).not.toBe("");
  });
  it("T4 deletes the blobs only after the backend erasure answered", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    blob.list.mockResolvedValue({ blobs: [{ url: "https://b.test/1", pathname: "a" }], hasMore: false });
    const order: string[] = [];
    const backendFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (new URL(url).pathname.endsWith("/erasure")) order.push("backend");
      return backendFetch(url, init);
    });
    blob.del.mockImplementation(async () => void order.push("blobs"));
    expect((await erase()).status).toBe(200);
    expect(order).toEqual(["backend", "blobs"]);
  });
  it("maps the other erasure codes", async () => {
    routes[`POST /api/v1/households/${H}/erasure`] = { status: 400, body: { error: { code: "ERASURE_CONFIRMATION_REQUIRED" } } };
    expect(await (await erase()).json()).toMatchObject({ code: "INVALID_INPUT" });
    routes[`POST /api/v1/households/${H}/erasure`] = { status: 409, body: { error: { code: "ERASURE_TOO_LARGE" } } };
    const res = await erase();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ERASURE_TOO_LARGE" });
  });
  it("refuses the demo session", async () => {
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    expect((await erase()).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("refuses a request without the app marker", async () => {
    const res = await eraseRoute.POST(new Request("http://localhost:3200/api/app/my-data/erase", { method: "POST", headers: { host: "localhost:3200" }, body: JSON.stringify({ confirm: "DELETE" }) }));
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});

describe("Y3 permissions", () => {
  it("lists active grants only, with plain labels and distinct recipients", async () => {
    const res = await consentsRoute.GET(req("/api/app/my-data/consents"));
    const out = await res.json();
    expect(out.consents.map((c: { id: string }) => c.id)).toEqual(["g-doc", "g-an1", "g-an2"]);
    expect(out.consents[0]).toMatchObject({ purpose: "document_processing", recipients: ["sarvam"], grantedAt: "2026-12-01T00:00:00Z" });
    expect(typeof out.consents[0].label).toBe("string");
    expect(out.consents[0].label.length).toBeGreaterThan(0);
    expect(out.consents[0].label).not.toBe("document_processing");
  });
  it("labels an unknown purpose 'Other permission'", async () => {
    routes[`GET /api/v1/households/${H}/consents`] = { status: 200, body: { consents: [{ id: "g-x", purpose: "something_new", status: "active", scopes: [] }] } };
    const out = await (await consentsRoute.GET(req("/api/app/my-data/consents"))).json();
    expect(out.consents[0].label).toBe("Other permission");
  });
  it("forgetGrant removes the id from every cache field", () => {
    const id = "g-1";
    const fields: Partial<DocsState>[] = [{ g: id }, { v: id }, { ch: id }, { x: [id, "keep"] }, { q: [id, "keep"] }, { d: { a: { s: id }, b: { m: id }, c: { cg: id }, k: { s: "keep", m: "keep", cg: "keep" } } }];
    for (const f of fields) {
      const next = forgetGrant(docsState(f), id);
      const text = JSON.stringify(next);
      expect(text).not.toContain(`"${id}"`);
    }
    const kept = forgetGrant(docsState({ x: [id, "keep"], d: { k: { s: "keep" } } }), id);
    expect(kept.x).toEqual(["keep"]);
    expect(kept.d.k).toEqual({ s: "keep" });
  });
  it("DELETE of a listed id revokes once and clears it from the sealed state", async () => {
    setDocs(docsState({ g: "g-doc", v: "g-doc", ch: "g-doc", x: ["g-doc", "other"], q: ["g-doc"], d: { a: { s: "g-doc", m: "g-doc", cg: "g-doc" } } }));
    const res = await consentOne.DELETE(req("/api/app/my-data/consents/g-doc", "DELETE"), { params: Promise.resolve({ id: "g-doc" }) });
    expect(res.status).toBe(200);
    const revokes = backendCalls("POST", "/api/v1/consents/");
    expect(revokes).toHaveLength(1);
    expect(revokes[0]!.path).toBe("/api/v1/consents/g-doc/revoke");
    const raw = jar.get(DOCS_COOKIE)!;
    const { openValue } = await import("@/server/backend/session");
    const state = openValue<DocsState>(raw, SECRET)!;
    expect(state.g).toBeUndefined();
    expect(state.v).toBeUndefined();
    expect(state.ch).toBeUndefined();
    expect(state.x).toEqual(["other"]);
    expect(state.q ?? []).not.toContain("g-doc");
    expect(state.d.a).toEqual({});
  });
  it("DELETE of an unlisted, revoked or malformed id answers 404 with no revoke", async () => {
    for (const id of ["g-unknown", "g-old", "g-an-gone", "bad id!", "x".repeat(129)]) {
      const res = await consentOne.DELETE(req(`/api/app/my-data/consents/${encodeURIComponent(id)}`, "DELETE"), { params: Promise.resolve({ id }) });
      expect(res.status).toBe(404);
    }
    expect(backendCalls("POST", "/api/v1/consents/")).toHaveLength(0);
  });
  it("DELETE of an analytics grant also expires the analytics cookie", async () => {
    jar.set("kv_analytics", `granted.${ANON}`);
    await consentOne.DELETE(req("/api/app/my-data/consents/g-an1", "DELETE"), { params: Promise.resolve({ id: "g-an1" }) });
    expect(jar.get("kv_analytics")).toBe("");
    jar.set("kv_analytics", `granted.${ANON}`);
    await consentOne.DELETE(req("/api/app/my-data/consents/g-doc", "DELETE"), { params: Promise.resolve({ id: "g-doc" }) });
    expect(jar.get("kv_analytics")).toBe(`granted.${ANON}`);
  });
});

describe("Y4 analytics opt-in", () => {
  const choose = (choice: string, extra: Record<string, unknown> = {}, cookie?: string) =>
    analyticsConsent.POST(req("/api/app/analytics/consent", "POST", { choice, ...extra }, cookie ? { cookie } : {}));
  const setCookies = (res: Response) => res.headers.getSetCookie();

  const get = (cookie?: string) => analyticsConsent.GET(req("/api/app/analytics/consent", "GET", undefined, cookie ? { cookie } : {}));
  const COOKIE = `kv_analytics=granted.${ANON}`;

  it("GET: no cookie is denied with no backend call", async () => {
    const res = await get();
    expect(await res.json()).toEqual({ ok: true, analytics: "denied" });
    expect(calls).toHaveLength(0);
  });
  it("GET: cookie and an active analytics grant is granted, and the cookie is kept", async () => {
    const res = await get(COOKIE);
    expect(await res.json()).toEqual({ ok: true, analytics: "granted" });
    expect(setCookies(res)).toHaveLength(0);
  });
  it("GET: cookie but no active analytics grant is denied and the cookie is expired", async () => {
    routes[`GET /api/v1/households/${H}/consents`] = { status: 200, body: { householdId: H, consents: [analyticsGrant("g-an-gone", "revoked")], truncated: false } };
    const res = await get(COOKIE);
    expect(await res.json()).toEqual({ ok: true, analytics: "denied" });
    expect(setCookies(res).join("\n")).toMatch(/kv_analytics=;[^\n]*Max-Age=0/i);
  });
  it("GET: a failed grant lookup is denied and the cookie is kept", async () => {
    routes[`GET /api/v1/households/${H}/consents`] = { status: 503, body: {} };
    const res = await get(COOKIE);
    expect(await res.json()).toEqual({ ok: true, analytics: "denied" });
    expect(setCookies(res)).toHaveLength(0);
  });
  it("GET: no session or a demo session is denied, the cookie is expired and there is no backend call", async () => {
    jar.delete("kv_session");
    const none = await get(COOKIE);
    expect(await none.json()).toEqual({ ok: true, analytics: "denied" });
    expect(setCookies(none).join("\n")).toMatch(/kv_analytics=;[^\n]*Max-Age=0/i);
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    const demo = await get(COOKIE);
    expect(await demo.json()).toEqual({ ok: true, analytics: "denied" });
    expect(setCookies(demo).join("\n")).toMatch(/kv_analytics=;[^\n]*Max-Age=0/i);
    expect(calls).toHaveLength(0);
  });
  it("denied with a session expires the cookie, revokes each active analytics grant once, and ingest then forwards nothing", async () => {
    vi.stubEnv("ANALYTICS_ENABLED", "1");
    vi.stubEnv("POSTHOG_PROJECT_KEY", "test-key");
    vi.stubEnv("POSTHOG_HOST", "https://eu.i.posthog.com");
    const res = await choose("denied", {}, `kv_analytics=granted.${ANON}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, analytics: "denied" });
    expect(setCookies(res).join("\n")).toMatch(/kv_analytics=;[^\n]*Max-Age=0/i);
    expect(backendCalls("POST", "/api/v1/consents/").map((c) => c.path).sort()).toEqual(["/api/v1/consents/g-an1/revoke", "/api/v1/consents/g-an2/revoke"]);
    calls = [];
    const forwarded = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", forwarded);
    // The browser drops the expired cookie, so the next event arrives without it.
    const after = await ingest(req("/api/app/ingest", "POST", { event: "page_view", properties: { page: "home", theme: "dark" } }));
    expect(after.status).toBe(204);
    expect(forwarded).not.toHaveBeenCalled();
  });
  it("denied still expires the cookie when the backend revoke fails, and answers the coded error", async () => {
    routes[`GET /api/v1/households/${H}/consents`] = { status: 503, body: {} };
    const res = await choose("denied", {}, `kv_analytics=granted.${ANON}`);
    expect(res.ok).toBe(false);
    expect((await res.json()).ok).toBe(false);
    expect(setCookies(res).join("\n")).toMatch(/kv_analytics=;[^\n]*Max-Age=0/i);
  });
  it("granted with a session makes one backend grant with the mirror scope, keyed by requestId, then sets the cookie", async () => {
    const requestId = "6f1d3b3e-0c5e-4b7e-9a57-5f2b8f4c1a11";
    const res = await choose("granted", { requestId });
    expect(res.status).toBe(200);
    expect(setCookies(res).join("\n")).toMatch(/kv_analytics=granted\.[0-9a-f]{32}/);
    const grants = backendCalls("POST", "/api/v1/consents");
    expect(grants).toHaveLength(1);
    expect(grants[0]!.headers["idempotency-key"]).toBe(requestId);
    expect(grants[0]!.body).toMatchObject({ householdId: H, subjectAdultId: "adult1", purpose: "analytics", scopes: [{ ...BACKEND_ANALYTICS_CONSENT_SCOPE, resourceId: null }] });
  });
  it("granted does not set the cookie when the backend grant fails", async () => {
    routes["POST /api/v1/consents"] = { status: 503, body: {} };
    const res = await choose("granted", { requestId: "6f1d3b3e-0c5e-4b7e-9a57-5f2b8f4c1a11" });
    expect(res.ok).toBe(false);
    expect(setCookies(res).join("\n")).not.toMatch(/kv_analytics=granted/);
  });
  it("granted without a session or with a demo session is 403 CONSENT_REQUIRED, sets no cookie and makes no backend call", async () => {
    jar.delete("kv_session");
    const none = await choose("granted");
    expect(none.status).toBe(403);
    expect((await none.json()).code).toBe("CONSENT_REQUIRED");
    expect(setCookies(none)).toHaveLength(0);
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    const demo = await choose("granted");
    expect(demo.status).toBe(403);
    expect(setCookies(demo)).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
  it("denied without a session still expires the cookie and makes no backend call", async () => {
    jar.delete("kv_session");
    const off = await choose("denied", {}, `kv_analytics=granted.${ANON}`);
    expect(off.status).toBe(200);
    expect(setCookies(off).join("\n")).toMatch(/kv_analytics=;[^\n]*Max-Age=0/i);
    expect(calls).toHaveLength(0);
  });
  it("ingest: cookie without an active grant answers 204 and sends nothing to PostHog", async () => {
    vi.stubEnv("ANALYTICS_ENABLED", "1");
    vi.stubEnv("POSTHOG_PROJECT_KEY", "test-key");
    vi.stubEnv("POSTHOG_HOST", "https://eu.i.posthog.com");
    routes[`GET /api/v1/households/${H}/consents`] = { status: 200, body: { householdId: H, consents: [analyticsGrant("g-an-gone", "revoked")], truncated: false } };
    const res = await ingest(req("/api/app/ingest", "POST", { event: "page_view", properties: { page: "home", theme: "dark" } }, { cookie: `kv_analytics=granted.${ANON}` }));
    expect(res.status).toBe(204);
    expect(calls.some((c) => c.path === "/capture/")).toBe(false);
  });
  it("rejects a bad requestId", async () => {
    expect((await choose("granted", { requestId: "not-a-uuid" })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("A2F data route timeout and failure paths", () => {
  // The backend stub answers OK after 6 s but honours the request's abort signal, like a real fetch.
  const slowBackend = () => {
    vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/erasure") ? { status: "erased", documents: { pending: 0 } } : { household: { id: H } }), { status: 200 })), 6000);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("aborted"));
        });
      }),
    );
  };

  it("T5 erase and export wait up to 30 s for a slow backend", async () => {
    vi.useFakeTimers();
    try {
      slowBackend();
      const erasing = eraseRoute.POST(req("/api/app/my-data/erase", "POST", { confirm: "DELETE" }));
      await vi.advanceTimersByTimeAsync(6000);
      expect((await erasing).status).toBe(200);
      signIn();
      const exporting = exportRoute.GET(req("/api/app/my-data/export"));
      await vi.advanceTimersByTimeAsync(6000);
      expect((await exporting).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("T6 permissions list without a session is a coded 401", async () => {
    jar.delete("kv_session");
    const res = await consentsRoute.GET(req("/api/app/my-data/consents"));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
    expect(calls).toHaveLength(0);
  });

  it("T7 a failed revoke answers a coded error and leaves the analytics cookie", async () => {
    jar.set("kv_analytics", `granted.${ANON}`);
    routes["POST /api/v1/consents/g-an1/revoke"] = { status: 500, body: { error: { code: "INTERNAL" } } };
    const res = await consentOne.DELETE(req("/api/app/my-data/consents/g-an1", "DELETE"), { params: Promise.resolve({ id: "g-an1" }) });
    expect(res.ok).toBe(false);
    expect(typeof (await res.json()).code).toBe("string");
    expect(jar.get("kv_analytics")).toBe(`granted.${ANON}`);
  });
});

// T4: one person's export and erasure. Backend shapes: CoverSaath src/server/routes/data-lifecycle-routes.js (paths, `{confirm: <member id>}`)
// and src/backend/services/data-lifecycle-service.js dto (`status` is "erased" or "erasure_pending_storage", `documents.pending`).
describe("T4 member export and erase", () => {
  const MEMBER_EXPORT = `/api/v1/households/${H}/members/m2/export`;
  const MEMBER_ERASE = `/api/v1/households/${H}/members/m2/erasure`;
  const mp = (memberId: string) => ({ params: Promise.resolve({ memberId }) });
  const erase = (body: unknown, memberId = "m2") => memberErase.POST(req(`/api/app/my-data/members/${memberId}/erase`, "POST", body), mp(memberId));

  beforeEach(() => {
    routes[`GET ${MEMBER_EXPORT}`] = { status: 200, body: { member: { id: "m2" }, records: [] } };
    routes[`POST ${MEMBER_ERASE}`] = { status: 200, body: { status: "erased", scope: "member", id: "m2", documents: { total: 0, bytesRemoved: 0, pending: 0 } } };
  });

  it("export streams a download with no-store and a file name that holds no id", async () => {
    const res = await memberExport.GET(req("/api/app/my-data/members/m2/export"), mp("m2"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="knowvia-person-data.json"');
    expect(await res.json()).toEqual({ member: { id: "m2" }, records: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "GET", path: MEMBER_EXPORT });
    expect(calls[0]!.headers.authorization).toBe("Bearer tok-secret");
  });

  it("export refuses a malformed member id and the demo session without a backend call", async () => {
    expect((await memberExport.GET(req("/api/app/my-data/members/a%20b/export"), mp("a b"))).status).toBe(400);
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    expect((await memberExport.GET(req("/api/app/my-data/members/m2/export"), mp("m2"))).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("erase without the literal DELETE is 400 and makes no backend call", async () => {
    for (const body of [undefined, {}, { confirm: "delete" }, { confirm: "m2" }, { confirm: "DELETE", extra: 1 }, "DELETE"]) {
      expect((await erase(body)).status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it("erase with DELETE posts {confirm: memberId} and answers only what the backend confirmed", async () => {
    const res = await erase({ confirm: "DELETE" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "erased", pending: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", path: MEMBER_ERASE, body: { confirm: "m2" } });
  });

  it("a pending erasure is reported as pending, with the count", async () => {
    routes[`POST ${MEMBER_ERASE}`] = { status: 202, body: { status: "erasure_pending_storage", documents: { total: 3, bytesRemoved: 1, pending: 2 } } };
    expect(await (await erase({ confirm: "DELETE" })).json()).toEqual({ ok: true, status: "erasure_pending_storage", pending: 2 });
  });

  it("an answer that is not a known erasure status is a bad response, not a success", async () => {
    routes[`POST ${MEMBER_ERASE}`] = { status: 200, body: { status: "queued" } };
    const res = await erase({ confirm: "DELETE" });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, code: "BACKEND_BAD_RESPONSE" });
  });

  it("refuses the signed-in member and a malformed id without a backend call", async () => {
    const own = await erase({ confirm: "DELETE" }, "m1");
    expect(own.status).toBe(403);
    expect(await own.json()).toMatchObject({ code: "MEMBER_PROTECTED" });
    expect((await erase({ confirm: "DELETE" }, "../x")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("keeps the household session and the docs cookie: only the household erase clears them", async () => {
    setDocs(docsState());
    const before = jar.get("kv_session");
    await erase({ confirm: "DELETE" });
    expect(jar.get("kv_session")).toBe(before);
    expect(jar.has(DOCS_COOKIE)).toBe(true);
  });

  it("after a confirmed erase it removes unclaimed uploads only, best effort", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "blob-test";
    const old = new Date(Date.now() - 31 * 60_000).toISOString();
    blob.list.mockResolvedValue({ blobs: [{ url: "https://b/old", uploadedAt: old }, { url: "https://b/fresh", uploadedAt: new Date().toISOString() }], hasMore: false });
    const res = await erase({ confirm: "DELETE" });
    expect(await res.json()).toEqual({ ok: true, status: "erased", pending: 0 });
    expect(blob.list).toHaveBeenCalledWith(expect.objectContaining({ prefix: blobPrefix({ t: "tok-secret", h: H, m: "m1", exp: 0 }) }));
    expect(blob.del).toHaveBeenCalledWith(["https://b/old"]);
  });

  it("a failing blob store never changes the erase result, and nothing is swept when the erase is refused", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "blob-test";
    blob.list.mockRejectedValue(new Error("store down"));
    expect(await (await erase({ confirm: "DELETE" })).json()).toEqual({ ok: true, status: "erased", pending: 0 });
    blob.list.mockClear();
    routes[`POST ${MEMBER_ERASE}`] = { status: 403, body: { error: { code: "HOUSEHOLD_WRITE_FORBIDDEN", message: "x" } } };
    expect((await erase({ confirm: "DELETE" })).status).toBe(403);
    expect(blob.list).not.toHaveBeenCalled();
  });

  it("a backend refusal keeps its code and answers no success", async () => {
    routes[`POST ${MEMBER_ERASE}`] = { status: 403, body: { error: { code: "HOUSEHOLD_WRITE_FORBIDDEN", message: "read only" } } };
    const res = await erase({ confirm: "DELETE" });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});
