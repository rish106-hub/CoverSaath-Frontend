import { withDocuments } from "@/server/backend/documents";
import { labelFor, listActiveConsents } from "@/server/backend/privacy";

export const dynamic = "force-dynamic";

/** The permissions the person has given and not withdrawn. */
export const GET = (req: Request) =>
  withDocuments(req, async (ctx) => ({
    consents: (await listActiveConsents(ctx.client, ctx.session)).map((c) => ({ ...c, label: labelFor(c.purpose) })),
  }));
