"use client";

// OptionalConditions: the optional conditions step, served only while the backend has it switched on. The owner saves what they picked
// or skips; both buttons and their labels come from the view.
import { useState } from "react";
import type { SetupView } from "@/adapters/setup-contract";
import { CONDITIONS, type Condition } from "@/adapters/setup-contract";
import { Button } from "@/components/ui";
import { ChipGroup } from "./ChipGroup";
import type { Draft } from "./SetupSteps";
import { OTHER_STEP } from "./steps";
import s from "./setup.module.css";

type OtherStep = Extract<SetupView, { step: typeof OTHER_STEP }>;
type Row = { picked: string[]; other: string };
const isCondition = (v: string): v is Condition => (CONDITIONS as readonly string[]).includes(v);
const labelOk = (v: string) => v.trim().length >= 2 && v.trim().length <= 60;

export function OptionalConditions({ view, saving, onSend }: { view: OtherStep; saving: boolean; onSend: (draft: Draft) => void }) {
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(view.items.map((i) => [i.rowId, { picked: [], other: "" }])));
  const patch = (rowId: string, p: Partial<Row>) => setRows((r) => ({ ...r, [rowId]: { ...r[rowId], ...p } }));
  const anyPicked = view.items.some((i) => rows[i.rowId].picked.length > 0);
  const valid = anyPicked && view.items.every((i) => !rows[i.rowId].picked.includes("other") || labelOk(rows[i.rowId].other));

  const save = () => {
    let typed = false;
    const members = view.items.map((i) => {
      const r = rows[i.rowId];
      const withOther = r.picked.includes("other");
      if (withOther) typed = true;
      return { rowId: i.rowId, conditions: r.picked.filter(isCondition), ...(withOther ? { otherLabel: r.other.trim() } : {}) };
    });
    onSend({ step: OTHER_STEP, answers: { choice: "save", members }, inputKind: typed ? "typed" : "tap" });
  };
  const skip = () => onSend({ step: OTHER_STEP, answers: { choice: "skip" }, inputKind: "tap" });

  return (
    <div className={s.stack}>
      {view.items.map((i) => {
        const r = rows[i.rowId];
        const otherEdge = i.edgeOptions.find((e) => e.value === "other");
        return (
          <section key={i.rowId} className={s.card} aria-label={i.displayName}>
            <h2 className={s.cardTitle}>{i.displayName}</h2>
            <ChipGroup legend={i.displayName} name={`other-${i.rowId}`} mode="many" selected={r.picked} options={i.buttons.filter((b) => b.value !== "other" || otherEdge)} onChange={(next) => patch(i.rowId, { picked: next })} />
            {r.picked.includes("other") && otherEdge ? (
              <input className={s.textField} aria-label={otherEdge.label} minLength={2} maxLength={60} value={r.other} onChange={(ev) => patch(i.rowId, { other: ev.target.value })} />
            ) : null}
          </section>
        );
      })}
      <div className={s.row}>
        {/* Skip leads and is the main action: most owners have nothing more to add, and Save needs a pick. The order does not follow the view. */}
        {[...view.buttons].sort((a, b) => Number(b.value === "skip") - Number(a.value === "skip")).map((b) => (
          <Button key={b.value} variant={b.value === "skip" ? "primary" : "outline"} disabled={saving || (b.value === "save" && !valid)} onClick={b.value === "skip" ? skip : save}>{b.label}</Button>
        ))}
      </div>
    </div>
  );
}
