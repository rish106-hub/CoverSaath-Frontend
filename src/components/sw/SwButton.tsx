// Still Water button: the single primary/secondary/quiet action control for new screens.
// Exists so every later screen shares one button instead of restyling its own.
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./sw.module.css";

export type SwButtonVariant = "primary" | "secondary" | "quiet";

// `soon` renders a focusable, inert "Soon" button so unfinished sign-in options stay visible but cannot be used.
type SwButtonBase = { variant?: SwButtonVariant; children?: ReactNode; soon?: boolean; tone?: "default" | "danger" };
type SwButtonAsButton = SwButtonBase & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type SwButtonAsLink = SwButtonBase & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };
export type SwButtonProps = SwButtonAsButton | SwButtonAsLink;

export function SwButton(props: SwButtonProps) {
  const { variant = "primary", tone = "default", className, children, soon, ...rest } = props;
  // Kind attributes read by the app control layer (app-controls.css); quiet is the ghost kind.
  const kindAttributes = { "data-btn": variant === "quiet" ? "ghost" : variant, "data-btn-tone": tone === "danger" ? "danger" : undefined };
  if (soon) {
    // aria-disabled (not `disabled`) keeps the control focusable so keyboard and screen-reader users can find it.
    // Drop href, type, disabled and every on* handler: a Soon button must stay focusable and do nothing.
    const soonRest = Object.fromEntries(
      Object.entries(rest).filter(([key]) => key !== "href" && key !== "type" && key !== "disabled" && !/^on[A-Z]/.test(key)),
    );
    const soonClasses = [styles.button, styles[variant], styles.soonButton, className].filter(Boolean).join(" ");
    return (
      <button {...soonRest} {...kindAttributes} type="button" aria-disabled="true" className={soonClasses} onClick={(event) => event.preventDefault()}>
        {children}
        {/* Space keeps the accessible name "Label Soon" in engines that do not add it between flex items. */}
        {" "}
        <span className={styles.soonBadge}>Soon</span>
      </button>
    );
  }
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(" ");
  if (typeof rest.href === "string") {
    return (
      <a {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)} {...kindAttributes} className={classes}>
        {children}
      </a>
    );
  }
  const { href: _unused, ...buttonRest } = rest as ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
  void _unused;
  return (
    <button type="button" {...buttonRest} {...kindAttributes} className={classes}>
      {children}
    </button>
  );
}
