import { unlinkHoldingDocument, withCovers } from "@/server/backend/covers";
import { pathId } from "@/server/backend/evidence";

export const dynamic = "force-dynamic";

/** Unlinks a document from a holding. Backend: DELETE /api/v1/holdings/{id}/documents/{documentId}. */
export const DELETE = (req: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) =>
  withCovers(req, async (ctx) => {
    const { id, documentId } = await params;
    return unlinkHoldingDocument(ctx, pathId(id), pathId(documentId));
  });
