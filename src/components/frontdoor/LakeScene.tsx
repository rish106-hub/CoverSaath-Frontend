"use client";

// Lake scene for the front door: a family on a jetty with Saathi sitting at the end.
// Exists so the first screen has one calm picture; colours come only from --sw-* tokens and nothing animates
// (the waves are static rectangles because the motion guard allows only three infinite loops in the app).
import { useState } from "react";
import { Saathi, type SaathiState } from "@/components/saathi";
import styles from "./frontdoor.module.css";

export function LakeScene() {
  const [mood, setMood] = useState<SaathiState>("idle");
  const [greeted, setGreeted] = useState(false);
  return (
    <section
      className={styles.art}
      aria-label="A family on a jetty by a calm lake in the morning, with Saathi sitting at the end"
      onPointerEnter={() => {
        // Greet once; later hovers leave Saathi idle so the scene never loops.
        if (greeted) return;
        setGreeted(true);
        setMood("hello");
      }}
    >
      <svg className={styles.artSvg} viewBox="0 40 760 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect x="-700" y="-300" width="2160" height="1000" fill="var(--sw-sky)" />
        <circle cx="540" cy="196" r="58" fill="var(--sw-sun)" />
        <path d="M160 362 Q 420 150 700 250 Q 900 310 1460 280 L1460 362 Z" fill="var(--sw-sky)" />
        <path d="M160 362 Q 420 150 700 250 Q 900 310 1460 280 L1460 362 Z" fill="var(--sw-hill)" opacity=".6" />
        <path d="M-700 362 L-700 250 Q -120 196 140 220 Q 320 236 440 362 Z" fill="var(--sw-hill)" />
        <rect x="-700" y="350" width="2160" height="500" fill="var(--sw-water)" />
        <rect x="90" y="412" width="140" height="8" rx="4" fill="var(--sw-page)" opacity=".5" />
        <rect x="500" y="448" width="180" height="8" rx="4" fill="var(--sw-page)" opacity=".5" />
        <rect x="240" y="484" width="104" height="8" rx="4" fill="var(--sw-page)" opacity=".5" />
        <rect x="296" y="356" width="7" height="60" rx="2" fill="var(--sw-rating-ink)" opacity=".8" />
        <rect x="420" y="356" width="7" height="60" rx="2" fill="var(--sw-rating-ink)" opacity=".8" />
        <rect x="540" y="356" width="7" height="60" rx="2" fill="var(--sw-rating-ink)" opacity=".8" />
        <rect x="626" y="356" width="7" height="60" rx="2" fill="var(--sw-rating-ink)" opacity=".8" />
        <rect x="290" y="346" width="350" height="12" rx="3" fill="var(--sw-rating-ink)" />
        <g>
          <rect x="368" y="300" width="24" height="46" rx="12" fill="var(--sw-tide)" />
          <circle cx="380" cy="287" r="11" fill="var(--sw-tide)" />
          <rect x="403" y="304" width="22" height="42" rx="11" fill="var(--sw-harbour)" />
          <circle cx="414" cy="292" r="10" fill="var(--sw-harbour)" />
          <rect x="438" y="310" width="22" height="36" rx="11" fill="var(--sw-saathi-cheek)" />
          <circle cx="449" cy="298" r="10" fill="var(--sw-saathi-cheek)" />
          <rect x="470" y="322" width="16" height="24" rx="8" fill="var(--sw-gold)" />
          <circle cx="478" cy="312" r="8" fill="var(--sw-gold)" />
        </g>
      </svg>
      <div className={styles.artSaathi}>
        <Saathi size={64} state={mood} />
      </div>
    </section>
  );
}
