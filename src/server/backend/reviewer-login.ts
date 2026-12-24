import "server-only";
import { scryptSync, timingSafeEqual } from "node:crypto";
import { AppError, runtime, writeSession } from "./index";
import { GOOGLE_ISSUER } from "./google";
import { isSecureRequest } from "./cookie-policy";
import { clientIp, demoNoteFailure, demoRateLimited } from "./demo";

/**
 * Email + password sign-in for one fixed reviewer account (payment-gateway domain review).
 * Why it exists: the reviewer cannot use Google or an e-mail link, so they need one set of test credentials.
 * It is off unless REVIEWER_LOGIN_ENABLED is exactly "true" and the e-mail and password hash are set; it then
 * issues a normal session through the same backend identity-session call as Google sign-in, so the backend
 * (not this file) decides what the reviewer account can see. Only a scrypt hash is configured, never the password.
 * Eight wrong tries from one address in ten minutes pause sign-in there, best effort per server process.
 */

const REVIEWER_SUBJECT = "knowvia-reviewer-razorpay";
const REVIEWER_DISPLAY_NAME = "Razorpay Reviewer";
const LANDING_PATH = "/covers/add";
const MAX_EMAIL = 254;
const MAX_PASSWORD = 128;

type ReviewerEnv = Record<string, string | undefined>;
type ReviewerSetup = { email: string; passwordHash: string };

const normalizeEmail = (value: string): string => value.trim().toLowerCase();

/** Returns the reviewer setup only when the flag is exactly "true" and both other values are set. */
export function reviewerEnabled(env: ReviewerEnv = process.env): ReviewerSetup | null {
  if (env.REVIEWER_LOGIN_ENABLED !== "true") return null;
  const email = normalizeEmail(env.REVIEWER_LOGIN_EMAIL ?? "");
  const passwordHash = (env.REVIEWER_LOGIN_PASSWORD_HASH ?? "").trim();
  if (!email || !passwordHash) return null;
  return { email, passwordHash };
}

/** Hash format: "scrypt$<salt hex 16 bytes>$<key hex 64 bytes>". Any other shape is a mismatch, never a throw. */
export function verifyPassword(password: string, hash: string): boolean {
  const parts = hash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, saltHex, keyHex] = parts;
  if (!/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{128}$/i.test(keyHex)) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const go = (location: string): Response => new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
const notFound = (): Response => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });

/** True when a form on another site posted here: the browser names its origin and it is not this host. */
function crossSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** POST /api/app/auth/reviewer: check the form credentials, then start a normal session. */
export async function handleReviewerLogin(req: Request): Promise<Response> {
  const setup = reviewerEnabled();
  if (!setup) return notFound();
  if (crossSite(req)) return notFound();

  // Checked before the password hash, which is slow by design and would otherwise run on every guess.
  const ip = clientIp(req.headers);
  const limitKey = ip ? `reviewer:${ip}` : null;
  if (demoRateLimited(limitKey)) return go("/reviewer?error=2");

  let email = "";
  let password = "";
  try {
    const form = await req.formData();
    const rawEmail = form.get("email");
    const rawPassword = form.get("password");
    if (typeof rawEmail === "string") email = rawEmail;
    if (typeof rawPassword === "string") password = rawPassword;
  } catch {
    return go("/reviewer?error=1");
  }
  if (!email || !password || email.length > MAX_EMAIL || password.length > MAX_PASSWORD) return go("/reviewer?error=1");

  // Both checks always run so a wrong e-mail and a wrong password cost the same time.
  const passwordOk = verifyPassword(password, setup.passwordHash);
  const emailOk = normalizeEmail(email) === setup.email;
  if (!passwordOk || !emailOk) {
    demoNoteFailure(limitKey);
    return go("/reviewer?error=1");
  }

  try {
    const { config, client } = runtime();
    const signedIn = await client.identitySession({ issuer: GOOGLE_ISSUER, subject: REVIEWER_SUBJECT, displayName: REVIEWER_DISPLAY_NAME, contactEmail: setup.email });
    const exp = Math.min(Date.parse(signedIn.expiresAt) || Date.now() + 86_400_000, Date.now() + 7 * 86_400_000);
    const secure = isSecureRequest({ host: req.headers.get("host") ?? new URL(req.url).host, forwardedProto: req.headers.get("x-forwarded-proto") });
    await writeSession({ t: signedIn.token, h: signedIn.householdId, m: signedIn.memberId, ...(signedIn.adultUserId ? { a: signedIn.adultUserId } : {}), exp }, config.cookieSecret, secure);
    console.info("reviewer_login outcome=signed_in household=%s", signedIn.householdId);
    return go(LANDING_PATH);
  } catch (e) {
    console.warn("reviewer_login outcome=backend_error code=%s", e instanceof AppError ? e.code : "unknown");
    return go("/reviewer?error=2");
  }
}
