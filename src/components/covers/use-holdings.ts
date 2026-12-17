"use client";

import { useCallback, useEffect, useState } from "react";
import { adapters } from "@/adapters";
import { AdapterError } from "@/adapters/types";
import type { HoldingView } from "@/adapters/covers-contract";
import { invalidateCoversCache, isFresh, loadHoldingsDeduped, readHoldingsCache } from "@/components/cover-real/covers-cache";

export const codeOf = (e: unknown): string => (e instanceof AdapterError ? e.code : "BACKEND_UNREACHABLE");

/** The household's holdings, and which one the page is on. `preferred` (from the address) wins when the household has it. */
export function useHoldings(preferred?: string) {
  const [holdings, setHoldings] = useState<HoldingView[] | null>(() => readHoldingsCache()?.list ?? null);
  const [picked, setPicked] = useState<string | undefined>(preferred);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    invalidateCoversCache();
    try {
      const snap = await loadHoldingsDeduped(() => adapters.covers.holdings(), true);
      setHoldings(snap.list);
      setError(null);
    } catch (e) {
      setError(codeOf(e));
      setHoldings((h) => h ?? []);
    }
  }, []);

  useEffect(() => {
    const snap = readHoldingsCache();
    if (snap && isFresh(snap.fetchedAt)) return;
    let live = true;
    loadHoldingsDeduped(() => adapters.covers.holdings()).then(
      (res) => { if (live) { setHoldings(res.list); setError(null); } },
      (e) => { if (live && !readHoldingsCache()) { setError(codeOf(e)); setHoldings([]); } },
    );
    return () => { live = false; };
  }, []);

  const current = holdings?.find((h) => h.id === picked) ?? holdings?.find((h) => h.id === preferred) ?? holdings?.[holdings.length - 1];
  return { holdings, current, select: setPicked, error, reload };
}
