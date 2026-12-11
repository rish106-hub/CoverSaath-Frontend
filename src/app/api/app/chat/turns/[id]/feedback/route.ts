import { withCovers } from "@/server/backend/covers";
import { sendFeedback } from "@/server/backend/chat-v1";
import { readCappedBody } from "@/server/backend/body";
import { AppError } from "@/server/backend";
import { PATH_ID } from "@/adapters/covers-contract";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Closed lists mirror CoverSaath src/contracts/chat.js (CHAT_FEEDBACK_VALUES, CHAT_FEEDBACK_REASONS, REASONS_MAX 3). No free text crosses the BFF.
const REASONS = ["wrong_answer", "not_clear", "did_not_answer", "wrong_source", "too_long"] as const;
const body = z.object({ value: z.enum(["up", "down"]), reasons: z.array(z.enum(REASONS)).max(3).optional() }).strict();

/** Rates one chat answer up or down, with optional closed reasons. The backend reply body is not passed on. */
export const PUT = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withCovers(req, async (ctx) => {
    const { id } = await params;
    if (!PATH_ID.test(id)) throw new AppError(400, "INVALID_INPUT");
    let raw: unknown;
    const bytes = await readCappedBody(req, 512);
    try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new AppError(400, "INVALID_INPUT"); }
    const p = body.safeParse(raw);
    if (!p.success) throw new AppError(400, "INVALID_INPUT");
    return sendFeedback(ctx, id, p.data);
  });
