import { answerCashless, withCovers } from "@/server/backend/covers";
import { pathId } from "@/server/backend/evidence";

export const dynamic = "force-dynamic";

/** One cashless answer. Body: { hospital: { networkHospitalId? | name? }, cashless }. Backend: POST /api/v1/holdings/{id}/cashless-answers. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => answerCashless(ctx, pathId((await params).id), await req.json().catch(() => null)));
