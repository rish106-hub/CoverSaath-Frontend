import { z } from "zod";
import { containsUin, HOLDING_STATUSES, RESOLVED_STATUSES, UIN_ID } from "./covers-contract";

// Wire contract of the holding setup route under /api/app/covers/holdings/{id}/setup (CoverSaath GET /api/v1/holdings/{id}/setup and
// POST .../setup/answers), shared by the BFF and the browser adapter. It exists so the setup wizard renders a backend-owned step and
// sends back taps: the app holds no setup wording, no step order and no rules (contract docs/build/fe-backend-contract-2026-12.md
// sections 6 and 12). Views are a union keyed on `version` and `step`; zod objects drop unknown keys, so a field the backend adds later
// (or `ped.inputs`, which is rule-internal) never reaches the page.
// Fields marked NEW in the contract (holdingId, consent, page, suggestedRelation, ageBand, selfQuestion, edgeOptions on the policy
// step) are optional or nullable with no defaults and no transforms, so the backend that is live today still parses and a parsed
// fixture equals its source bytes. A view this union cannot parse is a reload state for the page, never a partial render.
// The UIN is allowed on the confirm_policy item `uin` only (owner decision D1); every other string is still checked by containsUin.
// Legal review: every prompt, label and consent field in these views is backend wording, FOR LEGAL REVIEW, never final.

// Response ids are opaque strings from the backend, bounded but not path-shaped: they are sent back in a body, never put in a URL.
const sid = z.string().min(1).max(128);
const label = z.string().max(300);
const button = z.object({ value: z.string().min(1).max(80), label });
const confirmButton = z.object({ kind: z.literal("confirm"), value: z.string().min(1).max(80), label });
const page = z.number().int().min(1).max(10000).nullable();

