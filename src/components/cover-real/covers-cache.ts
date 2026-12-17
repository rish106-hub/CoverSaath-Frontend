import type { CreationIssue, HoldingView } from "@/adapters/covers-contract";
import type { PolicyView } from "@/adapters/real-policy";
import type { RealCover } from "./use-real-covers";

// Short-lived browser-only SWR cache and in-flight deduplication for cover holdings/policies so route changes
// across Today, Policies, Compare, Stress test, Hospitals and Declarations render immediately when warm.
// Disabled under Vitest by default so test suites never leak cached responses across tests.

export const COVERS_FRESH_MS = 10_000;
export const COVERS_STALE_MS = 60_000;

export type PoliciesSnapshot = { policies: PolicyView[]; issues: CreationIssue[]; fetchedAt: number };
export type HoldingsSnapshot = { list: HoldingView[]; fetchedAt: number };
export type CoversSnapshot = { covers: RealCover[]; fetchedAt: number };

let cacheEnabled = !(typeof process !== "undefined" && Boolean(process.env.VITEST));
let epoch = 0;

let policiesSnap: PoliciesSnapshot | null = null;
let holdingsSnap: HoldingsSnapshot | null = null;
let coversSnap: CoversSnapshot | null = null;

let inflightPolicies: Promise<PoliciesSnapshot> | null = null;
let inflightHoldings: Promise<HoldingsSnapshot> | null = null;
let inflightCovers: Promise<CoversSnapshot> | null = null;

export function isFresh(fetchedAt: number, now = Date.now()): boolean {
  return now - fetchedAt < COVERS_FRESH_MS;
}

export function isUsable(fetchedAt: number, now = Date.now()): boolean {
  return now - fetchedAt < COVERS_STALE_MS;
}

export function readPoliciesCache(): PoliciesSnapshot | null {
  if (!cacheEnabled || !policiesSnap || !isUsable(policiesSnap.fetchedAt)) return null;
  return policiesSnap;
}

export function readHoldingsCache(): HoldingsSnapshot | null {
  if (!cacheEnabled || !holdingsSnap || !isUsable(holdingsSnap.fetchedAt)) return null;
  return holdingsSnap;
}

export function readCoversCache(): CoversSnapshot | null {
  if (!cacheEnabled || !coversSnap || !isUsable(coversSnap.fetchedAt)) return null;
  return coversSnap;
}

export function loadPoliciesDeduped(fetcher: () => Promise<{ policies: PolicyView[]; issues: CreationIssue[] }>, force = false): Promise<PoliciesSnapshot> {
  if (!cacheEnabled) {
    return fetcher().then((res) => ({ ...res, fetchedAt: Date.now() }));
  }
  if (!force && inflightPolicies) return inflightPolicies;
  const startEpoch = epoch;
  const run = fetcher().then(
    (res) => {
      const snap: PoliciesSnapshot = { ...res, fetchedAt: Date.now() };
      if (epoch === startEpoch) policiesSnap = snap;
      if (inflightPolicies === run) inflightPolicies = null;
      return snap;
    },
    (err) => {
      if (inflightPolicies === run) inflightPolicies = null;
      throw err;
    },
  );
  inflightPolicies = run;
  return run;
}

export function loadHoldingsDeduped(fetcher: () => Promise<HoldingView[]>, force = false): Promise<HoldingsSnapshot> {
  if (!cacheEnabled) {
    return fetcher().then((list) => ({ list, fetchedAt: Date.now() }));
  }
  if (!force && inflightHoldings) return inflightHoldings;
  const startEpoch = epoch;
  const run = fetcher().then(
    (list) => {
      const snap: HoldingsSnapshot = { list, fetchedAt: Date.now() };
      if (epoch === startEpoch) holdingsSnap = snap;
      if (inflightHoldings === run) inflightHoldings = null;
      return snap;
    },
    (err) => {
      if (inflightHoldings === run) inflightHoldings = null;
      throw err;
    },
  );
  inflightHoldings = run;
  return run;
}

export function loadCoversDeduped(fetcher: () => Promise<RealCover[]>, force = false): Promise<CoversSnapshot> {
  if (!cacheEnabled) {
    return fetcher().then((covers) => ({ covers, fetchedAt: Date.now() }));
  }
  if (!force && inflightCovers) return inflightCovers;
  const startEpoch = epoch;
  const run = fetcher().then(
    (covers) => {
      const snap: CoversSnapshot = { covers, fetchedAt: Date.now() };
      if (epoch === startEpoch) coversSnap = snap;
      if (inflightCovers === run) inflightCovers = null;
      return snap;
    },
    (err) => {
      if (inflightCovers === run) inflightCovers = null;
      throw err;
    },
  );
  inflightCovers = run;
  return run;
}

/** Clears cached cover snapshots and orphans any in-flight responses started earlier. */
export function invalidateCoversCache(): void {
  epoch += 1;
  policiesSnap = null;
  holdingsSnap = null;
  coversSnap = null;
  inflightPolicies = null;
  inflightHoldings = null;
  inflightCovers = null;
}

/** Test hook only for unit-testing cache behaviour under Vitest. */
export function setCoversCacheEnabledForTest(enabled: boolean): void {
  cacheEnabled = enabled;
  invalidateCoversCache();
}
