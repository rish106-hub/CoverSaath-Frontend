import { PAGES, RAIL } from "@/lib/ia";

/** Voice navigation: "open family", "go to my money", "show compare". Deterministic, no network. */
export type NavTarget = { route: string; href: string; label: string };

/** Extra spoken names per page. The tab label and route slug are always included. Append-only. */
const EXTRA: Record<string, { label?: string; say: string[] }> = {
  "/home": { say: ["home", "overview", "dashboard", "main page", "my cover", "cover", "today"] },
  "/policies": { say: ["policies", "my policies", "policy", "my policy", "insurance", "all policies"] },
  "/stress-test": { say: ["stress test", "stress", "test my cover", "what if"] },
  "/compare": { say: ["compare", "compare plans", "plans", "comparison"] },
  "/review": { say: ["review", "things to check", "to check", "decisions"] },
  "/covers/declarations": { say: ["health details", "declarations", "declarations and money"] },
  "/covers/setup": { say: ["finish policy setup", "policy setup", "setup"] },
  "/family": { label: "My family", say: ["family", "my family", "people", "people and invites", "members", "invites"] },
  "/family/memory": { say: ["cover memory", "memory", "family memory"] },
  "/cards": { say: ["cards", "wallet", "cards and wallet", "e cards", "ecards", "e-cards"] },
  "/money": { label: "Money desk", say: ["money", "my money", "money desk", "receipts", "renewals", "premiums"] },
  "/tools": { say: ["tools", "calculators", "top ups", "topups", "top-ups", "calculators and top ups", "advisors"] },
  "/hospitals": { say: ["hospitals", "network hospitals", "hospital", "cashless hospitals"] },
  "/desk": { say: ["desk", "claims", "cases", "open cases", "claims desk", "help", "claims and insurer talks"] },
  "/emergency": { say: ["emergency", "emergency page"] },
  "/assistant": { say: ["assistant", "ask knowvia", "ask"] },
  "/shortcuts": { say: ["shortcuts", "keyboard shortcuts"] },
  "/settings": { say: ["settings", "preferences"] },
  "/settings/data": { say: ["your data", "my data", "privacy"] },
  "/profile": { say: ["profile", "my profile", "account", "you"] },
};

const squash = (t: string) => t.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 -]+/g, " ").replace(/-/g, " ").replace(/\s+/g, " ").trim();

function build(): Map<string, NavTarget> {
  const map = new Map<string, NavTarget>();
  for (const p of PAGES) {
    if (p.route.includes("[")) continue;
    const extra = EXTRA[p.route];
    const target: NavTarget = { route: p.route, href: p.href, label: extra?.label ?? p.tab };
    const names = [p.tab, p.route.slice(1), ...(extra?.say ?? [])];
    for (const n of names) { const k = squash(n); if (k && !map.has(k)) map.set(k, target); }
  }
  for (const place of RAIL) {
    const placePage = PAGES.find((p) => p.route === place.href);
    const placeTarget: NavTarget = {
      route: place.href,
      href: place.href,
      label: EXTRA[place.href]?.label ?? placePage?.tab ?? place.label,
    };
    const pk = squash(place.label);
    if (pk && !map.has(pk)) map.set(pk, placeTarget);
    for (const tab of place.tabs) {
      const tabPage = PAGES.find((p) => p.route === tab.route);
      const tabTarget: NavTarget = {
        route: tab.route,
        href: tab.route,
        label: EXTRA[tab.route]?.label ?? tabPage?.tab ?? tab.label,
      };
      const tk = squash(tab.label);
      if (tk && !map.has(tk)) map.set(tk, tabTarget);
    }
  }
  return map;
}
const ALIASES = build();

const VERB = /^(?:please |can you |could you )?(?:open|go to|goto|go|take me to|take me|show me|show|navigate to|switch to|visit|bring up|chalo|dikhao)\s+(.+)$/;
const FILLER = /^(?:(?:to|my|the|me|our|a)\s+)+/;
const TAIL = /\s+(?:page|tab|screen|please)$/;

/** The page a navigation command names, or undefined when the text is not a plain "open X" command. */
export function resolveNavigation(text: string): NavTarget | undefined {
  const t = squash(text);
  const m = VERB.exec(t);
  const rest = m?.[1] ?? t.replace(/\s+(?:chalo|dikhao)$/, "");
  if (!m && rest === t) return undefined;
  const name = rest.replace(FILLER, "").replace(TAIL, "").trim();
  return ALIASES.get(name) ?? ALIASES.get(rest);
}

/** Every phrase that maps to a page, for tests and suggestions. */
export function navAliases(): ReadonlyMap<string, NavTarget> { return ALIASES; }
