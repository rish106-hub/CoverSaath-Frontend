// Prints the REVIEWER_LOGIN_PASSWORD_HASH line for a password given as the first argument.
// Why: the reviewer login stores only a scrypt hash in the environment, never the password itself.
import { randomBytes, scryptSync } from "node:crypto";

const password = process.argv[2];
if (!password) {
  console.error("usage: node scripts/reviewer-hash.mjs <password>");
  process.exit(1);
}
const salt = randomBytes(16);
const key = scryptSync(password, salt, 64);
console.log(`REVIEWER_LOGIN_PASSWORD_HASH=scrypt$${salt.toString("hex")}$${key.toString("hex")}`);
