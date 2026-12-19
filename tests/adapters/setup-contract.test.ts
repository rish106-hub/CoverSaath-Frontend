import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerIn, containsUinOutsideConfirmItem, coverProfileIn, coverProfileWire, grantRequest, normaliseCoverProfile, setupConsentBody, setupView } from "@/adapters/setup-contract";
import { UIN_ID, containsUin } from "@/adapters/covers-contract";

// Fixture folders: v1 is copied unchanged from CoverSaath tests/fixtures/fe-contract/holding-setup/v1 (backend commit ca327b1).
// holding-setup/v2 (18 files) and cover-profile/v1 are byte copies of the backend files at 16cfb34 (see fixtures/README.md); the sha256 list
// below pins them, so the mock can never drift from what the backend tests write.
const ROOT = join(__dirname, "../../src/adapters/mock/fixtures");
const load = (dir: string) => readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".json")).sort().map((f) => ({ name: f, ...(JSON.parse(readFileSync(join(ROOT, dir, f), "utf8")) as { status: number; body: any }) }));
const one = (dir: string, name: string) => load(dir).find((f) => f.name === `${name}.json`)!.body;

const V1 = load("holding-setup/v1");
const V2 = load("holding-setup/v2");
const V2_VIEWS = V2.filter((x) => x.status === 200);

const BACKEND_SHA256_16CFB34: Record<string, string> = {
  "holding-setup/v2/confirm-people-consent-needed.json": "5974012f4287a7dc23000cd791b8f3e3efbd80c4284c843c4754194f160e9d43",
  "holding-setup/v2/confirm-people-fallback-none-found.json": "4f225002e63d9341e8f023ef40bd3fb91c955ed576757708c334466eab0775f4",
  "holding-setup/v2/confirm-people-fallback-not-read.json": "b39495db6161359e6ec73cae7b85205bdf5909e9a2d4f4582076b1cd7841fcc9",
  "holding-setup/v2/confirm-people-fallback-read-failed.json": "474c2715dd3cb48a28f5a4765a3c67de81ab39a68ee213079b85327032430e7f",
  "holding-setup/v2/confirm-people.json": "28a4d08dedbd467c22ed01fbe390db5a3ecc74086277b10c51ba40826455b1e3",
  "holding-setup/v2/confirm-policy-no-candidate.json": "e5180c9110b2d8efca8cbb0038052e889fac8a6afbf32b6de32faf988bbdba96",
  "holding-setup/v2/confirm-policy-null-uin.json": "dd89924a566896422c2b3aa3daa490cb2683b572856b48ac097b6182c5187123",
  "holding-setup/v2/confirm-policy-with-uin.json": "630a61964ff48a3ce43ecdcadab9565ee10af024061470d86d71c186229b90e3",
  "holding-setup/v2/declared-conditions.json": "ddb8b0655720412cd64de41e69c224cf96a0c62e2b627b6ca6612c56bee519cf",
  "holding-setup/v2/error-consent-required.json": "b6e2bdc73c483f3cf9558b374e17eee9834ebce626af2edd46f453c7f444760e",
  "holding-setup/v2/error-holding-not-found.json": "a1f58b8f77571da79280da3c08c3612d2eb1a3e84fdaf1dfd28a2d1ecede4e78",
  "holding-setup/v2/error-setup-answer-invalid.json": "4c171bf740ed42cdf76abcda17b0fe8e75373ea57143f0cac821e4ec8ee9258b",
  "holding-setup/v2/error-setup-revision-conflict.json": "bab70c52c55ec25a494baccac3bb69d4934ac7ca9b2af23048027758f48de193",
  "holding-setup/v2/error-setup-step-invalid.json": "77aabb8796aee101d65c12c5781c8e803f0663c73a9e2c8d789e3d3da0dc33d8",
  "holding-setup/v2/other-conditions.json": "8894fd6cb8b1ed65b1d17488155a813374cd3023b0427bc0b54201fecb805921",
  "holding-setup/v2/ready.json": "b5a1460cefc4c9333245a7f0bb04d7110ecff640002a7da2bc0d702c8610464a",
  "holding-setup/v2/wait-queued.json": "341aed85b7dcd6acc4e545ddaaddafd465843f0eb4c7e48d1a803092da2f8307",
  "holding-setup/v2/wait-running.json": "9905fbec04d84a739fa9cb289fd5b66aa56082907249a433d8fdcdca6f0e49ff",
  "cover-profile/v1/two-holdings.json": "2d6b0f4cdb384bdd37198d6222efda5b29d37b0eba33335739483cdc7971ddcf",
};

