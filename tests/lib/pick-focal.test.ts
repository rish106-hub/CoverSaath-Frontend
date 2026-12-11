import { describe, expect, it } from "vitest";
import { adapters } from "@/adapters";
import { RESOLVED_STATUSES } from "@/adapters/covers-contract";
import { PROFILE_SETUP_STEPS, type CoverProfile, type CoverProfileHolding } from "@/adapters/setup-contract";
import type { MemberRecord } from "@/adapters/scenarios";
import { labelOf } from "@/lib/fact-labels";
import { pickFocal } from "@/components/today/pick-focal";

const TODAY = "2026-12-11";

type Fact = CoverProfileHolding["facts"][number];
const dateFact = (factKey: "renewal_date" | "end_date", iso: string, status: Fact["status"] = "user_confirmed", page: number | null = null): Fact => ({ factKey, status, value: { iso }, page });
const holding = (over: Partial<CoverProfileHolding> = {}): CoverProfileHolding => ({
  holdingId: "h1", status: "parsed", insurerName: "Example Insurer", productName: "Example Plan", setupStep: "ready", facts: [], people: [], ...over,
});
const profile = (...holdings: CoverProfileHolding[]): CoverProfile => ({ version: "cover-profile/v1", householdId: "hh1", holdings });
const person = (memberId: string | null, displayName = "Someone") => ({ memberId, displayName, relationToOwner: null }) as CoverProfileHolding["people"][number];
const member = (id: string, name: string, isYou = false): MemberRecord => ({ id, name, relation: null, ageYears: null, isOwner: isYou, isYou });
const daysFrom = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const SETUP_LINES: Record<string, string> = {
  confirm_policy: "Confirm which plan this is.",
  confirm_people: "Confirm who is on this policy.",
  declared_conditions: "Tell us about health conditions, so we can check waits.",
  other_conditions: "Tell us about health conditions, so we can check waits.",
};

