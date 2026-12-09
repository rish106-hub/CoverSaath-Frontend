import "server-only";
import { createDocumentsClient, need, type DocumentsClient } from "./documents";
import { guardedFetch } from "./resilience";
import type { SessionPayload } from "./session";
import { FALLBACK_NOTICE_VERSION, VOICE_NOTICE_VERSION } from "@/agent/voice-gnani";

// Voice consent behind the microphone (DPDP s6, purpose-specific). Two separate backend grants, purpose voice_intake, one per
// recipient of the audio: Gnani (speech service reached through the BFF) and the browser's own speech service (Google in Chrome).
// Same pattern as grantChatConsent in documents.ts. FOR LEGAL REVIEW: purpose, recipients and notice versions are not final.

export type VoiceKind = "gnani" | "browser";
export type VoiceRecipient = "gnani" | "browser_speech";
export const VOICE_PURPOSE = "voice_intake";

type Consents = Awaited<ReturnType<DocumentsClient["listConsents"]>>;

export const recipientOf = (kind: VoiceKind): VoiceRecipient => (kind === "gnani" ? "gnani" : "browser_speech");
const noticeVersionOf = (kind: VoiceKind): string => (kind === "gnani" ? VOICE_NOTICE_VERSION : FALLBACK_NOTICE_VERSION);

const scopeFor = (recipient: VoiceRecipient) => ({ resourceType: "household", resourceId: null, action: "share", dataCategory: "voice_audio", recipient });

/** The active voice grant naming this recipient, if any. Withdrawn or other-purpose grants never count. */
export const findVoiceGrant = (consents: Consents, recipient: VoiceRecipient) =>
  consents.find((c) => c.status === "active" && c.purpose === VOICE_PURPOSE && c.scopes.some((s) => s.resourceType === "household" && s.action === "share" && s.recipient === recipient && s.dataCategory === "voice_audio"));

export async function voiceConsentState(client: DocumentsClient, session: SessionPayload): Promise<{ gnani: boolean; browser: boolean }> {
  const all = await client.listConsents(session.t, session.h);
  return { gnani: !!findVoiceGrant(all, "gnani"), browser: !!findVoiceGrant(all, "browser_speech") };
}

/** Replay-safe by key: the same request id returns the same grant. */
export async function grantVoiceConsent(apiUrl: string, session: SessionPayload, kind: VoiceKind, requestId: string): Promise<void> {
  const adultId = need(session);
  const recipient = recipientOf(kind);
  const client = createDocumentsClient({ baseUrl: apiUrl, fetch: guardedFetch });
  await client.grant(session.t, {
    householdId: session.h, adultId, key: `voice-${recipient}-${requestId}`, purpose: VOICE_PURPOSE, noticeVersion: noticeVersionOf(kind),
    scope: scopeFor(recipient), scopes: [scopeFor(recipient)],
  });
}

/** Revokes every active grant naming this recipient. Nothing to revoke is success: withdrawal never fails toward more processing. */
export async function revokeVoiceConsent(client: DocumentsClient, session: SessionPayload, kind: VoiceKind): Promise<void> {
  const recipient = recipientOf(kind);
  const all = await client.listConsents(session.t, session.h);
  for (const c of all) {
    if (c.status === "active" && c.purpose === VOICE_PURPOSE && c.scopes.some((s) => s.recipient === recipient)) await client.revokeGrant(session.t, c.id);
  }
}
