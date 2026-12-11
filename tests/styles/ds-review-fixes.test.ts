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

describe("review fixes round 3: phone widths and Saathi", () => {
  it("the scroll area ends above a reserved Saathi band on desktop and under 1024px", () => {
    const source = css("src/components/shell/AppShell.module.css");
    expect(source).toMatch(/\.content\s*\{[^}]*margin-bottom:\s*calc\(/);
    expect(source).toMatch(/@media \(max-width: 1023px\)\s*\{[\s\S]*\.content\s*\{[^}]*margin-bottom:\s*calc\(/);
  });
  it("Open policy uses the layer's secondary look", () => {
    const source = readFileSync(join(process.cwd(), "src/components/cover/PolicyList.tsx"), "utf8");
    expect(source).toMatch(/<span data-btn="secondary" className=\{styles\.open\}>Open policy<\/span>/);
  });
  it("People avatars keep a 40px circle and the badge can wrap on phones", () => {
    const source = css("src/components/family/family.module.css");
    expect(source).toMatch(/\.avatar\s*\{[^}]*flex:\s*none[^}]*min-width:\s*40px[^}]*min-height:\s*40px/);
    expect(source).toMatch(/\.personTop \.badge\s*\{[^}]*white-space:\s*normal/);
  });
  it("the Emergency 112 and TPA tiles use on-blue text on the error and blue fills", () => {
    const source = css("src/components/help/Emergency.module.css");
    expect(source).toMatch(/\.c112\s*\{[^}]*background:\s*var\(--ds-error\)[^}]*color:\s*var\(--ds-on-blue\)/);
    expect(source).toMatch(/\.cTpa\s*\{[^}]*background:\s*var\(--ds-blue\)[^}]*color:\s*var\(--ds-on-blue\)/);
  });
});

describe("review fixes round 4: visible secondary buttons and chips (WCAG 1.4.11)", () => {
  it("secondary buttons rest on ground with a field-border outline", () => {
    const source = css("src/styles/app-controls.css");
    expect(source).toMatch(/:where\(\[data-btn="secondary"\][^{]*\)\s*\{[^}]*background:\s*var\(--ds-ground\)/);
    expect(source).toMatch(/:is\(\[data-btn="secondary"\][^{]*\)\s*\{\s*border:\s*1px solid var\(--ds-field-border\)/);
  });
  it.each(["src/components/family/family.module.css", "src/components/money/money.module.css"])("%s unselected chips are outlined and never wrap", (file) => {
    expect(css(file)).toMatch(/\n\.chip\s*\{[^}]*border:\s*1px solid var\(--ds-field-border\)[^}]*background:\s*var\(--ds-ground\)[^}]*white-space:\s*nowrap/);
  });
  it("the Still Water chip is outlined on the app surface only", () => {
    expect(css("src/components/sw/sw.module.css")).toMatch(/:global\(\[data-surface="app"\]\) \.chip:not\(\.chipSelected\)\s*\{[^}]*border-color:\s*var\(--ds-field-border\)/);
  });
  it("the phone segmented nav wraps whole tabs and no longer scrolls or snaps", () => {
    const source = css("src/components/ui/SegmentedNav.module.css");
    expect(source).toMatch(/max-width:\s*599px\)\s*\{[^}]*\.track\s*\{[^}]*flex-wrap:\s*wrap[^}]*width:\s*100%/);
    expect(source).not.toMatch(/scroll-snap/);
    expect(source).not.toMatch(/scroll-padding/);
  });
  it("compare priority cards rest outlined on ground and tint on hover, selected state unchanged", () => {
    const source = css("src/components/cover/Compare.module.css");
    expect(source).toMatch(/\n\.prio\s*\{[^}]*border:\s*1px solid var\(--ds-field-border\)[^}]*background:\s*var\(--ds-ground\)/);
    expect(source).toMatch(/\.prio:hover:not\(\.prioOn\)\s*\{\s*background:\s*var\(--ds-panel-hover\)/);
    expect(source).toMatch(/\.prioOn\s*\{\s*border:\s*2px solid var\(--harbour\);\s*background:\s*var\(--mist\)/);
  });
  it("the family Name input has no focus ring of its own", () => {
    expect(css("src/components/family/family.module.css")).not.toMatch(/\.input:focus/);
  });
  it("the label focus ring skips text-type fields, so only the input's own ring shows", () => {
    const source = css("src/styles/app-theme.css");
    expect(source).toMatch(/\.kv-app label:has\(input:focus-visible:not\(\[type="text"\], \[type="email"\], \[type="tel"\], \[type="number"\], \[type="search"\], \[type="date"\], :not\(\[type\]\)\)\)\s*\{\s*outline:\s*2px solid var\(--harbour\)/);
    expect(source).not.toMatch(/label:has\(input:focus-visible\)\s*\{/);
  });
  it("pressed controls hover to calm tokens, never a saturated fill", () => {
    const source = css("src/styles/app-theme.css");
    expect(source).toMatch(/\[aria-pressed\]:not\(\[aria-pressed="true"\]\):not\(\.k-btn\):not\(:disabled\):not\(\[aria-disabled="true"\]\):hover\s*\{\s*background-color:\s*var\(--ds-panel-hover\)/);
    expect(source).toMatch(/\[aria-pressed="true"\]:not\(\.k-btn\):not\(:disabled\):not\(\[aria-disabled="true"\]\):hover\s*\{\s*background-color:\s*var\(--ds-blue-soft\);\s*color:\s*var\(--ds-blue\)/);
  });
  it("hover rules that set a light fill also set readable text and skip disabled controls", () => {
    const source = css("src/styles/app-theme.css");
    const notDisabled = String.raw`:not\(:disabled\):not\(\[aria-disabled="true"\]\)`;
    expect(source).toMatch(new RegExp(String.raw`\[data-row\]${notDisabled}:hover\s*\{\s*background-color:\s*var\(--mist\);\s*color:\s*var\(--ds-text\)`));
    expect(source).toMatch(new RegExp(String.raw`\[role="tab"\]:not\(\[aria-selected="true"\]\)${notDisabled}:hover\s*\{\s*background-color:\s*var\(--mist\);\s*color:\s*var\(--ds-text\)`));
    expect(source).toMatch(new RegExp(String.raw`\[aria-pressed\]:not\(\[aria-pressed="true"\]\):not\(\.k-btn\)${notDisabled}:hover\s*\{\s*background-color:\s*var\(--ds-panel-hover\);\s*color:\s*var\(--ds-text\)`));
    expect(source).toMatch(new RegExp(String.raw`\[aria-pressed="true"\]:not\(\.k-btn\)${notDisabled}:hover\s*\{[^}]*color:\s*var\(--ds-blue\)`));
    expect(source).toMatch(new RegExp(String.raw`\[role="tab"\]\[aria-selected="true"\]${notDisabled}:hover`));
  });
  it("the family cover matrix scrolls with a visible thin scrollbar and wrapping headers on phones", () => {
    const source = css("src/components/family/family.module.css");
    expect(source).toMatch(/max-width:\s*599px\)\s*\{[^}]*\.matrix\s*\{[^}]*overflow-x:\s*auto;[^}]*scrollbar-width:\s*thin;[^}]*padding-bottom:\s*8px/);
    expect(source).toMatch(/max-width:\s*599px\)\s*\{[^@]*\.colHead\s*\{[^}]*white-space:\s*normal;[^}]*min-width:\s*0/);
  });
});

