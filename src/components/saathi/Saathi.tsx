"use client";

// Saathi: Knowvia's quiet pebble mascot (two dot eyes, a gold leaf). Ported from the locked Still Water prototype so
// the product shows the same look and motion. Only transform and opacity animate (never layout), colours come from the
// --sw-saathi-* tokens, and reduced motion applies each pose's last frame instantly with no blink and no loops.
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { prefersReducedMotion, useReducedMotion } from "@/lib/use-reduced-motion";
import styles from "./Saathi.module.css";

export const SAATHI_STATES = ["idle", "hello", "nod", "shake", "tilt", "celebrate", "point", "think", "listen", "sleep"] as const;
export type SaathiState = (typeof SAATHI_STATES)[number];

export type SaathiProps = {
  size?: number;
  state?: SaathiState;
  /** Speech bubble text; showing again for each new value. */
  line?: string;
  lineMs?: number;
  label?: string;
};

type Parts = {
  all: SVGGElement;
  body: SVGGElement;
  leaf: SVGGElement;
  eyes: SVGGElement;
  eyeL: SVGGElement;
  eyeR: SVGGElement;
  z: SVGGElement;
  rings: SVGGElement;
};

const rotate = (deg: number, offset?: number): Keyframe => ({ transform: `rotate(${deg}deg)`, ...(offset === undefined ? {} : { offset }) });
const BLINK: Keyframe[] = [{ transform: "scaleY(1)" }, { transform: "scaleY(.1)" }, { transform: "scaleY(1)" }];

