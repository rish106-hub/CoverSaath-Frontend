import { z } from "zod";

// Wire contract of the cover routes under /api/app/covers (holdings, product candidates, confirm, facts, conflicts, declarations,
// premiums). Shared by the BFF routes (input allow-lists, response shaping) and the browser adapter. It mirrors the backend bodies in
// CoverSaath src/contracts/holdings.js, src/contracts/policy-facts.js and the holdings routes. zod objects drop unknown keys, so a
// field the backend adds later (a UIN, a cache key) never reaches the page. Money is in paise. No model decides anything here:
// statuses come from deterministic backend code and the page shows them as given.

export const PATH_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const id = z.string().min(1).max(128).regex(PATH_ID);

export const HOLDING_STATUSES = ["uploaded", "insurer_pending", "product_reported", "parsed", "conflicts", "ready"] as const;
export type HoldingStatus = (typeof HOLDING_STATUSES)[number];
export const RESOLVED_STATUSES = ["extracted_unverified", "conflicting", "unknown", "reviewed_reference", "user_confirmed"] as const;
export type ResolvedStatus = (typeof RESOLVED_STATUSES)[number];
export const FACT_GROUPS = ["limits", "waiting", "exclusions", "cashless", "money"] as const;

/**
 * The backend's registry id format (CoverSaath ADR 0024 D2, `^[A-Z0-9]{8,24}$`). One constant for the whole app. The only body that may
 * carry one is the setup `confirm_policy` item (`items[0].uin`, owner decision D1); see `setup-contract.ts`.
 */
export const UIN_ID = /^[A-Z0-9]{8,24}$/;

/** A UIN is service-only except on that one setup item. If one appears anywhere else in a body the BFF is about to forward, the body is refused. */
const UIN_SHAPE = /\b[A-Z]{3,8}[A-Z]{1,2}\d{2,6}V\d{6}\b/;
export const containsUin = (body: unknown): boolean => UIN_SHAPE.test(JSON.stringify(body) ?? "");

// ---- Holdings ------------------------------------------------------------------------------------------------------------

/**
 * One headline of a holding: sum insured, policy period or premium. `value` is the fact registry's typed value: money is
 * `{ amountMinor, currency }`, a period is `{ startIso, endIso, days }`; null when conflicting or unknown. Never a UIN.
 */
export const HEADLINE_KEYS = ["sum_insured", "policy_period", "premium_total"] as const;
export type HeadlineKey = (typeof HEADLINE_KEYS)[number];
export const headlineView = z.object({ factKey: z.enum(HEADLINE_KEYS), value: z.unknown().optional(), status: z.enum(RESOLVED_STATUSES) });
export type Headline = z.infer<typeof headlineView>;
/**
 * Where the insurer's terms stand for a holding. `fss`: attached from the insurer-terms reference. `manual`: the person linked their
 * own wording. `missing`: neither. The reason is only a code for support; the page never prints it. An older backend sends neither
 * field, and a value this app does not know is read as `missing`.
 */
export const WORDING_STATES = ["fss", "manual", "missing"] as const;
export type WordingState = (typeof WORDING_STATES)[number];
export const WORDING_REASONS = ["unavailable", "rate_limited", "unauthorized", "no_match", "version_unresolved", "synthetic_only", "invalid_response", "disabled", "no_usable_facts", "not_checked", "pending"] as const;
export type WordingReason = (typeof WORDING_REASONS)[number];

/** Insurer and product name are null until the owner confirmed the product. Older backends send no summary at all. */
export const summaryView = z.object({
  insurerName: z.string().max(200).nullish(),
  productName: z.string().max(200).nullish(),
  sumInsured: headlineView.nullish(),
  policyPeriod: headlineView.nullish(),
  premium: headlineView.nullish(),
  wordingState: z.enum(WORDING_STATES).optional().catch(undefined),
  wordingReason: z.enum(WORDING_REASONS).nullish().catch(null),
});
export type HoldingSummary = z.infer<typeof summaryView>;

