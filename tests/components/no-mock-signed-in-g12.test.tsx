// @vitest-environment jsdom
// G12 runtime guard (#151): every signed-in screen that can render src/data/mock content must show none of it to a real account.
// Why it exists: the #151 audit proved the gating (DemoGate and the per-session adapter switch) by reading code only. This renders
// each hosting view with the real adapter set, a real (backend) session and the demo off, and fails if a mock marker appears.
// Markers are read from the mock modules themselves, never typed here, so new mock data is covered automatically.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";

// The real per-session adapter set (what production builds), not the all-mock set NODE_ENV=test selects.
vi.mock("@/adapters", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/adapters")>();
  return { ...original, adapters: original.buildAdapters() };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/home",
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
vi.mock("@/components/logos/server", () => ({ OfficialLogo: () => null, insurerLogoFiles: () => ({}) }));

import { buildAdapters } from "@/adapters";
import { resetSessionMode, setSessionMode } from "@/adapters/session-mode";
import { invalidateMe } from "@/components/shell/useMe";
import * as mockIndex from "@/data/mock";
import * as mockHome from "@/data/mock/home";
import * as mockReview from "@/data/mock/review";
import * as mockPolicy from "@/data/mock/policy";
import * as mockFamily from "@/data/mock/family";
import * as mockHelpPages from "@/data/mock/help-pages";
import { household, policies } from "@/data/mock";
import * as calculators from "@/lib/calculators";
import { AgentProvider } from "@/components/agent";
import { ThemeProvider } from "@/components/theme";

import CardsRoute from "@/app/(app)/cards/page";
import CompareRoute from "@/app/(app)/compare/page";
import DeskRoute from "@/app/(app)/desk/page";
import EmergencyRoute from "@/app/(app)/emergency/page";
import FamilyRoute from "@/app/(app)/family/page";
import HomeRoute from "@/app/(app)/home/page";
import MoneyRoute from "@/app/(app)/money/page";
import PoliciesRoute from "@/app/(app)/policies/page";
import PolicyDetailRoute from "@/app/(app)/policies/[id]/page";
import ReviewRoute from "@/app/(app)/review/page";
import ShortcutsRoute from "@/app/(app)/shortcuts/page";
import StressRoute from "@/app/(app)/stress-test/page";
import ToolsRoute from "@/app/(app)/tools/page";
import WelcomeRoute from "@/app/welcome/[step]/page";
import { WELCOME_STEPS } from "@/components/access/steps";

// ---- Markers: derived from the mock data ------------------------------------------------------------------------------------

const MIN_MARKER_LENGTH = 4; // shorter strings ("Rs 5L" aside) collide with ordinary UI words

function collectStrings(value: unknown, out: Set<string>, seen = new Set<unknown>()): void {
  if (typeof value === "string") out.add(value);
  else if (value && typeof value === "object" && !seen.has(value)) {
    seen.add(value);
    for (const v of Object.values(value)) collectStrings(v, out, seen);
  }
}

const allMockStrings = new Set<string>();
for (const mod of [mockIndex, mockHome, mockReview, mockPolicy, mockFamily, mockHelpPages]) collectStrings(mod, allMockStrings);

// Relation words are ordinary UI vocabulary (an add-member menu lists them); a person name equal to one is not a marker.
const relationWords = new Set<string>();
for (const m of household.members) relationWords.add(m.relation.toLowerCase());
for (const r of mockFamily.memberRelations as unknown as string[]) if (typeof r === "string") relationWords.add(r.toLowerCase());
for (const r of mockFamily.addMemberRelations as unknown as string[]) if (typeof r === "string") relationWords.add(r.toLowerCase());

const personNames = household.members.map((m) => m.name).filter((n) => !relationWords.has(n.toLowerCase()));
const policyNames = policies.flatMap((p) => [p.name, p.insurer, p.insurer.split(" ")[0] as string]);
// Section 80D caps are statutory figures the real calculators show on /tools too ("Rs 50,000" for senior parents); they are not mock content.
const statutoryRupees = new Set(
  Object.entries(calculators).filter(([k, v]) => k.endsWith("_RS") && typeof v === "number").map(([, v]) => `Rs ${(v as number).toLocaleString("en-IN")}`),
);
const rupeeStrings = [...allMockStrings].flatMap((s) => s.match(/(?:Rs|₹)\s?\d[\d,.]*\s?[LCK]?\b/g) ?? []).filter((r) => !statutoryRupees.has(r));

const MARKERS = [...new Set([household.displayName, ...personNames, ...policyNames, ...rupeeStrings])].filter((m) => m.length >= MIN_MARKER_LENGTH);

const hits = (text: string) => MARKERS.filter((m) => text.includes(m));

// ---- Real session, empty valid backend shapes ---------------------------------------------------------------------------------

const ME = { householdId: "hh-real", householdName: "Test household", owner: { id: "owner-1", displayName: "Test Owner" }, source: "backend" };
const EMPTY_BY_PATH: [RegExp, unknown][] = [
  [/\/api\/app\/me$/, ME],
  [/\/api\/app\/covers\/holdings$/, { holdings: [], creationIssues: [] }],
  [/\/api\/app\/members/, { members: [] }],
  [/\/api\/app\/covers\/premiums/, { premiums: [] }],
  [/\/api\/app\/covers\/premium-dues/, { dues: [] }],
  [/\/api\/app\/covers\/declarations/, { declarations: [] }],
  [/\/api\/app\/scenarios/, { scenario: null }],
];

function stubBackend(source: "backend" | "mock") {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/api/app/me")) return Response.json({ ...ME, source });
    const known = EMPTY_BY_PATH.find(([re]) => re.test(url));
    return known ? Response.json(known[1]) : Response.json({ code: "NOT_FOUND" }, { status: 404 });
  }));
}