describe("pickFocal", () => {
  it("P1 puts the unfinished holding of the mock cover profile first", async () => {
    const real = await adapters.coverProfile.get();
    const focal = pickFocal(real, null, TODAY);
    expect(focal).toMatchObject({ kind: "setup", line: "Confirm who is on this policy.", action: "Continue setup" });
    expect(focal?.href.endsWith(`?holding=${encodeURIComponent(real.holdings[0].holdingId)}`)).toBe(true);
  });

  it("P2 gives the pinned line for every setup step except ready", () => {
    const steps = PROFILE_SETUP_STEPS.filter((step) => step !== "ready");
    expect(steps.length).toBe(4);
    for (const step of steps) {
      const focal = pickFocal(profile(holding({ setupStep: step })), null, TODAY);
      expect(focal).toMatchObject({ kind: "setup", line: SETUP_LINES[step], title: "Finish setting up Example Plan" });
    }
  });

  it("P3 flags a conflicting fact with its label", () => {
    const focal = pickFocal(profile(holding({ facts: [{ factKey: "sum_insured", status: "conflicting", value: null }] })), null, TODAY);
    expect(focal).toMatchObject({ kind: "conflict", href: "/covers/review?holding=h1", action: "Check it" });
    expect(focal?.line.startsWith(labelOf("sum_insured"))).toBe(true);
  });

  it("P4 shows a renewal 30 days ahead with its page", () => {
    const focal = pickFocal(profile(holding({ facts: [dateFact("renewal_date", "2027-01-10", "user_confirmed", 3)] })), null, TODAY);
    expect(focal).toMatchObject({ kind: "renewal", line: "In 30 days.", page: 3, href: "/policies/h1", action: "Open policy" });
    expect(focal?.title).toContain("10 January 2027");
  });

  it("P5 ignores a renewal date whose status is unknown", () => {
    const focal = pickFocal(profile(holding({ facts: [dateFact("renewal_date", "2027-01-10", "unknown")] })), null, TODAY);
    expect(focal?.kind).not.toBe("renewal");
  });

  it("P6 ignores a renewal 61 days ahead but keeps one 60 days ahead", () => {
    expect(pickFocal(profile(holding({ facts: [dateFact("renewal_date", daysFrom(61))] })), null, TODAY)?.kind).not.toBe("renewal");
    expect(pickFocal(profile(holding({ facts: [dateFact("renewal_date", daysFrom(60))] })), null, TODAY)?.kind).toBe("renewal");
  });

  it("P7 ignores a renewal that was yesterday", () => {
    expect(pickFocal(profile(holding({ facts: [dateFact("renewal_date", "2026-12-10")] })), null, TODAY)?.kind).not.toBe("renewal");
  });

  it("P8 falls back to the end date when the renewal date is unusable", () => {
    const facts = [dateFact("renewal_date", "2026-12-20", "unknown"), dateFact("end_date", "2026-12-11", "extracted_unverified")];
    const focal = pickFocal(profile(holding({ facts })), null, TODAY);
    expect(focal).toMatchObject({ kind: "renewal", line: "Today." });
    expect(focal?.title).toBe("Example Plan ends on 11 December 2026");
  });

  it("P9 picks the nearest of two renewals and keeps holding order on a tie", () => {
    const far = holding({ holdingId: "far", facts: [dateFact("renewal_date", daysFrom(40))] });
    const near = holding({ holdingId: "near", facts: [dateFact("renewal_date", daysFrom(10))] });
    expect(pickFocal(profile(far, near), null, TODAY)).toMatchObject({ kind: "renewal", holdingId: "near", line: "In 10 days." });
    const tieA = holding({ holdingId: "a", facts: [dateFact("renewal_date", daysFrom(1))] });
    const tieB = holding({ holdingId: "b", facts: [dateFact("renewal_date", daysFrom(1))] });
    expect(pickFocal(profile(tieA, tieB), null, TODAY)).toMatchObject({ holdingId: "a", line: "Tomorrow." });
  });

  it("P10 names a member who is on no policy", () => {
    const p = profile(holding({ people: [person("a")] }));
    const focal = pickFocal(p, [member("a", "Asha", true), member("b", "Meera")], TODAY);
    expect(focal).toMatchObject({ kind: "uncovered", memberId: "b", title: "Meera isn’t on any policy yet", href: "/covers/add" });
  });

  it("P11 matches by member id only, never by name", () => {
    const p = profile(holding({ people: [person("a", "Meera")] }));
    const focal = pickFocal(p, [member("a", "Asha"), member("z", "Meera")], TODAY);
    expect(focal).toMatchObject({ kind: "uncovered", memberId: "z" });
  });

  it("P12 treats people without a member id as not covering anyone", () => {
    const focal = pickFocal(profile(holding({ people: [person(null, "Asha")] })), [member("a", "Asha", true)], TODAY);
    expect(focal).toMatchObject({ kind: "uncovered", title: "You aren’t on any policy yet", line: "Add your policy if you have one." });
  });

  it("P13 falls back to Ask when members failed to load", () => {
    expect(pickFocal(profile(holding()), null, TODAY)?.kind).toBe("ask");
  });

  it("P14 falls back to Ask when the profile failed to load", () => {
    expect(pickFocal(null, [member("a", "Asha")], TODAY)?.kind).toBe("ask");
    expect(pickFocal(null, null, TODAY)).toMatchObject({ kind: "ask", action: "Ask now" });
  });

  it("P15 returns null for a profile with no holdings", () => {
    expect(pickFocal(profile(), [member("a", "Asha")], TODAY)).toBeNull();
  });

  it("P16 puts setup before a conflict", () => {
    const conflict = holding({ holdingId: "c", facts: [{ factKey: "end_date", status: "conflicting", value: null }] });
    const setup = holding({ holdingId: "s", setupStep: "confirm_policy" });
    expect(pickFocal(profile(conflict, setup), null, TODAY)?.kind).toBe("setup");
  });

  it("P17 uses a renewal only for the three trusted statuses", () => {
    const trusted = new Set(["extracted_unverified", "reviewed_reference", "user_confirmed"]);
    for (const status of RESOLVED_STATUSES) {
      const focal = pickFocal(profile(holding({ facts: [dateFact("renewal_date", daysFrom(10), status)] })), null, TODAY);
      // "conflicting" on the renewal fact is picked up earlier as a conflict, so only "renewal" is asserted for trusted ones.
      if (trusted.has(status)) expect(focal?.kind).toBe("renewal");
      else expect(focal?.kind).not.toBe("renewal");
    }
  });
});
