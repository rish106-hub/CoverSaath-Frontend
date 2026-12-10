// Playwright config for the two-persona journey harness (e2e-journey/). It exists because the mock and real-screens configs never
// reach a backend; this one runs the real app in backend mode against a local CoverSaath and proves sign-in, upload, setup, chat,
// payment and erase work end to end. Own port, own dev server (never reused), own session secret made once per run.
import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertMintAllowed } from "./scripts/e2e/mint-guards";

const port = process.env.KV_E2E_PORT ?? "3313";

// Shell leaks first: these variables make the minter refuse or point the app at a hosted setup. Only the name is reported.
for (const name of ["APP_ORIGIN", "COOKIE_SECURE", "VERCEL", "VERCEL_ENV"]) {
  if (process.env[name] !== undefined) throw new Error(`JOURNEY_SETUP: unset ${name} before running the journey`);
}
if (process.env.NODE_ENV?.trim().toLowerCase() === "production") throw new Error("JOURNEY_SETUP: unset NODE_ENV before running the journey");

// Tiny KEY=value reader so the harness adds no dependency. Values are returned to the caller and never printed.
function readEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).replace(/^export\s+/, "").trim();
    let value = line.slice(eq + 1).trim();
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    // An unquoted value ends at a " #" comment.
    if (!quoted) value = value.replace(/\s+#.*$/, "").trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

const backendEnvPath = path.resolve(process.cwd(), process.env.E2E_BACKEND_ENV ?? "../CoverSaath/.local/t0/backend.env");
if (!existsSync(backendEnvPath)) throw new Error(`JOURNEY_SETUP: backend env file not found at ${backendEnvPath}`);
const backendEnv = readEnvFile(backendEnvPath);
for (const name of ["KNOWVIA_BOOTSTRAP_TOKEN", "KNOWVIA_IDENTITY_TOKEN"]) {
  if (!backendEnv[name]) throw new Error(`JOURNEY_SETUP: ${name} is missing in the backend env file`);
}

const backendOrigin = process.env.E2E_BACKEND_ORIGIN ?? `http://127.0.0.1:${backendEnv.PORT || "8797"}`;

// Made once in the main process; workers re-load this module but inherit the value, so global-setup and the dev server agree on it.
if (process.env.TEST_WORKER_INDEX === undefined || !process.env.SESSION_COOKIE_SECRET) {
  process.env.SESSION_COOKIE_SECRET = randomBytes(48).toString("base64url");
}
// Fence the backend origin before the dev server starts: loopback or explicitly allow-listed only, never sslip.io or production.
assertMintAllowed(process.env, backendOrigin);
process.env.E2E_BACKEND_ORIGIN = backendOrigin;
process.env.KNOWVIA_IDENTITY_TOKEN = backendEnv.KNOWVIA_IDENTITY_TOKEN;
process.env.KV_E2E_PORT = port;

export default defineConfig({
  testDir: "e2e-journey",
  // Screenshots and state live in test-results/journey; Playwright empties its output directory each run, so keep it apart.
  outputDir: "test-results/journey-output",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // One failure ends the run: a paid journey never continues after its first failed test.
  maxFailures: 1,
  timeout: 900_000,
  globalSetup: "./e2e-journey/global-setup.ts",
  use: { baseURL: `http://localhost:${port}`, viewport: { width: 1440, height: 900 }, serviceWorkers: "block" },
  webServer: {
    command: `npx next dev -p ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 180_000,
    // APP_ORIGIN is deliberately not set: the session minter refuses to run when it is present and https.
    env: {
      NEXT_PUBLIC_ADAPTERS: "backend",
      KNOWVIA_API_URL: backendOrigin,
      KNOWVIA_BOOTSTRAP_TOKEN: backendEnv.KNOWVIA_BOOTSTRAP_TOKEN,
      KNOWVIA_IDENTITY_TOKEN: backendEnv.KNOWVIA_IDENTITY_TOKEN,
      SESSION_COOKIE_SECRET: process.env.SESSION_COOKIE_SECRET,
    },
  },
});
