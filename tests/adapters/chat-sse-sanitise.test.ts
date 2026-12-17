import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal } from "@/server/backend/session";
import { sanitiseSse } from "@/server/backend/chat-v1";
import * as feedbackRoute from "@/app/api/app/chat/turns/[id]/feedback/route";
import * as npsRoute from "@/app/api/app/chat/nps/route";
import { cardView } from "@/adapters/chat-contract";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => ({ host: "app.test" })[n.toLowerCase()] ?? null }),
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined), set: (n: string, v: string) => void jar.set(n, v), delete: (n: string) => void jar.delete(n) }),
}));

// The BFF stream guard. Every backend event below copies a real producer shape:
//  - meta, digest on:  CoverSaath src/backend/services/chat-v1-service.js:1259 (retrieval_mode digest, fallback_reason, model_calls)
//  - meta, digest off: chat-v1-service.js:1113 { thread_id, intent, retrieval_mode, facts_available, open_conflicts }
//  - stage:            contract section 10.2 { id } (CHAT_STAGE_IDS, backend task T5)
//  - answer:           chat-v1-service.js:1287-1297 (turn_id ... elapsed_ms per contract 10.3), card = answer-card.js shape
// Synthetic data only.

const frame = (e: string, d: unknown) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
const FAKE_UIN = "SYNTH00001V010101";

async function pipe(chunks: string[]): Promise<{ text: string; events: Array<{ name: string; data: Record<string, unknown> }> }> {
  const out = new ReadableStream<string>({ start(c) { for (const k of chunks) c.enqueue(k); c.close(); } }).pipeThrough(sanitiseSse());
  let text = "";
  for await (const part of out) text += part;
  const events = text.split("\n\n").filter((f) => f.startsWith("event:")).map((f) => {
    const [head, body] = f.split("\n");
    return { name: head!.slice(7), data: JSON.parse(body!.slice(6)) as Record<string, unknown> };
  });
  return { text, events };
}

const META = { thread_id: "th-1", intent: "clause_lookup", retrieval_mode: "keyword", facts_available: 2, open_conflicts: 0 };
const CARD = {
  contract: "answer-card/v1", status: "evidence_found", verdict: "depends", ruleResultId: null, headline: "Room rent is limited", explanation: "Your documents read the limit two ways.",
  conditions: [{ kind: "room_rent", text: "1% or 2% of the sum insured per day.", sourceIds: ["s1"] }],
  sources: [{ id: "s1", factIds: ["f1"], tier: "own_pdf", status: "conflicting", quote: "Room rent: 1% of sum insured", label: "Policy schedule", page: 3, clause: null, view: { documentId: "doc-1", page: 3 }, holdingId: "hold-1" }],
  gaps: [],
  actions: [{ kind: "call_insurer", label: "Call the insurer", contactId: "c-1", contact: { kind: "phone", value: "000" } }, { kind: "ask_followup", label: "Ask a related question" }, { kind: "grievance_path", label: "Raise a grievance", contactId: "g-1", contact: { kind: "email", value: "x@example.test" } }, { kind: "brand_new_kind", label: "x" }],
  followups: ["What is my sum insured?"],
  choices: [{ conflictId: "c1", factId: "f1", label: "1% per day", page: 3 }],
  speech: null, answer: "Thirty days.", legalReview: "pending",
};
const ANSWER = {
  turn_id: "t1", status: "evidence_found", intent: "clause_lookup", answer: "Thirty days.", answer_source: "deterministic", elapsed_ms: 842,
  facts_used: [{ fact_id: "f1", fact_key: "room_rent_limit", label: "Room rent limit", status: "conflicting", source_tier: "own_pdf", value_text: "1%", holding_id: "hold-1", check_with_insurer: false }],
  sources: [{ kind: "insurer_wording", tier: "insurer_wording", label: "Insurer wording", page: null, quote: "Pre-hospital expenses are covered.", holding_id: null }],
  card: CARD, computed: null, open_conflicts: [{ conflict_id: "c1", fact_key: "room_rent_limit", holding_id: "hold-1" }], audio_retained: false, created_at: "2026-12-01T00:00:00Z",
};

afterEach(() => vi.restoreAllMocks());

