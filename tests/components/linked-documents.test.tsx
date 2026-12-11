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
}));
vi.mock("@/adapters/uploads", async (orig) => {
  const real = await orig<typeof import("@/adapters/uploads")>();
  return { ...real, uploads: { list: async () => ({ consent: true, documents: [], largeUpload: false, policyType: "personal_health" }), grantConsent: vi.fn() } };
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

describe("plan confirm without a candidates read (M5)", () => {
  async function toSearchPick() {
    window.history.replaceState(null, "", "/covers/add?resume=1");
    render(<AddCoverView />);
    fireEvent.change(await screen.findByLabelText("Insurer or plan name"), { target: { value: "example" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Example Health Plan 01/ }));
  }

  it("reads the candidates again, then confirms with the version from that read", async () => {
    h.candidates.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ holdingId: "h1", profileVersion: 7, candidates: [] });
    h.confirmProduct.mockResolvedValue({ holdingId: "h1", status: "product_reported", profileVersion: 8, replay: false });
    await toSearchPick();
    fireEvent.click(screen.getByRole("button", { name: "Yes, it is Example Health Plan 01" }));
    await waitFor(() => expect(h.confirmProduct).toHaveBeenCalledTimes(1));
    expect(h.candidates).toHaveBeenCalledTimes(2);
    expect(h.confirmProduct).toHaveBeenCalledWith("h1", { candidateId: "p-1", expectedVersion: 7 }, expect.any(String));
  });

  it("shows the error and posts nothing when the second read fails too", async () => {
    h.candidates.mockRejectedValue(Object.assign(new Error("down"), {}));
    await toSearchPick();
    fireEvent.click(screen.getByRole("button", { name: "Yes, it is Example Health Plan 01" }));
    await waitFor(() => expect(h.candidates).toHaveBeenCalledTimes(2));
    expect(h.confirmProduct).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
