"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { adapters } from "@/adapters";
import { PAGES, RAIL } from "@/lib/ia";
import { useAgent } from "@/components/agent/AgentProvider";
import { useNavAudience } from "@/components/shell/EmptyState";
import styles from "./palette.module.css";

/** No list in the palette grows past this many rows. */
const MAX_ROWS = 100;

type PalettePerson = { id: string; name: string; relation: string };
type PaletteDoc = { id: string; name: string; href: string };

/** Cmd K / Ctrl K. Go to, Ask Knowvia, Tools, People, Documents, Actions. */
export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, open, submit } = useAgent();
  const router = useRouter();
  const audience = useNavAudience();
  const [people, setPeople] = useState<PalettePerson[]>([]);
  const [docs, setDocs] = useState<PaletteDoc[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!paletteOpen) return;
    let live = true;
    if (audience === "real") {
      Promise.allSettled([adapters.members.list(), adapters.covers.holdings()]).then(([mRes, hRes]) => {
        if (!live) return;
        setPeople(
          mRes.status === "fulfilled"
            ? mRes.value.slice(0, MAX_ROWS).map((m) => ({ id: m.id, name: m.name, relation: m.relation ?? "" }))
            : [],
        );
        setDocs(
          hRes.status === "fulfilled"
            ? hRes.value.slice(0, MAX_ROWS).map((h) => ({
                id: h.id,
                name: [h.summary?.insurerName, h.summary?.productName].filter(Boolean).join(" · ") || "Policy",
                href: `/policies/${encodeURIComponent(h.id)}`,
              }))
            : [],
        );
      });
    } else {
      adapters.household
        .household()
        .then((h) => live && setPeople(h.members.slice(0, MAX_ROWS).map((m) => ({ id: m.id, name: m.name, relation: m.relation }))))
        .catch(() => {});
      adapters.document
        .list()
        .then((d) => live && setDocs(d.slice(0, MAX_ROWS).map((x) => ({ id: x.id, name: x.name, href: "/policies" }))))
        .catch(() => {});
    }
    return () => { live = false; };
  }, [paletteOpen, audience]);

  if (!paletteOpen) return null;
  const go = (href: string) => { setPaletteOpen(false); setQuery(""); router.push(href); };
  const ask = (text: string) => { setPaletteOpen(false); setQuery(""); open(document.querySelector<HTMLElement>("[data-ask-trigger]"), { mode: "text" }); if (text) submit(text); };
  const nav = PAGES.filter((p) => !p.route.includes("[") && (audience === "demo" || !p.demoOnly));
  // Pages that no rail space lists (Cards, Claims, Shortcuts, Ask Knowvia and similar) stay reachable here; demo-only ones only for demo audiences.
  const railRoutes = new Set(RAIL.flatMap((place) => [place.href, ...place.tabs.map((tab) => tab.route)]));
  const more = nav.filter((p) => !railRoutes.has(p.route) && p.route !== "/covers/setup");

  return (
    <div className={styles.scrim} onClick={() => setPaletteOpen(false)}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <Command label="Command palette" loop>
          <Command.Input autoFocus value={query} onValueChange={setQuery} placeholder="Go to a page, ask, or do something" className={styles.input} />
          <Command.List className={styles.list}>
            <Command.Empty className={styles.empty}>Nothing matches. Press Enter to ask Knowvia.</Command.Empty>
            {RAIL.map((place) => (
              <Command.Group key={place.id} heading={`Go to · ${place.label}`}>
                {place.tabs.length > 0
                  ? place.tabs.map((tab) => (
                      <Command.Item key={tab.route} value={`go ${place.label} ${tab.label}`} onSelect={() => go(tab.route)}>{tab.label}</Command.Item>
                    ))
                  : <Command.Item value={`go ${place.label}`} onSelect={() => go(place.href)}>{place.label}</Command.Item>}
              </Command.Group>
            ))}
            <Command.Group heading="Go to · More">
              {more.map((p) => <Command.Item key={p.href} value={`go ${p.tab}`} onSelect={() => go(p.href)}>{p.tab}</Command.Item>)}
            </Command.Group>
            <Command.Group heading="Ask Knowvia">
              <Command.Item value="ask knowvia talk type" onSelect={() => ask("")}>Ask Knowvia</Command.Item>
              {query.trim() ? <Command.Item value={`ask ${query}`} forceMount onSelect={() => ask(query)}>Ask: “{query}”</Command.Item> : null}
            </Command.Group>
            <Command.Group heading="Tools">
              <Command.Item value="tool section 80d calculator" onSelect={() => go("/tools?tab=tax")}>Section 80D calculator</Command.Item>
              <Command.Item value="tool room rent calculator" onSelect={() => go("/tools?tab=room")}>Room rent calculator</Command.Item>
              <Command.Item value="tool top-up finder" onSelect={() => go("/tools#top-up-finder")}>Top-up finder</Command.Item>
              <Command.Item value="tool exit papers checklist" onSelect={() => go("/tools?tab=job")}>Exit-papers checklist</Command.Item>
            </Command.Group>
            <Command.Group heading="People">
              {people.map((m) => <Command.Item key={m.id} value={`person ${m.name} ${m.relation}`} onSelect={() => go("/family")}>{m.name}</Command.Item>)}
            </Command.Group>
            <Command.Group heading="Documents">
              {docs.map((d) => <Command.Item key={d.id} value={`document ${d.name}`} onSelect={() => go(d.href)}>{d.name}</Command.Item>)}
            </Command.Group>
            <Command.Group heading="Actions">
              <Command.Item value="action add document policy" onSelect={() => go("/covers/add")}>Add a document</Command.Item>
              <Command.Item value="action emergency" onSelect={() => go("/emergency")}>Emergency</Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
