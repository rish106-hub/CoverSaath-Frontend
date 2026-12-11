import { withData } from "@/server/backend/data-routes";
import { exportMember } from "@/server/backend/privacy";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ memberId: string }> };

/** Download of one person's data (DPDP access and portability). The backend answer is passed through as a file. */
export async function GET(req: Request, { params }: P) {
  const { memberId } = await params;
  let payload: unknown;
  // withData does the session, demo and coded-failure handling; its JSON envelope is replaced by the file on success.
  const res = await withData(req, async ({ send, session }) => {
    payload = await exportMember(send, session, memberId);
    return {};
  }, 200, { timeoutMs: 30_000 });
  if (!res.ok) return res;
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    // The file name carries no name or id: it ends up in the person's Downloads folder.
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="knowvia-person-data.json"', "cache-control": "no-store" },
  });
}
