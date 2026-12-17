import { describe, expect, it } from "vitest";
import config from "../../next.config";
import { GET } from "@/app/api/health/route";

async function headersFor(source: string) {
  const rules = await config.headers!();
  return Object.fromEntries(rules.filter((r) => r.source === source).flatMap((r) => r.headers.map((h) => [h.key, h.value])));
}

describe("security headers", () => {
  it("sets the hardening headers on every route", async () => {
    const h = await headersFor("/:path*");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Strict-Transport-Security"]).toContain("max-age=63072000");
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin");
  });

  it("keeps microphone and geolocation for the app and denies the rest", async () => {
    const h = await headersFor("/:path*");
    expect(h["Permissions-Policy"]).toContain("microphone=(self)");
    expect(h["Permissions-Policy"]).toContain("geolocation=(self)");
    expect(h["Permissions-Policy"]).toContain("camera=()");
    expect(h["Permissions-Policy"]).not.toContain("interest-cohort");
  });

  it("CSP is same-origin, blocks framing and plugins", async () => {
    const csp = (await headersFor("/:path*"))["Content-Security-Policy"]!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    // The one wildcard is the Blob store host, for the large-PDF client upload.
    expect(csp.replace("https://*.blob.vercel-storage.com", "")).not.toMatch(/https?:\/\/\*/);
    expect(csp).toContain("connect-src 'self' https://vercel.com https://*.blob.vercel-storage.com");
    // Razorpay Standard Checkout: its script and payment frame only, named hosts, no wildcard.
    expect(csp).toMatch(/script-src [^;]*https:\/\/checkout\.razorpay\.com/);
    expect(csp).toContain("frame-src https://api.razorpay.com https://checkout.razorpay.com");
  });

  it("never caches API responses", async () => {
    expect((await headersFor("/api/:path*"))["Cache-Control"]).toBe("no-store");
  });
});

describe("GET /api/health", () => {
  it("returns ok without touching the backend", async () => {
    const res = GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
