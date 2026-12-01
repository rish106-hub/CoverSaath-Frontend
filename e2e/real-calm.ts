// Shared measuring helpers of the real-account browser harness (moved unchanged out of real-screens.spec.ts, spec R5b.1). They live in their
// own file so every real-*.spec.ts can apply the same calm rules (scroll, font size, font weight, cut-off text) and none can loosen them alone.
import { expect, type Page } from "@playwright/test";

export const SHOTS = "test-results/real/";

export type Sink = string[];

type Rules = { fonts: boolean; scroll: boolean; cutOff: boolean };

/**
 * Measures one screen and reports every broken rule. Font rules: no visible element that directly holds text may be under 16px or under
 * weight 500. Scroll rules: the document and `main` must not scroll (text inside [data-panel="terms"] is skipped for these only, that
 * panel is hidden while they are measured). Cut-off rules, for text inside `main`: (1) the element's box must lie inside the box of every
 * ancestor up to `main` that hides its overflow (overflow hidden or clip), 1px tolerance; (2) an element that hides its own overflow must
 * not hold more content than it shows. A cut-off rule is measured with the terms panel as it is, never exempted. With a `sink` the broken
 * rules are collected under `label`; without one they fail the test at once.
 */
async function measure(page: Page, label: string, rules: Rules, sink?: Sink): Promise<void> {
  const found = await page.evaluate((on) => {
    const out: string[] = [];
    const small = new Map<string, string>();
    const thin = new Map<string, string>();
    const byContainer = new Map<string, string>();
    const bySelf = new Map<string, string>();
    const main = document.querySelector("main");
    const hides = (css: CSSStyleDeclaration) => ["hidden", "clip"].includes(css.overflowX) || ["hidden", "clip"].includes(css.overflowY);
    const round = (n: number) => Math.round(n * 10) / 10;
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(el.tagName)) continue;
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "").map((n) => (n.textContent ?? "").trim()).join(" ");
      if (!own) continue;
      const box = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      // An element is visible when it has a real box and is not hidden; 1px boxes are screen-reader-only text.
      if (box.width <= 1 || box.height <= 1 || css.display === "none" || css.visibility === "hidden" || Number(css.opacity) === 0) continue;
      const fontSize = parseFloat(css.fontSize);
      const fontWeight = parseInt(css.fontWeight, 10);
      const tag = `<${el.tagName.toLowerCase()}> "${own.slice(0, 40)}"`;
      if (on.fonts && fontSize < 16) small.set(tag, `font size ${fontSize}px (under 16)`);
      if (on.fonts && fontWeight < 500) thin.set(tag, `font weight ${fontWeight} (under 500)`);
      if (on.cutOff && main && main.contains(el)) {
        // Per axis: an ancestor only cuts content off on an axis it clips (hidden or clip). Once an ancestor scrolls on an axis
        // (auto or scroll), content beyond it on that axis is reachable, so that axis is no longer checked further up.
        // A name deliberately shortened with an ellipsis (data-truncate plus a title holding the full text) is not a finding.
        const clips = (v: string) => v === "hidden" || v === "clip";
        const scrolls = (v: string) => v === "auto" || v === "scroll";
        const truncated = el.closest("[data-truncate][title]");
        let checkX = !truncated, checkY = !truncated;
        for (let up = el.parentElement; up && (checkX || checkY); up = up.parentElement) {
          const upCss = getComputedStyle(up);
          const ub = up.getBoundingClientRect();
          const outX = box.left < ub.left - 1 || box.right > ub.right + 1;
          const outY = box.top < ub.top - 1 || box.bottom > ub.bottom + 1;
          if ((checkX && clips(upCss.overflowX) && outX) || (checkY && clips(upCss.overflowY) && outY)) {
            byContainer.set(tag, `element box l${round(box.left)} t${round(box.top)} r${round(box.right)} b${round(box.bottom)} lies outside <${up.tagName.toLowerCase()}> box l${round(ub.left)} t${round(ub.top)} r${round(ub.right)} b${round(ub.bottom)} (overflow ${upCss.overflowX}/${upCss.overflowY})`);
            break;
          }
          if (scrolls(upCss.overflowX)) checkX = false;
          if (scrolls(upCss.overflowY)) checkY = false;
          if (up === main) break;
        }
        if (hides(css) && !(el.hasAttribute("data-truncate") && (el.getAttribute("title") ?? "").trim() === (el.textContent ?? "").trim())) {
          const h = el as HTMLElement;
          if (h.scrollHeight > h.clientHeight + 1 || h.scrollWidth > h.clientWidth + 1) {
            bySelf.set(tag, `scrollHeight ${h.scrollHeight} vs clientHeight ${h.clientHeight}, scrollWidth ${h.scrollWidth} vs clientWidth ${h.clientWidth} (overflow ${css.overflowX}/${css.overflowY})`);
          }
        }
      }
    }
    for (const [tag, why] of byContainer) out.push(`not cut off by a container: ${tag}: ${why}`);
    for (const [tag, why] of bySelf) out.push(`not cut off by itself: ${tag}: ${why}`);
    for (const [tag, why] of small) out.push(`${tag}: ${why}`);
    for (const [tag, why] of thin) out.push(`${tag}: ${why}`);
    if (on.scroll) {
      const terms = Array.from(document.querySelectorAll<HTMLElement>('[data-panel="terms"]'));
      const shown = terms.map((t) => t.style.display);
      terms.forEach((t) => { t.style.display = "none"; });
      const doc = document.documentElement;
      if (doc.scrollHeight > window.innerHeight + 1) out.push(`scroll: document scrollHeight ${doc.scrollHeight} > innerHeight ${window.innerHeight} + 1`);
      if (main && main.scrollHeight > main.clientHeight + 1) out.push(`scroll: main scrollHeight ${main.scrollHeight} > clientHeight ${main.clientHeight} + 1`);
      terms.forEach((t, i) => { t.style.display = shown[i] ?? ""; });
    }
    return out;
  }, rules);
  const viewport = page.viewportSize();
  const tagged = found.map((f) => `${label} @ ${viewport?.width}x${viewport?.height}: ${f}`);
  if (sink) sink.push(...tagged);
  else expectNoFindings(tagged, "calm rules (cut off, font size, font weight, scroll)");
}

