/*
 * Contract for the app control layer src/styles/app-controls.css (ARCH-DS T-DS2, plus delta D5 for bug OB5).
 * Why it exists: buttons came from three layers (buttons.css, app-theme.css, module css) at several heights, and the
 * primary and danger hover turned pale because app-theme.css:138 (specificity 0,5,0) set a tint colour under light text.
 * This test pins the one scoped layer: every selector keyed on data-surface="app", one height, solid hover colours,
 * and an import order that lets the layer win.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const raw = read("src/styles/app-controls.css");
const css = strip(raw);

type Rule = { selector: string; body: string; media: string };
/** Flat style rules with the enclosing @media prelude kept, so the coarse pointer block can be told apart. */
function rulesOf(source: string): Rule[] {
  const out: Rule[] = [];
  let media = "";
  let depth = 0;
  let buffer = "";
  const mediaDepths: number[] = [];
  for (const ch of source) {
    if (ch === "{") {
      const head = buffer.trim();
      buffer = "";
      if (head.startsWith("@media")) {
        media = head;
        mediaDepths.push(depth);
        depth += 1;
        continue;
      }
      depth += 1;
      out.push({ selector: head, body: "", media });
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (mediaDepths.length && mediaDepths[mediaDepths.length - 1] === depth) {
        mediaDepths.pop();
        media = "";
        buffer = "";
        continue;
      }
      out[out.length - 1].body = buffer;
      buffer = "";
      continue;
    }
    buffer += ch;
  }
  return out;
}
const rules = rulesOf(css);

