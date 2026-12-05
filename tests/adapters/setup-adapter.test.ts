import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { backendCoverProfile, backendSetup } from "@/adapters/setup";
import { mockSetup } from "@/adapters/mock/setup";
import { mockCovers } from "@/adapters/mock/covers";
import { mockCoverProfile } from "@/adapters/mock/profile";
import { mockAdapters } from "@/adapters/mock";
import { realAdapters } from "@/adapters/real";
import { PROFILE_SETUP_STEPS, containsUinOutsideConfirmItem, coverProfileIn } from "@/adapters/setup-contract";
import peopleFixture from "@/adapters/mock/fixtures/holding-setup/v2/confirm-people.json";

afterEach(() => vi.unstubAllGlobals());

describe("real setup adapter", () => {
  it("calls only the same-origin BFF, marks writes and sends the consent key", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ ok: true, data: init.method === "PUT" ? { consent: true } : peopleFixture.body }), { status: 200 });
    });
    const answer = { step: "confirm_policy", answers: { choice: "confirm", candidateId: "cand-1" }, inputKind: "tap", ifMatch: 0 } as const;
    expect((await backendSetup.view("h/1")).step).toBe("confirm_people");
    await backendSetup.answer("h1", answer);
    await backendSetup.grantConsent("h1", "consent-key-12345678");
    expect(seen.map((s) => `${s.init.method} ${s.url}`)).toEqual(["GET /api/app/covers/holdings/h%2F1/setup", "POST /api/app/covers/holdings/h1/setup", "PUT /api/app/covers/holdings/h1/setup"]);
    for (const s of seen) expect((s.init.headers as Record<string, string>)["x-knowvia-app"]).toBe("1");
    // E8: the browser never sends a token, a cookie it built or a consent grant: only these three headers may appear.
    for (const s of seen) for (const name of Object.keys(s.init.headers as Record<string, string>)) expect(["x-knowvia-app", "content-type", "idempotency-key"]).toContain(name.toLowerCase());
    expect(JSON.parse(seen[1]!.init.body as string)).toEqual(answer);
    expect((seen[2]!.init.headers as Record<string, string>)["idempotency-key"]).toBe("consent-key-12345678");
  });
  it("turns a coded failure into an AdapterError and an unreadable view into BACKEND_BAD_RESPONSE", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: false, code: "SETUP_REVISION_CONFLICT", retryable: false }), { status: 409 }));
    await expect(backendSetup.view("h1")).rejects.toMatchObject({ code: "SETUP_REVISION_CONFLICT", retryable: false });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, data: { ...peopleFixture.body, step: "from_the_future" } }), { status: 200 }));
    await expect(backendSetup.view("h1")).rejects.toMatchObject({ code: "BACKEND_BAD_RESPONSE" });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, data: { version: "cover-profile/v2" } }), { status: 200 }));
    await expect(backendCoverProfile.get()).rejects.toMatchObject({ code: "BACKEND_BAD_RESPONSE" });
  });
  it("is registered beside the mocks", () => {
    expect(realAdapters.setup).toBe(backendSetup);
    expect(realAdapters.coverProfile).toBe(backendCoverProfile);
    expect(mockAdapters.setup).toBe(mockSetup);
    expect(mockAdapters.coverProfile).toBe(mockCoverProfile);
  });
});

