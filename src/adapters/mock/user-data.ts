import type { OnboardingAdapter, PreferencesAdapter, UiOnboarding, UiPrefs } from "../types";
import { canPersistMockState, MOCK_STATE_PREFIX, readSessionJson, writeSessionJson } from "@/lib/session-screen-state";
import { delay } from "./delay";

// backend gap: persisted in sessionStorage in browser sessions (in memory during tests). The real implementations are in ../user-data.ts.
const DEFAULTS: UiPrefs = {
  sources: { gmail: true, digilocker: true, abha: false },
  notify: { whatsapp: true, email: true, calendar: false },
  sharing: { rohan: true, mother: true, father: false },
  voice: "both",
  reduced: false,
  theme: "light",
};
let prefs: UiPrefs | null = null;
let onboarding: UiOnboarding | null = null;

function readPrefs(): UiPrefs | null {
  if (canPersistMockState()) {
    const stored = readSessionJson<UiPrefs>("prefs", MOCK_STATE_PREFIX);
    return stored && typeof stored === "object" ? stored : null;
  }
  return prefs ? structuredClone(prefs) : null;
}

function writePrefs(next: UiPrefs): void {
  if (canPersistMockState()) {
    writeSessionJson("prefs", next, MOCK_STATE_PREFIX);
    return;
  }
  prefs = structuredClone(next);
}

function readOnboarding(): UiOnboarding | null {
  if (canPersistMockState()) {
    const stored = readSessionJson<UiOnboarding>("onboarding", MOCK_STATE_PREFIX);
    return stored && typeof stored === "object" ? stored : null;
  }
  return onboarding ? structuredClone(onboarding) : null;
}

function writeOnboarding(next: UiOnboarding): void {
  if (canPersistMockState()) {
    writeSessionJson("onboarding", next, MOCK_STATE_PREFIX);
    return;
  }
  onboarding = structuredClone(next);
}

export const mockPreferences: PreferencesAdapter = {
  get: () => delay(readPrefs()),
  save: async (p) => {
    const next = structuredClone(p);
    writePrefs(next);
    return delay(structuredClone(next));
  },
  update: async (patch) => {
    const next = { ...(readPrefs() ?? DEFAULTS), ...patch };
    writePrefs(next);
    return delay(structuredClone(next));
  },
};

export const mockOnboarding: OnboardingAdapter = {
  get: () => delay(readOnboarding()),
  save: async (next) => {
    const copy = structuredClone(next);
    writeOnboarding(copy);
    return delay(structuredClone(copy));
  },
};
