import { z } from "zod";
import { PATH_ID } from "./covers-contract";

// Wire contract of the chat and hospital routes under /api/app (chat threads, streamed turns, hospitals by pincode). Shared by the BFF
// (input allow-lists, event shaping) and the browser adapter. It mirrors CoverSaath src/contracts/chat.js (chat v1, PR #102) and renames
// snake_case to camelCase at the BFF. zod objects drop unknown keys, so a field the backend adds later never reaches the page.
// Deterministic backend code decides; a model only drafts prose, and every answer names the facts it used. Money in `computed` is in paise.

const id = z.string().min(1).max(128).regex(PATH_ID);
export const CHAT_MESSAGE_MAX = 1000;
export const PINCODE = /^[1-9]\d{5}$/;

export const threadIn = z.object({ id, holdingId: id.nullish() });
export type ThreadView = z.infer<typeof threadIn>;

/** Structured inputs of a planned-procedure question. Amounts in whole rupees; the backend converts them. */
export const procedureIn = z.object({
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  estimatedCostInr: z.number().int().min(0).max(100_000_000),
  roomRentPerDayInr: z.number().int().min(0).max(10_000_000),
  stayDays: z.number().int().min(0).max(365),
}).strict();
export type ProcedureInput = z.infer<typeof procedureIn>;

/** What the page sends for one turn. `voice` means the message is the transcript of a spoken question. No audio is sent or kept here. */
export const turnIn = z.object({
  message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX),
  inputKind: z.enum(["text", "voice"]).default("text"),
  procedure: procedureIn.optional(),
}).strict();
export type TurnInput = z.input<typeof turnIn>;

export const FACT_STATUSES = ["extracted_unverified", "conflicting", "unknown", "reviewed_reference", "user_confirmed"] as const;
/** DEAD on the wire: the backend sends no `citation` on facts or answers (contract 10.3). Kept only because ChatView.tsx still reads it; remove with that read. */
export const citationView = z.object({
  documentKind: z.string().max(40).nullish(),
  documentId: z.string().max(128).nullish(),
  page: z.number().int().min(1).max(10_000).nullish(),
  quote: z.string().max(400).nullish(),
});
export type Citation = z.infer<typeof citationView>;

/**
 * Backend answer sources (CoverSaath chat-v1-service.js:483,686-696,1207-1217), three kinds: `fact`, `wording`, `insurer_wording`.
 * `ref` is the clause reference; the page is 1-based and null for an insurer line. An insurer line never carries a document id to the browser (it would be an internal reference-document id). `holdingId` is null when a line cannot be tied to one holding.
 */
export const sourceView = z.object({
  kind: z.string().max(40),
  /** Backend marks a wording source quoted from the policy schedule ("policy_schedule"). */
  documentKind: z.string().max(40).nullish(),
  documentId: z.string().max(128).nullish(),
  page: z.number().int().min(1).max(10_000).nullish(),
  ref: z.string().max(200).nullish(),
  /** Kind `insurer_wording` (ADR 0039): the insurer's own wording, with no document of the household behind it. Tier is `insurer_wording` too. */
  tier: z.string().max(40).nullish(),
  quote: z.string().max(400).nullish(),
  label: z.string().max(200).nullish(),
  holdingId: z.string().max(128).nullish(),
}).transform((source) => (source.kind === "insurer_wording" ? { ...source, documentId: null } : source));
export type AnswerSource = z.infer<typeof sourceView>;

export const factUsed = z.object({
  factId: z.string().max(128),
  factKey: z.string().max(80),
  label: z.string().max(200),
  status: z.enum(FACT_STATUSES),
  sourceTier: z.string().max(40).nullish(),
  valueText: z.string().max(400).nullish(),
  /** The holding the fact belongs to; a household can hold several policies. */
  holdingId: z.string().max(128).nullish(),
  /** Backend marks a product term where the insurer's own wording governs. */
  checkWithInsurer: z.boolean().default(false),
  citation: citationView.nullish(),
});
export type FactUsed = z.infer<typeof factUsed>;

