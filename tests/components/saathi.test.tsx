// @vitest-environment jsdom
// Behaviour contract for the Saathi mascot: states, reduced motion, speech bubble, hide preference and timer cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { Saathi, SAATHI_STATES, useSaathiVisible } from "@/components/saathi";
import type { SaathiState } from "@/components/saathi";

const ONE_SHOT: SaathiState[] = ["hello", "nod", "shake", "tilt", "celebrate", "point"];
const HELD: SaathiState[] = ["think", "listen", "sleep"];

type FakeAnimation = { cancel: ReturnType<typeof vi.fn>; keyframes: Keyframe[] };
let created: FakeAnimation[] = [];
const animate = vi.fn(function (_this: unknown, keyframes: Keyframe[]) {
  const animation: FakeAnimation = { cancel: vi.fn(), keyframes };
  created.push(animation);
  return animation;
});

function stubMatchMedia(reduce: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: reduce,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

const pose = () => screen.getByRole("img", { name: "Saathi" }).getAttribute("data-pose");
const blinkCalls = () => created.filter((a) => a.keyframes.some((k) => k.transform === "scaleY(.1)"));

beforeEach(() => {
  vi.useFakeTimers();
  created = [];
  animate.mockClear();
  (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, keyframes: Keyframe[]) {
    return animate(this, keyframes);
  };
  stubMatchMedia(false);
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
});

describe("Saathi", () => {
  it("R1 renders an img role with the label and hides the drawing from assistive tech", () => {
    const { container } = render(<Saathi label="Saathi" />);
    expect(screen.getByRole("img", { name: "Saathi" })).toBeInTheDocument();
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("R1 exposes every prototype state", () => {
    expect([...SAATHI_STATES].sort()).toEqual([...ONE_SHOT, ...HELD, "idle"].sort());
  });

  it.each(ONE_SHOT)("R2 one-shot %s animates once then returns to idle", (state) => {
    render(<Saathi state={state} />);
    expect(animate).toHaveBeenCalled();
    expect(pose()).toBe(state);
    act(() => vi.advanceTimersByTime(1000));
    expect(pose()).toBe("idle");
    const before = animate.mock.calls.length;
    // Idle pose resumes blinking, which proves the state really returned to idle.
    act(() => vi.advanceTimersByTime(7100));
    expect(animate.mock.calls.length).toBeGreaterThan(before);
    expect(blinkCalls().length).toBeGreaterThan(0);
  });

  it.each(HELD)("R3 held %s keeps running until the state changes", (state) => {
    const { rerender } = render(<Saathi state={state} />);
    const first = [...created];
    expect(first.length).toBeGreaterThan(0);
    act(() => vi.advanceTimersByTime(60_000));
    expect(pose()).toBe(state);
    expect(blinkCalls()).toHaveLength(0);
    first.forEach((a) => expect(a.cancel).not.toHaveBeenCalled());
    rerender(<Saathi state="idle" />);
    first.forEach((a) => expect(a.cancel).toHaveBeenCalled());
    expect(pose()).toBe("idle");
  });

  it("R3 changing between two held states cancels the previous animations first", () => {
    const { rerender } = render(<Saathi state="think" />);
    const thinking = [...created];
    rerender(<Saathi state="sleep" />);
    thinking.forEach((a) => expect(a.cancel).toHaveBeenCalled());
    expect(pose()).toBe("sleep");
  });

  it.each([...ONE_SHOT, ...HELD, "idle" as SaathiState])("R4 reduced motion plays only the last frame for %s and never blinks", (state) => {
    stubMatchMedia(true);
    render(<Saathi state={state} />);
    act(() => vi.advanceTimersByTime(30_000));
    expect(animate.mock.calls.every((call) => (call[1] as Keyframe[]).length === 1)).toBe(true);
    expect(blinkCalls()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("R4 reduced motion is also honoured through the html data-motion switch", () => {
    document.documentElement.dataset.motion = "reduced";
    try {
      render(<Saathi state="think" />);
      expect(animate.mock.calls.every((call) => (call[1] as Keyframe[]).length === 1)).toBe(true);
    } finally {
      delete document.documentElement.dataset.motion;
    }
  });

  it("R5 shows the line in a polite live region and hides it after lineMs", () => {
    const { rerender } = render(<Saathi />);
    const bubble = document.querySelector("p[aria-live='polite']") as HTMLElement;
    expect(bubble).not.toBeNull();
    expect(bubble).toHaveAttribute("data-visible", "false");
    rerender(<Saathi line="Reading page 4 of 12" lineMs={1500} />);
    expect(bubble).toHaveTextContent("Reading page 4 of 12");
    expect(bubble).toHaveAttribute("data-visible", "true");
    act(() => vi.advanceTimersByTime(1499));
    expect(bubble).toHaveAttribute("data-visible", "true");
    act(() => vi.advanceTimersByTime(2));
    expect(bubble).toHaveAttribute("data-visible", "false");
  });

  it("R5 a new line restarts the hide timer", () => {
    const { rerender } = render(<Saathi line="First" lineMs={1000} />);
    act(() => vi.advanceTimersByTime(800));
    rerender(<Saathi line="Second" lineMs={1000} />);
    act(() => vi.advanceTimersByTime(800));
    const bubble = document.querySelector("p[aria-live='polite']") as HTMLElement;
    expect(bubble).toHaveAttribute("data-visible", "true");
    expect(bubble).toHaveTextContent("Second");
  });

  it("R7 unmount cancels animations and leaves no pending timers", () => {
    const { unmount } = render(<Saathi state="idle" line="Hello" />);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("R7 unmount during a held loop cancels its animations", () => {
    const { unmount } = render(<Saathi state="think" />);
    const running = [...created];
    unmount();
    running.forEach((a) => expect(a.cancel).toHaveBeenCalled());
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("useSaathiVisible", () => {
  it("R6 defaults to visible and persists off to localStorage", () => {
    const { result } = renderHook(() => useSaathiVisible());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(window.localStorage.getItem("kv-saathi")).toBe("off");
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(window.localStorage.getItem("kv-saathi")).not.toBe("off");
  });

  it("R6 reads a saved off preference on mount", () => {
    window.localStorage.setItem("kv-saathi", "off");
    const { result } = renderHook(() => useSaathiVisible());
    expect(result.current[0]).toBe(false);
  });
});
