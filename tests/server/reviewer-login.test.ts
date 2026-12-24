import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes, scryptSync } from "node:crypto";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n) as string } : undefined),
    set: (n: string, v: string, o?: { maxAge?: number }) => void (o?.maxAge === 0 ? jar.delete(n) : jar.set(n, v)),
    delete: (a: string | { name: string }) => void jar.delete(typeof a === "string" ? a : a.name),
  }),
}));

import * as route from "@/app/api/app/auth/reviewer/route";
import { verifyPassword } from "@/server/backend/reviewer-login";
import { demoResetLimits } from "@/server/backend/demo";

const PASSWORD = "synthetic-pass";
const EMAIL = "reviewer@example.test";
const salt = randomBytes(16);
const HASH = `scrypt$${salt.toString("hex")}$${scryptSync(PASSWORD, salt, 64).toString("hex")}`;

type Call = { url: string; method: string; body: string };
let calls: Call[];
let identityStatus: number;

const post = (fields: Record<string, string>, headers: Record<string, string> = {}) =>
  route.POST(new Request("http://app.test/api/app/auth/reviewer", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields).toString() }));

beforeEach(() => {
  jar.clear();
  demoResetLimits();
  calls = [];
  identityStatus = 201;
  vi.stubEnv("REVIEWER_LOGIN_ENABLED", "true");
  vi.stubEnv("REVIEWER_LOGIN_EMAIL", EMAIL);
  vi.stubEnv("REVIEWER_LOGIN_PASSWORD_HASH", HASH);
  vi.stubEnv("KNOWVIA_API_URL", "http://api.test");
  vi.stubEnv("KNOWVIA_BOOTSTRAP_TOKEN", "bootstrap-token-should-never-be-used-here");
  vi.stubEnv("SESSION_COOKIE_SECRET", "s".repeat(40));
  vi.stubEnv("KNOWVIA_IDENTITY_TOKEN", "identity-token-0123456789-0123456789-abcdef");
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET", body: String(init?.body ?? "") });
    const body = { returning: false, household: { id: "h1" }, adultId: "a1", memberId: "m1", session: { token: "t".repeat(40), expiresAt: new Date(Date.now() + 3_600_000).toISOString() } };
    return new Response(JSON.stringify(identityStatus === 201 ? body : {}), { status: identityStatus, headers: { "content-type": "application/json" } });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("reviewer login", () => {
  it("E1 flag unset: 404 and no backend call", async () => {
    vi.stubEnv("REVIEWER_LOGIN_ENABLED", "");
    expect((await post({ email: EMAIL, password: PASSWORD })).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
  it("E2 flag not exactly true: 404", async () => {
    vi.stubEnv("REVIEWER_LOGIN_ENABLED", "TRUE");
    expect((await post({ email: EMAIL, password: PASSWORD })).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
  it("E3 right credentials: session cookie, one identity call, redirect to covers", async () => {
    const res = await post({ email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/covers/add");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toBe("http://api.test/api/v1/identity-sessions");
    expect(JSON.parse(calls[0].body)).toEqual({ issuer: "https://accounts.google.com", subject: "knowvia-reviewer-razorpay", displayName: "Razorpay Reviewer", contactEmail: EMAIL });
    expect([...jar.keys()].some((k) => k.includes("kv_session"))).toBe(true);
    expect(JSON.stringify([...jar.values()])).not.toContain(PASSWORD);
  });
  it("E4 wrong password: error=1, no backend call", async () => {
    const res = await post({ email: EMAIL, password: "wrong-pass" });
    expect(res.headers.get("location")).toBe("/reviewer?error=1");
    expect(calls).toHaveLength(0);
  });
  it("E5 wrong email: error=1, no backend call", async () => {
    const res = await post({ email: "other@example.test", password: PASSWORD });
    expect(res.headers.get("location")).toBe("/reviewer?error=1");
    expect(calls).toHaveLength(0);
  });
  it("E6 email with capitals and spaces matches", async () => {
    const res = await post({ email: `  ${EMAIL.toUpperCase()} `, password: PASSWORD });
    expect(res.headers.get("location")).toBe("/covers/add");
  });
  it("E7 password over 128 chars: error=1", async () => {
    const res = await post({ email: EMAIL, password: "a".repeat(129) });
    expect(res.headers.get("location")).toBe("/reviewer?error=1");
    expect(calls).toHaveLength(0);
  });
  it("E8 backend 503: error=2", async () => {
    identityStatus = 503;
    const res = await post({ email: EMAIL, password: PASSWORD });
    expect(res.headers.get("location")).toBe("/reviewer?error=2");
    expect(jar.size).toBe(0);
  });
  it("E9 GET: 404", async () => {
    expect(route.GET().status).toBe(404);
  });
  it("E11 and E12 eight wrong tries pause that address only, even for the right password", async () => {
    const from = { "x-real-ip": "203.0.113.7" };
    for (let i = 0; i < 8; i++) expect((await post({ email: EMAIL, password: "wrong-pass" }, from)).headers.get("location")).toBe("/reviewer?error=1");
    expect((await post({ email: EMAIL, password: PASSWORD }, from)).headers.get("location")).toBe("/reviewer?error=2");
    expect(calls).toHaveLength(0);
    expect(jar.size).toBe(0);
    expect((await post({ email: EMAIL, password: PASSWORD }, { "x-real-ip": "203.0.113.8" })).headers.get("location")).toBe("/covers/add");
  });
  it.each(["https://evil.example", "null"])("E13 and E15 a post from origin %s is refused", async (origin) => {
    expect((await post({ email: EMAIL, password: PASSWORD }, { origin, host: "app.test" })).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
  it("E14 a same-origin post signs in", async () => {
    expect((await post({ email: EMAIL, password: PASSWORD }, { origin: "http://app.test", host: "app.test" })).headers.get("location")).toBe("/covers/add");
  });
  it("E10 verifyPassword is false on malformed hashes and true on a good one", () => {
    expect(verifyPassword(PASSWORD, HASH)).toBe(true);
    for (const bad of ["", "plain", "scrypt$zz$zz", "scrypt$00$00", "bcrypt$" + "0".repeat(32) + "$" + "0".repeat(128), `scrypt$${"0".repeat(32)}$${"0".repeat(10)}`]) {
      expect(verifyPassword(PASSWORD, bad)).toBe(false);
    }
  });
});
