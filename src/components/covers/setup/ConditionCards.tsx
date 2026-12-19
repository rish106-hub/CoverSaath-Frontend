"use client";

// ConditionCards: the declared conditions step. Conditions printed in the policy arrive pre-ticked (keptListed); the owner adds the
// rest from the backend's buttons (added). "None" stands alone among the added chips, "Not sure" is a flag that only qualifies a real condition (the backend rejects it with None), and "Other" needs a 2-60
// character label. A row with a kept pre-ticked chip is answered on its own (an empty added list means "nothing else", backend #751);
// a row with nothing kept still needs one tap, so an untouched empty row is never saved.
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
/** A listed chip is keyed by the backend `key` (an id, or `other:<words>` so two printed "other" lines stay apart); an older backend sends none. */
const keyOf = (l: { key?: string; conditionId: string }): string => l.key ?? l.conditionId;
const labelOk = (v: string) => v.trim().length >= 2 && v.trim().length <= 60;

/** None is exclusive: ticking it clears the rest, ticking anything else clears it. */
export function nextAdded(before: string[], after: string[]): string[] {
  if (after.includes("none") && !before.includes("none")) return ["none"];
  return after.length > 1 ? after.filter((v) => v !== "none") : after;
}

export function ConditionCards({ view, saving, saveLabel, onSend }: { view: DeclaredStep; saving: boolean; saveLabel: string; onSend: (draft: Draft) => void }) {
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(view.items.map((i) => [i.rowId, { kept: i.listed.filter((l) => l.kept !== false).map(keyOf), added: [], other: "", notSure: false }])));
  const patch = (rowId: string, p: Partial<Row>) => setRows((r) => ({ ...r, [rowId]: { ...r[rowId], ...p } }));
  const answered = (r: Row) => (r.added.length > 0 || r.kept.length > 0) && (!r.added.includes("other") || labelOk(r.other));
  const ready = view.items.every((i) => answered(rows[i.rowId]));

  const send = () => {
    let typed = false;
    const members = view.items.map((i) => {
      const r = rows[i.rowId];
      const withOther = r.added.includes("other");
      if (withOther) typed = true;
      return {
        rowId: i.rowId,
        // Listed order, not tap order, and only keys this item listed: the backend rejects a key it did not print.
        keptListed: i.listed.map(keyOf).filter((k) => r.kept.includes(k)),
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
        // An `other:` chip must not hide the typed "Other" button, so only id-keyed chips are removed from the add list.
        const listedIds = i.listed.filter((l) => !l.key?.startsWith("other:")).map((l) => l.conditionId as string);
        const otherEdge = i.edgeOptions.find((e) => e.value === "other");
        const notSureEdge = i.edgeOptions.find((e) => e.value === "not_sure");
        return (
          <section key={i.rowId} className={s.card} aria-label={i.displayName}>
            <h2 className={s.cardTitle}>{i.question}</h2>
            {i.listed.length > 0 ? (
              <ChipGroup legend={i.displayName} name={`listed-${i.rowId}`} mode="many" selected={r.kept} options={i.listed.map((l) => ({ value: keyOf(l), label: l.label }))} onChange={(next) => patch(i.rowId, { kept: next })} />
            ) : null}
            {i.listed[0]?.page ? <p className={s.muted}>{SETUP_CARD_COPY.listedPage(i.listed[0].page)}</p> : null}
            {/* Detail lines show the backend wording only; `code` is a machine id and never reaches the page. */}
            {i.listedDetail?.map((d, n) => <p key={n} className={s.muted}>{d.text}</p>)}
            {i.alreadyTold && i.alreadyTold.length > 0 ? (
              <div>
                <h3 className={s.muted}>{i.alreadyToldLabel ?? "Already told us"}</h3>
                <ul>{i.alreadyTold.map((a) => <li key={a.conditionId}>{a.label}</li>)}</ul>
              </div>
            ) : null}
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