export const holdingView = z.object({ id, documentId: id.nullish(), kind: z.string().max(60).nullish(), status: z.enum(HOLDING_STATUSES), summary: summaryView.nullish() });
export type HoldingView = z.infer<typeof holdingView>;
/**
 * A document the backend could not (yet) make a holding from. `retrying`: still being worked on. `failed`: gave up (code HOLDING_CREATE_FAILED).
 * Older backends do not send this at all, so the list is optional. Read both `document_id` and `documentId`.
 */
export const CREATION_STATES = ["retrying", "failed"] as const;
export const creationIssueView = z.preprocess(
  (v) => (v && typeof v === "object" && "document_id" in v && !("documentId" in v) ? { ...(v as object), documentId: (v as { document_id: unknown }).document_id } : v),
  z.object({ documentId: id, state: z.enum(CREATION_STATES), code: z.string().max(80).nullish() }),
);
export type CreationIssue = z.infer<typeof creationIssueView>;
export const holdingsIn = z.object({
  holdings: z.array(holdingView).max(200),
  truncated: z.boolean().optional(),
  creationIssues: z.array(creationIssueView).max(200).optional(),
});
export type HoldingsView = { holdings: HoldingView[]; creationIssues: CreationIssue[] };

/** Insurer and product name only. Never a UIN (the setup confirm item is the one exception, see `setup-contract.ts`). */
export const candidateView = z.object({ candidateId: id, insurerName: z.string().max(200), productName: z.string().max(200), rank: z.number().int().min(0).max(100) });
export type CandidateView = z.infer<typeof candidateView>;
export const candidatesIn = z.object({ holdingId: id, profileVersion: z.number().int().min(0), candidates: z.array(candidateView).max(10) });
export type Candidates = z.infer<typeof candidatesIn>;

// ---- Documents of a holding (two-document holding: schedule makes the holding, the terms and conditions link to it) ---------

export const HOLDING_DOCUMENT_KINDS = ["wording", "endorsement", "other"] as const;
export type HoldingDocumentKind = (typeof HOLDING_DOCUMENT_KINDS)[number];
/** Body of POST /api/app/covers/holdings/{id}/documents. Strict: a stray key is a 400. */
export const linkDocumentIn = z.object({ documentId: id, kind: z.enum(HOLDING_DOCUMENT_KINDS).default("wording") }).strict();
export type LinkDocumentInput = z.input<typeof linkDocumentIn>;
/** `factsState`: included (its facts are part of the holding), none (nothing read or found), off (fact reading is switched off). A missing or new value reads as unknown. */
export const FACTS_STATES = ["included", "none", "off"] as const;
export type FactsState = (typeof FACTS_STATES)[number];
export const holdingDocumentsIn = z.object({ holdingId: id, documents: z.array(z.object({ documentId: id, kind: z.string().max(40), factsState: z.enum(FACTS_STATES).nullish().catch(null) })).max(50) });
export type HoldingDocuments = z.infer<typeof holdingDocumentsIn>;
export const linkedIn = z.object({ holdingId: id, documentId: id, kind: z.string().max(40), linked: z.boolean() });
export type Linked = z.infer<typeof linkedIn>;

export const confirmProductIn = z.object({ candidateId: id, expectedVersion: z.number().int().min(0).max(1_000_000) }).strict();
export type ConfirmProduct = z.infer<typeof confirmProductIn>;
export const confirmedIn = z.object({ holdingId: id, status: z.enum(HOLDING_STATUSES), profileVersion: z.number().int().min(0), replay: z.boolean() });
export type Confirmed = z.infer<typeof confirmedIn>;

// ---- Facts and conflicts -------------------------------------------------------------------------------------------------

