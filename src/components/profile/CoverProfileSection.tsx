"use client";

// "Your cover" profile section: every policy the household holds, with its insurer tile, the seven headline plan facts and the
// people it covers. Exists so the owner sees at a glance which policies cover the family, from the normalised cover-profile shape.
import { useEffect, useState } from "react";
import Link from "next/link";
import { adapters } from "@/adapters";
import type { CoverProfile } from "@/adapters/setup-contract";
import { InsurerTile } from "@/components/logos";
import { insurerSlugForName } from "@/components/logos/insurer-names";
import { labelOf, rupees } from "@/components/covers/format";
import { formatDisplayName } from "@/lib/format-name";
import { Skeleton } from "@/components/ui/Skeleton";
import s from "./Profile.module.css";

type Holding = CoverProfile["holdings"][number];
type Fact = Holding["facts"][number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NOT_FOUND = "Not found in your policy";
const CONFLICTING = "Your documents show different values";

// The ISO date is split by hand: new Date("2025-04-01") is UTC and can show the day before in a western time zone.
function longDate(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : null;
}

function factText(fact: Fact): string {
  const v = fact.value;
  if (fact.status === "conflicting" && !v) return CONFLICTING;
  if (fact.status === "unknown" || !v) return NOT_FOUND;
  if ("amountMinor" in v) return rupees(v.amountMinor);
  if ("iso" in v) return longDate(v.iso) ?? NOT_FOUND;
  if ("value" in v) return v.value.replace(/_/g, " ");
  return NOT_FOUND;
}

// "Add more details" (purchase channel) is a later task: an addable fact is not offered here.
const shown = (fact: Fact) => fact.factKey !== "purchase_channel";

function HoldingCard({ holding, logoFiles }: { holding: Holding; logoFiles: Record<string, string> }) {
  const title = holding.productName ?? holding.insurerName ?? "Your policy";
  const slug = holding.insurerSlug ?? insurerSlugForName(holding.insurerName);
  return (
    <li className={s.coverCard} aria-label={title}>
      <div className={s.coverHead}>
        <InsurerTile slug={slug} name={holding.insurerName ?? title} files={logoFiles} size={36} />
        <h3 className={s.coverTitle}>{title}</h3>
      </div>
      <dl className={s.factList}>
        {holding.facts.filter(shown).map((f) => (
          <div key={f.factKey} className={s.factRow}>
            <dt className={s.small}>{labelOf(f.factKey)}</dt>
            <dd className={s.factValue}>
              <span className={s.wrap}>{factText(f)}</span>
              {typeof f.page === "number" ? <span className={s.small}>{`page ${f.page}`}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {holding.people.length > 0 ? (
        <ul className={s.peopleList} aria-label="People covered">
          {holding.people.map((p) => (
            <li key={p.rowId} className={s.cardText}>{formatDisplayName(p.line)}</li>
          ))}
        </ul>
      ) : null}
      {holding.setupStep !== "ready" ? (
        <Link href={`/covers/setup?holding=${encodeURIComponent(holding.holdingId)}`} className="k-btn k-btn--sm">Finish setup</Link>
      ) : null}
    </li>
  );
}

export function CoverProfileSection({ logoFiles }: { logoFiles: Record<string, string> }) {
  const [cover, setCover] = useState<CoverProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    adapters.coverProfile.get().then((c) => live && setCover(c)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [attempt]);
  // Reload clears the error in the click handler, not in the effect, so the effect only ever sets state from a settled request.
  const reload = () => { setFailed(false); setAttempt((n) => n + 1); };

  if (failed) {
    return (
      <div className={s.row}>
        <p className={s.notice} role="alert">{"Couldn't load your cover. Try again."}</p>
        <button type="button" className="k-btn k-btn--sm" onClick={reload}>Reload</button>
      </div>
    );
  }
  if (!cover) return <Skeleton shape="list" />;
  if (cover.holdings.length === 0) return <p className={s.small}>No policies added yet.</p>;
  return (
    <ul className={s.coverList}>
      {cover.holdings.map((h) => (
        <HoldingCard key={h.holdingId} holding={h} logoFiles={logoFiles} />
      ))}
    </ul>
  );
}
