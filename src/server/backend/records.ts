import "server-only";
import { z } from "zod";
import { DataError, createSender, dataFailure, type Send } from "./data-http";
import { assertSameOrigin } from "./guard";
import { guardedFetch } from "./resilience";
import type { FetchLike } from "./client";
import type { SessionPayload } from "./session";
import { json, readSession, runtime } from "./index";
import { captureSchemaIn, recordListIn, storedRecordIn } from "@/adapters/records";

// BFF for person records: nominee, emergency contact, notes and the other types in the backend's capture registry
// (CoverSaath GET /api/v1/capture-schema and /api/v1/households/{id}/records). Server only: the session token never reaches the browser.
// The backend owns validation, consent and the revision check; this module only checks shapes, ids and the If-Match header,
// and never logs or echoes a record value.

const MEMBER_ID = /^[A-Za-z0-9_.:-]{1,100}$/; // backend person-record-service.js memberIdOf
const SLOT = /^[A-Za-z0-9_.-]{1,40}$/; // backend capture-registry.js SLOT_PATTERN
const TYPE = /^[a-z][a-z_]{0,39}$/;
const REVISION = /^(0|[1-9][0-9]{0,8})$/; // backend user-data-service.js parseIfMatch accepts at most 9 digits
const MAX_RECORD_BYTES = 8 * 1024; // backend MAX_USER_DATA_BYTES

export const recordWrite = z.strictObject({ data: z.record(z.string(), z.unknown()) });

const enc = encodeURIComponent;
const base = (s: SessionPayload) => `/api/v1/households/${enc(s.h)}/records`;

function input<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new DataError(400, "INVALID_INPUT");
  return r.data;
}
function backendShape<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new DataError(502, "BACKEND_BAD_RESPONSE");
  return r.data;
}

/** If-Match from the browser: the revision the person saw (0 for a record that does not exist yet). Required on every write and delete. */
export function revisionFrom(req: Request): number {
  const raw = req.headers.get("if-match");
  if (raw === null || !REVISION.test(raw.trim())) throw new DataError(400, "INVALID_INPUT");
  return Number(raw.trim());
}

/** A write to a type that needs a consent grant. data-http.ts has no code for it, so withRecords answers it directly. */
export class ConsentGatedError extends Error {
  constructor() {
    super("CONSENT_REQUIRED");
    this.name = "ConsentGatedError";
  }
}

export function recordService(send: Send, session: SessionPayload) {
  const target = (type: unknown, slot: unknown, memberId: unknown) =>
    `${base(session)}/${enc(input(z.string().regex(TYPE), type))}/${enc(input(z.string().regex(SLOT), slot))}?memberId=${enc(input(z.string().regex(MEMBER_ID), memberId))}`;
  // Phase 1 writes only consent-free types. The schema is read from the backend each time, never a fixed list, and a type the
  // schema does not know is refused too. The backend still enforces consent; this stops a write the page never offers.
  const refuseConsentGated = async (type: string) => {
    const meta = backendShape(captureSchemaIn, await send("GET", "/api/v1/capture-schema", { token: session.t })).recordTypes[type];
    if (!meta || meta.consentCategory !== null) throw new ConsentGatedError();
  };
  return {
    /** The registry as the backend serves it. The page filters on `consentCategory === null`. */
    async schema() {
      return backendShape(captureSchemaIn, await send("GET", "/api/v1/capture-schema", { token: session.t }));
    },
    async list(type: unknown, memberId: unknown) {
      const query = new URLSearchParams({
        type: input(z.string().regex(TYPE), type),
        memberId: input(z.string().regex(MEMBER_ID), memberId),
      });
      return backendShape(recordListIn, await send("GET", `${base(session)}?${query}`, { token: session.t }));
    },
    async get(type: unknown, slot: unknown, memberId: unknown) {
      return backendShape(storedRecordIn, await send("GET", target(type, slot, memberId), { token: session.t }));
    },
    async put(type: unknown, slot: unknown, memberId: unknown, body: unknown, revision: number) {
      const path = target(type, slot, memberId);
      const b = input(recordWrite, body);
      // The backend caps the stored record at 8 KB and answers 413; checking here saves the round trip and the value is not forwarded.
      if (Buffer.byteLength(JSON.stringify(b.data), "utf8") > MAX_RECORD_BYTES) throw new DataError(413, "PAYLOAD_TOO_LARGE");
      await refuseConsentGated(type as string);
      // `source` is never taken from the browser: a typed value is always "user_typed" (the backend default).
      return backendShape(storedRecordIn, await send("PUT", path, { token: session.t, json: b, ifMatch: revision }));
    },
    async remove(type: unknown, slot: unknown, memberId: unknown, revision: number): Promise<void> {
      await send("DELETE", target(type, slot, memberId), { token: session.t, ifMatch: revision });
    },
  };
}

