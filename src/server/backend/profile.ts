import "server-only";
import { AppError } from "./errors";
import { need, type Ctx } from "./documents";
import { containsUin } from "@/adapters/covers-contract";
import { coverProfileIn } from "@/adapters/setup-contract";

// BFF for the "Your cover" profile (CoverSaath GET /api/v1/households/{id}/cover-profile, owner only, read only, no model call).
// Server only. The body is parsed against the contract before it leaves: unknown keys are dropped, and because no UIN belongs in a
// profile, any UIN-shaped value refuses the whole body. Backend 503 HOLDINGS_DISABLED and 404 (non-owner, foreign or missing household)
// pass through as coded errors. Never cached.

export async function getCoverProfile(ctx: Ctx): Promise<{ data: unknown }> {
  need(ctx.session);
  const r = await ctx.client.send("GET", `/api/v1/households/${encodeURIComponent(ctx.session.h)}/cover-profile`, ctx.session.t, { timeoutMs: 15_000 });
  const parsed = coverProfileIn.safeParse(r.body);
  if (!parsed.success || containsUin(parsed.data)) throw new AppError(502, "BACKEND_BAD_RESPONSE");
  return { data: parsed.data };
}
