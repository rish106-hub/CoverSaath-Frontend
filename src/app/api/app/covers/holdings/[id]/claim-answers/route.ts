import { answerClaim, withCovers } from "@/server/backend/covers";
import { pathId } from "@/server/backend/evidence";

export const dynamic = "force-dynamic";

/** One claim answer. Body: { questionId, optionIds, catalogueVersion }. Backend: POST /api/v1/holdings/{id}/claim-answers. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => answerClaim(ctx, pathId((await params).id), await req.json().catch(() => null)));
