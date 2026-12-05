// Server-only: lists the owner-approved insurer logo files in public/logos as slug -> file name, so the client InsurerTile can show a
// logo without reading the filesystem. Only files named insurer-<slug>.svg|png count; svg wins over png for the same slug.
import { readdirSync } from "node:fs";
import path from "node:path";

const INSURER_FILE = /^insurer-([a-z0-9-]{1,60})\.(svg|png)$/;

export function insurerLogoFiles(): Record<string, string> {
  let names: string[];
  try {
    names = readdirSync(path.join(process.cwd(), "public", "logos"));
  } catch {
    return {};
  }
  const files: Record<string, string> = {};
  for (const name of names.sort()) {
    const m = INSURER_FILE.exec(name);
    if (!m) continue;
    if (files[m[1]] === undefined || m[2] === "svg") files[m[1]] = name;
  }
  return files;
}
