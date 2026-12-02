import type { z } from "zod";
import { AdapterError, type CoverProfileAdapter, type SetupAdapter } from "./types";
import { coverOut } from "./covers-contract";
import { consentGrantedIn, coverProfileIn, setupView } from "./setup-contract";

// Browser client for the same-origin setup and cover-profile BFF (/api/app/covers/holdings/{id}/setup, /api/app/covers/cover-profile).
// It never sees the backend token or the backend. Every body is parsed against the contract: a view it cannot read is
// BACKEND_BAD_RESPONSE, which the page shows as a reload state (never a half-rendered step).

const enc = encodeURIComponent;

async function call(path: string, init: { method?: "GET" | "POST" | "PUT"; json?: unknown; key?: string } = {}): Promise<unknown> {
  const headers: Record<string, string> = { "x-knowvia-app": "1" };
  if (init.json !== undefined) headers["content-type"] = "application/json";
  if (init.key) headers["idempotency-key"] = init.key;
  let res: Response;
  try {
    res = await fetch(path, { method: init.method ?? "GET", cache: "no-store", headers, body: init.json === undefined ? undefined : JSON.stringify(init.json) });
  } catch {
    throw new AdapterError("BACKEND_UNREACHABLE", true);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const b = (body ?? {}) as { code?: unknown; retryable?: unknown };
    throw new AdapterError(typeof b.code === "string" ? b.code : res.status === 401 ? "UNAUTHENTICATED" : "BACKEND_UNREACHABLE", b.retryable === true || res.status >= 500);
  }
  const outer = coverOut.safeParse(body);
  if (!outer.success || outer.data.data === undefined) throw new AdapterError("BACKEND_BAD_RESPONSE");
  return outer.data.data;
}

function parse<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
  return r.data;
}

export const backendSetup: SetupAdapter = {
  async view(holdingId) {
    return parse(setupView, await call(`/api/app/covers/holdings/${enc(holdingId)}/setup`));
  },
  async answer(holdingId, answer) {
    return parse(setupView, await call(`/api/app/covers/holdings/${enc(holdingId)}/setup`, { method: "POST", json: answer }));
  },
  async grantConsent(holdingId, key) {
    parse(consentGrantedIn, await call(`/api/app/covers/holdings/${enc(holdingId)}/setup`, { method: "PUT", key }));
  },
};

export const backendCoverProfile: CoverProfileAdapter = {
  async get() {
    return parse(coverProfileIn, await call("/api/app/covers/cover-profile"));
  },
};
