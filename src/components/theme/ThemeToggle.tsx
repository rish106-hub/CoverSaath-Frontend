"use client";

// Day | Dark segmented control for the front door and other public pages; the signed-in app uses ThemeControl.
// Two explicit options replace the old one-button toggle so the current theme is always visible.
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "./ThemeProvider";
import styles from "./ThemeToggle.module.css";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <div role="group" aria-label="Colour theme" className={styles.seg}>
      <button type="button" aria-pressed={theme === "light"} aria-label="Day theme" className={styles.opt} onClick={() => setTheme("light")}>
        <Icon name="sun" size={16} />
        <span className={styles.word}>Day</span>
      </button>
      <button type="button" aria-pressed={theme === "dark"} aria-label="Dark theme" className={styles.opt} onClick={() => setTheme("dark")}>
        <Icon name="moon" size={16} />
        <span className={styles.word}>Dark</span>
      </button>
    </div>
  );
}
