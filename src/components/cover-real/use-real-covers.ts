"use client";

import { useCallback, useEffect, useState } from "react";
import { backendCovers } from "@/adapters/covers";
import { codeOf, MAX_HOLDINGS, stageOf } from "@/adapters/real-policy";
import type { FactView, HoldingView } from "@/adapters/covers-contract";
import { invalidateCoversCache, isFresh, loadCoversDeduped, readCoversCache } from "./covers-cache";

export type RealCover = { holding: HoldingView; facts: FactView[] };
export type RealCoversState = { kind: "loading" } | { kind: "error"; code: string } | { kind: "ready"; covers: RealCover[] };

/** The household's read holdings with their raw facts (for screens that compute from numbers). A holding whose facts fail loads with none. */
export function useRealCovers(): { state: RealCoversState; reload: () => void } {
  const [state, setState] = useState<RealCoversState>(() => {
    const snap = readCoversCache();
    return snap ? { kind: "ready", covers: snap.covers } : { kind: "loading" };
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const snap = readCoversCache();
    if (tick === 0 && snap && isFresh(snap.fetchedAt)) return;
    let live = true;
    loadCoversDeduped(async () => {
      const hs = await backendCovers.holdings();
      return Promise.all(
        hs.slice(0, MAX_HOLDINGS).filter((h) => stageOf(h.status) === "ready" || stageOf(h.status) === "needs_review").map(async (holding) => ({ holding, facts: await backendCovers.facts(holding.id).then((f) => f.facts, () => []) })),
      );
    }, tick > 0).then(
      (res) => { if (live) setState({ kind: "ready", covers: res.covers }); },
      (e) => { if (live && !readCoversCache()) setState({ kind: "error", code: codeOf(e) }); },
    );
    return () => { live = false; };
  }, [tick]);
  const reload = useCallback(() => {
    invalidateCoversCache();
    setState({ kind: "loading" });
    setTick((t) => t + 1);
  }, []);
  return { state, reload };
}
