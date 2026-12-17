import { z } from "zod";
import { failure, json, readAnySession, runtime } from "@/server/backend";
import { AppError } from "@/server/backend/errors";
import { assertSameOrigin } from "@/server/backend/guard";
import { createDocumentsClient } from "@/server/backend/documents";
import { ADULT_ATTESTATION_VERSION } from "@/lib/privacy-notice";

export const dynamic = "force-dynamic";

// B21 (app side): "I am 18 or older", recorded once per adult through the backend notice-acceptances route.
// A demo session counts as attested and never reaches the backend. FOR LEGAL REVIEW: the attestation and its version are not final.

const post = z.object({ surface: z.enum(["onboarding", "settings"]) }).strict();
const answer = z.object({ accepted: z.boolean(), version: z.string().nullable().optional() }).loose();
const KIND = "adult_attestation";

export async function GET() {
  try {
    const { config } = runtime();
    const session = await readAnySession(config.cookieSecret);
    if (!session) throw new AppError(401, "UNAUTHENTICATED");
    if (session.demo) return json({ ok: true, attested: true });
    const client = createDocumentsClient({ baseUrl: config.apiUrl });
    const r = answer.safeParse((await client.send("GET", `/api/v1/notice-acceptances?kind=${KIND}`, session.t)).body);
    if (!r.success) throw new AppError(502, "BACKEND_BAD_RESPONSE");
    return json({ ok: true, attested: r.data.accepted && r.data.version === ADULT_ATTESTATION_VERSION });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const parsed = post.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT");
    const { config } = runtime();
    const session = await readAnySession(config.cookieSecret);
    if (!session) throw new AppError(401, "UNAUTHENTICATED");
    if (session.demo) return json({ ok: true, attested: true });
    const client = createDocumentsClient({ baseUrl: config.apiUrl });
    await client.send("POST", "/api/v1/notice-acceptances", session.t, { json: { kind: KIND, version: ADULT_ATTESTATION_VERSION, surface: parsed.data.surface } });
    return json({ ok: true, attested: true });
  } catch (e) {
    return failure(e);
  }
}
