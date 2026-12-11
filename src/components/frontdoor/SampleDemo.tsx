"use client";

// Sample policy card for the front door: a visitor picks Maa, Papa or You and sees how Knowvia answers one question
// from one policy. It is fixed illustration content, labelled "This is a sample", and never reads or stores real data.
import { useState, type KeyboardEvent } from "react";
import { Saathi, type SaathiState } from "@/components/saathi";
import { SwChip } from "@/components/sw";
import { Icon, type IconName } from "@/components/ui/Icon";
import styles from "./frontdoor.module.css";

type RowTone = "good" | "warn" | "unk" | "next";
type SampleRow = { icon: IconName; tone: RowTone; text: string; page?: string };
type SamplePerson = { id: string; label: string; mood: SaathiState; rows: SampleRow[] };

const COVERED_MAA: SampleRow = { icon: "check", tone: "good", text: "Covered after 2-year wait (ended Mar 2026)", page: "Page 11" };
const ROOM_LIMIT: SampleRow = { icon: "question", tone: "unk", text: "Room limit may cut the bill", page: "Page 7" };

const PEOPLE: SamplePerson[] = [
  {
    id: "maa",
    label: "Maa",
    mood: "nod",
    rows: [COVERED_MAA, ROOM_LIMIT, { icon: "arrow-right", tone: "next", text: "Next: check the room rent before admission" }],
  },
  {
    id: "papa",
    label: "Papa",
    mood: "tilt",
    rows: [
      { icon: "clock", tone: "warn", text: "Waiting: the 2-year wait ends Jun 2027", page: "Page 11" },
      ROOM_LIMIT,
      { icon: "arrow-right", tone: "next", text: "Next: plan the surgery after Jun 2027 if you can" },
    ],
  },
  {
    id: "you",
    label: "You",
    mood: "nod",
    rows: [
      COVERED_MAA,
      { icon: "check", tone: "good", text: "Day-care procedure, no overnight stay needed", page: "Page 9" },
      { icon: "arrow-right", tone: "next", text: "Next: keep the eye doctor’s note for the claim" },
    ],
  },
];

const TONE_CLASS: Record<RowTone, string> = { good: styles.rowGood, warn: styles.rowWarn, unk: styles.rowUnk, next: styles.rowNext };

export function SampleDemo() {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = PEOPLE.find((person) => person.id === pickedId) ?? null;

  // Keys 1-3 pick the nth chip only while focus is inside the chip group, so they never fight page shortcuts.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const person = PEOPLE[Number(event.key) - 1];
    if (person) setPickedId(person.id);
  }

  return (
    <div className={styles.sample}>
      <div className={styles.sampleHead}>
        <span className={styles.samplePill}>This is a sample</span>
        <Saathi size={48} state={picked?.mood ?? "idle"} />
      </div>
      <p id="sample-q" className={styles.sampleQ}>Try it: who is covered for cataract surgery?</p>
      <div role="group" aria-labelledby="sample-q" className={styles.chips} onKeyDown={onKeyDown}>
        {PEOPLE.map((person) => (
          <SwChip key={person.id} selected={person.id === pickedId} onSelect={() => setPickedId(person.id)}>
            {person.label}
          </SwChip>
        ))}
      </div>
      <div aria-live="polite" className={styles.sampleAnswer}>
        {picked ? (
          <ul key={picked.id} className={styles.rows}>
            {picked.rows.map((row) => (
              <li key={row.text} className={`${styles.row} ${TONE_CLASS[row.tone]}`}>
                <Icon name={row.icon} size={20} />
                <span className={styles.rowText}>{row.text}</span>
                {row.page ? <span className={styles.pageChip}>{row.page}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.sampleHint}>Pick a person to see what this policy says.</p>
        )}
      </div>
    </div>
  );
}
