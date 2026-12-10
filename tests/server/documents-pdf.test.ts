import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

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

import * as pdfRoute from "@/app/api/app/documents/[id]/pdf/route";
import * as docRoute from "@/app/api/app/documents/[id]/route";
import { MAX_PDF_BYTES } from "@/server/backend/document-pdf";

type Call = { url: string; init: RequestInit };
let calls: Call[];
let backend: (init: RequestInit) => Response | Promise<Response>;

const pdfBytes = (n = 64) => {
  const b = new Uint8Array(n);
  b.set(new TextEncoder().encode("%PDF-1.7\n"));
  return b;
};
const pdfReply = (bytes: Uint8Array = pdfBytes(), type = "application/pdf") =>
  new Response(bytes as unknown as BodyInit, { status: 200, headers: { "content-type": type } });
const req = (headers: Record<string, string> = {}) => new Request("http://app.test/api/app/documents/doc-1/pdf", { headers: { host: "app.test", ...headers } });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (id = "doc-1", headers: Record<string, string> = {}) => pdfRoute.GET(req(headers), params(id));

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  calls = [];
  backend = () => pdfReply();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return backend(init);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("document pdf BFF", () => {
  it("serves the backend bytes with exactly the fixed safety headers", async () => {
    const bytes = pdfBytes(128);
    backend = () => pdfReply(bytes);
    const res = await get();
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    const expected: Record<string, string> = {
      "content-type": "application/pdf",
      "content-disposition": 'inline; filename="policy.pdf"',
      "cache-control": "no-store",
      pragma: "no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
      "cross-origin-resource-policy": "same-origin",
      "content-length": "128",
    };
    expect(Object.fromEntries(res.headers.entries())).toEqual(expected);
    expect(calls[0].url).toBe("http://backend.test/api/v1/documents/doc-1/pdf");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer tok-secret");
  });

  it("maps backend 404 to a coded 404 without the backend message", async () => {
    backend = () => new Response(JSON.stringify({ error: { code: "DOCUMENT_NOT_FOUND", message: "backend words that must not leak" } }), { status: 404 });
    const res = await get();
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).not.toContain("backend words");
    expect(JSON.parse(text)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("maps backend 409 to a coded 409", async () => {
    backend = () => new Response(JSON.stringify({ error: { code: "READING_GRANT_REQUIRED", message: "leak" } }), { status: 409 });
    const res = await get();
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(typeof body.code).toBe("string");
    expect(JSON.stringify(body)).not.toContain("leak");
  });

  it("rejects a non-pdf content type with 502", async () => {
    backend = () => pdfReply(pdfBytes(), "text/html");
    const res = await get();
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });

  it("rejects bytes that do not start with %PDF- with 502", async () => {
    backend = () => pdfReply(new TextEncoder().encode("<html>not a pdf at all</html>"));
    expect((await get()).status).toBe(502);
  });

  it("rejects an oversize body with 502", async () => {
    backend = () => pdfReply(pdfBytes(MAX_PDF_BYTES + 1));
    expect((await get()).status).toBe(502);
  });

  it("answers a missing session exactly as the document route does", async () => {
    jar.clear();
    const res = await get();
    const ref = await docRoute.GET(req(), params("doc-1"));
    expect(res.status).toBe(401);
    expect(res.status).toBe(ref.status);
    expect(await res.json()).toEqual(await ref.json());
    expect(calls).toHaveLength(0);
  });

  it("answers a bad id exactly as the document route does", async () => {
    const res = await get("bad id/../x");
    const ref = await docRoute.GET(req(), params("bad id/../x"));
    expect(res.status).toBe(404);
    expect(res.status).toBe(ref.status);
    expect(await res.json()).toEqual(await ref.json());
    expect(calls).toHaveLength(0);
  });

  it("never forwards the Range header", async () => {
    await get("doc-1", { range: "bytes=0-10" });
    const sent = Object.keys(calls[0].init.headers as Record<string, string>).map((k) => k.toLowerCase());
    expect(sent).not.toContain("range");
  });

  it("returns 504 when the backend does not answer in time", async () => {
    vi.useFakeTimers();
    backend = (init) => new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    const pending = get();
    await vi.advanceTimersByTimeAsync(20_001);
    const res = await pending;
    expect(res.status).toBe(504);
    expect((await res.json()).code).toBe("BACKEND_TIMEOUT");
  });

  it("opens from a top-level link click: navigate request with no Origin header", async () => {
    const res = await get("doc-1", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
    expect(res.status).toBe(200);
  });

  it("refuses cross-site and same-site requests with the bad-id answer and never calls the backend", async () => {
    const ref = await get("bad id/../x");
    const refBody = await ref.json();
    for (const site of ["cross-site", "same-site"]) {
      const res = await get("doc-1", { "sec-fetch-site": site });
      expect(res.status).toBe(404);
      expect(res.status).toBe(ref.status);
      expect(await res.json()).toEqual(refBody);
    }
    expect(calls).toHaveLength(0);
  });

  it("allows sec-fetch-site none (typed URL) and an absent header", async () => {
    expect((await get("doc-1", { "sec-fetch-site": "none" })).status).toBe(200);
    expect((await get("doc-1")).status).toBe(200);
  });
});