/** Fails with one finding per line (screen, size, rule, element text, numbers) instead of a diff, so a report can be copied from the output. */
export function expectNoFindings(found: Sink, what: string): void {
  expect(found.length, `${what}: ${found.length} finding(s)\n${found.map((f) => `finding: ${f}`).join("\n")}`).toBe(0);
}

/** Every rule: scroll, font size, font weight and both cut-off rules. */
export const expectCalm = async (page: Page, label: string, sink?: Sink): Promise<void> => {
  await settle(page);
  await measure(page, label, { fonts: true, scroll: true, cutOff: true }, sink);
};

/** For screens that may scroll (short laptops): the two cut-off rules and the two font rules, no scroll rules. */
export const expectNothingCutOff = async (page: Page, label: string, sink?: Sink): Promise<void> => {
  await settle(page);
  await measure(page, label, { fonts: true, scroll: false, cutOff: true }, sink);
};

export const shot = async (page: Page, screen: string): Promise<void> => {
  const size = page.viewportSize();
  await page.screenshot({ path: `${SHOTS}${screen}-${size?.width}x${size?.height}.png`, animations: "disabled" });
};

export const SIZES = [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1366, height: 650 }] as const;

/**
 * Waits for a screen to stop moving before it is measured (spec R7.3). First a few frames and a short pause, so the fit hook (`useFit`
 * returns its maximum before its first measure) has re-rendered with the real size; then until `document.getAnimations()` holds no running
 * animation that ends (looping indicators are ignored), at most 5 seconds. A screen that never settles is measured as it is after the limit, never skipped.
 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100))))));
  await page.evaluate(() => new Promise<void>((done) => {
    const started = performance.now();
    const check = () => {
      // A looping indicator (the reading screen's pulsing dot, a spinner) never ends and is not motion that still has to arrive, so it does not keep a screen unsettled.
      const running = document.getAnimations().some((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity);
      if (!running || performance.now() - started > 5000) done();
      else requestAnimationFrame(check);
    };
    check();
  }));
}

/**
 * Symmetry rule (spec R7.2). Measured inside `main` on visible elements with 1px tolerance; an element or container with `data-free` is skipped.
 * 1 even gaps: a grid or flex container with three or more children on one axis has equal gaps. 2 rows line up: children of one grid row, or of
 * a flex row whose align-items is stretch, share top and bottom. 3 controls line up: in a flex row every input, select, button and button-styled
 * link has the same height and vertical centre. 4 page edges: a block that is a direct child of a screen root and spans 90% of its width shares
 * the root's left and right edge; a full-width row of controls is never centred (its ends sit on the block's edges); the rail bottom, the ask bar
 * bottom and the page's bottom padding agree. 5 even padding: a box with a border or its own background has equal left and right padding and equal
 * top and bottom inset around its content (not a flex column that is space-between or centred; a box has a border on all four sides or its own background). 6 text columns: in a list or table each column's cells
 * share a left edge (right edge when right-aligned) and a right-aligned cell is one line. Widths are never compared. With a `sink` the findings are
 * collected under `label`; without one they fail the test at once.
 */
