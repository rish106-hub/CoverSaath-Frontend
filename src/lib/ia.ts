/** Information architecture (BUILD-SPEC section 4). Single source for nav, headers and placeholders. */

import type { IconName } from "@/components/ui/Icon";

export type GroupId = "cover" | "family" | "money" | "help";

export type Group = {
  id: GroupId;
  label: string;
  color: string;
  home: string;
  /** Breadcrumb target for real accounts, when `home` is a demo-only page. */
  realHome?: string;
};

/** Who is looking at the nav. "real" = a confirmed backend (beta) account; "demo" = a confirmed mock demo session; "pending" = session not known yet. */
export type NavAudience = "demo" | "real" | "pending";

export const GROUPS: readonly Group[] = [
  { id: "cover", label: "My cover", color: "var(--g-cover)", home: "/home" },
  { id: "family", label: "My family", color: "var(--g-family)", home: "/family" },
  { id: "money", label: "My money", color: "var(--g-money)", home: "/money" },
  { id: "help", label: "Help", color: "var(--g-help)", home: "/desk", realHome: "/emergency" },
] as const;

export type PageDef = {
  /** Route pattern (dynamic segments in brackets). */
  route: string;
  /** Link target (concrete). */
  href: string;
  /** Tab label. */
  tab: string;
  group: GroupId | null;
  title: string;
  kicker?: string;
  /** Section headings from the board; content comes from W1-W5. */
  sections: { heading: string; description?: string }[];
  /** Real accounts have no live view for this page yet (it opens "cannot use it yet"), so nav hides it for them. */
  demoOnly?: boolean;
  /** Link target for real accounts when it differs from `href`. */
  realHref?: string;
};

