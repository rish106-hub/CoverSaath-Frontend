// @vitest-environment jsdom
// Claim preparation questions on the policy page and the cashless taps on the hospital list. Hidden unless features.claimPrep is on.
// The adapters call the same-origin BFF with fetch (mode mocked on); the fetch stub plays the backend's reviewed catalogue.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/adapters/mode", () => ({ useBackend: true }));
const flag = vi.hoisted(() => ({ claimPrep: true }));
vi.mock("@/adapters/features", () => ({ features: flag, FEATURE_REASON: {} }));

import { ClaimPrep, CashlessPrompt } from "@/components/cover-real/ClaimPrep";

type Call = { url: string; method: string; body: unknown };
let calls: Call[];
let replies: Record<string, { status: number; body: unknown }>;

// Wording below is test data standing in for the backend catalogue; the component must render whatever the GET returns.
const option = (id: string, en: string) => ({ id, label: { en } });
const catalogue = {
  "q.one": { id: "q.one", prompt: { en: "PROMPT-ONE from the backend" }, why: { en: "WHY-ONE from the backend" }, input: { kind: "single_choice", options: [option("a", "Alpha"), option("not_sure", "Not sure")] } },
  "q.many": { id: "q.many", prompt: { en: "PROMPT-MANY from the backend" }, input: { kind: "multi_choice_chips", options: [option("x", "Ex"), option("y", "Why"), option("other", "Other")] } },
};
const QUESTIONS = { catalogueVersion: "v-test", holdingId: "h1", questions: [{ questionId: "q.one" }, { questionId: "q.many" }, { questionId: "q.missing" }], catalogue: { ...catalogue, "q.missing": null } };

