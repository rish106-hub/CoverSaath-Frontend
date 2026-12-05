// @vitest-environment jsdom
// RM3 gap close on the setup screens (#346 T2): job rows, insurer tile, provenance lines, Skip first on the optional step,
// one set of ready lines, and zero typing on the mandatory path. Views are parsed backend fixtures with values changed only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerIn, setupView, type SetupView } from "@/adapters/setup-contract";

const h = vi.hoisted(() => ({ view: vi.fn(), answer: vi.fn(), grantConsent: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("holding=holding-rm3"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/covers/setup" }));
vi.mock("@/adapters/uploads", () => ({}));
vi.mock("@/adapters", () => ({ adapters: { setup: { view: h.view, answer: h.answer, grantConsent: h.grantConsent } } }));

import { SetupSteps } from "@/components/covers/setup/SetupSteps";

const DIR = "src/adapters/mock/fixtures/holding-setup/v2";
type Body = Record<string, unknown> & { items?: Array<Record<string, unknown>>; jobs?: Record<string, string>; summary?: Record<string, unknown> };
const raw = (name: string): Body => JSON.parse(readFileSync(join(DIR, name), "utf8")).body;
const parse = (b: Body): SetupView => setupView.parse(b);
const withJobs = (b: Body, jobs: Record<string, string>): Body => ({ ...b, jobs });

beforeEach(() => { h.view.mockReset(); h.answer.mockReset(); h.grantConsent.mockReset(); });
afterEach(() => { cleanup(); });

const showJobs = () => screen.queryAllByRole("status").map((n) => n.textContent ?? "").join(" | ");

describe("job rows (E12, E13)", () => {
  it("the running wait view shows both rows", async () => {
    h.view.mockResolvedValue(parse(raw("wait-running.json")));
    render(<SetupSteps />);
    await screen.findByText("Reading your policy");
    expect(showJobs()).toContain("Getting your insurer's wording: on its way");
  });

  it("the queued wait view shows the queued reading line", async () => {
    h.view.mockResolvedValue(parse(raw("wait-queued.json")));
    render(<SetupSteps />);
    await screen.findByText("Reading your policy: about to start");
  });

  it("wording failed shows its failure line and off hides the row", async () => {
    h.view.mockResolvedValue(parse(withJobs(raw("confirm-people.json"), { reading: "done", wording: "failed" })));
    const first = render(<SetupSteps />);
    await screen.findByText("Insurer wording not available yet");
    first.unmount();
    h.view.mockResolvedValue(parse(withJobs(raw("confirm-people.json"), { reading: "done", wording: "off" })));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    expect(screen.queryByText(/insurer's wording|Insurer wording/i)).toBeNull();
  });

  it("wording done shows Insurer wording ready on the conditions step", async () => {
    h.view.mockResolvedValue(parse(raw("declared-conditions.json")));
    render(<SetupSteps />);
    await screen.findByText("Insurer wording ready");
    expect(screen.queryByText(/Reading your policy/)).toBeNull();
  });

  it("no rows on the policy step or the ready step", async () => {
    h.view.mockResolvedValue(parse(withJobs(raw("confirm-policy-with-uin.json"), { reading: "running", wording: "running" })));
    const first = render(<SetupSteps />);
    await screen.findByRole("button", { name: "Yes, this is my policy" });
    expect(showJobs()).toBe("");
    first.unmount();
    h.view.mockResolvedValue(parse(withJobs(raw("ready.json"), { reading: "running", wording: "failed" })));
    render(<SetupSteps />);
    await screen.findByRole("link", { name: "Open chat" });
    expect(showJobs()).toBe("");
  });

  it("the read_failed fallback has no reading row and no Policy read text", async () => {
    h.view.mockResolvedValue(parse(raw("confirm-people-fallback-read-failed.json")));
    render(<SetupSteps />);
    await screen.findByRole("button", { name: "Save" });
    expect(screen.queryByText(/Reading your policy/)).toBeNull();
    expect(screen.queryByText(/Policy read/)).toBeNull();
  });
});

describe("insurer tile on the policy step (D8)", () => {
  it("shows the insurer name tile when no logo file is approved", async () => {
    h.view.mockResolvedValue(parse(raw("confirm-policy-with-uin.json")));
    const { container } = render(<SetupSteps />);
    await screen.findByRole("button", { name: "Yes, this is my policy" });
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText("Synthetic Insurer").length).toBeGreaterThan(0);
  });

  it("shows the approved logo file when the page passes one", async () => {
    h.view.mockResolvedValue(parse(raw("confirm-policy-with-uin.json")));
    const { container } = render(<SetupSteps logoFiles={{ "synthetic-insurer": "insurer-synthetic-insurer.svg" }} />);
    await screen.findByRole("button", { name: "Yes, this is my policy" });
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/logos/insurer-synthetic-insurer.svg");
  });
});

describe("provenance lines (E16, E17)", () => {
  it("people card shows page and age band when set, and declared card shows the listed page", async () => {
    const body = raw("confirm-people.json");
    body.items = body.items!.map((i, n) => (n === 0 ? { ...i, page: 2, ageBand: "31-45" } : i));
    h.view.mockResolvedValue(parse(body));
    const first = render(<SetupSteps />);
    const card = await screen.findByRole("region", { name: "Ravi Verma" });
    expect(within(card).getByText("From your policy, page 2")).toBeTruthy();
    expect(within(card).getByText("Age 31-45")).toBeTruthy();
    first.unmount();
    h.view.mockResolvedValue(parse(raw("declared-conditions.json")));
    render(<SetupSteps />);
    const sunita = await screen.findByRole("region", { name: "Sunita Verma" });
    expect(within(sunita).getByText("Read from your policy, page 1")).toBeTruthy();
  });

  it("null page and null age band render no line", async () => {
    const body = raw("confirm-people.json");
    body.items = body.items!.map((i) => ({ ...i, page: null, ageBand: null }));
    h.view.mockResolvedValue(parse(body));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    expect(screen.queryByText(/From your policy|^Age /)).toBeNull();
  });

  it("declared card with no listed page renders no page line", async () => {
    const body = raw("declared-conditions.json");
    body.items = body.items!.map((i) => ({ ...i, listed: (i.listed as Array<Record<string, unknown>>).map((l) => ({ ...l, page: null })) }));
    h.view.mockResolvedValue(parse(body));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Sunita Verma" });
    expect(screen.queryByText(/Read from your policy/)).toBeNull();
  });
});

describe("optional step (E3, E4)", () => {
  const mount = async () => {
    h.view.mockResolvedValue(parse(raw("other-conditions.json")));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
  };

  it("Skip is the first button and primary, Save is outline and disabled with nothing picked", async () => {
    await mount();
    const buttons = screen.getAllByRole("button");
    expect(buttons[0].textContent).toBe("Skip");
    expect(buttons[0].getAttribute("data-ctl")).toBe("primary");
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.getAttribute("data-ctl")).toBe("outline");
    expect(save.disabled).toBe(true);
  });

  it("one tap on Skip sends exactly {choice:skip} as a tap", async () => {
    await mount();
    h.answer.mockResolvedValue(parse(raw("ready.json")));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = h.answer.mock.calls[0][1];
    expect(sent.answers).toEqual({ choice: "skip" });
    expect(sent.inputKind).toBe("tap");
    expect(answerIn.safeParse(sent).success).toBe(true);
  });

  it("Save enables after a chip and stays disabled for Other with no label", async () => {
    await mount();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    const ravi = within(screen.getByRole("region", { name: "Ravi Verma" }));
    fireEvent.click(ravi.getByRole("checkbox", { name: "Other" }));
    expect(save.disabled).toBe(true);
    fireEvent.click(ravi.getByRole("checkbox", { name: "Diabetes" }));
    expect(save.disabled).toBe(true);
    fireEvent.change(ravi.getByRole("textbox", { name: "Other condition" }), { target: { value: "Migraine" } });
    expect(save.disabled).toBe(false);
  });
});

describe("ready (E18)", () => {
  it("shows each person line once and not the summary lines", async () => {
    const body = raw("ready.json");
    h.view.mockResolvedValue(parse(body));
    render(<SetupSteps />);
    await screen.findByRole("link", { name: "Open chat" });
    const people = (body.summary as { people: Array<{ line: string }> }).people;
    for (const p of people) expect(screen.getAllByText(p.line)).toHaveLength(1);
    for (const l of (body.summary as { lines: string[] }).lines) expect(screen.queryByText(l)).toBeNull();
  });

  it("falls back to the summary lines when people is empty", async () => {
    const body = raw("ready.json");
    body.summary = { ...body.summary, people: [] };
    h.view.mockResolvedValue(parse(body));
    render(<SetupSteps />);
    await screen.findByRole("link", { name: "Open chat" });
    for (const l of (body.summary as { lines: string[] }).lines) expect(screen.getAllByText(l)).toHaveLength(1);
  });
});

describe("zero typing and input kind (E1, E1b, E2)", () => {
  const radio = (who: string, name: string) => fireEvent.click(within(screen.getByRole("region", { name: who })).getByRole("radio", { name }));

  it("the mandatory path has no textbox and every draft is a tap", async () => {
    h.view.mockResolvedValueOnce(parse(raw("confirm-policy-with-uin.json")));
    render(<SetupSteps />);
    h.answer.mockResolvedValueOnce(parse(raw("confirm-people.json")));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, this is my policy" }));
    await screen.findByRole("region", { name: "Ravi Verma" });
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) radio(who, "Yes, this person is covered");
    radio("Sunita Verma", "Not on this policy");
    h.answer.mockResolvedValueOnce(parse(raw("declared-conditions.json")));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("region", { name: "Sunita Verma" });
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma", "Sunita Verma"]) fireEvent.click(within(screen.getByRole("region", { name: who })).getByRole("checkbox", { name: "None" }));
    h.answer.mockResolvedValueOnce(parse(raw("ready.json")));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("link", { name: "Open chat" });
    expect(h.answer).toHaveBeenCalledTimes(3);
    for (const call of h.answer.mock.calls) expect(call[1].inputKind).toBe("tap");
  });

  it("a household pick with no typing is sent as typed with added", async () => {
    h.view.mockResolvedValue(parse(raw("confirm-people-fallback-none-found.json")));
    render(<SetupSteps />);
    const card = await screen.findByRole("region", { name: "Ravi Verma" });
    fireEvent.click(within(card).getByRole("checkbox", { name: "Ravi Verma" }));
    fireEvent.click(within(card).getByRole("radio", { name: "Me" }));
    h.answer.mockResolvedValue(parse(raw("declared-conditions.json")));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    const sent = h.answer.mock.calls[0][1];
    expect(sent.inputKind).toBe("typed");
    expect(sent.answers.added).toEqual([{ name: "Ravi Verma", relationToOwner: "self" }]);
    expect(answerIn.safeParse(sent).success).toBe(true);
  });

  it("Fix the name, Add a person and an Other label each send typed", async () => {
    h.view.mockResolvedValue(parse(raw("confirm-people.json")));
    const first = render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) radio(who, "Yes, this person is covered");
    radio("Sunita Verma", "Not on this policy");
    fireEvent.click(within(screen.getByRole("region", { name: "Ravi Verma" })).getByRole("button", { name: "Fix the name" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Fix the name/ }), { target: { value: "Ravi V Verma" } });
    h.answer.mockResolvedValue(parse(raw("declared-conditions.json")));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    expect(h.answer.mock.calls[0][1].inputKind).toBe("typed");
    first.unmount();

    h.answer.mockReset();
    h.view.mockResolvedValue(parse(raw("confirm-people.json")));
    const second = render(<SetupSteps />);
    await screen.findByRole("region", { name: "Ravi Verma" });
    for (const who of ["Ravi Verma", "Asha Verma", "Kabir Verma"]) radio(who, "Yes, this person is covered");
    radio("Sunita Verma", "Not on this policy");
    fireEvent.click(screen.getByRole("button", { name: "Add a person" }));
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Meera Verma" } });
    fireEvent.click(screen.getAllByRole("radio", { name: "Spouse" }).at(-1)!);
    h.answer.mockResolvedValue(parse(raw("declared-conditions.json")));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    expect(h.answer.mock.calls[0][1].inputKind).toBe("typed");
    second.unmount();

    h.answer.mockReset();
    h.view.mockResolvedValue(parse(raw("declared-conditions.json")));
    render(<SetupSteps />);
    await screen.findByRole("region", { name: "Sunita Verma" });
    for (const who of ["Ravi Verma", "Kabir Verma", "Sunita Verma"]) fireEvent.click(within(screen.getByRole("region", { name: who })).getByRole("checkbox", { name: "None" }));
    const asha = screen.getByRole("region", { name: "Asha Verma" });
    fireEvent.click(within(asha).getByRole("checkbox", { name: "Other" }));
    fireEvent.change(within(asha).getByRole("textbox", { name: "Other condition" }), { target: { value: "Migraine" } });
    h.answer.mockResolvedValue(parse(raw("ready.json")));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.answer).toHaveBeenCalledTimes(1));
    expect(h.answer.mock.calls[0][1].inputKind).toBe("typed");
  });
});
