// Picks the one most useful thing to show a family on Today, from their live cover profile and members.
// Pure on purpose (no React, no fetch): the order of the five rules is the product decision, and a pure function is testable row by row.
import type { CoverProfile, CoverProfileHolding } from "@/adapters/setup-contract";
import type { MemberRecord } from "@/adapters/scenarios";
import { labelOf } from "@/lib/fact-labels";

type FocalBase = { title: string; line: string; href: string; action: string };
export type Focal =
  | ({ kind: "setup"; holdingId: string } & FocalBase)
  | ({ kind: "conflict"; holdingId: string } & FocalBase)
  | ({ kind: "renewal"; holdingId: string; page: number | null } & FocalBase)
  | ({ kind: "uncovered"; memberId: string } & FocalBase)
  | ({ kind: "ask" } & FocalBase);

const RENEWAL_WINDOW_DAYS = 60;
const MS_PER_DAY = 86_400_000;
// "unknown" and "conflicting" dates are never shown as a deadline: a wrong renewal date is worse than none.
const TRUSTED_DATE_STATUSES = new Set<string>(["extracted_unverified", "reviewed_reference", "user_confirmed"]);

const SETUP_LINES: Record<string, string> = {
  confirm_policy: "Confirm which plan this is.",
  confirm_people: "Confirm who is on this policy.",
  declared_conditions: "Tell us about health conditions, so we can check waits.",
  other_conditions: "Tell us about health conditions, so we can check waits.",
};

const nameOf = (holding: CoverProfileHolding) => holding.productName ?? holding.insurerName ?? "your policy";

function trustedDate(holding: CoverProfileHolding, factKey: "renewal_date" | "end_date") {
  const fact = holding.facts.find((f) => f.factKey === factKey);
  if (!fact || !TRUSTED_DATE_STATUSES.has(fact.status)) return null;
  const value = fact.value;
  if (!value || typeof value !== "object" || !("iso" in value)) return null;
  return { iso: value.iso, page: fact.page ?? null };
}

function dayLine(days: number): string {
  if (days === 0) return "Today.";
  if (days === 1) return "Tomorrow.";
  return `In ${days} days.`;
}

function pickRenewal(holdings: CoverProfileHolding[], today: string): Focal | null {
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  let best: { days: number; focal: Focal } | null = null;
  for (const holding of holdings) {
    // Per holding the renewal date wins; the end date is only a fallback when no usable renewal date exists.
    const renewal = trustedDate(holding, "renewal_date");
    const picked = renewal ?? trustedDate(holding, "end_date");
    if (!picked) continue;
    const days = Math.round((Date.parse(`${picked.iso}T00:00:00Z`) - todayMs) / MS_PER_DAY);
    if (Number.isNaN(days) || days < 0 || days > RENEWAL_WINDOW_DAYS) continue;
    // Strict "<" keeps the earlier holding on a tie.
    if (best && days >= best.days) continue;
    const date = new Date(`${picked.iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    best = {
      days,
      focal: {
        kind: "renewal",
        holdingId: holding.holdingId,
        title: `${nameOf(holding)} ${renewal ? "renews" : "ends"} on ${date}`,
        line: dayLine(days),
        href: `/policies/${encodeURIComponent(holding.holdingId)}`,
        action: "Open policy",
        page: picked.page,
      },
    };
  }
  return best?.focal ?? null;
}

/** Order: setup, conflicting fact, renewal or end within 60 days, member on no policy, Ask. `today` is a local YYYY-MM-DD. */
export function pickFocal(profile: CoverProfile | null, members: MemberRecord[] | null, today: string): Focal | null {
  if (profile && profile.holdings.length === 0) return null;
  // No profile (load failed, or not the owner): members alone cannot say who is uncovered, so go straight to Ask.
  const holdings = profile?.holdings ?? [];

  const unfinished = holdings.find((h) => h.setupStep !== "ready");
  if (unfinished) {
    return {
      kind: "setup",
      holdingId: unfinished.holdingId,
      title: `Finish setting up ${nameOf(unfinished)}`,
      line: SETUP_LINES[unfinished.setupStep],
      href: `/covers/setup?holding=${encodeURIComponent(unfinished.holdingId)}`,
      action: "Continue setup",
    };
  }

  for (const holding of holdings) {
    const conflicting = holding.facts.find((f) => f.status === "conflicting");
    if (!conflicting) continue;
    return {
      kind: "conflict",
      holdingId: holding.holdingId,
      title: `Check a detail on ${nameOf(holding)}`,
      line: `${labelOf(conflicting.factKey)} reads differently in your documents.`,
      href: `/covers/review?holding=${encodeURIComponent(holding.holdingId)}`,
      action: "Check it",
    };
  }

  const renewal = pickRenewal(holdings, today);
  if (renewal) return renewal;

  if (profile && members) {
    // Match by member id only: two people can share a name, and a name on a policy is not a confirmed member.
    const coveredIds = new Set<string>();
    for (const holding of holdings) for (const person of holding.people) if (person.memberId) coveredIds.add(person.memberId);
    const uncovered = members.find((m) => !coveredIds.has(m.id));
    if (uncovered) {
      return {
        kind: "uncovered",
        memberId: uncovered.id,
        title: uncovered.isYou ? "You aren’t on any policy yet" : `${uncovered.name} isn’t on any policy yet`,
        line: uncovered.isYou ? "Add your policy if you have one." : "Add their policy if they have one.",
        href: "/covers/add",
        action: "Add a policy",
      };
    }
  }

  return {
    kind: "ask",
    title: "Ask about your cover",
    line: "Questions answered from your policy",
    href: `/chat?q=${encodeURIComponent("What are my waiting periods?")}`,
    action: "Ask now",
  };
}
