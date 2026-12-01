// Card: flat bordered surface; link and button variants get a hover state (spec R1.4).
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, HTMLAttributes } from "react";
import s from "./kv.module.css";

type Tone = "plain" | "next" | "inverse";
type CardProps =
  | ({ as?: "div"; tone?: Tone } & HTMLAttributes<HTMLDivElement>)
  | ({ as: "a"; tone?: Tone } & AnchorHTMLAttributes<HTMLAnchorElement>)
  | ({ as: "button"; tone?: Tone } & ButtonHTMLAttributes<HTMLButtonElement>);

export function Card(props: CardProps) {
  const { as = "div", tone = "plain", className, ...rest } = props;
  const clickable = as !== "div";
  const classes = [s.card, tone === "plain" ? "" : s[tone], clickable ? s.clickable : "", className ?? ""].filter(Boolean).join(" ");
  // data-ctl lets the app theme layer lift a link card and recolour it on hover; data-tone picks the inverse card its own hover colour.
  if (as === "a") return <a {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)} className={classes} data-ctl="card" data-tone={tone} />;
  if (as === "button") return <button type="button" {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)} className={classes} data-ctl="card" data-tone={tone} />;
  return <div {...(rest as HTMLAttributes<HTMLDivElement>)} className={classes} />;
}