// One-shot poses: frames and timings copied from the prototype. `ms` is the longest animation, used to return to idle.
type OneShot = { ms: number; play: (parts: Parts, anim: (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => void) => void };
const ONE_SHOT: Partial<Record<SaathiState, OneShot>> = {
  hello: {
    ms: 900,
    play: (p, anim) => {
      anim(p.all, [rotate(0), rotate(-8), rotate(6), rotate(-4), rotate(0)], { duration: 900, easing: "cubic-bezier(.22,1,.36,1)" });
      anim(p.leaf, [rotate(0), rotate(-25), rotate(0)], { duration: 900, easing: "ease-in-out" });
    },
  },
  nod: { ms: 600, play: (p, anim) => anim(p.body, [rotate(0), rotate(8), rotate(0), rotate(5), rotate(0)], { duration: 600, easing: "cubic-bezier(.22,1,.36,1)" }) },
  shake: { ms: 500, play: (p, anim) => anim(p.body, [rotate(0), rotate(-6), rotate(6), rotate(-6), rotate(0)], { duration: 500, easing: "cubic-bezier(.4,0,.2,1)" }) },
  tilt: { ms: 900, play: (p, anim) => anim(p.body, [rotate(0), rotate(-10, 0.3), rotate(-10, 0.6), rotate(0)], { duration: 900, easing: "ease-in-out" }) },
  celebrate: {
    ms: 700,
    play: (p, anim) => {
      anim(p.all, [{ transform: "translateY(0)" }, { transform: "translateY(-14px)" }, { transform: "translateY(0)" }, { transform: "translateY(-6px)" }, { transform: "translateY(0)" }], { duration: 700, easing: "cubic-bezier(.22,1,.36,1)" });
      anim(p.leaf, [rotate(0), rotate(180), rotate(360)], { duration: 700, easing: "ease-out" });
    },
  },
  point: { ms: 600, play: (p, anim) => anim(p.all, [{ transform: "translateX(0)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }], { duration: 600, easing: "ease-in-out" }) },
};

const isReducedNow = () => prefersReducedMotion() || (typeof document !== "undefined" && document.documentElement.dataset.motion === "reduced");

export function Saathi({ size = 96, state = "idle", line, lineMs = 2800, label = "Saathi" }: SaathiProps) {
  const figureRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLParagraphElement>(null);
  // Re-run the pose effect when the visitor flips the reduced-motion preference mid-session.
  const reducedPreference = useReducedMotion();

  useEffect(() => {
    const figure = figureRef.current;
    if (!figure) return;
    const q = (selector: string) => figure.querySelector(selector) as SVGGElement;
    const parts: Parts = {
      all: q("[data-part=all]"), body: q("[data-part=body]"), leaf: q("[data-part=leaf]"), eyes: q("[data-part=eyes]"),
      eyeL: q("[data-part=eye-l]"), eyeR: q("[data-part=eye-r]"), z: q("[data-part=z]"), rings: q("[data-part=rings]"),
    };
    const reduced = isReducedNow();
    const running: Animation[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Reduced motion applies only the final frame, instantly, so the pose still reads without any movement.
    const anim = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => {
      running.push(reduced ? el.animate(frames.slice(-1), { duration: 1, fill: "forwards" }) : el.animate(frames, options));
    };
    const setPose = (name: SaathiState) => {
      figure.dataset.pose = name;
      parts.z.setAttribute("opacity", name === "sleep" ? "1" : "0");
      parts.rings.setAttribute("opacity", name === "listen" ? "1" : "0");
    };
    const scheduleBlink = () => {
      if (reduced) return;
      timer = setTimeout(() => {
        [parts.eyeL, parts.eyeR].forEach((eye) => running.push(eye.animate(BLINK, { duration: 140, easing: "ease-in-out" })));
        scheduleBlink();
      }, 4000 + Math.random() * 3000);
    };
    const enterIdle = () => {
      setPose("idle");
      scheduleBlink();
    };

    const oneShot = ONE_SHOT[state];
    if (oneShot) {
      setPose(state);
      oneShot.play(parts, anim);
      timer = setTimeout(() => {
        running.splice(0).forEach((a) => a.cancel());
        enterIdle();
      }, reduced ? 1 : oneShot.ms);
    } else if (state === "think") {
      setPose("think");
      anim(parts.eyes, [{ transform: "translate(-2px,-2px)" }], { duration: 250, fill: "forwards" });
      if (!reduced) running.push(parts.leaf.animate([rotate(-4), rotate(4)], { duration: 800, direction: "alternate", iterations: Infinity, easing: "ease-in-out" }));
    } else if (state === "listen") {
      setPose("listen");
      if (!reduced) running.push(parts.rings.animate([{ transform: "scale(.9)", opacity: 0.5 }, { transform: "scale(1.2)", opacity: 0 }], { duration: 1200, iterations: Infinity, easing: "ease-out" }));
    } else if (state === "sleep") {
      setPose("sleep");
      anim(parts.eyes, [{ transform: "scaleY(.12)" }], { duration: 300, fill: "forwards" });
    } else {
      enterIdle();
    }

    return () => {
      clearTimeout(timer);
      running.forEach((a) => a.cancel());
    };
  }, [state, reducedPreference]);

  // Speech bubble: visibility is driven imperatively so the live region element stays mounted and announces text changes.
  useEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble || !line) return;
    bubble.textContent = line;
    bubble.dataset.visible = "true";
    const hide = setTimeout(() => {
      bubble.dataset.visible = "false";
    }, lineMs);
    return () => clearTimeout(hide);
  }, [line, lineMs]);

  return (
    <div className={styles.wrap} style={{ width: size, height: size }}>
      <div ref={figureRef} className={styles.figure} role="img" aria-label={label}>
        <svg viewBox="0 0 120 120" className={styles.svg} aria-hidden="true">
          <g data-part="all">
            <g data-part="leaf" className={styles.leaf}>
              <path d="M60 22 C 50 8, 70 2, 74 10 C 72 20, 64 22, 60 22 Z" fill="var(--sw-saathi-leaf)" />
              <path d="M60 22 C 64 16, 67 12, 71 9" stroke="var(--sw-saathi-body)" strokeWidth="2" fill="none" strokeLinecap="round" />
            </g>
            <g data-part="body">
              <path d="M60 22 C 92 22, 108 48, 104 74 C 100 98, 80 108, 58 108 C 34 108, 14 96, 14 72 C 14 44, 30 22, 60 22 Z" fill="var(--sw-saathi-body)" />
              <ellipse cx="38" cy="78" rx="7" ry="4" fill="var(--sw-saathi-cheek)" opacity=".55" />
              <ellipse cx="82" cy="78" rx="7" ry="4" fill="var(--sw-saathi-cheek)" opacity=".55" />
              <g data-part="eyes" className={styles.eyes}>
                <g data-part="eye-l"><ellipse cx="45" cy="62" rx="6" ry="7.5" fill="var(--sw-saathi-eye)" /></g>
                <g data-part="eye-r"><ellipse cx="75" cy="62" rx="6" ry="7.5" fill="var(--sw-saathi-eye)" /></g>
              </g>
              <path d="M53 82 Q60 88 67 82" stroke="var(--sw-saathi-eye)" strokeWidth="3" fill="none" strokeLinecap="round" />
            </g>
            <g data-part="z" opacity="0"><text x="92" y="30" fontSize="16" fontWeight="700" fill="var(--sw-saathi-body)">z</text></g>
            <g data-part="rings" opacity="0"><circle cx="60" cy="66" r="46" fill="none" stroke="var(--sw-saathi-leaf)" strokeWidth="3" /></g>
          </g>
        </svg>
      </div>
      <p ref={bubbleRef} className={styles.bubble} aria-live="polite" data-visible="false" />
    </div>
  );
}

const STORAGE_KEY = "kv-saathi";
const listeners = new Set<() => void>();

const subscribeVisible = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

const readVisible = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true; // storage blocked: stay visible
  }
};

// Server render has no storage, so it reports visible; the client snapshot then takes over after hydration.
const readVisibleOnServer = () => true;

/** Whether the visitor wants Saathi shown. Persisted in localStorage; only the value "off" hides it. */
export function useSaathiVisible(): [boolean, (visible: boolean) => void] {
  const visible = useSyncExternalStore(subscribeVisible, readVisible, readVisibleOnServer);
  const setVisible = useCallback((next: boolean) => {
    try {
      if (next) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, "off");
    } catch {
      /* storage blocked: nothing to persist */
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [visible, setVisible];
}
