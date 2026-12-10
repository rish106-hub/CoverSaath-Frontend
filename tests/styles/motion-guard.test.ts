// Motion guard: keeps decorative infinite animation loops and layout-property
// transitions out of the stylesheets. Only transform/opacity (compositor-friendly)
// properties may animate, and only loaders that run while loading may loop forever.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, basename, resolve } from "node:path";

const SRC_ROOT = resolve(__dirname, "../../src");

// Loaders and the mic listening ring loop only while their state is active.
const INFINITE_ALLOW = new Set([
  "kv.module.css:kv-spin",
  "AskChat.module.css:dot",
  "AskPanel.module.css:ring",
]);

const LAYOUT_PROPERTIES = new Set(["width", "height", "left", "top", "right", "bottom", "box-shadow", "margin", "padding"]);
const ANIMATION_KEYWORDS = new Set([
  "infinite", "alternate", "alternate-reverse", "reverse", "normal", "forwards", "backwards", "both", "none",
  "linear", "ease", "ease-in", "ease-out", "ease-in-out", "running", "paused",
]);

function listCssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return listCssFiles(full);
    return full.endsWith(".css") ? [full] : [];
  });
}

function readCss(file: string): string {
  return readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}

// Split on commas that are not inside parentheses (cubic-bezier, var, calc).
function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function declarations(css: string, property: string): string[] {
  const pattern = new RegExp(`(?<![\\w-])${property}\\s*:\\s*([^;}]+)`, "g");
  return [...css.matchAll(pattern)].map((match) => match[1].trim());
}

const files = listCssFiles(SRC_ROOT);

describe("motion guard", () => {
  it("R1: infinite animations are limited to the allow-listed loaders", () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const value of declarations(readCss(file), "animation")) {
        for (const layer of splitTopLevel(value)) {
          if (!/\binfinite\b/.test(layer)) continue;
          const name = layer
            .replace(/\([^)]*\)/g, " ")
            .split(/\s+/)
            .find((token) => /^[a-zA-Z_][\w-]*$/.test(token) && !ANIMATION_KEYWORDS.has(token));
          const key = `${basename(file)}:${name}`;
          if (!INFINITE_ALLOW.has(key)) offenders.push(key);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("R2: transitions never name a layout property", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const css = readCss(file);
      for (const value of declarations(css, "transition")) {
        for (const layer of splitTopLevel(value)) {
          const property = layer.split(/\s+/)[0];
          if (LAYOUT_PROPERTIES.has(property)) offenders.push(`${basename(file)}:${property}`);
        }
      }
      for (const value of declarations(css, "transition-property")) {
        for (const property of splitTopLevel(value)) {
          if (LAYOUT_PROPERTIES.has(property)) offenders.push(`${basename(file)}:${property}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
