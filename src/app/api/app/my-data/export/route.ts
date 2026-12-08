import { withData } from "@/server/backend/data-routes";
import { exportHousehold } from "@/server/backend/privacy";

export const dynamic = "force-dynamic";

/** Download of the household's own data (DPDP access and portability). The backend answer is passed through as a file. */
export async function GET(req: Request) {
  let payload: unknown;
  // withData does the session, demo and coded-failure handling; its JSON envelope is replaced by the file on success.
  const res = await withData(req, async ({ send, session }) => {
    payload = await exportHousehold(send, session);
    return {};
  }, 200, { timeoutMs: 30_000 }); // a whole household export outlasts the 5 s default
  if (!res.ok) return res;
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="knowvia-data.json"', "cache-control": "no-store" },
  });
}
