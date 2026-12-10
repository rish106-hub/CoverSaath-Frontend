import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mint } from "../../scripts/e2e/mint-session";
import { E2E_ISSUER } from "../../scripts/e2e/mint-guards";
import { unseal } from "../../src/server/backend/session";

const SECRET = "s".repeat(40);
const TOKEN = "backend-session-token-abcdef123456";
const IDENTITY_TOKEN = "identity-bearer-token-xyz987";
const env = { KNOWVIA_IDENTITY_TOKEN: IDENTITY_TOKEN, SESSION_COOKIE_SECRET: SECRET };

afterEach(() => vi.restoreAllMocks());

describe("mint", () => {
  it("writes a storageState whose cookie unseals with the same secret", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "mint-"));
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    const seen: { url: string; body: unknown }[] = [];
    const fetch = async (url: string, init?: RequestInit) => {
      seen.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ returning: false, household: { id: "hh1" }, memberId: "m1", adultId: "ad1", session: { token: TOKEN, expiresAt } }), { status: 200 });
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await mint({ persona: "a", env, fetch, outDir });

    expect(seen[0]?.body).toMatchObject({ issuer: E2E_ISSUER, displayName: "Synthetic Persona A", contactEmail: null });
    expect((seen[0]?.body as { subject: string }).subject).toMatch(/^run-a-/);
    expect(result).toEqual({ persona: "a", returning: false, householdId: "hh1", statePath: path.join(outDir, "state-a.json") });
    const state = JSON.parse(await readFile(result.statePath, "utf8"));
    const cookie = state.cookies[0];
    expect(cookie).toMatchObject({ name: "kv_session", domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" });
    expect(state.origins).toEqual([]);
    const opened = unseal(cookie.value, SECRET);
    expect(opened?.payload).toMatchObject({ t: TOKEN, h: "hh1", m: "m1", a: "ad1" });
    expect(opened?.payload.exp).toBeGreaterThan(0);
    expect((await stat(result.statePath)).mode & 0o777).toBe(0o600);
    const printed = JSON.stringify([result, log.mock.calls, err.mock.calls]);
    expect(printed).not.toContain(TOKEN);
    expect(printed).not.toContain(IDENTITY_TOKEN);
    expect(printed).not.toContain(cookie.value);
  });

  it("uses the fixed seeded subject for persona a", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "mint-"));
    let subject = "";
    const fetch = async (_url: string, init?: RequestInit) => {
      subject = JSON.parse(String(init?.body)).subject;
      return new Response(JSON.stringify({ returning: true, household: { id: "hh1" }, memberId: "m1", session: { token: TOKEN, expiresAt: new Date(Date.now() + 60_000).toISOString() } }), { status: 200 });
    };
    await mint({ persona: "a", seeded: true, env, fetch, outDir });
    expect(subject).toBe("persona-a-seeded-v1");
  });

  it("surfaces a backend rejection as a coded error without body text", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "mint-"));
    const fetch = async () => new Response(JSON.stringify({ error: "issuer is not accepted" }), { status: 400 });
    const failure = await mint({ persona: "a", env, fetch, outDir }).catch((e: unknown) => e);
    expect(failure).toMatchObject({ code: "INVALID_INPUT" });
    expect(JSON.stringify(failure)).not.toContain("issuer is not accepted");
  });

  it("refuses before any network call when the guard fails", async () => {
    const fetch = vi.fn();
    await expect(mint({ persona: "a", env: { ...env, VERCEL: "1" }, fetch })).rejects.toThrow(/^MINT_REFUSED/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
