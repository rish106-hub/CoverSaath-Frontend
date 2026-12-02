/*
 * Flat Ask mark: the one visual for "the assistant" in the app.
 * Why it exists: the glowing radial-gradient orb is the stock AI-assistant signifier; the owner's art direction
 * (2026-12-01) replaces it with a solid circle holding the chat icon. `live` is the listening or answering state.
 */
import { Icon } from "./Icon";
import styles from "./AskMark.module.css";

export function AskMark({ live = false }: { live?: boolean }) {
  return (
    <span className={live ? `${styles.mark} ${styles.live}` : styles.mark} data-live={live ? "true" : undefined}>
      <Icon name="chat" size={20} />
    </span>
  );
}
