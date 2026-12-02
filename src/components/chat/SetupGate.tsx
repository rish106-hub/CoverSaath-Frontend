"use client";

// Panel shown in place of the conversation while a holding's setup is not finished. It exists so the household declares each person's
// conditions before chat answers questions about illnesses. It only offers the way to setup or a one-visit skip; it decides nothing.

import Link from "next/link";
import { SectionHeading } from "@/components/type";
import s from "./chat.module.css";

export function SetupGate({ holdingId, onSkip }: { holdingId: string; onSkip: () => void }) {
  return (
    <SectionHeading title="Finish setup">
      {/* FOR LEGAL REVIEW (D5): wording is the default pending owner sign-off. */}
      <p className={s.quiet}>Answers about illnesses are more exact once you finish setup.</p>
      <div className={s.row}>
        <Link className="k-btn" href={`/covers/setup?holding=${encodeURIComponent(holdingId)}`}>Finish setup</Link>
        <button type="button" className="k-btn k-btn--secondary" onClick={onSkip}>Skip for now</button>
      </div>
    </SectionHeading>
  );
}
