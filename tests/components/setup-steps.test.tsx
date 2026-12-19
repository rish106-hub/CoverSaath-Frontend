// @vitest-environment jsdom
// F1a: /covers/setup renders the backend's setup v2 step through adapters.setup and sends one contract-shaped answer per step.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AdapterError } from "@/adapters/types";
import { answerIn, setupView, type SetupView } from "@/adapters/setup-contract";
import { POLL_MAX, POLL_MS } from "@/components/covers/wizard-copy";

const h = vi.hoisted(() => ({
  query: "holding=holding-s7-test",
  view: vi.fn(),
  answer: vi.fn(),
  grantConsent: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.query), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/covers/setup" }));
// types.ts re-exports uploads, which lazily imports @vercel/blob; the setup screens never upload, so the module is stubbed.
vi.mock("@/adapters/uploads", () => ({}));
vi.mock("@/adapters", () => ({ adapters: { setup: { view: h.view, answer: h.answer, grantConsent: h.grantConsent } } }));

import { SetupSteps } from "@/components/covers/setup/SetupSteps";

const DIR = "src/adapters/mock/fixtures/holding-setup/v2";
type Fixture = { status: number; body: Record<string, unknown> };
const load = (name: string): Fixture => JSON.parse(readFileSync(join(DIR, name), "utf8"));
const parsed = (name: string): SetupView => setupView.parse(load(name).body);
const err = (code: string) => new AdapterError(code, false);

beforeEach(() => { h.query = "holding=holding-s7-test"; h.view.mockReset(); h.answer.mockReset(); h.grantConsent.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("every v2 fixture renders its own step", () => {
  for (const name of readdirSync(DIR)) {
    it(name, async () => {
      const f = load(name);
      if (f.status !== 200) {
        h.view.mockRejectedValue(err(String((f.body as { code?: string }).code ?? "BACKEND_BAD_RESPONSE")));
        render(<SetupSteps />);
        expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
        return;
      }
      const view = parsed(name);
      h.view.mockResolvedValue(view);
      render(<SetupSteps />);
      expect((await screen.findAllByText(view.prompt)).length).toBeGreaterThan(0);
      expect(h.view).toHaveBeenCalledWith("holding-s7-test");
    });
  }

  it("a view the contract cannot parse shows clear error guidance above Reload and no step or nested main", async () => {
    h.view.mockRejectedValue(err("BACKEND_BAD_RESPONSE"));
    const { container } = render(<SetupSteps />);
    expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.getByRole("alert")).toHaveTextContent("We could not load this setup step right now.");
    expect(container.querySelector("main")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("no holding in the query links to add a policy without rendering main", () => {
    h.query = "";
    const { container } = render(<SetupSteps />);
    expect(container.querySelector("main")).toBeNull();
    expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe("/covers/add");
    expect(h.view).not.toHaveBeenCalled();
  });

  it("the policy step shows the UIN and the something-else edge goes to /covers/add", async () => {
    const view = parsed("confirm-policy-with-uin.json");
    h.view.mockResolvedValue(view);
    render(<SetupSteps />);
    await screen.findByText("SYNTHHLIP00001V012526");
    expect(screen.getByRole("link", { name: "Something else" }).getAttribute("href")).toBe("/covers/add");
    h.answer.mockResolvedValue(parsed("confirm-people.json"));
    fireEvent.click(screen.getByRole("button", { name: "Yes, this is my policy" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledWith("holding-s7-test", { step: "confirm_policy", answers: { choice: "confirm", candidateId: "cand-1" }, inputKind: "tap", ifMatch: 0 }));
  });
});

const row = (name: string) => screen.getByRole("region", { name });
const main = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("answers are one POST with the contract's shape", () => {
  async function mountDeclared() {
    const view = parsed("declared-conditions.json");
    h.view.mockResolvedValue(view);
    render(<SetupSteps />);
    await screen.findByText("Ravi Verma", { selector: "h2, section *" }).catch(() => undefined);
    await screen.findByRole("region", { name: "Ravi Verma" });
    return view;
  }
  const none = (name: string) => fireEvent.click(within(row(name)).getByRole("checkbox", { name: "None" }));
  const PEOPLE = ["Ravi Verma", "Asha Verma", "Kabir Verma", "Sunita Verma"];
  // None on every row except the one a test is working on.
  const noneExcept = (who: string) => { for (const name of PEOPLE) if (name !== who) none(name); };

  it("keeps the listed chip and taps None on every row", async () => {
    await mountDeclared();
    // The backend fixture lists Diabetes for Sunita only: it starts ticked, and None on the same row keeps it as keptListed.
    expect((within(row("Sunita Verma")).getByRole("checkbox", { name: "Diabetes" }) as HTMLInputElement).checked).toBe(true);
    expect((within(row("Ravi Verma")).getByRole("checkbox", { name: "Diabetes" }) as HTMLInputElement).checked).toBe(false);
    for (const who of PEOPLE) none(who);
    h.answer.mockResolvedValue(parsed("ready.json"));
    fireEvent.click(main());
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = { step: "declared_conditions", answers: { members: [
      { rowId: "<rowId:r1>", keptListed: [], added: ["none"] },
      { rowId: "<rowId:r2>", keptListed: [], added: ["none"] },
      { rowId: "<rowId:r3>", keptListed: [], added: ["none"] },
      { rowId: "<rowId:r4>", keptListed: ["diabetes"], added: ["none"] },
    ] }, inputKind: "tap", ifMatch: 1 };
    expect(h.answer).toHaveBeenCalledWith("holding-s7-test", sent);
    expect(answerIn.safeParse(sent).success).toBe(true);
  });

  it("keeps the main button disabled while a row is unanswered", async () => {
    await mountDeclared();
    expect(main().disabled).toBe(true);
    // Sunita's policy-printed chip arrives kept, so her row is answered without a tap (#230); the other three each need one.
    for (const who of PEOPLE.slice(0, 2)) {
      none(who);
      expect(main().disabled).toBe(true);
    }
    none(PEOPLE[2]!);
    expect(main().disabled).toBe(false);
  });

  it("Other with a 2-60 character label sends otherLabel as typed", async () => {
    await mountDeclared();
    noneExcept("Asha Verma");
    fireEvent.click(within(row("Asha Verma")).getByRole("checkbox", { name: "Other" }));
    expect(main().disabled).toBe(true);
    fireEvent.change(within(row("Asha Verma")).getByRole("textbox", { name: "Other condition" }), { target: { value: "Migraine" } });
    expect(main().disabled).toBe(false);
    h.answer.mockResolvedValue(parsed("ready.json"));
    fireEvent.click(main());
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = h.answer.mock.calls[0][1];
    expect(sent.inputKind).toBe("typed");
    expect(sent.answers.members[1]).toEqual({ rowId: "<rowId:r2>", keptListed: [], added: ["other"], otherLabel: "Migraine" });
    expect(answerIn.safeParse(sent).success).toBe(true);
  });

  it("None unticks every other added chip of its row, and another chip unticks None", async () => {
    await mountDeclared();
    const asha = within(row("Asha Verma"));
    const box = (n: string) => asha.getByRole("checkbox", { name: n }) as HTMLInputElement;
    fireEvent.click(box("Hypertension"));
    fireEvent.click(box("Asthma"));
    expect(box("Hypertension").checked && box("Asthma").checked).toBe(true);
    fireEvent.click(box("None"));
    expect(box("Hypertension").checked || box("Asthma").checked).toBe(false);
    expect(box("None").checked).toBe(true);
    fireEvent.click(box("Asthma"));
    expect(box("None").checked).toBe(false);
  });

  const asha = () => within(row("Asha Verma"));
  const chip = (n: string) => asha().getByRole("checkbox", { name: n }) as HTMLInputElement;

  it("Not sure rides with a real condition: added keeps it and notSure is true", async () => {
    await mountDeclared();
    noneExcept("Asha Verma");
    fireEvent.click(chip("Diabetes"));
    fireEvent.click(chip("Not sure"));
    h.answer.mockResolvedValue(parsed("ready.json"));
    fireEvent.click(main());
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = h.answer.mock.calls[0][1];
    expect(sent.answers.members[1]).toEqual({ rowId: "<rowId:r2>", keptListed: [], added: ["diabetes"], notSure: true });
    expect(answerIn.safeParse(sent).success).toBe(true);
  });

  it("ticking None after Not sure clears it and sends no notSure key", async () => {
    await mountDeclared();
    noneExcept("Asha Verma");
    fireEvent.click(chip("Diabetes"));
    fireEvent.click(chip("Not sure"));
    fireEvent.click(chip("None"));
    expect(chip("Not sure").checked).toBe(false);
    h.answer.mockResolvedValue(parsed("ready.json"));
    fireEvent.click(main());
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const member = h.answer.mock.calls[0][1].answers.members[1];
    expect(member).toEqual({ rowId: "<rowId:r2>", keptListed: [], added: ["none"] });
    expect("notSure" in member).toBe(false);
  });

  it("Not sure alone cannot be ticked and does not answer the row", async () => {
    await mountDeclared();
    noneExcept("Asha Verma");
    expect(chip("Not sure").disabled).toBe(true);
    expect(chip("Not sure").checked).toBe(false);
    expect(main().disabled).toBe(true);
  });

  it("Not sure is disabled while only None is ticked", async () => {
    await mountDeclared();
    fireEvent.click(chip("None"));
    expect(chip("Not sure").disabled).toBe(true);
  });

  it("confirm_people needs an action per row and a relation for confirm; the suggestion is preselected", async () => {
    // The backend fixture suggests a relation for every person. One row is built here without a suggestion (value change on the parsed
    // fixture, no new keys) to prove that confirm still needs a relation.
    const view = parsed("confirm-people.json");
    if (view.step !== "confirm_people") throw new Error("fixture");
    view.items[3]!.suggestedRelation = null;
    h.view.mockResolvedValue(view);
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    const radio = (who: string, n: string) => within(row(who)).getByRole("radio", { name: n }) as HTMLInputElement;
    expect(main().disabled).toBe(true);
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma", "Sunita Verma"]) fireEvent.click(radio(who, "Yes, this person is covered"));
    expect(radio("Ravi Verma", "Me").checked).toBe(true);
    expect(radio("Asha Verma", "Spouse").checked).toBe(true);
    expect(radio("Kabir Verma", "Son").checked).toBe(true);
    expect(main().disabled).toBe(true); // Sunita has no suggestion yet
    fireEvent.click(radio("Sunita Verma", "Mother"));
    expect(main().disabled).toBe(false);
    h.answer.mockResolvedValue(parsed("declared-conditions.json"));
    fireEvent.click(main());
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = h.answer.mock.calls[0][1];
    expect(sent).toEqual({ step: "confirm_people", answers: { members: [
      { rowId: "<rowId:r1>", action: "confirm", relationToOwner: "self" },
      { rowId: "<rowId:r2>", action: "confirm", relationToOwner: "spouse" },
      { rowId: "<rowId:r3>", action: "confirm", relationToOwner: "son" },
      { rowId: "<rowId:r4>", action: "confirm", relationToOwner: "mother" },
    ] }, inputKind: "tap", ifMatch: 0 });
    expect(answerIn.safeParse(sent).success).toBe(true);
  });
});

describe("coded errors", () => {
  async function answerAllNone() {
    h.view.mockResolvedValue(parsed("declared-conditions.json"));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma", "Sunita Verma"]) fireEvent.click(within(row(who)).getByRole("checkbox", { name: "None" }));
    fireEvent.click(main());
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
  }

  for (const code of ["SETUP_REVISION_CONFLICT", "SETUP_STEP_INVALID"]) {
    it(`${code} re-reads the step once and shows no error`, async () => {
      h.answer.mockRejectedValue(err(code));
      await answerAllNone();
      await waitFor(() => expect(h.view).toHaveBeenCalledTimes(2));
      expect(screen.queryByText("That did not save. Try again.")).toBeNull();
      expect(h.view).toHaveBeenCalledTimes(2);
    });
  }

  it("SETUP_ANSWER_INVALID keeps the taps and says it did not save", async () => {
    h.answer.mockRejectedValue(err("SETUP_ANSWER_INVALID"));
    await answerAllNone();
    expect(await screen.findByText("That did not save. Try again.")).toBeTruthy();
    expect((within(row("Ravi Verma")).getByRole("checkbox", { name: "None" }) as HTMLInputElement).checked).toBe(true);
  });

  it("CONSENT_REQUIRED on a POST shows the consent card", async () => {
    h.view.mockResolvedValue(parsed("confirm-people.json"));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) fireEvent.click(within(row(who)).getByRole("radio", { name: "Yes, this person is covered" }));
    fireEvent.click(within(row("Sunita Verma")).getByRole("radio", { name: "Not on this policy" }));
    h.answer.mockRejectedValue(err("CONSENT_REQUIRED"));
    fireEvent.click(main());
    expect(await screen.findByRole("button", { name: "Allow" })).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("consent.needed shows the consent card before any person card; Allow grants then re-reads", async () => {
    h.view.mockResolvedValue(parsed("confirm-people-consent-needed.json"));
    h.grantConsent.mockResolvedValue(undefined);
    render(<SetupSteps />);
    const allow = await screen.findByRole("button", { name: "Allow" });
    expect(screen.queryByRole("region", { name: "Ravi Verma" })).toBeNull();
    fireEvent.click(allow);
    await waitFor(() => expect(h.grantConsent).toHaveBeenCalledTimes(1));
    expect(h.grantConsent.mock.calls[0][0]).toBe("holding-s7-test");
    expect(String(h.grantConsent.mock.calls[0][1]).length).toBeGreaterThan(0);
    await waitFor(() => expect(h.view).toHaveBeenCalledTimes(2));
  });
});

describe("wait view", () => {
  it("polls every POLL_MS and stops after POLL_MAX tries", async () => {
    vi.useFakeTimers();
    const view = parsed("wait-running.json");
    h.view.mockResolvedValue(view);
    render(<SetupSteps />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(view.prompt)).toBeTruthy();
    expect(h.view).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
    expect(h.view).toHaveBeenCalledTimes(2);
    // One act per interval: React re-runs the poll effect only when an act flushes, as it does between real timer ticks.
    for (let n = 0; n < POLL_MAX + 5; n += 1) await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
    expect(h.view).toHaveBeenCalledTimes(1 + POLL_MAX);
  });
});

describe("ready step", () => {
  it("shows every summary line and leads to chat and the review", async () => {
    const view = parsed("ready.json");
    if (view.step !== "ready") throw new Error("fixture");
    h.view.mockResolvedValue(view);
    render(<SetupSteps />);
    // One set of lines (D11): the per-person lines, not the summary lines.
    for (const person of view.summary.people) expect(await screen.findByText(person.line)).toBeTruthy();
    for (const line of view.summary.lines) expect(screen.queryByText(line)).toBeNull();
    expect(screen.getByRole("link", { name: "Open chat" }).getAttribute("href")).toBe("/chat?holding=holding-s7-test");
    expect(screen.getByRole("link", { name: "See what we found" }).getAttribute("href")).toBe("/covers/review?holding=holding-s7-test");
  });
});
