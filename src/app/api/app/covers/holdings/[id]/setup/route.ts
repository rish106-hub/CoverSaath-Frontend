import { AppError } from "@/server/backend";
import { answerSetup, getSetup, grantSetupConsent } from "@/server/backend/setup";
import { withCovers } from "@/server/backend/covers";
import { idempotencyKey, pathId } from "@/server/backend/evidence";

export const dynamic = "force-dynamic";

/** The current setup step of one holding. Backend: GET /api/v1/holdings/{id}/setup. Never cached. */
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => getSetup(ctx, pathId((await params).id)));

/** One answer: `{ step, answers, inputKind, ifMatch }`. Backend: POST /api/v1/holdings/{id}/setup/answers. Answers with the next step. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => {
    const holdingId = pathId((await params).id);
    const body: unknown = await req.json().catch(() => null);
    if (body === null) throw new AppError(400, "INVALID_INPUT");
    return answerSetup(ctx, holdingId, body);
  });

/** Grants the setup consent the backend asked for in the step view. No body; needs an Idempotency-Key. Answers `{ consent: true }`. */
export const PUT = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => {
    const holdingId = pathId((await params).id);
    return grantSetupConsent(ctx, holdingId, idempotencyKey(req));
  });