export const PAGES: readonly PageDef[] = [
  {
    route: "/home", href: "/home", tab: "Overview", group: "cover",
    title: "Good evening, Meera.", kicker: "Sunday, 1 November",
    sections: [
      { heading: "Your cover at a glance" },
      { heading: "Needs your attention" },
      { heading: "Your year" },
      { heading: "Your policies by type" },
      { heading: "Cover per person" },
      { heading: "Claims" },
      { heading: "Money desk" },
      { heading: "We're handling" },
      { heading: "Stress test" },
      { heading: "Advisor partner" },
      { heading: "Picked for your policies" },
    ],
  },
  {
    route: "/policies", href: "/policies", tab: "My policies", group: "cover",
    title: "My policies", kicker: "Answers for your family",
    sections: [{ heading: "Your policies" }],
  },
  {
    route: "/covers/add", href: "/covers/add", tab: "Add a policy", group: "cover",
    title: "Add a policy",
    sections: [{ heading: "Policy schedule" }, { heading: "Policy terms and conditions" }, { heading: "Which plan is this?" }],
  },
  {
    route: "/covers/declarations", href: "/covers/declarations", tab: "Declarations and money", group: "cover",
    title: "Declarations and money",
    sections: [{ heading: "What you told the insurer" }, { heading: "Premium you paid" }],
  },
  {
    route: "/covers/review", href: "/covers/review", tab: "What we found", group: "cover",
    title: "What we found in your policy",
    sections: [{ heading: "Needs your decision" }, { heading: "Limits" }, { heading: "Waiting" }, { heading: "Exclusions" }, { heading: "Cashless" }, { heading: "Money" }],
  },
  {
    route: "/covers/setup", href: "/covers/setup", tab: "Finish policy setup", group: "cover",
    title: "Finish setting up your policy",
    sections: [{ heading: "Confirm your plan" }, { heading: "Add policy wording" }],
  },
  {
    route: "/chat", href: "/chat", tab: "Ask about your cover", group: "cover",
    title: "Ask about your cover",
    sections: [{ heading: "Conversation" }],
  },
  {
    route: "/hospitals", href: "/hospitals", tab: "Network hospitals", group: "cover",
    title: "Network hospitals",
    sections: [{ heading: "Search by pincode" }],
  },
  {
    route: "/policies/[id]", href: "/policies/northstar-floater", tab: "My policies", group: "cover",
    title: "Your policy, read clause by clause", kicker: "Answers for you",
    sections: [{ heading: "Answers from your policy" }, { heading: "Where the documents disagree" }],
  },
  {
    route: "/stress-test", href: "/stress-test", tab: "Stress test", group: "cover",
    title: "If Mother needed this, who pays?", kicker: "Stress test",
    sections: [
      { heading: "The bill, step by step" },
      { heading: "Same treatment, whole family" },
      { heading: "Section by section" },
    ],
  },
  {
    route: "/compare", href: "/compare", tab: "Compare plans", group: "cover",
    title: "Which plan fits your family, not the brochure.", kicker: "Compare plans",
    sections: [
      { heading: "What matters to you" },
      { heading: "Fit for Meera's family" },
      { heading: "Section by section" },
      { heading: "Same bill, four plans" },
    ],
  },
  {
    route: "/review", href: "/review", tab: "Things to check", group: "cover",
    demoOnly: true,
    title: "3 things need you. Knowvia handled the rest.", kicker: "Your review · 1 Nov 2026",
    sections: [{ heading: "Recommended · check and edit" }, { heading: "New this round · have a look" }],
  },
  {
    route: "/family", href: "/family", tab: "People and invites", group: "family",
    title: "Meera's household", kicker: "My family",
    sections: [
      { heading: "People" },
      { heading: "Family on Knowvia" },
      { heading: "Policy by person" },
      { heading: "Gaps" },
      { heading: "Dates the documents give" },
      { heading: "Who sees what" },
    ],
  },
  {
    route: "/cards", href: "/cards", tab: "Cards and wallet", group: "family",
    demoOnly: true,
    title: "E-card, in your wallet", kicker: "Show this at any hospital desk.",
    sections: [{ heading: "Add to your wallet" }, { heading: "On the back of the pass" }],
  },
  {
    route: "/family/memory", href: "/family/memory", tab: "Cover memory", group: "family",
    title: "Cover memory", kicker: "Family",
    sections: [{ heading: "Facts your household confirmed" }],
  },
  {
    route: "/money", href: "/money", tab: "Money desk", group: "money",
    title: "Premiums and bills",
    sections: [
      { heading: "Found in your inbox" },
      { heading: "Coming up" },
      { heading: "Your year, month by month" },
      { heading: "Money on its way back" },
      { heading: "What Knowvia did this week" },
      { heading: "Premium and cover, years ahead" },
    ],
  },
  {
    route: "/tools", href: "/tools", tab: "Calculators and top-ups", group: "money",
    title: "Calculators",
    sections: [
      { heading: "Section 80D" },
      { heading: "Room rent" },
      { heading: "Exit-papers checklist" },
      { heading: "Top-up finder" },
      { heading: "Registered advisors" },
      { heading: "What these tools saved families like yours" },
    ],
  },
  {
    route: "/desk", href: "/desk", tab: "Claims and insurer talks", group: "help",
    demoOnly: true,
    title: "Claims help is coming soon.", kicker: "Claims and insurer talks",
    sections: [
      { heading: "Your cases" },
      { heading: "If they say no, here is where we go next" },
      { heading: "Knowvia right now" },
    ],
  },
  {
    route: "/emergency", href: "/emergency", tab: "Emergency", group: "help",
    title: "Emergency", kicker: "Stay calm. Knowvia has the papers ready.",
    sections: [
      { heading: "Cashless e-card" },
      { heading: "Best hospital now" },
      { heading: "Blood near you" },
    ],
  },
  {
    route: "/assistant", href: "/assistant", tab: "Ask Knowvia", group: "help",
    demoOnly: true,
    title: "Ask Knowvia", kicker: "Plain-language helper",
    sections: [{ heading: "How Knowvia understands you" }, { heading: "Try saying" }],
  },
  {
    route: "/shortcuts", href: "/shortcuts", tab: "Shortcuts", group: null,
    demoOnly: true,
    title: "One input, start to finish", kicker: "Pick how you move. Never switch.",
    sections: [{ heading: "Keyboard" }, { heading: "Mouse" }, { heading: "Voice" }],
  },
  {
    route: "/settings", href: "/settings", tab: "Settings", group: null,
    title: "Settings", kicker: "Your account",
    sections: [{ heading: "Connected sources" }, { heading: "Account" }],
  },
  {
    route: "/settings/data", href: "/settings/data", tab: "Your data", group: null,
    title: "Your data", kicker: "Download, permissions, delete",
    sections: [{ heading: "Download your data" }, { heading: "Permissions" }, { heading: "Delete" }, { heading: "Questions" }],
  },
  {
    route: "/profile", href: "/profile", tab: "Profile", group: null,
    title: "Your profile", kicker: "Your details",
    sections: [
      { heading: "You" },
      { heading: "Registered address (optional)" },
      { heading: "Location" },
      { heading: "Connected sources" },
      { heading: "Your account" },
    ],
  },
] as const;

export const PUBLIC_ROUTES = ["/", "/signin", "/welcome", "/status"] as const;
export const ONBOARDING_ROUTES = ["/welcome", "/welcome/add", "/welcome/reading", "/welcome/people", "/welcome/ready"] as const;

export const groupById = (id: GroupId): Group => GROUPS.find((g) => g.id === id) as Group;

