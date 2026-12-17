import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COVERS_FRESH_MS,
  COVERS_STALE_MS,
  invalidateCoversCache,
  isFresh,
  isUsable,
  loadCoversDeduped,
  loadHoldingsDeduped,
  loadPoliciesDeduped,
  readCoversCache,
  readHoldingsCache,
  readPoliciesCache,
  setCoversCacheEnabledForTest,
} from "@/components/cover-real/covers-cache";

afterEach(() => {
  setCoversCacheEnabledForTest(false);
  vi.useRealTimers();
});

describe("covers SWR cache and deduplication", () => {
  it("deduplicates concurrent loads and serves warm snapshots immediately", async () => {
    setCoversCacheEnabledForTest(true);
    const fetchPolicies = vi.fn(async () => ({ policies: [], issues: [] }));
    const [a, b] = await Promise.all([loadPoliciesDeduped(fetchPolicies), loadPoliciesDeduped(fetchPolicies)]);
    expect(fetchPolicies).toHaveBeenCalledTimes(1);
    expect(a.policies).toEqual([]);
    expect(b).toBe(a);
    expect(readPoliciesCache()?.policies).toEqual([]);
  });

  it("evicts snapshots cleanly on invalidateCoversCache and ignores stale in-flight writes", async () => {
    setCoversCacheEnabledForTest(true);
    let resolveHoldings: (v: never[]) => void = () => undefined;
    const p = loadHoldingsDeduped(() => new Promise((r) => { resolveHoldings = r; }));
    invalidateCoversCache();
    resolveHoldings([]);
    await p;
    expect(readHoldingsCache()).toBeNull();

    const fetchCovers = vi.fn(async () => []);
    await loadCoversDeduped(fetchCovers);
    expect(readCoversCache()?.covers).toEqual([]);
    invalidateCoversCache();
    expect(readCoversCache()).toBeNull();
  });

  it("tracks fresh vs stale windows accurately", () => {
    const t0 = 1_000_000;
    expect(isFresh(t0, t0 + COVERS_FRESH_MS - 1)).toBe(true);
    expect(isFresh(t0, t0 + COVERS_FRESH_MS)).toBe(false);
    expect(isUsable(t0, t0 + COVERS_STALE_MS - 1)).toBe(true);
    expect(isUsable(t0, t0 + COVERS_STALE_MS)).toBe(false);
  });
});