describe("chat BFF stream guard", () => {
  it("passes a digest meta with fallback_reason and model_calls", async () => {
    const { events } = await pipe([frame("meta", { ...META, retrieval_mode: "digest", fallback_reason: null, model_calls: 1 }), frame("done", {})]);
    expect(events[0]).toEqual({ name: "meta", data: { threadId: "th-1", intent: "clause_lookup", retrievalMode: "digest", factsAvailable: 2, openConflicts: 0, fallbackReason: null, modelCalls: 1 } });
    expect(events.map((e) => e.name)).toEqual(["meta", "done"]);
  });

  it("passes a stage event before meta, and drops a stage id it does not know without ending the turn", async () => {
    const { events } = await pipe([frame("stage", { id: "declines" }), frame("stage", { id: "model" }), frame("stage", { id: "future_stage" }), frame("meta", META), frame("answer", ANSWER), frame("done", {})]);
    expect(events.map((e) => e.name)).toEqual(["stage", "stage", "meta", "answer", "done"]);
    expect(events[0]!.data).toEqual({ id: "declines" });
  });

  it("ignores an unknown event name, logs it once, and the turn still completes", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { events, text } = await pipe([frame("meta", META), frame("surprise", { x: 1 }), frame("surprise", { x: 2 }), frame("answer", ANSWER), frame("done", {})]);
    expect(events.map((e) => e.name)).toEqual(["meta", "answer", "done"]);
    expect(text).not.toContain("CHAT_STREAM_FAILED");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("CHAT_SSE_EVENT_IGNORED");
  });

  it("passes a limit answer's card.limit, drops an unknown limit value, and leaves a card without one as it was (CoverSaath #570)", async () => {
    // Copied from the backend's real card for a room rent "Actuals up to Sum Insured" line (synthetic page): verdict not_covered, limit none.
    const limitCard = { ...CARD, verdict: "not_covered", ruleResultId: "clause_verdict:34c1f372908a7158", limit: "none", conditions: [], choices: undefined };
    const { events } = await pipe([frame("answer", { ...ANSWER, card: limitCard }), frame("done", {})]);
    expect((events[0]!.data as Record<string, any>).card).toMatchObject({ verdict: "not_covered", limit: "none" });
    const capped = await pipe([frame("answer", { ...ANSWER, card: { ...limitCard, verdict: "covered", limit: "applies" } }), frame("done", {})]);
    expect((capped.events[0]!.data as Record<string, any>).card.limit).toBe("applies");
    const unknown = await pipe([frame("answer", { ...ANSWER, card: { ...limitCard, limit: "no_limit" } }), frame("done", {})]);
    const card = (unknown.events[0]!.data as Record<string, any>).card;
    expect(card.verdict).toBe("not_covered");
    expect("limit" in card && card.limit !== undefined).toBe(false);
    const plain = await pipe([frame("answer", ANSWER), frame("done", {})]);
    expect((plain.events[0]!.data as Record<string, any>).card.limit).toBeUndefined();
  });

  it("keeps elapsedMs, holdingId on facts, sources and conflicts, and the full card", async () => {
    const { events } = await pipe([frame("answer", ANSWER), frame("done", {})]);
    const a = events[0]!.data as Record<string, any>;
    expect(a.elapsedMs).toBe(842);
    expect(a.factsUsed[0].holdingId).toBe("hold-1");
    expect(a.openConflicts[0]).toEqual({ conflictId: "c1", factKey: "room_rent_limit", holdingId: "hold-1" });
    expect(a.sources[0]).toMatchObject({ kind: "insurer_wording", label: "Insurer wording", holdingId: null });
    expect(a.card).toMatchObject({ verdict: "depends", explanation: "Your documents read the limit two ways.", followups: ["What is my sum insured?"] });
    expect(a.card.conditions).toEqual([{ kind: "room_rent", text: "1% or 2% of the sum insured per day.", sourceIds: ["s1"] }]);
    expect(a.card.sources[0]).toMatchObject({ id: "s1", label: "Policy schedule", view: { documentId: "doc-1", page: 3 }, holdingId: "hold-1" });
    expect(a.card.choices).toEqual([{ conflictId: "c1", factId: "f1", label: "1% per day", page: 3 }]);
  });

  it("strips call_insurer (and any action kind it does not know) from the card, keeps ask_followup and grievance_path, and forwards only a valid contact on grievance_path", async () => {
    const { events, text } = await pipe([frame("answer", ANSWER), frame("done", {})]);
    const actions = (events[0]!.data as Record<string, any>).card.actions as Array<{ kind: string; contact?: unknown }>;
    expect(actions.map((x) => x.kind)).toEqual(["ask_followup", "grievance_path"]);
    expect(actions[1]!.contact).toEqual({ kind: "email", value: "x@example.test" });
    expect(text).not.toContain("call_insurer");
    expect(text).not.toContain('"value":"000"');
  });

  it("never lets a contact on an unknown action kind reach the view", async () => {
    const card = { ...CARD, actions: [{ kind: "brand_new_kind", label: "x", contact: { kind: "phone", value: "1800-000-0001" } }, { kind: "ask_followup", label: "Ask", contact: { kind: "phone", value: "1800-000-0002" } }] };
    const { text } = await pipe([frame("answer", { ...ANSWER, card }), frame("done", {})]);
    expect(text).not.toContain("1800-000-0001");
    expect(text).not.toContain("1800-000-0002");
    expect(text).not.toContain('"contact"');
  });

  it("still ends with one coded error when an event carries a UIN-shaped value", async () => {
    const { text } = await pipe([frame("meta", META), frame("answer", { ...ANSWER, answer: `Plan ${FAKE_UIN}` }), frame("done", {})]);
    expect(text).not.toContain(FAKE_UIN);
    expect(text).toContain('event: error\ndata: {"code":"CHAT_STREAM_FAILED"}');
    expect(text).not.toContain("event: done");
  });

  it("refuses a UIN in the card and in a stage-adjacent frame, not just in the answer text", async () => {
    const { text } = await pipe([frame("answer", { ...ANSWER, card: { ...CARD, explanation: `Cover under ${FAKE_UIN}` } }), frame("done", {})]);
    expect(text).not.toContain(FAKE_UIN);
    expect(text).toContain("CHAT_STREAM_FAILED");
  });

  it("leaves the card out, not the turn, when a card does not fit", async () => {
    const { events } = await pipe([frame("answer", { ...ANSWER, card: { ...CARD, sources: Array.from({ length: 9 }, () => CARD.sources[0]) } }), frame("done", {})]);
    expect(events.map((e) => e.name)).toEqual(["answer", "done"]);
    expect((events[0]!.data as Record<string, unknown>).card).toBeUndefined();
  });

  it("still fails a stream that closes without done", async () => {
    const { text } = await pipe([frame("meta", META)]);
    expect(text).toContain("CHAT_STREAM_FAILED");
  });

  it("preserves valid card.clarifications through sanitiseSse() and drops malformed clarifications without dropping the answer", async () => {
    const validClarifications = {
      intro: "A couple of details will help narrow this down.",
      questions: [
        {
          id: "q1",
          header: "Patient",
          prompt: "Who is this surgery for?",
          multiSelect: false,
          options: [
            { label: "Self", description: "Primary policyholder" },
            { label: "Spouse", description: "Covered dependant" },
          ],
        },
      ],
    };
    const validRun = await pipe([
      frame("meta", META),
      frame("answer", { ...ANSWER, card: { ...CARD, clarifications: validClarifications } }),
      frame("done", {}),
    ]);
    expect(validRun.events.map((e) => e.name)).toEqual(["meta", "answer", "done"]);
    const validCard = (validRun.events[1]!.data as Record<string, any>).card;
    expect(validCard.clarifications).toEqual(validClarifications);

    const badRun = await pipe([
      frame("meta", META),
      frame("answer", { ...ANSWER, card: { ...CARD, clarifications: { intro: 123, questions: "bad" } } }),
      frame("done", {}),
    ]);
    expect(badRun.events.map((e) => e.name)).toEqual(["meta", "answer", "done"]);
    const badAnswer = badRun.events[1]!.data as Record<string, any>;
    expect(badAnswer.answer).toBe("Thirty days.");
    expect(badAnswer.card.headline).toBe("Room rent is limited");
    expect(badAnswer.card.clarifications).toBeUndefined();
  });
});