describe("mock setup adapter", () => {
  it("walks the flow: policy, consent card, people, conditions, ready; revisions and errors are the backend's codes", async () => {
    const id = "holding-walk";
    const policy = await mockSetup.view(id);
    expect(policy).toMatchObject({ step: "confirm_policy", revision: 0, holdingId: id });
    if (policy.step !== "confirm_policy") throw new Error("step");
    const candidateId = policy.items[0]!.candidateId;
    // wrong revision, wrong step, malformed body
    await expect(mockSetup.answer(id, { step: "confirm_policy", answers: { choice: "confirm", candidateId }, inputKind: "tap", ifMatch: 5 })).rejects.toMatchObject({ code: "SETUP_REVISION_CONFLICT" });
    await expect(mockSetup.answer(id, { step: "confirm_people", answers: { members: [] }, inputKind: "tap", ifMatch: 0 })).rejects.toMatchObject({ code: "SETUP_STEP_INVALID" });
    await expect(mockSetup.answer(id, { step: "confirm_policy", answers: { choice: "confirm", candidateId }, inputKind: "tap" } as never)).rejects.toMatchObject({ code: "SETUP_ANSWER_INVALID" });
    await expect(mockSetup.answer(id, { step: "confirm_policy", answers: { choice: "confirm", candidateId: "other" }, inputKind: "tap", ifMatch: 0 })).rejects.toMatchObject({ code: "SETUP_REVISION_CONFLICT" });
    const people = await mockSetup.answer(id, { step: "confirm_policy", answers: { choice: "confirm", candidateId }, inputKind: "tap", ifMatch: 0 });
    expect(people).toMatchObject({ step: "confirm_people", revision: 1, consent: { needed: true } });
    if (people.step !== "confirm_people") throw new Error("step");
    const members = people.items.map((i, n) => ({ rowId: i.rowId, action: "confirm" as const, relationToOwner: n === 0 ? ("self" as const) : ("other" as const) }));
    await expect(mockSetup.answer(id, { step: "confirm_people", answers: { members }, inputKind: "tap", ifMatch: 1 })).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    await mockSetup.grantConsent(id, "consent-key-12345678");
    expect(await mockSetup.view(id)).toMatchObject({ step: "confirm_people", consent: { needed: false, grantRequest: null } });
    await expect(mockSetup.answer(id, { step: "confirm_people", answers: { members: members.slice(1) }, inputKind: "tap", ifMatch: 1 })).rejects.toMatchObject({ code: "SETUP_ANSWER_INVALID" });
    const declared = await mockSetup.answer(id, { step: "confirm_people", answers: { members }, inputKind: "tap", ifMatch: 1 });
    expect(declared).toMatchObject({ step: "declared_conditions", revision: 2 });
    const ready = await mockSetup.answer(id, { step: "declared_conditions", answers: { members: [{ rowId: "row-r1", keptListed: ["diabetes"], added: ["none"] }] }, inputKind: "tap", ifMatch: 2 });
    expect(ready).toMatchObject({ step: "ready", revision: 3 });
    await expect(mockSetup.answer(id, { step: "other_conditions", answers: { choice: "skip" }, inputKind: "tap", ifMatch: 3 })).rejects.toMatchObject({ code: "SETUP_STEP_INVALID" });
  });
  it("shows each fixed state by holding id, and no mock view holds a UIN outside the confirm item", async () => {
    const expected: Record<string, object> = {
      "holding-wait-queued": { reading: "queued" }, "holding-wait-running": { reading: "running" },
      "holding-no-candidate": { step: "confirm_policy", items: [] }, "holding-null-uin": { items: [{ uin: null }] },
      "holding-fallback-none-found": { householdMembersReason: "none_found" }, "holding-fallback-not-read": { householdMembersReason: "not_read" },
      "holding-fallback-read-failed": { householdMembersReason: "read_failed" }, "holding-other-conditions": { step: "other_conditions" },
    };
    for (const [id, shape] of Object.entries(expected)) {
      const v = await mockSetup.view(id);
      expect(v, id).toMatchObject(shape);
      expect(containsUinOutsideConfirmItem(v), id).toBe(false);
    }
    expect(await mockSetup.view("holding-new")).toMatchObject({ items: [{ uin: "SYNTHHLIP00001V012526" }] });
  });
});

describe("mock cover profile", () => {
  it("returns the backend fixture normalised: seven facts in order, people at any step, a plain page number", async () => {
    const p = await mockCoverProfile.get();
    expect(JSON.stringify(p)).not.toMatch(/pageId|blockIndex|documentKind/);
    expect(p.holdings[0]!.facts[0]!.page).toBe(2);
    expect(coverProfileIn.safeParse(p).success).toBe(true);
    expect(p.holdings.map((h) => h.setupStep)).toEqual(["confirm_people", "ready"]);
    expect(p.holdings[0]!.facts.map((f) => f.factKey)).toEqual(["sum_insured", "premium_total", "start_date", "end_date", "renewal_date", "seller_type", "purchase_channel"]);
    expect(p.holdings[0]!.people.length).toBeGreaterThan(0);
  });
});