/** Tabs of a group. Real accounts never see pages that would open "cannot use it yet". */
export function pagesIn(group: GroupId, audience: NavAudience = "demo"): PageDef[] {
  return PAGES.filter((p) => p.group === group && !p.route.includes("[") && !(audience !== "demo" && p.demoOnly));
}

/** Where a nav link goes for this audience (Emergency leads real accounts to network hospitals). */
export function navHref(page: PageDef, audience: NavAudience = "demo"): string {
  return audience === "real" && page.realHref ? page.realHref : page.href;
}

export function groupHome(group: Group, audience: NavAudience = "demo"): string {
  return audience === "real" && group.realHome ? group.realHome : group.home;
}

/** Fallback routes when a real account triggers a demo-only page via keyboard shortcut or voice/text navigation. */
export const REAL_ROUTE_FALLBACK: Record<string, string> = {
  "/desk": "/emergency",
  "/cards": "/policies",
  "/assistant": "/chat",
  "/shortcuts": "/settings",
};

export function realRouteFor(href: string, realAccount: boolean): string {
  return realAccount ? (REAL_ROUTE_FALLBACK[href] ?? href) : href;
}

/** Resolve a pathname to its page definition (dynamic routes included). */
export function pageFor(pathname: string): PageDef | undefined {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const exact = PAGES.find((p) => p.route === clean);
  if (exact) return exact;
  if (clean.startsWith("/policies/")) return PAGES.find((p) => p.route === "/policies/[id]");
  return undefined;
}

/** The tab that should be marked current for a pathname. */
export function activeTab(pathname: string): string | undefined {
  return pageFor(pathname)?.tab;
}

/** Accent context for colour-coded buttons: the page's group, or "none" (neutral ink) for profile, settings, shortcuts and public pages. */
export function groupOf(pathname: string): GroupId | "none" {
  return pageFor(pathname)?.group ?? "none";
}

/** The six spaces of the app rail (and the bottom bar under 1024px). Added next to GROUPS and PAGES, which stay as they are for voice navigation, return paths and page context. Every route belongs to exactly one space. */
export type RailId = "today" | "covers" | "family" | "money" | "help" | "you";
export type RailArea = "cover" | "family" | "money" | "help" | "rating";
export type RailPlace = { id: RailId; label: string; href: string; icon: IconName; area: RailArea; tabs: { route: string; label: string }[] };
export const RAIL: readonly RailPlace[] = [
  { id: "today", label: "Today", href: "/home", icon: "home", area: "cover", tabs: [] },
  { id: "covers", label: "Policies", href: "/policies", icon: "shield", area: "cover", tabs: [
    { route: "/policies", label: "All policies" }, { route: "/covers/declarations", label: "Health details" } ] },
  { id: "family", label: "Family", href: "/family", icon: "family", area: "family", tabs: [
    { route: "/family", label: "People" }, { route: "/family/memory", label: "Cover memory" } ] },
  { id: "money", label: "Money", href: "/money", icon: "rupee", area: "money", tabs: [
    { route: "/money", label: "Premiums" }, { route: "/tools", label: "Calculators" }, { route: "/stress-test", label: "Stress test" }, { route: "/compare", label: "Compare" } ] },
  { id: "help", label: "Help", href: "/hospitals", icon: "hospital", area: "help", tabs: [
    { route: "/hospitals", label: "Hospitals" }, { route: "/emergency", label: "Emergency" } ] },
  { id: "you", label: "You", href: "/profile", icon: "user", area: "rating", tabs: [
    { route: "/profile", label: "Profile" }, { route: "/settings", label: "Settings" }, { route: "/settings/data", label: "Your data" } ] },
];

/** The rail space a pathname belongs to, or undefined for pages outside the rail (public pages, unknown paths). */
export function railFor(pathname: string): RailPlace | undefined {
  const clean = pathname.replace(/\/+$/, "");
  if (!clean) return undefined;
  const direct = RAIL.find((p) => p.href === clean || p.tabs.some((t) => t.route === clean));
  if (direct) return direct;
  // /covers/declarations is a Covers tab (matched above); every other add-a-policy, setup or policy detail path belongs to Covers too.
  if (clean.startsWith("/policies/") || clean.startsWith("/covers/")) return RAIL.find((p) => p.id === "covers");
  // Demo-era pages that real accounts can still reach by link or return path belong to a space too, so the rail always marks where the person is.
  // Only the space is mapped: these routes get no sub-tab entries.
  const SPACE_FOR_EXTRA_ROUTE: Record<string, RailId> = { "/review": "covers", "/cards": "family", "/desk": "help", "/shortcuts": "help", "/chat": "covers" };
  const extra = SPACE_FOR_EXTRA_ROUTE[clean];
  return extra ? RAIL.find((p) => p.id === extra) : undefined;
}