/** answer-card/v1 (CoverSaath src/contracts/answer-card.js). Tier `ida_wording` with status `extracted_unverified` is the insurer's wording, not checked. */
export const cardSourceView = z.object({
  id: z.string().max(128).nullish(),
  factIds: z.array(z.string().max(128)).max(20).default([]),
  tier: z.string().max(40),
  status: z.string().max(40),
  page: z.number().int().min(1).max(10_000).nullish(),
  quote: z.string().max(400).nullish(),
  label: z.string().max(120).nullish(),
  /** Points the PDF panel at the exact page; null when the source is not the household's own PDF. */
  view: z.object({ documentId: z.string().max(128), page: z.number().int().min(1).max(10_000) }).nullish(),
  holdingId: z.string().max(128).nullish(),
});
export const cardConditionView = z.object({ kind: z.string().max(40), text: z.string().max(600), sourceIds: z.array(z.string().max(128)).max(20).default([]) });
/** `call_insurer` is never shown (backend rule, RM4.5); any kind this app does not know is dropped with it. `show_contact` carries the insurer helpline the backend guard attached (CoverSaath PR #364). */
export const CARD_ACTION_KINDS = ["answer_question", "find_hospital", "upload_document", "ask_followup", "grievance_path", "show_contact"] as const;
const CARD_ACTION_ALLOWED: ReadonlySet<string> = new Set(CARD_ACTION_KINDS);
/** Only these two kinds may carry a contact (answer-card.js: contactId and contact are allowed on grievance_path and show_contact only). */
const CONTACT_ACTION_KINDS: ReadonlySet<string> = new Set(["show_contact", "grievance_path"]);
// Same patterns as the backend's isValidContact (answer-card.js), re-checked here as defence in depth: a phone is an Indian toll-free number only
// (a mobile or landline is never shown as the insurer's line), an e-mail is plain address syntax. Anything else is dropped, never shown.
const TOLL_FREE_PHONE = /^18(?:00|60)(?:[\s-]?\d){6,7}$/;
const CONTACT_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export const contactView = z.object({ kind: z.enum(["phone", "email"]), value: z.string().max(254) })
  .refine((c) => (c.kind === "phone" ? TOLL_FREE_PHONE.test(c.value) : CONTACT_EMAIL.test(c.value)));
export type ContactView = z.infer<typeof contactView>;
/** Prefilled e-mail the backend drafts on a Depends answer (CoverSaath PR #416). It holds no contact value: the To address is the e-mail contact's value. */
export const emailDraftView = z.object({
  subject: z.string().min(1).max(140).refine((text) => !/[\r\n]/.test(text)),
  body: z.string().min(1).max(2000),
});
export type EmailDraftView = z.infer<typeof emailDraftView>;
// Same shapes as the backend containsContactValue: a draft that carries a toll-free number, a mobile number or an e-mail address is dropped, never shown.
const DRAFT_TOLL_FREE = /\b18(?:00|60)(?:[\s-]?\d){6,7}\b/;
const DRAFT_MOBILE = /(?:\+?91[\s-]?)?\b[6-9](?:[\s-]?\d){9}\b/;
const DRAFT_EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const draftHoldsContactValue = (d: EmailDraftView) => [d.subject, d.body].some((text) => DRAFT_TOLL_FREE.test(text) || DRAFT_MOBILE.test(text) || DRAFT_EMAIL.test(text));
export const cardActionView = z.object({
  kind: z.string().max(40), label: z.string().max(120), contactId: z.string().max(128).nullish(), contact: contactView.optional().catch(undefined),
  emailDraft: emailDraftView.optional().catch(undefined),
});
export type CardActionView = z.infer<typeof cardActionView>;
export const clarifyOptionView = z.object({
  label: z.string().min(1).max(48),
  description: z.string().max(90).default(""),
});
export const clarifyQuestionView = z.object({
  id: z.string().min(1).max(16),
  header: z.string().min(1).max(24),
  prompt: z.string().min(1).max(140),
  multiSelect: z.boolean().default(false),
  options: z.array(clarifyOptionView).min(2).max(4),
});
export const clarificationsView = z.object({
  intro: z.string().min(1).max(140),
  questions: z.array(clarifyQuestionView).min(1).max(3),
});
export type ClarifyQuestionView = z.infer<typeof clarifyQuestionView>;
export type ClarificationsView = z.infer<typeof clarificationsView>;
/** Only what the page shows. Anything the backend adds is dropped; a card that does not fit is left out, not an error. */
export const cardView = z.object({
  status: z.string().max(40).nullish(),
  verdict: z.string().max(40).nullish(),
  /** CoverSaath #570: the limit class of a limit answer, read before `verdict`. "applies" rides with verdict covered ("Yes." = a limit applies),
   *  "none" with not_covered ("No." = no limit, not "not covered"). Absent on every other card; an unknown value is dropped, never an error. */
  limit: z.enum(["applies", "none"]).optional().catch(undefined),
  headline: z.string().max(400).nullish(),
  explanation: z.string().max(600).nullish(),
  conditions: z.array(cardConditionView).max(6).default([]),
  sources: z.array(cardSourceView).max(8).default([]),
  actions: z.array(z.unknown()).max(10).default([]).transform((list) => list.flatMap((item) => {
    const r = cardActionView.safeParse(item);
    if (!r.success || !CARD_ACTION_ALLOWED.has(r.data.kind)) return [];
    const { contact, emailDraft, ...rest } = r.data;
    // A show_contact without a valid contact has nothing to show, so it is dropped; a contact on any other kind is never passed on.
    if (r.data.kind === "show_contact" && !contact) return [];
    const view: CardActionView = contact && CONTACT_ACTION_KINDS.has(r.data.kind) ? { ...rest, contact } : rest;
    // A draft belongs to an e-mail show_contact only, and never carries a contact value of its own.
    if (r.data.kind === "show_contact" && contact?.kind === "email" && emailDraft && !draftHoldsContactValue(emailDraft)) view.emailDraft = emailDraft;
    return [view];
  })),
  followups: z.array(z.string().max(200)).max(3).default([]),
  /** Only with an open conflict: the readings the owner can tap. Exactly what the resolve route takes. */
  choices: z.array(z.object({ conflictId: z.string().max(128), factId: z.string().max(128), label: z.string().max(120), page: z.number().int().min(1).max(10_000).nullable() })).max(4).optional(),
  /** Dynamic context clarification prompt rendered as interactive chips when the answer depends on missing user context. */
  clarifications: clarificationsView.optional().catch(undefined),
});
export type CardView = z.infer<typeof cardView>;

