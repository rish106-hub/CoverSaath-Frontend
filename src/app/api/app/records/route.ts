import { recordService, withRecords } from "@/server/backend/records";

export const dynamic = "force-dynamic";

/** One member's records of one type: `?type=&memberId=`. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return withRecords(req, async ({ send, session }) => recordService(send, session).list(q.get("type"), q.get("memberId")));
}
