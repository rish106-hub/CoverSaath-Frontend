import { AdapterError, type PrivacyAdapter } from "../types";
import { ANALYTICS_CONSENT_EVENT } from "../privacy";
import { delay } from "./delay";

// Demo parity for Settings > Your data. Everything here is synthetic. Erasing is refused: the demo household is shared and read only.

const initialConsents = () => [
  { id: "demo-consent-1", purpose: "document_processing", label: "Reading your policy documents", recipients: ["sarvam"], grantedAt: "2026-12-01T09:00:00.000Z" },
  { id: "demo-consent-2", purpose: "coverage_reconstruction", label: "Answering your questions about your cover", recipients: ["gemini", "voyage"], grantedAt: "2026-12-01T09:05:00.000Z" },
];
let consents = initialConsents();
let analytics: "granted" | "denied" = "denied";

/** Test hook: puts the demo state back to its start. */
export function resetMockPrivacy(): void {
  consents = initialConsents();
  analytics = "denied";
}

export const mockPrivacy: PrivacyAdapter = {
  exportData: () => delay(new Blob([JSON.stringify({ household: { id: "demo", displayName: "Demo household" }, members: [], policies: [] }, null, 2)], { type: "application/json" })),
  eraseHousehold: async () => {
    throw new AdapterError("DEMO_READ_ONLY");
  },
  listConsents: () => delay(consents.map((c) => ({ ...c, recipients: [...c.recipients] }))),
  withdrawConsent: async (id) => {
    consents = consents.filter((c) => c.id !== id);
    await delay(undefined);
  },
  analytics: () => delay(analytics),
  setAnalytics: async (choice) => {
    analytics = choice;
    await delay(undefined);
    window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_EVENT, { detail: choice }));
  },
};
