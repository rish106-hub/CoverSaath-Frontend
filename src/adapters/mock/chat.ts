import { AdapterError, type ChatAdapter } from "../types";
import { containsUin } from "../covers-contract";
import { INSURER_SOURCE, INSURER_UNCHECKED_LABEL } from "../insurer-tier";
import { SLOW_AFTER_MS } from "../chat-timing";
import { turnIn, type FactUsed, type TurnAnswer, type TurnInput, type TurnStage } from "../chat-contract";

// In-memory stand-in for the chat routes, with the BFF's rules: a message of 1 to 1000 characters, a thread must exist, the answer
// streams as meta, delta, answer, done, and every answer names the facts it used. Fictional insurer facts. No UIN anywhere. The answers
// are fixed scripts, not a model: they exist so the screens and the stream consumer can be exercised without a backend.

const FACTS: Record<string, FactUsed> = {
  wait: { factId: "f-wait", factKey: "initial_waiting_days", label: "Initial waiting period", status: "reviewed_reference", sourceTier: "ida_wording", valueText: "30 days", checkWithInsurer: false },
  ped: { factId: "f-ped", factKey: "ped_waiting_months", label: "Pre-existing disease waiting", status: "extracted_unverified", sourceTier: "own_pdf", valueText: "36 months", checkWithInsurer: false },
  room: { factId: "f-room", factKey: "room_rent_limit", label: "Room rent limit", status: "conflicting", sourceTier: "own_pdf", valueText: "1% or 2% of the sum insured per day", checkWithInsurer: true },
  cashless: { factId: "f-cashless", factKey: "cashless_network", label: "Cashless at network hospitals", status: "extracted_unverified", sourceTier: "own_pdf", valueText: "Yes", checkWithInsurer: false },
  si: { factId: "f-si", factKey: "sum_insured", label: "Sum insured", status: "extracted_unverified", sourceTier: "own_pdf", valueText: "Rs 5,00,000", checkWithInsurer: false },
};

type Script = Pick<TurnAnswer, "status" | "intent" | "answer" | "factsUsed" | "computed" | "openConflicts"> & { sources?: TurnAnswer["sources"]; card?: TurnAnswer["card"] } & { retrieval: "vector" | "keyword" | "facts_only" | "digest"; stages?: TurnStage[] };

