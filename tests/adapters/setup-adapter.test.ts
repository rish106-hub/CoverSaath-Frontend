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
  it("returns the contract fixture: seven facts in order, people at any step", async () => {
    const p = await mockCoverProfile.get();
    expect(coverProfileIn.safeParse(p).success).toBe(true);
    expect(p.holdings.map((h) => h.setupStep)).toEqual(["ready", "confirm_people"]);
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
