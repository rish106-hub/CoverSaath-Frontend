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
