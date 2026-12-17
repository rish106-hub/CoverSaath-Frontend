import "server-only";
import { del, list as listBlobs } from "@vercel/blob";
import { cookies } from "next/headers";
import { expiring, type CookieFlags } from "./cookie-policy";
import { DataError, type Send } from "./data-http";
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
  try {
    const out = (await send("POST", `/api/v1/households/${household(session)}/erasure`, { token: session.t, json: { confirm: session.h } })) as
      | { status?: unknown; documents?: { pending?: unknown } }
      | null;
    const pending = out?.documents?.pending;
    return { status: typeof out?.status === "string" ? out.status : "erased", pending: typeof pending === "number" ? pending : 0 };
  } catch (e) {
    // A retry after the household or session was already deleted returns 401/404; treat as already erased so cookies still clear.
    if (e instanceof DataError && (e.status === 401 || e.status === 404)) {
      return { status: "erased", pending: 0 };
    }
    throw e;
  }
}

const MEMBER_ID = /^[A-Za-z0-9_.:-]{1,100}$/; // backend data-lifecycle-routes.js reads the id from the path; person-record-service.js pins this shape
const memberPath = (session: SessionPayload, memberId: unknown): string => {
  if (typeof memberId !== "string" || !MEMBER_ID.test(memberId)) throw new DataError(400, "INVALID_INPUT");
  return `/api/v1/households/${household(session)}/members/${encodeURIComponent(memberId)}`;
};

/** One person's data as the backend returns it (owner, or the person themselves). The route turns it into a download. */
export async function exportMember(send: Send, session: SessionPayload, memberId: unknown): Promise<unknown> {
  return send("GET", `${memberPath(session, memberId)}/export`, { token: session.t });
}

/**
 * Erases one person from the household. The backend needs the member id as its confirmation, added here; the page's own
 * confirmation is the literal DELETE. The signed-in member is refused: that is the household erase, which also ends the session.
 * Reports only what the backend confirms: an answer that is neither "erased" nor "erasure_pending_storage" is a bad response.
 */
export async function eraseMember(send: Send, session: SessionPayload, memberId: unknown): Promise<{ status: "erased" | "erasure_pending_storage"; pending: number }> {
  const path = memberPath(session, memberId);
  if (memberId === session.m) throw new DataError(403, "MEMBER_PROTECTED");
  const out = (await send("POST", `${path}/erasure`, { token: session.t, json: { confirm: memberId } })) as { status?: unknown; documents?: { pending?: unknown } } | null;
  if (out?.status !== "erased" && out?.status !== "erasure_pending_storage") throw new DataError(502, "BACKEND_BAD_RESPONSE");
  const pending = out.documents?.pending;
  await sweepStaleUploads(session);
  return { status: out.status, pending: typeof pending === "number" ? pending : 0 };
}

// Same rule as the sweep that runs on each upload-token request (documents.ts sweepStale, which is not exported): an upload
// older than 30 minutes was never claimed. Blob paths are per household, not per person, so only unclaimed ones can be removed here.
const STALE_UPLOAD_MS = 30 * 60_000;

/** Best effort after a confirmed member erase: removes unclaimed uploads. Never throws and never changes the erase result. */
async function sweepStaleUploads(session: SessionPayload): Promise<void> {
  if (!largeUploadEnabled()) return;
  try {
    const { blobs } = await listBlobs({ prefix: blobPrefix(session), limit: 100 });
    const old = blobs.filter((b) => Date.now() - new Date(b.uploadedAt).getTime() > STALE_UPLOAD_MS).map((b) => b.url);
    if (old.length > 0) await del(old);
  } catch {
    // The backend erasure is the authority; an orphaned blob is swept on the next token request.
  }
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
