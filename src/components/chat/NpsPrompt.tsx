"use client";

// The one-time "how likely are you to recommend us" question, 0 to 10 as chips plus "Not now". The backend decides when to ask (npsDue
// true on exactly one answer); this component only shows it and sends the choice. It removes itself after a choice, and for the rest of
// the session when the backend answers CHAT_FEEDBACK_DISABLED.

import { useRef, useState } from "react";
import { FEEDBACK_DISABLED_CODE } from "@/adapters/chat-contract";
import { sendNps } from "@/adapters/threads";
import { AdapterError } from "@/adapters/types";
import { SwButton } from "@/components/sw/SwButton";
import { SwChip } from "@/components/sw/SwChip";
import s from "./chat.module.css";

const SCORES = Array.from({ length: 11 }, (_, i) => i);

export function NpsPrompt({ onDisabled }: { onDisabled: () => void }) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  // A ref, not `busy`: two clicks in the same tick would both read busy=false from the closure and post twice.
  const inFlight = useRef(false);
  const [failed, setFailed] = useState(false);

  async function send(input: { score: number } | { dismissed: true }) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await sendNps(input);
      setDone(true);
    } catch (e) {
      if (e instanceof AdapterError && e.code === FEEDBACK_DISABLED_CODE) { onDisabled(); return; }
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (done) return null;
  return (
    <div data-role="nps-prompt">
      <p className={s.small}>How likely are you to recommend Knowvia to a friend or family member? 0 means unlikely, 10 means very likely.</p>
      <div className={s.row} role="group" aria-label="Likelihood to recommend, 0 to 10">
        {SCORES.map((n) => <SwChip key={n} selected={false} onSelect={busy ? undefined : () => void send({ score: n })}>{String(n)}</SwChip>)}
      </div>
      <div className={s.row}>
        <SwButton variant="quiet" disabled={busy} onClick={() => void send({ dismissed: true })}>Not now</SwButton>
      </div>
      {failed ? <p className={s.alert} role="alert">Saving failed. Try again.</p> : null}
    </div>
  );
}
