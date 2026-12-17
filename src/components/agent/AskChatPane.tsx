"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { adapters } from "@/adapters";
import { SourceLine } from "./SourceLine";
import { usePageContext } from "@/agent/page-context";
import { useBackend } from "@/adapters/mode";
import { isDemoSession } from "@/adapters/demo";
import { ChatConsentCard, useChatConsent } from "@/components/chat/ChatConsent";
import { AnswerExtras } from "@/components/chat/AnswerParts";
import { useAgent } from "./AgentProvider";
import styles from "./AskChat.module.css";

// FOR LEGAL REVIEW: the same sentence the /chat page shows. Real sessions keep the spoken words with the conversation.
const VOICE_SAVED = " The words you speak are saved with this conversation.";

/** The chat half of the Ask Knowvia panel: shared thread, one input, mic for dictation. Loaded on first expand. */
export function AskChatPane() {
  const { chatOpen, thread, thinking, hold, submit, close, toggleMic } = useAgent();
  const ctx = usePageContext();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // Real sessions need the question go-ahead before the first question (without it answers are rules-only). Demo and the in-memory mock set are unchanged.
  const cc = useChatConsent(!useBackend || isDemoSession(), chatOpen);
  const needConsent = cc.consent !== true;
  const canSpeak = typeof window !== "undefined" && adapters.voice.supported();

  useEffect(() => { if (chatOpen) input.current?.focus(); }, [chatOpen]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end" }); }, [thread.length, thinking, chatOpen]);

  const send = () => {
    const said = text.trim();
    if (!said || needConsent) return;
    submit(said);
    setText("");
  };

  if (cc.consent === false) {
    return (
      <div className={styles.thread}>
        <ChatConsentCard c={cc} />
      </div>
    );
  }

  return (
    <>
      <div className={styles.thread} role="log" aria-live="polite" aria-label="Conversation">
        {thread.length === 0 ? (
          <div className={styles.empty}>
            <p>Ask about your cover, claims or the page you are on.</p>
            <div className={styles.starters}>
              {ctx.examples.slice(0, 3).map((e) => (
                <button key={e.say} type="button" className={styles.starter} disabled={needConsent} onClick={() => submit(e.say)}>{e.say}</button>
              ))}
            </div>
          </div>
        ) : null}
        {thread.map((m, i) => (m.role === "assistant" && !m.text && !m.error ? null : (
          <div key={m.id} className={`${styles.msg} ${m.role === "user" ? styles.mine : styles.theirs}`}>
            {m.error ? <p role="alert">{m.text}</p> : m.text ? <p>{m.text}</p> : null}
            {m.answer ? (
              <AnswerExtras
                a={m.answer}
                onNavigate={close}
                onClarify={submit}
                originalQuestion={(() => {
                  for (let j = i - 1; j >= 0; j -= 1) {
                    if (thread[j]?.role === "user") return thread[j]!.text;
                  }
                  return "";
                })()}
                busy={thinking}
              />
            ) : null}
            {m.role === "assistant" && !m.answer && !m.error ? <SourceLine sources={m.sources} status={m.answerStatus} /> : null}
            {m.route ? (
              <Link href={m.route} className="k-btn k-btn--sm" onClick={close}>{m.goLabel ?? "Open"}</Link>
            ) : null}
          </div>
        )))}
        {thinking ? <div className={`${styles.msg} ${styles.theirs} ${styles.dots}`} role="status" aria-label="Knowvia is replying"><i /><i /><i /></div> : null}
        <div ref={end} />
      </div>

      <form className={styles.form} onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input ref={input} className={styles.input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question" aria-label="Message to Ask Knowvia" autoComplete="off" />
        {canSpeak ? (
          <button type="button" className="k-btn" aria-pressed={hold.state === "listening"} onClick={toggleMic} aria-label="Speak your question">
            {hold.state === "listening" ? "Stop" : "Speak"}
          </button>
        ) : null}
        <button type="submit" className="k-btn k-btn--primary" disabled={needConsent || !text.trim()}>Send</button>
      </form>
      {/* FOR LEGAL REVIEW: names where the audio goes. The region stays mounted so a change of recipient is announced. */}
      <p className={styles.source} role="status" aria-live="polite">{canSpeak ? `${adapters.voice.notice ?? ""}${useBackend && !isDemoSession() ? VOICE_SAVED : ""}` : ""}</p>
    </>
  );
}