describe("E11 mock fixtures are the backend bytes at 16cfb34", () => {
  it("pins 19 files: 18 holding-setup/v2 plus cover-profile/v1/two-holdings", () => {
    expect(Object.keys(BACKEND_SHA256_16CFB34)).toHaveLength(19);
    expect(readdirSync(join(ROOT, "holding-setup/v2")).filter((f) => f.endsWith(".json"))).toHaveLength(18);
    expect(readdirSync(join(ROOT, "cover-profile/v1")).filter((f) => f.endsWith(".json"))).toEqual(["two-holdings.json"]);
  });
  for (const [path, sha] of Object.entries(BACKEND_SHA256_16CFB34)) {
    it(`sha256 ${path}`, () => expect(createHash("sha256").update(readFileSync(join(ROOT, path))).digest("hex")).toBe(sha));
  }
});

describe("one parse test per fixture: the parsed view equals the source bytes", () => {
  for (const f of V1.filter((x) => x.status === 200)) it(`v1 ${f.name}`, () => expect(setupView.parse(f.body)).toEqual(f.body));
  // ped.inputs is rule-internal: the backend sends it, the contract drops it on purpose, so the bytes match without that one key.
  const withoutPedInputs = (body: any) => {
    const copy = structuredClone(body);
    for (const person of copy.summary?.people ?? []) for (const c of person.conditions) delete c.ped.inputs;
    return copy;
  };
  for (const f of V2_VIEWS) it(`v2 ${f.name}`, () => expect(setupView.parse(f.body)).toEqual(withoutPedInputs(f.body)));
  it("v2 error fixtures carry the coded error shape and are not views", () => {
    const errors = V2.filter((x) => x.status !== 200);
    expect(errors.map((e) => e.body.error.code).sort()).toEqual(["CONSENT_REQUIRED", "HOLDING_NOT_FOUND", "SETUP_ANSWER_INVALID", "SETUP_REVISION_CONFLICT", "SETUP_STEP_INVALID"]);
  });
  it("cover-profile two-holdings: the real backend shape parses and normalises to the browser shape", () => {
    const f = load("cover-profile/v1")[0]!;
    const wire = coverProfileWire.parse(f.body);
    const out = coverProfileIn.parse(normaliseCoverProfile(wire));
    expect(out.holdings[0]!.facts[0]).toMatchObject({ factKey: "sum_insured", page: 2, value: { amountMinor: 50000000 } });
    expect(out.holdings[0]!.people[0]).toMatchObject({ memberId: null, relationToOwner: null });
    expect(JSON.stringify(out)).not.toMatch(/pageId|blockIndex|documentKind/);
  });
});