function scriptFor(message: string): Script {
  const m = message.toLowerCase();
  if (/digest/.test(m)) {
    // The digest path (chat-sse/v2): the stage events run first, then meta says how the turn was served, and the card carries followups and a choice.
    // Shapes follow CoverSaath answer-card.js (view is exactly { documentId, page }; choices are exactly { conflictId, factId, label, page }; never call_insurer).
    return {
      status: "evidence_found", intent: "clause_lookup", retrieval: "digest", stages: [{ id: "declines" }, { id: "memory" }, { id: "model" }],
      answer: "Your room rent is limited to 1% of the sum insured per day.",
      factsUsed: [{ ...FACTS.room!, holdingId: "hold-mock-1" }], computed: null, openConflicts: [{ conflictId: "c-room", factKey: "room_rent_limit", holdingId: "hold-mock-1" }],
      card: {
        status: "evidence_found", verdict: "depends", headline: "Room rent is limited", explanation: "Your documents read the room rent limit two ways.",
        conditions: [{ kind: "room_rent", text: "1% or 2% of the sum insured per day.", sourceIds: ["s1"] }],
        sources: [{ id: "s1", factIds: ["f-room"], tier: "own_pdf", status: "conflicting", quote: "Room rent: 1% of sum insured", label: "Policy schedule", page: 3, view: { documentId: "doc-mock-schedule", page: 3 }, holdingId: "hold-mock-1" }],
        actions: [{ kind: "ask_followup", label: "Ask a related question" }],
        followups: ["What is my sum insured?", "Is cashless available?"],
        choices: [{ conflictId: "c-room", factId: "f-room", label: "1% per day", page: 3 }],
      },
    };
  }
  if (/room rent limit|limit on room rent/.test(m)) {
    // A limit answer (CoverSaath #570): copied from the backend's real card for an "Actuals up to Sum Insured" room rent line (synthetic page).
    // `limit: "none"` says the No means "no room rent limit", not "not covered".
    return {
      status: "evidence_found", intent: "clause_lookup", retrieval: "keyword",
      answer: "No. The insurer's wording covers room rent at actuals up to the sum insured, with no per-day room rent limit (page 46).", factsUsed: [], computed: null, openConflicts: [],
      card: {
        status: "evidence_found", verdict: "not_covered", limit: "none", headline: "The insurer's wording covers room rent at actuals up to the sum insured, with no...",
        explanation: "The insurer's wording covers room rent at actuals up to the sum insured, with no per-day room rent limit (page 46).",
        conditions: [], sources: [{ id: "w-mock-room", factIds: [], tier: "ida_wording", status: "extracted_unverified", quote: "Hospitalization Room Rent Actuals up to Sum Insured Treatment", label: "From the insurer's wording, not checked", page: 46, view: null }],
        actions: [], followups: [],
      },
    };
  }
  if (/whom .*call|claims? (helpline|number)/.test(m)) {
    // Synthetic toll-free number, never a real insurer line. Shape follows CoverSaath answer-card.js show_contact.
    return {
      status: "evidence_found", intent: "contact_lookup", retrieval: "facts_only",
      answer: "Your insurer's claims line is below.", factsUsed: [], computed: null, openConflicts: [],
      card: { status: "evidence_found", headline: "Claims helpline", conditions: [], sources: [], actions: [{ kind: "show_contact", label: "Claims helpline", contactId: "c-mock-claims", contact: { kind: "phone", value: "1800-000-0001" } }], followups: [] },
    };
  }
  if (/depends|partly covered|dental|cataract/.test(m)) {
    // Synthetic Depends turn: both contact actions, the e-mail one with a draft. Shape follows CoverSaath PR #416; never a real insurer address.
    return {
      status: "evidence_found", intent: "coverage_check", retrieval: "facts_only",
      answer: "Depends - check with your insurer. Your documents do not settle this.", factsUsed: [], computed: null, openConflicts: [],
      card: {
        status: "evidence_found", verdict: "depends", headline: "Depends on your plan terms", conditions: [], sources: [],
        actions: [
          { kind: "show_contact", label: "Customer care helpline", contactId: "c-1", contact: { kind: "phone", value: "1800-000-0001" } },
          { kind: "show_contact", label: "Customer care e-mail", contactId: "c-2", contact: { kind: "email", value: "care@example.test" }, emailDraft: { subject: "Question about my Example Health plan policy", body: "Dear Customer Care team,\n\nI would like to know whether my policy covers this treatment.\n\nPolicy number: [Your policy number]\n\nRegards,\n[Your name]" } },
        ],
        followups: [],
      },
    };
  }
  if (/clause|co-?pay|terms|sub-?limit|exclusion/.test(m)) {
    const copay: FactUsed = { factId: "f-copay", factKey: "copay_percent", label: "Co-payment", status: "extracted_unverified", sourceTier: "own_pdf", valueText: "10% on claims after age 60", checkWithInsurer: false, citation: { documentKind: "policy_wording", page: 7 } };
    const si: FactUsed = { ...FACTS.si!, citation: { documentKind: "policy_schedule", page: 1 } };
    return {
      status: "evidence_found", intent: "clause_lookup", retrieval: "vector",
      answer: "Your policy terms apply a 10% co-payment on claims after age 60. The sum insured on your schedule is Rs 5,00,000.",
      factsUsed: [copay, si], computed: null, openConflicts: [],
      sources: [{ kind: "wording", documentId: "doc-mock-wording", page: 7, ref: "4.2", holdingId: "hold-mock-1" }],
    };
  }
  if (/pre-?hospital|before (the )?admission|60 days/.test(m)) {
    // The household's documents do not say; the insurer's wording does (ADR 0039 D9). Its own kind of source, no document id, tier insurer_wording.
    const quote = "Medical expenses incurred for up to 60 days before the date of admission are covered.";
    return {
      status: "evidence_found", intent: "clause_lookup", retrieval: "facts_only",
      answer: `The documents you uploaded don't say. ${INSURER_UNCHECKED_LABEL}: expenses up to 60 days before admission are covered.`,
      factsUsed: [], computed: null, openConflicts: [],
      sources: [{ kind: INSURER_SOURCE, tier: INSURER_SOURCE, page: 9, quote, ref: "insurer:mock" }],
      card: { status: "evidence_found", headline: "Not stated in your documents", conditions: [], actions: [], followups: [], sources: [{ factIds: [], tier: "ida_wording", status: "extracted_unverified", page: 9, quote }] },
    };
  }
  if (/knee|surgery|operation|procedure/.test(m)) {
    return {
      status: "evidence_found", intent: "procedure_planning", retrieval: "facts_only",
      answer: "A planned knee surgery is covered once the 30 day initial waiting period has passed, up to your sum insured of Rs 5,00,000. Your room rent limit is read two ways in your documents, so check the exact limit with the insurer before you book a room.",
      factsUsed: [FACTS.wait!, FACTS.room!, FACTS.si!, FACTS.cashless!],
      computed: { checks: [{ id: "waiting", status: "ok", detail: "Your policy started more than 30 days before January.", factIds: ["f-wait"] }, { id: "room_rent", status: "attention", detail: "Room rent limit has two readings.", factIds: ["f-room"] }], summary: null, missingInputs: ["estimated_cost_inr"] },
      openConflicts: [{ conflictId: "c-room", factKey: "room_rent_limit" }],
    };
  }
  if (/hospital|cashless|pincode|\b\d{6}\b/.test(m)) {
    return { status: "evidence_found", intent: "network_hospitals", retrieval: "facts_only", answer: "Your cover has cashless treatment at network hospitals. Open Network hospitals and enter a pincode to see the ones near you.", factsUsed: [FACTS.cashless!], computed: null, openConflicts: [] };
  }
  if (/wait/.test(m)) {
    return { status: "evidence_found", intent: "waiting_period", retrieval: "keyword", answer: "Your policy has a 30 day initial waiting period and 36 months for pre-existing diseases.", factsUsed: [FACTS.wait!, FACTS.ped!], computed: null, openConflicts: [] };
  }
  return { status: "unknown", intent: "unknown", retrieval: "facts_only", answer: "I could not find that in your cover. Add the policy document or ask about waiting periods, limits or cashless hospitals.", factsUsed: [], computed: null, openConflicts: [] };
}

