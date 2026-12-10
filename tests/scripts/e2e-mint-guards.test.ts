import { describe, expect, it } from "vitest";
import { assertMintAllowed } from "../../scripts/e2e/mint-guards";

const LOCAL = "http://127.0.0.1:8797";

describe("assertMintAllowed", () => {
  it.each([
    ["sslip host", {}, "http://13-236-62-19.sslip.io"],
    ["production fly host", {}, "https://knowvia-api.fly.dev"],
    ["prod segment even when allow-listed", { E2E_BACKEND_ALLOWLIST: "api.prod.example" }, "https://api.prod.example"],
    ["sslip host even when allow-listed", { E2E_BACKEND_ALLOWLIST: "13-236-62-19.sslip.io" }, "http://13-236-62-19.sslip.io"],
    ["VERCEL set", { VERCEL: "1" }, LOCAL],
    ["VERCEL_ENV set", { VERCEL_ENV: "preview" }, LOCAL],
    ["NODE_ENV production", { NODE_ENV: "production" }, LOCAL],
    ["COOKIE_SECURE set", { COOKIE_SECURE: "1" }, LOCAL],
    ["https APP_ORIGIN", { APP_ORIGIN: "https://x" }, LOCAL],
    ["fly host with trailing dot allow-listed", { E2E_BACKEND_ALLOWLIST: "knowvia-api.fly.dev." }, "http://knowvia-api.fly.dev."],
    ["sslip host with trailing dot allow-listed", { E2E_BACKEND_ALLOWLIST: "x.sslip.io." }, "http://x.sslip.io."],
    ["bare sslip apex allow-listed", { E2E_BACKEND_ALLOWLIST: "sslip.io" }, "http://sslip.io"],
    ["fly host allow-listed", { E2E_BACKEND_ALLOWLIST: "knowvia-api.fly.dev" }, "http://knowvia-api.fly.dev"],
    ["ftp protocol", {}, "ftp://127.0.0.1"],
    ["javascript protocol", {}, "javascript://localhost/%0a"],
    ["uppercase HTTPS APP_ORIGIN", { APP_ORIGIN: "HTTPS://x" }, LOCAL],
    ["padded https APP_ORIGIN", { APP_ORIGIN: " https://x" }, LOCAL],
    ["unparseable APP_ORIGIN", { APP_ORIGIN: "not a url" }, LOCAL],
    ["empty COOKIE_SECURE", { COOKIE_SECURE: "" }, LOCAL],
    ["mixed-case NODE_ENV", { NODE_ENV: "Production" }, LOCAL],
    ["userinfo trick", {}, "http://127.0.0.1@evil.com"],
    ["ipv4-mapped ipv6", {}, "http://[::ffff:127.0.0.1]"],
    ["unspecified address", {}, "http://0.0.0.0"],
    ["other loopback address", {}, "http://127.0.0.2"],
    ["host not allow-listed", {}, "https://example.com"],
  ])("refuses %s", (_name, env, origin) => {
    expect(() => assertMintAllowed(env, origin)).toThrow(/^MINT_REFUSED: /);
  });

  it("allows loopback and allow-listed staging", () => {
    expect(() => assertMintAllowed({}, LOCAL)).not.toThrow();
    expect(() => assertMintAllowed({}, "http://localhost:8797")).not.toThrow();
    expect(() => assertMintAllowed({}, "http://[::1]:8797")).not.toThrow();
    expect(() => assertMintAllowed({ E2E_BACKEND_ALLOWLIST: "staging.example" }, "https://staging.example")).not.toThrow();
  });
});
