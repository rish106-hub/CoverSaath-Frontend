import "server-only";
import { del, list as listBlobs } from "@vercel/blob";
import { cookies } from "next/headers";
import { expiring, type CookieFlags } from "./cookie-policy";
import type { Send } from "./data-http";
import { DOCS_COOKIE, blobPrefix, largeUploadEnabled, type DocumentsClient } from "./documents";
import type { SessionPayload } from "./session";
import { consentCookieName, requestIsSecure } from "@/server/analytics/consent";

// Backend calls behind Settings > Your data: export the household, erase it, list the permissions the person has given.
// Server only: the session token never reaches the browser. Errors are the coded ones from data-http.ts.

const household = (session: SessionPayload) => encodeURIComponent(session.h);

/** The household's own data as the backend returns it. The route turns it into a download. */
export async function exportHousehold(send: Send, session: SessionPayload): Promise<unknown> {
  return send("GET", `/api/v1/households/${household(session)}/export`, { token: session.t });
}

/** Erases the household. The backend needs the household id as the confirmation; the page's own confirmation is the literal DELETE. */
export async function eraseHousehold(send: Send, session: SessionPayload): Promise<{ status: string; pending: number }> {
  const out = (await send("POST", `/api/v1/households/${household(session)}/erasure`, { token: session.t, json: { confirm: session.h } })) as
    | { status?: unknown; documents?: { pending?: unknown } }
    | null;
  const pending = out?.documents?.pending;
  return { status: typeof out?.status === "string" ? out.status : "erased", pending: typeof pending === "number" ? pending : 0 };
}

/**
 * Plain-English names for the backend's consent purposes.
 * FOR LEGAL REVIEW: these labels are not final wording.
 */
export const PURPOSE_LABELS: Record<string, string> = {
  document_processing: "Reading your policy documents",
  coverage_reconstruction: "Answering your questions about your cover",
  profile_intake: "Using your profile details",
  analytics: "Usage analytics",
  voice_intake: "Voice input",
  human_review: "Review by our team",
  payment: "Payments",
};
export const FALLBACK_PURPOSE_LABEL = "Other permission";
export const labelFor = (purpose: string): string => PURPOSE_LABELS[purpose] ?? FALLBACK_PURPOSE_LABEL;

export type ActiveConsent = { id: string; purpose: string; recipients: string[]; grantedAt: string };

/** The person's active grants only. Recipients are distinct and nulls are dropped. */
export async function listActiveConsents(client: DocumentsClient, session: SessionPayload): Promise<ActiveConsent[]> {
  const all = await client.listConsents(session.t, session.h);
  return all
    .filter((c) => c.status === "active")
    .map((c) => ({
      id: c.id,
      purpose: c.purpose,
      recipients: [...new Set(c.scopes.map((s) => s.recipient).filter((r): r is string => typeof r === "string" && r.length > 0))],
      grantedAt: c.grantedAt ?? "",
    }));
}

/**
 * Removes every large-upload blob under the household's folder. Best effort: the backend erasure is the authority and a store
 * outage must not block it, so every error is swallowed here (an orphaned blob is swept by the stale-blob sweep on the next token request).
 */
export async function deleteHouseholdBlobs(session: SessionPayload): Promise<void> {
  if (!largeUploadEnabled()) return;
  try {
    let cursor: string | undefined;
    do {
      const page = await listBlobs({ prefix: blobPrefix(session), limit: 100, cursor });
      if (page.blobs.length > 0) await del(page.blobs.map((b) => b.url));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch {
    // see above
  }
}

const expiredFlags = (secure: boolean): CookieFlags & { expires: Date } => expiring({ httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 0 });

/** Ends the browser's analytics consent. Called whenever the analytics permission goes away, so tracking stops with it. */
export async function expireAnalyticsCookie(req: Request): Promise<void> {
  const secure = requestIsSecure(req);
  (await cookies()).set(consentCookieName(secure), "", expiredFlags(secure));
}

/** Drops the sealed documents state (grant ids, case ids) with the household. */
export async function expireDocsCookie(): Promise<void> {
  (await cookies()).set(DOCS_COOKIE, "", expiredFlags(process.env.NODE_ENV === "production"));
}
