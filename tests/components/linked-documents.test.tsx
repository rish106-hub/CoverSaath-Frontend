// @vitest-environment jsdom
// Linked documents on a policy (list and unlink) and the plan confirm that works without a candidates read (M5).
// The backend adapters are on (mode mocked) so the calls are real fetches to the same-origin BFF paths, which are stubbed here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/adapters/mode", () => ({ useBackend: true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/covers/add" }));

const h = vi.hoisted(() => ({
  holdings: [{ id: "h1", documentId: "d1", status: "uploaded" }] as { id: string; documentId: string | null; status: string }[],
  candidates: vi.fn(),
  confirmProduct: vi.fn(),
  consent: { value: true },
}));
vi.mock("@/adapters/uploads", async (orig) => {
  const real = await orig<typeof import("@/adapters/uploads")>();
  return { ...real, uploads: { list: async () => ({ consent: h.consent.value, documents: [], largeUpload: false, policyType: "personal_health" }), grantConsent: vi.fn() } };
});
vi.mock("@/adapters/payments", () => ({ payments: { slots: async () => ({ enabled: true, used: 0, allowed: 1, canAdd: true, pricePaise: 19900, currency: "INR" }) } }));
vi.mock("@/adapters", () => ({
  adapters: {
    covers: {
      holdingsView: async () => ({ holdings: h.holdings, creationIssues: [] }),
      resumeDocument: vi.fn(),
      holdingFor: async () => null,
      candidates: h.candidates,
      confirmProduct: h.confirmProduct,
    },
    reference: { products: async () => ({ products: [{ productId: "p-1", productName: "Example Health Plan 01" }] }) },
    members: { list: async () => [] },
  },
}));

import { AdapterError } from "@/adapters/types";
import { LinkedDocuments } from "@/components/cover-real/LinkedDocuments";
import { AddCoverView } from "@/components/covers/AddCoverView";

type Call = { url: string; method: string };
let calls: Call[];
let listed: { documentId: string; kind: string }[];

beforeEach(() => {
  calls = [];
  listed = [{ documentId: "doc:1", kind: "schedule" }, { documentId: "doc:2", kind: "wording" }];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";
    calls.push({ url, method });
    if (method === "DELETE") {
      const gone = decodeURIComponent(url.split("/").pop() ?? "");
      listed = listed.filter((d) => d.documentId !== gone);
      return new Response(JSON.stringify({ data: { holdingId: "h1", documentId: gone, unlinked: true } }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: { holdingId: "h1", documents: listed } }), { status: 200 });
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); h.candidates.mockReset(); h.confirmProduct.mockReset(); window.history.replaceState(null, "", "/"); });

describe("linked documents", () => {
  it("lists each document by kind words and shows no id", async () => {
    const { container } = render(<LinkedDocuments holdingId="h1" />);
    await screen.findByText("Policy schedule");
    expect(screen.getByText("Terms and conditions")).toBeInTheDocument();
    expect(container.textContent).not.toContain("doc:1");
  });

  it("asks before unlinking, says the readings are removed, then calls DELETE with encoded ids and refreshes the list", async () => {
    const changed = vi.fn();
    render(<LinkedDocuments holdingId="h1" onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Unlink Terms and conditions" }));
    expect(screen.getByText(/removes what we read from this document for this policy/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Yes, unlink" }));
    await waitFor(() => expect(screen.queryByText("Terms and conditions")).toBeNull());
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe("/api/app/covers/holdings/h1/documents/doc%3A2");
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("keeping the document sends nothing", async () => {
    render(<LinkedDocuments holdingId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Unlink Policy schedule" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(screen.getByRole("button", { name: "Unlink Policy schedule" })).toBeInTheDocument();
  });

  it("shows nothing when the policy has no linked document", async () => {
    listed = [];
    const { container } = render(<LinkedDocuments holdingId="h1" />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe("");
  });
});

describe("plan confirm on the resume path", () => {
  const consent = h.consent;
  async function resume() {
    window.history.replaceState(null, "", "/covers/add?resume=1");
    return render(<AddCoverView />);
  }
  const guess = { candidateId: "p-1", insurerName: "Example Insurer", productName: "Example Health Plan 01", rank: 1 };

  it("a failed resume read with consent missing opens the consent screen, not the plan screen", async () => {
    consent.value = false;
    h.candidates.mockRejectedValue(new AdapterError("CONSENT_REQUIRED"));
    await resume();
    await screen.findByText("Can Knowvia read your policy?");
    expect(screen.queryByLabelText("Insurer or plan name")).toBeNull();
    consent.value = true;
  });

  it("a failed resume read with no session goes to the plan-retry screen with a sign-in link", async () => {
    h.candidates.mockRejectedValue(new AdapterError("UNAUTHENTICATED"));
    await resume();
    await screen.findByText("Finding your plan.");
    expect(screen.getAllByRole("link", { name: "Sign in" }).every((l) => l.getAttribute("href") === "/signin")).toBe(true);
    expect(screen.queryByLabelText("Insurer or plan name")).toBeNull();
  });

  it("after a version conflict the next confirm sends the version read again and succeeds", async () => {
    h.candidates
      .mockResolvedValueOnce({ holdingId: "h1", profileVersion: 3, candidates: [guess] })
      .mockResolvedValueOnce({ holdingId: "h1", profileVersion: 4, candidates: [guess] });
    h.confirmProduct
      .mockRejectedValueOnce(new AdapterError("POLICY_PROFILE_VERSION_CONFLICT"))
      .mockResolvedValueOnce({ holdingId: "h1", status: "product_reported", profileVersion: 5, replay: false });
    await resume();
    fireEvent.click(await screen.findByRole("radio", { name: /Example Health Plan 01/ }));
    const go = screen.getByRole("button", { name: /^Yes, it is/ });
    fireEvent.click(go);
    await waitFor(() => expect(h.candidates).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Yes, it is/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /^Yes, it is/ }));
    await waitFor(() => expect(h.confirmProduct).toHaveBeenCalledTimes(2));
    expect(h.confirmProduct.mock.calls[0]?.[1]).toEqual({ candidateId: "p-1", expectedVersion: 3 });
    expect(h.confirmProduct.mock.calls[1]?.[1]).toEqual({ candidateId: "p-1", expectedVersion: 4 });
  });
});

describe("linked documents in mock mode", () => {
  it("makes no BFF call and renders nothing", async () => {
    vi.resetModules();
    vi.doMock("@/adapters/mode", () => ({ useBackend: false }));
    const { LinkedDocuments: Mocked } = await import("@/components/cover-real/LinkedDocuments");
    const { container } = render(<Mocked holdingId="h1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(0);
    expect(container.textContent).toBe("");
    vi.doUnmock("@/adapters/mode");
  });
});