export const RELATIONS = ["self", "spouse", "son", "daughter", "mother", "father", "sibling", "in_law", "other"] as const;
export type Relation = (typeof RELATIONS)[number];
export const CONDITIONS = ["diabetes", "hypertension", "asthma", "heart_disease", "thyroid", "kidney", "cancer_history", "mental_health", "other"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const AGE_BANDS = ["0-5", "6-12", "13-17", "18-30", "31-45", "46-60", "61+"] as const;
export const JOB_STATES = ["queued", "running", "done", "failed", "off"] as const;
export const SETUP_VERSIONS = ["holding-setup/v1", "holding-setup/v2"] as const;
export const INPUT_KINDS = ["tap", "typed", "voice"] as const;
export const FALLBACK_REASONS = ["none_found", "read_failed", "not_read"] as const;
const relation = z.enum(RELATIONS);
const condition = z.enum(CONDITIONS);
const version = z.enum(SETUP_VERSIONS);
const v2 = z.literal("holding-setup/v2");
const v1 = z.literal("holding-setup/v1");

// ---- Consent (NEW, owner decision D2) ----------------------------------------------------------------------------------------
/** What the backend asks the person to agree to for setup. The BFF posts `grantRequest` unchanged to POST /api/v1/consents; the browser never supplies it. */
export const grantRequest = z.object({
  purpose: z.literal("profile_intake"),
  noticeVersion: z.string().min(1).max(80),
  evidenceMethod: z.literal("typed"),
  scopes: z.array(z.object({ resourceType: z.string().min(1).max(60), action: z.string().min(1).max(60), dataCategory: z.string().min(1).max(60), recipient: z.string().max(60).nullable() })).min(1).max(10),
});
export type GrantRequest = z.infer<typeof grantRequest>;
export const consentView = z.object({ needed: z.boolean(), purpose: z.literal("profile_intake"), grantRequest: grantRequest.nullable() });
export type SetupConsent = z.infer<typeof consentView>;

/** Body of POST /api/v1/consents for setup: the caller's own grant, with the scopes the backend served. Never built from browser input. */
export const setupConsentBody = (householdId: string, subjectAdultId: string, request: GrantRequest) => ({ householdId, subjectAdultId, ...request });

// ---- Shared view parts -----------------------------------------------------------------------------------------------------
const jobs = z.object({ reading: z.enum(JOB_STATES), wording: z.enum(JOB_STATES) });
const member = z.object({ rowId: sid, memberId: sid, displayName: z.string().max(200), relationToOwner: relation });
const viewBase = {
  holdingId: sid.optional(),
  revision: z.number().int().min(0),
  legalReview: z.literal("pending"),
  jobs,
  consent: consentView.optional(),
  members: z.array(member).max(50),
};

// ---- Items -------------------------------------------------------------------------------------------------------------------
/** The only item that carries a UIN. The shared constant is the format check; a null is a plan the registry has no id for. */
export const policyItem = z.object({
  candidateId: sid,
  insurerName: z.string().max(200),
  productName: z.string().max(200),
  uin: z.string().regex(UIN_ID).nullable().optional(),
  insurerSlug: z.string().max(60).nullable().optional(),
});
export type PolicyItem = z.infer<typeof policyItem>;

const typedEdge = z.object({ value: z.string().min(1).max(80), label, typedInput: z.string().max(60) });
export const personItem = z.object({
  rowId: sid,
  displayName: z.string().max(200),
  question: z.string().max(400),
  actions: z.array(confirmButton).max(4),
  relationKind: z.literal("choose_one"),
  relationButtons: z.array(button).max(12),
  edgeOptions: z.array(typedEdge).max(4),
  page: page.optional(),
  suggestedRelation: relation.nullable().optional(),
  ageBand: z.enum(AGE_BANDS).nullable().optional(),
  selfQuestion: z.string().max(400).nullable().optional(),
});
export type PersonItem = z.infer<typeof personItem>;

const conditionChoiceEdge = z.object({ value: z.string().min(1).max(80), label, typedInput: z.string().max(60).optional() });
// A listed condition the policy prints is keyed by its condition id, or by `other:<words>` for printed text that maps to no known id.
const otherKey = z.string().regex(/^other:[a-z0-9][a-z0-9 ]{0,39}$/);
const listedKey = z.union([condition, otherKey]);
export const declaredItem = z.object({
  rowId: sid, memberId: sid, displayName: z.string().max(200), relationToOwner: relation,
  question: z.string().max(400),
  kind: z.literal("choose_many"),
  listed: z.array(z.object({ conditionId: condition, key: listedKey.optional(), kept: z.boolean().optional(), label, page })).max(20),
  listedDetail: z.array(z.object({ code: z.string().max(40), text: z.string().max(300) })).max(20).optional(),
  alreadyTold: z.array(z.object({ conditionId: condition, label })).max(20).optional(),
  alreadyToldLabel: z.string().max(60).optional(),
  buttons: z.array(button).max(20),
  edgeOptions: z.array(conditionChoiceEdge).max(4),
});
export type DeclaredItem = z.infer<typeof declaredItem>;
export const otherItem = z.object({
  rowId: sid, memberId: sid, displayName: z.string().max(200), relationToOwner: relation,
  kind: z.literal("choose_many"),
  buttons: z.array(button).max(20),
  edgeOptions: z.array(conditionChoiceEdge).max(4),
});
export type OtherItem = z.infer<typeof otherItem>;

/** `ped.inputs` is rule-internal and dropped here (zod strips it). `ruleResultId` is kept for a later "why". */
const ped = z.object({ ruleResultId: z.string().max(128), state: z.string().max(60), verdict: z.string().max(60), coveredFrom: z.string().max(20).nullable(), waitingDays: z.number().int().nullable() });
export const readyPerson = z.object({
  rowId: sid, memberId: sid, displayName: z.string().max(200), relationToOwner: relation, line: z.string().max(1000), reviewLabel: z.string().max(60).optional(),
  conditions: z.array(z.object({ conditionId: condition, label, listedInPolicy: z.boolean(), declaredToInsurer: z.boolean().nullable(), line: z.string().max(1000), ped })).max(20),
});
export const readySummary = z.object({
  lines: z.array(z.string().max(1000)).max(60),
  suggestedQuestions: z.array(z.string().max(300)).max(3),
  people: z.array(readyPerson).max(50),
  detailLines: z.array(z.string().max(1000)).max(60),
});
export type ReadySummary = z.infer<typeof readySummary>;

// ---- Views -------------------------------------------------------------------------------------------------------------------
/** Reading is not done: no names, no buttons, one line to wait on. Tried first because it shares `step` with the people view. */
export const waitView = z.object({ ...viewBase, version, step: z.literal("confirm_people"), reading: z.enum(["queued", "running"]), prompt: z.string().max(400), items: z.tuple([]), members: z.tuple([]) });
export const policyView = z.object({
  ...viewBase, version, step: z.literal("confirm_policy"), prompt: z.string().max(400), why: z.string().max(600),
  items: z.array(policyItem).max(1),
  buttons: z.array(confirmButton).max(2),
  edgeOptions: z.array(z.object({ value: z.string().min(1).max(80), label })).max(2).optional(),
});
export const peopleView = z.object({
  ...viewBase, version, step: z.literal("confirm_people"), prompt: z.string().max(400), why: z.string().max(600),
  items: z.array(personItem).max(50),
  edgeOptions: z.array(typedEdge.extend({ relationButtons: z.array(button).max(12) })).max(2),
  householdMembers: z.array(z.object({ memberId: sid, displayName: z.string().max(200) })).max(50).optional(),
  householdMembersReason: z.enum(FALLBACK_REASONS).optional(),
});
export const declaredView = z.object({ ...viewBase, version: v2, step: z.literal("declared_conditions"), prompt: z.string().max(400), why: z.string().max(600), items: z.array(declaredItem).max(50) });
/** Appears only when the backend has SETUP_OTHER_CONDITIONS_ENABLED on (legal-gated, owner Q2). */
export const otherView = z.object({
  ...viewBase, version: v2, step: z.literal("other_conditions"), prompt: z.string().max(400), why: z.string().max(600),
  items: z.array(otherItem).max(50), buttons: z.array(confirmButton).max(2),
});
export const readyView = z.object({ ...viewBase, version, step: z.literal("ready"), prompt: z.string().max(400), why: z.string().max(600), summary: readySummary });

// Version 1 steps that version 2 replaced (declared_conditions and other_conditions). The live backend serves them until RM2.4 ships.
const legacyConditionItem = z.object({
  rowId: sid, displayName: z.string().max(200), question: z.string().max(400), kind: z.literal("choose_many"),
  buttons: z.array(button).max(20), listed: z.array(z.string().max(300)).max(20), edgeOptions: z.array(conditionChoiceEdge).max(4),
});
const legacyCheckItem = z.object({
  rowId: sid, memberId: sid, declarationId: sid, conditionId: condition, question: z.string().max(400), kind: z.literal("yes_no_unsure"), buttons: z.array(button).max(4),
});
export const declareConditionsLegacyView = z.object({ ...viewBase, version: v1, step: z.literal("declare_conditions"), prompt: z.string().max(400), why: z.string().max(600), items: z.array(legacyConditionItem).max(50) });
export const checkDeclaredLegacyView = z.object({ ...viewBase, version: v1, step: z.literal("check_declared"), prompt: z.string().max(400), why: z.string().max(600), items: z.array(legacyCheckItem).max(50) });

/** Wait view first (it needs `reading`), then the step views. An unknown version or step fails the parse: the page shows a reload state. */
export const setupView = z.union([
  waitView,
  z.discriminatedUnion("step", [policyView, peopleView, declaredView, otherView, readyView, declareConditionsLegacyView, checkDeclaredLegacyView]),
]);
export type SetupView = z.infer<typeof setupView>;
export type SetupStep = SetupView["step"];

/**
 * True when the view holds a UIN anywhere except `items[0].uin` of the confirm_policy step. The format check on that one field is
 * the schema's; here the field is blanked and the whole body goes through the app-wide containsUin refusal.
 */
export const containsUinOutsideConfirmItem = (view: SetupView): boolean =>
  containsUin(view.step === "confirm_policy" ? { ...view, items: view.items.map((item) => ({ ...item, uin: null })) } : view);

// ---- Answers (POST body) -------------------------------------------------------------------------------------------------------
// Mirrors CoverSaath holding-setup-service.js BODY_KEYS and the step normalisers: no other key is accepted, so a stray key is a 400 here.
// The backend still owns every rule (coversExactly, one self, none alone); these are shape checks only.
const rowAnswerPeople = z.object({ rowId: sid, action: z.enum(["confirm", "not_on_policy"]), relationToOwner: relation.optional(), nameFix: z.string().trim().min(1).max(80).optional() }).strict();
const otherLabel = z.string().trim().min(2).max(60);
const answersByStep = {
  confirm_policy: z.object({ choice: z.literal("confirm"), candidateId: sid }).strict(),
  confirm_people: z.object({
    members: z.array(rowAnswerPeople).max(50),
    added: z.array(z.object({ name: z.string().trim().min(1).max(80), relationToOwner: relation }).strict()).max(10).optional(),
  }).strict(),
  declared_conditions: z.object({
    // A row with a kept listed chip is answered on its own, so `added` may be empty; a row with no kept chip still needs one tap
    // (a condition or "none"). Same rule as the backend (CoverSaath #751).
    members: z.array(z.object({
      rowId: sid, keptListed: z.array(listedKey).max(20), added: z.array(z.union([condition, z.literal("none")])).max(10),
      otherLabel: otherLabel.optional(), notSure: z.boolean().optional(),
    }).strict().refine((m) => m.added.length > 0 || m.keptListed.length > 0, { message: "row_unanswered" })).max(50),
  }).strict(),
  other_conditions: z.union([
    z.object({ choice: z.literal("skip") }).strict(),
    z.object({ choice: z.literal("save"), members: z.array(z.object({ rowId: sid, conditions: z.array(condition).max(10), otherLabel: otherLabel.optional() }).strict()).max(50) }).strict(),
  ]),
  declare_conditions: z.object({
    members: z.array(z.object({ rowId: sid, conditions: z.array(z.union([condition, z.literal("none")])).min(1).max(10), otherLabel: otherLabel.optional() }).strict()).max(50),
  }).strict(),
  check_declared: z.object({ items: z.array(z.object({ declarationId: sid, answer: z.enum(["yes", "no", "unsure"]) }).strict()).max(50) }).strict(),
} as const;
/** Reopens a ready person's conditions step. `ifMatch` is the view revision the person saw. */
export const reopenIn = z.object({ rowId: sid, ifMatch: z.number().int().min(0).max(1_000_000_000) }).strict();
/** `ready` takes no answer (a POST there is SETUP_STEP_INVALID), so it is not an input step. */
export const ANSWER_STEPS = Object.keys(answersByStep) as Array<keyof typeof answersByStep>;
const envelope = { inputKind: z.enum(INPUT_KINDS), ifMatch: z.number().int().min(0).max(1_000_000_000) };
// No consentGrantId from the browser: the backend looks up the acting adult's own grant (review of #136).
export const answerIn = z.discriminatedUnion("step", [
  z.object({ step: z.literal("confirm_policy"), answers: answersByStep.confirm_policy, ...envelope }).strict(),
  z.object({ step: z.literal("confirm_people"), answers: answersByStep.confirm_people, ...envelope }).strict(),
  z.object({ step: z.literal("declared_conditions"), answers: answersByStep.declared_conditions, ...envelope }).strict(),
  z.object({ step: z.literal("other_conditions"), answers: answersByStep.other_conditions, ...envelope }).strict(),
  z.object({ step: z.literal("declare_conditions"), answers: answersByStep.declare_conditions, ...envelope }).strict(),
  z.object({ step: z.literal("check_declared"), answers: answersByStep.check_declared, ...envelope }).strict(),
]);
export type SetupAnswer = z.input<typeof answerIn>;

/** Answer to granting the setup consent: the grant row id is not needed by the page (the server looks the grant up itself). */
export const consentGrantedIn = z.object({ consent: z.literal(true) });

// ---- Cover profile (P2, NEW) -----------------------------------------------------------------------------------------------
// GET /api/v1/households/{id}/cover-profile: every holding of the household with its setup step, seven headline facts and the confirmed
// people (the ready summary, at any step). Read only; there is no UIN in it, so the app-wide containsUin refusal applies to the whole body.
export const PROFILE_FACT_KEYS = ["sum_insured", "premium_total", "start_date", "end_date", "renewal_date", "seller_type", "purchase_channel"] as const;
export const PROFILE_SETUP_STEPS = ["confirm_policy", "confirm_people", "declared_conditions", "other_conditions", "ready"] as const;
// The backend's own typed values (CoverSaath memory-document.js:65-77): money { amountMinor[, currency] }, date { iso }, enum { value }.
// Nested objects are stripped to these keys. `.catch(null)`: one value this reader cannot read degrades that fact to "no value" instead of
// failing the whole profile with a 502 (decision D3).
const factValue = z
  .union([
    z.object({ amountMinor: z.number().int(), currency: z.string().regex(/^[A-Z]{3}$/).optional() }),
    z.object({ iso: z.string().regex(/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/) }),
    z.object({ value: z.string().max(60) }),
  ])
  .nullable()
  .optional()
  .catch(null);
// Producer shape of `page` is an object (holdings-service.js:131,364); the contract doc says a number. Both are read, only the number is kept.
const pageWire = z.union([page, z.object({ pageNumber: page })]).optional();
const factBase = {
  factKey: z.enum(PROFILE_FACT_KEYS),
  status: z.enum(RESOLVED_STATUSES),
  value: factValue,
  sourceTier: z.enum(["own_pdf", "ida_wording", "user_declaration"]).nullable().optional(),
  addable: z.boolean().optional(),
};
export const profileFactWire = z.object({ ...factBase, page: pageWire });
/** Browser shape: `page` is a plain number or null. */
export const profileFact = z.object({ ...factBase, page: page.optional() });
// A person on a profile holding can lack a member id and a relation (a name read from the policy that is not confirmed yet).
const profilePerson = readyPerson.extend({ memberId: sid.nullable(), relationToOwner: relation.nullable() });
const holdingBase = {
  holdingId: sid,
  status: z.enum(HOLDING_STATUSES),
  insurerName: z.string().max(200).nullable(),
  productName: z.string().max(200).nullable(),
  insurerSlug: z.string().max(60).nullable().optional(),
  setupStep: z.enum(PROFILE_SETUP_STEPS),
  people: z.array(profilePerson).max(50),
};
const profileBase = { version: z.literal("cover-profile/v1"), householdId: sid };
export const coverProfileHoldingWire = z.object({ ...holdingBase, facts: z.array(profileFactWire).max(PROFILE_FACT_KEYS.length) });
export const coverProfileHolding = z.object({ ...holdingBase, facts: z.array(profileFact).max(PROFILE_FACT_KEYS.length) });
/** What the backend sends. Parsed by the BFF and by the mock, then normalised. */
export const coverProfileWire = z.object({ ...profileBase, holdings: z.array(coverProfileHoldingWire).max(200) });
/** What the browser receives and the adapter parses again. */
export const coverProfileIn = z.object({ ...profileBase, holdings: z.array(coverProfileHolding).max(200) });
export type CoverProfile = z.infer<typeof coverProfileIn>;
export type CoverProfileHolding = z.infer<typeof coverProfileHolding>;

/**
 * Wire shape to browser shape. Both the BFF and the mock call this, so they cannot differ: `page` becomes its page number, and
 * `pageId`, `blockIndex` and `documentKind` never reach the browser.
 */
function normaliseFactValue(v: z.infer<typeof factValue>): z.infer<typeof factValue> {
  if (v && typeof v === "object" && "iso" in v) return { iso: v.iso.slice(0, 10) };
  return v;
}

export function normaliseCoverProfile(wire: z.infer<typeof coverProfileWire>): CoverProfile {
  return {
    ...wire,
    holdings: wire.holdings.map((h) => ({
      ...h,
      facts: h.facts.map((f) => ({
        ...f,
        value: normaliseFactValue(f.value),
        page: f.page === undefined ? undefined : typeof f.page === "number" || f.page === null ? f.page : f.page.pageNumber,
      })),
    })),
  };
}
