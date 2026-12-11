import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal, sealValue } from "@/server/backend/session";
import { DOCS_COOKIE, type DocsState } from "@/server/backend/documents";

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

import * as memoryDocument from "@/app/api/app/covers/holdings/[id]/memory-document/route";
import * as coverMemory from "@/app/api/app/covers/cover-memory/route";
import * as holdingsRoute from "@/app/api/app/covers/holdings/route";
import * as candidates from "@/app/api/app/covers/holdings/[id]/candidates/route";
import * as confirm from "@/app/api/app/covers/holdings/[id]/confirm/route";
import * as facts from "@/app/api/app/covers/holdings/[id]/facts/route";
import * as holdingDocs from "@/app/api/app/covers/holdings/[id]/documents/route";
import * as unlinkDoc from "@/app/api/app/covers/holdings/[id]/documents/[documentId]/route";
import * as claimQuestionsRoute from "@/app/api/app/covers/holdings/[id]/claim-questions/route";
import * as claimAnswersRoute from "@/app/api/app/covers/holdings/[id]/claim-answers/route";
import * as cashlessRoute from "@/app/api/app/covers/holdings/[id]/cashless-answers/route";
import * as conflicts from "@/app/api/app/covers/holdings/[id]/conflicts/route";
import * as resolve from "@/app/api/app/covers/holdings/[id]/conflicts/[cid]/resolve/route";
import * as confirmReading from "@/app/api/app/covers/holdings/[id]/facts/[factId]/confirm/route";
import * as declarations from "@/app/api/app/covers/declarations/route";
import * as premiums from "@/app/api/app/covers/premiums/route";
import * as declarationRow from "@/app/api/app/covers/declarations/[did]/route";
import * as premiumRow from "@/app/api/app/covers/premiums/[pid]/route";
import * as dues from "@/app/api/app/covers/premium-dues/route";
import * as duePay from "@/app/api/app/covers/premium-dues/[did]/pay/route";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body: unknown };
let calls: Call[];
let routes: Record<string, Reply>;

const bk = (code: string) => ({ error: { code, message: "backend words that must not leak" } });
const req = (path: string, method = "GET", o: { json?: unknown; headers?: Record<string, string>; marker?: boolean } = {}) =>
  new Request(`http://app.test${path}`, {
    method,
    headers: { host: "app.test", ...(o.marker === false ? {} : { "x-knowvia-app": "1" }), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...o.headers },
    body: o.json === undefined ? undefined : JSON.stringify(o.json),
  });
