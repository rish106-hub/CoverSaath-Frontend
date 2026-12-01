/*
 * Fit check for the Ask panel and chat thread (audit decision 8.9, task T6).
 * Why it exists: no browser harness covers chat, so this pins the CSS that keeps the panel inside one laptop viewport:
 * the sheet is capped by the dynamic viewport height and the thread height is clamped, never a fixed pixel height.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(path.resolve(__dirname, "../../src/components", f), "utf8");

describe("Ask panel fit", () => {
  const panel = read("agent/AskPanel.module.css");

  it("caps the sheet to the viewport height", () => {
    expect(panel).toMatch(/\.sheet \{[^}]*max-height: calc\(100dvh - \d+px\)/);
  });

  it("clamps the chat thread to the space left in the viewport", () => {
    expect(panel).toMatch(/\.chatBody \{[^}]*height: min\(\d+px, calc\(100dvh - \d+px\)\)/);
  });

  it("scrolls the thread inside the panel instead of growing the page", () => {
    expect(read("agent/AskChat.module.css")).toMatch(/\.thread \{[^}]*overflow-y: auto/);
  });
});
