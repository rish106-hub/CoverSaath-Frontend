"use client";

// Thumbs under one answer, and closed reason chips after a thumbs down. It exists so a family can tell us whether an answer helped without
// typing anything. It renders only when the backend sent the `npsDue` key on that answer (the caller decides), and it removes itself for
// the rest of the session when the backend answers CHAT_FEEDBACK_DISABLED.

import { useRef, useState } from "react";
import { FEEDBACK_DISABLED_CODE, FEEDBACK_REASONS, FEEDBACK_REASONS_MAX, FEEDBACK_REASON_LABEL } from "@/adapters/chat-contract";
import { sendAnswerFeedback } from "@/adapters/threads";
import { SwButton } from "@/components/sw/SwButton";
import { SwChip } from "@/components/sw/SwChip";
import { AdapterError } from "@/adapters/types";
import s from "./chat.module.css";

type Reason = (typeof FEEDBACK_REASONS)[number];
type Stage = "ask" | "reasons" | "sending" | "thanks" | "failed";

export function AnswerFeedback({ turnId, onDisabled }: { turnId: string; onDisabled: () => void }) {
  const [stage, setStage] = useState<Stage>("ask");
  // A ref, not `stage`: two clicks in the same tick would both read the old stage and send twice.
  const inFlight = useRef(false);
  const [reasons, setReasons] = useState<Reason[]>([]);

  async function submit(value: "up" | "down", picked: Reason[]) {
    if (inFlight.current) return;
    inFlight.current = true;
    setStage("sending");
    try {
      await sendAnswerFeedback(turnId, { value, ...(value === "down" && picked.length > 0 ? { reasons: picked } : {}) });
      setStage("thanks");
    } catch (e) {
      if (e instanceof AdapterError && e.code === FEEDBACK_DISABLED_CODE) { onDisabled(); return; }
      setStage("failed");
    } finally {
      inFlight.current = false;
    }
  }

  const toggle = (r: Reason) => setReasons((all) => (all.includes(r) ? all.filter((x) => x !== r) : all.length >= FEEDBACK_REASONS_MAX ? all : [...all, r]));

  if (stage === "thanks") return <p className={s.quiet} role="status" data-role="feedback-thanks">Thanks for telling us.</p>;
  return (
    <div data-role="answer-feedback">
      {stage === "reasons" ? (
        <>
          <p className={s.small}>What went wrong? Pick up to {FEEDBACK_REASONS_MAX}.</p>
          <div className={s.row} role="group" aria-label="What went wrong">
            {FEEDBACK_REASONS.map((r) => <SwChip key={r} selected={reasons.includes(r)} onSelect={() => toggle(r)}>{FEEDBACK_REASON_LABEL[r]}</SwChip>)}
          </div>
          <div className={s.row}>
            <SwButton variant="secondary" onClick={() => void submit("down", reasons)}>Send</SwButton>
          </div>
        </>
      ) : (
        <>
          <p className={s.small}>Was this answer helpful?</p>
          <div className={s.row} role="group" aria-label="Was this answer helpful">
            <SwChip selected={false} onSelect={stage === "sending" ? undefined : () => void submit("up", [])}>Helpful</SwChip>
            <SwChip selected={false} onSelect={stage === "sending" ? undefined : () => setStage("reasons")}>Not helpful</SwChip>
          </div>
        </>
      )}
      {stage === "failed" ? <p className={s.alert} role="alert">Saving failed. Try again.</p> : null}
    </div>
  );
}