const threads = new Set<string>();
let n = 0;
const tick = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => { const t = setTimeout(resolve, process.env.NODE_ENV === "test" ? 0 : ms); signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true }); });

let consented = false;
// A message with "simulate timeout" in it runs like the backend's per-turn deadline: some words stream, then one CHAT_TURN_TIMEOUT error. Only the
// first try times out, so Retry with the same message gets its answer. Reset with resetMockChatTimeouts() in tests.
// Mock modes, chosen by a phrase in the message, mirror what the real chat can do:
//   "simulate slow"    silent for MOCK_SLOW_MS (past the page's "Still working…" line), then a normal answer.
//   "simulate timeout" some words, then CHAT_TURN_TIMEOUT. First try only.
//   "simulate fail"    a dropped stream (CHAT_STREAM_FAILED) before any words. First try only.
// "First try only" keeps Retry testable: the same message answers the second time.
const timedOut = new Set<string>();
const failedOnce = new Set<string>();
export const resetMockChatTimeouts = () => { timedOut.clear(); failedOnce.clear(); };
/** The silence of "simulate slow". Unlike the word pacing it is not zeroed under test, so fake timers can drive it. */
export const MOCK_SLOW_MS = SLOW_AFTER_MS + 2_000;
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => { const t = setTimeout(resolve, ms); signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true }); });

export const mockChat: ChatAdapter = {
  async consent() { return consented; },
  async grantConsent() { consented = true; },
  async revokeConsent() { consented = false; },
  async startThread(holdingId) {
    n += 1;
    const id = `thread-mock-${n}`;
    threads.add(id);
    return { id, holdingId: holdingId ?? null };
  },
  async turn(threadId, input: TurnInput, onEvent, signal) {
    const p = turnIn.safeParse(input);
    if (!p.success) throw new AdapterError("INVALID_INPUT");
    if (!consented) throw new AdapterError("CONSENT_REQUIRED");
    if (!threads.has(threadId)) throw new AdapterError("NOT_FOUND");
    const sc = scriptFor(p.data.message);
    if (containsUin(sc)) throw new AdapterError("BACKEND_BAD_RESPONSE");
    if (/simulate fail/i.test(p.data.message) && !failedOnce.has(p.data.message)) {
      failedOnce.add(p.data.message);
      throw new AdapterError("CHAT_STREAM_FAILED", true);
    }
    if (/simulate slow/i.test(p.data.message)) {
      await sleep(MOCK_SLOW_MS, signal);
      if (signal?.aborted) return;
    }
    const startedAt = Date.now();
    for (const stage of sc.stages ?? []) onEvent({ type: "stage", data: stage });
    onEvent({ type: "meta", data: { threadId, intent: sc.intent, retrievalMode: sc.retrieval, factsAvailable: Object.keys(FACTS).length, openConflicts: sc.openConflicts.length, ...(sc.retrieval === "digest" ? { fallbackReason: null, modelCalls: 1 } : {}) } });
    const words = sc.answer.split(" ");
    for (let i = 0; i < words.length; i += 4) {
      await tick(60, signal);
      if (signal?.aborted) return;
      onEvent({ type: "delta", data: { text: `${words.slice(i, i + 4).join(" ")} ` } });
    }
    if (/simulate timeout/i.test(p.data.message) && !timedOut.has(p.data.message)) {
      timedOut.add(p.data.message);
      throw new AdapterError("CHAT_TURN_TIMEOUT", true);
    }
    await tick(60, signal);
    if (signal?.aborted) return;
    onEvent({ type: "answer", data: { turnId: `turn-mock-${n}-${Date.now()}`, status: sc.status, intent: sc.intent, answer: sc.answer, answerSource: "deterministic", elapsedMs: Math.max(0, Date.now() - startedAt), factsUsed: sc.factsUsed, computed: sc.computed, openConflicts: sc.openConflicts, ...(sc.sources ? { sources: sc.sources } : {}), ...(sc.card ? { card: sc.card } : {}) } });
    onEvent({ type: "done", data: {} });
  },
};
