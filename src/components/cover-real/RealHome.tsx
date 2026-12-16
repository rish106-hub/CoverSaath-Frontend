"use client";

import { EmptyState } from "@/components/shell/EmptyState";
import { HomeGreeting } from "@/components/shell/HomeGreeting";
import { Card } from "@/components/ui";
import { InsurerTile } from "@/components/logos";
import { insurerSlugForName } from "@/components/logos/insurer-names";
import { TodayFocal } from "@/components/today";
import type { PolicyView } from "@/adapters/real-policy";
import { CreationIssues, ErrorBox, Loading } from "./parts";
import { StateSignal } from "./RealPolicies";
import { usePolicies } from "./use-policies";
import rows from "./RealHome.module.css";

/** One policy as a card: who issued it, the sum insured as found (or "Not found yet"), the one state signal and an arrow to its page. */
function HomePolicyCard({ policy, more, logoFiles = {} }: { policy: PolicyView; more?: number; logoFiles?: Record<string, string> }) {
  const initial = (policy.insurer ?? policy.title).trim().charAt(0).toUpperCase();
  const slug = insurerSlugForName(policy.insurer);
  const sumInsured = policy.headlines.find((h) => h.key === "sum_insured" && (h.tone === "read" || h.tone === "confirmed"));
  return (
    <Card as="a" href={`/policies/${encodeURIComponent(policy.id)}`} aria-label={policy.title} data-testid="home-policy" className={`${rows.tile} ${rows.policy}`}>
      {/* The card is two blocks, what it is and what it shows at the top, the state and the arrow at the bottom, so both cards stretch cleanly to equal height. */}
      <div className={rows.group}>
        <div className={rows.top}>
          {slug && Object.hasOwn(logoFiles, slug) ? (
            <span className={rows.logo}><InsurerTile slug={slug} name={policy.insurer ?? policy.title} files={logoFiles} size={40} /></span>
          ) : (
            <span className={rows.badge} aria-hidden>{initial}</span>
          )}
          <div className={rows.names}>
            {/* Long names end in an ellipsis with the full text in the title; the card never grows or hides them. */}
            <p className={`${rows.name} ${rows.clip}`} data-truncate title={policy.title}>{policy.title}</p>
            {policy.insurer ? <p className={`${rows.insurer} ${rows.clip}`} data-truncate title={policy.insurer}>{policy.insurer}</p> : null}
          </div>
        </div>
        <p className={rows.amount}>{sumInsured ? sumInsured.value : "Not found yet"}</p>
      </div>
      <div className={rows.foot}>
        <div className={rows.footText}>
          <StateSignal policy={policy} />
        </div>
        <div className={rows.footEnd}>
          {more && more > 0 ? <span className={rows.more}>and {more} more</span> : null}
          <span className={rows.arrow} aria-hidden>→</span>
        </div>
      </div>
    </Card>
  );
}

/** /home body for a real account: greeting, the one focal card from Today, then up to two policy cards. */
export function RealHome({ logoFiles = {} }: { logoFiles?: Record<string, string> } = {}) {
  const { state, issues, reload } = usePolicies();
  if (state.kind === "loading") return <><HomeGreeting size="line" /><Loading what="your cover" /></>;
  if (state.kind === "error") return <><HomeGreeting size="line" /><ErrorBox code={state.code} onRetry={reload} /></>;
  if (state.kind === "empty" && issues.length > 0) return <div className={rows.page}><HomeGreeting size="line" /><CreationIssues issues={issues} onRetry={reload} /></div>;
  if (state.kind === "empty") return <><HomeGreeting size="line" /><EmptyState title="Add your first policy" body="Knowvia reads it and shows what it found here." cta="Add a policy" href="/covers/add" /></>;

  const policies = state.policies;
  const first = policies[0];
  const second = policies[1];

  return (
    <div className={rows.page}>
      <CreationIssues issues={issues} onRetry={reload} />
      <HomeGreeting size="line" />
      <TodayFocal />
      <div className={rows.cards}>
        <HomePolicyCard policy={first} logoFiles={logoFiles} />
        {second ? <HomePolicyCard policy={second} more={policies.length - 2} logoFiles={logoFiles} /> : null}
      </div>
    </div>
  );
}
