"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { adapters } from "@/adapters";
import { errorText } from "@/adapters/documents-contract";
import type { MemberRecord } from "@/adapters/scenarios";
import { DECLARATION_KINDS, PAID_VIA, PAYMENT_CHANNELS, type DeclarationKind, type DeclarationView, type PaidVia, type PaymentChannel, type PremiumView } from "@/adapters/covers-contract";
import { SectionHeading } from "@/components/type";
import { SwButton } from "@/components/sw";
import { invalidateCoversCache } from "@/components/cover-real/covers-cache";
import { codeOf, useHoldings } from "./use-holdings";
import { formatValue, todayIso } from "./format";
import s from "./covers.module.css";

const KIND_TEXT: Record<DeclarationKind, string> = {
  pre_existing_disease: "Pre-existing condition", prior_condition: "Past condition", habit: "Habit", occupation: "Occupation", nominee: "Nominee", other: "Something else",
};
const CHANNEL_TEXT: Record<PaymentChannel, string> = { upi: "UPI", card: "Card", netbanking: "Net banking", cheque: "Cheque", cash: "Cash", salary_deduction: "Salary deduction", unknown: "Not sure" };
const VIA_TEXT: Record<PaidVia, string> = { self: "I paid directly", agent: "Through an agent", employer: "My employer", bank: "My bank" };
// The backend has no readable text for a stale edit, so say what happened and that the list was refreshed.
const CONFLICT_TEXT = "Someone changed this while you were editing. The list is up to date now, so look again and retry.";
const rowErrorText = (code: string) => (code === "REVISION_CONFLICT" ? CONFLICT_TEXT : errorText(code));

/** A delete button that asks once: the first press shows "Yes, delete" and "Keep it", and nothing is sent until the person confirms. */
function ConfirmDelete({ what, busy, onConfirm }: { what: string; busy: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <SwButton variant="quiet" aria-label={`Delete ${what}`} onClick={() => setAsking(true)} disabled={busy}>Delete</SwButton>;
  return (
    <span className={s.row} role="group" aria-label={`Confirm delete ${what}`}>
      <SwButton variant="secondary" onClick={() => { setAsking(false); onConfirm(); }} disabled={busy}>Yes, delete</SwButton>
      <SwButton variant="quiet" onClick={() => setAsking(false)}>Keep it</SwButton>
    </span>
  );
}

type DeclarationRowProps = {
  declaration: DeclarationView;
  personName: string;
  /** Resolves true when the row was saved; the row closes its editor only then. */
  onSave: (declaration: DeclarationView, edit: { label: string; declaredOn: string; toInsurer: "" | "yes" | "no" }) => Promise<boolean>;
  onDelete: (declaration: DeclarationView) => Promise<void>;
  busy: boolean;
  error: string | null;
};

/** One saved declaration with inline edit and a confirmed delete. */
function DeclarationRow({ declaration: d, personName, onSave, onDelete, busy, error }: DeclarationRowProps) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(d.label);
  const [declaredOn, setDeclaredOn] = useState(d.declaredOn ?? "");
  const [toInsurer, setToInsurer] = useState<"" | "yes" | "no">(d.declaredToInsurer == null ? "" : d.declaredToInsurer ? "yes" : "no");
  const title = `${personName}: ${KIND_TEXT[d.kind]}`;

  function startEdit() {
    setLabel(d.label);
    setDeclaredOn(d.declaredOn ?? "");
    setToInsurer(d.declaredToInsurer == null ? "" : d.declaredToInsurer ? "yes" : "no");
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !label.trim()) return;
    if (await onSave(d, { label: label.trim(), declaredOn, toInsurer })) setEditing(false);
  }

  return (
    <li className={s.entry}>
      {error ? <p className={s.alert} role="alert">{rowErrorText(error)}</p> : null}
      {editing ? (
        <form className={s.stack} aria-label={`Edit ${title}`} onSubmit={(e) => void save(e)}>
          <label className={s.field}>Details
            <textarea value={label} onChange={(e) => setLabel(e.target.value)} maxLength={500} required />
          </label>
          <div className={s.grid2}>
            <label className={s.field}>Declared on
              <input type="date" value={declaredOn} onChange={(e) => setDeclaredOn(e.target.value)} />
            </label>
            <label className={s.field}>Told the insurer?
              <select value={toInsurer} onChange={(e) => setToInsurer(e.target.value as "" | "yes" | "no")}>
                <option value="">Not sure</option><option value="yes">Yes</option><option value="no">No</option>
              </select>
            </label>
          </div>
          <div className={s.row}>
            <SwButton type="submit" disabled={busy || !label.trim()}>Save changes</SwButton>
            <SwButton variant="quiet" onClick={() => setEditing(false)}>Cancel</SwButton>
          </div>
        </form>
      ) : (
        <>
          <b>{title}</b>
          <span>{d.label}</span>
          <div className={s.row}>
            <SwButton variant="secondary" aria-label={`Edit ${title}`} onClick={startEdit} disabled={busy}>Edit</SwButton>
            <ConfirmDelete what={title} busy={busy} onConfirm={() => void onDelete(d)} />
          </div>
        </>
      )}
    </li>
  );
}

