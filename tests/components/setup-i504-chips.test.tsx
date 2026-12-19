// @vitest-environment jsdom
// I504 frontend: keyed condition chips pre-ticked from the policy, the already-told list, and the ready step's "Review conditions" reopen.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setupView, type SetupView } from "@/adapters/setup-contract";

const h = vi.hoisted(() => ({ view: vi.fn(), answer: vi.fn(), grantConsent: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("holding=holding-i504"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/covers/setup" }));
vi.mock("@/adapters/uploads", () => ({}));
vi.mock("@/adapters", () => ({ adapters: { setup: { view: h.view, answer: h.answer, grantConsent: h.grantConsent } } }));

import { SetupSteps } from "@/components/covers/setup/SetupSteps";

const DIR = "src/adapters/mock/fixtures/holding-setup/v2";
const body = (name: string): any => JSON.parse(readFileSync(join(DIR, name), "utf8")).body;
const parsed = (b: unknown): SetupView => setupView.parse(b);

/** The backend fixture with one member whose policy prints two unmapped lines ("other:" keys) and one kept:false id-keyed line. */
function declaredWithOthers(): unknown {
  const b = body("declared-conditions.json");
  b.items = [{
    ...b.items[3],
    listed: [
      { conditionId: "other", key: "other:gout", kept: true, label: "Gout", page: 2 },
      { conditionId: "other", key: "other:psoriasis", kept: true, label: "Psoriasis", page: 2 },
      { conditionId: "diabetes", key: "diabetes", kept: false, label: "Diabetes", page: 2 },
    ],
    listedDetail: [{ code: "SECRET_MACHINE_CODE", text: "Printed on page 2 of the schedule." }],
    alreadyTold: [{ conditionId: "thyroid", label: "Thyroid" }],
  }];
  return b;
}

beforeEach(() => { h.view.mockReset(); h.answer.mockReset(); h.grantConsent.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("E37 keyed chips", () => {
  it("two other: items are two chips; unticking one sends only the other key", async () => {
    h.view.mockResolvedValue(parsed(declaredWithOthers()));
    h.answer.mockResolvedValue(parsed(body("ready.json")));
    render(<SetupSteps />);
    const gout = (await screen.findByRole("checkbox", { name: "Gout" })) as HTMLInputElement;
    const psoriasis = screen.getByRole("checkbox", { name: "Psoriasis" }) as HTMLInputElement;
    const diabetes = screen.getAllByRole("checkbox", { name: "Diabetes" })[0] as HTMLInputElement;
    expect(gout.checked).toBe(true);
    expect(psoriasis.checked).toBe(true);
    expect(diabetes.checked).toBe(false);
    fireEvent.click(gout);
    expect(gout.checked).toBe(false);
    expect(psoriasis.checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "None" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalled());
    const sent = h.answer.mock.calls[0]![1];
    expect(sent.answers.members[0].keptListed).toEqual(["other:psoriasis"]);
  });

  it("#230: a kept pre-ticked chip alone enables Save and sends an empty added list", async () => {
    h.view.mockResolvedValue(parsed(declaredWithOthers()));
    h.answer.mockResolvedValue(parsed(body("ready.json")));
    render(<SetupSteps />);
    await screen.findByRole("checkbox", { name: "Gout" });
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(h.answer).toHaveBeenCalled());
    const sent = h.answer.mock.calls[0]![1];
    expect(sent.answers.members[0].keptListed).toEqual(["other:gout", "other:psoriasis"]);
    expect(sent.answers.members[0].added).toEqual([]);
  });

  it("#230: with every pre-ticked chip unticked and no tap, Save stays off", async () => {
    h.view.mockResolvedValue(parsed(declaredWithOthers()));
    render(<SetupSteps />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Gout" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Psoriasis" }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows detail text and the already-told list, never the detail code", async () => {
    h.view.mockResolvedValue(parsed(declaredWithOthers()));
    const { container } = render(<SetupSteps />);
    expect(await screen.findByText("Printed on page 2 of the schedule.")).toBeTruthy();
    expect(screen.getByText("Already told us")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toContain("Thyroid");
    expect(container.innerHTML).not.toContain("SECRET_MACHINE_CODE");
  });
});

describe("E38 review conditions", () => {
  it("the ready view shows a button per person; a click reopens that person and renders the declared step", async () => {
    h.view.mockResolvedValue(parsed(body("ready.json")));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: declaredWithOthers() }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SetupSteps />);
    const buttons = await screen.findAllByRole("button", { name: "Review conditions" });
    expect(buttons).toHaveLength(4);
    fireEvent.click(buttons[0]!);
    expect(await screen.findByRole("checkbox", { name: "Gout" })).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/app/covers/holdings/holding-i504/setup/reopen");
    expect(JSON.parse(String(init.body))).toEqual({ rowId: "<rowId:r1>", ifMatch: 3 });
    expect((screen.getAllByRole("checkbox", { name: "Diabetes" })[0] as HTMLInputElement).checked).toBe(false);
  });

  it("a stale revision re-reads the step instead of showing an error", async () => {
    h.view.mockResolvedValue(parsed(body("ready.json")));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "SETUP_REVISION_CONFLICT" }), { status: 409 })));
    render(<SetupSteps />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Review conditions" }))[0]!);
    await waitFor(() => expect(h.view).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("E40 old backend view", () => {
  it("no key/kept/reviewLabel: chips keyed by conditionId, all ticked, no review button", async () => {
    const b = body("declared-conditions.json");
    b.items = [{ ...b.items[3], listed: [{ conditionId: "diabetes", label: "Diabetes", page: 2 }, { conditionId: "thyroid", label: "Thyroid", page: 2 }] }];
    h.view.mockResolvedValue(parsed(b));
    render(<SetupSteps />);
    const diabetes = (await screen.findAllByRole("checkbox", { name: "Diabetes" }))[0] as HTMLInputElement;
    expect(diabetes.checked).toBe(true);
    expect((screen.getAllByRole("checkbox", { name: "Thyroid" })[0] as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText("Already told us")).toBeNull();
    cleanup();

    const ready = body("ready.json");
    for (const p of ready.summary.people) delete p.reviewLabel;
    h.view.mockResolvedValue(parsed(ready));
    render(<SetupSteps />);
    expect(await screen.findByRole("link", { name: "Open chat" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review conditions" })).toBeNull();
  });
});