const status = z.enum(RESOLVED_STATUSES);
/** `documentKind` is the document_kind of the page's document (policy_schedule, policy_wording, ...), or null. */
const page = z.object({ pageId: z.string().max(128), blockIndex: z.number().int().nullish(), documentKind: z.string().max(60).nullish(), /** The 1-based page of the document, from the backend. The digits at the end of `pageId` are not a page. */ pageNumber: z.number().int().min(1).max(10000).nullish() }).nullish();
/** One reading of a fact in one tier (own PDF, insurer wording, your declaration). `value` is whatever the backend typed it as. */
export const sourceView = z.object({
  id: z.string().max(128),
  /** An unknown tier or status from a newer backend reads as missing, never as an error. */
  tier: z.enum(["own_pdf", "ida_wording", "user_declaration"]).optional().catch(undefined),
  status: status.optional().catch(undefined),
  value: z.unknown().optional(),
  page,
  quote: z.string().max(2000).nullish(),
  captureMethod: z.string().max(60).nullish(),
  current: z.boolean().optional(),
  /** Cross-document conflict sides: own_document | reviewed_reference | user_confirmed. Kept loose so a new value renders rather than fails. */
  source: z.string().max(40).nullish(),
  documentName: z.string().max(200).nullish(),
  pageNumber: z.number().int().min(1).max(10000).nullish(),
  verificationStatus: z.string().max(40).nullish(),
  /** Insurer-tier rows (ADR 0036): where in the insurer's wording the reading came from. The quote is on the source itself. */
  reference: z.object({ source: z.string().max(40).nullish(), pageNumber: z.number().int().min(1).max(10000).nullish(), verificationStatus: z.string().max(40).nullish() }).nullish().catch(null),
});
export type SourceView = z.infer<typeof sourceView>;

export const factView = z.object({
  factKey: z.string().max(80),
  factClass: z.string().max(40).nullish(),
  valueType: z.string().max(20).nullish(),
  unit: z.string().max(20).nullish(),
  group: z.string().max(40).nullish(),
  status,
  value: z.unknown().optional(),
  sourceTier: z.string().max(40).nullish(),
  alternatives: z.array(z.unknown()).max(20).default([]),
  checkWithInsurer: z.boolean().default(false),
  openConflictId: z.string().max(128).nullish(),
  sources: z.array(sourceView).max(10).default([]),
});
export type FactView = z.infer<typeof factView>;
export const factsIn = z.object({ holdingId: id, status: z.enum(HOLDING_STATUSES), facts: z.array(factView).max(400), unknownKeys: z.array(z.string().max(80)).max(400).default([]) });
export type Facts = z.infer<typeof factsIn>;

export const conflictView = z.object({
  id: z.string().max(128),
  factKey: z.string().max(80),
  factClass: z.string().max(40).nullish(),
  valueType: z.string().max(20).nullish(),
  reason: z.string().max(40),
  /** own_vs_insurer (schedule against insurer terms) or another kind; an unknown kind renders with generic copy. */
  kind: z.string().max(40).nullish(),
  resolution: z.string().max(40),
  resolvedAt: z.string().max(60).nullish(),
  resolvingFactId: z.string().max(128).nullish(),
  /** FOR LEGAL REVIEW: on a product term the owner's choice is a statement; the insurer's wording still governs. */
  checkWithInsurer: z.boolean().default(false),
  candidates: z.array(sourceView).max(10).default([]),
});
export type ConflictView = z.infer<typeof conflictView>;
export const conflictsIn = z.object({ holdingId: id, status: z.enum(HOLDING_STATUSES), conflicts: z.array(conflictView).max(200) });
export type Conflicts = z.infer<typeof conflictsIn>;

export const resolveConflictIn = z.object({ chosenFactId: id, alternativeIndex: z.number().int().min(0).max(9).optional() }).strict();
export type ResolveConflict = z.infer<typeof resolveConflictIn>;
/** Answer to confirming a printed reading: the owner's own statement now stands for it. The request has no body. */
export const readingConfirmedIn = z.object({ factId: z.string().max(128), factKey: z.string().max(80), status: z.literal("user_confirmed"), replay: z.boolean() });
export type ReadingConfirmed = z.infer<typeof readingConfirmedIn>;
export const resolvedIn = z.object({ conflictId: z.string().max(128), resolvingFactId: z.string().max(128), status: z.literal("user_confirmed"), holdingStatus: z.enum(HOLDING_STATUSES), replay: z.boolean() });
export type Resolved = z.infer<typeof resolvedIn>;

