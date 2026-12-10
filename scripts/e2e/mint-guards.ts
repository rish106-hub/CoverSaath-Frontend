// Safety guards for the journey-harness session minter.
// Why it exists: the minter creates real backend identities from a bearer token, so it must refuse
// to run against production, hosted preview, or any non-loopback backend that was not explicitly allow-listed.

export const E2E_ISSUER = "urn:knowvia:e2e:v1";

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

export type MintEnv = Record<string, string | undefined>;

function refuse(reason: string): never {
  throw new Error(`MINT_REFUSED: ${reason}`);
}

/** Throws "MINT_REFUSED: <reason>" unless the environment and backend origin are safe for minting synthetic sessions. */
export function assertMintAllowed(env: MintEnv, backendOrigin: string): void {
  if (env.VERCEL !== undefined || env.VERCEL_ENV !== undefined) refuse("running on Vercel");
  if (env.NODE_ENV === "production") refuse("NODE_ENV is production");
  if (env.COOKIE_SECURE) refuse("COOKIE_SECURE is set");
  if (env.APP_ORIGIN?.startsWith("https:")) refuse("APP_ORIGIN is https");

  let host: string;
  try {
    host = new URL(backendOrigin).hostname.toLowerCase();
  } catch {
    return refuse("backend origin is not a valid URL");
  }
  // URL keeps brackets off IPv6 hostnames in some runtimes and on in others; normalise to the bracketed form.
  if (host === "::1") host = "[::1]";

  // Hard refusals: never overridable by the allow-list.
  if (host.endsWith(".sslip.io")) refuse("backend host is an sslip.io production-style host");
  if (host === "knowvia-api.fly.dev") refuse("backend host is the production API");
  if (host.split(".").some((segment) => segment === "prod" || segment === "production")) refuse("backend host looks like production");

  const allowlist = (env.E2E_BACKEND_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  if (!LOOPBACK_HOSTS.includes(host) && !allowlist.includes(host)) refuse("backend host is not loopback and not allow-listed");
}
