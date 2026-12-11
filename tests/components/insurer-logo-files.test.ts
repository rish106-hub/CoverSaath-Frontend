// Guards the insurer logo files in public/logos: safe names, registry slugs, no executable SVG content,
// a size cap, and an explicit list of registry insurers that still have no approved logo.
// Exists because these files come from third-party sites and are served from our own origin.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const LOGO_DIR = path.join(process.cwd(), "public", "logos");
const MAX_BYTES = 150 * 1024;
const FILE_NAME = /^insurer-[a-z0-9-]{1,60}\.(svg|png)$/;

const registry: { slug: string }[] = JSON.parse(
  readFileSync(path.join(process.cwd(), "tests", "fixtures", "insurer-registry.json"), "utf8"),
);
const registrySlugs = new Set(registry.map((insurer) => insurer.slug));

// Registry insurers with no approved logo file yet (2026-12-11). Each reason is the one-line cause.
const KNOWN_MISSING: string[] = [
  "hdfc-life-insurance-company-limited", // homepage header PNG 100px wide; no svg, no 200px png
  "icici-life-insurance-limited", // site returned 403; no Commons file found
  "kotak-life-insurance-co-ltd", // site returned 403; no Commons file found
  "aditya-birla-sun-life-insurance-co-ltd", // website redirects to parked domain; Commons not searched
  "tata-aia-life-insurance-co-ltd", // no Commons file; site nav asset ambiguous, not downloaded
  "sbi-life-insurance-co-ltd", // no Commons file; site image only a "mini" logotype
  "bajaj-life-insurance-limited", // site header logo is GIF only
  "pnb-metlife-india-insurance-company-limited", // only logo found carries a 25 years campaign badge
  "sahara-india-life-insurance-co-ltd", // no website on file
  "generali-central-life-insurance-company-limited", // only logo found embeds a raster image, removed by sanitising
  "ageas-federal-life-insurance-co-ltd", // no header logo found in homepage HTML
  "canara-hsbc-life-insurance-co-ltd", // site returned 403
  "star-union-dai-ichi-life-insurance", // site returned 403
  "indiafirst-life-insurance-company-limited", // Commons only unverified "India First.svg"; site logo WEBP
  "edelweiss-life-insurance-company-limited", // no Commons file; site logo JPG only
  "credit-access-life-insurance-limited", // no website, no Commons file
  "aditya-birla-health-insurance-company-limited", // no Commons file; site header has no svg/png
  "niva-bupa-health-insurance-company-limited", // Commons file JPG only; site header no svg/png
  "galaxy-health-insurance-company-limited", // no Commons file; site header logo WEBP only
  "bajaj-general-insurance-limited", // Commons file is "Bajaj Allianz Insurance.svg"; site header GIF only
  "future-generali-india-insurance-co-ltd", // Commons file old name and JPG; no svg/png site logo found
  "icici-lombard-general-insurance-company-ltd", // no Commons logo file; no site header logo found
  "national-insurance-company-ltd", // no website; no Commons logo found
  "raheja-qbe-general-insurance-co-ltd", // site header logo is JPG only
  "royal-sundaram-general-insurance-co-ltd", // homepage returned no page content
  "sbi-general-insurance-company-ltd", // site logo is WEBP; Commons SBI logo entity unverified
  "kshema-general-insurance-limited", // only light-on-dark logo found (white text), unreadable on white tiles
  "ecgc-limited", // not health-relevant: no website; no Commons logo found
  "agriculture-insurance-company-of-india-ltd", // not health-relevant: no website; no Commons logo found
  "narayana-health-insurance-limited", // homepage logo is Bima Bharosa, not insurer
  "prudential-hcl-health-insurance-limited", // no website; no Commons logo found
];

const logoFiles = readdirSync(LOGO_DIR).filter((name) => name.startsWith("insurer-"));
const slugOf = (name: string) => name.replace(/^insurer-/, "").replace(/\.(svg|png)$/, "");

describe("insurer logo files", () => {
  it("has at least one logo file", () => {
    expect(logoFiles.length).toBeGreaterThan(0);
  });

  it.each(logoFiles)("%s has a safe name and a registry slug", (name) => {
    expect(name).toMatch(FILE_NAME);
    expect(registrySlugs.has(slugOf(name))).toBe(true);
  });

  it.each(logoFiles.filter((name) => name.endsWith(".svg")))("%s contains nothing executable", (name) => {
    const svg = readFileSync(path.join(LOGO_DIR, name), "utf8");
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/<foreignObject/i);
    expect(svg).not.toMatch(/ on[a-z]+=/i);
    expect(svg).not.toMatch(/href="http/i);
    expect(svg).toMatch(/viewBox=/);
  });

  it.each(logoFiles)("%s is at most 150 KB", (name) => {
    expect(statSync(path.join(LOGO_DIR, name)).size).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("lists every registry insurer without a file in KNOWN_MISSING", () => {
    const withFile = new Set(logoFiles.map(slugOf));
    const missing = [...registrySlugs].filter((slug) => !withFile.has(slug)).sort();
    expect(missing).toEqual([...KNOWN_MISSING].sort());
  });
});
