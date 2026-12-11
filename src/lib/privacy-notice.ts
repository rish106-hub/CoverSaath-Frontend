import { PRIVACY_CONTACT } from "@/lib/privacy-contact";

/**
 * The privacy notice, in one place. /privacy renders from PRIVACY_NOTICE and every consent grant sent by the BFF records one of
 * the version strings below, so the notice a person saw is the notice the backend stored. Pure data: safe to import from the
 * browser and from server code.
 *
 * FOR LEGAL REVIEW: every string in this file (notice text, processor roles, regions, retention, rights, versions) is first-version
 * wording and not final. Provider regions marked "not yet confirmed" are UNVERIFIED (PLAN B11/B15); do not state them as fact.
 */

export const PRIVACY_NOTICE_VERSION = "privacy-v2-draft";
export const ANALYTICS_NOTICE_VERSION = "analytics-notice/v1-draft";
export const CHAT_NOTICE_VERSION = "chat-notice/v1-draft";
export const DOCUMENT_NOTICE_VERSION = "document-notice/v1-draft";
/** Sent with the adult attestation (POST /api/v1/notice-acceptances). */
export const ADULT_ATTESTATION_VERSION = "adult-v1";

export type Processor = { id: string; name: string; role: string; region: string };

const UNCONFIRMED = "Not yet confirmed";

/** FOR LEGAL REVIEW. The id set is pinned by tests: a provider that touches personal data must be listed here. */
const PROCESSORS: Processor[] = [
  { id: "aws", name: "Amazon Web Services", role: "Runs our servers and database and keeps your documents in encrypted storage.", region: "Sydney (ap-southeast-2)" },
  {
    id: "sarvam", name: "Sarvam AI", role: "Reads the text of a document you add, so details such as sum insured and waiting periods can be pulled out.",
    // B11: the vendor offers no remote delete today. FOR LEGAL REVIEW.
    region: `${UNCONFIRMED}. A copy may stay with this provider after you delete a document, until its terms are confirmed.`,
  },
  { id: "google_gemini", name: "Google (Gemini)", role: "Language model that reads document text and writes the answers to your questions.", region: UNCONFIRMED },
  { id: "anthropic", name: "Anthropic", role: "Language model provider that may be used to read document text and answer your questions.", region: UNCONFIRMED },
  { id: "openai", name: "OpenAI", role: "Language model provider that may be used to read document text and answer your questions.", region: UNCONFIRMED },
  { id: "voyage", name: "Voyage AI", role: "Turns your question and policy passages into search vectors so the right passage is found.", region: UNCONFIRMED },
  { id: "gnani", name: "Gnani.ai", role: "Turns your voice into text when you use voice, only after you allow it.", region: UNCONFIRMED },
  { id: "google_browser_speech", name: "Google (browser speech)", role: "Your browser may send your voice to Google for speech recognition when you use voice without Gnani, only after you allow it.", region: UNCONFIRMED },
  { id: "posthog", name: "PostHog", role: "Counts how the app is used, only if you allow analytics.", region: UNCONFIRMED },
  { id: "cloudflare", name: "Cloudflare", role: "Delivers and protects the website. Its analytics run only if you allow analytics.", region: UNCONFIRMED },
  { id: "vercel", name: "Vercel", role: "Hosts the website. Its analytics run only if you allow analytics.", region: UNCONFIRMED },
  { id: "razorpay", name: "Razorpay", role: "Takes payment when you add a policy beyond the free one. We never see your card details.", region: UNCONFIRMED },
  { id: "google_sign_in", name: "Google (Sign in with Google)", role: "Confirms who you are when you choose to sign in with Google.", region: UNCONFIRMED },
];

export const PRIVACY_NOTICE = {
  version: PRIVACY_NOTICE_VERSION,
  controller: "Knowvia decides why and how your personal data is used.",
  purposes: [
    "Read the insurance documents you add, so your cover can be explained in plain words.",
    "Answer your questions about your cover, using only what you have added.",
    "Keep your household, people and preferences so the app works the same each time you return.",
    "Count how the app is used, only if you allow analytics.",
  ],
  processors: PROCESSORS,
  transfers: "Our servers are in Sydney (ap-southeast-2). The regions of the providers listed above are not yet confirmed.",
  retention: "Your data is kept while your account exists. When you delete a document, or withdraw a permission, what we read from it is erased. When you delete your household, everything is erased.",
  rights: [
    "See and download the data we hold about you (Settings, Your data).",
    "Correct data that is wrong.",
    "Delete your data.",
    "Withdraw any permission you gave, at any time.",
    "Complain to the Grievance Officer below.",
  ],
  withdraw: "Nothing is read until you say yes. You can withdraw a permission in Settings, Your data, and processing for that purpose stops.",
  grievance: PRIVACY_CONTACT,
} as const;

// Front door trust copy, kept apart from PRIVACY_NOTICE so the one page that shows it reads from a single reviewed object.
export const FRONT_DOOR_TRUST = {
  // FOR LEGAL REVIEW: states what Knowvia does not do (sell policies, call users); must match how the business actually operates.
  promise: "We don't sell policies. No calls.",
  // FOR LEGAL REVIEW: three security and control claims shown before sign-in; each must be true of the shipped product (encryption at rest and in transit, sharing controls, deletion).
  chips: ["Encrypted", "You control sharing", "Delete any time"],
  // FOR LEGAL REVIEW: card title for the page-citation promise below.
  howItWorksTitle: "How Knowvia works",
  // FOR LEGAL REVIEW: promises every answer cites a policy page; must hold for every answer the product gives.
  howItWorks: "Every answer shows the page of your policy it came from.",
} as const;
