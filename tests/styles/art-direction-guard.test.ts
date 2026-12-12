/*
 * Art-direction guard for the signed-in app (audit docs/design/art-direction-audit-2026-12.md, section 6.2).
 * Why it exists: the owner's rules (flat colours, one type scale, flat icons, no AI-cliche marks) were broken in
 * 81 files. The guard scans app source for each rule. Files that still break a rule are listed in
 * tests/styles/art-pending/T<n>.json, one file per screen task, so parallel builders never edit a shared list.
 * Test A fails on a new violation; test B fails on a stale pending entry, so each builder must delete the entry it fixes.
 * When every pending file is [] the guard is the permanent gate.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

type RuleId =
  | "gradient" | "shadow" | "blur" | "tint" | "hex" | "legacy-token"
  | "ai-icon" | "glyph-icon" | "type-size" | "type-weight" | "mono";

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

// Frozen files (audit 0.2) and files outside the app theme (audit 6.2 exclusions).
const EXCLUDED = [
  /^src\/components\/public\/(Landing\.tsx|Tour\.tsx|landing\.module\.css|tones\.module\.css|SignIn\.tsx|signin\.module\.css|legal\.module\.css|LegalPage\.tsx)$/,
  /^src\/components\/access\/(AccessCard\.|Welcome|welcome\.module\.css)/,
  /^src\/components\/onboarding\//,
  /^src\/components\/theme\/ThemeToggle/,
  /^src\/styles\/app-theme\.css$/,
  /^src\/styles\/globals\.css$/,
  /^src\/styles\/tokens\.css$/,
  /^src\/app\/global-error\.tsx$/,
  /^src\/data\/mock\/public\.ts$/,
];

// Shared with pages outside data-surface="app": keep old fallbacks, exempt from legacy-token, shadow and blur (audit 4.1a).
const SHARED_MODULES = new Set([
  "src/components/brand/BrandMark.module.css",
  "src/components/logos/logos.module.css",
  "src/components/type/type.module.css",
  "src/components/shell/ErrorPanel.module.css",
  "src/components/shell/EmptyState.module.css",
  "src/styles/buttons.css",
]);
const SHARED_EXEMPT: RuleId[] = ["legacy-token", "shadow", "blur"];

function scannedFiles(): string[] {
  const inComponents = walk(join(ROOT, "src/components")).filter((f) => /\.(css|tsx|ts)$/.test(f));
  const inApp = walk(join(ROOT, "src/app/(app)")).filter((f) => f.endsWith(".tsx"));
  const styles = ["globals", "buttons", "app-tokens"].map((n) => `src/styles/${n}.css`);
  const mock = walk(join(ROOT, "src/data/mock")).filter((f) => f.endsWith(".ts"));
  const brand = ["public/brand/knowvia-mark-flat.svg"];
  return [...inComponents, ...inApp, ...styles, ...mock, ...brand]
    .filter((f) => existsSync(join(ROOT, f)))
    .filter((f) => !EXCLUDED.some((re) => re.test(f)));
}

// Comments are stripped first. A `//` after `:` is a URL, not a comment.
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

// Selector owning the declaration at `index`, used by the two weight-700 exceptions.
function selectorAt(source: string, index: number): string {
  const open = source.lastIndexOf("{", index);
  const previousClose = source.lastIndexOf("}", open);
  return source.slice(previousClose + 1, open).trim();
}

const SIZES = new Set([12, 14, 16, 18, 20, 24, 32, 44, 56]);
const LEGACY_OFF =
  /var\(--(coral|coral-ink|rec-bg|rec-ink|rec-border|white-fixed|black-fixed|signal-fixed|coral-fixed|mist-fixed|line-fixed|line-strong-fixed|graphite-fixed|sunken-fixed|tone-[a-z-]+-fixed|step-pulse-fixed|line-on-ink|line-on-ink-soft|sunken-on-ink|mist-on-ink|sea-on-ink|graphite-on-ink(-[23])?|signal-on-ink)\b|var\(--g-(money|family|help|cover)(-bg)?\)/;
const AI_ICON = /sparkl|\bstars?\b|\bwand\b|magic|\brobot\b|\bbot\b|\bbrain\b|\bzap\b|[⚡✨🤖🪄🧠💫🌟]|\borb\b|orbLive/i;
const GLYPH = /[\u2190-\u2BFF\u2700-\u27BF\u{1F000}-\u{1FAFF}]/gu;

// Weight 700 is allowed in three places only (audit 3.2).
const WEIGHT_700_SELECTORS: Record<string, string> = {
  "src/components/ui/kv.module.css": ".signalTag",
  "src/components/shell/AppSidebar.module.css": ".add",
};

function fontShorthandSize(value: string): "ok" | "bad" {
  const v = value.trim();
  if (v === "inherit" || /^var\(--type-[a-z0-9-]+\)$/.test(v)) return "ok";
  return "bad";
}

function violations(file: string, raw: string): RuleId[] {
  const isCode = /\.(css|tsx|ts)$/.test(file);
  const isMock = file.startsWith("src/data/mock/");
  const isIconDefinition = file === "src/components/ui/Icon.tsx";
  // Registry data: insurer names such as "Star Health" are company names, not icons.
  const isInsurerNames = file === "src/components/logos/insurer-names.ts";
  const source = stripComments(raw);
  const hit = new Set<RuleId>();
  const iconRulesOnly = isMock;

  if (isCode || file.endsWith(".svg")) {
    if (/<(linear|radial)Gradient|gradient\(/.test(source) && !iconRulesOnly) hit.add("gradient");
  }
  if (!isCode || iconRulesOnly) {
    if (iconRulesOnly || file.endsWith(".svg")) {
      if (GLYPH.test(source.replace(/[→⌘]/g, ""))) hit.add("glyph-icon");
      GLYPH.lastIndex = 0;
      if (AI_ICON.test(source)) hit.add("ai-icon");
    }
    return [...hit];
  }

  // Type rules run on the stripped fallback form `var(--type-NAME, <old value>)` (audit 4.1a).
  const typed = source.replace(/var\((--type-[a-z0-9-]+),[^()]*(\([^()]*\)[^()]*)*\)/g, "var($1)");

  for (const m of source.matchAll(/(box-shadow|boxShadow)\s*:\s*([^;}\n]+)/g)) {
    const value = m[2].trim().replace(/^["'`]|["'`,]+$/g, "");
    if (value !== "none") hit.add("shadow");
  }
  if (/text-shadow|drop-shadow/.test(source)) hit.add("shadow");
  for (const m of source.matchAll(/backdrop-filter\s*:\s*([^;}\n]+)/g)) {
    if (m[1].trim() !== "none") hit.add("blur");
  }
  if (/blur\(|filter:\s*brightness/.test(source)) hit.add("blur");
  if (/color-mix\(|rgba?\(|hsla?\(/.test(source)) hit.add("tint");
  if (file !== "src/styles/app-tokens.css" && /(^|[^\w&/])#[0-9a-fA-F]{3,8}\b/m.test(source.replace(/href=\{?["'`][^"'`]*["'`]/g, ""))) hit.add("hex");
  if (LEGACY_OFF.test(source)) hit.add("legacy-token");
  if (!isIconDefinition && !isInsurerNames && AI_ICON.test(source.replace(/<Icon name="star"/g, ""))) hit.add("ai-icon");
  GLYPH.lastIndex = 0;
  if (GLYPH.test(source.replace(/[→⌘]/g, ""))) hit.add("glyph-icon");
  GLYPH.lastIndex = 0;
  if (/var\(--font-mono\)/.test(source)) hit.add("mono");

  if (file !== "src/styles/app-tokens.css") {
    if (/var\(--fs-/.test(typed)) hit.add("type-size");
    for (const m of typed.matchAll(/font-size\s*:\s*([^;}\n]+)/g)) {
      const v = m[1].trim();
      const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
      if (!(px && SIZES.has(Number(px[1]))) && !/^var\(--type-[a-z0-9-]+\)$/.test(v)) hit.add("type-size");
    }
    for (const m of typed.matchAll(/fontSize\s*:\s*["'`]?(\d+(?:\.\d+)?)(?:px)?["'`]?/g)) {
      if (!SIZES.has(Number(m[1]))) hit.add("type-size");
    }
    for (const m of typed.matchAll(/(?<![\w-])font\s*:\s*([^;}\n]+)/g)) {
      if (fontShorthandSize(m[1]) === "bad") hit.add("type-size");
    }
    for (const m of typed.matchAll(/font-weight\s*:\s*(\d{3})\b/g)) {
      const weight = Number(m[1]);
      if (weight === 400 || weight === 500 || weight === 600) continue;
      const allowed = WEIGHT_700_SELECTORS[file];
      if (weight === 700 && allowed && selectorAt(typed, m.index ?? 0).includes(allowed)) continue;
      hit.add("type-weight");
    }
    for (const m of typed.matchAll(/(?<![\w-])font\s*:\s*(\d{3})\b/g)) {
      if (Number(m[1]) !== 400 && Number(m[1]) !== 500 && Number(m[1]) !== 600) hit.add("type-weight");
    }
  }

  const exempt = SHARED_MODULES.has(file) ? SHARED_EXEMPT : [];
  return [...hit].filter((rule) => !exempt.includes(rule));
}

function scan(): Map<string, RuleId[]> {
  const found = new Map<string, RuleId[]>();
  for (const file of scannedFiles()) {
    const rules = violations(file, readFileSync(join(ROOT, file), "utf8"));
    if (rules.length) found.set(file, rules);
  }
  return found;
}

type PendingEntry = { file: string; rules: RuleId[] };
const pendingDir = join(ROOT, "tests/styles/art-pending");
function loadPending(): { task: string; entries: PendingEntry[] }[] {
  return readdirSync(pendingDir)
    .filter((n) => /^T\d+\.json$/.test(n))
    .map((n) => ({ task: n.replace(".json", ""), entries: JSON.parse(readFileSync(join(pendingDir, n), "utf8")) as PendingEntry[] }));
}

describe("art-direction guard", () => {
  const found = scan();
  const pending = loadPending();

  // Maintenance aid: ART_GUARD_REPORT=<path> dumps the current violations so a task owner can regenerate its pending file.
  if (process.env.ART_GUARD_REPORT) {
    writeFileSync(process.env.ART_GUARD_REPORT, JSON.stringify([...found].map(([file, rules]) => ({ file, rules })), null, 2));
  }

  it("has one pending file per screen task, T2 to T12", () => {
    expect(pending.map((p) => p.task).sort()).toEqual(
      ["T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12"].sort(),
    );
  });

  it("A: every violation is a pending entry (new violations fail)", () => {
    const allowed = new Map<string, Set<string>>();
    for (const { entries } of pending) {
      for (const e of entries) allowed.set(e.file, new Set([...(allowed.get(e.file) ?? []), ...e.rules]));
    }
    const unlisted: string[] = [];
    for (const [file, rules] of found) {
      for (const rule of rules) if (!allowed.get(file)?.has(rule)) unlisted.push(`${file} [${rule}]`);
    }
    expect(unlisted).toEqual([]);
  });

  it("B: every pending entry still breaks its rule (fixed files must leave the list)", () => {
    const stale: string[] = [];
    for (const { task, entries } of pending) {
      for (const e of entries) {
        const current = found.get(e.file) ?? [];
        for (const rule of e.rules) if (!current.includes(rule)) stale.push(`${task}: ${e.file} [${rule}]`);
      }
    }
    expect(stale).toEqual([]);
  });

  it("owns each file in exactly one task", () => {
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

  it("the new T1 files are clean", () => {
    const t1 = ["src/styles/app-tokens.css", "src/components/ui/Icon.tsx", "src/components/ui/AskMark.tsx", "src/components/ui/AskMark.module.css"];
    expect(t1.filter((f) => found.has(f))).toEqual([]);
  });
});
