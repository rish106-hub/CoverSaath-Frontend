// Safety guards for the journey-harness session minter.
// Why it exists: the minter creates real backend identities from a bearer token, so it must refuse
// to run against production, hosted preview, or any non-loopback backend that was not explicitly allow-listed.

export const E2E_ISSUER = "urn:knowvia:e2e:v1";

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

export type MintEnv = Record<string, string | undefined>;

// A trailing dot ("knowvia-api.fly.dev.") is the same DNS name, so it must not slip past the host comparisons.
const normaliseHost = (host: string): string => host.trim().toLowerCase().replace(/\.+$/, "");

function refuse(reason: string): never {
  throw new Error(`MINT_REFUSED: ${reason}`);
}

/** Throws "MINT_REFUSED: <reason>" unless the environment and backend origin are safe for minting synthetic sessions. */
export function assertMintAllowed(env: MintEnv, backendOrigin: string): void {
  if (env.VERCEL !== undefined || env.VERCEL_ENV !== undefined) refuse("running on Vercel");
  if (env.NODE_ENV?.trim().toLowerCase() === "production") refuse("NODE_ENV is production");
  // Any presence counts, including an empty string: the variable existing means a secure-cookie deployment.
  if (env.COOKIE_SECURE !== undefined) refuse("COOKIE_SECURE is set");
  if (env.APP_ORIGIN !== undefined) {
    let appProtocol: string;
    try {
      appProtocol = new URL(env.APP_ORIGIN.trim()).protocol;
    } catch {
      return refuse("APP_ORIGIN is not a valid URL");
    }
    if (appProtocol === "https:") refuse("APP_ORIGIN is https");
  }

  let url: URL;
  try {
    url = new URL(backendOrigin);
  } catch {
    return refuse("backend origin is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") refuse("backend origin must be http or https");
  let host = normaliseHost(url.hostname);
  // URL keeps brackets off IPv6 hostnames in some runtimes and on in others; normalise to the bracketed form.
  if (host === "::1") host = "[::1]";

  // Hard refusals: never overridable by the allow-list.
  if (host === "sslip.io" || host.endsWith(".sslip.io")) refuse("backend host is an sslip.io production-style host");
  if (host === "knowvia-api.fly.dev") refuse("backend host is the production API");
  if (host.split(".").some((segment) => segment === "prod" || segment === "production")) refuse("backend host looks like production");

  const allowlist = (env.E2E_BACKEND_ALLOWLIST ?? "")
    .split(",")
    .map(normaliseHost)
    .filter(Boolean);
  if (!LOOPBACK_HOSTS.includes(host) && !allowlist.includes(host)) refuse("backend host is not loopback and not allow-listed");
}
