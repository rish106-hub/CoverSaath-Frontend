"use client";

// Answer parts shared by the /chat page and the Ask panel: source chips, insurer contact rows and the e-mail draft. They were private to
// ChatView; the Ask panel now answers from chat v1 too, so both render the same backend words the same way. Nothing here builds a verdict,
// a lead or any "check with the insurer" line: the backend owns the answer text and statuses.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { TurnAnswer } from "@/adapters/chat-contract";
import { INSURER_SOURCE, INSURER_UNCHECKED_LABEL, clipQuote, insurerLine, isInsurerUnchecked } from "@/adapters/insurer-tier";
import { ClarifyCard } from "./ClarifyCard";
import s from "./chat.module.css";

export const DOC_LABEL: Record<string, string> = { policy_schedule: "Policy schedule", policy_wording: "Policy terms and conditions", endorsement: "Endorsement", [INSURER_SOURCE]: INSURER_UNCHECKED_LABEL };

export type Cite = { documentKind?: string | null; page?: number | null };
export const isInsurerCite = (c: Cite): boolean => c.documentKind === INSURER_SOURCE;

/** Document and page for each source the answer rests on, from the answer's own citations and those on its facts. Deduplicated.
 *  The insurer's wording is its own line, "From the insurer's wording, not checked" (FOR LEGAL REVIEW), never "Your document". */
export function citationLines(a: TurnAnswer): string[] {
  const fromSources: Cite[] = (a.sources ?? []).map((x) => ({ documentKind: x.documentKind === "policy_schedule" ? "policy_schedule" : x.kind === "wording" ? "policy_wording" : x.kind, page: x.page }));
  // The card's insurer-tier sources (ida_wording, not checked) read the same as the stream's insurer sources.
  const fromCard: Cite[] = (a.card?.sources ?? []).filter((c) => isInsurerUnchecked(c.tier, c.status)).map((c) => ({ documentKind: INSURER_SOURCE, page: c.page }));
  const all: Cite[] = [...fromSources, ...fromCard, ...(a.citations ?? []), ...a.factsUsed.map((f) => f.citation).filter((c): c is NonNullable<typeof c> => Boolean(c))];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of all) {
    const line = isInsurerCite(c) ? insurerLine(c.page) : `${c.documentKind ? DOC_LABEL[c.documentKind] ?? "Your document" : "Your document"}${c.page ? `, page ${c.page}` : ""}`;
    if (!seen.has(line)) { seen.add(line); out.push(line); }
  }
  return out;
}

/** Quotes of insurer-tier sources on the card, at most 160 characters each. No link: there is no document of the household behind them. */
export function insurerQuotes(a: TurnAnswer): string[] {
  const quotes = [...(a.card?.sources ?? []).filter((c) => isInsurerUnchecked(c.tier, c.status)).map((c) => c.quote), ...(a.sources ?? []).filter((x) => x.kind === INSURER_SOURCE).map((x) => x.quote)];
  return [...new Set(quotes.map((q) => clipQuote(q)).filter((q): q is string => Boolean(q)))];
}

export function Citations({ a }: { a: TurnAnswer }) {
  const lines = citationLines(a);
  if (lines.length === 0) return null;
  const quotes = insurerQuotes(a);
  return (
    <div>
      <p className={s.small}>Sources</p>
      <ul className={s.facts} aria-label="Sources">
        {lines.map((l) => <li key={l} className={s.chip}>{l}</li>)}
      </ul>
      {quotes.map((q) => <p key={q} className={s.small}><q>{q}</q></p>)}
    </div>
  );
}

/** The insurer helpline or e-mail the backend guard attached. The BFF contract already refused anything but a toll-free number or an e-mail; the link is a plain tel: or mailto:, no call button. */
export function contactHref(c: { kind: "phone" | "email"; value: string }): string {
  return c.kind === "phone" ? `tel:${c.value.replace(/\D/g, "")}` : `mailto:${encodeURIComponent(c.value)}`;
}

// FOR LEGAL REVIEW: grievance rows use fixed labels here, not the backend's "Call your insurer" wording, so no row reads as a call button.
export const GRIEVANCE_LABELS = { phone: "Grievance helpline", email: "Grievance e-mail" } as const;

/** Longest mailto: URL offered as a button. Some mail apps and Windows handlers cut longer ones, so past this only "Copy email" is shown. */
export const MAILTO_MAX_LENGTH = 1800;

/** mailto: with the validated address, subject and body only. Line breaks are CRLF (RFC 6068). Never a cc, bcc or any other header. */
export function draftHref(to: string, d: { subject: string; body: string }): string {
  const q = `subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body.replace(/\n/g, "\r\n"))}`;
  return `mailto:${to}?${q}`;
}

