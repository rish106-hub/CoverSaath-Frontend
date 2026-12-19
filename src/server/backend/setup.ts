import "server-only";
import { AppError } from "./errors";
import { need, type Ctx } from "./documents";
import { answerIn, containsUinOutsideConfirmItem, consentGrantedIn, reopenIn, setupConsentBody, setupView, type SetupView } from "@/adapters/setup-contract";

// BFF for the holding setup wizard (CoverSaath GET /api/v1/holdings/{id}/setup, POST .../setup/answers, and POST /api/v1/consents for
// the profile_intake grant). Server only: the bearer token stays in the sealed session cookie. The backend owns every step, every
// line of wording and every rule (consent, one "me", coverage of each row); this module only checks shapes. A view is parsed against
// the contract before it leaves, so unknown keys are dropped, `ped.inputs` never reaches the page, and a UIN is allowed on the
// confirm_policy item `uin` only (owner decision D1). Legal review: all setup wording and the consent notice are FOR LEGAL REVIEW.

const enc = encodeURIComponent;
const out = (data: unknown): { data: unknown } => ({ data });
/** The policy step reads the document's first pages on the backend, like the candidates route, so it gets the same longer timeout. */
const SETUP_TIMEOUT_MS = 15_000;

function shapeView(body: unknown): SetupView {
  const r = setupView.safeParse(body);
  if (!r.success) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  if (containsUinOutsideConfirmItem(r.data)) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return r.data;
}

/** The current setup step of one holding. Backend 503 HOLDINGS_DISABLED and 404 for a foreign or missing holding pass through as coded errors. */
export async function getSetup(ctx: Ctx, holdingId: string): Promise<{ data: unknown }> {
  need(ctx.session);
  const r = await ctx.client.send("GET", `/api/v1/holdings/${enc(holdingId)}/setup`, ctx.session.t, { timeoutMs: SETUP_TIMEOUT_MS });
  return out(shapeView(r.body));
}

/**
 * One answer. The body is checked against the answer contract first (a stray key is a 400 here), and `ifMatch` is the revision the
 * person saw. The backend looks up the person's own profile_intake grant itself, so no grant id is required from the page.
 * Stale revisions come back as the coded SETUP_REVISION_CONFLICT / SETUP_STEP_INVALID (409) for a silent re-read.
 */
export async function answerSetup(ctx: Ctx, holdingId: string, body: unknown): Promise<{ data: unknown }> {
  need(ctx.session);
  const parsed = answerIn.safeParse(body);
  if (!parsed.success) throw new AppError(400, "INVALID_INPUT");
  const r = await ctx.client.send("POST", `/api/v1/holdings/${enc(holdingId)}/setup/answers`, ctx.session.t, { json: parsed.data, timeoutMs: SETUP_TIMEOUT_MS });
  return out(shapeView(r.body));
}

/** Reopens one person's declared-conditions step from the ready view. Backend POST .../setup/reopen with `{ rowId, ifMatch }`; answers the declared step. */
export async function reopenSetup(ctx: Ctx, holdingId: string, body: unknown): Promise<{ data: unknown }> {
  need(ctx.session);
  const parsed = reopenIn.safeParse(body);
  if (!parsed.success) throw new AppError(400, "INVALID_INPUT");
  const r = await ctx.client.send("POST", `/api/v1/holdings/${enc(holdingId)}/setup/reopen`, ctx.session.t, { json: parsed.data, timeoutMs: SETUP_TIMEOUT_MS });
  return out(shapeView(r.body));
}

/**
 * Grants the setup consent. The request (purpose, notice version, scopes) is the one the backend served in the setup view
 * (`consent.grantRequest`, owner decision D2), read here on the server and posted unchanged: the browser cannot choose the scopes,
 * and the app holds no scope of its own. With no served request (an older backend) there is nothing safe to post, so it is NOT_AVAILABLE.
 * Replay-safe by the Idempotency-Key. Withdrawing is the existing consent revoke, not this call.
 */
export async function grantSetupConsent(ctx: Ctx, holdingId: string, key: string): Promise<{ data: unknown }> {
  const adultId = need(ctx.session);
  const view = shapeView((await ctx.client.send("GET", `/api/v1/holdings/${enc(holdingId)}/setup`, ctx.session.t, { timeoutMs: SETUP_TIMEOUT_MS })).body);
  if (view.consent?.needed === false) return out(consentGrantedIn.parse({ consent: true }));
  const request = view.consent?.grantRequest;
  if (!request) throw new AppError(501, "NOT_AVAILABLE");
  await ctx.client.send("POST", "/api/v1/consents", ctx.session.t, { json: setupConsentBody(ctx.session.h, adultId, request), headers: { "idempotency-key": key } });
  return out(consentGrantedIn.parse({ consent: true }));
}
