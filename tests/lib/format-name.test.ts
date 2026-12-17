import { describe, expect, it } from "vitest";
import { formatDisplayName } from "@/lib/format-name";

describe("formatDisplayName", () => {
  it("converts ALL-CAPS names and seller strings to clean Title Case", () => {
    expect(formatDisplayName("RAMKRISHNA DEWAN")).toBe("Ramkrishna Dewan");
    expect(formatDisplayName("SUDESHNA DEWAN")).toBe("Sudeshna Dewan");
    expect(formatDisplayName("HDFC ERGO GENERAL INSURANCE COMPANY LTD.")).toBe("HDFC ERGO General Insurance Company Ltd.");
    expect(formatDisplayName("MEDI ASSIST TPA PVT. LTD.")).toBe("Medi Assist TPA Pvt. Ltd.");
  });

  it("leaves mixed-case names, short initials, and alphanumeric codes untouched", () => {
    expect(formatDisplayName("my Optima Secure")).toBe("my Optima Secure");
    expect(formatDisplayName("Ravi Verma")).toBe("Ravi Verma");
    expect(formatDisplayName("X")).toBe("X");
    expect(formatDisplayName("RD")).toBe("RD");
    expect(formatDisplayName("AGT12345")).toBe("AGT12345");
    expect(formatDisplayName("")).toBe("");
  });
});
