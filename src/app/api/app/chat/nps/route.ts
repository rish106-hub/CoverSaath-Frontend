import { withCovers } from "@/server/backend/covers";
import { postNps } from "@/server/backend/chat-v1";
import { readCappedBody } from "@/server/backend/body";
import { AppError } from "@/server/backend";
import { NPS_BODY_MAX_BYTES, npsIn } from "@/adapters/chat-contract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One NPS answer (score 0..10) or a dismissal. 503 CHAT_FEEDBACK_DISABLED while the backend flag is off. */
export const POST = (req: Request) =>
  withCovers(req, async (ctx) => {
    const bytes = await readCappedBody(req, NPS_BODY_MAX_BYTES);
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new AppError(400, "INVALID_INPUT"); }
    const p = npsIn.safeParse(raw);
    if (!p.success) throw new AppError(400, "INVALID_INPUT");
    return postNps(ctx, p.data);
  });
