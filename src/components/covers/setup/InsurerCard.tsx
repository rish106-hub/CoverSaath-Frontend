"use client";

// InsurerCard: the policy step. The registry number is shown here and nowhere else in setup (owner decision D1).
// The "something else" edge leads back to the add-a-policy page (owner default D9).
import Link from "next/link";
import { useState } from "react";
import type { SetupView } from "@/adapters/setup-contract";
import { Button } from "@/components/ui";
import type { POLICY_STEP } from "./steps";
import s from "./setup.module.css";

type PolicyStep = Extract<SetupView, { step: typeof POLICY_STEP }>;

export function InsurerCard({ view, saving, onConfirm }: { view: PolicyStep; saving: boolean; onConfirm: (candidateId: string) => void }) {
  const item = view.items[0];
  const confirm = view.buttons[0];
  const [pressed, setPressed] = useState(false);
  return (
    <section className={s.card}>
      {item ? (
        <>
          <h2 className={s.cardTitle}>{item.insurerName}</h2>
          <p className={s.lead}>{item.productName}</p>
          {item.uin ? <p className={s.muted}>{item.uin}</p> : null}
        </>
      ) : null}
      <div className={s.row}>
        {item && confirm ? <Button state={saving && pressed ? "busy" : "idle"} disabled={saving} onClick={() => { setPressed(true); onConfirm(item.candidateId); }}>{confirm.label}</Button> : null}
        {view.edgeOptions?.map((e) => <Link key={e.value} href="/covers/add" className={s.edge}>{e.label}</Link>)}
      </div>
    </section>
  );
}
