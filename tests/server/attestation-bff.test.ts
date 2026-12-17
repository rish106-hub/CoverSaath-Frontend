import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

// N3 attestation BFF, N6 coded refusal, N7 every consent grant records its notice version.
const SECRET = "s".repeat(40);
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => ({ host: "app.test" })[n.toLowerCase()] ?? null }),
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
  }),
}));

import * as attestation from "@/app/api/app/attestation/route";
import * as docs from "@/app/api/app/documents/route";
import * as consent from "@/app/api/app/documents/consent/route";
import * as chatConsent from "@/app/api/app/chat/consent/route";
import * as advance from "@/app/api/app/documents/[id]/advance/route";
import * as questions from "@/app/api/app/cases/[caseId]/questions/route";
import * as analyticsConsent from "@/app/api/app/analytics/consent/route";
import * as voiceConsent from "@/app/api/app/voice/consent/route";
import { mapDocFailure } from "@/server/backend/documents";
import { ANALYTICS_NOTICE_VERSION, CHAT_NOTICE_VERSION, DOCUMENT_NOTICE_VERSION } from "@/lib/privacy-notice";
import { FALLBACK_NOTICE_VERSION, VOICE_NOTICE_VERSION } from "@/agent/voice-gnani";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body: unknown };
let calls: Call[];
let routes: Record<string, Reply | (() => Reply)>;

const bk = (code: string) => ({ error: { code, message: "backend words that must not leak" } });
const DOC = { id: "doc-1", documentKind: "policy_wording", byteSize: 64, status: "accepted", uploadedAt: new Date().toISOString() };
const req = (path: string, method = "GET", o: { json?: unknown; body?: BodyInit; headers?: Record<string, string> } = {}) =>
  new Request(`http://app.test${path}`, {
    method,
    headers: { host: "app.test", "x-knowvia-app": "1", ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...o.headers },
    body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
  });
