"use client";

// ConditionCards: the declared conditions step. Conditions printed in the policy arrive pre-ticked (keptListed); the owner adds the
// rest from the backend's buttons (added). "None" stands alone among the added chips, "Not sure" is a flag that only qualifies a real condition (the backend rejects it with None), and "Other" needs a 2-60
// character label. Rejected alternative: letting a pre-ticked chip count as the answer, because the backend needs an explicit
// added list per person, so each row still needs one tap.
import { useState } from "react";
import type { SetupView } from "@/adapters/setup-contract";
import { CONDITIONS, type Condition } from "@/adapters/setup-contract";
import { Button } from "@/components/ui";
import { SETUP_CARD_COPY } from "@/components/covers/wizard-copy";
import { ChipGroup } from "./ChipGroup";
import type { Draft } from "./SetupSteps";
import { DECLARED_STEP } from "./steps";
import s from "./setup.module.css";

type DeclaredStep = Extract<SetupView, { step: typeof DECLARED_STEP }>;
type Row = { kept: string[]; added: string[]; other: string; notSure: boolean };
const isCondition = (v: string): v is Condition => (CONDITIONS as readonly string[]).includes(v);
const labelOk = (v: string) => v.trim().length >= 2 && v.trim().length <= 60;

/** None is exclusive: ticking it clears the rest, ticking anything else clears it. */
export function nextAdded(before: string[], after: string[]): string[] {
  if (after.includes("none") && !before.includes("none")) return ["none"];
  return after.length > 1 ? after.filter((v) => v !== "none") : after;
}

export function ConditionCards({ view, saving, saveLabel, onSend }: { view: DeclaredStep; saving: boolean; saveLabel: string; onSend: (draft: Draft) => void }) {
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(view.items.map((i) => [i.rowId, { kept: i.listed.map((l) => l.conditionId), added: [], other: "", notSure: false }])));
  const patch = (rowId: string, p: Partial<Row>) => setRows((r) => ({ ...r, [rowId]: { ...r[rowId], ...p } }));
  const answered = (r: Row) => r.added.length > 0 && (!r.added.includes("other") || labelOk(r.other));
  const ready = view.items.every((i) => answered(rows[i.rowId]));

  const send = () => {
    let typed = false;
    const members = view.items.map((i) => {
      const r = rows[i.rowId];
      const withOther = r.added.includes("other");
      if (withOther) typed = true;
      return {
        rowId: i.rowId,
        keptListed: r.kept.filter(isCondition),
        added: r.added.filter((v): v is Condition | "none" => v === "none" || isCondition(v)),
        ...(withOther ? { otherLabel: r.other.trim() } : {}),
        ...(r.notSure ? { notSure: true } : {}),
      };
    });
    onSend({ step: DECLARED_STEP, answers: { members }, inputKind: typed ? "typed" : "tap" });
  };

  return (
    <div className={s.stack}>
      {view.items.map((i) => {
        const r = rows[i.rowId];
        const listedIds = i.listed.map((l) => l.conditionId as string);
        const otherEdge = i.edgeOptions.find((e) => e.value === "other");
        const notSureEdge = i.edgeOptions.find((e) => e.value === "not_sure");
        return (
          <section key={i.rowId} className={s.card} aria-label={i.displayName}>
            <h2 className={s.cardTitle}>{i.question}</h2>
            {i.listed.length > 0 ? (
              <ChipGroup legend={i.displayName} name={`listed-${i.rowId}`} mode="many" selected={r.kept} options={i.listed.map((l) => ({ value: l.conditionId, label: l.label }))} onChange={(next) => patch(i.rowId, { kept: next })} />
            ) : null}
            {i.listed[0]?.page ? <p className={s.muted}>{SETUP_CARD_COPY.listedPage(i.listed[0].page)}</p> : null}
            <ChipGroup
              legend={i.displayName} name={`added-${i.rowId}`} mode="many" selected={r.added}
              options={i.buttons.filter((b) => !listedIds.includes(b.value) && (b.value !== "other" || otherEdge))}
              onChange={(next) => { const added = nextAdded(r.added, next); patch(i.rowId, { added, notSure: r.notSure && added.some((v) => v !== "none") }); }}
            />
            {r.added.includes("other") && otherEdge ? (
              <input className={s.textField} aria-label={otherEdge.label} minLength={2} maxLength={60} value={r.other} onChange={(ev) => patch(i.rowId, { other: ev.target.value })} />
            ) : null}
            {notSureEdge ? (
              <label className={s.choice}>
                <input type="checkbox" checked={r.notSure} disabled={!r.added.some((v) => v !== "none")} onChange={(ev) => patch(i.rowId, { notSure: ev.target.checked })} />
                <span>{notSureEdge.label}</span>
              </label>
            ) : null}
          </section>
        );
      })}
      <div className={s.row}>
        <Button disabled={!ready || saving} state={saving ? "busy" : "idle"} onClick={send}>{saveLabel}</Button>
      </div>
    </div>
  );
}
