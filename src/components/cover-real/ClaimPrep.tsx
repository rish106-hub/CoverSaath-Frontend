"use client";

// ClaimPrep: claim preparation questions for one policy, and the "cashless worked here / had to pay" taps for network hospitals.
// All question wording and options come from the backend's reviewed claim catalogue (FOR LEGAL REVIEW); this file never authors a
// question. Both surfaces render nothing unless features.claimPrep is on, because the backend consumer (CHAT_CLAIM_ROUTE_ENABLED)
// is off in prod and a tap there would store an answer nothing reads.
import Link from "next/link";
import { useEffect, useState } from "react";
import { coverExtras } from "@/adapters/covers";
import { errorText } from "@/adapters/documents-contract";
import { features } from "@/adapters/features";
import { codeOf } from "@/adapters/real-policy";
import { HOSPITAL_REF, type ClaimEntry, type ClaimQuestions } from "@/adapters/covers-contract";
import { SwButton, SwCard, SwChip } from "@/components/sw";
import p from "./policies.module.css";

/** A refused write for lack of consent sends the person to the setup step that asks for it; this file holds no grant code. */
function Refusal({ code, holdingId }: { code: string; holdingId: string }) {
  return (
    <p className={p.note} role="alert">
      {errorText(code)}{" "}
      {code === "CONSENT_REQUIRED" ? <Link className={p.inlineLink} href={`/covers/setup?holding=${encodeURIComponent(holdingId)}`}>Continue setup</Link> : null}
    </p>
  );
}

const MULTI = "multi_choice_chips";

function Question({ entry, holdingId, catalogueVersion, onAnswered }: { entry: ClaimEntry; holdingId: string; catalogueVersion: string; onAnswered: (questionId: string, stored: boolean, followups: number) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const multi = entry.input.kind === MULTI;

  async function send(optionIds: string[]) {
    if (busy || optionIds.length === 0) return;
    setBusy(true);
    setCode(null);
    try {
      const r = await coverExtras.answerClaim(holdingId, { questionId: entry.id, optionIds, catalogueVersion });
      // "Not sure" stores nothing (stored false): the question stays open and nothing is shown as saved.
      onAnswered(entry.id, r.stored, r.followupsActivated.length);
    } catch (e) {
      setCode(codeOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy}>
      <legend className={p.note}>{entry.prompt.en}</legend>
      {entry.why?.en ? <p className={p.note}>{entry.why.en}</p> : null}
      <div role="group" aria-label={entry.prompt.en}>
        {entry.input.options.map((o) => (
          <SwChip
            key={o.id}
            selected={picked.includes(o.id)}
            onSelect={() => {
              if (!multi) { setPicked([o.id]); void send([o.id]); return; }
              setPicked((cur) => (cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id]));
            }}
          >
            {o.label.en}
          </SwChip>
        ))}
      </div>
      {multi ? <SwButton variant="secondary" disabled={busy || picked.length === 0} onClick={() => void send(picked)}>Save</SwButton> : null}
      {code ? <Refusal code={code} holdingId={holdingId} /> : null}
    </fieldset>
  );
}

export function ClaimPrep({ holdingId }: { holdingId: string }) {
  const [view, setView] = useState<ClaimQuestions | null>(null);
  const [loadCode, setLoadCode] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const [reads, setReads] = useState(0);
  const [done, setDone] = useState<Set<string>>(new Set());
  const on = features.claimPrep;

  useEffect(() => {
    if (!on) return;
    let live = true;
    coverExtras.claimQuestions(holdingId).then((v) => { if (live) { setView(v); setDone(new Set()); } }).catch((e) => { if (live) setLoadCode(codeOf(e)); });
    return () => { live = false; };
  }, [on, holdingId, reads]);

  if (!on) return null;
  if (loadCode && !view) return <p className={p.note}>{errorText(loadCode)}</p>;
  if (!view) return null;
  // A question the backend sent without a catalogue entry, or of a kind this page cannot show, is skipped rather than guessed at.
  const shown = view.questions
    .map((q) => view.catalogue[q.questionId])
    .filter((e): e is ClaimEntry => !!e && e.input.options.length > 0 && !done.has(e.id));
  if (shown.length === 0 && saved === 0) return null;
  return (
    <SwCard aria-label="Claim preparation">
      <h2 className={p.note}>Get ready for a claim</h2>
      {shown.map((e) => (
        <Question key={e.id} entry={e} holdingId={holdingId} catalogueVersion={view.catalogueVersion} onAnswered={(id, stored, followups) => {
          if (!stored) return;
          setDone((cur) => new Set(cur).add(id));
          setSaved((n) => n + 1);
          // An answer can open follow-up questions; only the backend knows which, so ask it again.
          if (followups > 0) setReads((n) => n + 1);
        }} />
      ))}
      {shown.length === 0 ? <p className={p.note} role="status">Saved. Thank you.</p> : null}
    </SwCard>
  );
}

type Hospital = { id: string; name: string };

/** Two taps per listed hospital: did cashless work there, or did the person have to pay. Posts the network hospital id, never the address. */
export function CashlessPrompt({ holdingId, hospitals }: { holdingId: string; hospitals: Hospital[] }) {
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; code: string } | null>(null);
  // Same id rule as the backend: a hospital without a usable network id cannot be answered, so it gets no chips.
  const answerable = hospitals.filter((h) => HOSPITAL_REF.test(h.id));
  if (!features.claimPrep || answerable.length === 0) return null;

  async function tell(h: Hospital, cashless: boolean) {
    if (busyId) return;
    setBusyId(h.id);
    setFailed(null);
    try {
      await coverExtras.answerCashless(holdingId, { hospital: { networkHospitalId: h.id }, cashless });
      setAnswers((cur) => ({ ...cur, [h.id]: cashless }));
    } catch (e) {
      setFailed({ id: h.id, code: codeOf(e) });
    } finally {
      setBusyId(null);
    }
  }
  return (
    <SwCard aria-label="Your experience at these hospitals">
      {/* Collapsed by default: the hospital list sizes its page from the height left over (useFit), so an open card here would cut a row from every page. */}
      <details>
      <summary className={p.note}>Been to one of these? Tell us how it went.</summary>
      <ul className={p.rows}>
        {answerable.map((h) => (
          <li key={h.id}>
            <span>{h.name}</span>
            <div role="group" aria-label={`Your experience at ${h.name}`}>
              <SwChip selected={answers[h.id] === true} onSelect={() => void tell(h, true)}>Cashless worked here</SwChip>
              <SwChip selected={answers[h.id] === false} onSelect={() => void tell(h, false)}>Had to pay</SwChip>
            </div>
            {failed?.id === h.id ? <Refusal code={failed.code} holdingId={holdingId} /> : null}
          </li>
        ))}
      </ul>
      </details>
    </SwCard>
  );
}
