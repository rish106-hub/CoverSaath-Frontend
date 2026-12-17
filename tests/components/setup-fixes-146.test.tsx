// @vitest-environment jsdom
// #146 review fixes: holding switch race, people step dead end, item set change after a conflict, Other chip without its edge,
// Reload after a failed re-read, and Reload after the poll limit.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AdapterError } from "@/adapters/types";
import { answerIn, setupView, type SetupView } from "@/adapters/setup-contract";
import { POLL_MAX, POLL_MS } from "@/components/covers/wizard-copy";

const h = vi.hoisted(() => ({
  query: "holding=holding-a",
  view: vi.fn(),
  answer: vi.fn(),
  grantConsent: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.query), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/covers/setup" }));
vi.mock("@/adapters/uploads", () => ({}));
vi.mock("@/adapters", () => ({ adapters: { setup: { view: h.view, answer: h.answer, grantConsent: h.grantConsent } } }));

import { SetupSteps } from "@/components/covers/setup/SetupSteps";

const DIR = "src/adapters/mock/fixtures/holding-setup/v2";
const raw = (name: string): Record<string, unknown> => JSON.parse(readFileSync(join(DIR, name), "utf8")).body;
const parse = (body: unknown): SetupView => setupView.parse(body);
const err = (code: string) => new AdapterError(code, false);
const row = (name: string) => screen.getByRole("region", { name });
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };

beforeEach(() => { h.query = "holding=holding-a"; h.view.mockReset(); h.answer.mockReset(); h.grantConsent.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("A: switching holding", () => {
  it("a late reply for the old holding never replaces the new holding's step", async () => {
    const a = deferred<SetupView>();
    const b = deferred<SetupView>();
    h.view.mockImplementation((id: string) => (id === "holding-a" ? a.promise : b.promise));
    const { rerender, container } = render(<SetupSteps />);
    h.query = "holding=holding-b";
    rerender(<SetupSteps />);
    await act(async () => { b.resolve(parse(raw("confirm-people.json"))); });
    await screen.findByRole("region", { name: "Sunita Verma" });
    await act(async () => { a.resolve(parse(raw("declared-conditions.json"))); });
    expect(container.querySelector("[data-step]")?.getAttribute("data-step")).toBe("confirm_people");
    expect(screen.getByRole("region", { name: "Sunita Verma" })).toBeTruthy();
  });
});

describe("B: people step without an add-person edge", () => {
  it("a fallback view with no add_person edge shows Reload and no household checkbox", async () => {
    const body = { ...raw("confirm-people-fallback-none-found.json"), edgeOptions: [] };
    h.view.mockResolvedValue(parse(body));
    render(<SetupSteps />);
    expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(h.view).toHaveBeenCalledTimes(2));
  });

  it("with the edge, picking a household member and a relation enables Save and sends added", async () => {
    h.view.mockResolvedValue(parse(raw("confirm-people-fallback-none-found.json")));
    render(<SetupSteps />);
    const card = await screen.findByRole("region", { name: "Ravi Verma" });
    fireEvent.click(within(card).getByRole("checkbox", { name: "Ravi Verma" }));
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(card).getByRole("radio", { name: "Me" }));
    expect(save.disabled).toBe(false);
    h.answer.mockResolvedValue(parse(raw("declared-conditions.json")));
    fireEvent.click(save);
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = h.answer.mock.calls[0][1];
    expect(sent.answers).toEqual({ members: [], added: [{ name: "Ravi Verma", relationToOwner: "self" }] });
    expect(answerIn.safeParse(sent).success).toBe(true);
  });
});

describe("C: item set changes after a revision conflict", () => {
  it("optional conditions start fresh from the new rows and send only them", async () => {
    const first = raw("other-conditions.json") as { items: Array<Record<string, unknown>> } & Record<string, unknown>;
    const second = { ...first, revision: 4, items: [{ ...first.items[0], rowId: "row-r2", memberId: "member-r2", displayName: "Asha Verma", relationToOwner: "spouse" }] };
    h.view.mockResolvedValueOnce(parse(first)).mockResolvedValueOnce(parse(second));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    fireEvent.click(within(row("Ravi Verma")).getByRole("checkbox", { name: "Diabetes" }));
    h.answer.mockRejectedValueOnce(err("SETUP_REVISION_CONFLICT"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("region", { name: "Asha Verma" });
    expect(screen.queryByRole("region", { name: "Ravi Verma" })).toBeNull();
    h.answer.mockResolvedValueOnce(parse(raw("ready.json")));
    fireEvent.click(within(row("Asha Verma")).getByRole("checkbox", { name: "Diabetes" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(2));
    const sent = h.answer.mock.calls[1][1];
    expect(sent).toEqual({ step: "other_conditions", answers: { choice: "save", members: [{ rowId: "row-r2", conditions: ["diabetes"] }] }, inputKind: "tap", ifMatch: 4 });
    expect(answerIn.safeParse(sent).success).toBe(true);
  });
});

describe("D: Other chip without its edge", () => {
  it("optional conditions hide Other when the row has no other edge", async () => {
    const body = raw("other-conditions.json") as { items: Array<Record<string, unknown>> } & Record<string, unknown>;
    h.view.mockResolvedValue(parse({ ...body, items: body.items.map((i) => ({ ...i, edgeOptions: [] })) }));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    expect(within(row("Ravi Verma")).queryByRole("checkbox", { name: "Other" })).toBeNull();
    fireEvent.click(within(row("Ravi Verma")).getByRole("checkbox", { name: "Diabetes" }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("declared conditions hide Other when the row has no other edge", async () => {
    const body = raw("declared-conditions.json") as { items: Array<Record<string, unknown>> } & Record<string, unknown>;
    h.view.mockResolvedValue(parse({ ...body, items: body.items.map((i) => ({ ...i, edgeOptions: [] })) }));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    expect(within(row("Ravi Verma")).queryByRole("checkbox", { name: "Other" })).toBeNull();
    expect(within(row("Ravi Verma")).getByRole("checkbox", { name: "Diabetes" })).toBeTruthy();
  });

  it("with the edge, Other still shows on both steps", async () => {
    h.view.mockResolvedValue(parse(raw("declared-conditions.json")));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    expect(within(row("Asha Verma")).getByRole("checkbox", { name: "Other" })).toBeTruthy();
  });
});

describe("E: failed re-read", () => {
  it("keeps the step on screen and shows Reload, which reads again", async () => {
    h.view.mockResolvedValueOnce(parse(raw("declared-conditions.json"))).mockRejectedValueOnce(err("BACKEND_UNREACHABLE"));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma", "Sunita Verma"]) fireEvent.click(within(row(who)).getByRole("checkbox", { name: "None" }));
    h.answer.mockRejectedValueOnce(err("SETUP_REVISION_CONFLICT"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const reload = await screen.findByRole("button", { name: "Reload" });
    expect(screen.getByRole("region", { name: "Ravi Verma" })).toBeTruthy();
    h.view.mockResolvedValueOnce(parse(raw("ready.json")));
    fireEvent.click(reload);
    await waitFor(() => expect(h.view).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reload" })).toBeNull());
  });
});

describe("F: poll limit", () => {
  it("shows Reload after POLL_MAX tries; Reload reads again and polls again", async () => {
    vi.useFakeTimers();
    h.view.mockResolvedValue(parse(raw("wait-running.json")));
    render(<SetupSteps />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    for (let n = 0; n < POLL_MAX + 3; n += 1) await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
    expect(h.view).toHaveBeenCalledTimes(1 + POLL_MAX);
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(h.view).toHaveBeenCalledTimes(2 + POLL_MAX);
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
    expect(h.view).toHaveBeenCalledTimes(3 + POLL_MAX);
  });
});
