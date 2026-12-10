// Node-side session minter for the staging journey harness.
// Why it exists: the journey e2e needs a signed-in synthetic adult without Google. It reuses the backend
// identity-sessions path with a test issuer and writes a Playwright storageState file. It never prints a token or cookie value.
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBackendClient, type FetchLike } from "../../src/server/backend/client";
import { seal, type SessionPayload } from "../../src/server/backend/session";
import { SESSION_COOKIE } from "../../src/server/backend/cookie-policy";
import { AppError } from "../../src/server/backend/errors";
import { E2E_ISSUER, assertMintAllowed, type MintEnv } from "./mint-guards";

export type Persona = "a" | "b";
export type MintResult = { persona: Persona; returning: boolean; householdId: string; statePath: string };
export type MintInput = { persona: Persona; seeded?: boolean; env: MintEnv; fetch?: FetchLike; outDir?: string };

const DEFAULT_BACKEND_ORIGIN = "http://127.0.0.1:8797";
const SEEDED_SUBJECT = "persona-a-seeded-v1";

export async function mint({ persona, seeded = false, env, fetch, outDir = "test-results/journey" }: MintInput): Promise<MintResult> {
  if (seeded && persona !== "a") throw new Error("MINT_REFUSED: --seeded is only available for persona a");
  const backendOrigin = env.E2E_BACKEND_ORIGIN || DEFAULT_BACKEND_ORIGIN;
  assertMintAllowed(env, backendOrigin);
  const identityToken = env.KNOWVIA_IDENTITY_TOKEN;
  const cookieSecret = env.SESSION_COOKIE_SECRET;
  if (!identityToken) throw new Error("MINT_REFUSED: KNOWVIA_IDENTITY_TOKEN is required");
  if (!cookieSecret) throw new Error("MINT_REFUSED: SESSION_COOKIE_SECRET is required");

  // bootstrapToken is unused by identitySession; the client type still requires a string.
  const client = createBackendClient({ baseUrl: backendOrigin, bootstrapToken: "", identityToken, fetch });
  const signedIn = await client.identitySession({
    issuer: E2E_ISSUER,
    subject: seeded ? SEEDED_SUBJECT : `run-${persona}-${randomUUID()}`,
    displayName: persona === "a" ? "Synthetic Persona A" : "Synthetic Persona B",
    contactEmail: null,
  });

  // Same payload shape and expiry rule as the Google callback (src/server/backend/google-flow.ts).
  const exp = Math.min(Date.parse(signedIn.expiresAt) || Date.now() + 86_400_000, Date.now() + 7 * 86_400_000);
  const payload: SessionPayload = { t: signedIn.token, h: signedIn.householdId, m: signedIn.memberId, ...(signedIn.adultUserId ? { a: signedIn.adultUserId } : {}), exp };
  const sealed = seal(payload, cookieSecret);

  const statePath = path.join(outDir, `state-${persona}.json`);
  await mkdir(path.dirname(statePath), { recursive: true });
  const storageState = {
    cookies: [{ name: SESSION_COOKIE, value: sealed, domain: "localhost", path: "/", expires: Math.floor(exp / 1000), httpOnly: true, secure: false, sameSite: "Lax" }],
    origins: [],
  };
  // Remove first and create exclusively: writeFile's mode is ignored for an existing file, which could keep loose permissions.
  await unlink(statePath).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
  await writeFile(statePath, JSON.stringify(storageState), { mode: 0o600, flag: "wx" });
  return { persona, returning: signedIn.returning, householdId: signedIn.householdId, statePath };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const personaIndex = args.indexOf("--persona");
  const persona = personaIndex >= 0 ? args[personaIndex + 1] : undefined;
  if (persona !== "a" && persona !== "b") {
    console.error("usage: mint-session.ts --persona a|b [--seeded]");
    process.exit(2);
  }
  try {
    const result = await mint({ persona, seeded: args.includes("--seeded"), env: process.env });
    console.log(JSON.stringify(result));
  } catch (e) {
    if (e instanceof AppError) console.error(`MINT_FAILED: ${e.code}`);
    else if (e instanceof Error && e.message.startsWith("MINT_REFUSED:")) console.error(e.message);
    else console.error("MINT_FAILED: UNKNOWN");
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) void main();