// --- Route wrapper -----------------------------------------------------------------------------------------------------------
// Same checks as withData (data-routes.ts): same-origin guard, sealed session, demo refusal, coded failures. It builds its own sender
// because data-http.ts folds the backend's SENSITIVE_IDENTIFIER_REJECTED and RECORD_CAPACITY_REACHED into the generic
// INVALID_INPUT and RATE_LIMITED, and the person needs to know which field to fix or that the list is full. The wrapper reads only the
// backend's code and the field key out of its message; the message itself and every value are dropped.

type Refusal = { code: "SENSITIVE_IDENTIFIER_REJECTED" | "RECORD_CAPACITY_REACHED" | null; field: string | null };

const FIELD_IN_MESSAGE = /^data\.([A-Za-z][A-Za-z0-9]{0,39})(?![A-Za-z0-9])/; // backend names the field first, e.g. "data.name looks like ..."

function observing(refusal: Refusal): FetchLike {
  return async (url, init) => {
    const res = await guardedFetch(url, init);
    if (res.status === 400 || res.status === 429) {
      const body = (await res.clone().json().catch(() => null)) as { error?: { code?: unknown; message?: unknown } } | null;
      const code = body?.error?.code;
      if (code === "SENSITIVE_IDENTIFIER_REJECTED" || code === "RECORD_CAPACITY_REACHED") {
        refusal.code = code;
        const message = body?.error?.message;
        refusal.field = code === "SENSITIVE_IDENTIFIER_REJECTED" && typeof message === "string" ? (FIELD_IN_MESSAGE.exec(message)?.[1] ?? null) : null;
      }
    }
    return res;
  };
}

export async function withRecords(req: Request, run: (ctx: { send: Send; session: SessionPayload }) => Promise<unknown>, status = 200): Promise<Response> {
  const refusal: Refusal = { code: null, field: null };
  try {
    assertSameOrigin(req);
    const { config } = runtime();
    const session = await readSession(config.cookieSecret);
    if (!session) throw new DataError(401, "UNAUTHENTICATED");
    if (session.demo) throw new DataError(403, "FORBIDDEN"); // demo sessions never reach the backend
    const out = await run({ send: createSender({ baseUrl: config.apiUrl, fetch: observing(refusal) }), session });
    return json({ ok: true, ...(out && typeof out === "object" ? out : {}) }, status);
  } catch (e) {
    const headers = { "cache-control": "no-store" };
    if (e instanceof ConsentGatedError) return Response.json({ ok: false, code: "CONSENT_REQUIRED", retryable: false }, { status: 400, headers });
    if (e instanceof DataError && e.code === "INVALID_INPUT" && refusal.code === "SENSITIVE_IDENTIFIER_REJECTED") {
      return Response.json({ ok: false, code: "SENSITIVE_IDENTIFIER_REJECTED", field: refusal.field, retryable: false }, { status: 400, headers });
    }
    if (e instanceof DataError && e.code === "RATE_LIMITED" && refusal.code === "RECORD_CAPACITY_REACHED") {
      return Response.json({ ok: false, code: "RECORD_CAPACITY_REACHED", retryable: false }, { status: 429, headers });
    }
    return dataFailure(e);
  }
}
