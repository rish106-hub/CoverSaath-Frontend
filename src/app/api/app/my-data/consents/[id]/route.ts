import { AppError } from "@/server/backend";
import { forgetGrant, withDocuments, writeDocsState } from "@/server/backend/documents";
import { expireAnalyticsCookie, listActiveConsents } from "@/server/backend/privacy";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ id: string }> };

/** Withdraws one permission. Only a grant the person holds right now can be named; anything else is a 404 and no revoke is sent. */
export const DELETE = (req: Request, { params }: P) =>
  withDocuments(req, async (ctx) => {
    const { id } = await params;
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw new AppError(404, "NOT_FOUND");
    const active = (await listActiveConsents(ctx.client, ctx.session)).find((c) => c.id === id);
    if (!active) throw new AppError(404, "NOT_FOUND");
    await ctx.client.revokeGrant(ctx.session.t, id);
    await writeDocsState(forgetGrant(ctx.state, id), ctx.secret);
    // Withdrawing analytics ends the browser side too, so tracking never outlives the permission.
    if (active.purpose === "analytics") await expireAnalyticsCookie(req);
    return {};
  });
