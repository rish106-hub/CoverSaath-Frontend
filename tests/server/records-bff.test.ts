import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

// T4: person records BFF (capture schema, list, read, write, delete). The backend is a recording fetch stub; nothing here is real
// personal data. Backend shapes: CoverSaath src/backend/services/person-record-service.js (routes, If-Match) and
// src/backend/repositories/person-record-repository.js #dto (record fields); errors are `{ error: { code, message } }`
// (src/server/routes/v1-backend-routes.js:148).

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

import * as schemaRoute from "@/app/api/app/capture-schema/route";
import * as listRoute from "@/app/api/app/records/route";
import * as oneRoute from "@/app/api/app/records/[type]/[slot]/route";

const H = "h1";
type Call = { path: string; search: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let routes: Record<string, { status: number; body: unknown }>;

const STORED = { householdId: H, type: "emergency_contact", slot: "main", memberId: "m2", data: { name: "Asha Test", mobile: "+919876543210" }, source: "user_typed", state: "user_stated", completeness: "complete", schemaVersion: 1, revision: 3, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" };
const RECORD_PATH = `/api/v1/households/${H}/records/emergency_contact/main`;

const req = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3200${path}`, {
    method,
    headers: { host: "localhost:3200", "x-knowvia-app": "1", ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const signIn = (extra: Record<string, unknown> = {}) => jar.set("kv_session", seal({ t: "tok-secret", h: H, m: "m1", a: "adult1", exp: Date.now() + 60_000, ...extra }, SECRET));
const writes = () => calls.filter((c) => c.method === "PUT");
const params = (type: string, slot: string) => ({ params: Promise.resolve({ type, slot }) });
const put = (body: unknown, headers: Record<string, string> = { "if-match": "3" }, query = "?memberId=m2", type = "emergency_contact", slot = "main") =>
  oneRoute.PUT(req(`/api/app/records/${type}/${slot}${query}`, "PUT", body, headers), params(type, slot));

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  process.env.NEXT_PUBLIC_ADAPTERS = "mock"; // lets the demo session be read so the demo refusal is exercised
  jar.clear();
  calls = [];
  routes = {
    "GET /api/v1/capture-schema": { status: 200, body: { version: 1, recordTypes: { nominee: { label: "Nominee", tier: "T2", subject: "member_optional", consentCategory: "family_data", maxSlots: 10, requiredForComplete: ["name"], fields: { name: { type: "text", max: 80 } } }, emergency_contact: { label: "Emergency contact", tier: "T1", subject: "member_optional", consentCategory: null, maxSlots: 5, requiredForComplete: ["name"], fields: { name: { type: "text", max: 80 } } }, member_note: { label: "Note", tier: "T1", subject: "member_required", consentCategory: null, maxSlots: 1, requiredForComplete: ["note"], fields: { note: { type: "text", max: 200 } } } } } },
    [`GET /api/v1/households/${H}/records`]: { status: 200, body: { householdId: H, records: [STORED], withheld: [], truncated: false } },
    [`GET ${RECORD_PATH}`]: { status: 200, body: STORED },
    [`PUT ${RECORD_PATH}`]: { status: 200, body: { ...STORED, revision: 4 } },
    [`DELETE ${RECORD_PATH}`]: { status: 200, body: { status: "removed", type: "emergency_contact", slot: "main" } },
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ path: u.pathname, search: u.search, method, headers, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const r = routes[`${method} ${u.pathname}`] ?? { status: 404, body: { error: { code: "NOT_FOUND" } } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
  signIn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("T4 records BFF", () => {
  it("passes the capture schema through with the bearer, no-store", async () => {
    const res = await schemaRoute.GET(req("/api/app/capture-schema"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.schema.recordTypes.member_note.consentCategory).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.authorization).toBe("Bearer tok-secret");
  });

  it("lists one member's records of one type and drops backend-only fields", async () => {
    const res = await listRoute.GET(req("/api/app/records?type=emergency_contact&memberId=m2"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.records).toHaveLength(1);
    expect(body.records[0]).not.toHaveProperty("source");
    expect(body.records[0].data.name).toBe("Asha Test");
    expect(calls[0]).toMatchObject({ method: "GET", path: `/api/v1/households/${H}/records`, search: "?type=emergency_contact&memberId=m2" });
  });

  it("reads one record", async () => {
    const res = await oneRoute.GET(req("/api/app/records/emergency_contact/main?memberId=m2"), params("emergency_contact", "main"));
    expect((await res.json()).record.revision).toBe(3);
    expect(calls[0]).toMatchObject({ method: "GET", path: RECORD_PATH, search: "?memberId=m2" });
  });

  it("PUT sends If-Match, the data only, and answers the stored record", async () => {
    const res = await put({ data: { name: "Asha Test", mobile: "9876543210" } });
    expect(res.status).toBe(200);
    expect((await res.json()).record.revision).toBe(4);
    expect(calls.map((c) => c.method)).toEqual(["GET", "PUT"]); // the schema read that checks the type needs no consent, then the write
    expect(writes()[0]).toMatchObject({ method: "PUT", path: RECORD_PATH, search: "?memberId=m2", body: { data: { name: "Asha Test", mobile: "9876543210" } } });
    expect(writes()[0]!.headers["if-match"]).toBe("3");
  });

  it("PUT of a new record sends If-Match 0", async () => {
    await put({ data: { name: "New" } }, { "if-match": "0" });
    expect(writes()[0]!.headers["if-match"]).toBe("0");
  });

  it("PUT without a usable If-Match, with a stray key, or too large makes no backend call", async () => {
    for (const headers of [{} as Record<string, string>, { "if-match": "abc" }, { "if-match": "-1" }, { "if-match": "1234567890" }]) {
      expect((await put({ data: { name: "x" } }, headers)).status).toBe(400);
    }
    expect((await put({ data: { name: "x" }, source: "voice" })).status).toBe(400);
    expect((await put({ name: "x" })).status).toBe(400);
    expect((await put({ data: { note: "x".repeat(9000) } })).status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it("refuses a malformed type, slot or member id before any backend call", async () => {
    expect((await put({ data: {} }, { "if-match": "1" }, "?memberId=m2", "Bad-Type")).status).toBe(400);
    expect((await put({ data: {} }, { "if-match": "1" }, "?memberId=m2", "emergency_contact", "a b")).status).toBe(400);
    expect((await put({ data: {} }, { "if-match": "1" }, "?memberId=../x")).status).toBe(400);
    expect((await put({ data: {} }, { "if-match": "1" }, "")).status).toBe(400);
    expect((await listRoute.GET(req("/api/app/records?type=emergency_contact"))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("refuses a write to a consent-gated or unknown type with no write to the backend", async () => {
    routes[`PUT /api/v1/households/${H}/records/nominee/main`] = { status: 200, body: STORED };
    routes[`PUT /api/v1/households/${H}/records/made_up/main`] = { status: 200, body: STORED };
    for (const type of ["nominee", "made_up"]) {
      const res = await put({ data: { name: "x" } }, { "if-match": "0" }, "?memberId=m2", type);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, code: "CONSENT_REQUIRED", retryable: false });
    }
    expect(writes()).toHaveLength(0);
  });

  it("a cross-origin write with a body is refused before the body is parsed", async () => {
    const r = req("/api/app/records/emergency_contact/main?memberId=m2", "PUT", { data: { name: "x" } }, { "if-match": "0", origin: "http://evil.test" });
    const json = vi.spyOn(r, "json");
    const res = await oneRoute.PUT(r, params("emergency_contact", "main"));
    expect(res.status).toBe(403);
    expect(json).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("DELETE sends If-Match", async () => {
    const res = await oneRoute.DELETE(req("/api/app/records/emergency_contact/main?memberId=m2", "DELETE", undefined, { "if-match": "3" }), params("emergency_contact", "main"));
    expect(res.status).toBe(200);
    expect(calls[0]).toMatchObject({ method: "DELETE", path: RECORD_PATH });
    expect(calls[0]!.headers["if-match"]).toBe("3");
    const noHeader = await oneRoute.DELETE(req("/api/app/records/emergency_contact/main?memberId=m2", "DELETE"), params("emergency_contact", "main"));
    expect(noHeader.status).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it("a stale revision is REVISION_CONFLICT", async () => {
    routes[`PUT ${RECORD_PATH}`] = { status: 409, body: { error: { code: "REVISION_CONFLICT", message: "changed" } } };
    const res = await put({ data: { name: "x" } });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "REVISION_CONFLICT" });
  });

  it("SENSITIVE_IDENTIFIER_REJECTED answers the field key only, never the value or the backend message", async () => {
    const typed = "ABCDE1234F";
    routes[`PUT ${RECORD_PATH}`] = { status: 400, body: { error: { code: "SENSITIVE_IDENTIFIER_REJECTED", message: `data.name looks like a sensitive identifier ${typed}` } } };
    const res = await put({ data: { name: typed } });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, code: "SENSITIVE_IDENTIFIER_REJECTED", field: "name", retryable: false });
    expect(text).not.toContain(typed);
    expect(text).not.toContain("looks like");
  });

  it("a nested field in the message folds to its top-level key; an unreadable message gives no field", async () => {
    routes[`PUT ${RECORD_PATH}`] = { status: 400, body: { error: { code: "SENSITIVE_IDENTIFIER_REJECTED", message: "data.conditions[0].note looks like a sensitive identifier" } } };
    expect((await (await put({ data: {} })).json()).field).toBe("conditions");
    routes[`PUT ${RECORD_PATH}`] = { status: 400, body: { error: { code: "SENSITIVE_IDENTIFIER_REJECTED", message: "something else entirely" } } };
    expect((await (await put({ data: {} })).json()).field).toBeNull();
  });

  it("a plain validation failure stays INVALID_INPUT", async () => {
    routes[`PUT ${RECORD_PATH}`] = { status: 400, body: { error: { code: "INVALID_REQUEST", message: "data.mobile is not a valid phone number." } } };
    expect(await (await put({ data: { mobile: "1" } })).json()).toEqual({ ok: false, code: "INVALID_INPUT", retryable: false });
  });

  it("RECORD_CAPACITY_REACHED is its own code, not a rate limit", async () => {
    routes[`PUT ${RECORD_PATH}`] = { status: 429, body: { error: { code: "RECORD_CAPACITY_REACHED", message: "full" } } };
    const res = await put({ data: { name: "x" } });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ ok: false, code: "RECORD_CAPACITY_REACHED", retryable: false });
    routes[`PUT ${RECORD_PATH}`] = { status: 429, body: { error: { code: "USER_DATA_RATE_LIMITED", message: "slow" } } };
    expect(await (await put({ data: { name: "x" } })).json()).toMatchObject({ code: "RATE_LIMITED", retryable: true });
  });

  it("refuses the demo session and a missing session without a backend call", async () => {
    signIn({ t: "demo", h: "demo", a: undefined, demo: true });
    expect((await schemaRoute.GET(req("/api/app/capture-schema"))).status).toBe(403);
    jar.delete("kv_session");
    expect((await schemaRoute.GET(req("/api/app/capture-schema"))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("refuses a write from another origin", async () => {
    const res = await put({ data: { name: "x" } }, { "if-match": "3", origin: "http://evil.test" });
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});
