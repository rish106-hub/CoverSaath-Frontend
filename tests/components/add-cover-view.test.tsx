// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: nav.replace }), usePathname: () => "/covers/add" }));
vi.mock("@/adapters", async () => {
  const { mockCovers } = await import("@/adapters/mock/covers");
  return { adapters: { covers: mockCovers, reference: { products: async () => ({ products: [] }) }, members: { list: async () => [], add: async (input: { name: string; relation: string }) => ({ id: "member-1", name: input.name, relation: input.relation, ageYears: null, isOwner: false, isYou: false }) } } };
});
vi.hoisted(() => { process.env.NEXT_PUBLIC_ADAPTERS = "mock"; });

import { AddCoverView } from "@/components/covers/AddCoverView";
import { mockCovers, setMockCreationIssue } from "@/adapters/mock/covers";
import { mockUploads } from "@/adapters/mock/uploads";

const pdf = (name: string) => new File([new Uint8Array(8)], name, { type: "application/pdf" });
afterEach(() => { cleanup(); vi.restoreAllMocks(); nav.replace.mockReset(); });

async function pastConsent() {
  fireEvent.click(await screen.findByRole("button", { name: "Yes, read my policy" }));
  await screen.findByTestId("policy-type");
}

describe("add a cover page", () => {
  it("takes the cover type, then one schedule, and has no terms slot", async () => {
    const link = vi.spyOn(mockCovers, "linkDocument");
    const up = vi.spyOn(mockCovers, "uploadDocument");
    render(<AddCoverView />);
    await pastConsent();
    expect(screen.getByRole("heading", { name: "Drop your policy PDF here." })).toBeInTheDocument();
    expect((screen.getByTestId("policy-type") as HTMLSelectElement).value).toBe("personal_health");
    expect(screen.getByRole("button", { name: "Choose PDF" })).toBeEnabled();
    expect(screen.queryByTestId("terms-input")).toBeNull();
    expect(screen.queryByText(/Add this after your schedule is in/)).toBeNull();
    expect(screen.queryByText(/terms and conditions/i)).toBeNull();
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    await screen.findByRole("heading", { name: "Which plan is this?" });
    expect(up).toHaveBeenCalledTimes(1);
    expect(up).toHaveBeenCalledWith(expect.anything(), expect.any(String), "policy_schedule", "personal_health", expect.any(Function));
    expect(link).not.toHaveBeenCalled();
  });
  it("says it is reading the schedule while it works", async () => {
    let release: (v: { documentId: string }) => void = () => {};
    vi.spyOn(mockCovers, "uploadDocument").mockImplementation(() => new Promise((r) => { release = r; }));
    render(<AddCoverView />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("policy-type"), { target: { value: "personal_health" } });
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    expect(await screen.findByText(/Reading the pages/)).toBeInTheDocument();
    release({ documentId: "doc-never" });
  });
  it("a failed holding shows a clear failed state with no retry of the same file", async () => {
    vi.spyOn(mockCovers, "uploadDocument").mockResolvedValue({ documentId: "doc-failed" });
    setMockCreationIssue("doc-failed", "failed");
    render(<AddCoverView />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("policy-type"), { target: { value: "personal_health" } });
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("We could not read this one.");
    expect(screen.getByRole("button", { name: "Choose another PDF" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    setMockCreationIssue("doc-failed", null);
  });
  it("checks the insurer's terms on confirm, then sends the household to setup for the holding", async () => {
    render(<AddCoverView />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("policy-type"), { target: { value: "personal_health" } });
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    await screen.findByRole("heading", { name: "Which plan is this?" });
    fireEvent.click(screen.getByRole("radio", { name: /Example Health Plan 01/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Yes, it is/ }));
    expect(screen.getByText(/Checking your insurer.s terms/)).toBeInTheDocument();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledTimes(1));
    expect(nav.replace.mock.calls[0]![0]).toMatch(/^\/covers\/setup\?holding=holding-mock-/);
  });
});

describe("plan picker insurer logo", () => {
  const HDFC_SLUG = "hdfc-ergo-general-insurance-company-ltd";
  async function toPlanStep(candidates: { candidateId: string; insurerName: string; productName: string; rank: number }[], files: Record<string, string>) {
    const real = mockCovers.candidates.bind(mockCovers);
    vi.spyOn(mockCovers, "candidates").mockImplementation(async (id) => ({ ...(await real(id)), candidates }));
    const view = render(<AddCoverView logoFiles={files} />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("policy-type"), { target: { value: "personal_health" } });
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    await screen.findByRole("heading", { name: "Which plan is this?" });
    return view;
  }
  it("shows the logo for a known insurer with a file and none for an unknown one", async () => {
    const { container } = await toPlanStep([
      { candidateId: "c1", insurerName: "HDFC ERGO General Insurance Company Ltd.", productName: "Plan One", rank: 1 },
      { candidateId: "c2", insurerName: "Example Insurer", productName: "Plan Two", rank: 2 },
    ], { [HDFC_SLUG]: `insurer-${HDFC_SLUG}.svg` });
    const imgs = container.querySelectorAll('[role="radiogroup"] img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe(`/logos/insurer-${HDFC_SLUG}.svg`);
    expect(imgs[0].closest("label")?.textContent).toContain("Plan One");
  });
  it("shows no image when no file is approved", async () => {
    const { container } = await toPlanStep([{ candidateId: "c1", insurerName: "HDFC ERGO General Insurance Company Ltd.", productName: "Plan One", rank: 1 }], {});
    expect(container.querySelector('[role="radiogroup"] img')).toBeNull();
  });
});


describe("plan step defaults and honesty", () => {
  async function toPlanStep(candidates: { candidateId: string; insurerName: string; productName: string; rank: number }[]) {
    const real = mockCovers.candidates.bind(mockCovers);
    vi.spyOn(mockCovers, "candidates").mockImplementation(async (id) => ({ ...(await real(id)), candidates }));
    render(<AddCoverView />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("policy-type"), { target: { value: "personal_health" } });
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    await screen.findByRole("heading", { name: "Which plan is this?" });
  }
  it("picks a lone candidate on render, so the main button is ready", async () => {
    await toPlanStep([{ candidateId: "c1", insurerName: "Example Insurer", productName: "Plan One", rank: 1 }]);
    expect(await screen.findByRole("radio", { name: /Plan One/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Yes, it is Example Insurer – Plan One" })).toBeEnabled();
  });
  it("does not pick when there are two candidates", async () => {
    await toPlanStep([
      { candidateId: "c1", insurerName: "Example Insurer", productName: "Plan One", rank: 1 },
      { candidateId: "c2", insurerName: "Example Insurer", productName: "Plan Two", rank: 2 },
    ]);
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Choose a plan" })).toBeDisabled();
  });
  it("does not pick the lone candidate again once the person opens Something else", async () => {
    await toPlanStep([{ candidateId: "c1", insurerName: "Example Insurer", productName: "Plan One", rank: 1 }]);
    await screen.findByRole("button", { name: /^Yes, it is/ });
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    expect(await screen.findByRole("button", { name: "Choose a plan" })).toBeDisabled();
  });
  it("tells the person the cover details were not all read when that step failed", async () => {
    vi.spyOn(mockCovers, "uploadDocument").mockResolvedValue({ documentId: "doc-sf", busy: false });
    vi.spyOn(mockCovers, "holdingFor").mockResolvedValue("holding-sf");
    vi.spyOn(mockCovers, "candidates").mockResolvedValue({ holdingId: "holding-sf", profileVersion: 1, candidates: [
      { candidateId: "c1", insurerName: "Example Insurer", productName: "Plan One", rank: 1 },
      { candidateId: "c2", insurerName: "Example Insurer", productName: "Plan Two", rank: 2 },
    ] });
    vi.spyOn(mockUploads, "list").mockResolvedValue({
      consent: true, largeUpload: false, policyType: "personal_health",
      documents: [{ id: "doc-sf", kind: "policy_schedule", sizeBytes: 10, uploadedAt: null, note: "STRUCTURING_FAILED", busy: false, steps: { uploaded: "done", scanned: "done", reading: "done", structured: "failed" } }],
    } as unknown as Awaited<ReturnType<typeof mockUploads.list>>);
    render(<AddCoverView />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    await screen.findByRole("heading", { name: "Which plan is this?" });
    const line = await screen.findByText("We couldn't read all your cover details this time. You can carry on; you'll be able to check them later.");
    expect(line).toHaveAttribute("role", "status");
  });
  it("tells the person the cover details were not all read when the reading provider is down", async () => {
    vi.spyOn(mockCovers, "uploadDocument").mockResolvedValue({ documentId: "doc-sf", busy: false });
    vi.spyOn(mockCovers, "holdingFor").mockResolvedValue("holding-sf");
    vi.spyOn(mockCovers, "candidates").mockResolvedValue({ holdingId: "holding-sf", profileVersion: 1, candidates: [
      { candidateId: "c1", insurerName: "Example Insurer", productName: "Plan One", rank: 1 },
      { candidateId: "c2", insurerName: "Example Insurer", productName: "Plan Two", rank: 2 },
    ] });
    vi.spyOn(mockUploads, "list").mockResolvedValue({
      consent: true, largeUpload: false, policyType: "personal_health",
      documents: [{ id: "doc-sf", kind: "policy_schedule", sizeBytes: 10, uploadedAt: null, note: "STRUCTURING_PROVIDER_DOWN", busy: false, steps: { uploaded: "done", scanned: "done", reading: "done", structured: "failed" } }],
    } as unknown as Awaited<ReturnType<typeof mockUploads.list>>);
    render(<AddCoverView />);
    await screen.findByTestId("policy-type");
    fireEvent.change(screen.getByTestId("schedule-input"), { target: { files: [pdf("schedule.pdf")] } });
    await screen.findByRole("heading", { name: "Which plan is this?" });
    const line = await screen.findByText("We couldn't read all your cover details this time. You can carry on; you'll be able to check them later.");
    expect(line).toHaveAttribute("role", "status");
  });
  it("shows no such line when the cover details were read", async () => {
    await toPlanStep([{ candidateId: "c1", insurerName: "Example Insurer", productName: "Plan One", rank: 1 }]);
    expect(screen.queryByText(/couldn't read all your cover details/)).toBeNull();
  });
});

describe("wizard top bar on narrow screens", () => {
  it("hides the wordmark under 1024px so the stepper never overlaps the logo", () => {
    // jsdom has no layout, so the rule itself is checked.
    const css = readFileSync("src/components/covers/wizard.module.css", "utf8");
    expect(css).toMatch(/@media \(max-width: 1023px\) \{[\s\S]*?\.topStart a > span \{ display: none; \}/);
  });
});
