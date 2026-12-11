import { withCovers } from "@/server/backend/covers";
import { putTurnFeedback } from "@/server/backend/chat-v1";
import { readCappedBody } from "@/server/backend/body";
import { AppError } from "@/server/backend";
import { FEEDBACK_BODY_MAX_BYTES, feedbackIn } from "@/adapters/chat-contract";
import { PATH_ID } from "@/adapters/covers-contract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Thumbs up or down on one answer, with closed reasons. 503 CHAT_FEEDBACK_DISABLED while the backend flag is off. */
export const PUT = (req: Request, c: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => {
    const { id } = await c.params;
    if (!PATH_ID.test(id)) throw new AppError(400, "INVALID_INPUT");
    const bytes = await readCappedBody(req, FEEDBACK_BODY_MAX_BYTES);
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new AppError(400, "INVALID_INPUT"); }
    const p = feedbackIn.safeParse(raw);
    if (!p.success) throw new AppError(400, "INVALID_INPUT");
    return putTurnFeedback(ctx, id, p.data);
  });