describe("every step shape parses under its own variant", () => {
  const stepOf = (name: string) => setupView.parse(one("holding-setup/v2", name));
  it("wait (queued and running) is tried first and has no names or buttons", () => {
    for (const n of ["wait-queued", "wait-running"]) {
      const v = stepOf(n);
      expect(v).toMatchObject({ step: "confirm_people", items: [], members: [] });
      expect("reading" in v && v.reading).toBe(n === "wait-queued" ? "queued" : "running");
      expect(v).not.toHaveProperty("buttons");
    }
  });
  it("confirm_policy keeps edgeOptions and the item uin and slug", () => {
    expect(stepOf("confirm-policy-with-uin")).toMatchObject({ step: "confirm_policy", edgeOptions: [{ value: "something_else" }], items: [{ uin: "SYNTHHLIP00001V012526", insurerSlug: "synthetic-insurer" }] });
    expect(stepOf("confirm-policy-null-uin")).toMatchObject({ items: [{ uin: null }] });
    expect(stepOf("confirm-policy-no-candidate")).toMatchObject({ items: [] });
  });
  it("confirm_people carries the NEW item fields as given", () => {
    const v = stepOf("confirm-people");
    expect(v).toMatchObject({ step: "confirm_people", items: [{ page: 1, suggestedRelation: "self", ageBand: null, selfQuestion: "Is Ravi Verma you?" }, { suggestedRelation: "spouse" }, { page: 1, suggestedRelation: "son" }, { page: 1, suggestedRelation: "mother" }] });
  });
  it("confirm_people fallback keeps householdMembers and each householdMembersReason", () => {
    for (const reason of ["none_found", "not_read", "read_failed"]) {
      const v = stepOf(`confirm-people-fallback-${reason.replace("_", "-")}`);
      expect(v).toMatchObject({ step: "confirm_people", items: [], householdMembersReason: reason, householdMembers: [{ memberId: "<memberId:owner>", displayName: "Ravi Verma" }] });
    }
  });
  it("declared_conditions, other_conditions and ready", () => {
    expect(stepOf("declared-conditions")).toMatchObject({ step: "declared_conditions", items: [{ listed: [] }, { listed: [] }, { listed: [] }, { listed: [{ conditionId: "diabetes", page: 1 }] }] });
    expect(stepOf("other-conditions")).toMatchObject({ step: "other_conditions", buttons: [{ value: "save" }, { value: "skip" }] });
    expect(stepOf("ready")).toMatchObject({ step: "ready", summary: { suggestedQuestions: expect.any(Array), people: [{ conditions: [] }, { conditions: [] }, { conditions: [] }, { conditions: [{ ped: { waitingDays: 1095 } }] }] } });
  });
  it("drops ped.inputs and unknown keys", () => {
    const body = structuredClone(one("holding-setup/v2", "ready"));
    body.summary.people[3].conditions[0].ped.inputs = { secret: "x" };
    body.extra = "dropped";
    const v = setupView.parse(body);
    expect(JSON.stringify(v)).not.toContain("secret");
    expect(v).not.toHaveProperty("extra");
  });
  it("reads the v1 steps the live backend still serves (declare_conditions, check_declared) and refuses them under v2", () => {
    const base = { revision: 2, legalReview: "pending", jobs: { reading: "done", wording: "done" }, members: [], prompt: "p", why: "w" };
    const declare = { ...base, version: "holding-setup/v1", step: "declare_conditions", items: [{ rowId: "r1", displayName: "A", question: "q", kind: "choose_many", buttons: [{ value: "diabetes", label: "Diabetes" }], listed: ["Listed in your policy: Diabetes"], edgeOptions: [{ value: "other", label: "Other", typedInput: "other_condition_label" }] }] };
    expect(setupView.safeParse(declare).success).toBe(true);
    expect(setupView.safeParse({ ...declare, version: "holding-setup/v2" }).success).toBe(false);
    const check = { ...base, version: "holding-setup/v1", step: "check_declared", items: [{ rowId: "r1", memberId: "m1", declarationId: "d1", conditionId: "diabetes", question: "q", kind: "yes_no_unsure", buttons: [{ value: "yes", label: "Yes" }] }] };
    expect(setupView.safeParse(check).success).toBe(true);
  });
  it("an unknown version or step is a failed parse (the page shows a reload state)", () => {
    const people = one("holding-setup/v2", "confirm-people");
    expect(setupView.safeParse({ ...people, version: "holding-setup/v3" }).success).toBe(false);
    expect(setupView.safeParse({ ...people, step: "something_new" }).success).toBe(false);
    expect(setupView.safeParse({ ...people, jobs: { reading: "paused", wording: "done" } }).success).toBe(false);
  });
});

