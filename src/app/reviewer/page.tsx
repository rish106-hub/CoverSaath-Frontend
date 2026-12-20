import { notFound } from "next/navigation";
import { reviewerEnabled } from "@/server/backend/reviewer-login";

// Sign-in page for the payment-gateway reviewer. Not linked from anywhere; 404 unless the reviewer flag is fully configured.
export const dynamic = "force-dynamic";

export default async function ReviewerPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!reviewerEnabled()) notFound();
  const { error } = await searchParams;
  return (
    <main style={{ maxWidth: 360, margin: "64px auto", padding: 16, fontSize: 18 }}>
      <h1>Reviewer sign-in</h1>
      {error === "1" && <p role="alert">Wrong email or password.</p>}
      {error === "2" && <p role="alert">Sign-in is unavailable. Try again later.</p>}
      <form method="post" action="/api/app/auth/reviewer">
        <p>
          <label>
            Email
            <br />
            <input name="email" type="email" autoComplete="username" required maxLength={254} />
          </label>
        </p>
        <p>
          <label>
            Password
            <br />
            <input name="password" type="password" autoComplete="current-password" required maxLength={128} />
          </label>
        </p>
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
