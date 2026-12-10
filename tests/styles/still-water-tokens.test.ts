// Guards for the Still Water token layer (src/styles/still-water.css): Day/Dusk key parity,
// WCAG contrast of the semantic pairs, no raw hex outside src/styles, and a spacing-grid ratchet
// so new CSS modules cannot add off-grid padding/margin/gap values.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles/still-water.css", "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function themeBlock(selector: RegExp): Record<string, string> {
  const m = css.match(selector);
  if (!m) throw new Error("still-water.css theme block missing");
  const out: Record<string, string> = {};
  for (const [, k, v] of m[1].matchAll(/--sw-([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)) out[k] = v;
  return out;
}
const day = themeBlock(/:root,\s*\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
const dusk = themeBlock(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [text token, surface token]
const PAIRS: [string, string][] = [
  ["ink", "page"], ["ink", "t1"], ["ink", "t2"], ["ink2", "page"], ["muted", "page"],
  ["on-accent", "harbour"], ["good", "good-bg"], ["warn", "warn-bg"], ["weak", "weak-bg"],
  ["cover-ink", "cover-bg"], ["family-ink", "family-bg"], ["money-ink", "money-bg"],
  ["help-ink", "help-bg"], ["memory-ink", "memory-bg"],
];

describe("Still Water colour tokens", () => {
  it("R1: Day and Dusk define identical colour key sets", () => {
    expect(Object.keys(day).length).toBeGreaterThan(30);
    expect(Object.keys(dusk).sort()).toEqual(Object.keys(day).sort());
  });

  for (const [themeName, theme] of [["Day", day], ["Dusk", dusk]] as const) {
    it(`R2: ${themeName} pairs meet WCAG AA 4.5:1`, () => {
      for (const [fg, bg] of PAIRS) {
        expect(theme[fg], `${themeName} ${fg}`).toBeTruthy();
        expect(theme[bg], `${themeName} ${bg}`).toBeTruthy();
        expect(ratio(theme[fg], theme[bg]), `${themeName} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

// Ratchet: hex literals that already exist outside src/styles are baselined as "file:hex" (no line numbers, so edits that move a line do not break CI);
// new ones fail. 6/8-digit forms always count; 3/4-digit forms only when they contain a letter,
// so issue references like "#104" in comments are not read as colours.
const HEX_LITERAL = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8}|(?=[0-9]*[a-fA-F])[0-9a-fA-F]{3,4})\b/g;

function collectHexLiterals(): string[] {
  const found: string[] = [];
  for (const file of walk("src")) {
    const rel = relative(".", file);
    if (/^src\/styles\/[^/]+\.css$/.test(rel)) continue;
    if (!/\.(tsx?|css|svg)$/.test(rel)) continue;
    readFileSync(file, "utf8").split("\n").forEach((line) => {
      for (const [hex] of line.matchAll(HEX_LITERAL)) found.push(`${rel}:${hex.toLowerCase()}`);
    });
  }
  return [...new Set(found)].sort();
}

describe("raw colour literals", () => {
  it("R3: no new hex colour literal in src outside src/styles/*.css", () => {
    if (process.env.WRITE_HEX_BASELINE === "1") {
      writeFileSync("tests/styles/hex-baseline.json", JSON.stringify(collectHexLiterals(), null, 2) + "\n");
    }
    const baseline: string[] = JSON.parse(readFileSync("tests/styles/hex-baseline.json", "utf8"));
    expect(collectHexLiterals().filter((entry) => !baseline.includes(entry))).toEqual([]);
  });
});

// Collects off-grid (not a multiple of 4) px values on spacing properties as "file:property:value".
function collectOffGridSpacing(): string[] {
  const found = new Set<string>();
  for (const file of walk("src")) {
    if (!file.endsWith(".module.css")) continue;
    const rel = relative(".", file);
    const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, property, value] of source.matchAll(/(?<![a-z-])((?:padding|margin)(?:-[a-z]+)?|gap|row-gap|column-gap)\s*:\s*([^;}]+)/g)) {
      for (const [, px] of value.matchAll(/(-?\d*\.?\d+)px/g)) {
        const n = Math.abs(parseFloat(px));
        if (n !== 0 && n % 4 !== 0) found.add(`${rel}:${property}:${px}px`);
      }
    }
  }
  return [...found].sort();
}

describe("spacing grid", () => {
  it("R4: off-grid module.css spacing is a subset of the committed baseline", () => {
    if (process.env.WRITE_SPACING_BASELINE === "1") {
      writeFileSync("tests/styles/spacing-baseline.json", JSON.stringify(collectOffGridSpacing(), null, 2) + "\n");
    }
    const baseline: string[] = JSON.parse(readFileSync("tests/styles/spacing-baseline.json", "utf8"));
    const added = collectOffGridSpacing().filter((entry) => !baseline.includes(entry));
    expect(added).toEqual([]);
  });

  it("R5: every spacing token is defined and a multiple of 4", () => {
    const names = ["s-half", "s1", "s2", "s3", "s4", "s5", "s6", "s8", "s10"];
    for (const name of names) {
      const m = css.match(new RegExp(`--sw-${name}:\\s*(\\d+)px`));
      expect(m, `--sw-${name}`).toBeTruthy();
      expect(Number(m![1]) % 4).toBe(0);
    }
  });
});