describe("UIN: allowed on the confirm item only", () => {
  const withUin = () => structuredClone(one("holding-setup/v2", "confirm-policy-with-uin"));
  it("the shared format is 8-24 upper-case letters and digits", () => {
    for (const ok of ["ABCD1234", "SYNTHHLIP00001V012526", "A".repeat(24)]) expect(UIN_ID.test(ok)).toBe(true);
    for (const bad of ["ABC123", "A".repeat(25), "abcd1234", "ABCD-1234", "", "ABCD 1234"]) expect(UIN_ID.test(bad)).toBe(false);
  });
  it("is allowed on items[0].uin and is not a refusal for the setup view", () => {
    const v = setupView.parse(withUin());
    expect(containsUin(v)).toBe(true); // the app-wide detector sees it ...
    expect(containsUinOutsideConfirmItem(v)).toBe(false); // ... and the setup exception covers that one field only
  });
  it("a malformed uin on the confirm item fails the parse", () => {
    for (const uin of ["short", "lower1234case", "SYNTH-HLIP-00001"]) {
      const body = withUin();
      body.items[0].uin = uin;
      expect(setupView.safeParse(body).success).toBe(false);
    }
  });
  it("is refused in productName, insurerName and on every other item or step", () => {
    const uin = "SYNTHHLIP00001V012526";
    for (const key of ["productName", "insurerName"]) {
      const body = withUin();
      body.items[0][key] = uin;
      expect(containsUinOutsideConfirmItem(setupView.parse(body))).toBe(true);
    }
    const prompt = withUin();
    prompt.prompt = `Plan ${uin}`;
    expect(containsUinOutsideConfirmItem(setupView.parse(prompt))).toBe(true);
    const people = structuredClone(one("holding-setup/v2", "confirm-people"));
    people.items[0].question = `Is ${uin} you?`;
    expect(containsUinOutsideConfirmItem(setupView.parse(people))).toBe(true);
    const ready = structuredClone(one("holding-setup/v2", "ready"));
    ready.summary.lines[0] = uin;
    expect(containsUinOutsideConfirmItem(setupView.parse(ready))).toBe(true);
  });
  it("a uin key on a people item is not in the contract, so it is dropped", () => {
    const people = structuredClone(one("holding-setup/v2", "confirm-people"));
    people.items[0].uin = "SYNTHHLIP00001V012526";
    const v = setupView.parse(people);
    expect(JSON.stringify(v)).not.toContain("SYNTHHLIP");
  });
  it("a second policy item is not a valid view", () => {
    const body = withUin();
    body.items.push({ ...body.items[0], candidateId: "cand-2" });
    expect(setupView.safeParse(body).success).toBe(false);
  });
  it("the cover profile has no UIN exception", () => {
    const profile = structuredClone(load("cover-profile/v1")[0]!.body);
    profile.holdings[0].productName = "SYNTHHLIP00001V012526";
    expect(containsUin(normaliseCoverProfile(coverProfileWire.parse(profile)))).toBe(true);
  });
});

describe("consent grant request", () => {
  const served = one("holding-setup/v2", "confirm-people-consent-needed").consent;
  it("parses the served request and the not-needed form", () => {
    expect(grantRequest.safeParse(served.grantRequest).success).toBe(true);
    expect(setupView.parse(one("holding-setup/v2", "confirm-people")).consent).toEqual({ needed: false, purpose: "profile_intake", grantRequest: null });
  });
  it("an empty scopes array is refused (the backend fails it with an uncoded error)", () => {
    expect(grantRequest.safeParse({ ...served.grantRequest, scopes: [] }).success).toBe(false);
  });
  it("the POST /consents body is householdId + subjectAdultId + the served request, unchanged", () => {
    expect(setupConsentBody("h1", "adult1", served.grantRequest)).toEqual({
      householdId: "h1", subjectAdultId: "adult1", purpose: "profile_intake", noticeVersion: served.grantRequest.noticeVersion, evidenceMethod: "typed",
      scopes: [{ resourceType: "profile_field", action: "collect", dataCategory: "health_or_policy_content", recipient: null }],
    });
  });
});

