// One place for every chat time budget, shared by the browser adapter and the BFF so they cannot drift apart.
//
// Backend evidence (CoverSaath repo, read only):
//  - src/features/ai-analysis/chat-runtime.js:17  CHAT_GATEWAY_LIMITS = { timeoutMs: 30_000, queueTimeoutMs: 5_000, ... }
//    so one model call runs at most 30 s after waiting at most 5 s in the queue.
//  - src/features/ai-analysis/model-gateway.js:155  AbortSignal.timeout(limits.timeoutMs) per provider call, maxRetries 0.
//  - src/backend/services/chat-v1-service.js:340 / :413 / :427  a turn makes up to two model calls in sequence
//    (routeQuestion, then modelAnswer). `meta` is emitted between them, or after both when CHAT_DIGEST_ENABLED is on (:1259); `stage` events
//    (chat-sse/v2) may come before `meta`, so the app never waits for `meta`.
//  - chat-runtime.js callRouted (:104-:130) fails over provider by provider; each attempt has its own 30 s limit.
// The backend ends a turn at its own deadline (CHAT_TURN_TIMEOUT, about 25 s); the client still sets a larger cap for a backend that never answers.

/** Longest one backend model call can take: queue wait plus the call limit (chat-runtime.js:17). */
export const BACKEND_MODEL_CALL_MAX_MS = 5_000 + 30_000;
/** Safety margin on top of the backend bound for network and the BFF hop. */
const MARGIN_MS = 10_000;

/**
 * Longest silence from the backend before the BFF cuts the stream. The backend writes a heartbeat about every 5 s (CoverSaath contracts/chat.js:63)
 * and the BFF forwards it, so three missed heartbeats (15 s) plus 3 s for proxy jitter is a real stall, never a slow model call.
 * It sits below the backend's 25 s deadline, so a cut turn may still commit; the stored-answer reconcile (RECONCILE_*) recovers it.
 */
export const TURN_IDLE_MS = 18_000;
/** Browser idle cut: slightly past the BFF cut so the BFF's coded BACKEND_TIMEOUT frame and its log line arrive first. */
export const BROWSER_IDLE_MS = TURN_IDLE_MS + 4_000; // 22 s
/** Waits before each stored-answer read after a turn is cut (0 = at once), and the cap for one read. */
export const RECONCILE_DELAYS_MS: readonly number[] = [0, 3_000, 6_000, 9_000];
export const RECONCILE_CALL_MS = 4_000;
/** BFF cap for a whole streamed turn: route call plus answer call plus margin. Failover past two calls ends as BACKEND_TIMEOUT. */
export const TURN_TIMEOUT_MS = 2 * BACKEND_MODEL_CALL_MAX_MS + MARGIN_MS; // 80 s
/** Browser watchdog: slightly past the BFF cap so the BFF's coded BACKEND_TIMEOUT arrives first. */
export const TURN_WATCHDOG_MS = TURN_TIMEOUT_MS + 5_000; // 85 s
/** BFF cap for the non-stream chat call: one model call plus margin. */
export const CHAT_TIMEOUT_MS = BACKEND_MODEL_CALL_MAX_MS + MARGIN_MS; // 45 s
/** Vercel maxDuration (seconds) for the routes, above the matching BFF cap. */
export const TURN_MAX_DURATION_S = 90;
export const CHAT_MAX_DURATION_S = 60;

/** The backend ends a turn that runs past its own deadline (about 25 s) with one `error { code: CHAT_TURN_TIMEOUT }`. Nothing is stored, so the same message can be sent again. */
export const CHAT_TURN_TIMEOUT = "CHAT_TURN_TIMEOUT";
/** Codes that mean "ran out of time": the backend's own deadline, the BFF idle cut and the browser watchdog. */
export const isTurnTimeout = (code: string): boolean => code === CHAT_TURN_TIMEOUT || code === "BACKEND_TIMEOUT";

/** After this long without an answer the page adds "Still working…" next to the pending turn. It is only a status line: the turn keeps running. */
export const SLOW_AFTER_MS = 10_000;
/** Browser deadline for the non-stream assistant call (Ask panel). Slightly past CHAT_TIMEOUT_MS so the BFF's coded BACKEND_TIMEOUT arrives first. */
export const ASSISTANT_DEADLINE_MS = CHAT_TIMEOUT_MS + 5_000; // 50 s
