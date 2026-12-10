import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";

// Payments BFF: a valid signature with an order not yet marked paid is pending (retryable), never a bad backend answer.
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

import * as verify from "@/app/api/app/payments/verify/route";
import * as order from "@/app/api/app/payments/order/route";

type Reply = { status: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[];
let routes: Record<string, Reply>;

const SLOTS = { enabled: true, used: 1, allowed: 2, canAdd: true, pricePaise: 19900, currency: "INR" };
const PROOF = { orderId: "order_1", paymentId: "pay_1", signature: "a".repeat(64) };
const req = (path: string, json: unknown) =>
  new Request(`http://app.test${path}`, {
    method: "POST",
    headers: { host: "app.test", "x-knowvia-app": "1", "content-type": "application/json" },
    body: JSON.stringify(json),
  });
const verifyReq = (json: unknown = PROOF) => verify.POST(req("/api/app/payments/verify", json));

beforeEach(() => {
  process.env.KNOWVIA_API_URL = "http://backend.test";
  process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
  process.env.SESSION_COOKIE_SECRET = SECRET;
  jar.clear();
  jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
  calls = [];
  routes = {};
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push({ url: u.pathname, method, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const r = routes[`${method} ${u.pathname}`] ?? { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const VERIFY_PATH = "POST /api/v1/households/h1/policy-slots/verify";
const ORDER_PATH = "POST /api/v1/households/h1/policy-slots/orders";

describe("payments verify BFF", () => {
  it("paid true returns the slots with paid true", async () => {
    routes[VERIFY_PATH] = { status: 200, body: { ...SLOTS, paid: true, status: "paid" } };
    const res = await verifyReq();
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain('"paid":true');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", body: PROOF });
  });

  it("paid false is PAYMENT_PENDING, 409 and retryable", async () => {
    routes[VERIFY_PATH] = { status: 200, body: { ...SLOTS, paid: false, status: "created" } };
    const res = await verifyReq();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, code: "PAYMENT_PENDING", retryable: true });
  });

  it("a malformed backend body is 502 BACKEND_BAD_RESPONSE", async () => {
    routes[VERIFY_PATH] = { status: 200, body: { paid: true } };
    const res = await verifyReq();
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });

  it("bad input is 400 INVALID_INPUT and never reaches the backend", async () => {
    const res = await verifyReq({ ...PROOF, signature: "short" });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_INPUT");
    expect(calls).toHaveLength(0);
  });
});

describe("payments order BFF", () => {
  it("rejects a key id that is not a Razorpay key", async () => {
    routes[ORDER_PATH] = { status: 200, body: { orderId: "order_1", amountPaise: 19900, currency: "INR", keyId: "sk_live_x" } };
    const res = await order.POST(req("/api/app/payments/order", {}));
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });
});
