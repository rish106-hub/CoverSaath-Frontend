import { recordService, revisionFrom, withRecords } from "@/server/backend/records";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ type: string; slot: string }> };

const memberOf = (req: Request) => new URL(req.url).searchParams.get("memberId");

/** Reads one record. */
export async function GET(req: Request, { params }: P) {
  const { type, slot } = await params;
  return withRecords(req, async ({ send, session }) => ({ record: await recordService(send, session).get(type, slot, memberOf(req)) }));
}

/** Saves one record. Body `{ data }`; the `If-Match` header carries the revision the person saw (0 for a new record). */
export async function PUT(req: Request, { params }: P) {
  const { type, slot } = await params;
  // The body is read inside the wrapper, after the origin and session checks, so a refused request is never parsed.
  return withRecords(req, async ({ send, session }) => {
    const body: unknown = await req.json().catch(() => null);
    return { record: await recordService(send, session).put(type, slot, memberOf(req), body, revisionFrom(req)) };
  });
}

/** Deletes one record. The `If-Match` header carries the revision the person saw. */
export async function DELETE(req: Request, { params }: P) {
  const { type, slot } = await params;
  return withRecords(req, async ({ send, session }) => {
    await recordService(send, session).remove(type, slot, memberOf(req), revisionFrom(req));
    return { removed: true };
  });
}