// ---- Declarations and premiums (CoverSaath #104: household-scoped routes; input allow-lists mirror the backend) -----------------

export const DECLARATION_KINDS = ["pre_existing_disease", "prior_condition", "habit", "occupation", "nominee", "other"] as const;
export type DeclarationKind = (typeof DECLARATION_KINDS)[number];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const declarationIn = z
  .object({
    memberId: id,
    kind: z.enum(DECLARATION_KINDS),
    label: z.string().trim().min(1).max(500),
    declaredOn: day.nullable().default(null),
    declaredToInsurer: z.boolean().nullable().default(null),
    holdingId: id.nullable().default(null),
  })
  .strict();
export type DeclarationInput = z.input<typeof declarationIn>;
export const declarationView = z.object({
  id: z.string().max(128), memberId: z.string().max(128), holdingId: z.string().max(128).nullish(), kind: z.enum(DECLARATION_KINDS),
  label: z.string().max(500), declaredOn: z.string().max(20).nullish(), declaredToInsurer: z.boolean().nullish(), revision: z.number().int().nullish(),
});
export type DeclarationView = z.infer<typeof declarationView>;
/** Edit of an existing declaration. `ifMatch` is the revision the person saw; a stale one is REVISION_CONFLICT. */
export const declarationUpdateIn = z
  .object({
    label: z.string().trim().min(1).max(500),
    declaredOn: day.nullable().default(null),
    declaredToInsurer: z.boolean().nullable().default(null),
    ifMatch: z.number().int().min(0).optional(),
  })
  .strict();
export type DeclarationUpdateInput = z.input<typeof declarationUpdateIn>;

export const PAYMENT_CHANNELS = ["upi", "card", "netbanking", "cheque", "cash", "salary_deduction", "unknown"] as const;
export const PAID_VIA = ["self", "agent", "employer", "bank"] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];
export type PaidVia = (typeof PAID_VIA)[number];
export const premiumIn = z
  .object({
    holdingId: id,
    amountPaise: z.number().int().min(1).max(100_000_000_000),
    paidOn: day,
    channel: z.enum(PAYMENT_CHANNELS).default("unknown"),
    paidVia: z.enum(PAID_VIA).default("self"),
    payerMemberId: id.nullable().default(null),
    agentName: z.string().trim().min(1).max(120).nullable().default(null),
    agentCode: z.string().trim().min(1).max(120).nullable().default(null),
  })
  .strict()
  .refine((v) => (v.agentName === null && v.agentCode === null) || v.paidVia === "agent", { message: "agent only when paidVia is agent" });
export type PremiumInput = z.input<typeof premiumIn>;
export const premiumView = z.object({
  id: z.string().max(128), holdingId: z.string().max(128), amountPaise: z.number().int(), paidOn: z.string().max(20),
  channel: z.string().max(30), paidVia: z.string().max(20), agentName: z.string().max(120).nullish(), agentCode: z.string().max(120).nullish(),
});
export type PremiumView = z.infer<typeof premiumView>;

export const DUE_STATES = ["expected", "paid", "overdue"] as const;
export type DueState = (typeof DUE_STATES)[number];
export const dueIn = z
  .object({ holdingId: id, dueOn: day, amountPaise: z.number().int().min(1).max(100_000_000_000) })
  .strict();
export type DueInput = z.input<typeof dueIn>;
export const dueView = z.object({
  id: z.string().max(128), holdingId: z.string().max(128), dueOn: z.string().max(20), amountPaise: z.number().int(),
  state: z.enum(DUE_STATES), paidPaymentId: z.string().max(128).nullish(),
});
export type DueView = z.infer<typeof dueView>;
export const payDueIn = z.object({ paymentId: id }).strict();
export type PayDueInput = z.input<typeof payDueIn>;
export const declarationsIn = z.object({ declarations: z.array(declarationView).max(500) });
export const premiumsIn = z.object({ premiums: z.array(premiumView).max(500) });
export const duesIn = z.object({ dues: z.array(dueView).max(500) });
export const deletedOut = z.object({ deleted: z.literal(true) });

