// @vitest-environment jsdom
// Front door at /: one primary action, Soon providers, sample card, trust strings, signed-in redirect (rows F1-F4, F8, F9).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const replace = vi.fn();
const push = vi.fn();
const adapterState = vi.hoisted(() => ({ usingBackend: false, googleSignIn: true }));
const meState = vi.hoisted(() => ({ status: "loading" as "loading" | "ready" | "signed-out" }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }), usePathname: () => "/" }));
vi.mock("@/adapters", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/adapters")>();
  return {
    ...real,
    get usingBackend() { return adapterState.usingBackend; },
    get googleSignIn() { return adapterState.googleSignIn; },
  };
});
vi.mock("@/components/shell/useMe", () => ({
  invalidateMe: vi.fn(),
  useMe: () => ({ state: meState.status === "ready" ? { status: "ready", me: {} } : { status: meState.status }, retry: vi.fn() }),
}));

import { FrontDoor } from "@/components/frontdoor";
import { ThemeProvider } from "@/components/theme";
import { FRONT_DOOR_TRUST } from "@/lib/privacy-notice";

function setUrl(search: string) {
  window.history.replaceState(null, "", search ? `/?${search}` : "/");
}
const door = () => render(<ThemeProvider><FrontDoor /></ThemeProvider>);

beforeEach(() => {
  adapterState.usingBackend = false;
  adapterState.googleSignIn = true;
  meState.status = "loading";
  setUrl("");
  // jsdom has no Web Animations API; Saathi plays its poses through Element.animate.
  (Element.prototype as unknown as { animate: unknown }).animate = () => ({ cancel: () => undefined });
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never;
});
afterEach(() => { delete (Element.prototype as unknown as { animate?: unknown }).animate; cleanup(); replace.mockClear(); push.mockClear(); });

describe("front door", () => {
  it("F1 shows exactly one Continue with Google control and keeps the trial panel closed", () => {
    door();
    expect(screen.getAllByRole("button", { name: /Continue with Google/ })).toHaveLength(1);
    expect(screen.queryByLabelText("Your name")).toBeNull();
    expect(screen.getByRole("button", { name: /Try it without an account/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("F2 Microsoft and Apple are inert Soon buttons", () => {
    door();
    for (const name of ["Microsoft Soon", "Apple Soon"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(button);
    }
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("F3 sample rows appear only after a person is picked", () => {
    door();
    expect(screen.queryByText("Covered after 2-year wait (ended Mar 2026)")).toBeNull();
    expect(screen.getByText("This is a sample")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Maa" }));
    expect(screen.getByRole("button", { name: "Maa" })).toHaveAttribute("aria-pressed", "true");
    const group = screen.getByRole("group", { name: /who is covered for cataract surgery/ });
    expect(within(group.parentElement!).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("Covered after 2-year wait (ended Mar 2026)")).toBeInTheDocument();
    expect(screen.getAllByText("Page 11")).toHaveLength(1);
  });

  it("F3 number keys pick the nth chip while focus is in the group", () => {
    door();
    fireEvent.keyDown(screen.getByRole("button", { name: "Maa" }), { key: "2" });
    expect(screen.getByRole("button", { name: "Papa" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Waiting: the 2-year wait ends Jun 2027")).toBeInTheDocument();
  });

  it("F4 the trial button opens the name and email form without a second Google button", () => {
    door();
    const trial = screen.getByRole("button", { name: /Try it without an account/ });
    fireEvent.click(trial);
    expect(trial).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Your name")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Continue with Google/ })).toHaveLength(1);
    fireEvent.click(trial);
    expect(screen.queryByLabelText("Your name")).toBeNull();
  });

  it("mock Google sign-in goes to /welcome", async () => {
    door();
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/welcome"));
  });

  it("shows the Google failure message once, from the URL error key", () => {
    setUrl("error=google_failed&next=%2Fpolicies");
    door();
    expect(screen.getAllByText("Google sign-in didn’t complete. Try again.")).toHaveLength(1);
  });

  it("F8 backend: a signed-in visitor is sent to /home or the return path", () => {
    adapterState.usingBackend = true;
    meState.status = "ready";
    door();
    expect(replace).toHaveBeenCalledWith("/home");
  });

  it("F8 backend: a waitlist hand-off (?email=) or a Google error is never redirected", () => {
    adapterState.usingBackend = true;
    meState.status = "ready";
    setUrl("email=a%40b.co");
    door();
    expect(replace).not.toHaveBeenCalledWith("/home");
    cleanup();
    setUrl("error=google_failed");
    door();
    expect(replace).not.toHaveBeenCalledWith("/home");
  });

  it("F8 backend: an unknown ?error= value does not trap a signed-in visitor", () => {
    adapterState.usingBackend = true;
    meState.status = "ready";
    setUrl("error=foo");
    door();
    expect(replace).toHaveBeenCalledWith("/home");
  });

  it("F8 mock mode never redirects, even though the mock me() is signed in", () => {
    meState.status = "ready";
    door();
    expect(replace).not.toHaveBeenCalled();
  });

  it("backend without Google configured shows Google as Soon and opens the trial panel", () => {
    adapterState.usingBackend = true;
    adapterState.googleSignIn = false;
    door();
    expect(screen.getByRole("button", { name: /Continue with Google Soon/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("Your name")).toBeInTheDocument();
  });

  it("backend with Google configured renders a link to the Google route", () => {
    adapterState.usingBackend = true;
    door();
    expect(screen.getByRole("link", { name: /Continue with Google/ })).toHaveAttribute("href", "/api/app/auth/google");
  });

  it("F4 a waitlist hand-off URL opens the trial panel at load", () => {
    setUrl("email=a%40b.co&name=Asha");
    door();
    expect(screen.getByRole("button", { name: /Try it without an account/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("F9 renders every trust string and keeps the literals out of FrontDoor.tsx", () => {
    const { container } = door();
    const text = container.textContent ?? "";
    for (const value of [FRONT_DOOR_TRUST.promise, FRONT_DOOR_TRUST.howItWorksTitle, FRONT_DOOR_TRUST.howItWorks, ...FRONT_DOOR_TRUST.chips]) {
      expect(text).toContain(value);
    }
    const source = readFileSync("src/components/frontdoor/FrontDoor.tsx", "utf8");
    for (const value of [FRONT_DOOR_TRUST.promise, FRONT_DOOR_TRUST.howItWorks, ...FRONT_DOOR_TRUST.chips]) {
      expect(source).not.toContain(value);
    }
  });

  it("F9 invents no quote or statistic under src/components/frontdoor", () => {
    const dir = "src/components/frontdoor";
    for (const file of readdirSync(dir)) {
      const source = readFileSync(join(dir, file), "utf8");
      expect(source, file).not.toContain("M., 29");
      expect(source, file).not.toContain("14%");
    }
  });
});
