// Still Water button: the single primary/secondary/quiet action control for new screens.
// Exists so every later screen shares one button instead of restyling its own.
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./sw.module.css";

export type SwButtonVariant = "primary" | "secondary" | "quiet";

type SwButtonBase = { variant?: SwButtonVariant; children?: ReactNode };
type SwButtonAsButton = SwButtonBase & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type SwButtonAsLink = SwButtonBase & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };
export type SwButtonProps = SwButtonAsButton | SwButtonAsLink;

export function SwButton(props: SwButtonProps) {
  const { variant = "primary", className, children, ...rest } = props;
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(" ");
  if (typeof rest.href === "string") {
    return (
      <a {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)} className={classes}>
        {children}
      </a>
    );
  }
  const { href: _unused, ...buttonRest } = rest as ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
  void _unused;
  return (
    <button type="button" {...buttonRest} className={classes}>
      {children}
    </button>
  );
}
