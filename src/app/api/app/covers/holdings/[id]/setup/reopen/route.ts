import { AppError } from "@/server/backend";
import { reopenSetup } from "@/server/backend/setup";
import { withCovers } from "@/server/backend/covers";
import { pathId } from "@/server/backend/evidence";

export const dynamic = "force-dynamic";

/** Reopens one person's conditions from the ready step: `{ rowId, ifMatch }`. Backend: POST /api/v1/holdings/{id}/setup/reopen. Answers the declared step. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => {
    const holdingId = pathId((await params).id);
    const body: unknown = await req.json().catch(() => null);
    if (body === null) throw new AppError(400, "INVALID_INPUT");
    return reopenSetup(ctx, holdingId, body);
  });
