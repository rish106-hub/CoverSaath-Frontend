import { z } from "zod";
import { DataError } from "@/server/backend/data-http";
import { withData } from "@/server/backend/data-routes";
import { clearSession } from "@/server/backend";
import { deleteHouseholdBlobs, eraseHousehold, expireAnalyticsCookie, expireDocsCookie } from "@/server/backend/privacy";

export const dynamic = "force-dynamic";

// The literal word is the person's second confirmation; the backend's own confirmation (the household id) is added server side.
const body = z.object({ confirm: z.literal("DELETE") }).strict();

/** Deletes the signed-in person's household. Order: backend erasure, then blobs (best effort), then every cookie that names the household. */
export async function POST(req: Request) {
  return withData(req, async ({ send, session }) => {
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new DataError(400, "INVALID_INPUT");
    const result = await eraseHousehold(send, session);
    // Reached only when the backend erased: a failed erasure keeps blobs and session so the person can try again.
    await deleteHouseholdBlobs(session);
    await clearSession();
    await expireDocsCookie();
    await expireAnalyticsCookie(req);
    return result;
  }, 200, { timeoutMs: 30_000 }); // erasing a large household outlasts the 5 s default
}
