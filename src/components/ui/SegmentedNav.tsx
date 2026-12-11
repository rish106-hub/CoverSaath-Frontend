// Segmented link row shown under a space's h1: one link per page of the space, the current one marked with aria-current.
// Exists so every space uses the same navigation control instead of per-page pill rows.
import Link from "next/link";
import s from "./SegmentedNav.module.css";

export type SegmentedNavItem = { href: string; label: string };

export function SegmentedNav({ label, items, current, testId }: { label: string; items: SegmentedNavItem[]; current?: string; testId?: string }) {
  return (
    <nav aria-label={label} data-testid={testId} className={s.track}>
      {items.map((item) => {
        const on = item.href === current;
        return (
          <Link key={item.href} href={item.href} className={on ? s.on : s.item} aria-current={on ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
