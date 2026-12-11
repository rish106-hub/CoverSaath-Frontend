// Insurer name to registry slug lookup: every registry legal name and brand resolves to its own slug, shared names resolve to nothing.
import { describe, expect, it } from "vitest";
import registry from "../fixtures/insurer-registry.json";
import { INSURER_NAME_TO_SLUG, insurerSlugForName, normInsurerName } from "@/components/logos/insurer-names";

type Row = { slug: string; legalName: string; brand: string; aliases: string[] };
const rows = registry as Row[];

describe("insurer name lookup", () => {
  it("covers all 61 registry rows with a distinct slug", () => {
    expect(rows).toHaveLength(61);
    expect(new Set(Object.values(INSURER_NAME_TO_SLUG)).size).toBe(61);
  });
  it("resolves every legal name to its slug", () => {
    for (const r of rows) expect(insurerSlugForName(r.legalName), r.legalName).toBe(r.slug);
  });
  it("resolves every brand name that is not shared with another insurer", () => {
    const owners = new Map<string, Set<string>>();
    for (const r of rows) for (const n of [r.legalName, r.brand, ...r.aliases]) {
      const k = normInsurerName(n);
      if (!owners.has(k)) owners.set(k, new Set());
      owners.get(k)!.add(r.slug);
    }
    for (const r of rows) {
      if ((owners.get(normInsurerName(r.brand))?.size ?? 0) !== 1) continue;
      expect(insurerSlugForName(r.brand), r.brand).toBe(r.slug);
    }
  });
  it("resolves common insurer spellings", () => {
    expect(insurerSlugForName("Max Bupa")).toBe(rows.find((r) => r.brand === "Niva Bupa")?.slug);
    expect(insurerSlugForName("Bajaj Allianz General Insurance Company Limited")).toBe("bajaj-general-insurance-limited");
    expect(insurerSlugForName("HDFC Ergo General")).toBe("hdfc-ergo-general-insurance-company-ltd");
  });
  it("returns null for shared, unknown and empty names", () => {
    expect(insurerSlugForName("Acko")).toBeNull();
    expect(insurerSlugForName("Unknown Insurer Ltd")).toBeNull();
    expect(insurerSlugForName(null)).toBeNull();
    expect(insurerSlugForName("")).toBeNull();
    expect(insurerSlugForName(undefined)).toBeNull();
  });
  it("normalises names", () => {
    expect(normInsurerName("The New India Assurance Co. Ltd.")).toBe("new assurance");
    expect(normInsurerName("IFFCO-TOKIO General")).toBe("iffco tokio general");
  });
});
