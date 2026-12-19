// I504 frontend: the reopen BFF route forwards exactly { rowId, ifMatch }, rejects stray keys, and returns the parsed declared step only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { seal, sealValue } from "@/server/backend/session";
import { DOCS_COOKIE, type DocsState } from "@/server/backend/documents";

// The document BFF module imports Vercel Blob at load; the reopen route never uploads, so it is stubbed (the package may be absent locally).
vi.mock("@vercel/blob", () => ({}));
vi.mock("@vercel/blob/client", () => ({}));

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

import * as reopenRoute from "@/app/api/app/covers/holdings/[id]/setup/reopen/route";

const FIX = join(__dirname, "../../src/adapters/mock/fixtures/holding-setup/v2");
const fixture = (name: string) => JSON.parse(readFileSync(join(FIX, name), "utf8")) as { status: number; body: any };
type Call = { url: string; method: string; body: unknown };
let calls: Call[];
let reply: { status: number; body: unknown };

const post = (json: unknown) =>
  new Request("http://app.test/api/app/covers/holdings/holding-1/setup/reopen", {
    method: "POST",
    headers: { host: "app.test", "x-knowvia-app": "1", "content-type": "application/json" },
    body: JSON.stringify(json),
  });
const H = { params: Promise.resolve({ id: "holding-1" }) };

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  jar.set(DOCS_COOKIE, sealValue({ h: "h1", exp: Date.now() + 60_000, d: {} } satisfies DocsState, SECRET));
  calls = [];
  reply = fixture("declared-conditions.json");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: new URL(url).pathname, method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("E39 POST setup/reopen", () => {
  it("forwards the exact body and returns the declared step", async () => {
    const res = await reopenRoute.POST(post({ rowId: "r1", ifMatch: 3 }), H);
    expect(res.status).toBe(200);
    expect(calls).toEqual([{ url: "/api/v1/holdings/holding-1/setup/reopen", method: "POST", body: { rowId: "r1", ifMatch: 3 } }]);
    expect((await res.json()).data.step).toBe("declared_conditions");
  });
  it("rejects an extra key, a bad revision and an empty body with 400 INVALID_INPUT and no backend call", async () => {
    for (const bad of [{ rowId: "r1", ifMatch: 3, step: "x" }, { rowId: "r1", ifMatch: -1 }, { ifMatch: 1 }]) {
      const res = await reopenRoute.POST(post(bad), H);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("INVALID_INPUT");
    }
    const none = await reopenRoute.POST(new Request("http://app.test/x", { method: "POST", headers: { host: "app.test", "x-knowvia-app": "1" } }), H);
    expect(none.status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("drops unknown view keys and never forwards the detail internals beyond the contract", async () => {
    reply.body.internalTrace = "leak";
    const text = await (await reopenRoute.POST(post({ rowId: "r1", ifMatch: 3 }), H)).text();
    expect(text).not.toContain("internalTrace");
  });
});
