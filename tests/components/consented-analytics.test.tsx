// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { act, cleanup, render } from "@testing-library/react";

// G1: analytics render only on granted consent. G2: the root layout holds no analytics of its own.

vi.mock("@vercel/analytics/next", () => ({ Analytics: () => <i data-testid="vercel-analytics" /> }));
vi.mock("@vercel/speed-insights/next", () => ({ SpeedInsights: () => <i data-testid="vercel-speed-insights" /> }));
vi.mock("next/script", () => ({ default: (p: { src: string; "data-cf-beacon"?: string }) => createElement("script", { "data-testid": "cf-beacon", src: p.src, "data-cf-beacon": p["data-cf-beacon"] }) }));

import { ConsentedAnalytics } from "@/components/analytics/ConsentedAnalytics";

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const answer = (analytics: unknown, ok = true) => vi.fn(async () => new Response(JSON.stringify({ ok: true, analytics }), { status: ok ? 200 : 500 }));
const emit = (choice: string) => act(() => { window.dispatchEvent(new CustomEvent("knowvia:analytics-consent", { detail: choice })); });
const present = (c: HTMLElement) => ({
  vercel: !!c.ownerDocument.querySelector('[data-testid="vercel-analytics"]'),
  speed: !!c.ownerDocument.querySelector('[data-testid="vercel-speed-insights"]'),
  cf: [...c.ownerDocument.querySelectorAll("script")].some((s) => (s.getAttribute("src") ?? "").includes("cloudflareinsights")),
});
const reload = vi.fn();

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  reload.mockReset();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("G1 ConsentedAnalytics", () => {
  it("asks the consent route with the app header and no-store, and renders nothing while denied", async () => {
    const f = answer("denied");
    vi.stubGlobal("fetch", f);
    const { container } = render(<ConsentedAnalytics />);
    await flush();
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith("/api/app/analytics/consent", { headers: { "x-knowvia-app": "1" }, cache: "no-store" });
    expect(present(container)).toEqual({ vercel: false, speed: false, cf: false });
  });
  it("renders Vercel, Speed Insights and the Cloudflare beacon when granted in production", async () => {
    vi.stubGlobal("fetch", answer("granted"));
    const { container } = render(<ConsentedAnalytics />);
    await flush();
    expect(present(container)).toEqual({ vercel: true, speed: true, cf: true });
    expect(document.querySelector('[data-testid="cf-beacon"]')?.getAttribute("data-cf-beacon")).toContain("token");
  });
  it("leaves out the Cloudflare beacon outside production", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubGlobal("fetch", answer("granted"));
    const { container } = render(<ConsentedAnalytics />);
    await flush();
    expect(present(container)).toEqual({ vercel: true, speed: true, cf: false });
  });
  it("renders nothing when the fetch rejects, answers an error status or returns an unexpected body", async () => {
    for (const f of [vi.fn(async () => { throw new Error("offline"); }), answer("granted", false), answer("maybe"), vi.fn(async () => new Response("not json", { status: 200 }))]) {
      vi.stubGlobal("fetch", f);
      const { container, unmount } = render(<ConsentedAnalytics />);
      await flush();
      expect(present(container)).toEqual({ vercel: false, speed: false, cf: false });
      unmount();
    }
  });
  it("starts rendering when the granted event arrives, and reloads on denied only after it rendered", async () => {
    vi.stubGlobal("fetch", answer("denied"));
    const { container } = render(<ConsentedAnalytics />);
    await flush();
    emit("denied");
    expect(reload).not.toHaveBeenCalled(); // nothing was running, nothing to stop
    emit("granted");
    expect(present(container).vercel).toBe(true);
    emit("denied");
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("a denied event that lands before a slow mount fetch answers granted keeps everything out", async () => {
    let release: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { release = resolve; })));
    const { container } = render(<ConsentedAnalytics />);
    emit("denied");
    await act(async () => { release(new Response(JSON.stringify({ ok: true, analytics: "granted" }), { status: 200 })); await new Promise((r) => setTimeout(r, 0)); });
    expect(present(container)).toEqual({ vercel: false, speed: false, cf: false });
    expect(reload).not.toHaveBeenCalled();
  });
  it("reloads when denied arrives after the first answer granted", async () => {
    vi.stubGlobal("fetch", answer("granted"));
    render(<ConsentedAnalytics />);
    await flush();
    emit("denied");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("G2 root layout", () => {
  it("holds no Cloudflare beacon, no SpeedInsights or Analytics import; it mounts ConsentedAnalytics", () => {
    const src = readFileSync("src/app/layout.tsx", "utf8");
    expect(src).not.toMatch(/cloudflareinsights/i);
    expect(src).not.toMatch(/SpeedInsights/);
    expect(src).not.toMatch(/@vercel\/(analytics|speed-insights)/);
    expect(src).not.toMatch(/import\s*\{[^}]*\bAnalytics\b[^}]*\}/);
    expect(src).toMatch(/<ConsentedAnalytics \/>/);
  });
});
