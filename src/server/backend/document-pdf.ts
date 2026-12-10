import "server-only";
import { AppError } from "./errors";
import type { FetchLike } from "./client";
import { DataError, toDataError } from "./data-http";
import { guardedFetch } from "./resilience";

// Fetches the owner's policy PDF from the backend (GET /api/v1/documents/{id}/pdf) for the BFF viewer route.
// Exists separately from createSender because that sender is JSON-only; this one returns validated bytes.
// A health document must never be served unless it is really a bounded PDF, so anything else becomes a coded 502.

export const MAX_PDF_BYTES = 30 * 1024 * 1024;
const PDF_TIMEOUT_MS = 20_000;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

const badResponse = () => new DataError(502, "BACKEND_BAD_RESPONSE");

export async function fetchDocumentPdf(opts: { baseUrl: string; token: string; documentId: string; fetch?: FetchLike }): Promise<Uint8Array> {
  const doFetch: FetchLike = opts.fetch ?? guardedFetch;
  const base = opts.baseUrl.replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS);
  try {
    // The caller's Range header is deliberately not forwarded: the backend always answers with the full document.
    const res = await doFetch(`${base}/api/v1/documents/${encodeURIComponent(opts.documentId)}/pdf`, {
      method: "GET",
      headers: { accept: "application/pdf", authorization: `Bearer ${opts.token}` },
      signal: controller.signal,
      cache: "no-store",
      redirect: "error",
    });
    if (res.status < 200 || res.status >= 300) {
      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      throw toDataError(res.status, parsed);
    }
    if (res.status !== 200) throw badResponse();
    if (!(res.headers.get("content-type") ?? "").toLowerCase().startsWith("application/pdf")) throw badResponse();
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_PDF_BYTES) throw badResponse();
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_PDF_BYTES) throw badResponse();
    if (bytes.length < PDF_MAGIC.length || !PDF_MAGIC.every((b, i) => bytes[i] === b)) throw badResponse();
    return bytes;
  } catch (e) {
    if (e instanceof DataError || e instanceof AppError) throw e;
    if (controller.signal.aborted) throw new DataError(504, "BACKEND_TIMEOUT", true);
    throw new DataError(503, "BACKEND_UNREACHABLE", true);
  } finally {
    clearTimeout(timer);
  }
}
