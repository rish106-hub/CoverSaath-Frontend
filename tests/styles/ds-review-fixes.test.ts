/*
 * Regression rows for the MAJOR findings of the stage/design-system review (fix/ds-review-1).
 * Exists so state styles, non-hue selection, off-app consent frames, Emergency buttons and the small-screen theme control stay fixed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("review fixes: selection is not hue alone", () => {
  it.each([
    ["src/components/ui/SegmentedNav.module.css", /\.on\s*\{[^}]*font-weight:\s*600/, /\.on::after\s*\{[^}]*var\(--ds-blue\)/],
    ["src/components/shell/AppSidebar.module.css", /\.on\s*\{[^}]*font-weight:\s*600/, /\.on::after\s*\{[^}]*var\(--ds-blue\)/],
    ["src/components/theme/ThemeControl.module.css", /aria-pressed="true"\]\s*\{[^}]*font-weight:\s*600/, /aria-pressed="true"\]::after\s*\{[^}]*var\(--ds-blue\)/],
    ["src/components/help/ui.module.css", /\.chip\.chipOn\s*\{[^}]*font-weight:\s*600/, /\.chip\.chipOn::after\s*\{[^}]*var\(--ds-blue\)/],
  ])("%s marks the selected item with weight and a blue bar", (file, weight, bar) => {
    const source = css(file);
    expect(source).toMatch(weight);
    expect(source).toMatch(bar);
  });
});

describe("review fixes: consent and error cards keep a frame off the app surface", () => {
  it.each(["src/components/privacy/AdultAttestation.module.css", "src/components/shell/BackendDown.module.css"])("%s falls back to public tokens", (file) => {
    const source = css(file);
    expect(source).toMatch(/background:\s*var\(--ds-panel,\s*var\(--sheet\)\)/);
    expect(source).toMatch(/border-color:\s*var\(--ds-border,\s*var\(--line\)\)/);
    expect(source).not.toMatch(/var\(--ds-[a-z-]+\)/);
  });
});

describe("review fixes: Emergency, theme control and hover ring", () => {
  it("Emergency live card and panel use the ground fill so panel-filled buttons stand out", () => {
    expect(css("src/components/soon/soon.module.css")).toMatch(/\.live\s*\{[^}]*background:\s*var\(--ds-ground/);
    expect(css("src/components/help/Emergency.module.css")).toMatch(/\.panel\s*\{[^}]*background:\s*var\(--ds-ground/);
    expect(css("src/components/help/Emergency.module.css")).not.toMatch(/\.ebtn/);
  });
  it("call actions are 56px tall and win over the shared 40px height", () => {
    expect(css("src/components/soon/soon.module.css")).toMatch(/\.live a\.action\s*\{[^}]*height:\s*56px[^}]*min-height:\s*56px/);
  });
  it("the compact theme control is never hidden and is 44px on touch", () => {
    const source = css("src/components/theme/ThemeControl.module.css");
    expect(source).not.toMatch(/display:\s*none/);
    expect(source).toMatch(/pointer:\s*coarse\)\s*\{\s*\.option\s*\{\s*height:\s*44px/);
  });
  it("the hover ring skips layer buttons", () => {
    expect(css("src/styles/app-theme.css")).toMatch(/:not\(\[data-ctl\],\s*\[data-btn\],\s*\.k-btn/);
  });
});
