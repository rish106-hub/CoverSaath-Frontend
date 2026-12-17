"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { backendCovers } from "@/adapters/covers";
import type { PremiumView, DueView, HoldingSummary } from "@/adapters/covers-contract";
import { errorText } from "@/adapters/documents-contract";
import { codeOf, headlinesOf } from "@/adapters/real-policy";
import { rupeesOfMoney } from "@/lib/real-cover";
import { paiseFrom } from "@/components/covers/DeclarationsView";
import { SwButton, SwChip } from "@/components/sw";
import { DueRow, formatMoneyDate } from "./DueRow";
import { SectionHeading } from "@/components/type";
import { EmptyState } from "@/components/shell/EmptyState";
import { ErrorBox, Loading } from "@/components/cover-real/parts";
import { InsurerTile } from "@/components/logos";
import { insurerSlugForName } from "@/components/logos/insurer-names";
import styles from "./money.module.css";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PAID_VIA_LABEL: Record<string, string> = {
  self: "Paid directly",
  agent: "Through agent",
  employer: "Employer",
  bank: "Bank auto-debit",
  other: "Other",
};
const DUE_ORDER: Record<DueView["state"], number> = { overdue: 0, expected: 1, paid: 2 };
const rs = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/** What the policy itself prints for a new due: the period start (as the next anniversary) and the last premium. Either may be absent. */
type DueDefaults = { dueOn: string | null; amount: string | null };
type Data = { premiums: PremiumView[]; dues: DueView[]; names: Record<string, string>; insurers: Record<string, string | null>; defaults: Record<string, DueDefaults> };

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * One calendar year after the policy start, as YYYY-MM-DD. The year before the next period begins is the renewal date; a 29 Feb start has
 * no 29 Feb next year, so it becomes 28 Feb.
 */
