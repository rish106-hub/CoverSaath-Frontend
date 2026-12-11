"use client";

// The one card on Today that says what matters most right now, read from the family's own cover profile and members.
// Exists so Today leads with a single useful action instead of a list; the choice itself lives in pick-focal.ts.
import { useEffect, useState } from "react";
import { adapters } from "@/adapters";
import type { MemberRecord } from "@/adapters/scenarios";
import type { CoverProfile } from "@/adapters/setup-contract";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SwButton, SwCard } from "@/components/sw";
import { pickFocal, type Focal } from "./pick-focal";
import s from "./today.module.css";

type FocalState = { kind: "loading" } | { kind: "done"; focal: Focal | null };

const KIND_LOOK: Record<Focal["kind"], { icon: IconName; area: "cover" | "money" | "family" | "help" }> = {
  setup: { icon: "pen", area: "cover" },
  conflict: { icon: "info", area: "money" },
  renewal: { icon: "clock", area: "cover" },
  uncovered: { icon: "user", area: "family" },
  ask: { icon: "chat", area: "help" },
};

function localIsoDate(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function TodayFocal() {
  const [state, setState] = useState<FocalState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([adapters.coverProfile.get(), adapters.members.list()]).then(([profileResult, membersResult]) => {
      if (cancelled) return;
      // A failed read degrades to null: the picker then falls back to Ask rather than showing an error on Today.
      const profile: CoverProfile | null = profileResult.status === "fulfilled" ? profileResult.value : null;
      const members: MemberRecord[] | null = membersResult.status === "fulfilled" ? membersResult.value : null;
      setState({ kind: "done", focal: pickFocal(profile, members, localIsoDate(new Date())) });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.kind === "loading") {
    return <SwCard tone="raised" aria-busy="true" data-testid="today-focal" data-kind="loading" className={`${s.card} ${s.loading}`} />;
  }
  const focal = state.focal;
  // The Ask kind is dropped: RealHome's next-step card already offers the same Ask line.
  if (!focal || focal.kind === "ask") return null;
  const { icon, area } = KIND_LOOK[focal.kind];
  return (
    <SwCard tone="raised" data-testid="today-focal" data-kind={focal.kind} className={s.card}>
      <span className={s.disc} data-area={area}><Icon name={icon} /></span>
      <div className={s.text}>
        <h2 className={s.title}>{focal.title}</h2>
        <p className={s.line}>{focal.line}</p>
        {focal.kind === "renewal" && focal.page ? <span className={s.chip}>Page {focal.page}</span> : null}
      </div>
      <SwButton href={focal.href} className={s.action}>{focal.action}</SwButton>
    </SwCard>
  );
}
