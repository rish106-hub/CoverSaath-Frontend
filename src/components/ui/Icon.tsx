/*
 * The one flat icon set for the signed-in app: 13 inline SVG icons, 24x24, 2px round stroke, currentColor.
 * Why it exists: icons were unicode glyphs, ad hoc SVG and a gradient orb. No icon library is installed and
 * adding one needs an ADR, so the set is drawn here (audit section 2). Paths are pinned by the audit.
 */
import type { ReactNode } from "react";

const ICON_PATHS = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  "arrow-right": <path d="M5 12h14M13 6l6 6-6 6" />,
  "arrow-up-right": <path d="M7 17L17 7M9 7h8v8" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.5-4.5" />
    </>
  ),
  upload: <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />,
  pen: <path d="M4 20h4L19 9l-4-4L4 16z" />,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  hospital: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  bed: (
    <>
      <path d="M3 7v11M3 14h18v4M11 14v-4h7a3 3 0 0 1 3 3v1" />
      <circle cx="7" cy="11.5" r="1.5" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  // Ratings context only (advisor ratings); the AI-icon guard rule allows `Icon name="star"` and nothing else with "star".
  star: <path d="M12 4l2.4 5 5.6.6-4.2 3.8 1.2 5.6L12 16.3 7 19l1.2-5.6L4 9.6l5.6-.6z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICON_PATHS;

export const ICON_NAMES = Object.keys(ICON_PATHS) as IconName[];

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon={name}
    >
      {ICON_PATHS[name]}
    </svg>
  );
}
