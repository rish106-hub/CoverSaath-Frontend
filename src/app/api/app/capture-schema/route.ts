import { recordService, withRecords } from "@/server/backend/records";

export const dynamic = "force-dynamic";

/** The backend's record registry (types, fields, which need consent). The page builds its forms from this, never from a fixed list. */
export async function GET(req: Request) {
  return withRecords(req, async ({ send, session }) => ({ schema: await recordService(send, session).schema() }));
}
