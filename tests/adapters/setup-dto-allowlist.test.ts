import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal, sealValue } from "@/server/backend/session";
import { DOCS_COOKIE, type DocsState } from "@/server/backend/documents";
import { backendCoverProfile, backendSetup } from "@/adapters/setup";
import { coverProfileWire, normaliseCoverProfile } from "@/adapters/setup-contract";

// Allow-list proof (decision D4): whatever the backend adds to a setup view or to the cover profile, only the contract's keys reach the
// browser, in the BFF body and again in the browser adapter. Every object node of a real backend fixture gets forbidden keys with a
// sentinel value; the response must carry exactly the fixture's own key paths (minus the rule-internal ped.inputs) and no sentinel.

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

const FIX = join(__dirname, "../../src/adapters/mock/fixtures");
const fixture = (path: string) => JSON.parse(readFileSync(join(FIX, `${path}.json`), "utf8")) as { status: number; body: any };
const INJECTED = ["ped.inputs", "printedName", "listedConditions", "quote", "passage", "sourceIds", "policyNumber", "alternatives", "pageId", "blockIndex", "documentKind"];
const sentinel = (key: string) => `LEAK-${key.replace(/\W/g, "-")}`;

/** Adds every forbidden key, with a sentinel value, to every object node. `inputs` is the rule-internal key under `ped`. */
function inject(node: any): any {
  if (Array.isArray(node)) return node.map(inject);
  if (node === null || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) out[k] = inject(v);
  for (const key of INJECTED) out[key === "ped.inputs" ? "inputs" : key] = key === "ped.inputs" ? [{ factId: sentinel(key) }] : sentinel(key);
  return out;
}
/** Key paths with array indexes collapsed, so two arrays of the same shape compare equal. */
function keyPaths(node: any, prefix = "", into = new Set<string>()): Set<string> {
  if (Array.isArray(node)) { for (const item of node) keyPaths(item, `${prefix}[]`, into); return into; }
  if (node === null || typeof node !== "object") return into;
  for (const [k, v] of Object.entries(node)) { const path = `${prefix}.${k}`; into.add(path); keyPaths(v, path, into); }
  return into;
}
const sorted = (s: Set<string>) => [...s].sort();
const withoutPedInputs = (paths: Set<string>) => new Set([...paths].filter((p) => !/\.ped\.inputs(\[\]|\.|$)/.test(p)));

type Call = { url: string; headers: Record<string, string> };
let calls: Call[];
let routes: Record<string, { status: number; body: unknown }>;
const req = (path: string, method = "GET") => new Request(`http://app.test${path}`, { method, headers: { host: "app.test", "x-knowvia-app": "1" } });
const H = { params: Promise.resolve({ id: "holding-1" }) };
const SETUP = "GET /api/v1/holdings/holding-1/setup";
const PROFILE = "GET /api/v1/households/h1/cover-profile";
const UIN = "SYNTHHLIP00001V012526";

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  jar.set(DOCS_COOKIE, sealValue({ h: "h1", exp: Date.now() + 60_000, d: {} } satisfies DocsState, SECRET));
  calls = [];
  routes = {};
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push({ url: u.pathname, headers: init.headers as Record<string, string> });
    const r = routes[`${init.method ?? "GET"} ${u.pathname}`] ?? { status: 404, body: { error: { code: "HOLDING_NOT_FOUND", message: "x" } } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

const VIEW_FILES = readdirSync(join(FIX, "holding-setup/v2")).filter((f) => f.endsWith(".json") && !f.startsWith("error-")).map((f) => f.replace(".json", "")).sort();

describe("E5 setup views: exact key set per step, nothing injected survives", () => {
  it("covers every non-error v2 fixture", () => expect(VIEW_FILES).toHaveLength(13));
  for (const name of VIEW_FILES) {
    it(`BFF GET body of ${name}`, async () => {
      const source = fixture(`holding-setup/v2/${name}`).body;
      routes[SETUP] = { status: 200, body: inject(source) };
      const res = await setupRoute.GET(req("/api/app/covers/covers/holdings/holding-1/setup"), H);
      const text = await res.text();
      expect(res.status).toBe(200);
      expect(text).not.toContain("LEAK-");
      expect(sorted(keyPaths(JSON.parse(text).data))).toEqual(sorted(withoutPedInputs(keyPaths(source))));
    });
    it(`browser adapter view of ${name} strips again`, async () => {
      const source = fixture(`holding-setup/v2/${name}`).body;
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, data: inject(source) }), { status: 200 }));
      const view = await backendSetup.view("holding-1");
      expect(JSON.stringify(view)).not.toContain("LEAK-");
      expect(sorted(keyPaths(view))).toEqual(sorted(withoutPedInputs(keyPaths(source))));
    });
  }
});

