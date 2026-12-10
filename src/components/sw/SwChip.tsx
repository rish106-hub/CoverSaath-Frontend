// Still Water chip: a toggle pill for choosing among short options.
// Selection shows a check glyph as well as colour so status is never colour-only.
import type { ReactNode } from "react";
import styles from "./sw.module.css";

export type SwChipProps = {
  selected: boolean;
  onSelect?: () => void;
  children: ReactNode;
};

export function SwChip({ selected, onSelect, children }: SwChipProps) {
  const classes = [styles.chip, selected ? styles.chipSelected : ""].filter(Boolean).join(" ");
  return (
    <button type="button" aria-pressed={selected} className={classes} onClick={onSelect}>
      {selected ? (
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 8.5l3.5 3.5L13 4.5" />
        </svg>
      ) : null}
      {children}
    </button>
  );
}
