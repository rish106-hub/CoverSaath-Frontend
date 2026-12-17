"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { adapters } from "@/adapters";
import { broadcastAnalyticsChoice, memberPrivacy } from "@/adapters/privacy";
import type { MemberRecord } from "@/adapters/scenarios";
import { resetSessionMode } from "@/adapters/session-mode";
import { AdapterError } from "@/adapters/types";
import { resetUserDataCache } from "@/adapters/user-data";
import { clearSessionScreenState } from "@/lib/session-screen-state";
import { SwButton, SwChip } from "@/components/sw";
import { Skeleton } from "@/components/ui/Skeleton";
import { SectionHeading } from "@/components/type";
import { Switch } from "@/components/ui";
import { invalidateMe } from "@/components/shell";
import { PRIVACY_CONTACT } from "@/lib/privacy-contact";
import { formatDisplayName } from "@/lib/format-name";
import { useSingleFlight } from "@/lib/use-single-flight";
import s from "./YourData.module.css";

type Consent = { id: string; purpose: string; label: string; recipients: string[]; grantedAt: string };

const RECIPIENT_NAMES: Record<string, string> = {
  sarvam: "Sarvam",
  gemini: "Gemini",
  "google-gemini": "Google Gemini",
  anthropic: "Anthropic",
  openai: "OpenAI",
  voyage: "Voyage",
  posthog: "PostHog",
  gnani: "Gnani",
  browser_speech: "Your browser",
};
const formatRecipientSlug = (slug: string) =>
  RECIPIENT_NAMES[slug] ??
  slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
const recipientsText = (r: string[]) => (r.length === 0 ? "Knowvia only" : r.map(formatRecipientSlug).join(", "));
const dateText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
const failText = (e: unknown, what: string) => (e && typeof e === "object" && (e as { code?: unknown }).code === "DEMO_READ_ONLY" ? "This is a demo household, so this is turned off." : `Could not ${what}. Try again.`);

const ERASE_WORD = "DELETE";

