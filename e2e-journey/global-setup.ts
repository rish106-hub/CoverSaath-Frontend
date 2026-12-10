// Journey harness global setup. It exists to stop a paid run before it starts: it refuses when a STOP file exists, checks the
// local backend is ready, and mints one signed-in synthetic session per persona with scripts/e2e/mint-session.ts.
// No browser is launched here, and no token or cookie value is ever printed.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export const STOP_FILE = path.join("test-results", "journey", "STOP");

async function assertBackendReady(origin: string): Promise<void> {
  try {
    const res = await fetch(`${origin}/api/v1/ready`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error("not ok");
  } catch {
    throw new Error(`JOURNEY_SETUP: backend not ready at ${origin}`);
  }
}

function mintSession(persona: "a" | "b", env: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["tsx", "--conditions=react-server", "scripts/e2e/mint-session.ts", "--persona", persona], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", () => reject(new Error(`JOURNEY_SETUP: mint failed for ${persona}: could not start`)));
    child.on("close", (code) => {
      if (code !== 0) {
        // Only the minter's own coded line is echoed; any other stderr text could carry a value.
        const firstLine = stderr.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
        const reason = /^MINT_[A-Z_]+/.test(firstLine) ? firstLine : "unknown";
        return reject(new Error(`JOURNEY_SETUP: mint failed for ${persona}: ${reason}`));
      }
      try {
        // The single JSON line holds ids and a file path only, never a cookie; it is parsed to prove the minter finished.
        JSON.parse(stdout.trim().split(/\r?\n/).pop() ?? "");
      } catch {
        return reject(new Error(`JOURNEY_SETUP: mint failed for ${persona}: output was not JSON`));
      }
      resolve();
    });
  });
}

export default async function globalSetup(): Promise<void> {
  if (existsSync(STOP_FILE)) throw new Error("JOURNEY_STOPPED");
  const origin = process.env.E2E_BACKEND_ORIGIN ?? "";
  await assertBackendReady(origin);
  const mintEnv: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    E2E_BACKEND_ORIGIN: origin,
    KNOWVIA_IDENTITY_TOKEN: process.env.KNOWVIA_IDENTITY_TOKEN ?? "",
    SESSION_COOKIE_SECRET: process.env.SESSION_COOKIE_SECRET ?? "",
  };
  for (const persona of ["a", "b"] as const) await mintSession(persona, mintEnv);
}
