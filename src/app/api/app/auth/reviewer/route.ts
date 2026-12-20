import { handleReviewerLogin } from "@/server/backend/reviewer-login";

// Flag-gated reviewer sign-in (payment-gateway review). Never cache; GET is not a sign-in path.
export const dynamic = "force-dynamic";

export const POST = handleReviewerLogin;

export function GET(): Response {
  return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
}
