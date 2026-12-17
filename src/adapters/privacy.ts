import { z } from "zod";
import { AdapterError, type PrivacyAdapter } from "./types";

// Browser client for the same-origin "Your data" BFF (/api/app/my-data/*, /api/app/analytics/consent). It never sees the
// backend or the session token. Every JSON body is parsed; a body it cannot read is BACKEND_BAD_RESPONSE.

/** Fired on window after the analytics choice is stored, so the page's trackers can start or stop (A5 listens to this name). */
export const ANALYTICS_CONSENT_EVENT = "knowvia:analytics-consent";
export const ANALYTICS_CONSENT_CHANNEL = "knowvia:analytics-consent";
export const ANALYTICS_CONSENT_STORAGE_KEY = "knowvia.analytics.consent";

export type AnalyticsChoice = "granted" | "denied";

const isChoice = (v: unknown): v is AnalyticsChoice => v === "granted" || v === "denied";

/** Broadcasts the analytics choice to this tab (CustomEvent) and other open tabs (BroadcastChannel + localStorage storage event). */
export function broadcastAnalyticsChoice(choice: AnalyticsChoice): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_EVENT, { detail: choice }));
  const payload = { choice, at: Date.now() };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(ANALYTICS_CONSENT_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts; localStorage still covers other tabs.
  }
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota/private-mode restrictions; same-tab tracking still stopped above.
  }
}

/** Subscribes to analytics choice changes from this tab or other open tabs. */
export function subscribeAnalyticsChoice(onChange: (choice: AnalyticsChoice) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onEvent = (e: Event) => {
    const choice = (e as CustomEvent<unknown>).detail;
    if (isChoice(choice)) onChange(choice);
  };
  window.addEventListener(ANALYTICS_CONSENT_EVENT, onEvent);

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(ANALYTICS_CONSENT_CHANNEL);
      channel.addEventListener("message", (e: MessageEvent) => {
        const raw = e.data as { choice?: unknown } | null;
        if (isChoice(raw?.choice)) onChange(raw.choice);
      });
    }
  } catch {
    channel = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key !== ANALYTICS_CONSENT_STORAGE_KEY || !e.newValue) return;
    try {
      const parsedPayload = JSON.parse(e.newValue) as { choice?: unknown } | null;
      if (isChoice(parsedPayload?.choice)) onChange(parsedPayload.choice);
    } catch {
      // Ignore malformed cross-tab payloads.
    }
  };
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(ANALYTICS_CONSENT_EVENT, onEvent);
    window.removeEventListener("storage", onStorage);
    try {
      channel?.close();
    } catch {
      // Ignore close errors.
    }
  };
}

const consentsIn = z.object({
  consents: z.array(z.object({ id: z.string(), purpose: z.string(), label: z.string(), recipients: z.array(z.string()), grantedAt: z.string() })),
});
const analyticsIn = z.object({ analytics: z.enum(["granted", "denied"]) });
const eraseIn = z.object({ pending: z.number() });

async function call(path: string, init: { method?: "GET" | "POST" | "DELETE"; json?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { "x-knowvia-app": "1" };
  if (init.json !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, { method: init.method ?? "GET", cache: "no-store", headers, body: init.json === undefined ? undefined : JSON.stringify(init.json) });
  } catch {
    throw new AdapterError("BACKEND_UNREACHABLE", true);
  }
  if (!res.ok) {
    const b = ((await res.json().catch(() => null)) ?? {}) as { code?: unknown; retryable?: unknown };
    throw new AdapterError(typeof b.code === "string" ? b.code : res.status === 401 ? "UNAUTHENTICATED" : "BACKEND_UNREACHABLE", b.retryable === true || res.status >= 500);
  }
  return res;
}

async function parsed<T>(res: Response, schema: z.ZodType<T>): Promise<T> {
  const r = schema.safeParse(await res.json().catch(() => null));
  if (!r.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
  return r.data;
}

export const backendPrivacy: PrivacyAdapter = {
  async exportData() {
    return (await call("/api/app/my-data/export")).blob();
  },
  async eraseHousehold() {
    const out = await parsed(await call("/api/app/my-data/erase", { method: "POST", json: { confirm: "DELETE" } }), eraseIn);
    return { pending: out.pending };
  },
  async listConsents() {
    return (await parsed(await call("/api/app/my-data/consents"), consentsIn)).consents;
  },
  async withdrawConsent(id) {
    await call(`/api/app/my-data/consents/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  async analytics() {
    return (await parsed(await call("/api/app/analytics/consent"), analyticsIn)).analytics;
  },
  async setAnalytics(choice) {
    // Withdrawal must stop the page's trackers at once even if the backend call fails (the BFF expires the cookie either way),
    // so "denied" notifies in finally; "granted" notifies only after the backend stored the opt-in.
    try {
      await call("/api/app/analytics/consent", { method: "POST", json: { choice, requestId: crypto.randomUUID() } });
      if (choice === "granted") broadcastAnalyticsChoice(choice);
    } finally {
      if (choice === "denied") broadcastAnalyticsChoice(choice);
    }
  },
};

// One person's data (Settings > Your data > "One person's data"). Standalone rather than on PrivacyAdapter: the adapter registry
// has no mock for these, and a mock must never invent an export or an erasure.
const MEMBER_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const memberErasureIn = z.object({ status: z.enum(["erased", "erasure_pending_storage"]), pending: z.number() });

export const memberPrivacy = {
  async exportMember(memberId: string): Promise<Blob> {
    if (!MEMBER_ID.test(memberId)) throw new AdapterError("INVALID_INPUT");
    return (await call(`/api/app/my-data/members/${encodeURIComponent(memberId)}/export`)).blob();
  },
  /** `typed` is the word the person typed; the BFF accepts only the literal DELETE. Answers what the backend confirmed. */
  async eraseMember(memberId: string, typed: string): Promise<{ status: "erased" | "erasure_pending_storage"; pending: number }> {
    if (!MEMBER_ID.test(memberId)) throw new AdapterError("INVALID_INPUT");
    return parsed(await call(`/api/app/my-data/members/${encodeURIComponent(memberId)}/erase`, { method: "POST", json: { confirm: typed } }), memberErasureIn);
  },
};