const check = z.object({ id: z.string().max(80), status: z.enum(["ok", "attention", "info", "unknown"]), detail: z.string().max(600), factIds: z.array(z.string().max(128)).max(20).default([]) });
export const computedView = z.object({
  version: z.union([z.number(), z.string().max(20)]).optional(),
  checks: z.array(check).max(20),
  summary: z.object({ estimateMinor: z.number(), insurerShareMinor: z.number(), youPayMinor: z.number(), basis: z.string().max(200).nullish() }).nullish(),
  missingInputs: z.array(z.string().max(80)).max(20).default([]),
});
export type Computed = z.infer<typeof computedView>;

// meta: CoverSaath chat.js:31-32, chat-v1-service.js:1110-1113 (digest off) and :1259 (digest on, sent late with fallback_reason and model_calls).
export const metaEvent = z.object({
  threadId: z.string().max(128),
  intent: z.string().max(60),
  retrievalMode: z.enum(["vector", "keyword", "facts_only", "digest"]),
  factsAvailable: z.number().int().min(0).optional(),
  openConflicts: z.number().int().min(0).optional(),
  fallbackReason: z.string().max(60).nullish(),
  modelCalls: z.number().int().min(0).max(100).optional(),
  modelErrorClass: z.string().max(60).optional(),
});
/** Pipeline stages the backend reports, in run order (contract section 10.2; CHAT_STAGE_IDS in CoverSaath chat.js once T5 lands). No text rides along. */
export const STAGE_IDS = ["declines", "member", "memory", "bank", "router", "wording", "model"] as const;
export const stageEvent = z.object({ id: z.enum(STAGE_IDS) });
export const deltaEvent = z.object({ text: z.string().max(2000) });
export const answerEvent = z.object({
  turnId: z.string().max(128),
  status: z.enum(["evidence_found", "unknown"]),
  intent: z.string().max(60),
  answer: z.string().max(8000),
  answerSource: z.enum(["model", "deterministic"]),
  factsUsed: z.array(factUsed).max(50),
  computed: computedView.nullish(),
  openConflicts: z.array(z.object({ conflictId: z.string().max(128), factKey: z.string().max(80), holdingId: z.string().max(128).nullish() })).max(50).default([]),
  /** DEAD: no backend producer (contract 10.3). Kept only because components/chat/ChatView.tsx still reads it; remove with that read (UI fence, follow-up). */
  citations: z.array(citationView).max(20).optional(),
  /** Milliseconds from the start of the turn to this event (chat-sse/v2). Absent from a backend that predates it. */
  elapsedMs: z.number().int().min(0).optional(),
  sources: z.array(sourceView).max(20).optional(),
  card: cardView.nullish().catch(undefined),
  /** "numbers_unverified" when the model wrote figures that were not checked against a fact. Unknown values are kept as text, never shown raw. */
  modelStatus: z.string().max(60).optional(),
  modelErrorClass: z.string().max(60).optional(),
  /** Present only when the backend has CHAT_FEEDBACK_ENABLED on (CoverSaath chat.js nps_due note). Key present = feedback is on; true = ask the NPS question on this answer. */
  npsDue: z.boolean().optional(),
});
export const errorEvent = z.object({ code: z.string().max(60) });
/** Stored answers of a thread after a turn id (backend GET .../turns?after=). Never more than five turns. */
export const storedTurnsIn = z.object({ state: z.enum(["answered", "pending"]), turns: z.array(answerEvent.extend({ recovered: z.literal(true) })).max(5) });
export type TurnStage = z.infer<typeof stageEvent>;
export type TurnMeta = z.infer<typeof metaEvent>;
export type TurnAnswer = z.infer<typeof answerEvent>;