describe("mock setup follows the real backend after the plan is confirmed", () => {
  const pdf = new File([new Uint8Array(64)], "policy.pdf", { type: "application/pdf" });
  const OPTS = { kind: "policy_schedule", policyType: "personal_health" } as const;

  it("starts at confirm_people for a holding confirmed through mockCovers.confirmProduct, and at confirm_policy for an unconfirmed one", async () => {
    const confirmed = (await mockCovers.upload(pdf, "k-setup-confirmed", OPTS)).holdingId as string;
    const unconfirmed = (await mockCovers.upload(pdf, "k-setup-unconfirmed", OPTS)).holdingId as string;
    const c = await mockCovers.candidates(confirmed);
    await mockCovers.confirmProduct(confirmed, { candidateId: "product-example-01", expectedVersion: c.profileVersion }, "ck-setup-12345678");
    expect((await mockSetup.view(confirmed)).step).toBe("confirm_people");
    expect((await mockSetup.view(unconfirmed)).step).toBe("confirm_policy");
  });

  it("still returns the fixture for every FIXED holding id", async () => {
    const source = readFileSync("src/adapters/mock/setup.ts", "utf8");
    const block = source.slice(source.indexOf("const FIXED"), source.indexOf("};", source.indexOf("const FIXED")));
    const ids = [...block.matchAll(/"(holding-[a-z-]+)":/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(0);
    const confirmed = (await mockCovers.upload(pdf, "k-setup-fixed", OPTS)).holdingId as string;
    const c = await mockCovers.candidates(confirmed);
    await mockCovers.confirmProduct(confirmed, { candidateId: "product-example-01", expectedVersion: c.profileVersion }, "ck-setup-fixed-123");
    for (const id of ids) {
      const first = await mockSetup.view(id);
      expect(PROFILE_SETUP_STEPS).toContain(first.step);
      expect(await mockSetup.view(id)).toEqual(first);
    }
  });
});

// Walks a mock holding to the people step with consent granted and returns the people answer rows.
async function toPeople(id: string) {
  const policy = await mockSetup.view(id);
  if (policy.step !== "confirm_policy") throw new Error("step");
  const people = await mockSetup.answer(id, { step: "confirm_policy", answers: { choice: "confirm", candidateId: policy.items[0]!.candidateId }, inputKind: "tap", ifMatch: 0 });
  if (people.step !== "confirm_people") throw new Error("step");
  await mockSetup.grantConsent(id, "consent-key-12345678");
  const members = people.items.map((i, n) => ({ rowId: i.rowId, action: "confirm" as const, relationToOwner: n === 0 ? ("self" as const) : ("other" as const) }));
  return { members, revision: people.revision };
}

describe("E1c mock enforces the backend inputKind rule for people answers", () => {
  it("non-empty added with inputKind tap is SETUP_ANSWER_INVALID; the same answer typed, and no added with tap, are accepted", async () => {
    const id = "holding-inputkind";
    const { members, revision } = await toPeople(id);
    const added = [{ name: "Meera Rao", relationToOwner: "mother" as const }];
    await expect(mockSetup.answer(id, { step: "confirm_people", answers: { members, added }, inputKind: "tap", ifMatch: revision })).rejects.toMatchObject({ code: "SETUP_ANSWER_INVALID" });
    // A rejected answer moves nothing: the step is still the people step at the same revision.
    expect(await mockSetup.view(id)).toMatchObject({ step: "confirm_people", revision });
    expect(await mockSetup.answer(id, { step: "confirm_people", answers: { members, added }, inputKind: "typed", ifMatch: revision })).toMatchObject({ step: "declared_conditions" });
    const other = "holding-inputkind-2";
    const second = await toPeople(other);
    expect(await mockSetup.answer(other, { step: "confirm_people", answers: { members: second.members }, inputKind: "tap", ifMatch: second.revision })).toMatchObject({ step: "declared_conditions" });
  });
});

describe("mock optional step (D6): holding-optional- ids walk through other_conditions", () => {
  const declared = (rowId: string) => ({ step: "declared_conditions" as const, answers: { members: [{ rowId, keptListed: [], added: ["none" as const] }] }, inputKind: "tap" as const });
  async function toOther(id: string) {
    const { members, revision } = await toPeople(id);
    const d = await mockSetup.answer(id, { step: "confirm_people", answers: { members }, inputKind: "tap", ifMatch: revision });
    if (d.step !== "declared_conditions") throw new Error("step");
    const o = await mockSetup.answer(id, { ...declared(d.items[0]!.rowId), ifMatch: d.revision });
    if (o.step !== "other_conditions") throw new Error(`expected other_conditions, got ${o.step}`);
    return o;
  }
  it("skip goes to ready", async () => {
    const o = await toOther("holding-optional-skip");
    expect(await mockSetup.answer("holding-optional-skip", { step: "other_conditions", answers: { choice: "skip" }, inputKind: "tap", ifMatch: o.revision })).toMatchObject({ step: "ready" });
  });
  it("save checks the offered row ids like people do, then goes to ready", async () => {
    const id = "holding-optional-save";
    const o = await toOther(id);
    await expect(mockSetup.answer(id, { step: "other_conditions", answers: { choice: "save", members: [{ rowId: "not-offered", conditions: ["asthma"] }] }, inputKind: "tap", ifMatch: o.revision })).rejects.toMatchObject({ code: "SETUP_ANSWER_INVALID" });
    const members = o.items.map((i) => ({ rowId: i.rowId, conditions: [] as never[] }));
    expect(await mockSetup.answer(id, { step: "other_conditions", answers: { choice: "save", members }, inputKind: "tap", ifMatch: o.revision })).toMatchObject({ step: "ready" });
  });
  it("E4: the default flow never shows other_conditions", async () => {
    const id = "holding-s7-walk";
    const { members, revision } = await toPeople(id);
    const d = await mockSetup.answer(id, { step: "confirm_people", answers: { members }, inputKind: "tap", ifMatch: revision });
    if (d.step !== "declared_conditions") throw new Error("step");
    expect(await mockSetup.answer(id, { ...declared(d.items[0]!.rowId), ifMatch: d.revision })).toMatchObject({ step: "ready" });
  });
});

describe("E10 the mock never fetches", () => {
  it("makes 0 fetch calls across view, answer, grantConsent and the cover profile", async () => {
    const spy = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", spy);
    const id = "holding-nofetch";
    const { members, revision } = await toPeople(id);
    await mockSetup.answer(id, { step: "confirm_people", answers: { members }, inputKind: "tap", ifMatch: revision });
    await mockCoverProfile.get();
    expect(spy).not.toHaveBeenCalled();
  });
});
