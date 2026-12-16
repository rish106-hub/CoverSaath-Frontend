export const SESSION_STATE_PREFIX = "kv:screen:v1:";
export const MOCK_STATE_PREFIX = "kv:mock:v1:";

/** Persist mock adapter edits in browser sessions while keeping test runs hermetic. */
export function canPersistMockState(): boolean {
  return typeof window !== "undefined" && process.env.NODE_ENV !== "test";
}

/** Reads a JSON value from sessionStorage under the given prefix, returning null when missing or invalid. */
export function readSessionJson<T>(key: string, prefix = SESSION_STATE_PREFIX): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(prefix + key);
    if (raw === null) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Writes a JSON value to sessionStorage under the given prefix, or removes it when undefined. */
export function writeSessionJson(key: string, value: unknown, prefix = SESSION_STATE_PREFIX): void {
  if (typeof window === "undefined") return;
  try {
    if (value === undefined) window.sessionStorage.removeItem(prefix + key);
    else window.sessionStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    /* ignore storage unavailable or quota errors */
  }
}

/** Removes a single key from sessionStorage under the given prefix. */
export function removeSessionJson(key: string, prefix = SESSION_STATE_PREFIX): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(prefix + key);
  } catch {
    /* ignore storage unavailable errors */
  }
}

/** Removes all session screen-state and mock-state entries while leaving unrelated keys intact. */
export function clearSessionScreenState(): void {
  if (typeof window === "undefined") return;
  try {
    const storage = window.sessionStorage;
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const k = storage.key(i);
      if (k && (k.startsWith(SESSION_STATE_PREFIX) || k.startsWith(MOCK_STATE_PREFIX))) {
        storage.removeItem(k);
      }
    }
  } catch {
    /* ignore storage unavailable errors */
  }
}
