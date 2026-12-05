"use client";

// PeopleCards: the people step. Each printed person is confirmed or marked not on the policy, with one relation to the owner
// (the backend's suggestion preselected). When the backend read nobody, household members show as cards to pick from.
// Taps are held here until every offered row is answered; the parent sends them as one POST.
import { useState } from "react";
import type { z } from "zod";
import { RELATIONS, type Relation, type peopleView } from "@/adapters/setup-contract";
import { Button } from "@/components/ui";
import { SETUP_CARD_COPY } from "@/components/covers/wizard-copy";
import { ChipGroup } from "./ChipGroup";
import type { Draft } from "./SetupSteps";
import { PEOPLE_STEP } from "./steps";
import s from "./setup.module.css";

type PeopleView = z.infer<typeof peopleView>;
type Action = Extract<Draft, { step: typeof PEOPLE_STEP }>["answers"]["members"][number]["action"];
type Row = { action: string; relation: string; nameFix: string; fixOpen: boolean };
type Added = { name: string; relation: string };
const isRelation = (v: string): v is Relation => (RELATIONS as readonly string[]).includes(v);

export function PeopleCards({ view, saving, saveLabel, onSend }: { view: PeopleView; saving: boolean; saveLabel: string; onSend: (draft: Draft) => void }) {
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(view.items.map((i) => [i.rowId, { action: "", relation: i.suggestedRelation ?? "", nameFix: "", fixOpen: false }])));
  const [added, setAdded] = useState<Added[]>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const addEdge = view.edgeOptions.find((e) => e.value === "add_person");
  const patch = (rowId: string, p: Partial<Row>) => setRows((r) => ({ ...r, [rowId]: { ...r[rowId], ...p } }));

  const rowDone = (r: Row | undefined) => !!r && (r.action !== "" && (r.action !== "confirm" || isRelation(r.relation)));
  const addedFilled = added.filter((a) => a.name.trim() || a.relation);
  const addedOk = addedFilled.every((a) => a.name.trim().length > 0 && isRelation(a.relation));
  const pickedOk = Object.values(picked).every((rel) => isRelation(rel));
  const fallback = view.items.length === 0;
  const anyone = view.items.length > 0 || addedFilled.length > 0 || Object.keys(picked).length > 0;
  const ready = anyone && view.items.every((i) => rowDone(rows[i.rowId])) && addedOk && pickedOk;

  const send = () => {
    const members = view.items.map((i) => {
      const r = rows[i.rowId];
      const fix = r.nameFix.trim();
      return {
        rowId: i.rowId,
        action: r.action as Action,
        ...(r.action === "confirm" && isRelation(r.relation) ? { relationToOwner: r.relation } : {}),
        ...(fix ? { nameFix: fix } : {}),
      };
    });
    const fromHousehold = (view.householdMembers ?? []).filter((m) => picked[m.memberId]).map((m) => ({ name: m.displayName, relationToOwner: picked[m.memberId] as Relation }));
    const typed = addedFilled.map((a) => ({ name: a.name.trim(), relationToOwner: a.relation as Relation }));
    const extra = [...fromHousehold, ...typed];
    // The backend labels every `added` name as typed input, household picks included, so a pick with no keystrokes is still "typed".
    const usedTyping = members.some((m) => "nameFix" in m) || extra.length > 0;
    onSend({ step: PEOPLE_STEP, answers: { members, ...(extra.length ? { added: extra } : {}) }, inputKind: usedTyping ? "typed" : "tap" });
  };

  return (
    <div className={s.stack}>
      {view.items.map((i) => {
        const r = rows[i.rowId];
        return (
          <section key={i.rowId} className={s.card} aria-label={i.displayName}>
            <h2 className={s.cardTitle}>{i.displayName}</h2>
            {i.page ? <p className={s.muted}>{SETUP_CARD_COPY.personPage(i.page)}</p> : null}
            {i.ageBand ? <p className={s.muted}>{SETUP_CARD_COPY.personAge(i.ageBand)}</p> : null}
            {i.selfQuestion ? <p className={s.muted}>{i.selfQuestion}</p> : null}
            <ChipGroup legend={i.displayName} name={`action-${i.rowId}`} mode="one" selected={[r.action]} options={i.actions.map((a) => ({ value: a.value, label: a.label }))} onChange={([v]) => patch(i.rowId, { action: v })} />
            {r.action === "confirm" ? (
              <ChipGroup legend={i.question} name={`relation-${i.rowId}`} mode="one" selected={[r.relation]} options={i.relationButtons} onChange={([v]) => patch(i.rowId, { relation: v })} />
            ) : null}
            {i.edgeOptions.map((e) => (
              <div key={e.value} className={s.stack}>
                <button type="button" className={s.edgeButton} onClick={() => patch(i.rowId, { fixOpen: !r.fixOpen })}>{e.label}</button>
                {r.fixOpen ? <input className={s.textField} aria-label={`${e.label}: ${i.displayName}`} maxLength={80} value={r.nameFix} onChange={(ev) => patch(i.rowId, { nameFix: ev.target.value })} /> : null}
              </div>
            ))}
          </section>
        );
      })}
      {fallback && addEdge && view.householdMembers?.map((m) => (
        <section key={m.memberId} className={s.card} aria-label={m.displayName}>
          <label className={s.choice}>
            <input type="checkbox" checked={m.memberId in picked} onChange={(ev) => setPicked((p) => { const n = { ...p }; if (ev.target.checked) n[m.memberId] = ""; else delete n[m.memberId]; return n; })} />
            <span>{m.displayName}</span>
          </label>
          {m.memberId in picked ? (
            <ChipGroup legend={m.displayName} name={`household-${m.memberId}`} mode="one" selected={[picked[m.memberId]]} options={addEdge.relationButtons} onChange={([v]) => setPicked((p) => ({ ...p, [m.memberId]: v }))} />
          ) : null}
        </section>
      ))}
      {added.map((a, idx) => (
        <section key={idx} className={s.card}>
          <input className={s.textField} aria-label={addEdge?.label} maxLength={80} value={a.name} onChange={(ev) => setAdded((l) => l.map((x, n) => (n === idx ? { ...x, name: ev.target.value } : x)))} />
          <ChipGroup legend={addEdge?.label ?? ""} name={`added-${idx}`} mode="one" selected={[a.relation]} options={addEdge?.relationButtons ?? []} onChange={([v]) => setAdded((l) => l.map((x, n) => (n === idx ? { ...x, relation: v } : x)))} />
        </section>
      ))}
      {addEdge && added.length < 10 ? <button type="button" className={s.edgeButton} onClick={() => setAdded((l) => [...l, { name: "", relation: "" }])}>{addEdge.label}</button> : null}
      <div className={s.row}>
        <Button disabled={!ready || saving} state={saving ? "busy" : "idle"} onClick={send}>{saveLabel}</Button>
      </div>
    </div>
  );
}
