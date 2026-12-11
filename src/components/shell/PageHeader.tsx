"use client";

import { railFor } from "@/lib/ia";
import { SegmentedNav } from "@/components/ui/SegmentedNav";
import styles from "./PageHeader.module.css";

/** Space header: the one h1 of every shell page (the rail label) and, for spaces with pages, the segmented nav under it. Renders nothing for pages outside the rail. */
export function PageHeader({ pathname }: { pathname: string }) {
  const place = railFor(pathname);
  if (!place) return null;
  const clean = pathname.replace(/\/+$/, "");
  // Policy detail paths sit under "All policies"; add-a-policy paths match no tab, so none is current there.
  const current = clean.startsWith("/policies/") ? "/policies" : clean;
  return (
    <header className={styles.head} data-testid="page-header">
      <h1 className={styles.title}>{place.label}</h1>
      {place.tabs.length > 0 ? (
        <SegmentedNav label={place.label} testId="space-nav" items={place.tabs.map((t) => ({ href: t.route, label: t.label }))} current={current} />
      ) : null}
    </header>
  );
}
