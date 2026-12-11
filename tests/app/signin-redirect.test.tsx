// /signin only redirects to the front door at /, keeping every query key so Google errors, return paths and
// waitlist links that still point at /signin keep working (row F7).
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("redirect"), { digest: `NEXT_REDIRECT;${to}` });
  },
}));

import SignInRoute from "@/app/signin/page";

type Query = Record<string, string | string[] | undefined>;
const redirectDigest = (query: Query) => SignInRoute({ searchParams: Promise.resolve(query) }).then(() => "no redirect", (err: { digest?: string }) => err.digest);

describe("/signin redirect", () => {
  it("carries the return path and waitlist keys to /", async () => {
    expect(await redirectDigest({ next: "/covers/add", email: "a@b.co" })).toBe("NEXT_REDIRECT;/?next=%2Fcovers%2Fadd&email=a%40b.co");
  });

  it("goes to plain / when there is no query", async () => {
    expect(await redirectDigest({})).toBe("NEXT_REDIRECT;/");
  });

  it("keeps both values of a repeated key and drops undefined keys", async () => {
    expect(await redirectDigest({ a: ["1", "2"], gone: undefined })).toBe("NEXT_REDIRECT;/?a=1&a=2");
  });

  it("carries a Google error code", async () => {
    expect(await redirectDigest({ next: "/policies", error: "google_failed" })).toBe("NEXT_REDIRECT;/?next=%2Fpolicies&error=google_failed");
  });
});
