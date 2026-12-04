import { describe, expect, it } from "vitest";
import { cardView } from "@/adapters/chat-contract";

// The card guard for show_contact (CoverSaath PR #364, answer-card.js). Synthetic numbers and addresses only.
// Backend facts: contactId and contact are allowed on grievance_path and show_contact only; a phone is an Indian toll-free number.

const parse = (actions: unknown[]) => cardView.parse({ actions }).actions;

describe("cardView show_contact", () => {
  it("keeps show_contact with a valid toll-free phone", () => {
    const [a] = parse([{ kind: "show_contact", label: "Claims helpline", contactId: "c-1", contact: { kind: "phone", value: "1800-000-0001" } }]);
    expect(a).toMatchObject({ kind: "show_contact", label: "Claims helpline", contact: { kind: "phone", value: "1800-000-0001" } });
  });

  it("keeps show_contact with a valid e-mail", () => {
    const [a] = parse([{ kind: "show_contact", label: "Claims e-mail", contact: { kind: "email", value: "Claims@insurer.example" } }]);
    expect(a!.contact).toEqual({ kind: "email", value: "Claims@insurer.example" });
  });

  it("keeps grievance_path with a valid phone", () => {
    const [a] = parse([{ kind: "grievance_path", label: "Call your insurer", contactId: "g-1", contact: { kind: "phone", value: "1860 000 0002" } }]);
    expect(a!.contact).toEqual({ kind: "phone", value: "1860 000 0002" });
  });

  it("drops show_contact with a mobile number or a landline", () => {
    expect(parse([{ kind: "show_contact", label: "Claims helpline", contact: { kind: "phone", value: "98765 43210" } }])).toEqual([]);
    expect(parse([{ kind: "show_contact", label: "Claims helpline", contact: { kind: "phone", value: "022 1234 5678" } }])).toEqual([]);
  });

  it("drops show_contact with a bad e-mail, a kind/value mismatch or no contact", () => {
    expect(parse([{ kind: "show_contact", label: "Claims e-mail", contact: { kind: "email", value: "not an address" } }])).toEqual([]);
    expect(parse([{ kind: "show_contact", label: "Claims e-mail", contact: { kind: "email", value: "1800-000-0001" } }])).toEqual([]);
    expect(parse([{ kind: "show_contact", label: "Claims helpline" }])).toEqual([]);
  });

  it("keeps grievance_path but without a bad contact", () => {
    const [a] = parse([{ kind: "grievance_path", label: "Write to your insurer", contact: { kind: "phone", value: "98765 43210" } }]);
    expect(a).toEqual({ kind: "grievance_path", label: "Write to your insurer" });
  });

  it("never passes a contact on another kind", () => {
    const [a] = parse([{ kind: "ask_followup", label: "Ask", contact: { kind: "phone", value: "1800-000-0001" } }]);
    expect(a).toEqual({ kind: "ask_followup", label: "Ask" });
  });

  it("strips extra keys from a contact and keeps the valid value", () => {
    const [a] = parse([{ kind: "show_contact", label: "Claims helpline", contact: { kind: "phone", value: "1800-000-0001", name: "Asha" } }]);
    expect(a!.contact).toEqual({ kind: "phone", value: "1800-000-0001" });
  });

  it("still drops call_insurer", () => {
    expect(parse([{ kind: "call_insurer", label: "Call the insurer", contact: { kind: "phone", value: "1800-000-0001" } }])).toEqual([]);
  });
});

// Depends contact card (CoverSaath PR #416): an e-mail show_contact may carry emailDraft { subject, body }. Synthetic text only.
describe("cardView show_contact emailDraft", () => {
  const draft = { subject: "Question about my Example plan policy", body: "Dear Customer Care team,\n\nI have a question about my cover.\n\nRegards,\n[Your name]" };
  const email = { kind: "email", value: "care@example.test" };
  const withDraft = (over: Record<string, unknown> = {}) => ({ kind: "show_contact", label: "Customer care e-mail", contactId: "c-2", contact: email, emailDraft: draft, ...over });

  it("keeps emailDraft on an e-mail show_contact", () => {
    const [a] = parse([withDraft()]);
    expect(a!.emailDraft).toEqual(draft);
    expect(a!.contact).toEqual(email);
  });

  it("drops emailDraft on a phone action", () => {
    const [a] = parse([withDraft({ label: "Customer care helpline", contact: { kind: "phone", value: "1800-000-0001" } })]);
    expect(a!.emailDraft).toBeUndefined();
    expect(a!.contact).toEqual({ kind: "phone", value: "1800-000-0001" });
  });

  it("drops emailDraft on a grievance_path, even with an e-mail contact", () => {
    const [a] = parse([withDraft({ kind: "grievance_path" })]);
    expect(a!.emailDraft).toBeUndefined();
    expect(a!.contact).toEqual(email);
  });

  it("drops emailDraft with extra keys stripped to subject and body", () => {
    const [a] = parse([withDraft({ emailDraft: { ...draft, cc: "boss@example.test", bcc: "x@example.test" } })]);
    expect(a!.emailDraft).toEqual(draft);
    expect(Object.keys(a!.emailDraft!).sort()).toEqual(["body", "subject"]);
  });

  it("drops emailDraft over the limits", () => {
    expect(parse([withDraft({ emailDraft: { subject: "s".repeat(141), body: "b" } })])[0]!.emailDraft).toBeUndefined();
    expect(parse([withDraft({ emailDraft: { subject: "s", body: "b".repeat(2001) } })])[0]!.emailDraft).toBeUndefined();
    expect(parse([withDraft({ emailDraft: { subject: "", body: "b" } })])[0]!.emailDraft).toBeUndefined();
    expect(parse([withDraft({ emailDraft: { subject: "s", body: "" } })])[0]!.emailDraft).toBeUndefined();
    expect(parse([withDraft({ emailDraft: { subject: "s".repeat(140), body: "b".repeat(2000) } })])[0]!.emailDraft).toBeDefined();
  });

  it("drops emailDraft with a line break in the subject", () => {
    expect(parse([withDraft({ emailDraft: { subject: "First\nSecond", body: "b" } })])[0]!.emailDraft).toBeUndefined();
    expect(parse([withDraft({ emailDraft: { subject: "First\rSecond", body: "b" } })])[0]!.emailDraft).toBeUndefined();
  });

  it("drops emailDraft with a contact value inside, and keeps the contact row", () => {
    for (const leak of ["Call 1800-000-0001", "Write to other@example.test", "Reach me on 98765 43210"]) {
      const [inBody] = parse([withDraft({ emailDraft: { subject: "s", body: leak } })]);
      expect(inBody!.emailDraft).toBeUndefined();
      expect(inBody!.contact).toEqual(email);
      expect(parse([withDraft({ emailDraft: { subject: leak, body: "b" } })])[0]!.emailDraft).toBeUndefined();
    }
  });

  it("keeps an I362 e-mail action without a draft unchanged", () => {
    const [a] = parse([{ kind: "show_contact", label: "Claims e-mail", contactId: "c-9", contact: email }]);
    expect(a).toEqual({ kind: "show_contact", label: "Claims e-mail", contactId: "c-9", contact: email });
    expect("emailDraft" in a!).toBe(false);
  });
});
