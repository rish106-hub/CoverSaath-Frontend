/*
 * Token contract for src/styles/app-ds.css (ARCH-DS section 1 and 2).
 * Why it exists: the signed-in app now has real light and dark themes and one remap block that rewires every legacy token.
 * A wrong hex or a missed legacy name would show up as unreadable text or an old colour on one screen only, so this test pins
 * the owner's values, proves WCAG contrast for every text pair in both themes, and checks that no colour token slips past the remap.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const ds = strip(read("src/styles/app-ds.css"));

type Rule = { selector: string; body: string };
/** Flat list of style rules. @media openers are replaced by a newline first, so the rules inside them are kept. */
function rulesOf(css: string): Rule[] {
  return [...css.replace(/@media[^{]*\{/g, "\n").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
}
const rules = rulesOf(ds);

const declsOf = (body: string) => new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const));
const hasSelector = (r: Rule, needle: string) => r.selector.includes(needle);

const lightRule = rules.find((r) => hasSelector(r, "html:has([data-surface=\"app\"])") && !hasSelector(r, "[data-theme") && r.body.includes("--ds-ground"))!;
const darkRule = rules.find((r) => hasSelector(r, "[data-theme=\"dark\"] [data-surface=\"app\"]") && r.body.includes("--ds-ground"))!;
const remapRule = rules.find((r) => hasSelector(r, "html[data-theme]:has([data-surface=\"app\"])") && r.body.includes("--paper:"))!;

const light = declsOf(lightRule.body);
const dark = declsOf(darkRule.body);
const remap = declsOf(remapRule.body);

function luminance(hex: string): number {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const themes = { light, dark } as const;
const tok = (theme: keyof typeof themes, name: string) => themes[theme].get(`--ds-${name}`)!;

// Every text pair that must reach 4.5:1 (ARCH-DS section 1 proof column).
const TEXT_PAIRS: [string, string][] = [
  ["text", "ground"], ["text", "panel"], ["text", "panel-hover"],
  ["text-2", "ground"], ["text-2", "panel"], ["text-2", "panel-hover"], ["text-2", "blue-soft"],
  ["blue", "ground"], ["blue", "panel"], ["blue", "blue-soft"],
  ["on-blue", "blue"], ["on-blue", "blue-hover"],
  ["ok-text", "ground"], ["ok-text", "panel"], ["ok-text", "ok-soft"],
  ["warn-text", "ground"], ["warn-text", "panel"], ["warn-text", "warn-soft"],
  ["error-text", "ground"], ["error-text", "error-soft"],
  ["error", "ground"], ["error", "panel"],
  // Emergency Call 112 (error fill) and Call TPA (blue fill) tiles carry on-blue text.
  ["on-blue", "error"],
  // Inverse dark cards keep light ink across both Light and Dark themes.
  ["inverse-text", "inverse-bg"],
];

describe("ARCH-DS tokens", () => {
  it("light and dark define the same --ds keys", () => {
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
    expect(light.size).toBeGreaterThanOrEqual(21);
  });

  it("owner values are pinned", () => {
    const owner = {
      light: { ground: "#FFFFFF", panel: "#F7F8FA", text: "#0F172A", "text-2": "#475569", border: "#E5E7EB", blue: "#2563EB", "blue-hover": "#1D4ED8", ok: "#16A34A", warn: "#D97706", error: "#DC2626" },
      dark: { ground: "#0B0D12", panel: "#151821", text: "#E5E7EB", blue: "#60A5FA" },
    };
    for (const [name, value] of Object.entries(owner.light)) expect(tok("light", name).toUpperCase(), `light ${name}`).toBe(value);
    for (const [name, value] of Object.entries(owner.dark)) expect(tok("dark", name).toUpperCase(), `dark ${name}`).toBe(value);
    expect(lightRule.body).toMatch(/color-scheme:\s*light/);
    expect(darkRule.body).toMatch(/color-scheme:\s*dark/);
  });

  it("text pairs meet 4.5:1 in both themes", () => {
    const low: string[] = [];
    for (const theme of ["light", "dark"] as const) {
      for (const [fg, bg] of TEXT_PAIRS) {
        const ratio = contrast(tok(theme, fg), tok(theme, bg));
        if (ratio < 4.5) low.push(`${theme} ${fg} on ${bg}: ${ratio.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });

  it("non-text pairs meet 3:1", () => {
    const low: string[] = [];
    for (const theme of ["light", "dark"] as const) {
      const pairs: [string, string][] = [["field-border", "ground"], ["field-border", "panel"], ["ok", "ground"], ["warn", "ground"], ["error", "ground"]];
      for (const [fg, bg] of pairs) {
        const ratio = contrast(tok(theme, fg), tok(theme, bg));
        if (ratio < 3) low.push(`${theme} ${fg} on ${bg}: ${ratio.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });

  it("every --type token except --type-size-* uses 12/14/16/20/24/32, 400/500/600 and var(--font-sans)", () => {
    const sizes = new Set([12, 14, 16, 20, 24, 32]);
    const weights = new Set([400, 500, 600]);
    const typeRules = rules.filter((r) => r.body.includes("--type-"));
    expect(typeRules.length).toBeGreaterThanOrEqual(3); // the remap block and both max-height repeats
    for (const r of typeRules) {
      for (const [name, value] of declsOf(r.body)) {
        if (!name.startsWith("--type-") || name.startsWith("--type-size-")) continue;
        const m = /^(\d{3}) (\d+)px\/[\d.]+ var\(--font-sans\)$/.exec(value);
        expect(m, `${name}: ${value}`).not.toBeNull();
        expect(weights.has(Number(m![1])), `${name} weight`).toBe(true);
        expect(sizes.has(Number(m![2])), `${name} size`).toBe(true);
      }
    }
  });

  it("--type-size-* tokens are exactly 12px, 14px, 16px, 20px, 24px and 32px", () => {
    const found = [...remap].filter(([n]) => n.startsWith("--type-size-")).map(([n, v]) => `${n}=${v}`);
    expect(found).toEqual(["--type-size-12=12px", "--type-size-14=14px", "--type-size-16=16px", "--type-size-20=20px", "--type-size-24=24px", "--type-size-32=32px"]);
  });

  it("every colour token in the five style files is remapped or on the keep-list", () => {
    const keep = new Set([
      "--sw-saathi-body", "--sw-saathi-eye", "--sw-saathi-leaf", "--sw-saathi-cheek",
      "--sw-sky", "--sw-water", "--sw-hill", "--sw-sun",
      "--btn-accent", "--btn-accent-ink", "--btn-tint", "--btn-tint-ink", "--hover-ring",
    ]);
    const missing = new Set<string>();
    for (const file of ["tokens", "still-water", "app-theme", "app-tokens", "buttons"]) {
      for (const m of strip(read(`src/styles/${file}.css`)).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/g)) {
        const [, name, value] = m;
        if (!/#[0-9a-fA-F]{3,8}\b|var\(|color-mix\(/.test(value)) continue;
        if (name.startsWith("--font-") || name === "--sw-font") continue; // covered by "fonts point at Geist"
        if (keep.has(name) || remap.has(name)) continue;
        missing.add(name);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });

  it("fonts point at Geist", () => {
    for (const name of ["--font-sans", "--font-serif", "--font-mono", "--sw-font"]) {
      expect(remap.get(name), name).toBe("var(--font-geist), system-ui, sans-serif");
    }
    expect(ds).not.toMatch(/source-sans|figtree|newsreader|geist-mono/);
  });

  it("control tokens are 40px, 6px, 8px, 1px", () => {
    expect(remap.get("--ctl-h")).toBe("40px");
    expect(remap.get("--ctl-r")).toBe("6px");
    expect(remap.get("--card-r")).toBe("8px");
    expect(remap.get("--bw")).toBe("1px");
  });

  it("every selector is scoped to data-surface app", () => {
    const offenders: string[] = [];
    for (const r of rules) {
      for (const sel of r.selector.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (!sel.includes('[data-surface="app"]') || /\.kv-app|:root/.test(sel)) offenders.push(sel);
      }
    }
    expect(offenders).toEqual([]);
    expect(rules.length).toBeGreaterThan(10);
  });

  it("globals.css imports app-ds.css after app-tokens.css and app-controls.css last", () => {
    const imports = [...read("src/styles/globals.css").matchAll(/@import\s+"\.\/([a-z-]+\.css)"/g)].map((m) => m[1]);
    expect(imports.indexOf("app-ds.css")).toBe(imports.indexOf("app-tokens.css") + 1);
    expect(imports[imports.length - 1]).toBe("app-controls.css");
  });

  it("logo plates stay light and inverse panels stay dark in dark mode", () => {
    expect(remap.get("--white-fixed")).toBe("var(--ds-logo-plate)");
    expect(remap.get("--panel-inverse-bg")).toBe("var(--ds-inverse-bg)");
    expect(remap.get("--panel-inverse-edge")).toBe("var(--ds-inverse-edge)");
    expect(luminance(tok("dark", "logo-plate"))).toBeGreaterThan(0.8);
    expect(luminance(tok("dark", "inverse-bg"))).toBeLessThan(0.05);
  });
});
