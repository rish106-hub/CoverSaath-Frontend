// Still Water card: flat surface container, optionally a link, shared by dashboard tiles.
import type { AnchorHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import styles from "./sw.module.css";

export type SwCardTone = "tint" | "raised";

type SwCardBase = { tone?: SwCardTone; children?: ReactNode };
type SwCardAsBlock = SwCardBase & HTMLAttributes<HTMLDivElement> & { href?: undefined };
type SwCardAsLink = SwCardBase & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };
export type SwCardProps = SwCardAsBlock | SwCardAsLink;

export function SwCard(props: SwCardProps) {
  const { tone = "tint", className, children, ...rest } = props;
  if (typeof rest.href === "string") {
    const classes = [styles.card, styles[tone], styles.cardLink, className].filter(Boolean).join(" ");
    return (
      <a {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)} className={classes}>
        {children}
      </a>
    );
  }
  const classes = [styles.card, styles[tone], className].filter(Boolean).join(" ");
  const { href: _unused, ...blockRest } = rest as HTMLAttributes<HTMLDivElement> & { href?: undefined };
  void _unused;
  return (
    <div {...blockRest} className={classes}>
      {children}
    </div>
  );
}
