"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useMe } from "@/components/shell/useMe";
import styles from "./AdultAttestation.module.css";

// Adult attestation (B21, app side): one tick that the person is 18 or older, recorded once through /api/app/attestation.
// Used on the first onboarding step and, until it is recorded, as a one-time blocking card in the app shell.
// FOR LEGAL REVIEW: the wording of the checkbox, heading and button is not final.

export type AttestationSurface = "onboarding" | "settings";
/** off: demo or signed-out, nothing to ask. error: the check itself failed, so each surface decides whether to block. */
export type AttestationStatus = "off" | "loading" | "required" | "attested" | "error";

const call = (method: "GET" | "POST", body?: unknown) =>
  fetch("/api/app/attestation", {
    method,
    cache: "no-store",
    headers: { "x-knowvia-app": "1", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/**
 * Whether the signed-in person has attested. A demo session counts as attested and the backend is never asked: the server answers
 * for demo, and this hook does not even call it until `me` says the session is a real one.
 */
export function useAdultAttestation(): { status: AttestationStatus; markAttested: () => void } {
  const { state: me } = useMe();
  const real = me.status === "ready" && me.me.source === "backend";
  const settled = me.status === "ready" || me.status === "signed-out" || me.status === "down";
  const [answer, setAnswer] = useState<"attested" | "required" | "error" | null>(null);
  useEffect(() => {
    if (!settled || !real) return;
    let live = true;
    call("GET")
      .then(async (res) => {
        const b = (await res.json().catch(() => null)) as { attested?: unknown } | null;
        if (live) setAnswer(res.ok && typeof b?.attested === "boolean" ? (b.attested ? "attested" : "required") : "error");
      })
      .catch(() => live && setAnswer("error"));
    return () => {
      live = false;
    };
  }, [settled, real]);
  // Derived, not stored: demo and signed-out sessions are "off" the moment `me` settles, with no backend call.
  const status: AttestationStatus = !settled ? "loading" : !real ? "off" : (answer ?? "loading");
  return { status, markAttested: useCallback(() => setAnswer("attested"), []) };
}

export function AdultAttestationCard({ surface, onAttested }: { surface: AttestationSurface; onAttested: () => void }) {
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);

  const confirm = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await call("POST", { surface });
      if (!res.ok) throw new Error("not recorded");
      onAttested();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className={styles.h}>Before you go on</h2>
      <label className={styles.row}>
        <input ref={box} type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
        <span>I am 18 or older</span>
      </label>
      {failed ? <p role="alert" className={styles.err}>We could not save that. Please try again.</p> : null}
      <button type="button" className={styles.btn} disabled={!ticked || busy} onClick={confirm}>Continue</button>
    </section>
  );
}

/** App shell mount: a blocking card, shown only when the backend says this real session has not attested. */
export function AdultAttestationGate() {
  const { status, markAttested } = useAdultAttestation();
  if (status !== "required") return null;
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Confirm your age">
      <AdultAttestationCard surface="settings" onAttested={markAttested} />
    </div>
  );
}
