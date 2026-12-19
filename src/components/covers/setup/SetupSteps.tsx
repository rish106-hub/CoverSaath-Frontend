"use client";

// SetupSteps: client step switch for /covers/setup?holding=<id>. It renders the setup step the backend serves through adapters.setup
// and sends the owner's taps back as one answer per step, so the owner reaches the ready step. The app holds no setup wording, step
// order or rules: a view the contract cannot parse is a Reload state, never a half-rendered step.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { adapters } from "@/adapters";
import type { z } from "zod";
import { setupView, type SetupAnswer, type SetupView, type peopleView } from "@/adapters/setup-contract";
import { coverOut } from "@/adapters/covers-contract";
import { Button } from "@/components/ui";
import { POLL_MAX, POLL_MS } from "@/components/covers/wizard-copy";
import { ConditionCards } from "./ConditionCards";
import { ConsentCard } from "./ConsentCard";
import { InsurerCard } from "./InsurerCard";
import { JobRows } from "./JobRows";
import { OptionalConditions } from "./OptionalConditions";
import { PeopleCards } from "./PeopleCards";
import { ReadySummary } from "./ReadySummary";
import { DECLARED_STEP, OTHER_STEP, PEOPLE_STEP, POLICY_STEP } from "./steps";
import s from "./setup.module.css";

/** An answer without its revision: SetupSteps adds `ifMatch` from the view the person saw. */
export type Draft = SetupAnswer extends infer A ? (A extends { ifMatch: number } ? Omit<A, "ifMatch"> : never) : never;

// The backend gives people and conditions steps no main-button wording, so this one word is the only app-owned label for them.
const SAVE_LABEL = "Save";

const codeOf = (e: unknown): string => (typeof e === "object" && e !== null && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "");
const isPeople = (v: SetupView): v is z.infer<typeof peopleView> => v.step === PEOPLE_STEP && !isWait(v);
const isWait = (v: SetupView): boolean => v.step === PEOPLE_STEP && "reading" in v && (v.reading === "queued" || v.reading === "running");
// A people view with nobody read and no add-person edge gives the owner no way to name anyone, so it is a Reload state.
const peopleDeadEnd = (v: SetupView): boolean => isPeople(v) && !v.consent?.needed && v.items.length === 0 && !v.edgeOptions.some((e) => e.value === "add_person");

export function SetupSteps({ logoFiles = {} }: { logoFiles?: Record<string, string> }) {
  const holdingId = useSearchParams().get("holding");
  if (!holdingId) {
    return (
      <div className={s.page}>
        <Link href="/covers/add" className={s.linkPrimary}>Add a policy</Link>
      </div>
    );
  }
  // Keyed by holding: switching policy remounts the flow, so a late reply for the old policy cannot overwrite the new one.
  return <SetupFlow key={holdingId} holdingId={holdingId} logoFiles={logoFiles} />;
}

