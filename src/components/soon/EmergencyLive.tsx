"use client";

// Live emergency actions: two phone numbers and the network hospital finder.
// Exists so someone in a hospital corridor gets a number to call instantly, with no signed-in-state gating and no motion.
import Link from "next/link";
import styles from "./soon.module.css";

export function EmergencyLive() {
  return (
    <section className={styles.live} data-testid="emergency-live" aria-labelledby="emergency-call">
      <h2 id="emergency-call" className={styles.title}>Call for help now</h2>
      {/* FOR LEGAL REVIEW: health-service promise ("cashless care"); confirm wording before launch. */}
      <p className={styles.line}>Call first. Then find a network hospital that takes your policy for cashless care.</p>
      <div className={styles.actions}>
        <a className={styles.action} data-btn="primary" href="tel:112">Call 112</a>
        <a className={styles.action} data-btn="secondary" data-btn-tone="danger" href="tel:108">Call 108 (ambulance)</a>
        <Link className={styles.action} data-btn="secondary" href="/hospitals">Find network hospitals</Link>
      </div>
    </section>
  );
}
