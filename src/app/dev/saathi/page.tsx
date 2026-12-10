"use client";

// Development-only gallery of every Saathi state with a replay button and a speech bubble demo. Returns 404 in
// production so the mascot can be reviewed without shipping a public page.
import { useState } from "react";
import { notFound } from "next/navigation";
import { Saathi, SAATHI_STATES } from "@/components/saathi";

export default function SaathiGalleryPage() {
  // Bumping a state's key remounts it, which replays one-shot poses that would otherwise not re-trigger.
  const [replays, setReplays] = useState<Record<string, number>>({});
  const [bubbleRun, setBubbleRun] = useState(0);
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main style={{ padding: 24, display: "flex", flexDirection: "column", gap: 24 }}>
      <h1>Saathi states</h1>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 32 }}>
        {SAATHI_STATES.map((state) => (
          <figure key={state} style={{ margin: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
            <Saathi key={replays[state] ?? 0} state={state} label={`Saathi ${state}`} />
            <figcaption>{state}</figcaption>
            <button type="button" onClick={() => setReplays((r) => ({ ...r, [state]: (r[state] ?? 0) + 1 }))}>Replay</button>
          </figure>
        ))}
      </div>
      <section style={{ paddingTop: 48 }}>
        <h2>Speech bubble</h2>
        <Saathi key={bubbleRun} line="Reading page 4 of 12" label="Saathi with a message" />
        <div><button type="button" onClick={() => setBubbleRun((n) => n + 1)}>Show line</button></div>
      </section>
    </main>
  );
}
