// Segmented link row shown under a space's h1: one link per page of the space, the current one marked with aria-current.
// Exists so every space uses the same navigation control instead of per-page pill rows.
"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import s from "./SegmentedNav.module.css";

export type SegmentedNavItem = { href: string; label: string };

export function SegmentedNav({ label, items, current, testId }: { label: string; items: SegmentedNavItem[]; current?: string; testId?: string }) {
  const track = useRef<HTMLElement>(null);
  // On phones the row scrolls sideways, so the selected tab must not sit out of view; "nearest" moves the row only as far as needed.
  useEffect(() => {
    const selected = track.current?.querySelector<HTMLElement>('[aria-current="page"]');
    // jsdom has no scrollIntoView.
    if (selected && typeof selected.scrollIntoView === "function") selected.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  return (
    <nav ref={track} aria-label={label} data-testid={testId} data-count={items.length} className={s.track}>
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
