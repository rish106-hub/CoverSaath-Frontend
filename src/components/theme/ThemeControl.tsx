"use client";

// Light | Dark | System control for the signed-in app. Public pages keep ThemeToggle (Day | Dusk).
// One component serves the top bar (compact) and Settings, so the app has a single theme control with one name.
import { Icon } from "@/components/ui/Icon";
import { useTheme, type ThemePref } from "./ThemeProvider";
import styles from "./ThemeControl.module.css";

const OPTIONS: { pref: ThemePref; label: string; icon?: "sun" | "moon" }[] = [
  { pref: "light", label: "Light", icon: "sun" },
  { pref: "dark", label: "Dark", icon: "moon" },
  { pref: "system", label: "System" },
];

type Props = {
  /** `false` when the caller saves the theme itself (Settings shows its own save state). */
  persist?: boolean;
  onChange?: (pref: ThemePref) => void;
  /** Top-bar variant: hidden under 1024px, where the rail becomes a bottom bar and Settings holds the control. */
  compact?: boolean;
  disabled?: boolean;
};

export function ThemeControl({ persist, onChange, compact, disabled }: Props) {
  const { pref, setTheme } = useTheme();
  return (
    <div role="group" aria-label="Theme" className={compact ? `${styles.track} ${styles.compact}` : styles.track}>
      {OPTIONS.map((o) => (
        <button
          key={o.pref}
          type="button"
          data-seg=""
          className={styles.option}
          aria-pressed={pref === o.pref}
          disabled={disabled}
          onClick={() => {
            setTheme(o.pref, { persist });
            onChange?.(o.pref);
          }}
        >
          {o.icon ? <Icon name={o.icon} size={16} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}