// AppShell supplies these two providers on every signed-in route.
const Shell = ({ children }: { children: ReactElement }) => <ThemeProvider><AgentProvider>{children}</AgentProvider></ThemeProvider>;

async function settle() {
  // Let the person lookup, the DemoGate decision and each real view's own fetches finish.
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

beforeEach(() => {
  resetSessionMode();
  setSessionMode("real");
  invalidateMe();
  stubBackend("backend");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetSessionMode();
});

type Row = { component: string; route: string; page: () => ReactElement | Promise<ReactElement> };

// Class-A imports (the 18 in the #151 audit) are hosted by these routes: the page composition is rendered exactly as the route builds it.
const ROWS: Row[] = [
  { component: "CardsPage, WalletSheet, PassCard", route: "/cards", page: () => <CardsRoute /> },
  { component: "Compare", route: "/compare", page: () => <CompareRoute /> },
  { component: "DeskView", route: "/desk", page: () => <DeskRoute /> },
  { component: "EmergencyView", route: "/emergency", page: () => <EmergencyRoute /> },
  { component: "FamilyView, family slots, AddMemberSheet, EditMemberSheet", route: "/family", page: () => <FamilyRoute /> },
  { component: "HomeView, cover slots, CountUp", route: "/home", page: () => <HomeRoute /> },
  { component: "MoneyDesk, InflationPlanner", route: "/money", page: () => <MoneyRoute /> },
  { component: "PolicyList", route: "/policies", page: () => <PoliciesRoute /> },
  { component: "PolicyReader", route: "/policies/[id]", page: () => PolicyDetailRoute({ params: Promise.resolve({ id: mockPolicy.READING_POLICY_ID }) }) },
  { component: "ReviewView", route: "/review", page: () => <ReviewRoute /> },
  { component: "ShortcutsView", route: "/shortcuts", page: () => <ShortcutsRoute /> },
  { component: "StressTest", route: "/stress-test", page: () => <StressRoute /> },
  { component: "ToolsPage", route: "/tools", page: () => <ToolsRoute /> },
  ...WELCOME_STEPS.map((s) => ({ component: `OnboardingFlow (${s.slug})`, route: `/welcome/${s.slug}`, page: () => WelcomeRoute({ params: Promise.resolve({ step: s.slug }) }) })),
];

describe("G12: signed-in views show no mock data with the demo off", () => {
  it("derives markers from the mock modules", () => {
    expect(MARKERS.length).toBeGreaterThan(10);
    expect(MARKERS).toEqual(expect.arrayContaining([household.displayName, policies[0]!.insurer]));
    expect(MARKERS.some((m) => /^(Rs|₹)/.test(m))).toBe(true);
  });

  it.each(ROWS)("$route renders no marker ($component)", async ({ page }) => {
    const { container } = render(<Shell>{await page()}</Shell>);
    await settle();
    // The gate must have asked who is signed in; otherwise "no markers" could just mean it never decided.
    const asked = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([u]) => String(u).endsWith("/api/app/me"));
    expect(asked).toBe(true);
    expect(hits(container.textContent ?? "")).toEqual([]);
  });

  // The 3 adapter-switch imports (adapters/mock/index.ts x2, agent/responder.ts): the real set must never return mock rows.
  it("the real adapter set returns no mock rows to a real session", async () => {
    const real = buildAdapters();
    const answers = await Promise.allSettled([
      real.household.household(),
      real.document.list(),
      real.policy.list(),
      real.policy.get(policies[0]!.id),
      real.reading.findings(policies[0]!.id),
      real.email.scan(),
      real.desk.cases(),
      real.desk.board(),
      real.hospital.nearby(),
      real.blood.stock(),
      real.learn.posts(),
      real.assistant.ask("What is my room rent limit?", "/home"),
      real.wallet.pass("apple"),
    ]);
    const text = JSON.stringify(answers.map((a) => (a.status === "fulfilled" ? a.value : String(a.reason))));
    expect(text.length).toBeGreaterThan(20);
    expect(hits(text)).toEqual([]);
  });

  // Must-fire twin: proves the markers detect mock content when the demo session is on.
  it("twin: the demo session on /home renders at least one marker", async () => {
    setSessionMode("demo");
    stubBackend("mock");
    const { container } = render(<Shell><HomeRoute /></Shell>);
    await settle();
    expect(hits(container.textContent ?? "").length).toBeGreaterThan(0);
  });
});