/** Plain text put on the clipboard: the person pastes it into any mail app. */
export function draftClipboardText(to: string, d: { subject: string; body: string }): string {
  return `To: ${to}\nSubject: ${d.subject}\n\n${d.body}`;
}

// FOR LEGAL REVIEW: every visible word of the e-mail draft controls below is proposed copy, not final.
export const DRAFT_COPY = {
  send: "Email insurer", // FOR LEGAL REVIEW
  copy: "Copy email", // FOR LEGAL REVIEW
  copied: "Copied", // FOR LEGAL REVIEW
  preview: "See the e-mail", // FOR LEGAL REVIEW
  tooLong: "This e-mail is long. Copy it into your mail app.", // FOR LEGAL REVIEW
  selectFallback: "Select the text and copy it.", // FOR LEGAL REVIEW
} as const;

/**
 * The prefilled e-mail under an e-mail contact row. The draft lives only in the chat message state: it leaves through the mailto: the person
 * taps or the clipboard, and is never logged or sent to analytics. The body is shown as text (never HTML) with its line breaks kept.
 */
export function EmailDraft({ to, draft }: { to: string; draft: { subject: string; body: string } }) {
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [selectNow, setSelectNow] = useState(false);
  const preview = useRef<HTMLPreElement>(null);
  const href = draftHref(to, draft);
  const fitsMailto = href.length <= MAILTO_MAX_LENGTH;
  const text = draftClipboardText(to, draft);

  // The preview is only in view once its <details> is open, so the selection waits for that render.
  useEffect(() => {
    if (!selectNow || !preview.current) return;
    const range = document.createRange();
    range.selectNodeContents(preview.current);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    setSelectNow(false);
  }, [selectNow]);

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
      setNote(DRAFT_COPY.copied);
    } catch {
      // Non-secure context or permission refused: show the text selected so the person can copy it by hand.
      setOpen(true);
      setSelectNow(true);
      setNote(DRAFT_COPY.selectFallback);
    }
  }

  return (
    <div style={{ flexBasis: "100%" }} data-role="email-draft">
      <div className={s.row}>
        {fitsMailto ? <a className="k-btn k-btn--secondary" href={href}>{DRAFT_COPY.send}</a> : null}
        <button type="button" className="k-btn k-btn--secondary" onClick={() => void copy()}>{DRAFT_COPY.copy}</button>
      </div>
      {fitsMailto ? null : <p className={s.quiet}>{DRAFT_COPY.tooLong}</p>}
      {note ? <p className={s.quiet} role="status">{note}</p> : null}
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{DRAFT_COPY.preview}</summary>
        <p className={s.small}>{draft.subject}</p>
        <pre ref={preview} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "inherit", fontSize: "inherit", fontWeight: "inherit", lineHeight: "inherit", margin: 0 }}>{draft.body}</pre>
      </details>
    </div>
  );
}

export function ContactActions({ a }: { a: TurnAnswer }) {
  const rows = (a.card?.actions ?? []).flatMap((x) => (x.contact ? [{ kind: x.kind, contactId: x.contactId, label: x.kind === "grievance_path" ? GRIEVANCE_LABELS[x.contact.kind] : x.label, contact: x.contact, emailDraft: x.kind === "show_contact" && x.contact.kind === "email" ? x.emailDraft : undefined }] : []));
  if (rows.length === 0) return null;
  return (
    <ul className={s.contacts} aria-label="Insurer contact">
      {rows.map((r, i) => (
        <li key={`${r.kind}-${r.contactId ?? ""}-${i}`}>
          <span>{r.label}</span>
          <a href={contactHref(r.contact)}>{r.contact.value}</a>
          {r.emailDraft ? <EmailDraft to={r.contact.value} draft={r.emailDraft} /> : null}
        </li>
      ))}
    </ul>
  );
}

/** The v1 answer extras the Ask panel shows under the answer text: unverified-figures line, page chips, insurer contact rows, clarification card, unsettled-details link. No fact chips. */
export function AnswerExtras({
  a,
  onNavigate,
  onClarify,
  originalQuestion = "",
  busy,
}: {
  a: TurnAnswer;
  onNavigate?: () => void;
  onClarify?: (message: string) => void;
  originalQuestion?: string;
  busy?: boolean;
}) {
  return (
    <>
      {a.modelStatus === "numbers_unverified" ? <p className={s.quiet} data-role="numbers-unverified">The figures in this answer are not matched to a fact in your cover.</p> : null}
      <Citations a={a} />
      <ContactActions a={a} />
      {a.card?.clarifications && onClarify ? (
        <ClarifyCard clarifications={a.card.clarifications} originalQuestion={originalQuestion} onSubmit={onClarify} disabled={busy} />
      ) : null}
      {a.openConflicts.length > 0 ? <p className={s.quiet}>Some details in your cover are not settled. <Link href="/covers/review" onClick={onNavigate}>Review them</Link>.</p> : null}
    </>
  );
}
