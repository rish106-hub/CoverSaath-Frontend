import { readFileSync } from "node:fs";
import { join } from "node:path";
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

import * as setupRoute from "@/app/api/app/covers/holdings/[id]/setup/route";
import * as profileRoute from "@/app/api/app/covers/cover-profile/route";

// Backend replies are the committed fixtures: v1 from CoverSaath tests/fixtures/fe-contract/holding-setup/v1 (commit ca327b1), and v2
// plus cover-profile as byte copies of the backend files at 16cfb34 (real producer output). See src/adapters/mock/fixtures/README.md.
const FIX = join(__dirname, "../../src/adapters/mock/fixtures");
const fixture = (path: string) => JSON.parse(readFileSync(join(FIX, `${path}.json`), "utf8")) as { status: number; body: any };

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let routes: Record<string, { status: number; body: unknown }>;

const req = (path: string, method = "GET", o: { json?: unknown; headers?: Record<string, string> } = {}) =>
  new Request(`http://app.test${path}`, {
    method,
    headers: { host: "app.test", "x-knowvia-app": "1", ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...o.headers },
    body: o.json === undefined ? undefined : JSON.stringify(o.json),
  });
const H = { params: Promise.resolve({ id: "holding-1" }) };
const SETUP = "GET /api/v1/holdings/holding-1/setup";
const ANSWERS = "POST /api/v1/holdings/holding-1/setup/answers";
const URL_ = "/api/app/covers/holdings/holding-1/setup";
const UIN = "SYNTHHLIP00001V012526";

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  jar.set(DOCS_COOKIE, sealValue({ h: "h1", exp: Date.now() + 60_000, d: {} } satisfies DocsState, SECRET));
  calls = [];
  routes = { [SETUP]: fixture("holding-setup/v2/confirm-policy-with-uin") };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push({ url: u.pathname, method, headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const r = routes[`${method} ${u.pathname}`] ?? { status: 404, body: { error: { code: "HOLDING_NOT_FOUND", message: "backend words that must not leak" } } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("GET setup", () => {
  it("reads the step with the bearer token and passes the confirm item uin", async () => {
    const res = await setupRoute.GET(req(URL_), H);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(calls[0]).toMatchObject({ url: "/api/v1/holdings/holding-1/setup", method: "GET" });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
    expect(body.data.items[0].uin).toBe(UIN);
  });
  it("serves the v1 view the live backend sends today, parsed from the real producer fixtures", async () => {
    for (const name of ["wait-queued", "confirm-people", "confirm-people-fallback-read-failed", "confirm-policy-null-uin"]) {
      routes[SETUP] = fixture(`holding-setup/v1/${name}`);
      const res = await setupRoute.GET(req(URL_), H);
      expect(res.status, name).toBe(200);
      expect((await res.json()).data).toEqual(routes[SETUP]!.body);
    }
  });
  it("drops unknown keys and ped.inputs", async () => {
    const ready = fixture("holding-setup/v2/ready");
    ready.body.summary.people[3].conditions[0].ped.inputs = { hidden: "x" };
    ready.body.internalTrace = "x";
    routes[SETUP] = ready;
    const text = await (await setupRoute.GET(req(URL_), H)).text();
    expect(text).not.toContain("hidden");
    expect(text).not.toContain("internalTrace");
  });
  it("refuses a UIN anywhere except the confirm item uin", async () => {
    for (const edit of [(b: any) => (b.items[0].productName = UIN), (b: any) => (b.prompt = `Plan ${UIN}`), (b: any) => (b.why = UIN)]) {
      const view = fixture("holding-setup/v2/confirm-policy-with-uin");
      edit(view.body);
      routes[SETUP] = view;
      const res = await setupRoute.GET(req(URL_), H);
      expect(res.status).toBe(502);
      expect(await res.text()).not.toContain("SYNTHHLIP");
    }
    const people = fixture("holding-setup/v2/confirm-people");
    people.body.items[0].question = UIN;
    routes[SETUP] = people;
    expect((await setupRoute.GET(req(URL_), H)).status).toBe(502);
  });
  it("a view it cannot read is BACKEND_BAD_RESPONSE, never a partial body", async () => {
    routes[SETUP] = { status: 200, body: { ...fixture("holding-setup/v2/confirm-people").body, version: "holding-setup/v3" } };
    const res = await setupRoute.GET(req(URL_), H);
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });
  it("maps the backend's coded errors to codes the page can act on and never leaks backend text", async () => {
    const cases: Array<[number, string, string]> = [[404, "HOLDING_NOT_FOUND", "NOT_FOUND"], [503, "HOLDINGS_DISABLED", "HOLDINGS_DISABLED"], [403, "CONSENT_REQUIRED", "CONSENT_REQUIRED"]];
    for (const [status, code, expected] of cases) {
      routes[SETUP] = { status, body: { error: { code, message: "backend words that must not leak" } } };
      const res = await setupRoute.GET(req(URL_), H);
      const text = await res.text();
      expect(res.status).toBe(status);
      expect(JSON.parse(text).code).toBe(expected);
      expect(text).not.toContain("backend words");
    }
  });
});

describe("POST setup (answer)", () => {
  const body = { step: "confirm_policy", answers: { choice: "confirm", candidateId: "cand-1" }, inputKind: "tap", ifMatch: 0 };
  it("sends only the contract body and returns the next view", async () => {
    routes[ANSWERS] = fixture("holding-setup/v2/confirm-people");
    const res = await setupRoute.POST(req(URL_, "POST", { json: body }), H);
    expect(res.status).toBe(200);
    expect(calls[0]).toMatchObject({ url: "/api/v1/holdings/holding-1/setup/answers", method: "POST", body });
    expect((await res.json()).data.step).toBe("confirm_people");
  });
  it("refuses a stray key and a missing body before any backend call", async () => {
    expect((await setupRoute.POST(req(URL_, "POST", { json: { ...body, role: "admin" } }), H)).status).toBe(400);
    expect((await setupRoute.POST(req(URL_, "POST", { json: { ...body, ifMatch: "0" } }), H)).status).toBe(400);
    expect((await setupRoute.POST(req(URL_, "POST"), H)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("keeps the coded setup errors from the real producer fixtures", async () => {
    for (const [file, status, code] of [["error-setup-step-invalid", 409, "SETUP_STEP_INVALID"], ["error-setup-revision-conflict", 409, "SETUP_REVISION_CONFLICT"], ["error-setup-answer-invalid", 400, "SETUP_ANSWER_INVALID"], ["error-consent-required", 403, "CONSENT_REQUIRED"], ["error-holding-not-found", 404, "NOT_FOUND"]] as const) {
      const f = fixture(`holding-setup/v2/${file}`);
      routes[ANSWERS] = f;
      const res = await setupRoute.POST(req(URL_, "POST", { json: body }), H);
      const text = await res.text();
      expect(res.status, file).toBe(status);
      expect(JSON.parse(text), file).toMatchObject({ ok: false, code });
      expect(text).not.toContain(f.body.error.message);
    }
  });
});

describe("PUT setup (consent)", () => {
  const key = { "idempotency-key": "consent-key-12345678" };
  it("posts the grantRequest the backend served, unchanged, with the caller's own ids and the idempotency key", async () => {
    const view = fixture("holding-setup/v2/confirm-people-consent-needed");
    routes[SETUP] = view;
    routes["POST /api/v1/consents"] = { status: 201, body: { id: "grant-1", purpose: "profile_intake" } };
    const res = await setupRoute.PUT(req(URL_, "PUT", { headers: key }), H);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ consent: true });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/v1/consents");
    expect(post.headers["idempotency-key"]).toBe("consent-key-12345678");
    expect(post.body).toEqual({ householdId: "h1", subjectAdultId: "adult1", ...view.body.consent.grantRequest });
    expect(post.body).toMatchObject({ scopes: [{ resourceType: "profile_field", action: "collect", dataCategory: "health_or_policy_content", recipient: null }] });
  });
  it("posts nothing when consent is not needed, and refuses when the backend served no request", async () => {
    routes[SETUP] = fixture("holding-setup/v2/confirm-people");
    expect((await setupRoute.PUT(req(URL_, "PUT", { headers: key }), H)).status).toBe(200);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    routes[SETUP] = fixture("holding-setup/v1/confirm-people"); // a backend that does not serve `consent` yet
    const res = await setupRoute.PUT(req(URL_, "PUT", { headers: key }), H);
    expect(res.status).toBe(501);
    expect((await res.json()).code).toBe("NOT_AVAILABLE");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
  it("needs an Idempotency-Key", async () => {
    expect((await setupRoute.PUT(req(URL_, "PUT"), H)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("GET cover-profile", () => {
  const profile = () => fixture("cover-profile/v1/two-holdings");
  it("reads the household's profile for the session household", async () => {
    routes["GET /api/v1/households/h1/cover-profile"] = profile();
    const res = await profileRoute.GET(req("/api/app/covers/cover-profile"));
    expect(res.status).toBe(200);
    const body = await res.json();
    // The BFF sends the normalised browser shape: the page object becomes its page number.
    expect(body.data.holdings[0].facts[0].page).toBe(2);
    expect(body.data.holdings[0].facts[0].value).toEqual({ amountMinor: 50000000 });
    expect(body.data.holdings).toHaveLength(profile().body.holdings.length);
    expect(JSON.stringify(body)).not.toMatch(/pageId|blockIndex|documentKind/);
    expect(calls[0]?.headers.authorization).toBe("Bearer tok-secret");
    expect(JSON.stringify(body)).not.toContain("tok-secret");
  });
  it("drops unknown keys and refuses any UIN", async () => {
    const withExtra = profile();
    withExtra.body.holdings[0].policyNumber = "PN-SECRET-1";
    routes["GET /api/v1/households/h1/cover-profile"] = withExtra;
    expect(await (await profileRoute.GET(req("/api/app/covers/cover-profile"))).text()).not.toContain("PN-SECRET-1");
    const withUin = profile();
    withUin.body.holdings[0].productName = UIN;
    routes["GET /api/v1/households/h1/cover-profile"] = withUin;
    expect((await profileRoute.GET(req("/api/app/covers/cover-profile"))).status).toBe(502);
  });
  it("passes a non-owner's 404 and the disabled flag as coded errors", async () => {
    expect((await profileRoute.GET(req("/api/app/covers/cover-profile"))).status).toBe(404);
    routes["GET /api/v1/households/h1/cover-profile"] = { status: 503, body: { error: { code: "HOLDINGS_DISABLED", message: "x" } } };
    const res = await profileRoute.GET(req("/api/app/covers/cover-profile"));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("HOLDINGS_DISABLED");
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await profileRoute.GET(req("/api/app/covers/cover-profile"))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});
