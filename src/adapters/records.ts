import { z } from "zod";
import { AdapterError } from "./types";

// Browser client and shared contract for person records (nominee, emergency contact, notes and the other record types the
// backend's capture registry serves). The browser talks only to the same-origin BFF (/api/app/capture-schema and
// /api/app/records/*); it never sees the backend or the session token. The BFF parses with the same zod shapes, so a field
// the contract does not name is dropped on both sides.

/** One field of a record type, as GET /api/v1/capture-schema describes it (CoverSaath src/contracts/capture-registry.js `describe`). */
export type FieldDescriptor = {
  type: string;
  max?: number;
  min?: number;
  values?: string[];
  item?: FieldDescriptor;
  fields?: Record<string, FieldDescriptor>;
  required?: string[];
};
const fieldDescriptor: z.ZodType<FieldDescriptor> = z.lazy(() =>
  z.object({
    type: z.string(),
    max: z.number().optional(),
    min: z.number().optional(),
    values: z.array(z.string()).optional(),
    item: fieldDescriptor.optional(),
    fields: z.record(z.string(), fieldDescriptor).optional(),
    required: z.array(z.string()).optional(),
  }),
);

export const recordTypeIn = z.object({
  label: z.string(),
  // null = no consent needed. Whether a type is shown is decided by this value at runtime, never by a list of type names.
  consentCategory: z.string().nullable(),
  maxSlots: z.number().int(),
  subject: z.string(),
  requiredForComplete: z.array(z.string()),
  fields: z.record(z.string(), fieldDescriptor),
});
export type RecordTypeSchema = z.infer<typeof recordTypeIn>;

export const captureSchemaIn = z.object({ recordTypes: z.record(z.string(), recordTypeIn) });
export type CaptureSchema = z.infer<typeof captureSchemaIn>;

export const storedRecordIn = z.object({
  type: z.string(),
  slot: z.string(),
  memberId: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  completeness: z.string(),
  revision: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type StoredRecord = z.infer<typeof storedRecordIn>;

export const recordListIn = z.object({ records: z.array(storedRecordIn), withheld: z.array(z.string()) });

/** What the person sees is decided from the code: the field key (a schema key, never the value) is the only detail kept. */
export class RecordSaveError extends AdapterError {
  constructor(code: string, retryable: boolean, public field: string | null) {
    super(code, retryable);
    this.name = "RecordSaveError";
  }
}

const SLOT = /^[A-Za-z0-9_.-]{1,40}$/;
const MEMBER = /^[A-Za-z0-9_.:-]{1,100}$/;

async function call(path: string, init: { method?: "GET" | "PUT" | "DELETE"; json?: unknown; revision?: number } = {}): Promise<unknown> {
  const headers: Record<string, string> = { "x-knowvia-app": "1" };
  if (init.json !== undefined) headers["content-type"] = "application/json";
  if (init.revision !== undefined) headers["if-match"] = String(init.revision);
  let res: Response;
  try {
    res = await fetch(path, { method: init.method ?? "GET", cache: "no-store", headers, body: init.json === undefined ? undefined : JSON.stringify(init.json) });
  } catch {
    throw new AdapterError("BACKEND_UNREACHABLE", true);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const b = (body ?? {}) as { code?: unknown; retryable?: unknown; field?: unknown };
    const code = typeof b.code === "string" ? b.code : res.status === 401 ? "UNAUTHENTICATED" : "BACKEND_UNREACHABLE";
    const field = typeof b.field === "string" && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(b.field) ? b.field : null;
    throw new RecordSaveError(code, b.retryable === true || res.status >= 500, field);
  }
  return body;
}

function parsed<T>(body: unknown, schema: z.ZodType<T>): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
  return r.data;
}

const recordPath = (type: string, slot: string, memberId: string) => {
  if (!SLOT.test(slot) || !MEMBER.test(memberId)) throw new AdapterError("INVALID_INPUT");
  return `/api/app/records/${encodeURIComponent(type)}/${encodeURIComponent(slot)}?memberId=${encodeURIComponent(memberId)}`;
};

export const backendRecords = {
  async schema(): Promise<CaptureSchema> {
    return parsed(await call("/api/app/capture-schema"), z.object({ schema: captureSchemaIn })).schema;
  },
  /** One member's records of one type. Types that need consent are never requested from here. */
  async list(memberId: string, type: string): Promise<StoredRecord[]> {
    if (!MEMBER.test(memberId)) throw new AdapterError("INVALID_INPUT");
    const body = await call(`/api/app/records?type=${encodeURIComponent(type)}&memberId=${encodeURIComponent(memberId)}`);
    return parsed(body, recordListIn).records;
  },
  /** `revision` is the revision the person saw; a record that does not exist yet is 0. A stale one is REVISION_CONFLICT. */
  async save(type: string, slot: string, memberId: string, data: Record<string, unknown>, revision: number): Promise<StoredRecord> {
    const body = await call(recordPath(type, slot, memberId), { method: "PUT", json: { data }, revision });
    return parsed(body, z.object({ record: storedRecordIn })).record;
  },
  async remove(type: string, slot: string, memberId: string, revision: number): Promise<void> {
    await call(recordPath(type, slot, memberId), { method: "DELETE", revision });
  },
};