beforeEach(() => {
  calls = [];
  replies = {
    "GET /api/app/covers/holdings/h1/claim-questions": { status: 200, body: { data: QUESTIONS } },
    "POST /api/app/covers/holdings/h1/claim-answers": { status: 200, body: { data: { questionId: "q.one", status: "user_confirmed", stored: true } } },
    "POST /api/app/covers/holdings/h1/cashless-answers": { status: 200, body: { data: { stored: true, count: 1 } } },
  };
  flag.claimPrep = true;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";
    calls.push({ url, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const r = replies[`${method} ${url}`] ?? { status: 404, body: { code: "NOT_FOUND" } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const HOSPITALS = [{ id: "hosp-1", name: "Example Hospital One" }, { id: "hosp-2", name: "Example Hospital Two" }];

describe("claim prep is hidden unless the flag is on", () => {
  const surfaces: [string, () => React.ReactElement][] = [
    ["policy page claim questions", () => <ClaimPrep holdingId="h1" />],
    ["hospital cashless chips", () => <CashlessPrompt holdingId="h1" hospitals={HOSPITALS} />],
  ];
  for (const [name, make] of surfaces) {
    it(`${name}: nothing renders and nothing is fetched when off`, async () => {
      flag.claimPrep = false;
      const { container } = render(make());
      await new Promise((r) => setTimeout(r, 20));
      expect(container.textContent).toBe("");
      expect(calls).toHaveLength(0);
    });
  }
});

describe("claim questions", () => {
  it("renders the prompts and options the backend sent, and skips an entry it did not send", async () => {
    render(<ClaimPrep holdingId="h1" />);
    await screen.findByText("PROMPT-ONE from the backend");
    expect(screen.getByText("WHY-ONE from the backend")).toBeInTheDocument();
    expect(screen.getByText("PROMPT-MANY from the backend")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not sure" })).toBeInTheDocument();
  });

  it("changes with the response: no hard-coded question text", async () => {
    replies["GET /api/app/covers/holdings/h1/claim-questions"] = { status: 200, body: { data: { ...QUESTIONS, questions: [{ questionId: "q.one" }], catalogue: { "q.one": { ...catalogue["q.one"], prompt: { en: "A DIFFERENT PROMPT" } } } } } };
    render(<ClaimPrep holdingId="h1" />);
    await screen.findByText("A DIFFERENT PROMPT");
    expect(screen.queryByText(/PROMPT-ONE/)).toBeNull();
  });

  it("a single-choice tap posts that option with the catalogue version from the GET, then the question goes", async () => {
    render(<ClaimPrep holdingId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Alpha" }));
    await waitFor(() => expect(screen.queryByText("PROMPT-ONE from the backend")).toBeNull());
    expect(calls.find((c) => c.method === "POST")).toMatchObject({ url: "/api/app/covers/holdings/h1/claim-answers", body: { questionId: "q.one", optionIds: ["a"], catalogueVersion: "v-test" } });
    expect(screen.getByText("PROMPT-MANY from the backend")).toBeInTheDocument();
  });

  it("a multi-choice question posts all picked options on Save", async () => {
    render(<ClaimPrep holdingId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Ex" }));
    fireEvent.click(screen.getByRole("button", { name: "Why" }));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ questionId: "q.many", optionIds: ["x", "y"], catalogueVersion: "v-test" });
  });

  it("a 403 CONSENT_REQUIRED keeps the question and points to the consent step", async () => {
    replies["POST /api/app/covers/holdings/h1/claim-answers"] = { status: 403, body: { code: "CONSENT_REQUIRED" } };
    render(<ClaimPrep holdingId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Alpha" }));
    const link = await screen.findByRole("link", { name: "Continue setup" });
    expect(link).toHaveAttribute("href", "/covers/setup?holding=h1");
    expect(screen.getByText("PROMPT-ONE from the backend")).toBeInTheDocument();
  });

  it("Not sure (stored false) keeps the question open and shows no Saved line", async () => {
    replies["POST /api/app/covers/holdings/h1/claim-answers"] = { status: 200, body: { data: { questionId: "q.one", status: "unknown", stored: false, followupsActivated: [] } } };
    render(<ClaimPrep holdingId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Not sure" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(screen.getByText("PROMPT-ONE from the backend")).toBeInTheDocument();
    expect(screen.queryByText(/Saved/)).toBeNull();
  });

  it("an answer that activates follow-ups asks the backend for the questions again", async () => {
    replies["POST /api/app/covers/holdings/h1/claim-answers"] = { status: 200, body: { data: { questionId: "q.one", status: "user_confirmed", stored: true, followupsActivated: ["q.next"] } } };
    render(<ClaimPrep holdingId="h1" />);
    await screen.findByText("PROMPT-ONE from the backend");
    replies["GET /api/app/covers/holdings/h1/claim-questions"] = { status: 200, body: { data: { ...QUESTIONS, questions: [{ questionId: "q.next" }], catalogue: { "q.next": { ...catalogue["q.one"], id: "q.next", prompt: { en: "FOLLOW-UP prompt" } } } } } };
    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    await screen.findByText("FOLLOW-UP prompt");
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
  });

  it("renders nothing when no question is open", async () => {
    replies["GET /api/app/covers/holdings/h1/claim-questions"] = { status: 200, body: { data: { ...QUESTIONS, questions: [], catalogue: {} } } };
    const { container } = render(<ClaimPrep holdingId="h1" />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe("");
  });
});

describe("cashless chips", () => {
  it("each hospital has the two chips and a tap posts its network id, not its name", async () => {
    render(<CashlessPrompt holdingId="h1" hospitals={HOSPITALS} />);
    expect(screen.getAllByRole("button", { name: "Cashless worked here" })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Had to pay" })[1]!);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ url: "/api/app/covers/holdings/h1/cashless-answers", body: { hospital: { networkHospitalId: "hosp-2" }, cashless: false } });
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Had to pay" })[1]).toHaveAttribute("aria-pressed", "true"));
  });

  it("is collapsed by default so it takes one line from the hospital list's fitted height", () => {
    const { container } = render(<CashlessPrompt holdingId="h1" hospitals={HOSPITALS} />);
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toMatch(/Tell us how it went/);
  });

  it("hides the chips for a hospital id the backend would refuse", () => {
    render(<CashlessPrompt holdingId="h1" hospitals={[{ id: "hosp-1", name: "Good Id Hospital" }, { id: "has space", name: "Bad Id Hospital" }, { id: "../x", name: "Path Hospital" }]} />);
    expect(screen.getByText("Good Id Hospital")).toBeInTheDocument();
    expect(screen.queryByText("Bad Id Hospital")).toBeNull();
    expect(screen.queryByText("Path Hospital")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Had to pay" })).toHaveLength(1);
  });

  it("renders nothing when no hospital has a usable id", () => {
    const { container } = render(<CashlessPrompt holdingId="h1" hospitals={[{ id: "bad id", name: "Bad" }]} />);
    expect(container.textContent).toBe("");
  });

  it("a 403 CONSENT_REQUIRED is shown with the consent link", async () => {
    replies["POST /api/app/covers/holdings/h1/cashless-answers"] = { status: 403, body: { code: "CONSENT_REQUIRED" } };
    render(<CashlessPrompt holdingId="h1" hospitals={HOSPITALS} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Cashless worked here" })[0]!);
    expect(await screen.findByRole("link", { name: "Continue setup" })).toBeInTheDocument();
  });
});
