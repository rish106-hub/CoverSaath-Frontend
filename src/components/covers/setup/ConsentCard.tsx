"use client";

// ConsentCard: the intake consent the backend asks for before the people step (owner decision D2). The wording is the step's own
// prompt and why from the view; the app adds only the Allow button. FOR LEGAL REVIEW: wording is backend-owned and not final.
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import s from "./setup.module.css";

export function ConsentCard({ prompt, why, onAllow }: { prompt: string; why: string; onAllow: (key: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  // One key per card so a retried tap is the same grant, never a second one. Made on the first tap, not during render.
  const key = useRef<string | null>(null);
  const keyForTap = () => (key.current ??= `k-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 100));
  return (
    <section className={s.card} aria-label={prompt}>
      <h2 className={s.cardTitle}>{prompt}</h2>
      <p className={s.lead}>{why}</p>
      <div className={s.row}>
        <Button state={busy ? "busy" : "idle"} onClick={async () => { setBusy(true); try { await onAllow(keyForTap()); } finally { setBusy(false); } }}>Allow</Button>
      </div>
    </section>
  );
}
