import { z } from "zod";
import { DataError } from "@/server/backend/data-http";
import { withData } from "@/server/backend/data-routes";
import { eraseMember } from "@/server/backend/privacy";

export const dynamic = "force-dynamic";

// The literal word is the person's confirmation; the backend's own confirmation (the member id) is added server side.
const body = z.object({ confirm: z.literal("DELETE") }).strict();

type P = { params: Promise<{ memberId: string }> };

/** Erases one person's data from the household. The household owner is erased only through the household erase. */
export async function POST(req: Request, { params }: P) {
  const { memberId } = await params;
  return withData(req, async ({ send, session }) => {
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new DataError(400, "INVALID_INPUT");
    return eraseMember(send, session, memberId);
  }, 200, { timeoutMs: 30_000 }); // erasing a person with documents outlasts the 5 s default
}
