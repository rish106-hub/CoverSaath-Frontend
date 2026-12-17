// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// N4 onboarding step 1 is blocked until the box is ticked and the POST resolved; N5 the app shell shows the card only when GET says attested: false.
let me: { status: string; me?: { source: string; owner: { displayName: string } } };
const REAL = { status: "ready", me: { source: "backend", owner: { displayName: "Asha" } } };
const DEMO = { status: "ready", me: { source: "mock", owner: { displayName: "Asha" } } };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/home" }));
vi.mock("@/components/shell/useMe", () => ({ useMe: () => ({ state: me, retry: vi.fn() }), invalidateMe: vi.fn() }));
vi.mock("@/adapters", () => ({ adapters: { onboarding: { get: async () => null, save: async () => undefined } } }));
vi.mock("@/components/shell/AppSidebar", () => ({ AppSidebar: () => null }));
vi.mock("@/components/shell/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("@/components/agent", () => ({ AgentProvider: ({ children }: { children: unknown }) => <>{children as never}</>, AgentLayer: () => null, HeaderMic: () => null, AskBar: () => null, useAgent: () => ({ setPaletteOpen: vi.fn(), open: vi.fn(), view: "closed" }) }));

import { OnboardingFlow } from "@/components/onboarding/Flow";
import { AppShell } from "@/components/shell/AppShell";

type Sent = { method: string; body: unknown };
let sent: Sent[];
let attested: boolean;
let releasePost: (() => void) | null;
let postOk: boolean;

beforeEach(() => {
  sent = [];
  attested = false;
  postOk = true;
  releasePost = null;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    expect(url).toBe("/api/app/attestation");
    const method = init.method ?? "GET";
    sent.push({ method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    if (method === "GET") return Promise.resolve(new Response(JSON.stringify({ ok: true, attested }), { status: 200 }));
    return new Promise<Response>((resolve) => {
      releasePost = () => resolve(new Response(JSON.stringify({ ok: postOk, attested: postOk }), { status: postOk ? 200 : 502 }));
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const nextButton = () => screen.getByRole("button", { name: "Read it" }) as HTMLButtonElement;

describe("N4 onboarding step 1", () => {
  it("keeps next disabled until the box is ticked and the POST has resolved", async () => {
    me = REAL;
    render(<OnboardingFlow slug="add" />);
    const box = (await screen.findByRole("checkbox", { name: "I am 18 or older" })) as HTMLInputElement;
    expect(nextButton().disabled).toBe(true);
    const cont = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    expect(cont.disabled).toBe(true); // nothing to send before the box is ticked
    fireEvent.click(box);
    expect(nextButton().disabled).toBe(true); // ticked is not enough
    fireEvent.click(cont);
    await waitFor(() => expect(sent.filter((s) => s.method === "POST")).toEqual([{ method: "POST", body: { surface: "onboarding" } }]));
    expect(nextButton().disabled).toBe(true); // POST still in flight
    await act(async () => releasePost!());
    await waitFor(() => expect(nextButton().disabled).toBe(false));
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("stays blocked and says so when the POST fails", async () => {
    me = REAL;
    postOk = false;
    render(<OnboardingFlow slug="add" />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "I am 18 or older" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(releasePost).not.toBeNull());
    await act(async () => releasePost!());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(nextButton().disabled).toBe(true);
  });
  it("does not ask a person who has already attested", async () => {
    me = REAL;
    attested = true;
    render(<OnboardingFlow slug="add" />);
    await waitFor(() => expect(nextButton().disabled).toBe(false));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(sent.every((s) => s.method === "GET")).toBe(true);
  });
  it("demo sessions are never asked and make no call", () => {
    me = DEMO;
    render(<OnboardingFlow slug="add" />);
    expect(nextButton().disabled).toBe(false);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it("only the first step is gated", async () => {
    me = REAL;
    render(<OnboardingFlow slug="people" />);
    expect((screen.getByRole("button", { name: "Looks right" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("N5 app shell card", () => {
  it("shows a blocking card only when the backend says attested: false, and closes it after Continue", async () => {
    me = REAL;
    render(<AppShell pathname="/home"><p>page</p></AppShell>);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "I am 18 or older" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(releasePost).not.toBeNull());
    expect(sent.find((s) => s.method === "POST")!.body).toEqual({ surface: "settings" });
    await act(async () => releasePost!());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("shows nothing when attested", async () => {
    me = REAL;
    attested = true;
    render(<AppShell pathname="/home"><p>page</p></AppShell>);
    await waitFor(() => expect(sent).toHaveLength(1));
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("shows nothing for a demo session and never calls the BFF", async () => {
    me = DEMO;
    render(<AppShell pathname="/home"><p>page</p></AppShell>);
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it("fails closed when the check returns an HTTP error and closes after Continue", async () => {
    me = REAL;
    let calls = 0;
    vi.stubGlobal("fetch", (_url: string, init: RequestInit = {}) => {
      calls += 1;
      if ((init.method ?? "GET") === "GET") return Promise.resolve(new Response("{}", { status: 502 }));
      return Promise.resolve(new Response(JSON.stringify({ ok: true, attested: true }), { status: 200 }));
    });
    render(<AppShell pathname="/home"><p>page</p></AppShell>);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "I am 18 or older" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls).toBe(2);
  });
  it("fails closed when the check rejects due to a network error", async () => {
    me = REAL;
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    render(<AppShell pathname="/home"><p>page</p></AppShell>);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
  });
  it("traps Tab focus inside the dialog and marks sibling shell content inert until attested", async () => {
    me = REAL;
    const { container } = render(<AppShell pathname="/home"><button type="button">Outside</button></AppShell>);
    const dialog = await screen.findByRole("dialog");
    const shell = container.firstElementChild as HTMLElement;
    expect(shell.hasAttribute("inert")).toBe(true);

    const box = screen.getByRole("checkbox", { name: "I am 18 or older" });
    const cont = screen.getByRole("button", { name: "Continue" });
    expect(document.activeElement).toBe(box);

    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(box);

    fireEvent.click(box);
    expect((cont as HTMLButtonElement).disabled).toBe(false);
    cont.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cont);

    fireEvent.click(cont);
    await waitFor(() => expect(releasePost).not.toBeNull());
    await act(async () => releasePost!());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(shell.hasAttribute("inert")).toBe(false);
  });
});
