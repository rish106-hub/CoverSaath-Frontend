import { AppError } from "@/server/backend";
import { assertSameOrigin } from "@/server/backend/guard";
import { failure, readSession, runtime } from "@/server/backend/index";
import { dataFailure } from "@/server/backend/data-http";
import { fetchDocumentPdf } from "@/server/backend/document-pdf";

// Streams the owner's policy PDF through the app so cited pages can be opened. Never cacheable, never script-runnable.
// Header values mirror the backend's fixed set (CoverSaath create-server.js) so the browser gets identical protections.

export const dynamic = "force-dynamic";

type P = { params: Promise<{ id: string }> };
const DOCUMENT_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export async function GET(req: Request, { params }: P): Promise<Response> {
  let documentId: string;
  let token: string;
  let apiUrl: string;
  try {
    assertSameOrigin(req);
    const { config } = runtime();
    const { id } = await params;
    if (!DOCUMENT_ID.test(id)) throw new AppError(404, "NOT_FOUND");
    // A cross-site or same-site-but-cross-origin request must not be able to probe documents with the person's cookie.
    // It gets the same 404 as a bad id so the answer reveals nothing. "none" (typed URL, bookmark) and a missing header are allowed.
    const fetchSite = req.headers.get("sec-fetch-site");
    if (fetchSite === "cross-site" || fetchSite === "same-site") throw new AppError(404, "NOT_FOUND");
    const session = await readSession(config.cookieSecret);
    if (!session) throw new AppError(401, "UNAUTHENTICATED");
    documentId = id;
    token = session.t;
    apiUrl = config.apiUrl;
  } catch (e) {
    return failure(e);
  }
  try {
    const bytes = await fetchDocumentPdf({ baseUrl: apiUrl, token, documentId });
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="policy.pdf"',
        "Cache-Control": "no-store",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Length": String(bytes.length),
      },
    });
  } catch (e) {
    return dataFailure(e);
  }
}