describe("answer body (POST)", () => {
  const env = { inputKind: "tap", ifMatch: 0 } as const;
  it("accepts the documented answer of each step", () => {
    const ok: unknown[] = [
      { step: "confirm_policy", answers: { choice: "confirm", candidateId: "cand-1" }, ...env },
      { step: "confirm_people", answers: { members: [{ rowId: "r1", action: "confirm", relationToOwner: "self" }, { rowId: "r2", action: "not_on_policy" }], added: [{ name: "Meera", relationToOwner: "mother" }] }, ...env },
      { step: "confirm_people", answers: { members: [{ rowId: "r1", action: "confirm", relationToOwner: "son", nameFix: "Kabir Verma" }] }, inputKind: "typed", ifMatch: 2 },
      { step: "declared_conditions", answers: { members: [{ rowId: "r1", keptListed: ["diabetes"], added: ["asthma", "other"], otherLabel: "Migraine" }, { rowId: "r2", keptListed: [], added: ["none"] }, { rowId: "r3", keptListed: [], added: ["thyroid"], notSure: true }] }, ...env },
      // A kept printed chip answers the row on its own (CoverSaath #751, FE #230): an empty `added` passes the BFF too.
      { step: "declared_conditions", answers: { members: [{ rowId: "r1", keptListed: ["other:fernitis"], added: [] }, { rowId: "r2", keptListed: ["diabetes"], added: [] }] }, ...env },
      { step: "other_conditions", answers: { choice: "skip" }, ...env },
      { step: "other_conditions", answers: { choice: "save", members: [{ rowId: "r1", conditions: [] }, { rowId: "r2", conditions: ["asthma", "other"], otherLabel: "Gout" }] }, ...env },
      { step: "declare_conditions", answers: { members: [{ rowId: "r1", conditions: ["none"] }] }, ...env },
      { step: "check_declared", answers: { items: [{ declarationId: "d1", answer: "unsure" }] }, ...env },
    ];
    for (const body of ok) expect(answerIn.safeParse(body).success, JSON.stringify(body)).toBe(true);
  });
  it("refuses a stray key, a missing ifMatch, ready, a bad relation and a short other label", () => {
    const bad: unknown[] = [
      { step: "confirm_policy", answers: { choice: "confirm", candidateId: "c" }, ...env, extra: 1 },
      { step: "confirm_policy", answers: { choice: "confirm", candidateId: "c", uin: "X" }, ...env },
      { step: "confirm_policy", answers: { choice: "confirm", candidateId: "c" }, inputKind: "tap" },
      { step: "confirm_policy", answers: { choice: "confirm", candidateId: "c" }, inputKind: "tap", ifMatch: 1.5 },
      { step: "ready", answers: {}, ...env },
      { step: "confirm_people", answers: { members: [{ rowId: "r1", action: "confirm", relationToOwner: "cousin" }] }, ...env },
      { step: "declared_conditions", answers: { members: [{ rowId: "r1", keptListed: [], added: [], otherLabel: "ab" }] }, ...env },
      { step: "declared_conditions", answers: { members: [{ rowId: "r1", keptListed: [], added: ["other"], otherLabel: "x" }] }, ...env },
      // No kept chip and no tap is still an unanswered row.
      { step: "declared_conditions", answers: { members: [{ rowId: "r1", keptListed: [], added: [] }] }, ...env },
      { step: "declared_conditions", answers: { members: [{ rowId: "r1", keptListed: ["diabetes"], added: [] }, { rowId: "r2", keptListed: [], added: [] }] }, ...env },
    ];
    for (const body of bad) expect(answerIn.safeParse(body).success, JSON.stringify(body)).toBe(false);
  });
});

describe("review of #136", () => {
  it("profile fact values are registry-typed only; nested keys are stripped and an unreadable value degrades to null", async () => {
    const { profileFact } = await import("@/adapters/setup-contract");
    expect(profileFact.safeParse({ factKey: "sum_insured", status: "user_confirmed", value: { amountMinor: 50000000, currency: "INR" } }).success).toBe(true);
    expect(profileFact.safeParse({ factKey: "sum_insured", status: "user_confirmed", value: { amountMinor: 1, currency: "INR", note: { secret: "x" } } }).data?.value).toEqual({ amountMinor: 1, currency: "INR" });
    expect(profileFact.safeParse({ factKey: "start_date", status: "user_confirmed", value: { iso: "2025-04-01", note: { secret: "x" } } }).data?.value).toEqual({ iso: "2025-04-01" });
    const wire = coverProfileWire.parse({
      version: "cover-profile/v1", householdId: "h1",
      holdings: [{
        holdingId: "hold1", status: "ready", insurerName: "Ins", productName: "Plan", insurerSlug: null, setupStep: "ready", people: [],
        facts: [{ factKey: "start_date", status: "user_confirmed", value: { iso: "2026-06-17T00:00:00.000Z" }, page: { pageNumber: 1 } }],
      }],
    });
    expect(normaliseCoverProfile(wire).holdings[0]?.facts[0]?.value).toEqual({ iso: "2026-06-17" });
    expect(profileFact.safeParse({ factKey: "seller_type", status: "user_confirmed", value: { value: "agent" } }).data?.value).toEqual({ value: "agent" });
    const unreadable = profileFact.safeParse({ factKey: "start_date", status: "user_confirmed", value: { arbitrary: { deep: true } } });
    expect(unreadable.success).toBe(true);
    expect(unreadable.data?.value).toBeNull();
  });
  it("the browser cannot send a consentGrantId with a setup answer", async () => {
    const { answerIn } = await import("@/adapters/setup-contract");
    const r = answerIn.safeParse({ step: "check_declared", answers: { items: [] }, inputKind: "tap", ifMatch: 1, consentGrantId: "grant-of-someone-else" });
    expect(r.success).toBe(false);
    expect(answerIn.safeParse({ step: "check_declared", answers: { items: [] }, inputKind: "tap", ifMatch: 1 }).success).toBe(true);
  });
});
