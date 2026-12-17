"use client";

// Interactive clarification prompt card shared by /chat and the Ask drawer.
// Why it exists: when an answer depends on missing policyholder context, the backend attaches `card.clarifications`; this card lets the user pick chips or add a short note and sends the formatted follow-up turn back in the same thread.

import { useRef, useState } from "react";
import { CHAT_MESSAGE_MAX, type ClarificationsView, type ClarifyQuestionView } from "@/adapters/chat-contract";
import s from "./chat.module.css";

export type ClarifyCardProps = {
  clarifications: ClarificationsView;
  originalQuestion: string;
  onSubmit: (message: string) => void;
  disabled?: boolean;
};

/** Formats selected clarification options and optional custom note into one follow-up turn capped at CHAT_MESSAGE_MAX. */
export function formatClarificationReply(
  originalQuestion: string,
  clarifications: ClarificationsView,
  selections: Record<string, string[]>,
  customText: string,
): string {
  const parts: string[] = [];
  for (const q of clarifications.questions) {
    const picked = selections[q.id];
    if (picked && picked.length > 0) parts.push(`${q.header}: ${picked.join(", ")}`);
  }
  const trimmedCustom = customText.trim();
  if (trimmedCustom) parts.push(`Other: ${trimmedCustom}`);

  const details = parts.join("; ");
  const orig = originalQuestion.trim();
  if (!orig) return details.slice(0, CHAT_MESSAGE_MAX);

  const prefix = `${orig} (Details: `;
  const suffix = ")";
  const full = `${prefix}${details}${suffix}`;
  if (full.length <= CHAT_MESSAGE_MAX) return full;

  // Keep the closing parenthesis when truncated so the wrapped message stays well-formed within CHAT_MESSAGE_MAX.
  if (prefix.length >= 990) return `${full.slice(0, CHAT_MESSAGE_MAX - 1)}${suffix}`;
  const maxDetails = CHAT_MESSAGE_MAX - prefix.length - suffix.length;
  return `${prefix}${details.slice(0, maxDetails)}${suffix}`;
}

export function ClarifyCard({ clarifications, originalQuestion, onSubmit, disabled }: ClarifyCardProps) {
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customText, setCustomText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  // Guard synchronous double-clicks before React commits `submitted = true`.
  const submittedRef = useRef(false);

  const isLocked = disabled === true || submitted;
  const hasSelection = clarifications.questions.some((q) => (selections[q.id]?.length ?? 0) > 0);
  const canSubmit = !isLocked && (hasSelection || customText.trim().length > 0);

  const toggleOption = (q: ClarifyQuestionView, label: string) => {
    if (isLocked) return;
    setSelections((prev) => {
      const current = prev[q.id] ?? [];
      const selected = current.includes(label);
      if (!q.multiSelect) return { ...prev, [q.id]: selected ? [] : [label] };
      return { ...prev, [q.id]: selected ? current.filter((item) => item !== label) : [...current, label] };
    });
  };

  const handleContinue = () => {
    if (!canSubmit || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitted(true);
    onSubmit(formatClarificationReply(originalQuestion, clarifications, selections, customText));
  };

  return (
    <div className={s.clarify} data-role="clarify-card">
      <p className={s.clarifyIntro}>{clarifications.intro}</p>
      {clarifications.questions.map((q) => {
        const picked = selections[q.id] ?? [];
        return (
          <div key={q.id} className={s.clarifyGroup}>
            <span className={s.clarifyHeader}>{q.header}</span>
            <p className={s.clarifyPrompt}>{q.prompt}</p>
            <div className={s.clarifyOptions} role="group" aria-label={q.header}>
              {q.options.map((opt) => {
                const selected = picked.includes(opt.label);
                return (
                  <button
                    key={opt.label}
                    type="button"
                    className={s.clarifyOptionChip}
                    aria-pressed={selected}
                    disabled={isLocked}
                    onClick={() => toggleOption(q, opt.label)}
                  >
                    <span>{opt.label}</span>
                    {opt.description ? <span className={s.clarifyOptionChipDesc}>{opt.description}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <label className={s.field}>
        Other (optional)
        <input
          type="text"
          className={s.clarifyOther}
          value={customText}
          maxLength={160}
          disabled={isLocked}
          onChange={(e) => setCustomText(e.target.value)}
        />
      </label>
      <div className={s.clarifyActions}>
        <button type="button" className="k-btn k-btn--primary" disabled={!canSubmit} onClick={handleContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}
