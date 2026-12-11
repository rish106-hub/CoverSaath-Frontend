import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal, sealValue, openValue } from "@/server/backend/session";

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

import * as docs from "@/app/api/app/documents/route";
import * as consent from "@/app/api/app/documents/consent/route";
import * as one from "@/app/api/app/documents/[id]/route";
import * as chatConsent from "@/app/api/app/chat/consent/route";
import * as advance from "@/app/api/app/documents/[id]/advance/route";
import { checkPdfUpload, mapDocFailure, DOCS_COOKIE } from "@/server/backend/documents";
import { MAX_UPLOAD_BYTES } from "@/adapters/documents-contract";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body: unknown };
let calls: Call[];
let routes: Record<string, Reply | (() => Reply)>;
let down = false;

const pdf = (n = 64) => {
  const b = new Uint8Array(n);
  b.set(new TextEncoder().encode("%PDF-1.7\n"));
  return b;
};
const req = (path: string, method = "GET", o: { body?: BodyInit; headers?: Record<string, string> } = {}) =>
  new Request(`http://app.test${path}`, { method, headers: { host: "app.test", "x-knowvia-app": "1", ...o.headers }, body: o.body });
const upload = (bytes: Uint8Array = pdf(), headers: Record<string, string> = {}) =>
  req("/api/app/documents", "POST", {
    body: bytes as unknown as BodyInit,
    headers: { "content-type": "application/pdf", "x-filename": encodeURIComponent("my policy.pdf"), "x-document-kind": "policy_wording", "x-policy-type": "personal_health", "idempotency-key": "key-12345678", ...headers },
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const DOC = { id: "doc-1", documentKind: "policy_wording", byteSize: 64, status: "accepted", uploadedAt: new Date().toISOString() };
const bk = (code: string) => ({ error: { code, message: "backend words that must not leak" } });

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  calls = [];
  down = false;
  routes = {
    "POST /api/v1/cases": { status: 201, body: { id: "case-1", status: "created", revision: "r0" } },
    "POST /api/v1/cases/case-1/transitions": () => {
      const body = calls[calls.length - 1].body as { toStatus: string; expectedRevision: string };
      const n = Number(body.expectedRevision.slice(1)) + 1;
      return { status: 200, body: { id: "case-1", status: body.toStatus, revision: `r${n}` } };
    },
    "POST /api/v1/consents": { status: 201, body: { id: "consent-1" } },
    "POST /api/v1/cases/case-1/documents": { status: 201, body: { document: DOC } },
    "GET /api/v1/cases/case-1/documents": { status: 200, body: { caseId: "case-1", documents: [DOC] } },
    "GET /api/v1/documents/doc-1": { status: 200, body: DOC },
    "POST /api/v1/documents/doc-1/ocr-jobs": { status: 200, body: { job: { status: "succeeded", errorCode: null } } },
    "POST /api/v1/cases/case-1/analysis-runs": { status: 202, body: { id: "run-1" } },
    "POST /api/v1/documents/doc-1/structuring-runs": { status: 200, body: { structuring: { status: "finished", evidenceOutcome: "complete" } } },
    "DELETE /api/v1/documents/doc-1": { status: 200, body: { document: { ...DOC, status: "deleted" } } },
    "POST /api/v1/consents/consent-1/revoke": { status: 200, body: {} },
    // Withdrawal lists the household's grants to find chat grants the cookie does not know; none by default.
    "GET /api/v1/households/h1/consents": { status: 200, body: { householdId: "h1", consents: [], truncated: false } },
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (down) throw new TypeError("network");
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push({ url: u.pathname, method, headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const r = routes[`${method} ${u.pathname}`];
    const reply = typeof r === "function" ? r() : r ?? { status: 404, body: bk("CASE_NOT_FOUND") };
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

const grant = () => consent.POST(req("/api/app/documents/consent", "POST", { body: JSON.stringify({ accept: true, requestId: "req-12345678" }), headers: { "content-type": "application/json" } }));

describe("consent", () => {
  it("creates the exact collect grant with an idempotency key and the session's adult", async () => {
    const res = await grant();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, consent: true });
    const c = calls[0];
    expect(c.url).toBe("/api/v1/consents");
    expect(c.headers["idempotency-key"]).toBe("collect-req-12345678");
    expect(c.headers.authorization).toBe("Bearer tok-secret");
    expect(c.body).toMatchObject({
      householdId: "h1", subjectAdultId: "adult1", purpose: "document_processing",
      scopes: [{ resourceType: "document", resourceId: null, action: "collect", dataCategory: "insurance_document" }],
    });
    expect(jar.has(DOCS_COOKIE)).toBe(true);
  });
  it("refuses a bad body and a session without an adult id", async () => {
    const bad = await consent.POST(req("/api/app/documents/consent", "POST", { body: JSON.stringify({ accept: false }), headers: { "content-type": "application/json" } }));
    expect(bad.status).toBe(400);
    jar.set("kv_session", seal({ t: "t", h: "h1", m: "m1", exp: Date.now() + 60_000 }, SECRET));
    expect((await grant()).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("revokes every grant and clears the document state", async () => {
    await grant();
    const res = await consent.DELETE(req("/api/app/documents/consent", "DELETE"));
    expect(res.status).toBe(200);
    expect(calls.at(-1)?.url).toBe("/api/v1/consents/consent-1/revoke");
    const list = await (await docs.GET(req("/api/app/documents"))).json();
    expect(list.consent).toBe(false);
  });
  it("keeps a grant it could not revoke and says so", async () => {
    await grant();
    routes["POST /api/v1/consents/consent-1/revoke"] = { status: 503, body: null };
    const res = await consent.DELETE(req("/api/app/documents/consent", "DELETE"));
    expect(res.status).toBe(502);
    expect((await res.json()).retryable).toBe(true);
    routes["POST /api/v1/consents/consent-1/revoke"] = { status: 200, body: {} };
    const again = await consent.DELETE(req("/api/app/documents/consent", "DELETE"));
    expect(again.status).toBe(200);
  });
});

describe("upload", () => {
  it("refuses without consent and never calls the backend", async () => {
    const res = await docs.POST(upload());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("CONSENT_REQUIRED");
    expect(calls).toHaveLength(0);
  });
  it("creates the case once, forwards the bytes with the grant, kind, key and name", async () => {
    await grant();
    calls = [];
    const res = await docs.POST(upload());
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.document.steps).toMatchObject({ uploaded: "done", scanned: "done" });
    expect(JSON.stringify(body)).not.toContain("tok-secret");
    const up = calls.find((c) => c.url.endsWith("/documents") && c.method === "POST")!;
    expect(up.headers).toMatchObject({ "x-consent-grant-id": "consent-1", "x-document-kind": "policy_wording", "idempotency-key": "key-12345678", "x-filename": "my%20policy.pdf", "content-type": "application/pdf" });
    expect(calls.filter((c) => c.url === "/api/v1/cases")).toHaveLength(1);
    calls = [];
    await docs.POST(upload(pdf(65), { "idempotency-key": "key-87654321" }));
    expect(calls.filter((c) => c.url === "/api/v1/cases")).toHaveLength(0);
  });
  it("rejects a non-PDF type, wrong signature, empty and oversize files before the backend", async () => {
    await grant();
    calls = [];
    expect((await docs.POST(upload(pdf(), { "content-type": "image/png" }))).status).toBe(415);
    const text = new TextEncoder().encode("not a pdf at all");
    const wrong = await docs.POST(upload(text));
    expect(wrong.status).toBe(415);
    expect((await wrong.json()).code).toBe("FILE_TYPE_INVALID");
    expect((await (await docs.POST(upload(new Uint8Array(0)))).json()).code).toBe("FILE_EMPTY");
    const big = await docs.POST(upload(pdf(MAX_UPLOAD_BYTES + 1)));
    expect(big.status).toBe(413);
    expect((await big.json()).code).toBe("FILE_TOO_LARGE");
    const declared = await docs.POST(upload(pdf(), { "content-length": String(MAX_UPLOAD_BYTES + 10) }));
    expect(declared.status).toBe(413);
    expect(calls).toHaveLength(0);
  });
  it("sends the policy type when it creates the case and keeps it for later uploads", async () => {
    await grant();
    calls = [];
    await docs.POST(upload(pdf(), { "x-policy-type": "term_life" }));
    const made = calls.find((c) => c.url === "/api/v1/cases")!;
    expect(made.body).toEqual({ householdId: "h1", triggerType: "user_requested_review", policyType: "term_life" });
    calls = [];
    await docs.POST(upload(pdf(65), { "idempotency-key": "key-87654321", "x-policy-type": "other" }));
    expect(calls.filter((c) => c.url === "/api/v1/cases")).toHaveLength(0);
    const listed = await (await docs.GET(req("/api/app/documents"))).json();
    expect(listed.policyType).toBe("term_life");
  });
  it("requires a known policy type before anything reaches the backend", async () => {
    await grant();
    calls = [];
    for (const value of [undefined, "", "life", "TERM_LIFE"]) {
      const res = await docs.POST(upload(pdf(), { "x-policy-type": value as string }));
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("INVALID_INPUT");
    }
    expect(calls).toHaveLength(0);
  });
  it("forwards a member e-card to the backend with kind member_card", async () => {
    await grant();
    calls = [];
    const res = await docs.POST(upload(pdf(), { "x-document-kind": "member_card", "idempotency-key": "key-ecard-0001" }));
    expect(res.status).toBe(201);
    const up = calls.find((c) => c.url.endsWith("/documents") && c.method === "POST")!;
    expect(up.headers).toMatchObject({ "x-document-kind": "member_card" });
  });
  it("rejects an unknown kind and a bad key", async () => {
    await grant();
    expect((await docs.POST(upload(pdf(), { "x-document-kind": "id_card" }))).status).toBe(400);
    expect((await docs.POST(upload(pdf(), { "x-document-kind": "medical_record" }))).status).toBe(400);
    expect((await docs.POST(upload(pdf(), { "idempotency-key": "short" }))).status).toBe(400);
  });
  it("maps backend codes to client-safe codes without leaking backend words", async () => {
    await grant();
    const cases: [number, string, string, number][] = [
      [409, "DUPLICATE_DOCUMENT", "DUPLICATE_DOCUMENT", 409],
      [422, "PDF_PASSWORD_REQUIRED", "PDF_PROTECTED", 422],
      [422, "PDF_ACTIVE_CONTENT", "PDF_ACTIVE_CONTENT", 422],
      [422, "PDF_STRUCTURE_INVALID", "PDF_UNREADABLE", 422],
      [422, "PDF_PAGE_LIMIT", "PDF_TOO_LONG", 422],
      [422, "PDF_RESOURCE_LIMIT", "PDF_TOO_COMPLEX", 422],
      [422, "PDF_UNSUPPORTED_ENCODING", "PDF_TOO_COMPLEX", 422],
      [429, "PDF_INSPECTION_BUSY", "BACKEND_BUSY", 429],
      [400, "EMPTY_FILE", "FILE_EMPTY", 400],
      [400, "MIME_MISMATCH", "FILE_TYPE_INVALID", 415],
      [503, "DOCUMENT_STORAGE_NOT_CONFIGURED", "UPLOAD_UNAVAILABLE", 503],
      [429, "UPLOAD_CAPACITY_REACHED", "RATE_LIMITED", 429],
    ];
    for (const [status, backend, code, out] of cases) {
      routes["POST /api/v1/cases/case-1/documents"] = { status, body: bk(backend) };
      const res = await docs.POST(upload());
      expect(res.status).toBe(out);
      const text = await res.text();
      expect(JSON.parse(text).code).toBe(code);
      expect(text).not.toContain("backend words");
    }
  });
  it("forgets a grant the backend refuses, so the page asks again", async () => {
    await grant();
    routes["POST /api/v1/cases/case-1/documents"] = { status: 403, body: bk("ACTIVE_CONSENT_REQUIRED") };
    expect((await (await docs.POST(upload())).json()).code).toBe("CONSENT_REQUIRED");
    expect((await (await docs.GET(req("/api/app/documents"))).json()).consent).toBe(false);
  });
  it("answers a coded retryable error when the backend is down", async () => {
    await grant();
    down = true;
    const res = await docs.POST(upload());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, code: "BACKEND_UNREACHABLE", retryable: true });
  });
  it("needs the app header and a session", async () => {
    const noHeader = new Request("http://app.test/api/app/documents", { method: "POST", headers: { host: "app.test", "content-type": "application/pdf" }, body: pdf() as unknown as BodyInit });
    expect((await docs.POST(noHeader)).status).toBe(403);
    jar.delete("kv_session");
    expect((await docs.POST(upload())).status).toBe(401);
  });
});

describe("status, advance, delete", () => {
  it("lists documents and derives the steps", async () => {
    await grant();
    await docs.POST(upload());
    const list = await (await docs.GET(req("/api/app/documents"))).json();
    expect(list.consent).toBe(true);
    expect(list.documents[0]).toMatchObject({ id: "doc-1", steps: { scanned: "done", reading: "active" }, busy: true });
  });
  it("lists nothing before a case exists", async () => {
    expect(await (await docs.GET(req("/api/app/documents"))).json()).toEqual({ ok: true, consent: false, documents: [], largeUpload: false, policyType: null });
  });
  it("waits while the scan is pending and marks the file quarantined when the scan does not come", async () => {
    await grant();
    await docs.POST(upload());
    routes["GET /api/v1/documents/doc-1"] = { status: 200, body: { ...DOC, status: "received_pending_checks" } };
    const early = await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json();
    expect(early.document.steps.scanned).toBe("active");
    expect(calls.some((c) => c.url.includes("ocr-jobs"))).toBe(false);
    routes["GET /api/v1/documents/doc-1"] = { status: 200, body: { ...DOC, status: "received_pending_checks", uploadedAt: new Date(Date.now() - 10 * 60_000).toISOString() } };
    const late = await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json();
    expect(late.document).toMatchObject({ note: "QUARANTINED", steps: { scanned: "unavailable" } });
  });
  it("reads, then structures, then is done", async () => {
    await grant();
    await docs.POST(upload());
    calls = [];
    const res = await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    const d = (await res.json()).document;
    expect(d.steps).toEqual({ uploaded: "done", scanned: "done", reading: "done", structured: "done" });
    expect(d.busy).toBe(false);
    const ocrGrant = calls.find((c) => c.url === "/api/v1/consents" && (c.body as { grantedToActor?: string }).grantedToActor === "sarvam")!;
    expect(ocrGrant.body).toMatchObject({ scopes: [{ resourceType: "document", resourceId: "doc-1", action: "derive", recipient: "sarvam" }] });
    const gemini = calls.find((c) => c.url === "/api/v1/consents" && (c.body as { grantedToActor?: string }).grantedToActor === "google-gemini")!;
    expect(gemini.body).toMatchObject({ scopes: [{ resourceId: "doc-1", recipient: "google-gemini" }] });
    expect(calls.find((c) => c.url.endsWith("structuring-runs"))?.body).toMatchObject({ workflowRunId: "run-1", restart: false });
  });
  it("shows reading as running while the OCR job is, and does not repeat finished work", async () => {
    await grant();
    await docs.POST(upload());
    routes["POST /api/v1/documents/doc-1/ocr-jobs"] = { status: 202, body: { job: { status: "running", errorCode: null } } };
    const r1 = (await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json()).document;
    expect(r1.steps.reading).toBe("active");
    routes["POST /api/v1/documents/doc-1/ocr-jobs"] = { status: 200, body: { job: { status: "succeeded", errorCode: null } } };
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(calls.filter((c) => c.url.includes("ocr-jobs"))).toHaveLength(0);
  });
  it("marks reading unavailable when the provider is off, and retries on request", async () => {
    await grant();
    await docs.POST(upload());
    routes["POST /api/v1/documents/doc-1/ocr-jobs"] = { status: 503, body: bk("OCR_PROVIDER_DISABLED") };
    const d = (await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json()).document;
    expect(d).toMatchObject({ note: "READING_UNAVAILABLE", steps: { reading: "unavailable" }, busy: false });
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(calls.filter((c) => c.url.includes("ocr-jobs"))).toHaveLength(0);
    routes["POST /api/v1/documents/doc-1/ocr-jobs"] = { status: 200, body: { job: { status: "failed", errorCode: "OCR_PROVIDER_FAILED" } } };
    const retried = (await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST", { body: JSON.stringify({ retry: true }), headers: { "content-type": "application/json" } }), params("doc-1"))).json()).document;
    expect(retried.note).toBe("READING_FAILED");
    expect(calls.find((c) => c.url.includes("ocr-jobs"))?.body).toMatchObject({ retryFailed: true });
  });
  it("keeps the reading when structuring is not available", async () => {
    await grant();
    await docs.POST(upload());
    routes["POST /api/v1/documents/doc-1/structuring-runs"] = { status: 503, body: bk("STRUCTURING_DISABLED") };
    const d = (await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json()).document;
    expect(d.steps).toMatchObject({ reading: "done", structured: "unavailable" });
    expect(d.note).toBe("STRUCTURING_UNAVAILABLE");
  });
  it("refuses to read without consent", async () => {
    const res = await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("CONSENT_REQUIRED");
    expect(calls.some((c) => c.url.includes("ocr-jobs"))).toBe(false);
  });
  it("answers 404 for another household's or a missing document, with no backend words", async () => {
    await grant();
    routes["GET /api/v1/documents/other"] = { status: 404, body: bk("DOCUMENT_NOT_FOUND") };
    for (const call of [
      () => one.GET(req("/api/app/documents/other"), params("other")),
      () => one.DELETE(req("/api/app/documents/other", "DELETE"), params("other")),
      () => advance.POST(req("/api/app/documents/other/advance", "POST"), params("other")),
    ]) {
      const res = await call();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ ok: false, code: "NOT_FOUND", retryable: false });
    }
  });
  it("rejects an odd document id before the backend", async () => {
    const res = await one.GET(req("/api/app/documents/x"), params("../etc"));
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
  it("deletes a document and forgets its progress", async () => {
    await grant();
    await docs.POST(upload());
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    const res = await one.DELETE(req("/api/app/documents/doc-1", "DELETE"), params("doc-1"));
    expect(res.status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: "/api/v1/documents/doc-1" });
  });
});

const dropViewGrant = () => {
  const st = openValue<{ exp: number; v?: string }>(jar.get(DOCS_COOKIE), SECRET)!;
  jar.set(DOCS_COOKIE, sealValue({ ...st, v: undefined }, SECRET));
};

describe("case read grant (backend gates case reads on its own consent)", () => {
  const viewGrants = () => calls.filter((c) => c.url === "/api/v1/consents" && (c.body as { scopes: { resourceType: string }[] }).scopes[0].resourceType === "case" && (c.body as { scopes: { action: string }[] }).scopes[0].action === "read");
  it("makes the exact read grant right after the case is created, once", async () => {
    await grant();
    await docs.POST(upload());
    const g = viewGrants();
    expect(g).toHaveLength(1);
    expect(g[0].body).toMatchObject({
      householdId: "h1", subjectAdultId: "adult1", purpose: "document_processing",
      scopes: [{ resourceType: "case", resourceId: "case-1", action: "read", dataCategory: "source_pack_metadata", recipient: "adult1" }],
    });
    expect(g[0].headers["idempotency-key"]).toMatch(/^view-case-1-/);
    expect(calls.findIndex((c) => c.url === "/api/v1/cases")).toBeLessThan(calls.findIndex((c) => c === g[0]));
    await docs.POST(upload(pdf(65), { "idempotency-key": "key-87654321" }));
    await docs.GET(req("/api/app/documents"));
    expect(viewGrants()).toHaveLength(1);
  });
  it("makes it lazily for a case that predates it, before the first list", async () => {
    await grant();
    await docs.POST(upload());
    dropViewGrant();
    calls = [];
    const res = await docs.GET(req("/api/app/documents"));
    expect(res.status).toBe(200);
    expect(viewGrants()).toHaveLength(1);
    expect(calls.findIndex((c) => c.method === "POST")).toBeLessThan(calls.findIndex((c) => c.method === "GET"));
  });
  it("renews the grant once when the backend still answers field access required, then lists", async () => {
    await grant();
    await docs.POST(upload());
    let n = 0;
    routes["GET /api/v1/cases/case-1/documents"] = () => (n++ === 0 ? { status: 403, body: bk("FIELD_ACCESS_REQUIRED") } : { status: 200, body: { caseId: "case-1", documents: [DOC] } });
    const res = await docs.GET(req("/api/app/documents"));
    expect(res.status).toBe(200);
    expect((await res.json()).documents).toHaveLength(1);
    expect(viewGrants()).toHaveLength(2);
  });
  it("gives a coded consent error, not a loop, when the renewed grant is refused too", async () => {
    await grant();
    await docs.POST(upload());
    routes["GET /api/v1/cases/case-1/documents"] = { status: 403, body: bk("FIELD_ACCESS_REQUIRED") };
    const res = await docs.GET(req("/api/app/documents"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("CONSENT_REQUIRED");
    expect(viewGrants()).toHaveLength(2);
  });
  it("advance gets the document through the read grant too", async () => {
    await grant();
    await docs.POST(upload());
    dropViewGrant();
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(viewGrants()).toHaveLength(1);
  });
  it("revokes the read grant with the others on withdrawal", async () => {
    await grant();
    await docs.POST(upload());
    routes["POST /api/v1/consents"] = (() => { let i = 0; return () => ({ status: 201, body: { id: `consent-${++i}` } }); })();
    jar.clear();
    jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
    await grant();
    await docs.POST(upload());
    for (const id of ["consent-1", "consent-2"]) routes[`POST /api/v1/consents/${id}/revoke`] = { status: 200, body: {} };
    calls = [];
    await consent.DELETE(req("/api/app/documents/consent", "DELETE"));
    expect(calls.filter((c) => c.url.endsWith("/revoke")).map((c) => c.url)).toEqual(["/api/v1/consents/consent-1/revoke", "/api/v1/consents/consent-2/revoke"]);
  });
});

describe("case moves to processing before the analysis run (R0.0)", () => {
  const transitions = () => calls.filter((c) => c.url === "/api/v1/cases/case-1/transitions");
  const order = (url: string) => calls.findIndex((c) => c.url === url);
  it("walks created -> collecting -> processing with each returned revision, then starts the run", async () => {
    await grant();
    await docs.POST(upload());
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(transitions().map((c) => c.body)).toEqual([
      { toStatus: "collecting", expectedRevision: "r0" },
      { toStatus: "processing", expectedRevision: "r1" },
    ]);
    expect(order("/api/v1/cases/case-1/transitions")).toBeLessThan(order("/api/v1/cases/case-1/analysis-runs"));
  });
  it("does not transition again on later polls", async () => {
    await grant();
    await docs.POST(upload());
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(transitions()).toHaveLength(0);
    expect(calls.filter((c) => c.url.endsWith("analysis-runs"))).toHaveLength(0);
  });
  it("stops with a final state, not a loop, when the backend still says the case is not ready", async () => {
    routes["POST /api/v1/cases/case-1/analysis-runs"] = { status: 409, body: bk("CASE_NOT_READY_FOR_ANALYSIS") };
    await grant();
    await docs.POST(upload());
    const res = await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    const d = (await res.json()).document;
    expect(d.steps.structured).toBe("unavailable");
    expect(d.busy).toBe(false);
    expect(JSON.stringify(d)).not.toContain("backend words");
  });
  it("forgets the revision on a stale answer so the next poll can try again, and does not mark structuring final", async () => {
    routes["POST /api/v1/cases/case-1/transitions"] = { status: 409, body: bk("STALE_REVISION") };
    await grant();
    await docs.POST(upload());
    const res = await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "NOT_READY", retryable: true });
    const st = openValue<{ exp: number; rv?: string; cs?: string; d: Record<string, { t?: string }> }>(jar.get(DOCS_COOKIE), SECRET)!;
    expect(st.rv).toBeUndefined();
    expect(st.d["doc-1"]?.t).not.toBe("unavailable");
  });
  it("reads a case made before the revision was kept, once, then moves it", async () => {
    await grant();
    await docs.POST(upload());
    const st = openValue<{ exp: number; rv?: string; cs?: string }>(jar.get(DOCS_COOKIE), SECRET)!;
    delete st.rv;
    delete st.cs;
    jar.set(DOCS_COOKIE, sealValue(st, SECRET));
    routes["GET /api/v1/cases/case-1"] = { status: 200, body: { id: "case-1", status: "collecting", revision: "r5" } };
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(calls.filter((c) => c.method === "GET" && c.url === "/api/v1/cases/case-1")).toHaveLength(1);
    expect(transitions().map((c) => c.body)).toEqual([{ toStatus: "processing", expectedRevision: "r5" }]);
  });
});

describe("structuring needs a restart after a failed attempt", () => {
  it("shows the step as failed (no endless polling) and sends restart only on retry", async () => {
    routes["POST /api/v1/documents/doc-1/structuring-runs"] = { status: 409, body: bk("STRUCTURING_RESTART_REQUIRED") };
    await grant();
    await docs.POST(upload());
    const first = await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    const d = (await first.json()).document;
    expect(d.steps.structured).toBe("failed");
    expect(d.busy).toBe(false);
    expect(d.note).toBe("STRUCTURING_FAILED");
    routes["POST /api/v1/documents/doc-1/structuring-runs"] = { status: 200, body: { structuring: { status: "running" } } };
    calls = [];
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST", { body: JSON.stringify({ retry: true }), headers: { "content-type": "application/json" } }), params("doc-1"));
    expect(calls.find((c) => c.url.endsWith("structuring-runs"))?.body).toMatchObject({ restart: true });
  });
});

describe("structuring failure reason", () => {
  const restartBody = (priorErrorCode?: string) => ({ error: { code: "STRUCTURING_RESTART_REQUIRED", message: "backend words that must not leak", priorErrorCode } });
  const advanceOnce = async () => {
    await grant();
    await docs.POST(upload());
    return (await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json()).document;
  };
  it.each(["STRUCTURING_PROVIDER_QUOTA", "STRUCTURING_PROVIDER_UNAVAILABLE", "STRUCTURING_PROVIDER_AUTH", "STRUCTURING_BUDGET_REFUSED"])("%s shows provider-down copy with no retry note", async (code) => {
    routes["POST /api/v1/documents/doc-1/structuring-runs"] = { status: 409, body: restartBody(code) };
    const d = await advanceOnce();
    expect(d.steps.structured).toBe("failed");
    expect(d.busy).toBe(false);
    expect(d.note).toBe("STRUCTURING_PROVIDER_DOWN");
    expect(JSON.stringify(d)).not.toContain("backend words");
  });
  it.each([undefined, "STRUCTURING_FAILED", "quota exceeded key AIza", "STRUCTURING_EVIDENCE_INSUFFICIENT"])("keeps the plain failed note for %s", async (code) => {
    routes["POST /api/v1/documents/doc-1/structuring-runs"] = { status: 409, body: restartBody(code) };
    const d = await advanceOnce();
    expect(d.note).toBe("STRUCTURING_FAILED");
    expect(d.why).toBe("other");
  });
});

describe("OCR refresh", () => {
  it("refreshes a submitted job so the step can finish", async () => {
    await grant();
    await docs.POST(upload());
    routes["POST /api/v1/documents/doc-1/ocr-jobs"] = { status: 202, body: { job: { id: "ocr-1", status: "submitted", errorCode: null } } };
    routes["POST /api/v1/ocr-jobs/ocr-1/refresh"] = { status: 200, body: { job: { id: "ocr-1", status: "succeeded", errorCode: null } } };
    calls = [];
    const d = (await (await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"))).json()).document;
    expect(calls.find((c) => c.url === "/api/v1/ocr-jobs/ocr-1/refresh")?.body).toMatchObject({ consentGrantId: "consent-1" });
    expect(d.steps.reading).toBe("done");
  });
  it("keeps reading while the provider is busy on refresh", async () => {
    await grant();
    await docs.POST(upload());
    routes["POST /api/v1/documents/doc-1/ocr-jobs"] = { status: 202, body: { job: { id: "ocr-1", status: "processing", errorCode: null } } };
    routes["POST /api/v1/ocr-jobs/ocr-1/refresh"] = { status: 503, body: null };
    const res = await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), params("doc-1"));
    expect(res.status).toBe(200);
    expect((await res.json()).document.steps.reading).toBe("active");
  });
});

describe("helpers", () => {
  it("checkPdfUpload accepts a PDF with a charset parameter", () => {
    expect(() => checkPdfUpload({ contentType: "application/pdf; charset=binary", declaredLength: 10, bytes: pdf() })).not.toThrow();
  });
  it("mapDocFailure falls back by status and never copies backend text", () => {
    expect(mapDocFailure(404, null).code).toBe("NOT_FOUND");
    expect(mapDocFailure(401, null).code).toBe("UNAUTHENTICATED");
    expect(mapDocFailure(500, bk("X_Y")).retryable).toBe(true);
    expect(mapDocFailure(409, bk("DOCUMENT_NOT_OCR_READY")).code).toBe("NOT_READY");
  });
  it("ignores state sealed for another household", async () => {
    await grant();
    jar.set("kv_session", seal({ t: "tok-secret", h: "h2", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
    expect((await (await docs.GET(req("/api/app/documents"))).json()).consent).toBe(false);
  });
});

describe("rebuilding state from the backend when kv_docs is empty", () => {
  const sc = (resourceType: string, resourceId: string | null, action: string, dataCategory: string, recipient: string | null = null) => ({ resourceType, resourceId, action, dataCategory, recipient });
  const grants = [
    { id: "chat-old", purpose: "coverage_reconstruction", status: "revoked", scopes: [sc("household", null, "derive", "insurance_question", "gemini")] },
    { id: "chat-1", purpose: "coverage_reconstruction", status: "active", scopes: [sc("household", null, "derive", "insurance_question", "gemini"), sc("household", null, "derive", "insurance_question", "anthropic"), sc("household", null, "derive", "insurance_question", "openai"), sc("household", null, "derive", "insurance_question", "voyage")] },
    { id: "view-1", purpose: "document_processing", status: "active", scopes: [sc("case", "case-1", "read", "source_pack_metadata", "adult1")] },
    { id: "collect-1", purpose: "document_processing", status: "active", scopes: [sc("document", null, "collect", "insurance_document")] },
  ];
  beforeEach(() => {
    routes["GET /api/v1/households/h1/cases"] = { status: 200, body: { householdId: "h1", cases: [{ id: "case-2", policyType: "personal_health", status: "closed" }, { id: "case-1", policyType: "personal_health", status: "collecting" }], truncated: false } };
    routes["GET /api/v1/households/h1/consents"] = { status: 200, body: { householdId: "h1", consents: grants, truncated: false } };
  });

  it("brings back the case, the consent and the documents without a new grant", async () => {
    expect(jar.has(DOCS_COOKIE)).toBe(false);
    const list = await (await docs.GET(req("/api/app/documents"))).json();
    expect(list).toMatchObject({ ok: true, consent: true, policyType: "personal_health" });
    expect(list.documents).toHaveLength(1);
    expect(calls.some((c) => c.method === "POST" && c.url === "/api/v1/consents")).toBe(false);
    expect(calls.find((c) => c.url === "/api/v1/cases/case-1/documents")?.url).toBeDefined();
  });
  it("falls back to the empty state when the lists cannot be read", async () => {
    routes["GET /api/v1/households/h1/cases"] = { status: 503, body: null };
    const list = await (await docs.GET(req("/api/app/documents"))).json();
    expect(list).toMatchObject({ ok: true, consent: false, documents: [] });
  });
  it("does not call the lists when the cookie already holds state", async () => {
    await grant();
    calls.length = 0;
    await docs.GET(req("/api/app/documents"));
    expect(calls.some((c) => c.url.endsWith("/cases") || c.url.endsWith("/consents"))).toBe(false);
  });
  it("finds an existing chat grant before asking again, and makes no new grant", async () => {
    jar.set(DOCS_COOKIE, sealValue({ h: "h1", exp: Date.now() + 60_000, d: {}, g: "collect-1" }, SECRET));
    const res = await (await chatConsent.GET(req("/api/app/chat/consent"))).json();
    expect(res).toMatchObject({ ok: true, consent: true });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(openValue<{ exp: number; ch?: string }>(jar.get(DOCS_COOKIE), SECRET)?.ch).toBe("chat-1");
  });
  it("reports no chat consent when the backend holds none that is active", async () => {
    jar.set(DOCS_COOKIE, sealValue({ h: "h1", exp: Date.now() + 60_000, d: {}, g: "collect-1" }, SECRET));
    routes["GET /api/v1/households/h1/consents"] = { status: 200, body: { householdId: "h1", consents: [grants[0]], truncated: false } };
    expect((await (await chatConsent.GET(req("/api/app/chat/consent"))).json()).consent).toBe(false);
  });
});
