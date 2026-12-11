"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { PageTitle } from "@/components/type";
import { EmptyState } from "@/components/shell/EmptyState";
import { Card, Signal } from "@/components/ui";
import { InsurerTile } from "@/components/logos";
import { insurerSlugForName } from "@/components/logos/insurer-names";
import type { HeadlineLine, PolicyView } from "@/adapters/real-policy";
import p from "./policies.module.css";
import { CreationIssues, ErrorBox, Loading } from "./parts";
import { usePolicies } from "./use-policies";
import { useFit } from "./use-fit";

/** Four cards fill a 2 x 2 grid on a 1440x900 screen without scrolling; more policies go to the next page. This is the maximum: a shorter grid shows one row of two (useFit, spec R5b.7). */
const PAGE_SIZE = 4;

/** One stacked row per headline: dot colour says found or needs you, label left, value right. Review and missing show their state as the value, so no second status text is needed. */
function HeadlineRow({ h }: { h: HeadlineLine }) {
  const found = h.tone === "read" || h.tone === "confirmed";
  const value = h.tone === "review" ? "Needs your decision" : h.tone === "missing" ? "Not found yet" : h.value;
  return (
    <div className={p.row}>
      <Signal kind={found ? "ok" : "warn"}><span className={p.rowLabel}>{h.label}</span></Signal>
      <span className={p.rowValue}>{value}</span>
    </div>
  );
}

/** One state signal per card, first match wins: a load error outranks reading, reading outranks plan choice, then open decisions, then ready. */
export function StateSignal({ policy }: { policy: PolicyView }) {
  if (policy.error) return <Signal kind="bad">Could not load. Open to try again.</Signal>;
  if (policy.stage === "reading") return <Signal kind="warn">Still being read</Signal>;
  if (policy.stage === "choose_plan") return <Signal kind="warn">Tell us which plan this is</Signal>;
  const n = policy.pending.length;
  if (n > 0) return <Signal kind="warn">{n === 1 ? "One detail needs your decision" : `${n} details need your decision`}</Signal>;
  return <Signal kind="ok">Read and ready</Signal>;
}

function PolicyGridCard({ policy, logoFiles }: { policy: PolicyView; logoFiles: Record<string, string> }) {
  const initial = (policy.insurer ?? policy.title).trim().charAt(0).toUpperCase();
  const slug = insurerSlugForName(policy.insurer);
  return (
    <Card as="a" href={`/policies/${encodeURIComponent(policy.id)}`} aria-label={policy.title} data-testid="policy-card" data-enter className={p.card}>
      <div className={p.top}>
        {slug && Object.hasOwn(logoFiles, slug) ? (
          <span className={p.logo}><InsurerTile slug={slug} name={policy.insurer ?? policy.title} files={logoFiles} size={40} /></span>
        ) : (
          <span className={p.badge} aria-hidden>{initial}</span>
        )}
        <div className={p.names}>
          {/* One line with an ellipsis; the title attribute holds the full name so nothing is lost, only shortened (spec R5b.7 rule 3). */}
          <h3 className={p.title} data-truncate title={policy.title}>{policy.title}</h3>
          {policy.insurer ? <span className={p.insurer} data-truncate title={policy.insurer}>{policy.insurer}</span> : null}
        </div>
      </div>
      {policy.headlines.length > 0 ? (
        <div className={p.rows}>
          {policy.headlines.slice(0, 3).map((h) => <HeadlineRow key={h.key} h={h} />)}
        </div>
      ) : null}
      <div className={p.state}><StateSignal policy={policy} /></div>
    </Card>
  );
}

/** /policies for a real account: the stored holdings. The page title is the only heading above the cards; the count replaces a repeated "Your policies" subheading. */
export function RealPolicies({ logoFiles = {} }: { logoFiles?: Record<string, string> }) {
  const { state, issues, reload } = usePolicies();
  const [page, setPage] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  // Two cards per row; as many rows as the grid is tall enough for (204px each), between one and two.
  const pageSize = useFit(gridRef, 204, 1, PAGE_SIZE / 2) * 2;
  return (
    <div className={p.page}>
      <div className={p.titleRow}>
        <div className={p.titleGroup}>
          <PageTitle>My policies</PageTitle>
          {state.kind === "ready" ? <p className={p.count} data-testid="policy-count">{state.policies.length === 1 ? "1 policy" : `${state.policies.length} policies`}</p> : null}
        </div>
        {state.kind === "ready" ? <Link className={p.cta} data-ctl="primary" href="/covers/add">Add a policy</Link> : null}
      </div>
      {state.kind === "loading" ? <Loading what="your policies" /> : null}
      {state.kind === "error" ? <ErrorBox code={state.code} onRetry={reload} /> : null}
      {state.kind === "empty" && issues.length > 0 ? <CreationIssues issues={issues} onRetry={reload} /> : null}
      {state.kind === "empty" && issues.length === 0 ? <EmptyState title="No policies yet" body="Add a policy and what Knowvia finds in it shows here." cta="Add a policy" href="/covers/add" /> : null}
      {state.kind === "ready" ? (() => {
        const all = state.policies;
        const pages = Math.ceil(all.length / pageSize);
        // A reload can shrink the list under the current page; clamp instead of showing an empty grid.
        const at = Math.min(page, pages - 1);
        return (
          <>
            <CreationIssues issues={issues} onRetry={reload} />
            <div className={p.grid} ref={gridRef}>
              {all.slice(at * pageSize, at * pageSize + pageSize).map((x) => <PolicyGridCard key={x.id} policy={x} logoFiles={logoFiles} />)}
            </div>
            {all.length > pageSize ? (
              <div className={p.pager}>
                <button type="button" className={p.outline} data-ctl="outline" disabled={at === 0} onClick={() => setPage(at - 1)}>Back</button>
                <p className={p.pageText} role="status">Page {at + 1} of {pages}</p>
                <button type="button" className={p.outline} data-ctl="outline" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
              </div>
            ) : null}
          </>
        );
      })() : null}
    </div>
  );
}