export type TurnEvent =
  | { type: "meta"; data: TurnMeta }
  | { type: "stage"; data: z.infer<typeof stageEvent> }
  | { type: "delta"; data: z.infer<typeof deltaEvent> }
  | { type: "answer"; data: TurnAnswer }
  | { type: "error"; data: z.infer<typeof errorEvent> }
  | { type: "done"; data: Record<string, never> };

// ---- Hospitals ----------------------------------------------------------------------------------------------------------------
// Backend route GET /api/v1/holdings/:id/hospitals?pincode= is pending (S-C2). Shape agreed: { hospitals: [{ id, name, address, city, pincode, cashless }] }.

export const hospitalView = z.object({
  id: z.string().min(1).max(128),
  name: z.string().max(200),
  address: z.string().max(400).nullish(),
  city: z.string().max(100).nullish(),
  pincode: z.string().max(10).nullish(),
  cashless: z.boolean(),
});
export type HospitalView = z.infer<typeof hospitalView>;
export const hospitalsIn = z.object({ hospitals: z.array(hospitalView).max(200), truncated: z.boolean().optional() });
export type Hospitals = z.infer<typeof hospitalsIn>;

// ---- Answer feedback and NPS ----------------------------------------------------------------------------------------------------
// Copied from CoverSaath origin/main src/contracts/chat.js:38-47 (CHAT_FEEDBACK_VALUES, CHAT_FEEDBACK_REASONS, CHAT_FEEDBACK_REASONS_MAX,
// CHAT_NPS_REQUEST_KEYS). Closed lists: no free text rides along. Backend request caps: feedback 512 bytes, NPS 256 bytes.

export const FEEDBACK_VALUES = ["up", "down"] as const;
export const FEEDBACK_REASONS = ["wrong_answer", "not_clear", "did_not_answer", "wrong_source", "too_long"] as const;
export const FEEDBACK_REASONS_MAX = 3;
export const FEEDBACK_BODY_MAX_BYTES = 512;
export const NPS_BODY_MAX_BYTES = 256;
/** Code the backend (and so the BFF) answers with, status 503, while CHAT_FEEDBACK_ENABLED is off. */
export const FEEDBACK_DISABLED_CODE = "CHAT_FEEDBACK_DISABLED";
/** Plain-language label for each reason chip. */
export const FEEDBACK_REASON_LABEL: Record<(typeof FEEDBACK_REASONS)[number], string> = {
  wrong_answer: "Wrong answer",
  not_clear: "Not clear",
  did_not_answer: "Did not answer my question",
  wrong_source: "Wrong source",
  too_long: "Too long",
};

export const feedbackIn = z.object({
  value: z.enum(FEEDBACK_VALUES),
  reasons: z.array(z.enum(FEEDBACK_REASONS)).max(FEEDBACK_REASONS_MAX).optional(),
}).strict()
  .refine((f) => f.reasons === undefined || f.value === "down", { message: "reasons only with a thumbs down", path: ["reasons"] })
  .refine((f) => !f.reasons || new Set(f.reasons).size === f.reasons.length, { message: "reasons must be unique", path: ["reasons"] });
export type FeedbackInput = z.infer<typeof feedbackIn>;

/** Either a 0..10 score or a dismissal, never both and never neither. */
export const npsIn = z.union([
  z.object({ score: z.number().int().min(0).max(10) }).strict(),
  z.object({ dismissed: z.literal(true) }).strict(),
]);
export type NpsInput = z.infer<typeof npsIn>;
