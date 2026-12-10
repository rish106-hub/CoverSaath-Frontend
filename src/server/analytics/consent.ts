import "server-only";
import { isSecureRequest } from "@/server/backend/cookie-policy";
import { readAnySession, runtime } from "@/server/backend";
import { createDocumentsClient } from "@/server/backend/documents";
import { listActiveConsents } from "@/server/backend/privacy";
import { BACKEND_ANALYTICS_PURPOSE } from "@/lib/analytics-allowlist";

/**
 * Analytics consent cookie. Non-essential: it is set only after the person makes a choice, never by default.
 * Value is `granted.<anonymous id>` or `denied`. The anonymous id is random, unrelated to the session, household or
 * member, and is the only distinct id ever sent. Wording shown to people is FOR LEGAL REVIEW.
 */
export const CONSENT_COOKIE = "kv_analytics";
export const CONSENT_COOKIE_SECURE = "__Host-kv_analytics";
export const CONSENT_MAX_AGE_S = 180 * 24 * 60 * 60;
const ID = /^[0-9a-f]{32}$/;

export type Consent = { granted: true; id: string } | { granted: false };

export const consentCookieName = (secure: boolean): string => (secure ? CONSENT_COOKIE_SECURE : CONSENT_COOKIE);

export function parseConsent(value: string | undefined): Consent {
  const m = /^granted\.([0-9a-f]{32})$/.exec(value ?? "");
  return m && ID.test(m[1]) ? { granted: true, id: m[1] } : { granted: false };
}

/** Reads the cookie from the raw Cookie header. No cookie or any malformed value means no consent. */
export function readConsent(req: Request): Consent {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === CONSENT_COOKIE_SECURE || name === CONSENT_COOKIE) {
      const c = parseConsent(rest.join("="));
      if (c.granted) return c;
    }
  }
  return { granted: false };
}

export function requestIsSecure(req: Request): boolean {
  return isSecureRequest({ host: req.headers.get("host"), forwardedProto: req.headers.get("x-forwarded-proto") });
}

export function newAnonymousId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

/**
 * Analytics consent confirmed against the backend grant, not the cookie alone. A cookie is per device, so a withdrawal made
 * on another device would otherwise leave this one tracking. Granted only when the cookie says granted AND a signed-in,
 * non-demo session holds an active `analytics` grant. Any doubt is denied. `expire` tells the caller the cookie is stale
 * (no session, demo, or no active grant) and should be removed; a failed lookup keeps the cookie so a backend outage does
 * not erase a valid choice.
 */
export type ConfirmedConsent = { granted: true; id: string } | { granted: false; expire: boolean };

export async function confirmedConsent(req: Request): Promise<ConfirmedConsent> {
  const cookie = readConsent(req);
  if (!cookie.granted) return { granted: false, expire: false };
  try {
    const { config } = runtime();
    const session = await readAnySession(config.cookieSecret);
    if (!session || session.demo) return { granted: false, expire: true };
    const client = createDocumentsClient({ baseUrl: config.apiUrl });
    const active = (await listActiveConsents(client, session)).some((c) => c.purpose === BACKEND_ANALYTICS_PURPOSE);
    return active ? { granted: true, id: cookie.id } : { granted: false, expire: true };
  } catch {
    return { granted: false, expire: false };
  }
}
