/*
 * Design-system ratchet for the signed-in app (ARCH-DS section 4).
 * Why it exists: the app's module CSS carries 76 off-scale font sizes, 10 off-scale weights, 124 bordered cards and 87 off-grid
 * radii. The guard holds the new scale (sizes 12/14/16/20/24/32, weights 400/500/600, radii 6/8, flat cards) so later work cannot drift.
 * Files that still break a rule are listed in tests/styles/ds-pending/<task>.json, one file per design-system task, so parallel
 * builders never edit a shared list. Test A fails on a new violation; test B fails on a stale pending entry, so each builder
 * deletes the entries it fixes. LATER.json holds demo-only screens that a later sweep owns.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

type RuleId = "ds-size" | "ds-weight" | "ds-card-border" | "ds-radius";

const ROOT = process.cwd();
const norm = (p: string) => p.split("\\").join("/");

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(norm(relative(ROOT, full)));
  }
  return out;
}

// Public, frozen and shared-with-public modules keep their own look (they render outside data-surface="app").
const EXCLUDED = [
  /^src\/components\/(public|frontdoor|access|onboarding)\//,
  /^src\/components\/theme\/ThemeToggle\.module\.css$/,
  /^src\/components\/sw\/sw\.module\.css$/,
  /^src\/components\/type\/type\.module\.css$/,
  /^src\/components\/shell\/(EmptyState|ErrorPanel)\.module\.css$/,
  /^src\/components\/brand\/BrandMark\.module\.css$/,
  /^src\/components\/logos\/logos\.module\.css$/,
];

function scannedFiles(): string[] {
  return [...walk(join(ROOT, "src/components")), ...walk(join(ROOT, "src/app/(app)"))]
    .filter((f) => f.endsWith(".module.css"))
    .filter((f) => !EXCLUDED.some((re) => re.test(f)));
}

const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

const SIZES = new Set([12, 14, 16, 20, 24, 32]);
const WEIGHTS = new Set([400, 500, 600]);
const RADII = new Set([0, 6, 8, 999]);
const NOT_A_CARD = /(input|select|textarea|field|search|option|choice|radio|check)/i;

export function violations(raw: string): RuleId[] {
  const source = stripComments(raw);
  const hit = new Set<RuleId>();

  for (const m of source.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) if (!SIZES.has(Number(m[1]))) hit.add("ds-size");
  for (const m of source.matchAll(/(?<![\w-])font\s*:\s*\d{3}\s+(\d+(?:\.\d+)?)px/g)) if (!SIZES.has(Number(m[1]))) hit.add("ds-size");

  for (const m of source.matchAll(/font-weight\s*:\s*(\d{3})\b/g)) if (!WEIGHTS.has(Number(m[1]))) hit.add("ds-weight");
  for (const m of source.matchAll(/(?<![\w-])font\s*:\s*(\d{3})\s/g)) if (!WEIGHTS.has(Number(m[1]))) hit.add("ds-weight");

  for (const m of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selector = m[1];
    const body = m[2];
    const border = /(?:^|[;\s])border\s*:\s*([^;]+)/.exec(body);
    if (border && /var\(--(line|sw-t[1-4])\)/.test(border[1]) && /border-radius/.test(body) && !NOT_A_CARD.test(selector)) {
      hit.add("ds-card-border");
    }
    for (const r of body.matchAll(/border-radius\s*:\s*([^;]+)/g)) {
      // A var() fallback is not a raw value: the token decides, so only literal px outside var() count.
      const literal = r[1].replace(/var\((?:[^()]|\([^()]*\))*\)/g, "");
      for (const px of literal.matchAll(/(?<![\w-])(\d+(?:\.\d+)?)px/g)) if (!RADII.has(Number(px[1]))) hit.add("ds-radius");
    }
  }
  return [...hit];
}

function scan(): Map<string, RuleId[]> {
  const found = new Map<string, RuleId[]>();
  for (const file of scannedFiles()) {
    const rules = violations(readFileSync(join(ROOT, file), "utf8"));
    if (rules.length) found.set(file, rules);
  }
  return found;
}

type PendingEntry = { file: string; rules: RuleId[] };
const pendingDir = join(ROOT, "tests/styles/ds-pending");
function loadPending(): { task: string; entries: PendingEntry[] }[] {
  return readdirSync(pendingDir)
    .filter((n) => /^(T-DS\d+|LATER)\.json$/.test(n))
    .map((n) => ({ task: n.replace(".json", ""), entries: JSON.parse(readFileSync(join(pendingDir, n), "utf8")) as PendingEntry[] }));
}

describe("design-system guard", () => {
  const found = scan();
  const pending = loadPending();

  // Maintenance aid: DS_GUARD_REPORT=<path> dumps the current violations so a task owner can regenerate its pending file.
  if (process.env.DS_GUARD_REPORT) {
    writeFileSync(process.env.DS_GUARD_REPORT, JSON.stringify([...found].map(([file, rules]) => ({ file, rules })), null, 2));
  }

  it("has one pending file per DS task", () => {
    expect(pending.map((p) => p.task).sort()).toEqual(["LATER", "T-DS2", "T-DS3", "T-DS4", "T-DS5"]);
  });

  it("A: every DS violation is a pending entry", () => {
    const allowed = new Map<string, Set<string>>();
    for (const { entries } of pending) for (const e of entries) allowed.set(e.file, new Set([...(allowed.get(e.file) ?? []), ...e.rules]));
    const unlisted: string[] = [];
    for (const [file, rules] of found) for (const rule of rules) if (!allowed.get(file)?.has(rule)) unlisted.push(`${file} [${rule}]`);
    expect(unlisted).toEqual([]);
  });

  it("B: every DS pending entry still breaks its rule", () => {
    const stale: string[] = [];
    for (const { task, entries } of pending) {
      for (const e of entries) {
        const current = found.get(e.file) ?? [];
        for (const rule of e.rules) if (!current.includes(rule)) stale.push(`${task}: ${e.file} [${rule}]`);
      }
    }
    expect(stale).toEqual([]);
  });

  it("owns each file in exactly one DS pending file", () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const { task, entries } of pending) {
      for (const e of entries) {
        if (seen.has(e.file)) duplicates.push(`${e.file}: ${seen.get(e.file)} and ${task}`);
        seen.set(e.file, task);
      }
    }
    expect(duplicates).toEqual([]);
  });

  it("new DS files are clean", () => {
    const fresh = ["src/components/theme/ThemeControl.module.css", "src/components/ui/SegmentedNav.module.css"].filter((f) => existsSync(join(ROOT, f)));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.filter((f) => found.has(f))).toEqual([]);
  });
});
