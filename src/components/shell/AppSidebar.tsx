"use client";

// App rail: the six spaces of the signed-in app. Under 1024px the same nav becomes the bottom bar (CSS only),
// so there is one navigation component and one set of links to keep correct.
import Link from "next/link";
import { RAIL, railFor } from "@/lib/ia";
import { BrandMark } from "@/components/brand/BrandMark";
import { Icon } from "@/components/ui/Icon";
import styles from "./AppSidebar.module.css";

/** Kept exported for the older stored preference; the rail no longer has collapsible groups, so nothing reads it. */
export const NAV_CLOSED_KEY = "knowvia.nav.closed";

/**
 * Left rail pinned on every app page: brand, the one main action (Add a policy), then the six spaces.
 * Emergency lives under Help and Settings under You, so neither needs its own rail row.
 */
export function AppSidebar({ pathname = "/home" }: { pathname?: string }) {
  const place = railFor(pathname);
  return (
    <aside id="app-sidebar" className={styles.aside} aria-label="Knowvia">
      <span className={styles.brand}><BrandMark size={32} /></span>
      {/* A Next Link keeps client navigation, which the mock adapters need to keep their in-page state. */}
      <Link href="/covers/add" className={styles.add} data-testid="rail-add">Add a policy</Link>
      <nav className={styles.nav} aria-label="Knowvia sections">
        {RAIL.map((p) => {
          const on = place?.id === p.id;
          return (
            <Link
              key={p.id}
              href={p.href}
              className={on ? styles.on : styles.item}
              data-area={p.area}
              aria-label={p.label}
              aria-current={on ? "page" : undefined}
            >
              <Icon name={p.icon} size={20} />
              <span className={styles.label}>{p.label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