export async function expectAligned(page: Page, label: string, sink?: Sink): Promise<void> {
  await settle(page);
  const found = await page.evaluate(() => {
    const TOL = 1;
    const main = document.querySelector("main");
    if (!main) return ["rule 0: no <main> on the page"];
    const found = new Map<string, { text: string; n: number }>();
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const num = (v: string) => parseFloat(v) || 0;
    const isHtml = (el: Element): el is HTMLElement => el instanceof HTMLElement;
    const free = (el: Element) => el.closest("[data-free]") !== null;
    const visible = (el: Element) => {
      if (!isHtml(el)) return false;
      const box = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      return box.width > 1 && box.height > 1 && css.display !== "none" && css.display !== "contents" && css.visibility !== "hidden" && Number(css.opacity) !== 0;
    };
    const classesOf = (el: Element) => (typeof el.className === "string" ? el.className : "").split(/\s+/).filter(Boolean).slice(0, 2).map((c) => { const part = c.split("__"); return part.length >= 3 ? `${part[0].replace(/-module$/, "")}_${part[part.length - 1]}` : c; }).join(".");
    const describe = (el: Element) => {
      const name = el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
      const cls = classesOf(el);
      return `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}> "${name}"`;
    };
    // One line per rule and kind of element: twelve alike rows are one finding with a count.
    const report = (rule: string, el: Element, detail: string) => {
      const key = `${rule}|${el.tagName}|${classesOf(el)}`;
      const hit = found.get(key);
      if (hit) hit.n += 1;
      else found.set(key, { text: `${rule}: ${describe(el)}: ${detail}`, n: 1 });
    };
    const inFlow = (el: Element) => isHtml(el) && !["absolute", "fixed"].includes(getComputedStyle(el).position) && visible(el) && !free(el);
    const kidsOf = (el: Element) => Array.from(el.children).filter(inFlow) as HTMLElement[];
    const rect = (el: Element) => el.getBoundingClientRect();
    // Groups items into lines: a row of items that overlap on the vertical axis, or a column of items that overlap on the horizontal axis.
    const lines = (items: HTMLElement[], by: "row" | "column") => {
      const groups: { items: HTMLElement[]; lo: number; hi: number }[] = [];
      for (const it of [...items].sort((a, b) => (by === "row" ? rect(a).top - rect(b).top : rect(a).left - rect(b).left))) {
        const b = rect(it);
        const [lo, hi] = by === "row" ? [b.top, b.bottom] : [b.left, b.right];
        const g = groups.find((x) => lo < x.hi - TOL && hi > x.lo + TOL);
        if (g) { g.items.push(it); g.lo = Math.min(g.lo, lo); g.hi = Math.max(g.hi, hi); } else groups.push({ items: [it], lo, hi });
      }
      return groups.map((g) => g.items);
    };
    const gapsOf = (items: HTMLElement[], axis: "x" | "y") => {
      const sorted = [...items].sort((a, b) => (axis === "x" ? rect(a).left - rect(b).left : rect(a).top - rect(b).top));
      return sorted.slice(1).map((it, i) => (axis === "x" ? rect(it).left - rect(sorted[i]).right : rect(it).top - rect(sorted[i]).bottom));
    };
    const spans = (el: HTMLElement) => { const css = getComputedStyle(el); return /span/.test(css.gridRowStart + css.gridRowEnd) || /span/.test(css.gridColumnStart + css.gridColumnEnd); };
    const alpha = (c: string) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 0; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
    const isControl = (el: HTMLElement) => {
      const tag = el.tagName;
      if (tag === "INPUT") return !["hidden", "checkbox", "radio", "file"].includes((el as HTMLInputElement).type);
      if (tag === "SELECT" || tag === "BUTTON" || tag === "TEXTAREA") return true;
      if (tag !== "A") return false;
      const css = getComputedStyle(el);
      return alpha(css.backgroundColor) > 0 || (num(css.borderTopWidth) > 0 && css.borderTopStyle !== "none");
    };
    // A direct child that is a control, or a wrapper (a label around one field) that holds exactly one control.
    const controlOf = (el: HTMLElement): HTMLElement | null => {
      if (isControl(el)) return el;
      const inner = Array.from(el.querySelectorAll<HTMLElement>("input, select, button, textarea, a")).filter((c) => visible(c) && isControl(c));
      return inner.length === 1 ? inner[0] : null;
    };
    const content = (el: HTMLElement) => {
      const b = rect(el);
      const css = getComputedStyle(el);
      return { left: b.left + num(css.borderLeftWidth) + num(css.paddingLeft), right: b.right - num(css.borderRightWidth) - num(css.paddingRight) };
    };

    const containers = [main, ...Array.from(main.querySelectorAll("*"))].filter((el) => visible(el) && !free(el)) as HTMLElement[];
    for (const el of containers) {
      const css = getComputedStyle(el);
      const flex = css.display.includes("flex");
      const grid = css.display.includes("grid");
      const column = flex && css.flexDirection.startsWith("column");
      const kids = flex || grid ? kidsOf(el) : [];

      // Rule 1: even gaps.
      if (kids.length >= 3) {
        const check = (items: HTMLElement[], axis: "x" | "y") => {
          if (items.length < 3) return;
          const gaps = gapsOf(items, axis);
          if (Math.max(...gaps) - Math.min(...gaps) > TOL) report("rule 1 even gaps", el, `${axis === "x" ? "side" : "stacked"} gaps of ${items.length} children are ${gaps.map(r1).join(", ")}px`);
        };
        if (column) check(kids, "y");
        else if (flex) lines(kids, "row").forEach((l) => check(l, "x"));
        else { lines(kids, "row").forEach((l) => check(l, "x")); lines(kids, "column").forEach((l) => check(l, "y")); }
      }

      // Rule 2: children of one grid row, or of a flex row that stretches, share top and bottom.
      if (kids.length >= 2 && (grid || (flex && !column && ["normal", "stretch"].includes(css.alignItems)))) {
        for (const line of lines(kids.filter((k) => !spans(k)), "row")) {
          if (line.length < 2) continue;
          const tops = line.map((k) => rect(k).top);
          const bottoms = line.map((k) => rect(k).bottom);
          if (Math.max(...tops) - Math.min(...tops) > TOL || Math.max(...bottoms) - Math.min(...bottoms) > TOL) {
            report("rule 2 rows line up", el, `children of one row differ: tops ${tops.map(r1).join(", ")}, bottoms ${bottoms.map(r1).join(", ")}`);
          }
        }
      }

      // Rule 3: controls in one flex row share height and vertical centre.
      if (flex && !column && kids.length >= 2) {
        const controls = kids.map(controlOf).filter((c): c is HTMLElement => c !== null && !free(c));
        if (controls.length >= 2) {
          const heights = controls.map((c) => rect(c).height);
          const centres = controls.map((c) => rect(c).top + rect(c).height / 2);
          if (Math.max(...heights) - Math.min(...heights) > TOL || Math.max(...centres) - Math.min(...centres) > TOL) {
            report("rule 3 controls line up", el, `controls ${controls.map((c) => describe(c)).join(" and ")} have height ${heights.map(r1).join(", ")}px (shorter or taller than each other), centres ${centres.map(r1).join(", ")}`);
          }
        }
      }

      // Rule 4 (part): a full-width row of controls is never centred; its ends sit on the block's edges.
      if (flex && !column && css.justifyContent === "center" && kids.length >= 2 && el !== main && !isControl(el) && el.parentElement) {
        const parent = content(el.parentElement);
        const own = content(el);
        const anyControl = kids.some((k) => controlOf(k) !== null);
        if (anyControl && own.right - own.left >= 0.9 * (parent.right - parent.left)) {
          const first = rect(kids[0]).left;
          const last = rect(kids[kids.length - 1]).right;
          if (first - own.left > TOL && own.right - last > TOL) report("rule 4 page edges (centred row)", el, `a full-width row of controls floats in the middle: first child ${r1(first - own.left)}px and last child ${r1(own.right - last)}px from its edges`);
        }
      }

      // Rule 5: even padding on a box that draws itself.
      if (el !== main) {
        // A box is drawn on all four sides or has its own background; a rule on one side (a divider, a quote bar) is a line, not a box.
        const bordered = ["Top", "Right", "Bottom", "Left"].every((s) => num(css[`border${s}Width` as "borderTopWidth"]) > 0 && css[`border${s}Style` as "borderTopStyle"] !== "none" && alpha(css[`border${s}Color` as "borderTopColor"]) > 0);
        if ((bordered || alpha(css.backgroundColor) > 0) && !["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) {
          const l = num(css.paddingLeft);
          const r = num(css.paddingRight);
          if (Math.abs(l - r) > TOL) report("rule 5 even padding", el, `left padding ${r1(l)}px, right padding ${r1(r)}px`);
          const spread = column && ["space-between", "center"].includes(css.justifyContent);
          const clipped = el.scrollHeight > el.clientHeight + 1;
          const own: { top: number; bottom: number }[] = kidsOf(el).map((k) => ({ top: rect(k).top, bottom: rect(k).bottom }));
          for (const n of Array.from(el.childNodes)) {
            if (n.nodeType !== Node.TEXT_NODE || (n.textContent ?? "").trim() === "") continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const b = range.getBoundingClientRect();
            if (b.height > 0) own.push({ top: b.top, bottom: b.bottom });
          }
          if (own.length > 0 && !spread && !clipped) {
            const box = rect(el);
            const top = Math.min(...own.map((c) => c.top)) - (box.top + num(css.borderTopWidth));
            const bottom = box.bottom - num(css.borderBottomWidth) - Math.max(...own.map((c) => c.bottom));
            if (Math.abs(top - bottom) > TOL) report("rule 5 even padding", el, `top inset ${r1(top)}px, bottom inset ${r1(bottom)}px around its content`);
          }
        }
      }

      // Rule 6: text columns of a list or table.
      const role = el.getAttribute("role");
      const listLike = ["UL", "OL", "TABLE"].includes(el.tagName) || ["table", "grid", "list"].includes(role ?? "");
      if (listLike) {
        const rows = (el.tagName === "TABLE" ? Array.from(el.querySelectorAll("tr")) : role === "table" || role === "grid" ? Array.from(el.querySelectorAll('[role="row"]')) : Array.from(el.children).filter((c) => c.tagName === "LI" || c.getAttribute("role") === "listitem")).filter(inFlow) as HTMLElement[];
        const stacked = rows.length >= 2 && [...rows].sort((a, b) => rect(a).top - rect(b).top).every((row, i, all) => i === 0 || rect(row).top >= rect(all[i - 1]).bottom - TOL);
        if (stacked) {
          const cellsOf = (row: HTMLElement) => kidsOf(row);
          const counts = new Map<number, number>();
          rows.forEach((row) => counts.set(cellsOf(row).length, (counts.get(cellsOf(row).length) ?? 0) + 1));
          const modal = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
          const same = rows.filter((row) => cellsOf(row).length === modal);
          if (modal >= 2 && same.length >= 2) {
            for (let col = 0; col < modal; col++) {
              const cells = same.map((row) => cellsOf(row)[col]);
              const rightAligned = (c: HTMLElement) => ["right", "end"].includes(getComputedStyle(c).textAlign);
              const lefts = cells.filter((c) => !rightAligned(c)).map((c) => rect(c).left);
              const rights = cells.filter(rightAligned).map((c) => rect(c).right);
              if (lefts.length >= 2 && Math.max(...lefts) - Math.min(...lefts) > TOL) report("rule 6 text columns", cells[0], `column ${col + 1} cells do not share a left edge: ${[...new Set(lefts.map(r1))].join(", ")}`);
              if (rights.length >= 2 && Math.max(...rights) - Math.min(...rights) > TOL) report("rule 6 text columns", cells[0], `column ${col + 1} cells do not share a right edge: ${[...new Set(rights.map(r1))].join(", ")}`);
              for (const cell of cells.filter(rightAligned)) {
                const range = document.createRange();
                range.selectNodeContents(cell);
                const tops = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top / 4)));
                if (tops.size > 1) report("rule 6 text columns", cell, `right-aligned cell wraps to ${tops.size} lines`);
              }
            }
          }
        }
      }
    }

    // Rule 4: a block of a screen root that spans 90% of the root's width shares the root's left and right edge.
    for (const root of [main, ...(Array.from(main.children).filter(inFlow) as HTMLElement[])]) {
      const inner = content(root);
      for (const block of kidsOf(root)) {
        const b = rect(block);
        if (b.width < 0.9 * (inner.right - inner.left)) continue;
        if (Math.abs(b.left - inner.left) > TOL || Math.abs(b.right - inner.right) > TOL) report("rule 4 page edges", block, `left ${r1(b.left)} right ${r1(b.right)} against the screen's left ${r1(inner.left)} right ${r1(inner.right)}`);
      }
    }
    // Rule 4: the rail bottom, the ask bar bottom and the page's bottom padding agree (screens without a rail or an ask bar have nothing to compare).
    const rail = document.querySelector("#app-sidebar");
    const askBar = document.querySelector('form[role="search"]');
    if (rail && askBar && visible(rail) && visible(askBar)) {
      const railGap = window.innerHeight - rect(rail).bottom;
      const askGap = window.innerHeight - rect(askBar).bottom;
      const padGap = num(getComputedStyle(main).paddingBottom);
      if (Math.abs(railGap - askGap) > TOL || Math.abs(padGap - askGap) > TOL) {
        found.set("rule 4 bottoms", { text: `rule 4 page edges (bottoms): rail bottom is ${r1(railGap)}px, ask bar bottom ${r1(askGap)}px and the page's bottom padding ${r1(padGap)}px above the window bottom`, n: 1 });
      }
    }
    return Array.from(found.values()).map((f) => (f.n > 1 ? `${f.text} (and ${f.n - 1} more alike)` : f.text));
  });
  const viewport = page.viewportSize();
  const tagged = found.map((f) => `${label} @ ${viewport?.width}x${viewport?.height}: ${f}`);
  if (sink) sink.push(...tagged);
  else expectNoFindings(tagged, "symmetry rules (gaps, rows, controls, page edges, padding, text columns)");
}