function SetupFlow({ holdingId, logoFiles }: { holdingId: string; logoFiles: Record<string, string> }) {
  const [view, setView] = useState<SetupView | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [consentForced, setConsentForced] = useState(false);
  const [tick, setTick] = useState(0);
  const [stalled, setStalled] = useState(false);
  const polls = useRef(0);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    try {
      const next = await adapters.setup.view(holdingId);
      if (!live.current) return;
      setView(next);
      setFailed(false);
    } catch {
      if (live.current) setFailed(true);
    } finally {
      if (live.current) setTick((t) => t + 1);
    }
  }, [holdingId]);

  // First read of the step; the setState calls happen after the awaited adapter call, not synchronously.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  // Poll while the backend is still reading the policy; stop after POLL_MAX tries so a stuck job cannot poll forever.
  useEffect(() => {
    if (!view || !isWait(view)) { polls.current = 0; return; }
    if (polls.current >= POLL_MAX) return;
    const timer = setTimeout(() => { polls.current += 1; if (polls.current >= POLL_MAX) setStalled(true); void load(); }, POLL_MS);
    return () => clearTimeout(timer);
  }, [view, tick, load]);

  const send = async (draft: Draft) => {
    if (!view) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const next = await adapters.setup.answer(holdingId, { ...draft, ifMatch: view.revision } as SetupAnswer);
      if (live.current) { setView(next); setConsentForced(false); }
    } catch (e) {
      const code = codeOf(e);
      if (code === "SETUP_REVISION_CONFLICT" || code === "SETUP_STEP_INVALID") await load();
      else if (code === "CONSENT_REQUIRED") setConsentForced(true);
      else if (code === "BACKEND_BAD_RESPONSE") { setView(null); await load(); }
      else if (live.current) setSaveFailed(true);
    } finally {
      if (live.current) setSaving(false);
    }
  };

  // Reopens one person's conditions from the ready step. Same error handling as an answer: a stale revision re-reads the step.
  const review = async (rowId: string) => {
    if (!view) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const res = await fetch(`/api/app/covers/holdings/${encodeURIComponent(holdingId)}/setup/reopen`, {
        method: "POST", cache: "no-store",
        headers: { "x-knowvia-app": "1", "content-type": "application/json" },
        body: JSON.stringify({ rowId, ifMatch: view.revision }),
      });
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const code = (body as { code?: unknown } | null)?.code;
        if (code === "SETUP_REVISION_CONFLICT" || code === "SETUP_STEP_INVALID") await load();
        else if (live.current) setSaveFailed(true);
        return;
      }
      const outer = coverOut.safeParse(body);
      const next = outer.success ? setupView.safeParse(outer.data.data) : null;
      if (!next?.success) { setView(null); await load(); return; }
      if (live.current) setView(next.data);
    } catch {
      if (live.current) setSaveFailed(true);
    } finally {
      if (live.current) setSaving(false);
    }
  };

  const allow = async (key: string) => {
    try {
      await adapters.setup.grantConsent(holdingId, key);
      setConsentForced(false);
      await load();
    } catch {
      setSaveFailed(true);
    }
  };

  if (!view) {
    return (
      <div className={s.page}>
        {failed ? (
          <>
            <p className={s.error} role="alert">We could not load this setup step right now.</p>
            <Button variant="outline" onClick={() => { setFailed(false); void load(); }}>Reload</Button>
          </>
        ) : null}
      </div>
    );
  }

  const heading = (
    <>
      <h2 className={s.h1}>{view.prompt}</h2>
      {(view as { why?: string }).why ? <p className={s.lead}>{(view as { why?: string }).why}</p> : null}
    </>
  );
  const error = saveFailed ? <p className={s.error} role="alert">That did not save. Try again.</p> : null;
  const reload = () => { polls.current = 0; setStalled(false); setFailed(false); void load(); };
  // A failed re-read or a poll that hit its limit leaves the last view on screen, so the owner gets a Reload next to it.
  const retry = failed || (isWait(view) && stalled) ? <Button variant="outline" onClick={reload}>Reload</Button> : null;

  let body: React.ReactNode;
  if (isWait(view)) {
    body = null;
  } else if (view.step === POLICY_STEP) {
    body = <InsurerCard view={view} logoFiles={logoFiles} saving={saving} onConfirm={(candidateId) => void send({ step: POLICY_STEP, answers: { choice: "confirm", candidateId }, inputKind: "tap" })} />;
  } else if (peopleDeadEnd(view)) {
    return (
      <div className={s.page}>
        <p className={s.error} role="alert">We could not load this setup step right now.</p>
        <Button variant="outline" onClick={reload}>Reload</Button>
      </div>
    );
  } else if (isPeople(view)) {
    body = (view.consent?.needed || consentForced)
      ? <ConsentCard prompt={view.prompt} why={view.why} onAllow={allow} />
      : <PeopleCards view={view} saving={saving} saveLabel={SAVE_LABEL} onSend={(d) => void send(d)} />;
  } else if (view.step === DECLARED_STEP) {
    body = <ConditionCards view={view} saving={saving} saveLabel={SAVE_LABEL} onSend={(d) => void send(d)} />;
  } else if (view.step === OTHER_STEP) {
    body = <OptionalConditions view={view} saving={saving} onSend={(d) => void send(d)} />;
  } else if (view.step === "ready") {
    body = <ReadySummary view={view} holdingId={holdingId} onReview={saving ? undefined : (rowId) => void review(rowId)} />;
  } else {
    // Version 1 condition steps are not rendered here: the owner reloads once the backend serves version 2.
    return (
      <div className={s.page}>
        <p className={s.error} role="alert">We could not load this setup step right now.</p>
        <Button variant="outline" onClick={() => void load()}>Reload</Button>
      </div>
    );
  }

  return (
    <div className={s.page} data-step={view.step}>
      {isWait(view) ? <p className={s.lead} role="status">{view.prompt}</p> : (consentShown(view, consentForced) ? null : heading)}
      {view.step === POLICY_STEP || view.step === "ready" ? null : <JobRows jobs={view.jobs} />}
      {/* Keyed by step and revision: a re-read after a revision conflict starts the step's taps fresh from the new item set. */}
      <Fragment key={`${view.step}:${view.revision}`}>{body}</Fragment>
      {error}
      {retry}
    </div>
  );
}

const consentShown = (v: SetupView, forced: boolean): boolean => isPeople(v) && !!(v.consent?.needed || forced);
