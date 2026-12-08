import { NextResponse } from "next/server";
import { z } from "zod";
import { failure, readAnySession, runtime } from "@/server/backend";
import { assertSameOrigin } from "@/server/backend/guard";
import { AppError } from "@/server/backend/errors";
import { expiring, type CookieFlags } from "@/server/backend/cookie-policy";
import { createDocumentsClient, need } from "@/server/backend/documents";
import { listActiveConsents } from "@/server/backend/privacy";
import { BACKEND_ANALYTICS_CONSENT_SCOPE, BACKEND_ANALYTICS_PURPOSE } from "@/lib/analytics-allowlist";
import { CONSENT_MAX_AGE_S, consentCookieName, newAnonymousId, readConsent, requestIsSecure } from "@/server/analytics/consent";

export const dynamic = "force-dynamic";

const body = z.object({ choice: z.enum(["granted", "denied"]), requestId: z.string().uuid().optional() }).strict();

const flags = (secure: boolean): CookieFlags => ({ httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: CONSENT_MAX_AGE_S });

/** What this browser holds right now. Reads the cookie only: no session, no backend call. */
export async function GET(req: Request) {
  return NextResponse.json({ ok: true, analytics: readConsent(req).granted ? "granted" : "denied" }, { headers: { "cache-control": "no-store" } });
}

/** A signed-in, non-demo session. A missing or unreadable session means the choice is stored in the cookie only. */
async function backendSession() {
  try {
    const { config } = runtime();
    const session = await readAnySession(config.cookieSecret);
    return session && !session.demo ? { session, apiUrl: config.apiUrl } : null;
  } catch {
    return null;
  }
}

/**
 * Records the person's analytics choice in the cookie (the BFF proxy, Vercel and Cloudflare read it) and, for a signed-in
 * person, in the backend `analytics` grant. Withdrawal always wins toward less processing: a failed backend revoke still
 * expires the cookie. A failed grant sets no cookie, so a half-recorded opt-in never turns tracking on.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT");
    const { choice, requestId } = parsed.data;
    const secure = requestIsSecure(req);
    const name = consentCookieName(secure);
    const backend = await backendSession();

    if (choice === "granted") {
      if (backend) {
        const client = createDocumentsClient({ baseUrl: backend.apiUrl });
        const { session } = backend;
        // Same call shape as grantChatConsent (documents.ts): one household-wide grant, replay-safe by key.
        await client.grant(session.t, {
          householdId: session.h, adultId: need(session), key: requestId ?? crypto.randomUUID(), purpose: BACKEND_ANALYTICS_PURPOSE,
          scope: { ...BACKEND_ANALYTICS_CONSENT_SCOPE, resourceId: null }, scopes: [{ ...BACKEND_ANALYTICS_CONSENT_SCOPE, resourceId: null }],
        });
      }
      const res = NextResponse.json({ ok: true, analytics: "granted" }, { headers: { "cache-control": "no-store" } });
      const existing = readConsent(req);
      res.cookies.set(name, `granted.${existing.granted ? existing.id : newAnonymousId()}`, flags(secure));
      return res;
    }

    let failed: unknown = null;
    if (backend) {
      try {
        const client = createDocumentsClient({ baseUrl: backend.apiUrl });
        const { session } = backend;
        for (const c of await listActiveConsents(client, session)) if (c.purpose === BACKEND_ANALYTICS_PURPOSE) await client.revokeGrant(session.t, c.id);
      } catch (e) {
        failed = e;
      }
    }
    const res = failed
      ? (() => {
          const f = failure(failed);
          return new NextResponse(f.body, { status: f.status, headers: f.headers });
        })()
      : NextResponse.json({ ok: true, analytics: "denied" }, { headers: { "cache-control": "no-store" } });
    res.cookies.set(name, "", expiring(flags(secure)));
    return res;
  } catch (e) {
    return failure(e);
  }
}