/** Rupees typed by a person to whole paise, or null when it is not a positive amount with at most two decimals. */
export function paiseFrom(text: string): number | null {
  const t = text.replace(/[,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const n = Math.round(Number(t) * 100);
  return n > 0 ? n : null;
}

/** Declarations and money. Skippable: the review works without it, but answers about waiting periods and claims are firmer with it. */
export function DeclarationsView({ holding }: { holding?: string }) {
  const { current } = useHoldings(holding);
  const [members, setMembers] = useState<MemberRecord[] | null>(null); // null = still loading, [] = none yet
  const [decls, setDecls] = useState<DeclarationView[]>([]);
  const [pays, setPays] = useState<PremiumView[]>([]);
  // Page-level load error, plus one error per form so a failure shows next to the form that submitted it.
  const [error, setError] = useState<string | null>(null);
  const [declError, setDeclError] = useState<string | null>(null);
  const [premiumError, setPremiumError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  // Errors from edit and delete sit on the row that failed, keyed by declaration or payment id.
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // Declaration form
  const [memberId, setMemberId] = useState("");
  const [kind, setKind] = useState<DeclarationKind>("pre_existing_disease");
  const [label, setLabel] = useState("");
  const [declaredOn, setDeclaredOn] = useState("");
  const [toInsurer, setToInsurer] = useState<"" | "yes" | "no">("");
  // Premium form
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayIso());
  const [channel, setChannel] = useState<PaymentChannel>("upi");
  const [via, setVia] = useState<PaidVia>("self");
  const [agentName, setAgentName] = useState("");
  const [agentCode, setAgentCode] = useState("");

  useEffect(() => {
    let live = true;
    adapters.members.list().then((m) => { if (live) { setMembers(m); setMemberId((cur) => cur || m[0]?.id || ""); } }, (e) => { if (live) { setMembers([]); setError(codeOf(e)); } });
    adapters.covers.declarations().then((d) => { if (live) setDecls(d); }, (e) => { if (live) setError(codeOf(e)); });
    adapters.covers.premiums().then((p) => { if (live) setPays(p); }, (e) => { if (live) setError(codeOf(e)); });
    return () => { live = false; };
  }, []);

  const nameOf = (id: string) => members?.find((m) => m.id === id)?.name ?? "A family member";
  const reviewHref = current ? `/covers/review?holding=${encodeURIComponent(current.id)}` : "/covers/review";

  async function addDeclaration(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !memberId || !label.trim()) return;
    setBusy(true);
    setSaved(null);
    setDeclError(null);
    try {
      const row = await adapters.covers.addDeclaration({
        memberId, kind, label: label.trim(), declaredOn: declaredOn || null, declaredToInsurer: toInsurer === "" ? null : toInsurer === "yes", holdingId: current?.id ?? null,
      });
      setDecls((d) => [...d, row]);
      invalidateCoversCache();
      setLabel("");
      setDeclaredOn("");
      setToInsurer("");
      setDeclError(null);
      setSaved("Declaration saved.");
    } catch (err) {
      setDeclError(codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  const setRowError = (id: string, code: string | null) =>
    setRowErrors((cur) => { const next = { ...cur }; if (code) next[id] = code; else delete next[id]; return next; });

  async function saveDeclaration(d: DeclarationView, edit: { label: string; declaredOn: string; toInsurer: "" | "yes" | "no" }): Promise<boolean> {
    setBusy(true);
    setSaved(null);
    setRowError(d.id, null);
    try {
      // ifMatch is the revision this row was loaded with, so a change made elsewhere is refused instead of overwritten.
      const row = await adapters.covers.updateDeclaration(d.id, {
        label: edit.label, declaredOn: edit.declaredOn || null, declaredToInsurer: edit.toInsurer === "" ? null : edit.toInsurer === "yes", ifMatch: d.revision ?? undefined,
      });
      setDecls((all) => all.map((x) => (x.id === d.id ? row : x)));
      invalidateCoversCache();
      setSaved("Declaration updated.");
      return true;
    } catch (err) {
      const code = codeOf(err);
      setRowError(d.id, code);
      if (code === "REVISION_CONFLICT") {
        try { setDecls(await adapters.covers.declarations()); } catch (reloadErr) { setError(codeOf(reloadErr)); }
        return true; // close the editor: its text is stale, and the next Edit starts from the reloaded row
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function deleteDeclaration(d: DeclarationView) {
    setBusy(true);
    setSaved(null);
    setRowError(d.id, null);
    try {
      await adapters.covers.deleteDeclaration(d.id);
      setDecls((all) => all.filter((x) => x.id !== d.id));
      invalidateCoversCache();
      setSaved("Declaration deleted.");
    } catch (err) {
      setRowError(d.id, codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function deletePremium(p: PremiumView) {
    setBusy(true);
    setSaved(null);
    setRowError(p.id, null);
    try {
      await adapters.covers.deletePremium(p.id);
      setPays((all) => all.filter((x) => x.id !== p.id));
      invalidateCoversCache();
      setSaved("Premium deleted.");
    } catch (err) {
      setRowError(p.id, codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function addPremium(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !current) return;
    const paise = paiseFrom(amount);
    if (paise === null) { setPremiumError("INVALID_INPUT"); return; }
    setBusy(true);
    setSaved(null);
    setPremiumError(null);
    try {
      const row = await adapters.covers.addPremium({
        holdingId: current.id, amountPaise: paise, paidOn, channel, paidVia: via,
        agentName: via === "agent" && agentName.trim() ? agentName.trim() : null, agentCode: via === "agent" && agentCode.trim() ? agentCode.trim() : null,
      });
      setPays((p) => [...p, row]);
      invalidateCoversCache();
      setAmount("");
      setAgentName("");
      setAgentCode("");
      setPremiumError(null);
      setSaved("Premium saved.");
    } catch (err) {
      setPremiumError(codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.stack}>
      <div>
        <p className={s.quiet}>You can skip this and come back. With it, answers about waiting periods and claims fit you better.</p>
      </div>
      {error ? <p className={s.alert} role="alert">{errorText(error)}</p> : null}
      {saved ? <p className={s.done} role="status">{saved}</p> : null}

      <SectionHeading title="What you told the insurer" description="Health conditions, habits and your nominee, for each person on the policy.">
        {/* FOR LEGAL REVIEW: wording about health details. Not final. */}
        <form className={s.card} onSubmit={(e) => void addDeclaration(e)}>
          {declError ? <p className={s.alert} id="decl-error" role="alert">{errorText(declError)}</p> : null}
          <p className={s.quiet}>These are about health, so we keep them sealed and use them only to answer your questions.</p>
          {members === null ? <p className={s.quiet} role="status">Loading the people on this policy…</p> : null}
          {members?.length === 0 && !error ? <p className={s.quiet}>Add the people on this policy first. <Link href="/family">Open My family</Link></p> : null}
          <div className={s.grid2}>
            <label className={s.field}>Person
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)} required>{(members ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            </label>
            <label className={s.field}>Kind
              <select value={kind} onChange={(e) => setKind(e.target.value as DeclarationKind)}>{DECLARATION_KINDS.map((k) => <option key={k} value={k}>{KIND_TEXT[k]}</option>)}</select>
            </label>
          </div>
          <label className={s.field}>Details
            <textarea value={label} onChange={(e) => setLabel(e.target.value)} maxLength={500} required aria-invalid={declError === "INVALID_INPUT" && !label.trim() ? true : undefined} aria-describedby={declError ? "decl-error" : undefined} />
          </label>
          <div className={s.grid2}>
            <label className={s.field}>Declared on
              <input type="date" value={declaredOn} onChange={(e) => setDeclaredOn(e.target.value)} aria-describedby={declError ? "decl-error" : undefined} />
            </label>
            <label className={s.field}>Told the insurer?
              <select value={toInsurer} onChange={(e) => setToInsurer(e.target.value as "" | "yes" | "no")}>
                <option value="">Not sure</option><option value="yes">Yes</option><option value="no">No</option>
              </select>
            </label>
          </div>
          <div className={s.row}><button type="submit" className="k-btn" disabled={busy || members === null || !memberId || !label.trim()}>Save declaration</button></div>
        </form>
        {decls.length > 0 ? (
          <ul className={s.list} aria-label="Saved declarations">
            {decls.map((d) => <DeclarationRow key={d.id} declaration={d} personName={nameOf(d.memberId)} onSave={saveDeclaration} onDelete={deleteDeclaration} busy={busy} error={rowErrors[d.id] ?? null} />)}
          </ul>
        ) : null}
      </SectionHeading>

      <SectionHeading title="Premium you paid" description="When, how much and how, so renewals and claims line up.">
        <form className={s.card} onSubmit={(e) => void addPremium(e)}>
          {premiumError ? <p className={s.alert} id="premium-error" role="alert">{errorText(premiumError)}</p> : null}
          {!current ? <p className={s.quiet}>Add a policy first. <Link href="/covers/add">Add a policy</Link></p> : null}
          <div className={s.grid2}>
            <label className={s.field}>Amount in rupees
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" required aria-invalid={premiumError === "INVALID_INPUT" && paiseFrom(amount) === null ? true : undefined} aria-describedby={premiumError ? "premium-error" : undefined} />
            </label>
            <label className={s.field}>Paid on
              <input type="date" value={paidOn} max={todayIso()} onChange={(e) => setPaidOn(e.target.value)} required aria-invalid={premiumError === "INVALID_INPUT" && !paidOn ? true : undefined} aria-describedby={premiumError ? "premium-error" : undefined} />
            </label>
            <label className={s.field}>How
              <select value={channel} onChange={(e) => setChannel(e.target.value as PaymentChannel)}>{PAYMENT_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_TEXT[c]}</option>)}</select>
            </label>
            <label className={s.field}>Via
              <select value={via} onChange={(e) => setVia(e.target.value as PaidVia)}>{PAID_VIA.map((v) => <option key={v} value={v}>{VIA_TEXT[v]}</option>)}</select>
            </label>
          </div>
          {via === "agent" ? (
            <div className={s.grid2}>
              <label className={s.field}>Agent name<input value={agentName} onChange={(e) => setAgentName(e.target.value)} maxLength={120} autoComplete="off" /></label>
              <label className={s.field}>Agent code<input value={agentCode} onChange={(e) => setAgentCode(e.target.value)} maxLength={120} autoComplete="off" /></label>
            </div>
          ) : null}
          <div className={s.row}><button type="submit" className="k-btn" disabled={busy || !current || paiseFrom(amount) === null}>Save premium</button></div>
        </form>
        {pays.length > 0 ? (
          <ul className={s.list} aria-label="Saved premiums">
            {pays.map((p) => (
              <li key={p.id} className={s.entry}>
                {rowErrors[p.id] ? <p className={s.alert} role="alert">{rowErrorText(rowErrors[p.id]!)}</p> : null}
                <b>{formatValue(p.amountPaise, "paise")}</b>
                <span>{p.paidOn} &middot; {CHANNEL_TEXT[p.channel as PaymentChannel] ?? "Not sure"}</span>
                <div className={s.row}><ConfirmDelete what={`premium of ${formatValue(p.amountPaise, "paise")} paid on ${p.paidOn}`} busy={busy} onConfirm={() => void deletePremium(p)} /></div>
              </li>
            ))}
          </ul>
        ) : null}
      </SectionHeading>

      <div className={s.row}>
        <Link className="k-btn" href={reviewHref}>Continue to review</Link>
        <Link className="k-btn k-btn--secondary" href={reviewHref}>Skip for now</Link>
      </div>
    </div>
  );
}