const signIn = (extra: Record<string, unknown> = {}) => jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000, ...extra }, SECRET));
const pdf = () => {
  const b = new Uint8Array(64);
  b.set(new TextEncoder().encode("%PDF-1.7\n"));
  return b;
};

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  process.env.NEXT_PUBLIC_ADAPTERS = "mock"; // lets a demo session be read, so the demo paths are exercised
  jar.clear();
  signIn();
  calls = [];
  routes = {
    "GET /api/v1/notice-acceptances": { status: 200, body: { kind: "adult_attestation", accepted: false, version: null } },
    "POST /api/v1/notice-acceptances": { status: 200, body: { kind: "adult_attestation", version: "adult-v1", accepted: true } },
    "POST /api/v1/cases": { status: 201, body: { id: "case-1", status: "created", revision: "r0" } },
    // The case walks forward one step per transition, as the backend does; a fixed answer would make the BFF loop.
    "POST /api/v1/cases/case-1/transitions": () => {
      const body = calls[calls.length - 1]!.body as { toStatus: string; expectedRevision: string };
      return { status: 200, body: { id: "case-1", status: body.toStatus, revision: `r${Number(body.expectedRevision.slice(1)) + 1}` } };
    },
    "POST /api/v1/consents": { status: 201, body: { id: "consent-1" } },
    "POST /api/v1/cases/case-1/documents": { status: 201, body: { document: DOC } },
    "GET /api/v1/cases/case-1/documents": { status: 200, body: { caseId: "case-1", documents: [DOC] } },
    "GET /api/v1/documents/doc-1": { status: 200, body: DOC },
    "POST /api/v1/documents/doc-1/ocr-jobs": { status: 200, body: { job: { status: "succeeded", errorCode: null } } },
    "POST /api/v1/cases/case-1/analysis-runs": { status: 202, body: { id: "run-1" } },
    "POST /api/v1/documents/doc-1/structuring-runs": { status: 200, body: { structuring: { status: "finished", evidenceOutcome: "complete" } } },
    "POST /api/v1/cases/case-1/questions": { status: 200, body: { answerId: "a-1", state: "extracted_unverified" } },
    "GET /api/v1/households/h1/consents": { status: 200, body: { householdId: "h1", consents: [], truncated: false } },
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push({ url: u.pathname + u.search, method, headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const hit = routes[`${method} ${u.pathname}`];
    const r = (typeof hit === "function" ? hit() : hit) ?? { status: 404, body: bk("CASE_NOT_FOUND") };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("N3 attestation BFF", () => {
  it("GET asks the backend once and answers attested from it", async () => {
    const res = await attestation.GET();
    expect(await res.json()).toEqual({ ok: true, attested: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "GET", url: "/api/v1/notice-acceptances?kind=adult_attestation" });
    expect(calls[0]!.headers.authorization).toBe("Bearer tok-secret");
    routes["GET /api/v1/notice-acceptances"] = { status: 200, body: { kind: "adult_attestation", accepted: true, version: "adult-v1" } };
    expect(await (await attestation.GET()).json()).toEqual({ ok: true, attested: true });
  });
  it("POST sends the exact backend body once, for both surfaces", async () => {
    for (const surface of ["onboarding", "settings"] as const) {
      calls = [];
      const res = await attestation.POST(req("/api/app/attestation", "POST", { json: { surface } }));
      expect(await res.json()).toEqual({ ok: true, attested: true });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/notice-acceptances", body: { kind: "adult_attestation", version: "adult-v1", surface } });
    }
  });
  it("POST refuses a bad body, the signup surface and extra keys without calling the backend", async () => {
    for (const bad of [{}, { surface: "signup" }, { surface: "onboarding", version: "x" }, "nope"]) {
      expect((await attestation.POST(req("/api/app/attestation", "POST", { json: bad }))).status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });
  it("POST needs the app marker and a signed-in session", async () => {
    const noMarker = new Request("http://app.test/api/app/attestation", { method: "POST", headers: { host: "app.test", "content-type": "application/json" }, body: JSON.stringify({ surface: "onboarding" }) });
    expect((await attestation.POST(noMarker)).status).toBeGreaterThanOrEqual(400);
    jar.clear();
    expect((await attestation.POST(req("/api/app/attestation", "POST", { json: { surface: "onboarding" } }))).status).toBe(401);
    expect((await attestation.GET()).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("a demo session counts as attested and never calls the backend", async () => {
    signIn({ demo: true });
    expect(await (await attestation.GET()).json()).toEqual({ ok: true, attested: true });
    expect(await (await attestation.POST(req("/api/app/attestation", "POST", { json: { surface: "settings" } }))).json()).toEqual({ ok: true, attested: true });
    expect(calls).toHaveLength(0);
  });
  it("a backend answer of the wrong shape is BACKEND_BAD_RESPONSE", async () => {
    routes["GET /api/v1/notice-acceptances"] = { status: 200, body: { nope: true } };
    const res = await attestation.GET();
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });
  it("GET requires version to match ADULT_ATTESTATION_VERSION and rejects non-string versions", async () => {
    routes["GET /api/v1/notice-acceptances"] = { status: 200, body: { kind: "adult_attestation", accepted: true, version: "adult-v0" } };
    expect(await (await attestation.GET()).json()).toEqual({ ok: true, attested: false });

    routes["GET /api/v1/notice-acceptances"] = { status: 200, body: { kind: "adult_attestation", accepted: true, version: null } };
    expect(await (await attestation.GET()).json()).toEqual({ ok: true, attested: false });

    routes["GET /api/v1/notice-acceptances"] = { status: 200, body: { kind: "adult_attestation", accepted: true } };
    expect(await (await attestation.GET()).json()).toEqual({ ok: true, attested: false });

    routes["GET /api/v1/notice-acceptances"] = { status: 200, body: { kind: "adult_attestation", accepted: true, version: 123 } };
    const badRes = await attestation.GET();
    expect(badRes.status).toBe(502);
    expect((await badRes.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });
});

describe("N6 ADULT_ATTESTATION_REQUIRED", () => {
  it("maps the backend code to 403 with that code, not retryable, with no backend words", () => {
    const e = mapDocFailure(403, bk("ADULT_ATTESTATION_REQUIRED"));
    expect([e.status, e.code, e.retryable]).toEqual([403, "ADULT_ATTESTATION_REQUIRED", false]);
  });
  it("a refused grant reaches the page as 403 ADULT_ATTESTATION_REQUIRED", async () => {
    routes["POST /api/v1/consents"] = { status: 403, body: bk("ADULT_ATTESTATION_REQUIRED") };
    const res = await consent.POST(req("/api/app/documents/consent", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, code: "ADULT_ATTESTATION_REQUIRED", retryable: false });
    expect(text).not.toContain("backend words");
  });
});

// N7: one row per grant site. The key prefix names the site; the pinned version is what the backend must be told.
describe("N7 every grant site records its notice version", () => {
  const consentBodies = () => calls.filter((c) => c.method === "POST" && c.url === "/api/v1/consents");
  const bySite = () => {
    const out = new Map<string, Call>();
    for (const c of consentBodies()) out.set(String(c.headers["idempotency-key"]).split("-")[0]!, c);
    return out;
  };

  it("sends the pinned version from collect, chat, view, read, cover, derive and ask", async () => {
    await consent.POST(req("/api/app/documents/consent", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    await chatConsent.POST(req("/api/app/chat/consent", "POST", { json: { accept: true, requestId: "req-12345678" } }));
    await docs.POST(req("/api/app/documents", "POST", {
      body: pdf() as unknown as BodyInit,
      headers: { "content-type": "application/pdf", "x-filename": encodeURIComponent("my policy.pdf"), "x-document-kind": "policy_wording", "x-policy-type": "personal_health", "idempotency-key": "key-12345678" },
    }));
    await advance.POST(req("/api/app/documents/doc-1/advance", "POST"), { params: Promise.resolve({ id: "doc-1" }) });
    await questions.POST(
      req("/api/app/cases/case-1/questions", "POST", { json: { question: "What is the waiting period?", documentIds: ["doc-1"] }, headers: { "idempotency-key": "ask-key-12345678" } }),
      { params: Promise.resolve({ caseId: "case-1" }) },
    );
    const sites = bySite();
    const expected: Record<string, string> = {
      collect: DOCUMENT_NOTICE_VERSION, chat: CHAT_NOTICE_VERSION, view: DOCUMENT_NOTICE_VERSION,
      read: DOCUMENT_NOTICE_VERSION, cover: DOCUMENT_NOTICE_VERSION, derive: DOCUMENT_NOTICE_VERSION, ask: DOCUMENT_NOTICE_VERSION,
    };
    expect([...sites.keys()].sort()).toEqual(Object.keys(expected).sort());
    for (const [site, version] of Object.entries(expected)) expect((sites.get(site)!.body as { noticeVersion?: string }).noticeVersion, site).toBe(version);
    // The grant bodies keep their other fields: the version is added, nothing else moves.
    expect(sites.get("collect")!.body).toMatchObject({ householdId: "h1", subjectAdultId: "adult1", purpose: "document_processing", evidenceMethod: "typed" });
  });

  it("sends the analytics version from the analytics opt-in", async () => {
    const res = await analyticsConsent.POST(req("/api/app/analytics/consent", "POST", { json: { choice: "granted", requestId: crypto.randomUUID() } }));
    expect(res.status).toBe(200);
    const grants = consentBodies();
    expect(grants).toHaveLength(1);
    expect(grants[0]!.body).toMatchObject({ purpose: "analytics", noticeVersion: ANALYTICS_NOTICE_VERSION });
  });

  it("keeps the voice versions: gnani carries the voice-intake notice, the browser grant the browser notice", async () => {
    await voiceConsent.POST(req("/api/app/voice/consent", "POST", { json: { kind: "gnani", requestId: crypto.randomUUID() } }));
    await voiceConsent.POST(req("/api/app/voice/consent", "POST", { json: { kind: "browser", requestId: crypto.randomUUID() } }));
    const [gnani, browser] = consentBodies();
    expect((gnani!.body as { noticeVersion?: string }).noticeVersion).toBe(VOICE_NOTICE_VERSION);
    expect((browser!.body as { noticeVersion?: string }).noticeVersion).toBe(FALLBACK_NOTICE_VERSION);
  });

  it("pins the version strings", () => {
    expect([ANALYTICS_NOTICE_VERSION, CHAT_NOTICE_VERSION, DOCUMENT_NOTICE_VERSION]).toEqual(["analytics-notice/v1-draft", "chat-notice/v1-draft", "document-notice/v1-draft"]);
  });
});