/** What every cover route answers: `{ ok: true, data }`. */
export const coverOut = z.object({ ok: z.literal(true).optional(), data: z.unknown() });

/** The owner's memory document (policy.md) as markdown (backend ADR 0039). A body over 200 000 characters is refused, not cut. */
export const MEMORY_DOCUMENT_MAX = 200_000;
export const memoryDocumentIn = z.object({ holdingId: id, markdown: z.string().min(1).max(MEMORY_DOCUMENT_MAX) });
export type MemoryDocument = z.infer<typeof memoryDocumentIn>;
// The household-wide document covers several policies, so it may be longer than one holding's.
export const coverMemoryIn = z.object({ markdown: z.string().min(1).max(MEMORY_DOCUMENT_MAX * 4) });
export type CoverMemory = z.infer<typeof coverMemoryIn>;

// ---- Unlink a document, claim prep, cashless answers (CoverSaath holding-documents-routes.js, holding-claim-routes.js) ------------
// Question wording comes only from the backend's reviewed claim catalogue (FOR LEGAL REVIEW); nothing here authors or translates it.

export const unlinkedIn = z.object({ holdingId: id, documentId: id, unlinked: z.boolean() });
export type Unlinked = z.infer<typeof unlinkedIn>;

const claimText = z.object({ en: z.string().max(400) });
const claimOption = z.object({ id: z.string().min(1).max(60), label: claimText });
export const claimEntry = z.object({
  id: z.string().min(1).max(100),
  prompt: claimText,
  why: claimText.nullish(),
  // yes_no_unsure and single_choice take one option; multi_choice_chips takes several. Any other kind is not rendered.
  input: z.object({ kind: z.string().max(40), options: z.array(claimOption).max(12) }),
});
export type ClaimEntry = z.infer<typeof claimEntry>;
export const claimQuestionsIn = z.object({
  catalogueVersion: z.string().min(1).max(60),
  holdingId: id,
  questions: z.array(z.object({ questionId: z.string().min(1).max(100) })).max(40),
  catalogue: z.record(z.string(), claimEntry.nullable()),
});
export type ClaimQuestions = z.infer<typeof claimQuestionsIn>;

/** Body of POST /api/app/covers/holdings/{id}/claim-answers. Strict: a stray key (a consent grant id, a member id) is a 400. */
export const claimAnswerIn = z.object({ questionId: z.string().min(1).max(100), optionIds: z.array(z.string().min(1).max(60)).min(1).max(8), catalogueVersion: z.string().min(1).max(60) }).strict();
export type ClaimAnswerInput = z.infer<typeof claimAnswerIn>;
/** `stored` false is "Not sure" (nothing kept). `followupsActivated` lists questions the answer opened, so the page asks the backend again. */
export const claimAnswerOut = z.object({ questionId: z.string().max(100), status: z.string().max(40), stored: z.boolean(), followupsActivated: z.array(z.string().max(100)).max(20).default([]) });
export type ClaimAnswerResult = z.infer<typeof claimAnswerOut>;

// Same limits as the backend: network hospital id pattern and an 80 character name (claim-inputs-service.js:24,28). One of the two is required.
export const HOSPITAL_REF = /^[A-Za-z0-9_.:-]{1,100}$/;
const hospitalIn = z.object({ networkHospitalId: z.string().regex(HOSPITAL_REF).optional(), name: z.string().trim().min(1).max(80).optional() }).strict()
  .refine((h) => h.networkHospitalId !== undefined || h.name !== undefined, { message: "hospital needs networkHospitalId or name" });
/** Body of POST /api/app/covers/holdings/{id}/cashless-answers. Strict at both levels, as the backend is. */
export const cashlessAnswerIn = z.object({ hospital: hospitalIn, cashless: z.boolean() }).strict();
export type CashlessAnswerInput = z.infer<typeof cashlessAnswerIn>;
export const cashlessAnswerOut = z.object({ stored: z.boolean(), count: z.number().int().min(0).max(100_000) });
export type CashlessAnswerResult = z.infer<typeof cashlessAnswerOut>;
