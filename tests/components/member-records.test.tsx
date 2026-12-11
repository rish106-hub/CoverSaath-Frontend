// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// T4: person records sheet for one family member. The form is built from the backend's capture schema.
import { adapters } from "@/adapters";
vi.mock("@/components/shell", () => ({ FamilyOwner: () => <div data-testid="owner-card" /> }));
import { RealFamily } from "@/components/family/RealFamily";
import { MemberRecords, formTypes } from "@/components/family/MemberRecords";
import { captureSchemaIn } from "@/adapters/records";

// Copied from the producer's real output: CoverSaath src/contracts/capture-registry.js `captureSchema()` (lines 320-346), repo
// commit d962edbb, `recordTypes` only. Consent-free types: self_profile, emergency_contact, advisor, member_note, out_of_pocket_spend.
// Consent-gated: health_context (health_profile), nominee (family_data).
const SCHEMA_JSON = {"recordTypes":{"self_profile":{"label":"About you","tier":"T1","subject":"member_required","consentCategory":null,"maxSlots":1,"requiredForComplete":["preferredLanguage","occupationBand"],"fields":{"preferredLanguage":{"type":"enum","values":["en-IN","hi-IN","ta-IN","te-IN","bn-IN","mr-IN","gu-IN","kn-IN","ml-IN","pa-IN"]},"occupationBand":{"type":"enum","values":["salaried","self_employed","business","professional","homemaker","student","retired","unemployed","other"]},"employerName":{"type":"text","max":80}}},"health_context":{"label":"Health context","tier":"T2","subject":"member_required","consentCategory":"health_profile","maxSlots":1,"requiredForComplete":["heightCm","weightKg","tobacco","alcohol"],"fields":{"conditions":{"type":"list","max":9,"uniqueBy":"condition","item":{"type":"object","fields":{"condition":{"type":"enum","values":["diabetes","hypertension","asthma","heart_disease","thyroid","kidney","cancer_history","mental_health","other"]},"sinceYear":{"type":"year"},"onTreatment":{"type":"bool"},"note":{"type":"text","max":200}},"required":["condition"]}},"surgeries":{"type":"list","max":10,"item":{"type":"object","fields":{"kind":{"type":"enum","values":["appendectomy","cesarean","cardiac","orthopaedic","cataract","hernia","gallbladder","other"]},"year":{"type":"year"},"hospitalNote":{"type":"text","max":120}},"required":["kind"]}},"medicines":{"type":"list","max":10,"item":{"type":"text","max":60}},"heightCm":{"type":"int","max":250,"min":30},"weightKg":{"type":"int","max":400,"min":2},"tobacco":{"type":"enum","values":["never","former","current"]},"alcohol":{"type":"enum","values":["never","occasional","regular"]},"planned":{"type":"object","fields":{"surgery":{"type":"bool"},"pregnancy":{"type":"bool"},"treatment":{"type":"bool"},"month":{"type":"month"}},"required":[]},"allergies":{"type":"list","max":6,"uniqueBy":"kind","item":{"type":"object","fields":{"kind":{"type":"enum","values":["drug","food","dust","pollen","latex","other"]},"note":{"type":"text","max":60}},"required":["kind"]}},"bloodGroup":{"type":"enum","values":["A+","A-","B+","B-","AB+","AB-","O+","O-"]},"preferredHospital":{"type":"text","max":120},"preferredDoctor":{"type":"text","max":120},"emergencyNote":{"type":"text","max":300}}},"nominee":{"label":"Nominee","tier":"T2","subject":"member_optional","consentCategory":"family_data","maxSlots":10,"requiredForComplete":["name","relation","sharePct"],"fields":{"name":{"type":"text","max":80},"relation":{"type":"text","max":40},"sharePct":{"type":"int","max":100,"min":0},"dateOfBirth":{"type":"date","notFuture":true},"ageBand":{"type":"enum","values":["0-5","6-12","13-17","18-30","31-45","46-60","61+"]}}},"emergency_contact":{"label":"Emergency contact","tier":"T1","subject":"member_optional","consentCategory":null,"maxSlots":5,"requiredForComplete":["name","mobile"],"fields":{"name":{"type":"text","max":80},"relation":{"type":"text","max":40},"mobile":{"type":"phone"},"rank":{"type":"int","max":5,"min":1}}},"advisor":{"label":"Advisor","tier":"T1","subject":"member_optional","consentCategory":null,"maxSlots":5,"requiredForComplete":["name"],"fields":{"name":{"type":"text","max":80},"firm":{"type":"text","max":80},"mobile":{"type":"phone"},"email":{"type":"email"},"sharingScope":{"type":"enum","values":["none","renewals_only","policy_summary","full"]}}},"member_note":{"label":"Note","tier":"T1","subject":"member_required","consentCategory":null,"maxSlots":1,"requiredForComplete":["note"],"fields":{"note":{"type":"text","max":200}}},"out_of_pocket_spend":{"label":"Out-of-pocket medical spend","tier":"T2","subject":"member_optional","consentCategory":null,"maxSlots":200,"requiredForComplete":["amountMinor","paidOn","category"],"fields":{"amountMinor":{"type":"int","max":100000000000,"min":0},"paidOn":{"type":"date","notFuture":true},"category":{"type":"enum","values":["consultation","medicines","diagnostics","hospital","dental","vision","therapy","other"]},"note":{"type":"text","max":200}}}}};
const SCHEMA = captureSchemaIn.parse(SCHEMA_JSON);

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let stored: Record<string, unknown>[];
let putReply: { status: number; body: unknown };