describe("cover profile: normalised, allow-listed body", () => {
  const profile = () => fixture("cover-profile/v1/two-holdings");
  it("E6 reads the real backend shape: page object, {iso}, {amountMinor} without currency, null member and relation; an unreadable value becomes null and the body is still 200", async () => {
    const f = profile();
    f.body.holdings[0].facts[6].value = { arbitrary: { deep: true } };
    f.body.holdings[0].facts[6].status = "extracted_unverified";
    routes[PROFILE] = f;
    const res = await profileRoute.GET(req("/api/app/covers/cover-profile"));
    const text = await res.text();
    expect(res.status).toBe(200);
    const facts = JSON.parse(text).data.holdings[0].facts;
    expect(facts[0]).toMatchObject({ factKey: "sum_insured", page: 2, value: { amountMinor: 50000000 } });
    expect(typeof facts[0].page).toBe("number");
    expect(facts[1].page).toBeNull();
    expect(facts[2].value).toEqual({ iso: "2025-04-01" });
    expect(facts[6].value).toBeNull();
    expect(JSON.parse(text).data.holdings[0].people[0]).toMatchObject({ memberId: null, relationToOwner: null });
    expect(text).not.toMatch(/pageId|blockIndex|documentKind|<pageId>/);
  });
  it("E6 only the normalised keys leave the BFF: every injected key is gone and the key set equals the fixture's minus the page object keys", async () => {
    const source = profile().body;
    routes[PROFILE] = { status: 200, body: inject(source) };
    const text = await (await profileRoute.GET(req("/api/app/covers/cover-profile"))).text();
    expect(text).not.toContain("LEAK-");
    const body = JSON.parse(text).data;
    const expected = withoutPedInputs(keyPaths(source));
    for (const p of [...expected]) if (/\.page\./.test(p)) expected.delete(p);
    expect(sorted(keyPaths(body))).toEqual(sorted(expected));
  });
  it("E7 a UIN in any string is a 502; quote and passage keys and nested unknown value objects are stripped", async () => {
    for (const edit of [(b: any) => (b.holdings[0].productName = UIN), (b: any) => (b.holdings[0].people[0].displayName = `x ${UIN}`), (b: any) => (b.holdings[0].facts[5].value = { value: UIN })]) {
      const f = profile();
      edit(f.body);
      routes[PROFILE] = f;
      const res = await profileRoute.GET(req("/api/app/covers/cover-profile"));
      expect(res.status).toBe(502);
      expect(await res.text()).not.toContain("SYNTHHLIP");
    }
    const f = profile();
    f.body.holdings[0].facts[0].quote = "insurer wording";
    f.body.holdings[0].facts[0].passage = "clause text";
    f.body.holdings[0].facts[0].value = { amountMinor: 1, currency: "INR", nested: { secret: "deep" } };
    f.body.holdings[0].facts[2].value = { iso: "2025-04-01", nested: { secret: "deep" } };
    f.body.holdings[0].facts[4].value = { nested: { secret: "deep" } };
    routes[PROFILE] = f;
    const text = await (await profileRoute.GET(req("/api/app/covers/cover-profile"))).text();
    expect(text).not.toMatch(/insurer wording|clause text|secret|nested/);
    expect(JSON.parse(text).data.holdings[0].facts[4].value).toBeNull();
  });
  it("browser adapter strips and refuses the same way", async () => {
    const f = profile();
    f.body.holdings[0].facts[0].quote = "insurer wording";
    // The adapter receives what the BFF sends: the normalised body (page is a number), with whatever extra keys arrive beside it.
    const normalised = normaliseCoverProfile(coverProfileWire.parse(f.body));
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, data: inject(normalised) }), { status: 200 }));
    const out = await backendCoverProfile.get();
    expect(JSON.stringify(out)).not.toMatch(/LEAK-|insurer wording/);
  });
  it("E8 the backend call carries the bearer token and the response never contains it", async () => {
    routes[PROFILE] = profile();
    const res = await profileRoute.GET(req("/api/app/covers/cover-profile"));
    expect(calls[0]!.headers.authorization).toBe("Bearer tok-secret");
    expect(await res.text()).not.toContain("tok-secret");
    routes[SETUP] = fixture("holding-setup/v2/confirm-people");
    const setupText = await (await setupRoute.GET(req("/api/app/covers/holdings/holding-1/setup"), H)).text();
    expect(calls[1]!.headers.authorization).toBe("Bearer tok-secret");
    expect(setupText).not.toContain("tok-secret");
  });
});
