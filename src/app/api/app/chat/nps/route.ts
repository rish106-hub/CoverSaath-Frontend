import { withCovers } from "@/server/backend/covers";
import { answerNps } from "@/server/backend/chat-v1";
import { readCappedBody } from "@/server/backend/body";
import { AppError } from "@/server/backend";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One closed shape per answer: a 0..10 score, or a dismissal. Never both, never free text (CoverSaath chat-v1-routes.js, 256 B limit).
const body = z.union([z.object({ score: z.number().int().min(0).max(10) }).strict(), z.object({ dismissed: z.literal(true) }).strict()]);

/** Records the person's answer to the one-time NPS prompt, or that they dismissed it. */
export const POST = (req: Request) =>
  withCovers(req, async (ctx) => {
    let raw: unknown;
    const bytes = await readCappedBody(req, 256);
    try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new AppError(400, "INVALID_INPUT"); }
    const p = body.safeParse(raw);
    if (!p.success) throw new AppError(400, "INVALID_INPUT");
    return answerNps(ctx, p.data);
  });
