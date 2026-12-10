// Still Water "Soon" tile: placeholder for a module that is not built yet.
// Static and non-focusable on purpose so it never reads as an actionable control.
import { SwCard } from "./SwCard";
import styles from "./sw.module.css";

export type SwSoonTileProps = { title: string; line: string };

export function SwSoonTile({ title, line }: SwSoonTileProps) {
  return (
    <SwCard tone="tint" aria-disabled="true" className={styles.soon}>
      <div className={styles.soonHead}>
        <span className={styles.soonTitle}>{title}</span>
        <span className={styles.soonBadge}>Soon</span>
      </div>
      <p className={styles.soonLine}>{line}</p>
      <span className={styles.visuallyHidden}>coming soon</span>
    </SwCard>
  );
}