beforeEach(() => {
  calls = [];
  stored = [];
  putReply = { status: 200, body: {} };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ url, method, headers, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.startsWith("/api/app/capture-schema")) return ok({ ok: true, schema: SCHEMA_JSON });
    if (url.startsWith("/api/app/records?")) {
      const type = new URL(url, "http://x").searchParams.get("type");
      return ok({ ok: true, records: stored.filter((r) => r.type === type), withheld: [] });
    }
    if (method === "PUT") {
      const m = /records\/([^/]+)\/([^/?]+)/.exec(url)!;
      if (putReply.status !== 200) return ok(putReply.body, putReply.status);
      const data = (JSON.parse(init.body as string) as { data: Record<string, unknown> }).data;
      return ok({ ok: true, record: { type: m[1], slot: m[2], memberId: "m2", data, completeness: "partial", revision: Number(headers["if-match"]) + 1, updatedAt: "2026-12-02T00:00:00Z" } });
    }
    if (method === "DELETE") return ok({ ok: true, removed: true });
    return ok({ ok: false, code: "NOT_FOUND" }, 404);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = async () => {
  render(<MemberRecords member={{ id: "m2", name: "Asha Test" }} onClose={() => {}} />);
  await screen.findByRole("heading", { name: "Emergency contact" });
};
const record = (type: string, slot: string, data: Record<string, unknown>, revision: number) => ({ type, slot, memberId: "m2", data, completeness: "partial", revision, updatedAt: "2026-12-01T00:00:00Z" });
const putCalls = () => calls.filter((c) => c.method === "PUT");

describe("T4 MemberRecords", () => {
  it("draws a form only for types whose consentCategory is null, looping over every type in the fixture", async () => {
    const names = Object.keys(SCHEMA.recordTypes);
    expect(names.length).toBeGreaterThanOrEqual(7);
    await open();
    for (const name of names) {
      const meta = SCHEMA.recordTypes[name]!;
      const heading = screen.queryByRole("heading", { name: meta.label });
      if (meta.consentCategory === null) expect(heading, `${name} should have a form`).toBeInTheDocument();
      else expect(heading, `${name} needs consent and must have no form`).toBeNull();
    }
    expect(screen.queryByText("Nominee")).toBeNull();
    expect(screen.queryByText("Health context")).toBeNull();
    // No list request for a consent-gated type either.
    expect(calls.filter((c) => /type=(nominee|health_context)/.test(c.url))).toHaveLength(0);
  });

  it("reads the gate from the schema at runtime: a type that stops needing consent gets a form", () => {
    const flipped = captureSchemaIn.parse({ recordTypes: { ...SCHEMA_JSON.recordTypes, nominee: { ...SCHEMA_JSON.recordTypes.nominee, consentCategory: null } } });
    expect(formTypes(flipped).map((t) => t.name)).toContain("nominee");
    expect(formTypes(SCHEMA).map((t) => t.name)).not.toContain("nominee");
  });

  it("leaves out a type that has a field the form cannot draw, so a save never drops it", () => {
    const withList = captureSchemaIn.parse({ recordTypes: { ...SCHEMA_JSON.recordTypes, member_note: { ...SCHEMA_JSON.recordTypes.member_note, fields: { note: { type: "text", max: 200 }, tags: { type: "list", max: 3, item: { type: "text", max: 20 } } } } } });
    expect(formTypes(withList).map((t) => t.name)).not.toContain("member_note");
  });

  it("draws enum fields as chips and text fields as inputs", async () => {
    await open();
    const about = await screen.findByRole("region", { name: "About you" });
    await waitFor(() => expect(within(about).getByRole("textbox", { name: "Employer name" })).toBeInTheDocument());
    const occupation = within(about).getByRole("group", { name: "Occupation band" });
    expect(within(occupation).getAllByRole("button").length).toBe(SCHEMA.recordTypes.self_profile!.fields.occupationBand!.values!.length);
    fireEvent.click(within(occupation).getByRole("button", { name: "Salaried" }));
    expect(within(occupation).getByRole("button", { name: "Salaried" })).toHaveAttribute("aria-pressed", "true");
  });

  it("saves a stored record with If-Match set to the revision shown, and a new one with 0", async () => {
    stored = [record("member_note", "main", { note: "Allergic to dust" }, 3)];
    await open();
    const note = screen.getByRole("region", { name: "Note" });
    await waitFor(() => expect(within(note).getByRole("textbox", { name: "Note" })).toHaveValue("Allergic to dust"));
    fireEvent.change(within(note).getByRole("textbox", { name: "Note" }), { target: { value: "Likes tea" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Note" }));
    await waitFor(() => expect(putCalls()).toHaveLength(1));
    expect(putCalls()[0]!.headers["if-match"]).toBe("3");
    expect(putCalls()[0]!.url).toBe("/api/app/records/member_note/main?memberId=m2");
    expect(putCalls()[0]!.body).toEqual({ data: { note: "Likes tea" } });

    const contact = screen.getByRole("region", { name: "Emergency contact" });
    await waitFor(() => expect(within(contact).getByRole("button", { name: "Add Emergency contact" })).toBeInTheDocument());
    fireEvent.click(within(contact).getByRole("button", { name: "Add Emergency contact" }));
    fireEvent.change(within(contact).getByRole("textbox", { name: "Name" }), { target: { value: "Ravi Test" } });
    fireEvent.click(within(contact).getByRole("button", { name: "Save Emergency contact" }));
    await waitFor(() => expect(putCalls()).toHaveLength(2));
    expect(putCalls()[1]!.headers["if-match"]).toBe("0");
    expect(putCalls()[1]!.url).toMatch(/^\/api\/app\/records\/emergency_contact\/r[a-z0-9]+\?memberId=m2$/);
  });

  it("clears a field the person emptied with null", async () => {
    stored = [record("member_note", "main", { note: "old" }, 1)];
    await open();
    const note = screen.getByRole("region", { name: "Note" });
    await waitFor(() => expect(within(note).getByRole("textbox", { name: "Note" })).toHaveValue("old"));
    fireEvent.change(within(note).getByRole("textbox", { name: "Note" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Note" }));
    await waitFor(() => expect(putCalls()).toHaveLength(1));
    expect(putCalls()[0]!.body).toEqual({ data: { note: null } });
  });

  it("a SENSITIVE_IDENTIFIER_REJECTED answer shows a message on that field and never repeats the value", async () => {
    const typed = "ABCDE1234F";
    putReply = { status: 400, body: { ok: false, code: "SENSITIVE_IDENTIFIER_REJECTED", field: "note", retryable: false } };
    await open();
    const note = screen.getByRole("region", { name: "Note" });
    await waitFor(() => expect(within(note).getByRole("textbox", { name: /Note/ })).toBeInTheDocument());
    fireEvent.change(within(note).getByRole("textbox", { name: /Note/ }), { target: { value: typed } });
    fireEvent.click(screen.getByRole("button", { name: "Save Note" }));
    const alert = await within(note).findByRole("alert");
    expect(alert).toHaveTextContent(/never stores/);
    expect(alert.textContent).not.toContain(typed);
    expect(alert.closest("label")).not.toBeNull(); // the message sits inside the field it belongs to
    expect(within(note).getByRole("textbox", { name: /Note/ })).toHaveAttribute("aria-invalid", "true");
    expect(document.body.textContent).not.toContain(typed); // the typed value lives only in the input's value, never in text
  });

  it("a stale revision tells the person to reload", async () => {
    putReply = { status: 409, body: { ok: false, code: "REVISION_CONFLICT", retryable: true } };
    await open();
    const note = screen.getByRole("region", { name: "Note" });
    await waitFor(() => expect(within(note).getByRole("textbox", { name: /Note/ })).toBeInTheDocument());
    fireEvent.change(within(note).getByRole("textbox", { name: /Note/ }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Note" }));
    expect(await screen.findByText(/changed somewhere else/)).toBeInTheDocument();
  });

  it("checks a whole number locally and sends nothing", async () => {
    await open();
    const contact = screen.getByRole("region", { name: "Emergency contact" });
    await waitFor(() => expect(within(contact).getByRole("button", { name: "Add Emergency contact" })).toBeInTheDocument());
    fireEvent.click(within(contact).getByRole("button", { name: "Add Emergency contact" }));
    fireEvent.change(within(contact).getByRole("textbox", { name: "Rank" }), { target: { value: "9" } });
    fireEvent.click(within(contact).getByRole("button", { name: "Save Emergency contact" }));
    expect(await within(contact).findByText("Enter a whole number from 1 to 5.")).toBeInTheDocument();
    expect(putCalls()).toHaveLength(0);
  });

  it("removing a record sends its revision as If-Match", async () => {
    stored = [record("member_note", "main", { note: "old" }, 5)];
    await open();
    await waitFor(() => expect(screen.getByRole("button", { name: "Remove Note" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Remove Note" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1));
    expect(calls.find((c) => c.method === "DELETE")!.headers["if-match"]).toBe("5");
  });

  it("offers a retry when the forms cannot load", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: false, code: "BACKEND_UNREACHABLE" }), { status: 502 }));
    render(<MemberRecords member={{ id: "m2", name: "Asha Test" }} onClose={() => {}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the forms.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("opens from each member row in the family screen, not for the owner", async () => {
    vi.spyOn(adapters.members, "list").mockResolvedValue([
      { id: "o1", name: "Owner One", relation: null, ageYears: null, isOwner: true, isYou: true },
      { id: "m2", name: "Asha Test", relation: "Spouse", ageYears: 34, isOwner: false, isYou: false },
    ]);
    render(<RealFamily />);
    expect(screen.queryByRole("button", { name: "Notes and contacts for Owner One" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Notes and contacts for Asha Test" }));
    expect(await screen.findByRole("dialog", { name: "Details for Asha Test" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Emergency contact" })).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith("/api/app/records?") && c.url.includes("memberId=m2"))).toBe(true);
  });
});