describe("answer card schema", () => {
  it("accepts a card with no optional fields", () => {
    expect(cardView.safeParse({ status: "unknown", headline: "Not stated" }).success).toBe(true);
  });

  it("preserves valid camelCase card.clarifications and drops malformed clarifications via catch(undefined)", () => {
    const validClarifications = {
      intro: "Tell us a bit more.",
      questions: [
        {
          id: "q1",
          header: "Timing",
          prompt: "When is the procedure planned?",
          multiSelect: false,
          options: [
            { label: "This month", description: "Within 30 days" },
            { label: "Later", description: "" },
          ],
        },
        {
          id: "q2",
          header: "Room",
          prompt: "Which room types are you considering?",
          multiSelect: true,
          options: [
            { label: "Single private", description: "Standard private room" },
            { label: "Twin sharing", description: "Shared AC room" },
          ],
        },
      ],
    };
    const parsedValid = cardView.parse({ status: "evidence_found", headline: "Depends", clarifications: validClarifications });
    expect(parsedValid.clarifications).toEqual(validClarifications);

    const parsedBadTypes = cardView.parse({ status: "evidence_found", headline: "Depends", clarifications: { intro: 123, questions: "bad" } });
    expect(parsedBadTypes.headline).toBe("Depends");
    expect(parsedBadTypes.clarifications).toBeUndefined();

    const parsedMissingOptions = cardView.parse({
      status: "evidence_found",
      headline: "Depends",
      clarifications: { intro: "Hello", questions: [{ id: "q1", header: "H", prompt: "P", options: [{ label: "Only one" }] }] },
    });
    expect(parsedMissingOptions.headline).toBe("Depends");
    expect(parsedMissingOptions.clarifications).toBeUndefined();
  });
});