export function anniversaryOf(startIso: string): string | null {
  const m = ISO_DAY.exec(startIso);
  if (!m) return null;
  const year = Number(m[1]) + 1;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth && !(month === 2 && day === 29)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(day, daysInMonth)).padStart(2, "0")}`;
}

/**
 * Defaults from a holding summary. The shared headline readers decide whether a headline is readable (a missing, unknown or conflicting
 * one is skipped); only then are the typed values read. The fact status is never shown or upgraded here.
 */
export function dueDefaultsOf(summary: HoldingSummary | null | undefined): DueDefaults {
  const readable = new Set(headlinesOf(summary).filter((h) => h.tone !== "missing" && h.tone !== "review").map((h) => h.key));
  let dueOn: string | null = null;
  const period = summary?.policyPeriod?.value;
  if (readable.has("policy_period") && typeof period === "object" && period !== null) {
    const start = (period as { startIso?: unknown }).startIso;
    dueOn = typeof start === "string" ? anniversaryOf(start) : null;
  }
  let amount: string | null = null;
  const rupees = readable.has("premium_total") ? rupeesOfMoney(summary?.premium?.value) : null;
  if (rupees !== null && rupees > 0) amount = Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
  return { dueOn, amount };
}

/** Picks a policy by chip, a date and an amount, then stores a premium due. A repeat for the same policy and day returns the existing due. */
function AddDueForm({ names, defaults, onAdded }: { names: Record<string, string>; defaults: Record<string, DueDefaults>; onAdded: () => void }) {
  const holdingIds = Object.keys(names);
  const firstId = holdingIds.length === 1 ? holdingIds[0]! : null;
  const [holdingId, setHoldingId] = useState<string | null>(firstId);
  const [dueOn, setDueOn] = useState(firstId ? defaults[firstId]?.dueOn ?? "" : "");
  const [amount, setAmount] = useState(firstId ? defaults[firstId]?.amount ?? "" : "");
  // A field the person typed in keeps their value when the policy chip changes; only untouched fields follow the policy.
  const [dueOnEdited, setDueOnEdited] = useState(false);
  const [amountEdited, setAmountEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  if (holdingIds.length === 0) return null;
  const paise = paiseFrom(amount);
  const ready = holdingId !== null && dueOn !== "" && paise !== null;
  const current = holdingId ? defaults[holdingId] : undefined;

  function pick(id: string) {
    setHoldingId(id);
    if (!dueOnEdited) setDueOn(defaults[id]?.dueOn ?? "");
    if (!amountEdited) setAmount(defaults[id]?.amount ?? "");
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setCode(null);
    try {
      await backendCovers.addPremiumDue({ holdingId, dueOn, amountPaise: paise });
      // Back to the policy's defaults, not to empty, so the next due starts from the same honest pre-fill.
      setDueOn(current?.dueOn ?? "");
      setAmount(current?.amount ?? "");
      setDueOnEdited(false);
      setAmountEdited(false);
      onAdded();
    } catch (err) {
      setCode(codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.card} aria-label="Add a due date" onSubmit={(e) => void add(e)}>
      <b>Add a due date</b>
      {code ? <p className={styles.toast} role="alert">{errorText(code)}</p> : null}
      <div className={styles.remind} role="group" aria-label="Policy">
        {holdingIds.map((id) => <SwChip key={id} selected={holdingId === id} onSelect={() => pick(id)}>{names[id]}</SwChip>)}
      </div>
      <div className={styles.dueForm}>
        <div className={styles.field}>
          <label>Due on <input type="date" value={dueOn} onChange={(e) => { setDueOn(e.target.value); setDueOnEdited(true); }} required /></label>
          {!dueOnEdited && current?.dueOn && dueOn === current.dueOn ? <span className={styles.source}>From your policy</span> : null}
        </div>
        <div className={styles.field}>
          <label>Amount in rupees <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setAmountEdited(true); }} autoComplete="off" required /></label>
          {!amountEdited && current?.amount && amount === current.amount ? <span className={styles.source}>Last premium from your policy. The renewal amount can change.</span> : null}
        </div>
        <SwButton type="submit" className={styles.dueSubmit} disabled={busy || !ready}>Add due date</SwButton>
      </div>
    </form>
  );
}

/** /money for a real account: the stored premium payments and dues in the demo's layout. The inbox scan has no backend, so it is not shown. */
export function RealMoney({ logoFiles = {} }: { logoFiles?: Record<string, string> } = {}) {
  const [data, setData] = useState<Data | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [mon, setMon] = useState(new Date().getMonth());
  useEffect(() => {
    let live = true;
    Promise.all([backendCovers.premiums(), backendCovers.premiumDues(), backendCovers.holdingsView().catch(() => null)]).then(
      ([premiums, dues, hv]) => {
        if (!live) return;
        const names: Record<string, string> = {};
        const insurers: Record<string, string | null> = {};
        const defaults: Record<string, DueDefaults> = {};
        for (const h of hv?.holdings ?? []) {
          names[h.id] = [h.summary?.productName, h.summary?.insurerName].filter(Boolean).join(" · ") || "Your policy";
          insurers[h.id] = h.summary?.insurerName ?? null;
          defaults[h.id] = dueDefaultsOf(h.summary);
        }
        setData({ premiums, dues, names, insurers, defaults });
        setCode(null);
      },
      (e) => { if (live) setCode(codeOf(e)); },
    );
    return () => { live = false; };
  }, [tick]);

  const year = new Date().getFullYear();
  const byMonth = useMemo(() => {
    const out = new Array<number>(12).fill(0);
    for (const p of data?.premiums ?? []) {
      const [y, m] = p.paidOn.split("-").map(Number);
      if (y === year && m && m >= 1 && m <= 12) out[m - 1] += p.amountPaise;
    }
    return out;
  }, [data, year]);

  const reload = () => setTick((t) => t + 1);
  if (code) return <ErrorBox code={code} onRetry={() => { setCode(null); setData(null); reload(); }} />;
  if (!data) return <Loading what="your premiums" />;
  if (data.premiums.length === 0 && data.dues.length === 0) {
    return (
      <>
        <EmptyState title="No money activity yet" body="Premiums you record and dues that are expected show here once your policy is read." />
        <AddDueForm names={data.names} defaults={data.defaults} onAdded={reload} />
      </>
    );
  }

  const total = byMonth.reduce((a, b) => a + b, 0);
  const max = Math.max(...byMonth, 1);
  const unpaid = data.dues.filter((d) => d.state !== "paid");
  const nameOf = (id: string) => data.names[id] ?? "Your policy";

  return (
    <>
      <div className={styles.card}>
        <div className={styles.stats}>
          <div><div className={styles.statLabel}>Premiums paid this year</div><div className={styles.stat}>{rs(total)}</div></div>
          <div><div className={styles.statLabel}>Payments recorded</div><div className={styles.stat}>{data.premiums.length}</div></div>
          <div><div className={styles.statLabel}>Dues still open</div><div className={styles.stat}>{unpaid.length}</div></div>
        </div>
      </div>

      <div className={styles.cols}>
        <SectionHeading title="Premiums due">
          <div className={styles.col}>
            {data.dues.length === 0 ? <div className={styles.dash}><b>No dues yet</b><span>Dues you add for a policy show here.</span></div> : null}
            {[...data.dues]
              .sort((a, b) => (DUE_ORDER[a.state] - DUE_ORDER[b.state]) || a.dueOn.localeCompare(b.dueOn))
              .map((d) => <DueRow key={d.id} due={d} policyName={nameOf(d.holdingId)} insurerName={data.insurers[d.holdingId]} logoFiles={logoFiles} onChanged={reload} />)}
            <AddDueForm names={data.names} defaults={data.defaults} onAdded={reload} />
          </div>
        </SectionHeading>

        <SectionHeading title="Paid so far">
          <div className={styles.col}>
            {data.premiums.length === 0 ? <div className={styles.dash}><b>No payments recorded</b><span>Premiums you record show here.</span></div> : null}
            {[...data.premiums].sort((a, b) => b.paidOn.localeCompare(a.paidOn)).map((p) => {
              const ins = data.insurers[p.holdingId];
              const slug = insurerSlugForName(ins);
              const showLogo = Boolean(slug && ins && Object.hasOwn(logoFiles, slug));
              return (
                <div key={p.id} className={styles.exp}>
                  <div className={styles.row2}>
                    <span className={styles.policyLabel}>
                      {showLogo ? <InsurerTile slug={slug} name={ins!} files={logoFiles} size={24} /> : null}
                      <b>{nameOf(p.holdingId)}</b>
                    </span>
                    <span className={styles.mono}>{rs(p.amountPaise)}</span>
                  </div>
                  <div className={styles.row2}><span>{formatMoneyDate(p.paidOn)}</span><span>{PAID_VIA_LABEL[p.paidVia] ?? p.paidVia}</span></div>
                </div>
              );
            })}
          </div>
        </SectionHeading>
      </div>

      <SectionHeading title="Premiums by month">
        <div className={styles.card}>
          <div className={styles.months} role="group" aria-label="Months">
            {MONTHS.map((name, k) => {
              const on = k === mon;
              return (
                <button key={name} type="button" className={styles.month} aria-pressed={on} aria-label={`${name}${byMonth[k] ? ` ${rs(byMonth[k]!)}` : ""}`} onClick={() => setMon(k)}>
                  <span className={`${styles.monthBar} ${on ? styles.monthBarOn : byMonth[k] ? styles.monthBarHas : ""}`} style={{ height: byMonth[k] ? Math.max(10, Math.round((byMonth[k]! / max) * 120)) : 4 }} />
                  <span className={`${styles.monthL} ${on ? styles.monthLOn : ""}`}>{name.slice(0, 1)}</span>
                </button>
              );
            })}
          </div>
          <div className={styles.monthNow}><span><strong style={{ fontWeight: 600 }}>{MONTHS[mon]}</strong> · {byMonth[mon] ? "Paid" : "Nothing paid this month"}</span><span className={styles.mono}>{byMonth[mon] ? rs(byMonth[mon]!) : "—"}</span></div>
        </div>
      </SectionHeading>
      <Link href="/policies" className="k-btn k-btn--sm" style={{ alignSelf: "flex-start" }}>Open your policies</Link>
    </>
  );
}
