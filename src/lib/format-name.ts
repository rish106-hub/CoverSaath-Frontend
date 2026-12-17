// Normalizes ALL-CAPS names (household members, sellers, TPAs, cities) into Title Case while leaving
// mixed-case names, short single initials, and alphanumeric codes with digits untouched.

const KEEP_UPPER = new Set([
  "HDFC", "ERGO", "ICICI", "SBI", "TPA", "LIC", "ABHA", "IRDAI", "KYC", "PSU",
  "NR", "II", "III", "IV", "OPD", "ICU", "PED", "NRI",
]);

function titleWord(word: string): string {
  const m = /^([A-Za-z]+)(.*)$/.exec(word);
  if (!m) return word;
  const stem = m[1]!;
  const rest = m[2] ?? "";
  const upper = stem.toUpperCase();
  if (KEEP_UPPER.has(upper)) return `${upper}${rest}`;
  if (upper === "LTD") return `Ltd${rest}`;
  if (upper === "PVT") return `Pvt${rest}`;
  return `${upper.charAt(0)}${upper.slice(1).toLowerCase()}${rest}`;
}

export function formatDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // Mixed case strings ("my Optima Secure", "McDonald") and codes with digits ("HDFC123") stay as authored.
  if (/[a-z]/.test(trimmed) || /\d/.test(trimmed)) return trimmed;
  const letters = trimmed.replace(/[^A-Za-z]/g, "");
  if (letters.length < 3 || trimmed !== trimmed.toUpperCase()) return trimmed;
  return trimmed
    .split(/\s+/)
    .map(titleWord)
    .join(" ");
}
