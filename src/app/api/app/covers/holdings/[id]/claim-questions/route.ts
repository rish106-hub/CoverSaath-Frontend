import { listClaimQuestions, withCovers } from "@/server/backend/covers";
import { pathId } from "@/server/backend/evidence";

export const dynamic = "force-dynamic";

/** Unanswered claim questions with their catalogue wording. Backend: GET /api/v1/holdings/{id}/claim-questions. */
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => listClaimQuestions(ctx, pathId((await params).id)));
