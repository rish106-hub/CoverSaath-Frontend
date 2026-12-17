"use client";

import { useCallback, useEffect, useState } from "react";
import { loadPolicy, codeOf, stateOf, MAX_HOLDINGS, type DashState, type PolicyView } from "@/adapters/real-policy";
import { backendCovers } from "@/adapters/covers";
import type { CreationIssue } from "@/adapters/covers-contract";
import { invalidateCoversCache, isFresh, loadPoliciesDeduped, readPoliciesCache } from "./covers-cache";

/**
 * The household's stored holdings with their facts, as one screen state, plus the documents the backend could not make a holding
 * from (`issues`). `reload` asks again (used while a document is being read).
 */
export function usePolicies(): { state: DashState; issues: CreationIssue[]; reload: () => void; refresh: () => void } {
  const [cached] = useState(() => readPoliciesCache());
  const [policies, setPolicies] = useState<PolicyView[] | null>(() => cached?.policies ?? null);
  const [issues, setIssues] = useState<CreationIssue[]>(() => cached?.issues ?? []);
  const [code, setCode] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const snap = readPoliciesCache();
    if (tick === 0 && snap && isFresh(snap.fetchedAt)) return;
    let live = true;
    loadPoliciesDeduped(async () => {
      const v = await backendCovers.holdingsView();
      const p = await Promise.all(v.holdings.slice(0, MAX_HOLDINGS).map(loadPolicy));
      return { policies: p, issues: v.creationIssues };
    }, tick > 0).then(
      (res) => {
        if (live) { setPolicies(res.policies); setIssues(res.issues); setCode(null); }
      },
      (e) => {
        if (live && !readPoliciesCache()) setCode(codeOf(e));
      },
    );
    return () => { live = false; };
  }, [tick]);
  const reload = useCallback(() => {
    invalidateCoversCache();
    setCode(null);
    setPolicies(null);
    setTick((t) => t + 1);
  }, []);
  /** Asks again without clearing the screen (used while the insurer's wording is awaited). */
  const refresh = useCallback(() => {
    invalidateCoversCache();
    setTick((t) => t + 1);
  }, []);
  return { state: stateOf(policies, code), issues, reload, refresh };
}