describe("review fixes: calm controls", () => {
  it("k-btn hover applies only to enabled buttons", () => {
    const source = css("src/styles/buttons.css");
    expect(source).toMatch(/\.k-btn:not\(:disabled\):not\(\[aria-disabled="true"\]\):hover\s*\{[^}]*background:\s*var\(--btn-tint\)/);
    expect(source).not.toMatch(/\.k-btn:hover\s*\{/);
  });

  it("family matrix fits phone width with scroll kept only as a fallback", () => {
    const source = css("src/components/family/family.module.css");
    const phone = source.match(/max-width:\s*599px\)\s*\{\s*\.matrix\s*\{([^}]*)\}\s*\.colHead\s*\{([^}]*)\}/);
    expect(phone).not.toBeNull();
    expect(phone![1]).toMatch(/grid-template-columns:\s*88px repeat\(3,\s*minmax\(72px,\s*1fr\)\)/);
    expect(phone![1]).toMatch(/gap:\s*8px/);
    expect(phone![1]).toMatch(/overflow-x:\s*auto/);
    expect(phone![1]).toMatch(/scrollbar-width:\s*thin/);
    expect(phone![1]).toMatch(/padding-bottom:\s*8px/);
    expect(phone![1]).not.toMatch(/gradient|mask-image/);
    expect(phone![2]).toMatch(/min-width:\s*0/);
    expect(phone![2]).toMatch(/overflow-wrap:\s*anywhere/);
    expect(phone![2]).not.toMatch(/min-width:\s*96px/);
  });

  it("family table cells stack their text and action on phones", () => {
    const source = css("src/components/family/family.module.css");
    const phoneBlock = source.match(/max-width:\s*599px\)\s*\{([\s\S]*)$/);
    expect(phoneBlock).not.toBeNull();
    expect(phoneBlock![1]).toMatch(/\.cell,\s*\.cellOff\s*\{[^}]*flex-direction:\s*column;[^}]*align-items:\s*flex-start;[^}]*gap:\s*4px;[^}]*min-width:\s*0/);
  });
});
