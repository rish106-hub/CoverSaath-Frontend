"use client";

// ReadySummary: the ready step. Everything on screen is backend wording; suggested questions are plain text, not links or chips.
import Link from "next/link";
import type { SetupView } from "@/adapters/setup-contract";
import s from "./setup.module.css";

type ReadyStep = Extract<SetupView, { step: "ready" }>;

export function ReadySummary({ view, holdingId }: { view: ReadyStep; holdingId: string }) {
  const id = encodeURIComponent(holdingId);
  const { lines, detailLines, suggestedQuestions } = view.summary;
  return (
    <div className={s.stack}>
      <section className={s.card}>
        <ul className={s.list}>{lines.map((l, n) => <li key={n}>{l}</li>)}</ul>
        {detailLines.length > 0 ? <ul className={s.list}>{detailLines.map((l, n) => <li key={n}>{l}</li>)}</ul> : null}
        {suggestedQuestions.length > 0 ? <ul className={s.list}>{suggestedQuestions.map((q, n) => <li key={n}>{q}</li>)}</ul> : null}
      </section>
      <div className={s.row}>
        <Link href={`/chat?holding=${id}`} className={s.linkPrimary}>Open chat</Link>
        <Link href={`/covers/review?holding=${id}`} className={s.linkOutline}>See what we found</Link>
      </div>
    </div>
  );
}