describe("answer sources", () => {
  it("never forwards a document id on an insurer_wording source (chat-v1-service.js:694)", async () => {
    const { sourceView } = await import("@/adapters/chat-contract");
    const insurer = sourceView.parse({ kind: "insurer_wording", documentId: "ref-doc-1", page: null, tier: "insurer_wording", quote: "Pre-hospitalisation up to 60 days." });
    expect(insurer.documentId).toBeNull();
    const own = sourceView.parse({ kind: "wording", documentId: "doc-own-1", page: 4 });
    expect(own.documentId).toBe("doc-own-1");
  });
});

describe("npsDue on the answer event", () => {
  it("keeps npsDue true and false, camelCased from nps_due, and omits it when the backend sent no key", async () => {
    const { events } = await pipe([frame("answer", { ...ANSWER, nps_due: true }), frame("answer", { ...ANSWER, nps_due: false }), frame("answer", ANSWER), frame("done", {})]);
    const answers = events.filter((e) => e.name === "answer").map((e) => e.data);
    expect(answers[0]!.npsDue).toBe(true);
    expect(answers[1]!.npsDue).toBe(false);
    expect("npsDue" in answers[2]!).toBe(false);
  });
  it("still refuses a UIN-shaped value on an answer that carries nps_due", async () => {
    const { text } = await pipe([frame("answer", { ...ANSWER, nps_due: true, answer: `Plan ${FAKE_UIN}` }), frame("done", {})]);
    expect(text).not.toContain(FAKE_UIN);
    expect(text).toContain("CHAT_STREAM_FAILED");
  });
});