/** Split a selector list on commas that sit outside parentheses and brackets. */
function splitList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(" || ch === "[") depth += 1;
    if (ch === ")" || ch === "]") depth -= 1;
    if (ch === "," && depth === 0) { parts.push(current.trim()); current = ""; continue; }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

type Spec = [number, number, number];
const higher = (a: Spec, b: Spec): Spec => (a[0] !== b[0] ? (a[0] > b[0] ? a : b) : a[1] !== b[1] ? (a[1] > b[1] ? a : b) : a[2] >= b[2] ? a : b);

/** Selector specificity: :is, :not and :has take their most specific argument, :where counts for nothing. */
function specificity(selector: string): Spec {
  let rest = selector;
  const total: Spec = [0, 0, 0];
  for (;;) {
    const match = /:(is|not|has|where)\(/.exec(rest);
    if (!match) break;
    let depth = 1;
    let end = match.index + match[0].length;
    while (end < rest.length && depth > 0) {
      if (rest[end] === "(") depth += 1;
      if (rest[end] === ")") depth -= 1;
      end += 1;
    }
    const inner = rest.slice(match.index + match[0].length, end - 1);
    if (match[1] !== "where") {
      const peak = splitList(inner).map(specificity).reduce(higher, [0, 0, 0] as Spec);
      total[0] += peak[0]; total[1] += peak[1]; total[2] += peak[2];
    }
    rest = rest.slice(0, match.index) + rest.slice(end);
  }
  total[0] += (rest.match(/#[\w-]+/g) ?? []).length;
  const withoutIds = rest.replace(/#[\w-]+/g, "");
  total[1] += (withoutIds.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g) ?? []).length;
  return total;
}
const atLeast = (s: Spec, min: Spec) => s[0] > min[0] || (s[0] === min[0] && (s[1] > min[1] || (s[1] === min[1] && s[2] >= min[2])));

const selectorsOf = (r: Rule) => splitList(r.selector);
const BASE = ':is([data-btn], .k-btn)';
const baseRule = rules.find((r) => !r.media && r.selector.replace(/\s+/g, " ") === `[data-surface="app"] ${BASE}`);

describe("ARCH-DS control layer", () => {
  it("every selector is scoped to data-surface app", () => {
    expect(rules.length).toBeGreaterThan(0);
    const unscoped = rules.flatMap(selectorsOf).filter((sel) => !sel.startsWith('[data-surface="app"]'));
    expect(unscoped).toEqual([]);
  });

  it("base rule sets height var(--ctl-h), radius var(--ctl-r), font var(--type-button), border 0", () => {
    expect(baseRule, "base rule for :is([data-btn], .k-btn)").toBeTruthy();
    const body = baseRule!.body;
    expect(body).toMatch(/(^|[;\s])height:\s*var\(--ctl-h\)/);
    expect(body).toMatch(/min-height:\s*var\(--ctl-h\)/);
    expect(body).toMatch(/border-radius:\s*var\(--ctl-r\)/);
    expect(body).toMatch(/font:\s*var\(--type-button\)/);
    expect(body).toMatch(/border:\s*0\b/);
  });

  it("primary, secondary, ghost and danger rules exist", () => {
    const selectors = rules.flatMap(selectorsOf).join("\n");
    expect(selectors).toContain(':is([data-btn="primary"], .k-btn--primary)');
    expect(selectors).toContain(':where([data-btn="secondary"], .k-btn:not(.k-btn--primary))');
    expect(selectors).toContain('[data-btn="ghost"]');
    expect(selectors).toContain(':is([data-btn-tone="danger"], .k-btn--danger)');
    const fill = (needle: string) => rules.find((r) => !r.media && r.selector.includes(needle) && !r.selector.includes(":hover") && /background/.test(r.body))?.body ?? "";
    expect(fill('[data-btn="primary"]')).toContain("var(--ds-blue)");
    expect(fill('[data-btn="secondary"]')).toContain("var(--ds-ground)");
    expect(fill('[data-btn="ghost"]')).toMatch(/background:\s*transparent/);
    expect(fill('[data-btn-tone="danger"]')).toContain("var(--ds-error)");
  });

  it("coarse pointer raises the height to 44px", () => {
    const coarse = rules.filter((r) => /pointer:\s*coarse/.test(r.media) && r.selector.includes(BASE));
    expect(coarse.length).toBeGreaterThan(0);
    expect(coarse.some((r) => /height:\s*44px/.test(r.body) && /min-height:\s*44px/.test(r.body))).toBe(true);
  });

  it("no hex, rgba or color-mix", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    expect(css).not.toMatch(/color-mix\(/);
  });

  it("disabled and focus rules exist", () => {
    expect(rules.some((r) => r.selector.includes("[aria-disabled=\"true\"]") && /opacity:\s*\.5/.test(r.body) && /cursor:\s*not-allowed/.test(r.body))).toBe(true);
    expect(rules.some((r) => r.selector.includes(":focus-visible") && /outline:\s*2px solid var\(--ds-blue\)/.test(r.body) && /outline-offset:\s*2px/.test(r.body))).toBe(true);
  });

  it("switch checked uses --ds-blue", () => {
    const kv = strip(read("src/components/ui/kv.module.css"));
    const rule = rulesOf(kv).find((r) => r.selector.includes('.switch[aria-checked="true"]') && !r.selector.includes(".switchKnob"));
    expect(rule?.body).toContain("background: var(--ds-blue)");
    expect(rule?.body).not.toContain("--ok");
  });

  /*
   * OB5: app-theme.css:138 `.kv-app .k-btn:not(:disabled):not([aria-disabled="true"]):hover` is (0,5,0) and sets the tint
   * --btn-tint under the light text of primary and danger buttons. The hover rules below must match or beat it and load later.
   */
  it("primary and danger hover rules reach (0,5,0) and load after app-theme.css", () => {
    const CHAIN = ':not(:disabled):not([aria-disabled="true"]):hover';
    const hoverRule = (kind: string) => rules.flatMap((r) => selectorsOf(r).filter((sel) => sel.includes(kind) && sel.includes(CHAIN)));
    for (const kind of [".k-btn--primary", ".k-btn--danger"]) {
      const found = hoverRule(kind);
      expect(found.length, `${kind} hover selector with the disabled chain`).toBeGreaterThan(0);
      for (const sel of found) expect(atLeast(specificity(sel), [0, 5, 0]), `${sel} specificity ${specificity(sel)}`).toBe(true);
    }
    // The rule to beat: app-theme.css:138 must still be (0,5,0), so the claim above stays meaningful.
    expect(specificity('.kv-app .k-btn:not(:disabled):not([aria-disabled="true"]):hover')).toEqual([0, 5, 0]);
    expect(read("src/styles/app-theme.css")).toContain('.kv-app .k-btn:not(:disabled):not([aria-disabled="true"]):hover');
    const globals = read("src/styles/globals.css");
    const themeAt = globals.indexOf('@import "./app-theme.css"');
    const controlsAt = globals.indexOf('@import "./app-controls.css"');
    expect(themeAt).toBeGreaterThan(-1);
    expect(controlsAt).toBeGreaterThan(themeAt);
  });

  it("danger hover is at least as specific as secondary hover, so red wins on a red button", () => {
    const CHAIN = ':not(:disabled):not([aria-disabled="true"]):hover';
    const sel = (needle: string) => rules.flatMap(selectorsOf).filter((s) => s.includes(needle) && s.includes(CHAIN));
    const secondary = sel(':is([data-btn="secondary"]').map(specificity).reduce(higher, [0, 0, 0] as Spec);
    const danger = sel(':is([data-btn-tone="danger"]').map(specificity).reduce(higher, [0, 0, 0] as Spec);
    expect(secondary).not.toEqual([0, 0, 0]);
    expect(atLeast(danger, secondary)).toBe(true);
  });
});