const MOVE_CANDIDATES = 'a[href], button, [role="tab"], [role="switch"], input, select, summary, label';
const MOVE_LIMIT = 40;

/**
 * Movement rule (spec R7.3). For up to 40 visible, enabled interactive elements of `main`, the rail, the sub-tabs and the ask bar (each kind
 * sampled): hovering changes background, border colour, colour, transform, text decoration or outline; holding the mouse down on a link, button,
 * tab or switch gives a computed transform other than `none` (the pointer then leaves before it is released, so nothing is clicked or opened);
 * keyboard focus draws an outline of at least 2px. With a `sink` the findings are collected under `label`; without one they fail the test at once.
 */
export async function expectMoves(page: Page, label: string, sink?: Sink): Promise<void> {
  await settle(page);
  const picked = await page.evaluate(({ selector, limit }) => {
    const roots = [document.querySelector("main"), document.querySelector("#app-sidebar"), document.querySelector('[data-testid="page-subtabs"]'), document.querySelector('form[role="search"]')].filter((r): r is Element => r !== null);
    const seen = new Set<Element>();
    const byKind = new Map<string, HTMLElement[]>();
    for (const root of roots) {
      for (const el of Array.from(root.querySelectorAll<HTMLElement>(selector))) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.closest("[data-free]")) continue;
        const tag = el.tagName;
        if (tag === "LABEL" && !el.querySelector('input[type="radio"], input[type="checkbox"]')) continue;
        if (tag === "INPUT" && ["hidden", "file"].includes((el as HTMLInputElement).type)) continue;
        if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") continue;
        const box = el.getBoundingClientRect();
        const css = getComputedStyle(el);
        if (box.width <= 1 || box.height <= 1 || css.display === "none" || css.visibility === "hidden" || Number(css.opacity) === 0) continue;
        const kind = `${tag}|${el.getAttribute("role") ?? ""}|${(el as HTMLInputElement).type ?? ""}`;
        byKind.set(kind, [...(byKind.get(kind) ?? []), el]);
      }
    }
    // Round robin over the kinds so every kind is sampled before any kind is sampled twice; inside a kind the picks are spread out.
    const queues = [...byKind.values()].map((list) => {
      const step = list.length / Math.min(list.length, limit);
      return Array.from({ length: Math.min(list.length, limit) }, (_, i) => list[Math.floor(i * step)]);
    });
    const chosen: HTMLElement[] = [];
    for (let round = 0; chosen.length < limit && queues.some((q) => round < q.length); round++) {
      for (const q of queues) if (round < q.length && chosen.length < limit) chosen.push(q[round]);
    }
    const classes = (el: Element) => (typeof el.className === "string" ? el.className : "").split(/\s+/).filter(Boolean).slice(0, 2).map((c) => { const part = c.split("__"); return part.length >= 3 ? `${part[0].replace(/-module$/, "")}_${part[part.length - 1]}` : c; }).join(".");
    return chosen.map((el, i) => {
      el.setAttribute("data-r7-move", String(i));
      const name = el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
      const role = el.getAttribute("role");
      return { i, tag: el.tagName, classes: classes(el), name, press: el.tagName === "A" || el.tagName === "BUTTON" || role === "tab" || role === "switch" };
    });
  }, { selector: MOVE_CANDIDATES, limit: MOVE_LIMIT });

  const found = new Map<string, { text: string; n: number }>();
  const report = (rule: string, item: { tag: string; classes: string; name: string }, detail: string) => {
    const key = `${rule}|${item.tag}|${item.classes}`;
    const hit = found.get(key);
    if (hit) hit.n += 1;
    else found.set(key, { text: `${rule}: <${item.tag.toLowerCase()}${item.classes ? `.${item.classes}` : ""}> "${item.name}": ${detail}`, n: 1 });
  };
  const style = (sel: string) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const c = getComputedStyle(el);
    return [c.backgroundColor, c.borderTopColor, c.borderRightColor, c.borderBottomColor, c.borderLeftColor, c.color, c.transform, c.textDecorationLine, c.textDecorationColor, c.textUnderlineOffset, `${c.outlineStyle} ${c.outlineWidth} ${c.outlineColor}`].join(" | ");
  }, sel);
  // Transitions end on their own; waiting on `finished` (at most a second) measures the end state, never the first frame.
  const settleElement = (sel: string) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return Promise.resolve();
    return Promise.race([Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))), new Promise((done) => setTimeout(done, 1000))]).then(() => undefined);
  }, sel);

  try {
    for (const item of picked) {
      const sel = `[data-r7-move="${item.i}"]`;
      await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: "nearest", inline: "nearest" }), sel);
      await page.mouse.move(0, 0);
      await settleElement(sel);
      const resting = await style(sel);
      // A point that really lands on the element (a sticky bar or another box may cover its centre).
      const point = await page.evaluate((s) => {
        const el = document.querySelector(s);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        for (const [fx, fy] of [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.2], [0.5, 0.8]] as const) {
          const x = b.left + b.width * fx;
          const y = b.top + b.height * fy;
          const hit = document.elementFromPoint(x, y);
          if (hit && el.contains(hit)) return { x, y };
        }
        return null;
      }, sel);
      if (point) {
        await page.mouse.move(point.x, point.y);
        await settleElement(sel);
        const hovered = await style(sel);
        if (hovered === resting) report("moves: hover", item, "no change in background, border colour, colour, transform, text decoration or outline");
        if (item.press) {
          await page.mouse.down();
          await settleElement(sel);
          const pressed = await page.evaluate((s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).transform : "none"; }, sel);
          if (pressed === "none") report("moves: press", item, "computed transform is none while the mouse is held down");
          await page.mouse.move(0, 0);
          await page.mouse.up();
        }
      }
      // Keyboard focus: one key press first, so the browser treats the next focus as a keyboard focus (focus-visible).
      await page.keyboard.press("Shift");
      await page.evaluate((s) => document.querySelector<HTMLElement>(s)?.focus(), sel);
      await settleElement(sel);
      const outline = await page.evaluate((s) => {
        const el = document.querySelector<HTMLElement>(s);
        if (!el) return null;
        const c = getComputedStyle(el);
        const colour = /rgba?\(([^)]+)\)/.exec(c.outlineColor)?.[1].split(/[ ,/]+/).filter(Boolean);
        const alpha = colour && colour.length > 3 ? parseFloat(colour[3]) : 1;
        const result = { visible: el.matches(":focus-visible"), style: c.outlineStyle, width: parseFloat(c.outlineWidth) || 0, alpha };
        el.blur();
        return result;
      }, sel);
      if (outline && (outline.style === "none" || outline.width < 2 || outline.alpha === 0)) report("moves: focus", item, `keyboard focus draws outline ${outline.style} ${outline.width}px (needs a visible one of at least 2px)${outline.visible ? "" : " (focus-visible did not match)"}`);
    }
  } finally {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.querySelectorAll("[data-r7-move]").forEach((el) => el.removeAttribute("data-r7-move")));
  }
  const viewport = page.viewportSize();
  const tagged = Array.from(found.values()).map((f) => `${label} @ ${viewport?.width}x${viewport?.height}: ${f.n > 1 ? `${f.text} (and ${f.n - 1} more alike)` : f.text}`);
  if (sink) sink.push(...tagged);
  else expectNoFindings(tagged, "movement rules (hover, press, focus)");
}