// Feedback BFF routes. Backend shapes: CoverSaath chat.js:24-47 (PUT turns/{id}/feedback { value, reasons? } -> { feedback, changed };
// POST nps { score } | { dismissed: true } -> { nps: { closed } }; flag off -> 503 CHAT_FEEDBACK_DISABLED in the backend error envelope).
describe("feedback BFF routes", () => {
  const SECRET = "s".repeat(40);
  let calls: Array<{ url: string; method: string; body: unknown }>;
  let reply: { status: number; body: unknown };
  const mk = (path: string, method: string, json: unknown) => {
    const raw = JSON.stringify(json);
    return new Request(`http://app.test${path}`, { method, headers: { host: "app.test", "x-knowvia-app": "1", "content-type": "application/json", "content-length": String(new TextEncoder().encode(raw).length) }, body: raw });
  };
  const put = (id: string, json: unknown) => feedbackRoute.PUT(mk(`/api/app/chat/turns/${id}/feedback`, "PUT", json), { params: Promise.resolve({ id }) });
  const nps = (json: unknown) => npsRoute.POST(mk("/api/app/chat/nps", "POST", json));
  beforeEach(() => {
    process.env.KNOWVIA_API_URL = "http://backend.test";
    process.env.KNOWVIA_BOOTSTRAP_TOKEN = "boot";
    process.env.SESSION_COOKIE_SECRET = SECRET;
    jar.clear();
    jar.set("kv_session", seal({ t: "tok-secret", h: "h1", m: "m1", a: "adult1", exp: Date.now() + 60_000 }, SECRET));
    calls = [];
    reply = { status: 200, body: { feedback: { value: "up" }, changed: true } };
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const u = new URL(url);
      calls.push({ url: u.pathname, method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    });
  });
  it("forwards a thumbs up and a thumbs down with reasons", async () => {
    expect((await put("t1", { value: "up" })).status).toBe(200);
    expect((await put("t1", { value: "down", reasons: ["wrong_answer", "too_long"] })).status).toBe(200);
    expect(calls).toEqual([
      { url: "/api/v1/chat/turns/t1/feedback", method: "PUT", body: { value: "up" } },
      { url: "/api/v1/chat/turns/t1/feedback", method: "PUT", body: { value: "down", reasons: ["wrong_answer", "too_long"] } },
    ]);
  });
  it("refuses an unknown reason, free text, too many reasons and a bad turn id with 400, before any backend call", async () => {
    expect((await put("t1", { value: "down", reasons: ["rude"] })).status).toBe(400);
    expect((await put("t1", { value: "down", comment: "free text" })).status).toBe(400);
    expect((await put("t1", { value: "down", reasons: ["wrong_answer", "not_clear", "did_not_answer", "too_long"] })).status).toBe(400);
    expect((await put("../x", { value: "up" })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("forwards an NPS score at both bounds and a dismissal, and bounds the score 0..10", async () => {
    // Producer: CoverSaath chat-v1-service.js answerNps returns { nps: { closed: "answered" | "dismissed" } }.
    reply = { status: 200, body: { nps: { closed: "answered" } } };
    expect((await nps({ score: 0 })).status).toBe(200);
    expect((await nps({ score: 10 })).status).toBe(200);
    reply = { status: 200, body: { nps: { closed: "dismissed" } } };
    const dismissed = await nps({ dismissed: true });
    expect(dismissed.status).toBe(200);
    expect((await dismissed.json()).data.closed).toBe("dismissed");
    expect(calls.map((c) => c.body)).toEqual([{ score: 0 }, { score: 10 }, { dismissed: true }]);
    calls.length = 0;
    expect((await nps({ score: 11 })).status).toBe(400);
    expect((await nps({ score: -1 })).status).toBe(400);
    expect((await nps({ score: 5, dismissed: true })).status).toBe(400);
    expect((await nps({})).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("answers 502 BACKEND_BAD_RESPONSE when the backend closed value is not one of answered or dismissed", async () => {
    reply = { status: 200, body: { nps: { closed: true } } };
    const res = await nps({ score: 4 });
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("BACKEND_BAD_RESPONSE");
  });
  it("refuses reasons on a thumbs up and duplicate reasons with 400, before any backend call", async () => {
    expect((await put("t1", { value: "up", reasons: ["too_long"] })).status).toBe(400);
    expect((await put("t1", { value: "down", reasons: ["too_long", "too_long"] })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("passes CHAT_FEEDBACK_DISABLED through as a 503 with that code, from both routes", async () => {
    reply = { status: 503, body: { error: { code: "CHAT_FEEDBACK_DISABLED", message: "backend words" } } };
    for (const res of [await put("t1", { value: "up" }), await nps({ score: 3 })]) {
      expect(res.status).toBe(503);
      const t = await res.text();
      expect(JSON.parse(t).code).toBe("CHAT_FEEDBACK_DISABLED");
      expect(t).not.toContain("backend words");
    }
  });
  it("keeps a plain backend outage retryable and distinct from the flag being off", async () => {
    reply = { status: 503, body: { error: { code: "SOMETHING_ELSE" } } };
    const res = await nps({ score: 3 });
    expect((await res.json()).code).toBe("BACKEND_UNREACHABLE");
  });
  it("needs a session", async () => {
    jar.delete("kv_session");
    expect((await nps({ score: 3 })).status).toBe(401);
  });
});