const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });
const H = p({ id: "holding-1" });
const key = { "idempotency-key": "confirm-key-12345678" };
// A synthetic registry number in the shape of a UIN. It must never reach a response.
const FAKE_UIN = "SYNTH00001V010101";

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  jar.set(DOCS_COOKIE, sealValue({ h: "h1", exp: Date.now() + 60_000, d: {}, c: "case-1", g: "consent-1", v: "view-1" } satisfies DocsState, SECRET));
  calls = [];
  routes = {
    "GET /api/v1/households/h1/holdings": { status: 200, body: { holdings: [{ id: "holding-1", householdId: "h1", documentId: "doc-1", kind: "policy_wording", status: "uploaded", policyProfileId: "pp-1" }] } },
    "GET /api/v1/holdings/holding-1/product-candidates": { status: 200, body: { holdingId: "holding-1", profileVersion: 0, candidates: [{ candidateId: "product-1", insurerName: "Example Insurer", productName: "Example Health Plan 01", rank: 1, uin: FAKE_UIN }] } },
    "POST /api/v1/holdings/holding-1/confirm-product": { status: 200, body: { holdingId: "holding-1", status: "product_reported", profileVersion: 1, replay: false } },
    "GET /api/v1/holdings/holding-1/facts": { status: 200, body: { holdingId: "holding-1", status: "conflicts", facts: [{ factKey: "sum_insured", factClass: "personal_value", valueType: "money", unit: "paise", group: "limits", status: "extracted_unverified", value: 50000000, sourceIds: ["x"], alternatives: [], checkWithInsurer: false, openConflictId: null, sources: [{ id: "s1", tier: "own_pdf", status: "extracted_unverified", value: 50000000, page: { pageId: "page-1", blockIndex: 0 }, quote: "Sum insured Rs 5,00,000", current: true }] }], unknownKeys: ["copay_percent"] } },
    "GET /api/v1/holdings/holding-1/documents": { status: 200, body: { holdingId: "holding-1", documents: [{ documentId: "doc-1", kind: "schedule", extra: "dropped" }] } },
    "POST /api/v1/holdings/holding-1/documents": { status: 200, body: { holdingId: "holding-1", documentId: "doc-2", kind: "wording", linked: true } },
    "GET /api/v1/holdings/holding-1/conflicts": { status: 200, body: { holdingId: "holding-1", status: "conflicts", conflicts: [{ id: "c-1", factKey: "room_rent_limit", factClass: "product_term", valueType: "text", reason: "own_vs_insurer", resolution: "pending", resolvedAt: null, resolvingFactId: null, checkWithInsurer: true, candidates: [{ id: "f1", tier: "own_pdf", value: "1%", quote: "1% per day" }, { id: "f2", tier: "ida_wording", value: "2%", quote: "2% per day" }] }] } },
    "POST /api/v1/holdings/holding-1/facts/s1/confirm": { status: 200, body: { factId: "d-9", factKey: "sum_insured", status: "user_confirmed", replay: false, extra: "dropped" } },
    "POST /api/v1/holdings/holding-1/conflicts/c-1/resolve": { status: 200, body: { conflictId: "c-1", resolvingFactId: "d-1", status: "user_confirmed", holdingStatus: "ready", replay: false } },
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push({ url: u.pathname + u.search, method, headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const r = routes[`${method} ${u.pathname}`] ?? { status: 404, body: bk("HOLDING_NOT_FOUND") };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("holdings and candidates", () => {
  it("lists holdings for the session's household with the bearer token and keeps only contract fields", async () => {
    const res = await holdingsRoute.GET(req("/api/app/covers/holdings"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.holdings).toEqual([{ id: "holding-1", documentId: "doc-1", kind: "policy_wording", status: "uploaded" }]);
    expect(calls[0]).toMatchObject({ url: "/api/v1/households/h1/holdings" });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("carries the summary (names, three headlines) and drops other keys", async () => {
    const summary = { insurerName: "Example Insurer", productName: "Example Health Plan 01", sumInsured: { factKey: "sum_insured", value: { amountMinor: 50000000, currency: "INR" }, status: "extracted_unverified", extra: "x" }, policyPeriod: { factKey: "policy_period", value: { startIso: "2026-04-01", endIso: "2027-03-31", days: 365 }, status: "user_confirmed" }, premium: null, other: 1 };
    routes["GET /api/v1/households/h1/holdings"] = { status: 200, body: { holdings: [{ id: "holding-1", documentId: "doc-1", kind: "policy_wording", status: "ready", summary }] } };
    const h = (await (await holdingsRoute.GET(req("/api/app/covers/holdings"))).json()).data.holdings[0];
    expect(h.summary).toEqual({ insurerName: "Example Insurer", productName: "Example Health Plan 01", sumInsured: { factKey: "sum_insured", value: { amountMinor: 50000000, currency: "INR" }, status: "extracted_unverified" }, policyPeriod: summary.policyPeriod, premium: null });
  });
  it("drops only the holding whose summary holds a UIN and keeps the rest", async () => {
    routes["GET /api/v1/households/h1/holdings"] = { status: 200, body: { holdings: [{ id: "holding-1", status: "ready", summary: { productName: FAKE_UIN } }, { id: "holding-2", status: "ready", summary: { productName: "Example Health Plan 01" } }] } };
    const res = await holdingsRoute.GET(req("/api/app/covers/holdings"));
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain(FAKE_UIN);
    expect(text).toContain("holding-2");
    expect(text).not.toContain("holding-1");
  });
  it("still refuses the whole list when a UIN sits outside the holdings", async () => {
    routes["GET /api/v1/households/h1/holdings"] = { status: 200, body: { holdings: [], creationIssues: [{ documentId: "doc-4", state: "failed", code: FAKE_UIN }] } };
    expect((await holdingsRoute.GET(req("/api/app/covers/holdings"))).status).toBe(502);
  });
  it("passes creation_issues through (retrying and failed), in either key style", async () => {
    routes["GET /api/v1/households/h1/holdings"] = { status: 200, body: { holdings: [], creation_issues: [{ document_id: "doc-2", state: "retrying", code: null, extra: "dropped" }, { document_id: "doc-3", state: "failed", code: "HOLDING_CREATE_FAILED" }] } };
    const body = await (await holdingsRoute.GET(req("/api/app/covers/holdings"))).json();
    expect(body.data.creationIssues).toEqual([{ documentId: "doc-2", state: "retrying", code: null }, { documentId: "doc-3", state: "failed", code: "HOLDING_CREATE_FAILED" }]);
    routes["GET /api/v1/households/h1/holdings"] = { status: 200, body: { holdings: [], creationIssues: [{ documentId: "doc-4", state: "failed", code: "HOLDING_CREATE_FAILED" }] } };
    expect((await (await holdingsRoute.GET(req("/api/app/covers/holdings"))).json()).data.creationIssues).toHaveLength(1);
  });
  it("tolerates a backend that does not send creation_issues", async () => {
    const res = await holdingsRoute.GET(req("/api/app/covers/holdings"));
    expect(res.status).toBe(200);
    expect((await res.json()).data.creationIssues).toBeUndefined();
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await holdingsRoute.GET(req("/api/app/covers/holdings"))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("returns candidates as insurer and product name only: a UIN the backend adds is dropped", async () => {
    const res = await candidates.GET(req("/api/app/covers/holdings/holding-1/candidates"), H);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain(FAKE_UIN);
    expect(text).not.toContain("uin");
    expect(JSON.parse(text).data.candidates[0]).toEqual({ candidateId: "product-1", insurerName: "Example Insurer", productName: "Example Health Plan 01", rank: 1 });
  });
  it("refuses a body that carries a UIN in a field the contract does name", async () => {
    routes["GET /api/v1/holdings/holding-1/product-candidates"] = { status: 200, body: { holdingId: "holding-1", profileVersion: 0, candidates: [{ candidateId: "p", insurerName: "Example Insurer", productName: `Plan ${FAKE_UIN}`, rank: 1 }] } };
    const res = await candidates.GET(req("/x"), H);
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain(FAKE_UIN);
  });
  it("refuses a bad holding id before any backend call", async () => {
    expect((await candidates.GET(req("/x"), p({ id: "../etc" }))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("holding documents", () => {
  it("lists the linked documents with the bearer token and keeps only contract fields", async () => {
    const res = await holdingDocs.GET(req("/x"), H);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ holdingId: "holding-1", documents: [{ documentId: "doc-1", kind: "schedule" }] });
    expect(calls[0]).toMatchObject({ method: "GET", url: "/api/v1/holdings/holding-1/documents" });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("links a document: sends only documentId and kind, kind defaults to wording", async () => {
    const res = await holdingDocs.POST(req("/x", "POST", { json: { documentId: "doc-2" } }), H);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ holdingId: "holding-1", documentId: "doc-2", kind: "wording", linked: true });
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "/api/v1/holdings/holding-1/documents", body: { documentId: "doc-2", kind: "wording" } });
  });
  it("refuses a bad body, an unknown field, an unknown kind and a bad holding id before the backend", async () => {
    for (const json of [null, {}, { documentId: "../x" }, { documentId: "doc-2", kind: "schedule" }, { documentId: "doc-2", uin: FAKE_UIN }]) {
      const res = await holdingDocs.POST(req("/x", "POST", json === null ? {} : { json }), H);
      expect(res.status, JSON.stringify(json)).toBe(400);
    }
    expect((await holdingDocs.POST(req("/x", "POST", { json: { documentId: "doc-2" } }), p({ id: "../etc" }))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("needs a session and the app marker", async () => {
    expect((await holdingDocs.POST(req("/x", "POST", { json: { documentId: "doc-2" }, marker: false }), H)).status).toBe(403);
    jar.delete("kv_session");
    expect((await holdingDocs.GET(req("/x"), H)).status).toBe(401);
    expect((await holdingDocs.POST(req("/x", "POST", { json: { documentId: "doc-2" } }), H)).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("maps backend codes to coded errors without backend text", async () => {
    const cases: [number, string, number, string][] = [
      [503, "HOLDINGS_DISABLED", 503, "HOLDINGS_DISABLED"],
      [404, "HOLDING_NOT_FOUND", 404, "NOT_FOUND"],
      [404, "DOCUMENT_NOT_FOUND", 404, "NOT_FOUND"],
      [409, "HOLDING_DOCUMENT_HAS_HOLDING", 409, "HOLDING_DOCUMENT_HAS_HOLDING"],
    ];
    for (const [status, code, outStatus, outCode] of cases) {
      routes["POST /api/v1/holdings/holding-1/documents"] = { status, body: bk(code) };
      const res = await holdingDocs.POST(req("/x", "POST", { json: { documentId: "doc-2" } }), H);
      const text = await res.text();
      expect(res.status, code).toBe(outStatus);
      expect(JSON.parse(text).code, code).toBe(outCode);
      expect(text).not.toContain("must not leak");
    }
  });
  it("refuses a backend body outside the contract", async () => {
    routes["POST /api/v1/holdings/holding-1/documents"] = { status: 200, body: { holdingId: "holding-1", linked: "yes" } };
    expect((await holdingDocs.POST(req("/x", "POST", { json: { documentId: "doc-2" } }), H)).status).toBe(502);
  });
});

describe("confirm product", () => {
  it("sends candidateId and expectedVersion with the Idempotency-Key", async () => {
    const res = await confirm.POST(req("/x", "POST", { json: { candidateId: "product-1", expectedVersion: 0 }, headers: key }), H);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ holdingId: "holding-1", status: "product_reported", profileVersion: 1, replay: false });
    const c = calls.at(-1)!;
    expect(c).toMatchObject({ method: "POST", url: "/api/v1/holdings/holding-1/confirm-product", body: { candidateId: "product-1", expectedVersion: 0 } });
    expect(c.headers["idempotency-key"]).toBe("confirm-key-12345678");
  });
  it("refuses a missing key, a UIN from the browser, an unknown field or a missing version before the backend", async () => {
    expect((await confirm.POST(req("/x", "POST", { json: { candidateId: "p", expectedVersion: 0 } }), H)).status).toBe(400);
    expect((await confirm.POST(req("/x", "POST", { json: { candidateId: "p", expectedVersion: 0, uin: FAKE_UIN }, headers: key }), H)).status).toBe(400);
    expect((await confirm.POST(req("/x", "POST", { json: { candidateId: "p" }, headers: key }), H)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("blocks a write without the app marker", async () => {
    expect((await confirm.POST(req("/x", "POST", { json: { candidateId: "p", expectedVersion: 0 }, headers: key, marker: false }), H)).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("maps backend codes to coded errors without backend text", async () => {
    const cases: [number, string, number, string][] = [
      [503, "HOLDINGS_DISABLED", 503, "HOLDINGS_DISABLED"],
      [404, "HOLDING_NOT_FOUND", 404, "NOT_FOUND"],
      [422, "HOLDING_PRODUCT_UNSUPPORTED", 422, "HOLDING_PRODUCT_UNSUPPORTED"],
      [409, "POLICY_PROFILE_VERSION_CONFLICT", 409, "POLICY_PROFILE_VERSION_CONFLICT"],
    ];
    for (const [status, code, outStatus, outCode] of cases) {
      routes["POST /api/v1/holdings/holding-1/confirm-product"] = { status, body: bk(code) };
      const res = await confirm.POST(req("/x", "POST", { json: { candidateId: "p", expectedVersion: 0 }, headers: key }), H);
      const text = await res.text();
      expect(res.status, code).toBe(outStatus);
      expect(JSON.parse(text).code, code).toBe(outCode);
      expect(text).not.toContain("must not leak");
    }
  });
});

describe("facts, conflicts, resolve", () => {
  it("passes facts through the contract: sources with page and quote, drops fields it does not name", async () => {
    const res = await facts.GET(req("/x"), H);
    const d = (await res.json()).data;
    expect(res.status).toBe(200);
    expect(d.facts[0].sources[0]).toMatchObject({ tier: "own_pdf", quote: "Sum insured Rs 5,00,000" });
    expect(d.facts[0].sourceIds).toBeUndefined();
    expect(d.unknownKeys).toEqual(["copay_percent"]);
    expect(calls.at(-1)?.url).toBe("/api/v1/holdings/holding-1/facts");
  });
  it("returns a conflict with both readings", async () => {
    const d = (await (await conflicts.GET(req("/x"), H)).json()).data;
    expect(d.conflicts[0].candidates.map((c: { id: string }) => c.id)).toEqual(["f1", "f2"]);
    expect(d.conflicts[0].checkWithInsurer).toBe(true);
  });
  it("resolves with the chosen fact id only", async () => {
    const res = await resolve.POST(req("/x", "POST", { json: { chosenFactId: "f2" } }), p({ id: "holding-1", cid: "c-1" }));
    expect(res.status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "/api/v1/holdings/holding-1/conflicts/c-1/resolve", body: { chosenFactId: "f2" } });
  });
  it("refuses a bad choice before the backend and maps an already-settled conflict", async () => {
    expect((await resolve.POST(req("/x", "POST", { json: { chosenFactId: "f2", state: "proven" } }), p({ id: "holding-1", cid: "c-1" }))).status).toBe(400);
    expect((await resolve.POST(req("/x", "POST", { json: {} }), p({ id: "holding-1", cid: "c-1" }))).status).toBe(400);
    expect(calls).toHaveLength(0);
    routes["POST /api/v1/holdings/holding-1/conflicts/c-1/resolve"] = { status: 409, body: bk("MEMORY_CONFLICT_ALREADY_RESOLVED") };
    const res = await resolve.POST(req("/x", "POST", { json: { chosenFactId: "f2" } }), p({ id: "holding-1", cid: "c-1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("CONFLICT_ALREADY_RESOLVED");
  });
});

describe("confirm a printed reading", () => {
  const P = p({ id: "holding-1", factId: "s1" });
  it("posts to the backend with no body and returns the contract fields only", async () => {
    const res = await confirmReading.POST(req("/x", "POST"), P);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ factId: "d-9", factKey: "sum_insured", status: "user_confirmed", replay: false });
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "/api/v1/holdings/holding-1/facts/s1/confirm" });
    expect(calls.at(-1)?.body).toBeUndefined();
  });
  it("needs the app marker and a session", async () => {
    expect((await confirmReading.POST(req("/x", "POST", { marker: false }), P)).status).toBe(403);
    jar.clear();
    expect((await confirmReading.POST(req("/x", "POST"), P)).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("maps a missing or replaced reading to a coded 404 and hides backend words", async () => {
    routes["POST /api/v1/holdings/holding-1/facts/s1/confirm"] = { status: 404, body: bk("MEMORY_FACT_NOT_FOUND") };
    const res = await confirmReading.POST(req("/x", "POST"), P);
    expect(res.status).toBe(404);
    const b = await res.json();
    expect(b.code).toBe("NOT_FOUND");
    expect(JSON.stringify(b)).not.toContain("backend words");
  });
  it("maps any other backend failure to a safe coded error", async () => {
    routes["POST /api/v1/holdings/holding-1/facts/s1/confirm"] = { status: 500, body: bk("BOOM") };
    const res = await confirmReading.POST(req("/x", "POST"), P);
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_UNREACHABLE");
  });
});

const BASE = "/api/v1/households/h1";
const decl = { memberId: "m1", kind: "pre_existing_disease", label: "Example condition" };
const declRow = { id: "decl-1", memberId: "m1", holdingId: null, kind: "pre_existing_disease", label: "Example condition", declaredOn: null, declaredToInsurer: null, revision: 1, documentId: "x", createdAt: "t" };
const payRow = { id: "ppay-1", holdingId: "holding-1", amountPaise: 1850000, paidOn: "2026-10-01", channel: "upi", paidVia: "self", agentName: null, agentCode: null, amountBand: "b", createdAt: "t" };
const dueRow = { id: "pdue-1", holdingId: "holding-1", dueOn: "2026-12-01", amountPaise: 1850000, state: "expected", paidPaymentId: null, amountBand: "b" };

describe("declarations (household-scoped backend routes)", () => {
  it("lists, creates, updates and deletes on the exact backend paths with no consent grant sent", async () => {
    routes[`GET ${BASE}/declarations`] = { status: 200, body: { declarations: [declRow], truncated: false } };
    routes[`POST ${BASE}/declarations`] = { status: 201, body: declRow };
    routes[`PUT ${BASE}/declarations/decl-1`] = { status: 200, body: { ...declRow, revision: 2 } };
    routes[`DELETE ${BASE}/declarations/decl-1`] = { status: 200, body: { deleted: true } };
    const list = await declarations.GET(req("/api/app/covers/declarations?memberId=m1"));
    expect((await list.json()).data.declarations[0]).toEqual({ id: "decl-1", memberId: "m1", holdingId: null, kind: "pre_existing_disease", label: "Example condition", declaredOn: null, declaredToInsurer: null, revision: 1 });
    expect(calls.at(-1)).toMatchObject({ method: "GET", url: `${BASE}/declarations?memberId=m1` });
    const made = await declarations.POST(req("/x", "POST", { json: decl }));
    expect(made.status).toBe(201);
    const sent = calls.at(-1);
    expect(sent).toMatchObject({ method: "POST", url: `${BASE}/declarations` });
    expect(JSON.stringify(sent?.body)).not.toContain("consentGrantId");
    const upd = await declarationRow.PUT(req("/x", "PUT", { json: { label: "Changed", ifMatch: 1 } }), p({ did: "decl-1" }));
    expect(upd.status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ method: "PUT", url: `${BASE}/declarations/decl-1`, body: { label: "Changed", declaredOn: null, declaredToInsurer: null, ifMatch: 1 } });
    const del = await declarationRow.DELETE(req("/x", "DELETE"), p({ did: "decl-1" }));
    expect((await del.json()).data).toEqual({ deleted: true });
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: `${BASE}/declarations/decl-1` });
  });
  it("refuses bad input before the backend", async () => {
    expect((await declarations.POST(req("/x", "POST", { json: { ...decl, kind: "nope" } }))).status).toBe(400);
    expect((await declarations.POST(req("/x", "POST", { json: { ...decl, consentGrantId: "g" } }))).status).toBe(400);
    expect((await declarationRow.PUT(req("/x", "PUT", { json: { label: "" } }), p({ did: "decl-1" }))).status).toBe(400);
    expect((await declarationRow.DELETE(req("/x", "DELETE"), p({ did: "../x" }))).status).toBe(400);
    expect((await declarations.GET(req("/x?memberId=a/b"))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("maps a stale revision and a missing row to coded errors", async () => {
    routes[`PUT ${BASE}/declarations/decl-1`] = { status: 409, body: bk("REVISION_CONFLICT") };
    const res = await declarationRow.PUT(req("/x", "PUT", { json: { label: "Changed", ifMatch: 0 } }), p({ did: "decl-1" }));
    expect([res.status, (await res.json()).code]).toEqual([409, "REVISION_CONFLICT"]);
    routes[`DELETE ${BASE}/declarations/decl-9`] = { status: 404, body: bk("DECLARATION_NOT_FOUND") };
    const gone = await declarationRow.DELETE(req("/x", "DELETE"), p({ did: "decl-9" }));
    expect([gone.status, (await gone.json()).code]).toEqual([404, "NOT_FOUND"]);
  });
});

describe("premiums and dues (household-scoped backend routes)", () => {
  it("lists, records and deletes premiums", async () => {
    routes[`GET ${BASE}/premiums`] = { status: 200, body: { premiums: [payRow] } };
    routes[`POST ${BASE}/premiums`] = { status: 201, body: payRow };
    routes[`DELETE ${BASE}/premiums/ppay-1`] = { status: 200, body: { deleted: true } };
    const list = await premiums.GET(req("/x?holdingId=holding-1"));
    expect((await list.json()).data.premiums[0].amountBand).toBeUndefined();
    expect(calls.at(-1)).toMatchObject({ method: "GET", url: `${BASE}/premiums?holdingId=holding-1` });
    const pay = { holdingId: "holding-1", amountPaise: 1850000, paidOn: "2026-10-01", channel: "upi", paidVia: "agent", agentName: "Example Agent", agentCode: "A-1" };
    expect((await premiums.POST(req("/x", "POST", { json: pay }))).status).toBe(201);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: `${BASE}/premiums`, body: { holdingId: "holding-1", paidVia: "agent", payerMemberId: null } });
    expect((await premiums.POST(req("/x", "POST", { json: { ...pay, paidVia: "self" } }))).status).toBe(400); // agent only when paidVia is agent
    expect((await premiums.POST(req("/x", "POST", { json: { ...pay, amountPaise: 0 } }))).status).toBe(400);
    expect((await premiumRow.DELETE(req("/x", "DELETE"), p({ pid: "ppay-1" }))).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: `${BASE}/premiums/ppay-1` });
  });
  it("lists and creates dues, then marks one paid", async () => {
    routes[`GET ${BASE}/premium-dues`] = { status: 200, body: { dues: [dueRow] } };
    routes[`POST ${BASE}/premium-dues`] = { status: 201, body: dueRow };
    routes[`POST ${BASE}/premium-dues/pdue-1/pay`] = { status: 200, body: { ...dueRow, state: "paid", paidPaymentId: "ppay-1" } };
    const list = await dues.GET(req("/x?holdingId=holding-1&state=expected"));
    expect((await list.json()).data.dues[0]).toEqual({ id: "pdue-1", holdingId: "holding-1", dueOn: "2026-12-01", amountPaise: 1850000, state: "expected", paidPaymentId: null });
    expect(calls.at(-1)).toMatchObject({ method: "GET", url: `${BASE}/premium-dues?holdingId=holding-1&state=expected` });
    expect((await dues.POST(req("/x", "POST", { json: { holdingId: "holding-1", dueOn: "2026-12-01", amountPaise: 1850000 } }))).status).toBe(201);
    const paid = await duePay.POST(req("/x", "POST", { json: { paymentId: "ppay-1" } }), p({ did: "pdue-1" }));
    expect((await paid.json()).data.state).toBe("paid");
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: `${BASE}/premium-dues/pdue-1/pay`, body: { paymentId: "ppay-1" } });
  });
  it("refuses bad dues input before the backend", async () => {
    expect((await dues.GET(req("/x?state=late"))).status).toBe(400);
    expect((await dues.POST(req("/x", "POST", { json: { holdingId: "holding-1", dueOn: "soon", amountPaise: 1 } }))).status).toBe(400);
    expect((await duePay.POST(req("/x", "POST", { json: {} }), p({ did: "pdue-1" }))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("holdings flag off and consent required", () => {
  const writes: [string, () => Promise<Response>][] = [
    [`POST ${BASE}/declarations`, () => declarations.POST(req("/x", "POST", { json: decl }))],
    [`POST ${BASE}/premiums`, () => premiums.POST(req("/x", "POST", { json: { holdingId: "holding-1", amountPaise: 5, paidOn: "2026-10-01" } }))],
    [`POST ${BASE}/premium-dues`, () => dues.POST(req("/x", "POST", { json: { holdingId: "holding-1", dueOn: "2026-12-01", amountPaise: 5 } }))],
  ];
  it("maps 503 HOLDINGS_DISABLED on every new read and write", async () => {
    const off = { status: 503, body: bk("HOLDINGS_DISABLED") };
    for (const k of ["GET /declarations", "POST /declarations", "PUT /declarations/decl-1", "DELETE /declarations/decl-1", "GET /premiums", "POST /premiums", "DELETE /premiums/ppay-1", "GET /premium-dues", "POST /premium-dues", "POST /premium-dues/pdue-1/pay"]) {
      const [m, path] = k.split(" ");
      routes[`${m} ${BASE}${path}`] = off;
    }
    routes["GET /api/v1/holdings/holding-1/hospitals"] = off;
    const all: Promise<Response>[] = [
      declarations.GET(req("/x")), ...writes.map(([, f]) => f()),
      declarationRow.PUT(req("/x", "PUT", { json: { label: "L" } }), p({ did: "decl-1" })), declarationRow.DELETE(req("/x", "DELETE"), p({ did: "decl-1" })),
      premiums.GET(req("/x")), premiumRow.DELETE(req("/x", "DELETE"), p({ pid: "ppay-1" })), dues.GET(req("/x")),
      duePay.POST(req("/x", "POST", { json: { paymentId: "ppay-1" } }), p({ did: "pdue-1" })),
    ];
    for (const res of await Promise.all(all)) {
      const text = await res.text();
      expect(res.status).toBe(503);
      expect(JSON.parse(text)).toMatchObject({ ok: false, code: "HOLDINGS_DISABLED" });
      expect(text).not.toContain("must not leak");
    }
  });
  it("maps 403 CONSENT_REQUIRED on writes and keeps the session", async () => {
    for (const [k, run] of writes) {
      routes[k] = { status: 403, body: bk("CONSENT_REQUIRED") };
      const res = await run();
      expect([res.status, (await res.json()).code]).toEqual([403, "CONSENT_REQUIRED"]);
    }
    expect(jar.has("kv_session")).toBe(true);
  });
});

describe("no client component calls the backend", () => {
  it("cover views and adapters only call same-origin /api/app paths", () => {
    for (const f of ["src/adapters/covers.ts", "src/components/covers/AddCoverView.tsx", "src/components/covers/DeclarationsView.tsx", "src/components/covers/CoverReviewView.tsx", "src/components/covers/use-holdings.ts"]) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/\/api\/v1\//);
      expect(text, f).not.toMatch(/KNOWVIA_API_URL|server-only|\bUIN\b.*\brender/);
    }
  });
  it("no cover route runs on the edge", () => {
    for (const f of ["src/app/api/app/covers/holdings/route.ts", "src/app/api/app/covers/declarations/route.ts", "src/app/api/app/covers/premiums/route.ts", "src/app/api/app/covers/declarations/[did]/route.ts", "src/app/api/app/covers/premiums/[pid]/route.ts", "src/app/api/app/covers/premium-dues/route.ts", "src/app/api/app/covers/premium-dues/[did]/pay/route.ts", "src/app/api/app/covers/holdings/[id]/documents/[documentId]/route.ts", "src/app/api/app/covers/holdings/[id]/claim-questions/route.ts", "src/app/api/app/covers/holdings/[id]/claim-answers/route.ts", "src/app/api/app/covers/holdings/[id]/cashless-answers/route.ts", "src/server/backend/covers.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/runtime\s*=\s*["']edge["']/);
    }
  });
});

describe("cover memory", () => {
  // Built at runtime so no registry-number-shaped literal sits in the source.
  const uin = ["SYNTH", "00001", "V010101"].join("");
  const markdown = (extra: string[]) => ["# Household Cover Memory", "", "## At a glance", "", "- [Policy A] Example Health Plan 01 [owner statement]", ...extra, ""].join("\n");
  const stubText = (body: string, status = 200, type = "text/markdown; charset=utf-8") =>
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const u = new URL(url);
      calls.push({ url: u.pathname + u.search, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: undefined });
      return new Response(body, { status, headers: { "content-type": type } });
    });
  it("calls the session household's cover-memory path as text, with the bearer token", async () => {
    stubText(markdown([]));
    const res = await coverMemory.GET(req("/api/app/covers/cover-memory"));
    expect(res.status).toBe(200);
    expect((await res.json()).data.markdown).toContain("## At a glance");
    expect(calls.at(-1)).toMatchObject({ url: "/api/v1/households/h1/cover-memory", method: "GET" });
    expect(calls.at(-1)?.headers.authorization).toMatch(/^Bearer tok-/);
  });
  it("drops a '- UIN:' line from the markdown", async () => {
    stubText(markdown([`- UIN: ${uin} [owner statement]`]));
    const { data } = await (await coverMemory.GET(req("/api/app/covers/cover-memory"))).json();
    expect(data.markdown).toContain("Example Health Plan 01");
    expect(data.markdown).not.toMatch(/UIN/);
    expect(data.markdown).not.toContain(uin);
  });
  // Lines copied from the backend's compose shape: inline UIN segment and trailing line anchors.
  const identity = `- [Policy A] Insurer: Synthetic Health. Product: Family Shield. UIN: SYNHLIP00000V000000. Policy number: ****1234. Period: 2026-04-01 to 2027-03-31. Status: ready [owner statement] ^holding:h1.identity`;
  const factLine = "- [Policy A] Room rent limit: 1% of sum insured. [own_pdf, p.2] ^fact:f1";
  it("removes an inline UIN segment and the line anchors, and keeps the rest and the citation", async () => {
    stubText(markdown([identity, factLine]));
    const res = await coverMemory.GET(req("/api/app/covers/cover-memory"));
    expect(res.status).toBe(200);
    const text: string = (await res.json()).data.markdown;
    expect(text).not.toContain("UIN");
    expect(text).not.toContain("SYNHLIP");
    expect(text).not.toContain("^holding:");
    expect(text).not.toContain("^fact:");
    expect(text).toContain("Insurer: Synthetic Health.");
    expect(text).toContain("Policy number: ****1234.");
    expect(text.split("\n").find((l) => l.includes("Room rent limit"))?.endsWith("[own_pdf, p.2]")).toBe(true);
  });
  it("strips the same anchors from the per-holding memory document", async () => {
    stubText(markdown([identity, factLine]));
    const res = await memoryDocument.GET(req("/api/app/covers/holdings/holding-1/memory-document"), H);
    expect(res.status).toBe(200);
    const text: string = (await res.json()).data.markdown;
    expect(text).not.toMatch(/\^(holding|fact):|SYNHLIP|UIN/);
    expect(text).toContain("Policy number: ****1234.");
  });
  it("refuses a body that holds a UIN anywhere else", async () => {
    stubText(markdown([`- [Policy B] Note ${uin}`]));
    const res = await coverMemory.GET(req("/api/app/covers/cover-memory"));
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain(uin);
  });
  it.each([[404, "NOT_FOUND"], [503, "MEMORY_DISABLED"], [503, "HOLDINGS_DISABLED"]])("turns backend %i %s into the same coded error without its words", async (status, code) => {
    stubText(JSON.stringify(bk(code)), status, "application/json");
    const res = await coverMemory.GET(req("/api/app/covers/cover-memory"));
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.code ?? body.error?.code).toBe(code);
    expect(JSON.stringify(body)).not.toContain("must not leak");
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await coverMemory.GET(req("/api/app/covers/cover-memory"))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});

describe("unlink a document, claim prep and cashless answers", () => {
  const catalogue = { "claim.group.copay": { id: "claim.group.copay", prompt: { en: "Do you pay a share of every claim on this cover?", hi: null }, why: { en: "A co-payment is deducted from every claim.", hi: null }, input: { kind: "yes_no_unsure", options: [{ id: "yes", label: { en: "Yes", hi: null } }, { id: "no", label: { en: "No", hi: null } }, { id: "not_sure", label: { en: "Not sure", hi: null } }] }, sensitivity: "money", legalReview: "pending" } };
  const questions = { catalogueVersion: "claim-catalogue/v1", holdingId: "holding-1", questions: [{ questionId: "claim.group.copay", memberId: null }], catalogue };
  const goodAnswer = { questionId: "claim.group.copay", optionIds: ["no"], catalogueVersion: "claim-catalogue/v1" };
  const goodCashless = { hospital: { networkHospitalId: "hosp-1" }, cashless: true };

  it("unlinks with the encoded ids and returns the backend's own result", async () => {
    routes["DELETE /api/v1/holdings/holding-1/documents/doc%3A2"] = { status: 200, body: { holdingId: "holding-1", documentId: "doc:2", unlinked: true, chunks: 4 } };
    const res = await unlinkDoc.DELETE(req("/x", "DELETE"), p({ id: "holding-1", documentId: "doc:2" }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ holdingId: "holding-1", documentId: "doc:2", unlinked: true });
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: "/api/v1/holdings/holding-1/documents/doc%3A2" });
    expect(calls.at(-1)?.headers.authorization).toBe("Bearer tok-secret");
  });
  it("refuses a malformed id with 400 before the backend", async () => {
    for (const bad of ["../x", "a/b", "", "-lead", "x".repeat(200)]) {
      expect((await unlinkDoc.DELETE(req("/x", "DELETE"), p({ id: "holding-1", documentId: bad }))).status, bad).toBe(400);
      expect((await unlinkDoc.DELETE(req("/x", "DELETE"), p({ id: bad, documentId: "doc-2" }))).status, bad).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });
  it("maps the backend's 404 HOLDING_NOT_FOUND on unlink to the app's NOT_FOUND", async () => {
    const res = await unlinkDoc.DELETE(req("/x", "DELETE"), p({ id: "holding-1", documentId: "doc-9" }));
    expect([res.status, (await res.json()).code]).toEqual([404, "NOT_FOUND"]);
  });
  it("lists claim questions with the catalogue wording and keeps only contract fields", async () => {
    routes["GET /api/v1/holdings/holding-1/claim-questions"] = { status: 200, body: questions };
    const res = await claimQuestionsRoute.GET(req("/x"), H);
    const body = (await res.json()).data;
    expect(body.questions).toEqual([{ questionId: "claim.group.copay" }]);
    expect(body.catalogue["claim.group.copay"].prompt).toEqual({ en: "Do you pay a share of every claim on this cover?" });
    expect(JSON.stringify(body)).not.toContain("legalReview");
  });
  it("refuses a claim question response that holds a UIN", async () => {
    routes["GET /api/v1/holdings/holding-1/claim-questions"] = { status: 200, body: { ...questions, catalogue: { x: { ...catalogue["claim.group.copay"], prompt: { en: FAKE_UIN } } } } };
    expect((await claimQuestionsRoute.GET(req("/x"), H)).status).toBe(502);
  });
  it("posts a claim answer unchanged and returns the stored flag", async () => {
    routes["POST /api/v1/holdings/holding-1/claim-answers"] = { status: 200, body: { questionId: "claim.group.copay", status: "user_confirmed", stored: true, followupsActivated: ["a"] } };
    const res = await claimAnswersRoute.POST(req("/x", "POST", { json: goodAnswer }), H);
    expect((await res.json()).data).toEqual({ questionId: "claim.group.copay", status: "user_confirmed", stored: true, followupsActivated: ["a"] });
    expect(calls.at(-1)).toMatchObject({ method: "POST", body: goodAnswer });
  });
  it("refuses an extra key, an empty option list and a non-object body on claim-answers with 400", async () => {
    for (const json of [{ ...goodAnswer, consentGrantId: "g-1" }, { ...goodAnswer, memberId: "m1" }, { ...goodAnswer, optionIds: [] }, { questionId: "q" }, "text"]) {
      expect((await claimAnswersRoute.POST(req("/x", "POST", { json }), H)).status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });
  it("forwards 403 CONSENT_REQUIRED unchanged on both claim writes and keeps the session", async () => {
    routes["POST /api/v1/holdings/holding-1/claim-answers"] = { status: 403, body: bk("CONSENT_REQUIRED") };
    routes["POST /api/v1/holdings/holding-1/cashless-answers"] = { status: 403, body: bk("CONSENT_REQUIRED") };
    for (const res of [await claimAnswersRoute.POST(req("/x", "POST", { json: goodAnswer }), H), await cashlessRoute.POST(req("/x", "POST", { json: goodCashless }), H)]) {
      expect([res.status, (await res.json()).code]).toEqual([403, "CONSENT_REQUIRED"]);
    }
    expect(jar.has("kv_session")).toBe(true);
  });
  it("posts a cashless answer with a network id or a name and returns stored and count", async () => {
    routes["POST /api/v1/holdings/holding-1/cashless-answers"] = { status: 200, body: { stored: true, count: 3, extra: "dropped" } };
    for (const hospital of [{ networkHospitalId: "hosp-1" }, { name: "Example Hospital" }, { networkHospitalId: "hosp-1", name: "Example Hospital" }]) {
      const res = await cashlessRoute.POST(req("/x", "POST", { json: { hospital, cashless: false } }), H);
      expect((await res.json()).data).toEqual({ stored: true, count: 3 });
      expect(calls.at(-1)?.body).toEqual({ hospital, cashless: false });
    }
  });
  it("refuses cashless bodies with neither hospital field, an extra key at either level, or a non-boolean", async () => {
    for (const json of [{ hospital: {}, cashless: true }, { hospital: { name: "   " }, cashless: true }, { hospital: { networkHospitalId: "h", address: "x" }, cashless: true }, { ...goodCashless, consentGrantId: "g" }, { hospital: { networkHospitalId: "bad id" }, cashless: true }, { hospital: { name: "n".repeat(81) }, cashless: true }, { hospital: { networkHospitalId: "h" }, cashless: "yes" }, { cashless: true }]) {
      expect((await cashlessRoute.POST(req("/x", "POST", { json }), H)).status, JSON.stringify(json)).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });
  it("answers 401 without a session and 403 without the app marker", async () => {
    jar.delete("kv_session");
    expect((await claimQuestionsRoute.GET(req("/x"), H)).status).toBe(401);
    expect((await claimAnswersRoute.POST(req("/x", "POST", { json: goodAnswer, marker: false }), H)).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});
