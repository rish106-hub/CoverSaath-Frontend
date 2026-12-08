import { z } from "zod";
import { runtime, readAnySession, json, failure, AppError } from "@/server/backend";
import { assertSameOrigin } from "@/server/backend/guard";
import { createDocumentsClient } from "@/server/backend/documents";
import { grantVoiceConsent, revokeVoiceConsent, voiceConsentState } from "@/server/backend/voice-consent";

export const dynamic = "force-dynamic";

// The person's two voice permissions: Gnani (audio sent to a speech service by this app's server) and the browser's own speech
// service. Each is a separate backend grant (purpose voice_intake). A demo session never reaches the backend: it reads as "not
// allowed" and cannot grant; the demo browser opt-in lives in memory in the page (createOptInWebVoice).

const grantBody = z.object({ kind: z.enum(["gnani", "browser"]), requestId: z.string().uuid() }).strict();
const kindBody = z.object({ kind: z.enum(["gnani", "browser"]) }).strict();

async function context() {
  const { config } = runtime();
  const session = await readAnySession(config.cookieSecret);
  if (!session) throw new AppError(401, "UNAUTHENTICATED");
  return { session, apiUrl: config.apiUrl };
}

export async function GET() {
  try {
    const { session, apiUrl } = await context();
    if (session.demo) return json({ ok: true, gnani: false, browser: false });
    return json({ ok: true, ...(await voiceConsentState(createDocumentsClient({ baseUrl: apiUrl }), session)) });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { session, apiUrl } = await context();
    if (session.demo) throw new AppError(403, "DEMO_READ_ONLY");
    const parsed = grantBody.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT");
    await grantVoiceConsent(apiUrl, session, parsed.data.kind, parsed.data.requestId);
    return json({ ok: true, kind: parsed.data.kind, allowed: true });
  } catch (e) {
    return failure(e);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const { session, apiUrl } = await context();
    if (session.demo) throw new AppError(403, "DEMO_READ_ONLY");
    const parsed = kindBody.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT");
    await revokeVoiceConsent(createDocumentsClient({ baseUrl: apiUrl }), session, parsed.data.kind);
    return json({ ok: true, kind: parsed.data.kind, allowed: false });
  } catch (e) {
    return failure(e);
  }
}
