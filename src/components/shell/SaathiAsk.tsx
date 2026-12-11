"use client";

// Saathi, bottom-right: the second, equal way into Ask (the top-bar button is the first).
// Mounted once by AppShell so every app page has the same entry point; it steps aside while the Ask panel is open.
import { useAgent } from "@/components/agent";
import { Saathi, useSaathiVisible } from "@/components/saathi";
import styles from "./SaathiAsk.module.css";

export function SaathiAsk() {
  const { open, view } = useAgent();
  const [visible] = useSaathiVisible();
  if (!visible) return null;
  return (
    <button
      type="button"
      className={styles.fab}
      aria-label="Ask Saathi a question"
      data-testid="saathi-ask"
      data-hidden={view !== "closed" ? "true" : "false"}
      onClick={(e) => open(e.currentTarget, { mode: "text" })}
    >
      <Saathi size={64} state="idle" />
    </button>
  );
}
