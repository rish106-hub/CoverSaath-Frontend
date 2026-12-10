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
