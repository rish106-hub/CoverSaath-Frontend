"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adapters, type UiPrefs } from "@/adapters";
import { SaveState } from "@/components/ui/SaveState";
import { useAutosave } from "@/lib/use-autosave";
import { SectionHeading } from "@/components/type";
import { Switch } from "@/components/ui";
import { SwSoonTile } from "@/components/sw/SwSoonTile";
import { ThemeControl, THEME_KEY, useTheme } from "@/components/theme";
import { useMe, invalidateMe } from "@/components/shell";
import { isLowCapacity } from "@/lib/capability";
import { useSingleFlight } from "@/lib/use-single-flight";
import ui from "./ui.module.css";
import s from "./Settings.module.css";

const cx = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(" ");

type Prefs = UiPrefs;
const DEFAULTS: Prefs = {
  sources: { gmail: false, digilocker: false, abha: false },
  notify: { whatsapp: false, email: false, calendar: false },
  sharing: {},
  voice: "both",
  reduced: false,
  theme: "light",
};

// `logos` stays in the props so the settings page keeps compiling; the connector rows that used them are Soon tiles now.
export function SettingsView(_props: { logos: { digilocker: ReactNode; abha: ReactNode } }) {
  const [p, setP] = useState<Prefs>(DEFAULTS);
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const { pref, setTheme } = useTheme();
  const setThemeRef = useRef(setTheme);
  useEffect(() => { setThemeRef.current = setTheme; }, [setTheme]);
  const { state: me } = useMe();
  const router = useRouter();
  const out = useSingleFlight();
  const signOut = () =>
    out.run(async () => {
      try {
        await adapters.access.signOut();
      } catch {
        return;
      }
      invalidateMe();
      if (out.alive()) router.push("/");
    });

  const sv = useAutosave<Prefs>(async (next) => {
    await adapters.preferences.save(next);
  });

  const loadPrefs = useCallback(() => {
    setLoad("loading");
    adapters.preferences.get().then(
      (saved) => {
        const next = saved ? { ...DEFAULTS, ...saved } : DEFAULTS;
        setP(next);
        if (saved && saved.theme !== (localStorage.getItem(THEME_KEY) ?? "system")) setThemeRef.current(saved.theme, { persist: false });
        setLoad("ready");
      },
      () => setLoad("failed"),
    );
  }, []);
  useEffect(() => {
    // Preferences come from the backend after mount; the first paint uses the defaults so server and client markup match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadPrefs();
  }, [loadPrefs]);
  useEffect(() => {
    document.documentElement.setAttribute("data-motion", p.reduced || isLowCapacity() ? "reduced" : "normal");
  }, [p.reduced]);

  const change = (next: Prefs) => {
    setP(next);
    sv.push(next);
  };
  // The theme can also change from the header toggle, so it is always read from the live theme, not from the loaded copy.
  const cur: Prefs = { ...p, theme: pref };
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => change({ ...cur, [k]: v });
  const locked = load !== "ready";

  return (
    <div className={s.col}>
      {(load === "loading" || load === "failed" || sv.status !== "idle") ? (
        <div className={ui.row} role="group" aria-label="Settings status">
          {load === "loading" ? <span className={ui.small} role="status">Loading settings…</span> : null}
          {load === "failed" ? (
            <span className={ui.small} role="alert">
              Could not load your settings. <button type="button" className={`k-btn k-btn--sm ${s.actionBtn}`} onClick={loadPrefs}>Retry</button>
            </span>
          ) : null}
          <SaveState status={sv.status} onRetry={sv.retry} />
        </div>
      ) : null}
      <SectionHeading title="Display">
        <div className={s.rows}>
          <div className={cx(s.row, s.plain)}>
            <span><span className={s.name}>Theme</span><span className={ui.small}>Light, dark or your device setting</span></span>
            <fieldset className={s.hit} disabled={locked}>
              <ThemeControl persist={false} onChange={(t) => change({ ...cur, theme: t })} />
            </fieldset>
          </div>
          <div className={cx(s.row, s.plain)}>
            <span><span className={s.name}>Reduce motion</span><span className={ui.small}>Fades only, no movement</span></span>
            <fieldset className={s.hit} disabled={locked}><Switch checked={p.reduced} label="Reduce motion" onChange={(v) => set("reduced", v)} /></fieldset>
          </div>
        </div>
      </SectionHeading>

      <SectionHeading title="Account">
        <div className={s.rows}>
          <div className={cx(s.row, s.plain)}>
            <span>
              <span className={s.name}>{me.status === "ready" ? me.me.owner.displayName : "Your account"}</span>
              <span className={ui.small}>{me.status === "ready" ? (me.me.owner.email ?? me.me.householdName) : "Signed in"}</span>
            </span>
            <button type="button" className={`k-btn k-btn--sm ${s.actionBtn}`} onClick={signOut} disabled={out.busy}>Sign out</button>
          </div>
          <div className={cx(s.row, s.plain)}>
            <span>
              <span className={s.name}>Your data</span>
              <span className={ui.small}>Download, permissions, delete</span>
            </span>
            <Link href="/settings/data" className={`k-btn k-btn--sm ${s.actionBtn}`}>Open</Link>
          </div>
        </div>
      </SectionHeading>

      <SectionHeading title="Connections">
        <div className={s.soonGrid}>
          <SwSoonTile title="Connect DigiLocker, Gmail and ABHA" line="Pull your policy documents and premium receipts in by yourself." />
          <SwSoonTile title="Reminders" line="Renewal and tax-date reminders by email or WhatsApp." />
          <SwSoonTile title="Share with family" line="Let a family member see the policies you choose." />
        </div>
      </SectionHeading>
    </div>
  );
}