/** Settings > Your data: download, one person's data, withdraw each permission, usage analytics, delete the household. */
export function YourDataView() {
  const router = useRouter();
  const [consents, setConsents] = useState<Consent[]>([]);
  const [analytics, setAnalytics] = useState<"granted" | "denied">("denied");
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [personId, setPersonId] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [personNotice, setPersonNotice] = useState<string | null>(null);
  const act = useSingleFlight();

  const loadAll = useCallback(() => {
    setLoad("loading");
    Promise.all([adapters.privacy.listConsents(), adapters.privacy.analytics()]).then(
      ([list, choice]) => {
        setConsents(list);
        setAnalytics(choice);
        setLoad("ready");
      },
      () => setLoad("failed"),
    );
    // Separate from the page load: a failed member list hides only its own section, never the permissions.
    adapters.members.list().then(setMembers, () => setMembers([]));
  }, []);
  useEffect(() => {
    // Data comes from the backend after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAll();
  }, [loadAll]);

  const download = () =>
    act.run(async () => {
      setNotice(null);
      try {
        const file = await adapters.privacy.exportData();
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = "knowvia-data.json";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (e) {
        setNotice(failText(e, "download your data"));
      }
    });

  const person = members.find((m) => m.id === personId) ?? null;
  const choosePerson = (id: string) => {
    setPersonId(id === personId ? null : id);
    setTyped("");
    setPersonNotice(null);
  };

  const downloadPerson = (m: MemberRecord) =>
    act.run(async () => {
      setPersonNotice(null);
      try {
        const file = await memberPrivacy.exportMember(m.id);
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = "knowvia-person-data.json";
        document.body.appendChild(a);
        a.click();
        a.remove();
        // Revoked after the click has been handled, so the browser has started the download first.
        setTimeout(() => URL.revokeObjectURL(url), 0);
      } catch (e) {
        setPersonNotice(failText(e, `download ${m.name}'s data`));
      }
    });

  const erasePerson = (m: MemberRecord) =>
    act.run(async () => {
      setPersonNotice(null);
      try {
        // Says only what the backend confirmed: "erased", or erasure started with files still being removed.
        const done = await memberPrivacy.eraseMember(m.id, typed);
        setPersonNotice(done.status === "erased" ? `${m.name}'s data has been erased.` : `Erasing ${m.name}'s data has started. ${done.pending} stored ${done.pending === 1 ? "file is" : "files are"} still being removed.`);
        setMembers((list) => list.filter((x) => x.id !== m.id));
        setPersonId(null);
        setTyped("");
      } catch (e) {
        if (e && typeof e === "object" && (e as { code?: unknown }).code === "NOT_FOUND") {
          // A retry after a lost answer: the backend no longer knows this person, so the erasure already happened.
          setPersonNotice(`${m.name}'s data was already erased.`);
          setMembers((list) => list.filter((x) => x.id !== m.id));
          setPersonId(null);
          setTyped("");
          return;
        }
        setPersonNotice(failText(e, `erase ${m.name}'s data`));
      }
    });

  const withdraw = (c: Consent) =>
    act.run(async () => {
      setNotice(null);
      try {
        await adapters.privacy.withdrawConsent(c.id);
        setConsents((list) => list.filter((x) => x.id !== c.id));
        if (c.purpose === "analytics") {
          // The server has expired the cookie; tell this tab and other open tabs, and show the switch as off.
          setAnalytics("denied");
          broadcastAnalyticsChoice("denied");
        }
      } catch (e) {
        setNotice(failText(e, "withdraw this permission"));
      }
    });

  const toggleAnalytics = (on: boolean) =>
    act.run(async () => {
      setNotice(null);
      const choice = on ? "granted" : "denied";
      setAnalytics(choice);
      try {
        await adapters.privacy.setAnalytics(choice);
        setConsents(await adapters.privacy.listConsents().catch(() => consents));
      } catch (e) {
        setNotice(failText(e, "change analytics"));
        // Show what the browser really holds: a failed withdrawal still stops tracking, a failed opt-in never starts it.
        setAnalytics(await adapters.privacy.analytics().catch(() => "denied" as const));
      }
    });

  const erase = () =>
    act.run(async () => {
      setNotice(null);
      try {
        await adapters.privacy.eraseHousehold();
      } catch (e) {
        const code = e instanceof AdapterError ? e.code : e && typeof e === "object" ? (e as { code?: unknown }).code : undefined;
        // A 401/404 retry means the household was already deleted on an earlier attempt; finish clearing local state.
        if (code !== "NOT_FOUND" && code !== "UNAUTHENTICATED") {
          setNotice(failText(e, "delete your household"));
          setConfirming(false);
          return;
        }
      }
      resetUserDataCache();
      resetSessionMode();
      clearSessionScreenState();
      invalidateMe();
      router.push("/");
    });

  const locked = load !== "ready" || act.busy;

  return (
    <div className={s.col}>
      {load === "loading" ? <Skeleton shape="list" /> : null}
      {load === "failed" ? (
        <p className={s.small} role="alert">
          Could not load your data settings. <button type="button" className="k-btn k-btn--sm" onClick={loadAll}>Retry</button>
        </p>
      ) : null}
      {notice ? <p className={s.small} role="alert">{notice}</p> : null}

      <SectionHeading title="Download your data">
        <div className={s.row}>
          <span className={s.small}>Everything Knowvia holds for your household, as one file.</span>
          <button type="button" className="k-btn k-btn--primary" onClick={download} disabled={act.busy}>Download my data</button>
        </div>
      </SectionHeading>

      <SectionHeading title="One person's data">
        <div className={s.rows}>
          {members.length === 0 ? <p className={s.small}>No one is listed in your household yet.</p> : null}
          {members.length > 0 ? (
            <div className={s.chips} role="group" aria-label="Choose a person">
              {members.map((m) => (
                <SwChip key={m.id} selected={m.id === personId} onSelect={() => choosePerson(m.id)}>{formatDisplayName(m.name)}</SwChip>
              ))}
            </div>
          ) : null}
          {person ? (
            <div className={s.row}>
              <span className={s.small}>Everything held about {person.name}, as one file.</span>
              <SwButton variant="secondary" onClick={() => downloadPerson(person)} disabled={locked} aria-label={`Download ${person.name}'s data`}>Download</SwButton>
            </div>
          ) : null}
          {person && !person.isOwner && !person.isYou ? (
            <div className={s.row}>
              <label className={s.small}>
                Type {ERASE_WORD} to erase {person.name}&apos;s data. This cannot be undone.{" "}
                <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label={`Type ${ERASE_WORD} to erase ${person.name}'s data`} />
              </label>
              <SwButton variant="secondary" onClick={() => erasePerson(person)} disabled={locked || typed !== ERASE_WORD} aria-label={`Erase ${person.name}'s data`}>Erase</SwButton>
            </div>
          ) : null}
          {person && (person.isOwner || person.isYou) ? <p className={s.small}>To remove your own data, use Delete my household below.</p> : null}
          {personNotice ? <p className={s.small} role="alert">{personNotice}</p> : null}
        </div>
      </SectionHeading>

      <SectionHeading title="Permissions">
        <div className={s.rows}>
          {load === "ready" && consents.filter((c) => c.purpose !== "analytics").length === 0 && analytics !== "granted" ? (
            <p className={s.small}>You have no active permissions.</p>
          ) : null}
          {/* analytics has its own switch below; a second Withdraw row would duplicate it */}
          {consents.filter((c) => c.purpose !== "analytics").map((c) => (
            <div key={c.id} className={s.row}>
              <span>
                <span className={s.name}>{c.label}</span>
                <span className={s.small}>{recipientsText(c.recipients)}{dateText(c.grantedAt) ? ` · since ${dateText(c.grantedAt)}` : ""}</span>
              </span>
              <button type="button" className="k-btn k-btn--sm" onClick={() => withdraw(c)} disabled={locked} aria-label={`Withdraw ${c.label}`}>Withdraw</button>
            </div>
          ))}
          <div className={s.row}>
            <span>
              <span className={s.name}>Usage analytics</span>
              <span className={s.small}>Counts of which pages you use, with no names or policy details.</span>
            </span>
            <fieldset className={s.hit} disabled={locked}>
              <Switch checked={analytics === "granted"} label="Usage analytics" onChange={toggleAnalytics} />
            </fieldset>
          </div>
        </div>
      </SectionHeading>

      <SectionHeading title="Delete">
        <div className={s.row}>
          <span className={s.small}>Deletes your household, policies and documents. This cannot be undone.</span>
          {confirming ? (
            <span className={s.actions}>
              <button type="button" className="k-btn k-btn--danger" onClick={erase} disabled={act.busy}>Yes, delete my household</button>
              <button type="button" className="k-btn" onClick={() => setConfirming(false)} disabled={act.busy}>Keep my data</button>
            </span>
          ) : (
            <button type="button" className="k-btn k-btn--danger" onClick={() => setConfirming(true)} disabled={act.busy}>Delete my household</button>
          )}
        </div>
      </SectionHeading>

      <SectionHeading title="Questions">
        <p className={s.small}>
          {PRIVACY_CONTACT.officerTitle}: <a href={`mailto:${PRIVACY_CONTACT.email}`}>{PRIVACY_CONTACT.email}</a>
        </p>
      </SectionHeading>
    </div>
  );
}
