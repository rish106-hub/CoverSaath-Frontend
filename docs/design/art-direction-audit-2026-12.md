# Art-direction audit of the signed-in app (2026-12)

Status: audit and pinned spec. Nothing here has been built. Target: production by 2026-12-05.
Base: `origin/main` at `1054a5a` (clone of CoverSaath-Frontend). Owner's work in progress: `feat/flat-redesign` worktree, uncommitted diff of 28 files (read only, section 6.3).

Persona served: a 25 to 35 year old tech worker in a Tier-1 Indian city, on a laptop, holding one or two health policies, used to polished fintech and AI apps. They want calm, clear and trustworthy screens. Glowing orbs, gradients and mixed type sizes read as "AI demo", not as "my money is safe here".

North star (owner rules, canvas v6, approved 2026-11-28; restated in `docs/build/redesign-spec.md:5-15`):
1. A flat landing palette only: mist, tide, forest, harbour, lime, mint and gold-tint. No glass, no 3D, no gradients, no shadows, no blur.
2. Signal colours (green, yellow, orange, red) appear as dots or coloured values.
3. Nothing smaller than 16px. Small text is 16px at weight 600; body text is 18px at weight 500.
4. A symmetric strict grid, and each screen fits in one viewport.
5. Buttons are obvious. Logos are real and icons are flat. Every click shows visible motion.

## 0. Scope, sources and method

### 0.1 Palette found in code (FAIL check passed)
The canvas v6 palette values exist in code at `src/styles/app-theme.css:13-53`. They match `design/canvas-v6/flat.css:4-7`.

| Name | Token | Value | Source |
|---|---|---|---|
| tide | `--tide` | `#163f42` | app-theme.css:44, flat.css:6 |
| forest | `--forest` | `#0f4a3a` | app-theme.css:45 |
| harbour | `--harbour` | `#176f69` | app-theme.css:21 |
| lime | `--lime` | `#c8e6a0` | app-theme.css:46 |
| mint | `--mint` / `--sea-glass` | `#a8dccb` | app-theme.css:47, :23 |
| mist | `--mist` | `#e3f0ee` | app-theme.css:24 |
| gold | `--gold-tint` | `#fbf1dd` | app-theme.css:49. "Gold" in this doc always means `--gold-tint`. No stronger gold token exists. `--marker` `#f6d38a` is a highlighter, not part of the palette. |
| paper, sheet, ink, graphite, muted, line, fog | as named | `#f3f7f6`, `#ffffff`, `#1a3034`, `#33494d`, `#55696d`, `#cfdcda`, `#cfdcda` | app-theme.css:13-19, :48 |
| signals | `--ok`, `--warn`, `--orange`, `--bad` | `#2f9e5b`, `#e0a02b`, `#e2702a`, `#c8372d` | app-theme.css:50-53 |
| canvas text inks (not yet tokens) | none | `#1c7a43` (ok text), `#7a5207` (warn text) | flat.css:27-28 |

### 0.2 Frozen files (no task may edit them)
- **Landing page.** `src/components/public/Landing.tsx`, `Tour.tsx`, `landing.module.css` and `tones.module.css`. Since R6a, `Landing` is mounted nowhere: `/` renders `SignIn` (`src/app/page.tsx:6`).
- **Opening page, `/` and `/signin`.** `src/components/public/SignIn.tsx`, `signin.module.css`, `src/components/access/AccessCard.tsx` and `AccessCard.module.css`. The brief marks `/` frozen, and all four files are also in the owner's uncommitted diff. Findings in these files are reported only as open questions (section 7).
- **Global tokens.** `src/styles/tokens.css`, which the landing page and `tests/styles/tokens.test.ts` depend on.
- **Owner's motion layer.** `src/styles/app-theme.css`, which has 131 uncommitted lines in the owner's diff. New tokens go in a new file (section 4.1) so nothing here collides with it.

### 0.3 Theme scope (why the new layer is keyed on `data-surface`)
- `.kv-app` is set in two places: `src/app/(app)/layout.tsx:6`, the signed-in app, and `src/components/public/SignIn.tsx:57`, the frozen opening page.
- A new layer keyed on `.kv-app` would therefore restyle the frozen page. The new layer is keyed on `[data-surface="app"]` instead. T1 adds that attribute to the `(app)` layout div only.
- `/welcome` and `/welcome/[step]` (`src/components/onboarding/*`, `src/components/access/Welcome*`) sit outside `.kv-app`. They render with the old global tokens, where `--fs-13` is a real 13px. Their findings are tagged **O** (outside scope).

### 0.4 Tags on every finding
| Tag | Meaning | How it was decided |
|---|---|---|
| **R** | A real account sees it | A route renders it directly, or it is the `empty` branch of `DemoGate`. A backend account gets `empty` (`src/components/shell/EmptyState.tsx:68-76`). |
| **D** | Demo only | A `DemoGate` child, or a `demoOnly` page (`src/lib/ia.ts:116,134,164,184,190`), or mock data |
| **U** | Unrouted (dead) | No importer. `AssistantView.tsx`: `/assistant` redirects to `/chat`. `ui/AskCard.tsx`: no importer. |
| **O** | Outside the app theme | `/welcome` flow |

Priority for the deadline: **R** first. **D** must still pass the guard, because demo mode ships too. **U** files are deleted, but only with the owner's OK (section 7).

### 0.5 Commands that produced every count
Run from the repo root. `F` excludes the frozen files.

```sh
F='landing.module.css|Landing.tsx|Tour.tsx|tones.module.css|SignIn.tsx|signin.module.css|AccessCard|src/styles/tokens.css'
# gradients (CSS/TSX)                                  -> 19
grep -rnE 'gradient\(' src --include='*.css' --include='*.tsx' --include='*.ts' | grep -vE "$F" | wc -l
# SVG gradients                                        -> 2
grep -rnE '<(linear|radial)Gradient' src public | wc -l
# literal shadows and rings (live, not zeroed)         -> 19
grep -rnE 'box-shadow:\s*[^v;n]|boxShadow' src --include='*.css' --include='*.tsx' | grep -vE "$F|app-theme.css" | grep -v 'box-shadow: var(--shadow' | wc -l
# token shadows (render nothing inside the app: app-theme.css:61-63 sets 0 0 0 transparent) -> 17
grep -rnE 'box-shadow:\s*var\(--shadow' src --include='*.css' | grep -vE "$F" | wc -l
# blur/backdrop -> 1 ; brightness filters -> 2 ; color-mix tints -> 43 ; raw hex/rgb -> 7
grep -rnE 'backdrop-filter|blur\(' src --include='*.css' --include='*.tsx' | grep -vE "$F" | wc -l
grep -rnE 'filter:\s*brightness' src --include='*.css' | grep -vE "$F" | wc -l
grep -rnE 'color-mix\(' src --include='*.css' --include='*.tsx' | grep -vE "$F|tokens.css" | wc -l
grep -rnE '#[0-9a-fA-F]{3,8}\b|rgba?\(' src --include='*.css' --include='*.tsx' | grep -vE "$F|app-theme.css|src/server|href=|#app-" | wc -l
# legacy (landing-palette) tokens the app theme never remaps -> 89
OFF='--(coral|coral-ink|rec-bg|rec-ink|rec-border|white-fixed|black-fixed|signal-fixed|coral-fixed|mist-fixed|line-fixed|line-strong-fixed|graphite-fixed|sunken-fixed|tone-[a-z-]+-fixed|step-pulse-fixed|line-on-ink|line-on-ink-soft|sunken-on-ink|mist-on-ink|sea-on-ink|graphite-on-ink(-[23])?|signal-on-ink)\b'
grep -rnoE "var\($OFF" src --include='*.css' --include='*.tsx' --include='*.ts' | grep -vE "$F|app-theme.css" | wc -l
# AI orb references (CSS class + JSX) -> 15 ; glyph icons (non-arrow symbols) -> 77 ; mono font -> 36
grep -rnE '\.orb\b|\borb\b' src --include='*.css' --include='*.tsx' | grep -vE "$F" | grep -v 'AskStrip.tsx:11' | wc -l
grep -rnP '[\x{2190}-\x{2BFF}\x{2700}-\x{27BF}\x{1F000}-\x{1FAFF}]' src/components src/app src/data --include='*.tsx' --include='*.ts' | grep -vE "$F" | grep -vP '^[^:]+:\d+:.*(→|⌘)' | wc -l
grep -rnE 'font-mono' src --include='*.css' --include='*.tsx' | grep -vE "$F|tokens.css" | wc -l
# font-size tokens and literals in use, weights, line-heights: section 3.1
```

## 1. Inventory: gradients, shadows, blur, tints, glass, off-palette colour

Replacement column: the exact flat value. Token names marked "new" come from section 4.

### 1.1 Gradients (19 CSS/TSX + 2 SVG)
| # | File:line | Tag | What | Replacement |
|---|---|---|---|---|
| 1 | `src/components/ui/ui.module.css:3` | R | Skeleton shimmer `linear-gradient` with an infinite 2s animation, seen on every real page load (`PageSkeleton`, `EmptyState.tsx:71`) | `.shimmer { background: var(--sunken); }`. Delete the `animation` and `background-size` (L4-5) and `@keyframes shimmer` (L7). R7.4 allows no module keyframes; loading is announced by `aria-busy` |
| 2 | `public/brand/knowvia-mark.svg:5,9` (+ `opacity` layers L15-18, L23) | R (rail `AppSidebar.tsx:25`, gate `ViewportGate.tsx:9`, wizard `AddCoverView.tsx:527`) | Brand mark with tide and gold gradients and four translucent rings | New `public/brand/knowvia-mark-flat.svg`. Rect fill `#163F42`; rings and wedge removed; K strokes `#F3F7F6`; gold stroke and diamond `#E0A02B`; centre dot `#163F42`. `BrandMark` gets `flat?: boolean`, and the app call sites pass `flat`. The landing keeps the old file. **Needs owner OK (brand).** |
| 3 | `src/components/agent/agent.module.css:1` | R (VoiceCoach dock) | `.orb` radial-gradient plus a ring shadow | Section 2, row O1 |
| 4 | `src/components/ui/tiles.module.css:61` | U | `.orb` radial | Section 2, row O8 |
| 5 | `src/components/help/Desk.module.css:23` | D | `.orb` radial | Section 2, row O4 |
| 6 | `src/components/cover/ReviewView.module.css:40` | D | `.orb` radial | Section 2, row O5 |
| 7 | `src/components/cover/PolicyReader.module.css:20` | D | `.orb` radial | Section 2, row O6 |
| 8 | `src/components/cover/AskStrip.module.css:4` | D (`cover/slots.tsx:22`) | `.orb` radial plus a ring shadow | Section 2, row O3 |
| 9 | `src/components/onboarding/onboarding.module.css:48` | O | `.orb` radial | Section 2, row O7 |
| 10 | `src/components/onboarding/onboarding.module.css:34` | O | `.sweep` marker gradient with an infinite animation | `background: var(--marker)` at a fixed 4px height, no animation |
| 11 | `src/components/cover/PolicyReader.module.css:13,15` | D | Highlighter `linear-gradient(transparent 55%, color-mix(marker 35%))` | `background: none; box-shadow: none; text-decoration: underline 3px var(--marker); text-underline-offset: 4px` |
| 12 | `src/components/cover/PolicyReader.module.css:14,36` | D | Highlighter on `--marker` | `background: var(--marker)` flat, with `border-radius: 4px` |
| 13 | `src/components/cover/PolicyReader.module.css:16,37` | D | Highlighter on `--coral-fixed` | `background: var(--bad-tint)` (new) |
| 14 | `src/components/help/Emergency.module.css:39` | D | Map grid from two `linear-gradient`s | `background: var(--mist)` with no grid. The grid reads as a fake map; the real map is a `Find on Google Maps` link (`soon.module.css` R view already does this) |
| 15 | `src/components/money/MoneyDesk.tsx:96` | D | `conic-gradient` donut | Three stacked `Bar` primitives (`src/components/ui/Bar.tsx`) with `kind` ok (38%), warn (12%) and orange (50%), each with its text label |
| 16 | `src/components/cover/HomeView.tsx:17` | D | `conic-gradient` health ring | `<Ring value={d.healthScore} label=… kind=…/>` (`src/components/ui/Ring.tsx`) |
| 17 | `src/components/cover/ReviewView.tsx:52` | D | `conic-gradient` progress ring | `<Ring value={sum.pct} …/>` |

### 1.2 Shadows and rings
The 17 token shadows (`box-shadow: var(--shadow-*)`) render nothing inside the app, because `app-theme.css:61-63` sets them to `0 0 0 transparent`. They are dead code, not visible violations. Delete each one in the task that owns its file. Their lines: `globals.css:32,33`, `family.module.css:99`, `AskPanel.module.css:1`, `agent.module.css:28,54`, `ThemeToggle.module.css:9`, `wallet.module.css:1,20,51`, `palette.module.css:2`, `Settings.module.css:16`, `Emergency.module.css:14`, `Shortcuts.module.css:10`, `HomeView.module.css:56`, `Compare.module.css:5`, `PolicyList.module.css:4`.

The 19 literal shadows are live, because they bypass the token. Each needs a fix:

| File:line | Tag | Now | Replacement |
|---|---|---|---|
| `src/components/agent/agent.module.css:1` | R | ring `0 0 0 5px color-mix(sea-glass 22%)` | removed with the orb (O1) |
| `src/components/agent/agent.module.css:2` | R | `.orbLive` double halo | `.orbLive { background: var(--harbour); color: var(--on-harbour); }` (a flat state change) |
| `src/components/agent/agent.module.css:5` | R | `button.dock` drop shadow | `box-shadow: none; border: var(--bw) solid var(--line);` |
| `src/components/agent/AskPanel.module.css:27` | R | `.mic` drop shadow | `box-shadow: none;` |
| `src/components/tools/tools.module.css:18` | R | `.segOn` shadow | `box-shadow: none; background: var(--tide); color: var(--on-harbour);` (matches `kv.module.css:57` Segmented) |
| `src/components/profile/Profile.module.css:20` | R | `inset 2px 0 0 var(--ink)` nav marker | `box-shadow: none; border-left: 3px solid var(--harbour);` (the rule sets no padding of its own, so none is changed) |
| `src/components/money/money.module.css:69` | R | `.live` halo | `box-shadow: none;` (a 8px dot in `--ok`) |
| `src/components/covers/covers.module.css:55` | R | `@keyframes step-pulse` box-shadow ring | delete the keyframes; `.step[data-step="active"] .stepDot { outline: 2px solid var(--harbour); outline-offset: 2px; }` |
| `src/components/help/Desk.module.css:11,59` | D | case ring and live pulse | `outline: 2px solid var(--harbour)`; delete the pulse |
| `src/components/help/Emergency.module.css:33,40,51` | D | dot halos and selection ring | none, and `outline: 2px solid var(--harbour)` for `.grpOn` |
| `src/components/help/Shortcuts.module.css:5` | D | `.modeOn` ring | `outline: 2px solid var(--harbour); outline-offset: -2px` |
| `src/components/cover/PolicyReader.module.css:9,17,31` | D | paper drop shadow, mark ring, inset bar | `border: var(--bw) solid var(--line)`; none; `border-left: 3px solid var(--harbour)` |
| `src/components/cover/Compare.module.css:32` | D | selected plan glow | none (the 2px harbour border already marks it) |
| `src/components/cover/AskStrip.module.css:4` | D | orb ring | removed with the orb (O3) |

### 1.3 Blur, filters, glass
| File:line | Tag | Now | Replacement |
|---|---|---|---|
| `src/components/family/family.module.css:98` | R (member sheet) | `.scrim` `backdrop-filter: blur(6px)` on `color-mix(ink 50%)` | `background: var(--paper); backdrop-filter: none;` (a solid overlay, as canvas `flat.css:21` `.over { background: var(--bg) }`) |
| `src/styles/buttons.css:26,30` | R | `.k-btn--primary:hover` and `--danger:hover` `filter: brightness()` | Inside the app the owner's layer already overrides primary (`app-theme.css`, uncommitted: `.kv-app .k-btn--primary:not(:disabled):hover { filter: none }`). For danger, add a scoped rule in the new token file: `[data-surface="app"] .k-btn--danger:hover { filter: none; background: var(--bad-ink); border-color: var(--bad-ink); }` |
| Glass | none found | Grep for `backdrop`, `glass` and translucent sheets found only the scrim above and the canvas prototype `design/canvas-v6/glass.css`, which is not shipped | none |

### 1.4 Opacity tints (`color-mix … transparent`, translucent `rgba`)
Rule: a flat app uses solid colours. Each tint becomes a named solid token from section 4. Tints used only on demo surfaces (D) follow the same mapping.

| # | File:line | Tag | Now | Replacement |
|---|---|---|---|---|
| S1 | `family.module.css:98`, `wallet.module.css:19`, `palette.module.css:1`, `agent.module.css:53` | R/D | modal scrim `color-mix(ink-fixed 40-50%, transparent)` | `var(--paper)` solid, the canvas overlay (`flat.css:21`). The modal sheet keeps its `--line` border, so it stays separate from the page. |
| S2 | `src/components/shell/AppSidebar.module.css:11,17` | R | rail hover `rgba(255,255,255,0.1)` (the canvas has the same tint, `flat.css:19`) | `var(--tide-hover)` (new solid `#2d5255`: the same colour, precomputed). The owner's diff already deletes these lines and adds `color-mix(on-harbour 12%)` in `app-theme.css`; see 6.3 |
| S3 | `src/components/shell/AppSidebar.module.css:15` | R | `.emergency { color: #ffb4a6 }` raw hex | `var(--sos-on-tide)` (new `#ffb4a6`, 6.76:1 on tide) |
| S4 | `src/components/ui/kv.module.css:35-38` | R | Signal pill `color-mix(kind 20%, sheet)` | `var(--ok-tint)`, `var(--warn-tint)`, `var(--orange-tint)`, `var(--bad-tint)` (new solids: the same colours precomputed) |
| S5 | `src/components/ui/tiles.module.css:23,37` | U/D | `color-mix(currentColor 12-15%)` | `var(--mist)` |
| S6 | `src/components/family/family.module.css:39` | R | `color-mix(ochre …)` | `var(--warn-tint)` |
| S7 | `src/components/tools/tools.module.css:75`, `covers/covers.module.css:62` | R | `color-mix(paper-fixed …)` on dark | `var(--tide-hover)` |
| S8 | `src/components/cover/HomeView.module.css:16,25,28,34,38,114`, `Compare.module.css:21,24,27`, `Compare.tsx:98` | D | `color-mix(paper-fixed …)` on dark cards | text: `var(--fog)`; rules: `var(--tide-line)` (new `#2d5255`) |
| S9 | non-disabled `opacity:` on content (`tiles.module.css:22,24,43`, `tools.module.css:33`, `family.module.css:47,71`, `covers.module.css:70`, `AskPanel.module.css:8,31,33,34`, `agent.module.css:9,12,64,70`, `money.module.css:95`, `wallet.module.css:5,6`, `Desk.module.css:6`, `HomeView.module.css:37`, `StressTest.module.css:13,36`, `onboarding.module.css:29,73,76`) | R/D | faded text or shapes | Faded text becomes `color: var(--muted)` (5.79:1 on sheet). Faded shapes become `var(--fog)`. Opacity used inside a transition or animation stays as motion. |

### 1.5 Off-palette colour
**Raw literals (7).**
- `AppSidebar.module.css:11,15,17` (R): handled in S2 and S3.
- `src/app/global-error.tsx:14,17,18` (outside `.kv-app`): the old warm palette, as hex. **Leave it.** `tests/app/global-error-colours.test.ts` pins these values to `tokens.css`. It is the root crash page, outside the app theme. The guard allow-lists it.
- `src/components/covers/holding-label.tsx:4`: a false positive (`#108` is an issue number in a comment).

**Legacy landing tokens the app theme never remaps (89 uses).** The app theme overrides only the tokens in `app-theme.css:13-53`. Every other token still resolves to the warm landing palette from `tokens.css`: coral, violet `--rec-*`, sand, lilac and the dark-card inks.

| Legacy token | Uses | Files (tag) | Maps to (app value) |
|---|---|---|---|
| `--white-fixed` | 13 | agent R, logos R, family R, HomeView D, StressTest D, Emergency D, onboarding O, wallet D, PassCard D | `--sheet` |
| `--rec-bg` / `--rec-ink` / `--rec-border` | 7 / 11 / 2 | type/type.module.css:9-10 R, tools/tools.module.css:45,48 R, Compare D, ReviewView D, Assistant U, Emergency D, wallet D, mock | `--mist` / `--tide` / `--line` |
| `--coral` | 8 | family.module.css:81 R, PeopleChips D, PolicyReader D, ReviewView D, Desk D, mock | `--bad-tint` |
| `--coral-ink` | 4 | Profile.module.css:30 R, PolicyReader D, Emergency D | `--bad-ink` |
| `--coral-fixed` | 3 | PolicyReader D, Emergency D | `--bad-tint` |
| `--signal-fixed` | 4 | StressTest D, Emergency D, AssistantView U, PassCard D | `--orange` |
| `--mist-on-ink` / `--sea-on-ink` | 8 / 3 | agent R, money R, tools R, tiles U, HomeView D, AskStrip D, ReviewView D, StressTest D | `--mint` |
| `--line-on-ink` / `--line-on-ink-soft` | 4 / 3 | tools R, money R, onboarding O, wallet D | `--tide-line` (new `#2d5255`) |
| `--graphite-on-ink`, `-2`, `-3` | 2 / 1 / 1 | money R, tools R, onboarding O, wallet D | `--fog` (8.17:1 on tide) |
| `--sunken-on-ink` | 2 | money R, onboarding O | `--tide-hover` |
| `--signal-on-ink` | 1 | Assistant U | `--sos-on-tide` |
| `--line-fixed`, `--line-strong-fixed` | 3 / 1 | HomeView D, Emergency D | `--line` |
| `--graphite-fixed`, `--sunken-fixed`, `--mist-fixed` | 2 / 1 / 1 | Emergency D, wallet D, PolicyReader D | `--graphite`, `--sunken`, `--mist` |
| `--tone-warm-fixed`, `--tone-sand-fixed` | 1 / 1 | money R, PolicyReader D | `--gold-tint` |
| `--tone-coral-soft-fixed`, `--tone-lilac-fixed` | 1 / 1 | PolicyReader D | `--bad-tint`, `--mist` |

**Semantic loss.** Inside the app, `--g-money`, `--g-family`, `--g-help` and `--g-cover` all equal tide (`app-theme.css:30-37`). Modules that used `--g-money` as a "check this" amber now show tide.
- `src/components/chat/chat.module.css:20,27,28,30` (R) all lose their warning colour.
- Replace the backgrounds `--g-money-bg` with `--warn-tint`.
- Replace the inks `--g-money` with `--warn-ink`.
- Replace the border `--ochre` with `--warn`.
- `real.module.css:7` (`.cellOpen`, R) also becomes `--warn-ink`.

The same family of tokens also feeds the button accents in `buttons.css:4-7`, but there tide is the intended result.

## 2. AI-cliché icons

**Fact: no UI icon library is installed.** `package.json` has only `simple-icons`, which holds brand marks such as Google and WhatsApp, not UI glyphs. Icons today come in three forms:
- hand-drawn inline SVG (`agent/VoiceIcons.tsx:2-6`, `ui/Button.tsx:32-33`, `ui/InlineStatus.tsx:9-10`)
- Unicode glyphs
- the gradient "orb"

The rule "no new dependencies" (`docs/build/spec/R7.md` R7.6, `AGENTS.md`) applies. So the replacement is one inline set, `src/components/ui/Icon.tsx` (task T1), drawn like `VoiceIcons.tsx`:
- 24×24 `viewBox`
- `fill="none"`, `stroke="currentColor"`, `strokeWidth={2}`
- `strokeLinecap="round"`, `strokeLinejoin="round"`
- `aria-hidden`, and a `size` prop (default 20)

The paths are pinned here, so the builder draws nothing new. `check` is the canvas tick (`design/canvas-v6/core.js:7`). The other twelve are **draft** paths that have not been rendered: T1 adds a vitest snapshot, and the owner checks them in `/dev/ui` (open question 8).

| Icon name | SVG children (exact) |
|---|---|
| `check` | `<path d="M5 12.5l4.5 4.5L19 7.5"/>` |
| `plus` | `<path d="M12 5v14M5 12h14"/>` |
| `minus` | `<path d="M5 12h14"/>` |
| `arrow-right` | `<path d="M5 12h14M13 6l6 6-6 6"/>` |
| `arrow-up-right` | `<path d="M7 17L17 7M9 7h8v8"/>` |
| `search` | `<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>` |
| `upload` | `<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>` |
| `pen` | `<path d="M4 20h4L19 9l-4-4L4 16z"/>` |
| `chat` | `<path d="M4 5h16v11H9l-5 4z"/>` |
| `hospital` | `<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>` |
| `bed` | `<path d="M3 7v11M3 14h18v4M11 14v-4h7a3 3 0 0 1 3 3v1"/><circle cx="7" cy="11.5" r="1.5"/>` |
| `target` | `<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>` |
| `star` (ratings only) | `<path d="M12 4l2.4 5 5.6.6-4.2 3.8 1.2 5.6L12 16.3 7 19l1.2-5.6L4 9.6l5.6-.6z"/>` |

### 2.1 The AI orb: the main cliché (15 references)
The "orb" is a glowing radial-gradient sphere with a halo: the stock "AI assistant" signifier. It is replaced everywhere by one flat **Ask mark**:
- a 40px circle in `--mist`, with `<Icon name="chat" size={20}/>` in `--harbour`
- no gradient, no halo
- in a live or listening state: background `--harbour`, icon `--on-harbour`

Its styles live in a new `src/components/ui/AskMark.module.css`, not in `kv.module.css` (that file is in the owner's diff), with an exported `AskMark` component in `src/components/ui/AskMark.tsx`. Each call site swaps `<span className={….orb}/>` for `<AskMark/>` and deletes its `.orb` rule.

| # | Definition (CSS) | Rendered at (TSX) | Tag |
|---|---|---|---|
| O1 | `src/components/agent/agent.module.css:1-2` (`.orb`, `.orbLive`) | `agent/VoiceCoach.tsx` (dock) | R |
| O2 | n/a | `src/components/agent/AskStrip.tsx:29` (and its comment at L11) | D (exported; only `cover/slots` style is live) |
| O3 | `src/components/cover/AskStrip.module.css:4` | `src/components/cover/slots.tsx:22` | D |
| O4 | `src/components/help/Desk.module.css:23` | `src/components/help/DeskView.tsx:90` | D |
| O5 | `src/components/cover/ReviewView.module.css:40` | `src/components/cover/ReviewView.tsx:134` | D |
| O6 | `src/components/cover/PolicyReader.module.css:20` | `src/components/cover/PolicyReader.tsx:100` | D |
| O7 | `src/components/onboarding/onboarding.module.css:48` | `src/components/onboarding/Flow.tsx:221` | O |
| O8 | `src/components/ui/tiles.module.css:61` | `src/components/ui/AskCard.tsx:8` | U |
| frozen | `landing.module.css` | `src/components/public/Tour.tsx:44` | landing, untouched |

### 2.2 AI names and emoji
| File:line | Tag | Now | Replacement |
|---|---|---|---|
| `src/components/help/AssistantView.tsx:69` | U | `⚡` emoji used as a "fast answer" icon | Delete the file along with `Assistant.module.css` (unrouted; `/assistant` redirects to `/chat`, `src/app/(app)/assistant/page.tsx`). If the owner keeps the file: `<Icon name="chat"/>`. |
| Names `sparkle`, `stars`, `wand`, `magic`, `bot`, `robot`, `brain`, `zap` | none found | none in `src/` (grep in 0.5, including `src/data`, `src/agent` and `src/lib`) | The guard keeps them out |

### 2.3 Unicode glyph icons: not AI, but not flat either
Font glyphs render differently on each OS and break the one icon style. **R** rows first.

| File:line | Tag | Glyph | Replacement |
|---|---|---|---|
| `src/components/agent/AskPanel.tsx:85` | R | `✓` step tick | `<Icon name="check" size={16}/>` |
| `src/components/tools/ToolsPage.tsx:182` | R | `✓` share tick | `<Icon name="check" size={16}/>` |
| `src/components/tools/ToolsPage.tsx:163` | D (Advisors; `features.advisorBooking` is false for backend, `src/adapters/features.ts:16`) | `★` rating | `<Icon name="star" size={16}/>` |
| `src/components/cover-real/RealHome.module.css:32` + TSX arrow text | R | `→` as a 26px text arrow in the card foot | `<Icon name="arrow-right" size={24}/>`, colour `--harbour` |
| `src/components/cover/StressTest.tsx:18,19,20,169` | D | `↗ ✚ ▣ −` | `arrow-up-right`, `hospital`, `bed`, `minus` |
| `src/components/help/DeskView.tsx:77,111` | D | `✍`, `✓` | `pen`, `check` |
| `src/components/help/EmergencyView.tsx:127,183,220` | D | `●`, `✓` | `<Signal kind="bad">Emergency</Signal>` (dot primitive), `check` |
| `src/components/help/ShortcutsView.tsx:62` | D | `⌕` | `search` |
| `src/components/wallet/CardsPage.tsx:71`, `WalletSheet.tsx:62` | D | `✓` | `check` |
| `src/components/cover/ReviewView.tsx:76,120` | D | `✓` | `check` |
| `src/components/onboarding/Flow.tsx:42,130,167,253` | O | `✓ ⇪ ◎ ✓` | `check`, `upload`, `target`, `check` |
| `src/components/theme/ThemeToggle.tsx:12` | outside the app (`/status`, landing) | `◐` | not in scope (the app is light only) |
| `src/data/mock/{demo-only,family,help-pages,home}.ts` (about 45 glyphs: `↗ ↻ ⇆ ▣ ▤ ◎ ◉ ◫ ◷ ⚿ ✉ ✂ ✎ ≡ ◐ ◔ ✚ −`) | D | `icon:` strings in mock rows | Change the field type to `IconName` and map each glyph: `↗`→`arrow-up-right`, `▣`→`bed`, `▤ ◫`→`hospital`, `◎ ◉`→`target`, `✉`→`chat`, `✎ ✂`→`pen`, `− ≡`→`minus`, `⇆ ↻ ◷ ⚿ ◐ ◔`→`target`. The consumers render `<Icon name={row.icon}/>`. |

Logos: insurer tiles are the first letter on a tide square (`RealHome.tsx:25`, `RealPolicies.tsx:44`, `parts.tsx:190`). The owner rule asks for real logos, but no insurer logo files exist (`public/logos/README.md` only). Open question 3.

## 3. Type

### 3.1 What is in use now (app scope)
Scope filter. Every number below is the output of these commands, run verbatim from the repo root. The filter drops the frozen files, `tokens.css`, `app-theme.css`, everything outside the app theme (`/welcome`, onboarding, legal pages, the root error page) and API/dev routes.

```sh
S='landing.module.css|Landing.tsx|Tour.tsx|tones.module.css|SignIn.tsx|signin.module.css|AccessCard|src/styles/tokens.css|src/styles/app-theme.css|onboarding/|access/[Ww]elcome|global-error|legal|src/app/api|src/app/dev|src/app/welcome'
# A. size tokens in use
grep -rnoE 'var\(--fs-[a-z0-9-]+\)' src --include='*.css' --include='*.tsx' --include='*.ts' | grep -vE "$S" | grep -oE -- '--fs-[a-z0-9-]+' | sort | uniq -c | sort -k2 -V
# B. raw px sizes in CSS
grep -rnoE 'font-size:\s*[0-9.]+px|font:\s*[0-9]{3}\s+[0-9.]+px' src --include='*.css' | grep -vE "$S" | grep -oE '[0-9.]+px$' | sort -n | uniq -c
# C. inline sizes in TSX
grep -rnoE 'fontSize:\s*("[^"]+"|[0-9]+)' src --include='*.tsx' | grep -vE "$S" | wc -l
# D. weights
grep -rnoE 'font-weight:\s*[0-9]+|font:\s*[0-9]{3}|fontWeight:\s*[0-9]+' src --include='*.css' --include='*.tsx' | grep -vE "$S" | grep -oE '[0-9]{3}$' | sort | uniq -c
# E. line-heights
grep -rnoE 'line-height:\s*[0-9.]+|font:\s*[0-9]{3}\s+[^/;]+/[0-9.]+' src --include='*.css' | grep -vE "$S" | grep -oE '[0-9.]+$' | sort -n | uniq -c
# F. families
grep -rnoE 'var\(--font-(serif|sans|mono)\)' src --include='*.css' --include='*.tsx' | grep -vE "$S" | grep -oE 'font-(serif|sans|mono)' | sort | uniq -c
# G. 16px declarations whose own line sets weight under 600 (declarations, then files)
grep -rnE 'font:\s*(400|500)\s+(var\(--fs-1[1-5]\)|1[0-6]px)|font-size:\s*(var\(--fs-1[1-5]\)|1[0-6]px)' src --include='*.css' | grep -vE "$S" | grep -vE 'font-weight:\s*(600|700)' | wc -l
grep -rnE 'font:\s*(400|500)\s+(var\(--fs-1[1-5]\)|1[0-6]px)|font-size:\s*(var\(--fs-1[1-5]\)|1[0-6]px)' src --include='*.css' | grep -vE "$S" | grep -vE 'font-weight:\s*(600|700)' | cut -d: -f1 | sort -u | wc -l
```

Results (2026-12-01, `1054a5a`):
- **A.** `--fs-11` ×2, `-12` ×8, `-13` ×180, `-14` ×142, `-15` ×58, `-16` ×18, `-17` ×14, `-18` ×4, `-20` ×13, `-22` ×11, `-24` ×5, `-26` ×6, `-28` ×7, `-30` ×3, `-32` ×5, `-34` ×6, `-44` ×2, plus fluid `page-title`, `score` and `stat` ×1 each. That is 487 token uses.
- **B.** 16px ×15, 17px ×1, 18px ×57, 19px ×1, 20px ×1, 22px ×6, 24px ×3, 26px ×4, 28px ×4, 30px ×2, 32px ×2, 36px ×3, 40px ×1, 44px ×5, 56px ×2, 64px ×1. That is 108 raw uses.
- **C.** 9 inline TSX sizes.
- **Rendered steps inside `.kv-app`: 20.** Inside the app, `--fs-11..15` render at 16px and `--fs-16..17` at 18px (`app-theme.css:54-60`). The steps are 16, 17, 18, 19, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 56 and 64, plus three fluid clamps (30-52, 48-68, 26-36).
  - 17px: `PageHeader.module.css:3`
  - 19px: `AppSidebar.module.css:10`
  - 36 / 40 / 56 / 64px: `RealHome.module.css:8,13,14,67`, `policies.module.css:72`, `tools.module.css:56`, `wizard.module.css:101`
- **D.** 400 ×3 (`globals.css:11`, `type/type.module.css:1,6`), 500 ×336, 600 ×188, 700 ×13.
- **E.** 14 distinct line-heights: 1, 1.04, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35, 1.4, 1.45, 1.5, 1.55 and 1.75.
- **F.** Three families. Sans ×322, serif ×63 and mono ×33 (Geist Mono, which `build-spec.md:31` limits to clause references).
  - Card numbers mix families: RealHome `.amount` sans 700 (`RealHome.module.css:28`), `.big` serif 600 (`:13`), `policies .rowValue` serif 500 (`policies.module.css:17`), `.headValue` sans 700 (`:46`), stress-test `.you` sans 600 (`tools.module.css:56`).
- **G.** **298 declarations in 42 files set 16px at weight 500 on the same line.** This is a lower bound: a weight set on another line is not seen.

### 3.2 The one scale

**Steps:** 16 · 18 · 20 · 24 · 32 · 44 · 56 (7 steps, from 20 rendered steps today, 3.1). Each token is a whole `font` shorthand, used as `font: var(--type-…)`. The prefix is `--type-`, because `--t-*` is already the motion namespace (`app-theme.css:64-68`).

| Token | Role | Size / line-height | Weight | Family | Where |
|---|---|---|---|---|---|
| `--type-display` | the one hero heading on hub screens | 44px / 1.1 | 500 | serif (Newsreader) | Home sentence, policy name `h1`, wizard step `h1` |
| `--type-h1` | screen title (`PageTitle`) | 32px / 1.15 | 500 | serif | every other screen title |
| `--type-h2` | panel and card titles, compare plan names | 24px / 1.25 | 600 | sans (Source Sans 3) | |
| `--type-h3` | sub-section heads, list names | 20px / 1.3 | 600 | sans | |
| `--type-body` | running text | 18px / 1.5 | 500 | sans | |
| `--type-body-strong` | emphasised body: row labels, names, counts | 18px / 1.5 | 600 | sans | |
| `--type-label` | the floor: captions, field labels, sources, chips, kbd | 16px / 1.4 | 600 | sans | |
| `--type-button` | every button and button-link | 18px / 1.2 | 600 | sans | |
| `--type-num` | card amounts and headline values | 32px / 1.1 | 700 | sans, plus `font-variant-numeric: tabular-nums lining-nums` | canvas `.pcard .v` (flat.css:52) |
| `--type-num-hero` | one hero figure per screen | 56px / 1 | 600 | serif, plus tabular-nums | canvas `.big0` (flat.css:47) and home "4 in 100" |

**Short laptops step down by exactly one scale step.** Only the four large tokens change; body and label never do. This is meant to replace the per-module media queries. It is **unverified**, because no browser run was made. The tiers also enlarge a few sizes that modules shrink today (`policies.module.css:79` goes from 28 to 32 under 720px tall). The main thread runs the owner's real harness after T4 and T5 (6.1). Chat, Family, Money, Profile and Settings have no fit harness; open question 9.

```css
@media (max-height: 860px) { html:has([data-surface="app"]), [data-surface="app"] {
  --type-display: 500 32px/1.1 var(--font-serif);
  --type-h1: 500 24px/1.2 var(--font-serif);
  --type-num: 700 24px/1.15 var(--font-sans);
  --type-num-hero: 600 44px/1 var(--font-serif); } }
@media (max-height: 720px) { html:has([data-surface="app"]), [data-surface="app"] {
  --type-num-hero: 600 32px/1 var(--font-serif); } }
```
After migration, delete the module-level size overrides at `RealHome.module.css:56-59,67-68`, `policies.module.css:72,79` and `tools.module.css:88`. Keep the padding and gap overrides.

**Weights allowed:** 500 and 600. 700 is allowed only in `--type-num`, the Signal pill (`kv.module.css:34`, pinned by R1.4) and the rail "Add a policy" (`AppSidebar.module.css:6`, canvas). The other 700s (`RealHome.module.css:24,28,32`, `policies.module.css:9,46`, `wizard.module.css:55,65`, `tools/tools.module.css:70`, `ViewportGate.module.css:2`, `Emergency.module.css:27`) take their token's weight.

**Mono:** inside the app, `--font-mono: var(--font-sans)`. The 36 mono uses become sans with tabular figures, so no module edit is needed for the family.

**Line-heights:** only those inside the tokens. Any `line-height:` left in a module after migration is deleted, unless it is `1` on an icon or badge box.

### 3.3 Mapping rule (deterministic, used for the table below)
- **16px and under** (`--fs-11..15`, raw 10-16px) maps to `label`.
  - Exception: running text at weight under 600 with line-height 1.4 or more maps to `body`.
- **17-19px** maps to `button` on control selectors (`button`, `.btn`, `.cta`, `.outline`, `.link*`, `.seg*`, `.tab*`, `.add`, `.search`, `.prov`).
  - Otherwise it maps to `body-strong` when the weight is 600 or more, and to `body` below that.
- **20-22px** maps to `h3`.
- **24-28px** maps to `num` for values (the selector names an amount, value, big, stat or count, or has tabular figures). Otherwise it maps to `h2`.
- **30-40px** maps to `num` for values and to `h1` for headings.
- **44px** maps to `display`.
- **Above 44px and all fluid clamps** map to `num-hero`, except headings, which map to `display`. `--fs-fluid-page-title` maps to `h1`.

**Hand-checked corrections.** The script reads the selector from the same line, so multi-line rules were checked by hand:
- `ui/kv.module.css:11` (`.button`) → `button`
- `kv.module.css:91` (ring text) → `label`
- `RealHome.module.css:24` and `policies.module.css:9` (insurer initial badges) → `h3`, not `h2`
- `RealHome.module.css:32` (`.arrow`) is removed by the `arrow-right` icon
- `RealHome.module.css:36` (`.step`, a serif next-step sentence) → `h2`, sans per the scale. Canvas shows it in serif; open question 4.
- `tools/tools.module.css:20` (calculator result) → `num-hero`
- `wizard.module.css:56,65` → `h2` and `num` as listed
- `covers/wizard.module.css:101` (36px under the short media query) is deleted by the compact tier

### 3.4 Mapping per file (generated; R/D/U/O tags as in 0.4)
Every line listed is changed to `font: var(--type-<token>)`. Any separate `font-weight`, `font-family` or `line-height` on that rule is deleted. Numeric tokens add `font-variant-numeric: tabular-nums lining-nums;`.

| File | Tag | Old value -> token: lines |
|---|---|---|
| `src/components/access/welcome.module.css` | O | --fs-17 -> `body-strong` L4 |
| `src/components/agent/AskBar.module.css` | R | 18px -> `body` L4 |
| `src/components/agent/AskChat.module.css` | R | --fs-14 -> `body` L2,7; --fs-14 -> `label` L5; --fs-12 -> `body` L11; --fs-15 -> `label` L18 |
| `src/components/agent/AskPanel.module.css` | R | --fs-14 -> `label` L1,20,42; --fs-16 -> `body-strong` L4; --fs-13 -> `label` L5,15,18,21,41,69; --fs-22 -> `h3` L16; --fs-15 -> `label` L17 |
| `src/components/agent/agent.module.css` | R | --fs-11 -> `label` L3,70; --fs-15 -> `label` L10,58; --fs-14 -> `body` L29; --fs-16 -> `body-strong` L40; --fs-13 -> `label` L41,45,48; --fs-14 -> `label` L49,59; --fs-20 -> `h3` L56 |
| `src/components/brand/BrandMark.module.css` | R | --fs-22 -> `h3` L3 |
| `src/components/chat/chat.module.css` | R | --fs-14 -> `body` L2,4,29,37; --fs-14 -> `label` L3,6; --fs-15 -> `label` L7; --fs-15 -> `body` L12,44,45; --fs-12 -> `label` L16,31; --fs-13 -> `label` L24; --fs-20 -> `h3` L36; --fs-16 -> `body` L42 |
| `src/components/cover-real/MemoryDocument.tsx` | R | 16 (inline) -> `body` L96,99; 16 (inline) -> `label` L97 |
| `src/components/cover-real/RealHome.module.css` | R | 56px -> `display` L8; 56px -> `num-hero` L13; 40px -> `num` L14; 22px -> `h3` L15; 18px -> `body-strong` L16,26,31,34; 18px -> `button` L43; 24px (badge initial) -> `h3` L24; 18px -> `body` L27,35; 30px -> `num` L28; L32 `.arrow` rule deleted (icon); 28px -> `h2` L36; **deleted** (compact tier, 3.2): L56,57,58,59,67,68 |
| `src/components/cover-real/policies.module.css` | R | 18px -> `body-strong` L4,16,18,21,47,61,62; 18px -> `button` L26; 24px (badge initial) -> `h3` L9; 20px -> `h3` L12; 16px -> `label` L13,63,64; 22px serif value -> `body-strong` + `font-variant-numeric: tabular-nums` L17; 44px -> `display` L42; 18px -> `body` L45,60,66,67; 26px -> `num` L46; **deleted** (compact tier): L72,79 |
| `src/components/cover-real/real.module.css` | R | --fs-14 -> `label` L4,8; --fs-13 -> `label` L5; --fs-15 -> `label` L6,9,12; --fs-34 -> `num` L11 |
| `src/components/cover-real/tools.module.css` | R | 18px -> `body` L4,22,38,41,42,58,63,67,79; 18px -> `button` L9; 18px -> `body-strong` L28,51,55,74,76; 18px text link -> `label` L45; 30px -> `num` L24; 28px -> `h2` L37,75; 22px -> `h3` L54; 64px -> `num-hero` L56; **deleted** (compact tier): L88 |
| `src/components/cover/AskStrip.module.css` | D | --fs-16 -> `body-strong` L2; --fs-13 -> `label` L6 |
| `src/components/cover/Compare.module.css` | D | --fs-14 -> `label` L4,10,54; --fs-15 -> `label` L8; --fs-13 -> `label` L11,12,18,36,42,46,60,65; --fs-26 -> `num` L26; --fs-22 -> `h3` L27; --fs-16 -> `body-strong` L39; --fs-32 -> `num` L40; --fs-20 -> `h3` L68 |
| `src/components/cover/HomeView.module.css` | D | --fs-13 -> `body` L2; --fs-14 -> `label` L3,4,32,71,95; --fs-26 -> `h2` L5,112; --fs-22 -> `h3` L6; --fs-26 -> `num` L7; --fs-13 -> `label` L8,9,20,23,25,37,48,52,59,61,75,78,81,85,91,96,105,113,114,117; --fs-44 -> `display` L19; --fs-17 -> `body-strong` L22; --fs-34 -> `num` L36; --fs-15 -> `label` L47,62,74,101,116; --fs-24 -> `h2` L60; --fs-16 -> `body` L109 |
| `src/components/cover/InsurerTile.tsx` | R (ToolsPage) + D | inline `fontSize: Math.max(13, …)` L6 -> `Math.max(16, Math.round(size * 0.3))` with `fontWeight: 600`; owned by T7 |
| `src/components/cover/PeopleChips.module.css` | D | --fs-13 -> `label` L3,10 |
| `src/components/cover/PolicyList.module.css` | D | --fs-15 -> `label` L1; --fs-13 -> `label` L6,10; --fs-22 -> `h3` L7; --fs-14 -> `label` L8,11 |
| `src/components/cover/PolicyReader.module.css` | D | --fs-15 -> `label` L1,26; --fs-14 -> `label` L3,19,30,33; --fs-13 -> `label` L7,11,25,34,39; --fs-17 -> `body` L9; --fs-20 -> `h3` L12; --fs-22 -> `h3` L23,35; --fs-14 -> `body` L42 |
| `src/components/cover/ReviewView.module.css` | D | --fs-34 -> `h1` L6; --fs-13 -> `label` L7,26,28,30,32; --fs-18 -> `body-strong` L9; --fs-14 -> `label` L16,41; --fs-15 -> `label` L25 |
| `src/components/cover/StressTest.module.css` | D | --fs-13 -> `label` L3,5,13,20,23,25,28,31,42,60,66; --fs-15 -> `label` L12,14,62; --fs-14 -> `label` L24,30,51,57; --fs-fluid-score -> `num-hero` L33; --fs-14 -> `body` L36; --fs-28 -> `h2` L52; --fs-28 -> `num` L54; --fs-16 -> `body` L55 |
| `src/components/covers/covers.module.css` | R | --fs-16 -> `body` L3; --fs-14 -> `body` L4,23,47; --fs-14 -> `label` L5,17,42,66; --fs-15 -> `body` L12,21; --fs-15 -> `label` L18; --fs-13 -> `label` L31,33,41,51,70; --fs-22 -> `h3` L32; --fs-13 -> `body` L35; --fs-17 -> `body-strong` L37,75,76; --fs-20 -> `h3` L40,69,80; --fs-34 -> `num` L68 |
| `src/components/covers/wizard.module.css` | R | 18px -> `body` L3,35,38,45,57,64,73,82; 16px -> `label` L10,12,36,37; 44px -> `display` L34; 22px -> `h3` L42; 18px -> `body-strong` L55; 26px -> `h2` L56; 26px -> `num` L65; 18px -> `button` L90; **deleted** (compact tier): L101 |
| `src/components/family/family.module.css` | R | --fs-14 -> `label` L2,4,40,41,49,57,91,117; --fs-13 -> `label` L7,16,17,22,33,50,62,71,72,75,76,81,89,105,108,114,116,118,119; --fs-13 -> `body` L8; --fs-15 -> `label` L14,28,68,70,109; --fs-17 -> `body-strong` L21,101; --fs-30 -> `h1` L23; --fs-26 -> `h2` L56; --fs-24 -> `h2` L84; --fs-32 -> `h1` L102 |
| `src/components/help/Assistant.module.css` | U | --fs-32 -> `h1` L3; --fs-13 -> `label` L5; --fs-14 -> `label` L13,15,21; --fs-28 -> `h2` L14; --fs-14 -> `body` L23 |
| `src/components/help/AssistantView.tsx` | U | --fs-14 -> `label` L61; --fs-24 -> `h2` L69 |
| `src/components/help/Desk.module.css` | D | --fs-13 -> `label` L6,14,31,39,41,47; --fs-28 -> `num` L7; --fs-15 -> `label` L13; --fs-14 -> `label` L21,24,52; --fs-34 -> `num` L27; --fs-14 -> `body` L36,55 |
| `src/components/help/DeskView.tsx` | D | --fs-15 -> `label` L79; --fs-14 -> `label` L158,171; --fs-20 -> `h3` L179 |
| `src/components/help/Emergency.module.css` | D | --fs-13 -> `label` L2,18,29,41,46,48,52; --fs-32 -> `num` L6; --fs-14 -> `label` L7,17,19,21,27,35,54; --fs-34 -> `h1` L16; --fs-12 -> `label` L37 |
| `src/components/help/EmergencyView.tsx` | D | --fs-13 -> `label` L155; --fs-14 -> `label` L156; --fs-16 -> `body` L185,209; --fs-17 -> `body` L241; --fs-18 -> `body` L265 |
| `src/components/help/Settings.module.css` | R | --fs-15 -> `label` L6; --fs-13 -> `label` L7; --fs-14 -> `label` L15 |
| `src/components/help/Shortcuts.module.css` | D | --fs-14 -> `label` L7,13,20; --fs-13 -> `label` L8,9,15,16; --fs-16 -> `button` L11 |
| `src/components/help/ui.module.css` | R | --fs-13 -> `body` L5; --fs-15 -> `body` L6; --fs-15 -> `label` L8; --fs-13 -> `label` L11,18; --fs-14 -> `label` L14; --fs-12 -> `label` L19 |
| `src/components/logos/logos.module.css` | R | --fs-13 -> `label` L2 |
| `src/components/money/InflationPlanner.tsx` | D | --fs-13 -> `label` L107,112; --fs-15 -> `label` L123 |
| `src/components/money/MoneyDesk.tsx` | D | --fs-14 -> `label` L195 |
| `src/components/money/money.module.css` | R | --fs-13 -> `label` L4,12,22,24,25,30,32,36,38,43,47,59,82,84,93,95,102; --fs-14 -> `label` L5,21,23,26,31,35,50,61,74,75; --fs-fluid-stat -> `num-hero` L13; --fs-22 -> `h3` L42,66; --fs-20 -> `h3` L46; --fs-17 -> `body-strong` L68; --fs-14 -> `body` L70; --fs-28 -> `h2` L80; --fs-24 -> `h2` L90; --fs-26 -> `h2` L94 |
| `src/components/onboarding/Flow.tsx` | O | --fs-22 -> `h3` L130; --fs-20 -> `h3` L135 |
| `src/components/onboarding/onboarding.module.css` | O | --fs-24 -> `h2` L3,19,42; --fs-14 -> `label` L5,8,38,41,49,55,60,66,69,73; --fs-13 -> `label` L6,18,21,24,30,35,43,44,53,61,76; --fs-fluid-hero -> `display` L12; --fs-14 -> `body` L20,29,51,56; --fs-18 -> `body` L27,40,102; --fs-16 -> `body-strong` L28; --fs-15 -> `label` L50,63,79,81; --fs-18 -> `button` L70; --fs-38 -> `h1` L74; --fs-15 -> `body` L75; --fs-20 -> `h3` L91 |
| `src/components/palette/palette.module.css` | R | --fs-16 -> `body` L3; --fs-14 -> `label` L5; --fs-13 -> `label` L6; --fs-15 -> `label` L7 |
| `src/components/profile/Profile.module.css` | R | --fs-13 -> `label` L10,30,41,57; --fs-14 -> `label` L27; --fs-15 -> `label` L28,37; --fs-15 -> `body` L35; --fs-13 -> `body` L36; --fs-14 -> `body` L40; --fs-16 -> `body-strong` L46; --fs-12 -> `label` L58 |
| `src/components/reference/ProductReference.module.css` | R | --fs-15 -> `label` L4; --fs-13 -> `label` L5; --fs-14 -> `label` L6 |
| `src/components/remind/RemindRow.module.css` | R | --fs-15 -> `label` L2; --fs-14 -> `label` L4; --fs-13 -> `label` L6 |
| `src/components/shell/AppShell.module.css` | R | 18px -> `button` L6; 16px -> `label` L9,12 |
| `src/components/shell/AppSidebar.module.css` | R | 18px -> `button` L6 (weight 700 kept, exception); 19px -> `button` L10; 18px -> `button` L14; 18px -> `body-strong` L21 |
| `src/components/shell/BackendDown.module.css` | R | --fs-17 -> `body-strong` L2; --fs-14 -> `label` L3,4 |
| `src/components/shell/DemoBadge.module.css` | R | --fs-12 -> `label` L1 |
| `src/components/shell/EmptyState.module.css` | R | --fs-18 -> `body-strong` L2; --fs-14 -> `body` L3; --fs-14 -> `label` L4 |
| `src/components/shell/ErrorPanel.module.css` | R | --fs-20 -> `h3` L2; --fs-15 -> `label` L3; --fs-14 -> `label` L5,6 |
| `src/components/shell/FamilyOwner.module.css` | R | --fs-17 -> `body-strong` L2; --fs-14 -> `label` L3 |
| `src/components/shell/HomeGreeting.module.css` | R | 22px -> `h3` L2 |
| `src/components/shell/PageHeader.module.css` | R | 17px -> `button` L3 |
| `src/components/shell/TrialNotice.module.css` | R | --fs-13 -> `label` L1; --fs-15 -> `label` L3 |
| `src/components/shell/UserChip.module.css` | R | --fs-14 -> `label` L2,3 |
| `src/components/shell/ViewportGate.module.css` | R | 32px -> `h1` L2; 18px -> `body` L3 |
| `src/components/theme/ThemeToggle.module.css` | R | --fs-14 -> `label` L8 |
| `src/components/tools/ToolsPage.tsx` | R | --fs-14 -> `label` L163 |
| `src/components/tools/tools.module.css` | R | --fs-15 -> `body` L3,27; --fs-13 -> `label` L8,30,34,40,47,51,59,60,65,67,77,79,84,86,89; --fs-17 -> `button` L12; --fs-14 -> `label` L13,17,21,25,28,37,49,50,57,69,72,91,93; --fs-16 -> `body` L14; --fs-13 -> `body` L19; --fs-44 (calculator result) -> `num-hero` L20; --fs-24 -> `h2` L23; --fs-14 -> `body` L24; --fs-15 -> `label` L46,58,80,85,90; --fs-28 -> `h2` L78 |
| `src/components/type/type.module.css` | R | --fs-fluid-page-title -> `h1` L1; --fs-14 -> `label` L2; --fs-20 -> `h3` L5; --fs-14 -> `body` L6; --fs-17 -> `body-strong` L8; --fs-13 -> `label` L10 |
| `src/components/ui/SaveState.module.css` | R | --fs-13 -> `label` L1,4 |
| `src/components/ui/kv.module.css` | R | 18px -> `button` L11; 18px ring text -> `label` L91; 18px -> `body` L28,41,45,75; 16px -> `label` L34 (weight 700 kept, exception),42,49,55,102,110 |
| `src/components/ui/tiles.module.css` | U | --fs-13 -> `label` L20,22,23,45,49,58,64; --fs-28 -> `num` L21; --fs-18 -> `body` L24; --fs-20 -> `h3` L62 |
| `src/components/upload/UploadView.module.css` | R | --fs-15 -> `label` L1; --fs-14 -> `label` L2,12,13; --fs-16 -> `body` L4; --fs-15 -> `body` L6,7; --fs-20 -> `h3` L17; --fs-13 -> `label` L18; --fs-12 -> `label` L20 |
| `src/components/wallet/WalletSheet.tsx` | D | --fs-14 -> `label` L81 |
| `src/components/wallet/wallet.module.css` | D | --fs-15 -> `label` L3; --fs-13 -> `label` L5,6,8,13,33,39,43; --fs-30 -> `h1` L7,59; --fs-32 -> `h1` L23; --fs-14 -> `label` L24,26,31,32,34,41,50,52,64,68,70; --fs-16 -> `body-strong` L30,38,55; --fs-14 -> `body` L44,56,60; --fs-22 -> `h3` L62; --fs-17 -> `body-strong` L67 |
| `src/styles/app-theme.css` | D | 18px -> `body` L78 |
| `src/styles/buttons.css` | D | --fs-14 -> `label` L15; --fs-13 -> `label` L31,36 |
| `src/styles/globals.css` | D | --fs-15 -> `body` L11 |

## 4. Colour tokens

### 4.1 Where the tokens live
- Create a new file, `src/styles/app-tokens.css`, imported as the last line of `src/styles/globals.css` (after `app-theme.css`, L3).
- Key it on the new attribute `data-surface="app"`, which T1 sets on the `(app)` layout div (`src/app/(app)/layout.tsx:6`, giving `<div className="kv-app" data-surface="app">`). Do not key it on `.kv-app`.
- Use the selector `html:has([data-surface="app"]), [data-surface="app"]`, so portals and dialogs under `<body>` inherit the tokens.
- This leaves three files untouched:
  - the frozen opening page, `SignIn.tsx:57`, which also uses `.kv-app`
  - `tokens.css`, which the landing page uses
  - the owner's `app-theme.css`

### 4.1a Shared modules (render inside and outside the app)
Six task files are also used by pages outside `data-surface="app"`, where the `--type-*` tokens and new colours are undefined:
- `src/components/brand/BrandMark.module.css`: `SignIn.tsx:59`, Landing
- `src/components/logos/logos.module.css`: `BrandLogo` in `SignIn.tsx`, `AccessCard.tsx`
- `src/components/type/type.module.css`: Landing, `access/Welcome.tsx`, onboarding, `/status`, `not-found.tsx`
- `src/components/shell/ErrorPanel.module.css`: `src/app/error.tsx`, onboarding
- `src/components/shell/EmptyState.module.css`: `/welcome/[step]`
- `src/styles/buttons.css`: global

Pinned pattern for these six files only:
- **Sizes and fonts.** Keep the old value as the fallback: `font: var(--type-label, 600 var(--fs-13) var(--font-sans));`. The fallback is the old declaration verbatim, so outside the app nothing changes.
- **Colours.** Keep the legacy token names. The 4.3 remap recolours them inside the app only.
- **Shadows and filters.** Do not edit them. `buttons.css:26,30` brightness is neutralised by the scoped rule in 1.3.
- **The guard.** It strips `var(--type-NAME, <fallback>)` down to `var(--type-NAME)` before the type rules run. These six files are exempt from the `legacy-token`, `shadow` and `blur` rules.

### 4.2 Token set: palette plus signals, as solid values only

| Token | Value | Use | Contrast (WCAG 2.x, computed) |
|---|---|---|---|
| `--paper` | `#f3f7f6` | page | ink 12.82 |
| `--sheet` | `#ffffff` | cards, fields | ink 13.85, graphite 9.54, muted 5.79 |
| `--mist` | `#e3f0ee` | quiet fills, hover, selected rows | ink 11.85, harbour 5.11, muted 4.95 |
| `--tide` | `#163f42` | rail, inverse cards, selected segment | white 11.51, lime 8.38, fog 8.17, mint 7.55 |
| `--forest` | `#0f4a3a` | primary buttons | white 10.19 |
| `--harbour` | `#176f69` | links, focus, hover on primary | white 5.98, on sheet 5.98, on paper 5.53 |
| `--lime` | `#c8e6a0` | rail "Add a policy", rail current item | tide on lime 8.38 |
| `--mint` | `#a8dccb` | rail add hover, quote rules, on-tide accents | tide on mint 7.55 |
| `--gold-tint` | `#fbf1dd` | "next step" card | ink 12.35, warn-ink 6.17 |
| `--ink`, `--graphite`, `--muted`, `--line`, `--fog`, `--field-border` | unchanged from `app-theme.css` | text and rules | muted on mist 4.95; field-border 3.34 on sheet (1.4.11 ok) |
| `--ok` / `--warn` / `--orange` / `--bad` | `#2f9e5b` / `#e0a02b` / `#e2702a` / `#c8372d` | **dots, bars and rings only** (never text, except `--bad`) | as non-text on sheet: 3.41 / 2.27 / 3.19 / 5.20 |
| `--ok-ink` (new) | `#1c7a43` (canvas `flat.css:28`) | green values and text | 5.37 on sheet, 4.97 on paper |
| `--warn-ink` (new) | `#7a5207` (canvas `flat.css:27`) | yellow values and text | 6.91 on sheet, 6.17 on gold-tint |
| `--orange-ink` (new) | `#a8471a` (derived; not in the canvas) | orange values and text | 5.86 on sheet, 5.43 on paper |
| `--bad-ink` (new) | `#a32a22` (derived) | red text on red tint | 7.21 on sheet, 5.94 on bad-tint |
| `--ok-tint` / `--warn-tint` / `--orange-tint` / `--bad-tint` (new) | `#d5ecde` / `#f9ecd5` / `#f9e2d4` / `#fbe4e1` | Signal pill fill (replaces `color-mix 20%`) | ink on each: 11.13 / 11.86 / 11.12 / 11.40 |
| `--tide-hover` (new) | `#2d5255` | rail hover, on-dark hover (replaces `rgba(255,255,255,.1)`) | white 8.57, lime 6.24 |
| `--tide-line` (new) | `#2d5255` | rules on tide cards | decorative |
| `--sos-on-tide` (new) | `#ffb4a6` | rail "Emergency" label | 6.76 on tide |
| `--font-mono` (remap) | `var(--font-sans)` | removes the third family | n/a |

Failing pairs found in code today, each fixed by the table above:

| Pair | Ratio | Where | Fix |
|---|---|---|---|
| `--ok` text on sheet | 3.41 (AA needs 4.5) | `src/components/ui/kv.module.css:103` (`.status[data-kind="ok"]`, used by `InlineStatus` on every save) | `color: var(--ok-ink)` |
| `--bad` / `--signal-ink` text on `--signal-bg` | 4.28 | `src/components/chat/chat.module.css:3`, `src/components/covers/covers.module.css:5` (`.alert`) | `background: var(--bad-tint); color: var(--bad-ink)` (5.94) |
| `--warn` dot on sheet | 2.27 (1.4.11 asks 3:1 for meaningful graphics) | `kv.module.css:31` | Kept as the approved canvas colour, because a Signal dot always sits next to its text (meaning never rests on colour alone). Open question 5. |
| `--orange` / `--ok` text | 3.19 / 3.41 | any module that colours a value with the raw signal: `tools.module.css:57` uses `--bad` (5.20, passes) | Rule: a value is coloured with `--*-ink`, never with the raw signal |

### 4.3 Legacy token remap (one place, no module edits needed)
Inside the `app-tokens.css` scope, every legacy token in the 1.5 table is set to its app value. For example: `--white-fixed: var(--sheet); --rec-bg: var(--mist); --rec-ink: var(--tide); --rec-border: var(--line); --coral: var(--bad-tint); --coral-ink: var(--bad-ink); --coral-fixed: var(--bad-tint); --signal-fixed: var(--orange); --mist-on-ink: var(--mint); --sea-on-ink: var(--mint); --line-on-ink: var(--tide-line); --line-on-ink-soft: var(--tide-line); --graphite-on-ink: var(--fog); --graphite-on-ink-2: var(--fog); --graphite-on-ink-3: var(--fog); --sunken-on-ink: var(--tide-hover); --signal-on-ink: var(--sos-on-tide); --line-fixed: var(--line); --line-strong-fixed: var(--line); --graphite-fixed: var(--graphite); --sunken-fixed: var(--sunken); --mist-fixed: var(--mist); --tone-warm-fixed: var(--gold-tint); --tone-sand-fixed: var(--gold-tint); --tone-coral-soft-fixed: var(--bad-tint); --tone-lilac-fixed: var(--mist); --tone-violet-fixed: var(--mist); --tone-ochre-fixed: var(--gold-tint); --black-fixed: var(--ink)`.
- The remap puts all 89 uses on the palette at once.
- Screen tasks then replace each use with the target token name, so the guard can ban the legacy names.
- The remap stays as a safety net until the last D task lands.

## 5. Per-screen art-director notes (top 5 each, real-account screens)

**Shell** (`AppShell`, `AppSidebar`, `PageHeader`, `AskBar`). Seen on every screen.
1. Rail item text is 19px (`AppSidebar.module.css:10`), off-scale against the 18px button text beside it (`:6`). Map both to `--type-button`.
2. Three control heights share one line: search 46px (`AppShell.module.css:6`), sub-tab 42px (`PageHeader.module.css:3`) and ask input 46px (`AskBar.module.css:4`). The owner's diff moves search to `--ctl-h` (52); sub-tabs and the ask input should follow.
3. The rail current item uses a lime 3px left border with 0 radius on the left (`AppSidebar.module.css:12`), while hover is a full rounded fill. Pick one. Canvas `flat.css:19` keeps the lime border plus lime text; on hover keep the radius and fill with `--tide-hover` only.
4. The brand mark in the rail is the only gradient object on every real screen (`public/brand/knowvia-mark.svg:5,9`). A flat mark makes the rail read as one solid tide block.
5. The ask bar has an 18px radius (`AskBar.module.css:2`), against 22px cards and 14px controls. Use `--card-r` (owner token) so it matches the cards above it.

**Home** (`cover-real/RealHome.module.css`).
1. Two 56px serif objects compete: the sentence (L8) and the renewal figure (L13). The scale makes the sentence `display` (44) and the figure `num-hero` (56), so the figure leads, as in the canvas.
2. Card amounts are sans 700 at 30px (L28), while the hero figure is serif. `num` keeps the cards sans (canvas `.pcard .v`) at 32px on the scale.
3. The card foot arrow is a 26px text glyph (L32). Replace it with `Icon arrow-right` 24px in `--harbour`; that also aligns its optical centre with the 16px label.
4. Insurer tiles are an initial letter at 24px/700 (L24). Use `h3` until real logos arrive (open question 3).
5. The next-step sentence `.step` is serif 28px (L36), a third serif size on one screen. Use `h2` (sans 24), so serif appears only twice per screen.

**My policies** (`policies.module.css`).
1. Values are serif 22px (L17), while Home values are sans. Use `--type-body-strong` with tabular-nums for in-row values, so every number on the list shares one right edge.
2. The insurer line is `--muted` at 16px/600 (L13), next to a 20px title (L12), which makes a 4px step look like a mistake. Use `h3` title and `label` insurer.
3. Card padding is 20px (L7) against the 28px Card primitive. One card padding across the app is 28px, with the compact tier at 20px.
4. The pager sits centred (L20). The owner's diff already moves it to space-between; keep that.
5. The primary button here is `--forest` at 50px (L25-29), while Family and Money primaries are `--ink` at 40-44px. That is fixed app-wide by T6 and T7 (one primary: forest, `--ctl-h`).

**Policy detail** (`policies.module.css:38-68`).
1. The name `h1` is 44px serif (L42), and headline values are sans 26px/700 (L46): two "big" levels 18px apart. Use `display` and `num` (32, compact 24).
2. Three different 16px greys sit in one row: fact status and source (L63-64) and labels at 18/500 (L60). Use `label` for status and source, and `body` for the label.
3. Right-aligned two-line source cells break column edges (also R7 baseline). The owner's diff left-aligns them; keep that.
4. The search field is shorter than its button (R7 baseline). It follows `--ctl-h`.
5. The panel pager sticks to the bottom with a `--paper` background (L55) inside a `--sheet` panel, so a tone seam shows. Use `--sheet`.

**Add a policy wizard** (`covers/wizard.module.css`).
1. The step `h1` is 44px (L34), with a separate 36px rule under the short media query (L101). The compact tier replaces both.
2. There are ten gap values (4, 8, 10, 12, 14, 16, 20, 24, 32, 56). Collapse them to the owner scale: 8, 12, 16, 24, 32, 48.
3. The step art `WizardArt.tsx` uses four fills (`artAccent`, `artGround`, `artWarm`, lines). Check that each class maps to palette tokens only (tide, mint, gold-tint, line); it is flat already.
4. Link buttons were 60px against 50-52px elsewhere. The owner's diff moves them to `--ctl-h`; keep that.
5. Two different label sizes: 16/600 (L10, L12) and 18/600 (L55). Use `label` for meta and `body-strong` for choices.

**Compare** (`cover-real/tools.module.css:30-46`).
1. Plan names are serif 28px (L37) in a table header. Use `h2` sans 24; serif is reserved for headings and hero figures.
2. Differing cells only go to weight 600 (L43). Also give them `--warn-tint` row fill, so "different" shows as a colour signal, as the owner rule asks.
3. The column ratio 26/37/37 is approved; keep it (R7.2).
4. The foot text link (L45) and buttons share a row. Make the text link `label` and give it the same 52px hit row height.
5. Remove the 50px `.brow` min-height (L40) and use the compact token instead of a fixed height.

**Stress test** (`cover-real/tools.module.css:48-67`).
1. The answer figure is sans 64px (L56), and 44px under 720px tall (L88). Use `num-hero` (56/44/32): one hero size app-wide.
2. The bill input is 30px sans (L24), a fourth number style. Use `num` (32).
3. Two greys: the reason at 18 ink (L58) and the note at 18 graphite (L67). Keep one (`body`, graphite) for the note.
4. The split bar is 14px with a 7px radius (L59), against the 12px Bar primitive (`kv.module.css:94`). Use the primitive.
5. Columns are 5fr/6fr with a 48px gap; the gap matches the scale. Keep it.

**Hospitals** (`cover-real/tools.module.css:69-81`, `chat/HospitalsView.tsx`).
1. The lead is serif 28px (L75). Use `h2`.
2. The alert is red text with no tint (L74). Use `<Signal kind="bad">` plus `--bad-ink` text.
3. Cashless is shown as text in the third column. Use `<Signal kind="ok">Cashless</Signal>`, a dot rather than a word.
4. The pincode field is 240px fixed (L71) while the cover field flexes. Put both in a 1fr/2fr grid.
5. Long addresses ellipsis to one line (L79); keep that, with the full text in `title`.

**Ask / chat** (`chat/chat.module.css`, `agent/AskPanel.module.css`, `agent/agent.module.css`). None of these have been redesigned yet.
1. The thread uses old radii (`--r-xl` 24 at L12, `--r-md` at L3-4) and 1px borders (5×), against 22px cards and 1.5px borders elsewhere. Use `--card-r` and `--bw`.
2. "Check this" chips are tide on mist inside the app, because `--g-money` collapsed to tide (L20, L27-30). Use `--warn-tint` and `--warn-ink`, so they read as yellow signals again.
3. Seven text styles at 16px (L2-L45) after the remap, mixing 500 and 600. Use `body` for messages and `label` for meta (`.who`, `.small`, `.chip`).
4. The voice dock is a gradient orb with a drop shadow (`agent.module.css:1-5`). Use `AskMark` and a flat bordered dock.
5. The mic button has a drop shadow (`AskPanel.module.css:27`) and the panel has a `--shadow-lg` (L1, dead in the app). Use a flat `--forest` mic, and give the panel a 1.5px `--line` border.

**Family / People** (`family/family.module.css`, `RealFamily.tsx`).
1. Buttons are 40px with an 8px radius and an `--ink` fill (L2-4), unlike every other screen. Use `--ctl-h`, `--ctl-r` and a `--forest` primary.
2. Gaps: 4, 6, 8, 10, 12, 14 and 18. Use 8, 12, 16 and 24.
3. 25 lines of 16px text at weight 500 (`--fs-13`/`--fs-14`, L2-L119). Use `label` at 600.
4. Person cards flow in an `auto-fit minmax(170px)` grid (L11). With 1-5 people this leaves ragged rows. Use `repeat(3, minmax(0,1fr))` with one gap, the strict grid the owner asked for.
5. The modal scrim is blurred (L98). Use a solid `--paper` overlay.

**Cover memory** (`cover-real/CoverMemory.tsx` on `covers/covers.module.css`, `MemoryDocument.tsx`).
1. Inline styles in `MemoryDocument.tsx:96-99` hard-code `16px`. Use `font: var(--type-label)`.
2. The tier badge is a mist pill with `--r-md` (L97). Use the `Signal` pill (tier as a colour signal: `ok` read, `warn` unverified).
3. `.stack` has `padding-bottom: 120px` for an old floating dock (`covers.module.css:2`). The dock is gone (R2); remove it.
4. Cards are 1px with `--r-xl` (L7). Use `--bw` and `--card-r`.
5. Text is graphite at 16/500 (L4). Use `label` 600 for meta and `body` for prose.

**Money / Premiums** (`money/money.module.css`, `RealMoney.tsx`).
1. The stat is a fluid serif clamp of 26-36px (L13). Use `num` (32/24).
2. The primary button is `--ink` with `--r-btn` 8px, 44px tall (L5-8). Use the forest primary at `--ctl-h`.
3. Ten gap values and thirteen radii. Use the owner scale.
4. The month bar uses mono labels (L23-24, L59). The mono remap handles this; make them `label`.
5. The "live" dot has a halo shadow (L69). Delete the `box-shadow` and keep the plain 8px dot, with `background: var(--ok)`.

**Calculators** (`/tools`, `tools/tools.module.css`, `ToolsPage.tsx`).
1. The result number is 44px serif harbour (L20). Use `num-hero`.
2. The segmented control is white with a drop shadow (L18). Use the `Segmented` primitive look (tide selected).
3. The recommendation box is violet `--rec-*` (L45, L48). Use mist with tide text.
4. Results use the mono font (L22, L28, L51). Use tabular sans.
5. Buttons are 44px `--r-btn` (L24-25). Use `--ctl-h`.

**Settings** (`help/Settings.module.css`, `SettingsView.tsx`).
1. A custom 48×28 switch (L8-11) sits next to the `Switch` primitive (56×32, `kv.module.css:60`). Use the primitive.
2. The segmented control uses the shadow token plus a 38px height (L15-16). Use the `Segmented` primitive.
3. Names are 16/600 and statuses 16/500 (L6-7). Use `body-strong` for names and `label` for statuses.
4. Rows have 1px borders (L3). Use `--bw`.
5. The column is 880px wide against 760px on Profile. Pick one reading width: 760px.

**Profile** (`profile/Profile.module.css`, `ProfileView.tsx`).
1. A sticky nav with 36px chips (`--btn-h-sm`) and 1px borders (L8-10). Use the 42px sub-tab pill style from `PageHeader.module.css:3`.
2. The active nav uses an inset box-shadow bar (L20). Use a 3px `--harbour` left border.
3. Eight gap values (2-48). Use the owner scale.
4. `--coral-ink` errors (L30) render the warm landing red. Use `--bad-ink`.
5. Many 16/500 lines (L10, L30, L41, L57, L58). Use `label`.

**Emergency** (`soon/soon.module.css`, `EmergencyLive.tsx`).
1. It is static on purpose (no motion). Keep that; the owner's layer exempts `/emergency`.
2. Action tiles are 56px (L12) against `--ctl-h` 52. Keep 56 (a larger target for a stressed user) with a `data-free` comment, per R7.4.
3. A radius of 12px (L17) against `--ctl-r` 14. Use `--ctl-r`.
4. The "live" marker should be `<Signal kind="bad">`, not text.
5. The border is 1px (L28); use `--bw`.

**Declarations / What we found** (`covers/covers.module.css`, `DeclarationsView.tsx`, `CoverReviewView.tsx`).
1. Choices use 1px borders, `--r-md` and a `--paper` fill (L12), against cards on `--sheet`. Use `--sheet`, `--bw` and `--ctl-r`.
2. The drop zone is a 2px dashed `--line` border (L9). The canvas `.dropz` is a 2.5px dashed `--field-border` with a lime fill on drag-over. Match the canvas.
3. The step pulse animates box-shadow (L55). Use a static outline ring.
4. The alert is red on red-tint at 4.28 (L5). Use `--bad-ink`.
5. Eight gap values. Use the owner scale.

## 6. Task split for Sonnet builders

### 6.1 Rules for every task
- **Branch and worktree.** One worktree per task, branched from `main` after the owner's `feat/flat-redesign` is merged. Tasks that collide (Y) wait for that merge. Tasks marked N may start now on `main`.
- **Fence.** A builder edits only the files listed for its task. It never edits the frozen list in 0.2, `src/styles/app-theme.css` or `tokens.css`. If a fix needs any other file, the builder stops and reports.
- **No server.** No `npm run dev`, no Playwright, and no background process.
- **Owner gate after merge.** After each Y task merges, the main thread runs the owner's real harness: `KV_E2E_PORT=<task port> npx playwright test -c playwright.real.config.ts e2e/real-screens.spec.ts`, plus `e2e/real-align.spec.ts` once it exists on main.
- **Verify, in order, for every task:**
  1. `npm run typecheck`
  2. `npm run lint`
  3. `npx vitest run tests/styles/art-direction-guard.test.ts $(grep -rlE '<task module basenames>' tests)`. The task's basenames are given in its row. The grep picks every test that reads or imports the changed modules.
  4. `git diff --check`
- **Done means:**
  - The task's pending file `tests/styles/art-pending/T<n>.json` is `[]`.
  - The guard passes.
  - Every test from the grep passes.
  - No file outside FILES changed: `git diff --name-only main...HEAD` is a subset of FILES.

### 6.2 The guard test (created by T1): `tests/styles/art-direction-guard.test.ts`
**Inputs.**
- Every file under `src/components/**/*.{css,tsx,ts}`, `src/app/(app)/**/*.tsx`, `src/styles/{globals,buttons,app-tokens}.css` and `src/data/mock/*.ts` (icon rule only), plus `public/brand/knowvia-mark-flat.svg`.
- Excluded:
  - the frozen list in 0.2 and `src/styles/app-theme.css`
  - `src/styles/globals.css` (global body font, shared with the landing page; the app body is set by `.kv-app` in `app-theme.css:74-81`)
  - `src/app/global-error.tsx`, `src/components/theme/ThemeToggle*`, `src/components/public/{legal.module.css,LegalPage.tsx}` and `src/data/mock/public.ts` (landing data): all outside the app
  - `src/components/onboarding/**` and `src/components/access/{Welcome*,welcome.module.css}` (tag O, open question 6)
- **Preprocessing.** Comments are stripped before matching (`/* … */` and line `//`). For the six shared modules, `var(--type-NAME, …)` fallbacks are reduced as described in 4.1a. `font: inherit` is allowed.
- **Dry run.** The rules were run as a script over the T1 tree (`1054a5a`). 81 files have hits, and every one is owned by exactly one task in 6.4. There are no unowned or duplicated files. Hits per rule: type-size 62, tint 20, shadow 18, glyph-icon 16, ai-icon 13, gradient 11, legacy-token 25, mono 14, type-weight 9, blur 2, hex 1.

**Rules** (each a regex, with the rule id in the failure message):
| Id | Fails on |
|---|---|
| `gradient` | `gradient\(`, `<linearGradient`, `<radialGradient` |
| `shadow` | `box-shadow:` or `boxShadow` with any value other than `none`; `text-shadow`; `drop-shadow` |
| `blur` | `backdrop-filter` (other than `none`), `blur\(`, `filter:\s*brightness` |
| `tint` | `color-mix\(`, `rgba?\(`, `hsla?\(` |
| `hex` | `#[0-9a-fA-F]{3,8}\b` in CSS or TSX style strings. `app-tokens.css` is exempt. |
| `legacy-token` | `var\(--(coral|rec-|…)` (the `OFF` list in 0.5) and `var\(--g-(money|family|help|cover)(-bg)?\)` |
| `ai-icon` | `/sparkl|\bstars?\b|\bwand\b|magic|\brobot\b|\bbot\b|\bbrain\b|\bzap\b|[⚡✨🤖🪄🧠💫🌟]|\borb\b|orbLive/i`, except `Icon name="star"` in the ratings context |
| `glyph-icon` | `[←-⯿✀-➿\u{1F000}-\u{1FAFF}]` other than `→` and `⌘` |
| `type-size` | `var\(--fs-`. Also `font-size:` or `fontSize` whose value is not `var(--type-…)` or a px value in {16, 18, 20, 24, 32, 44, 56}. Also `font:` shorthands that are not `var(--type-…)` |
| `type-weight` | `font-weight` or `font: NNN` with NNN not in {500, 600}. 700 is allowed only on `kv.module.css` `.signalTag`, `AppSidebar.module.css` `.add` and inside `app-tokens.css` (`--type-num`). That inline exception list lives in the test. `app-tokens.css` is exempt from the `hex` and `type-*` rules, because it defines them. |
| `mono` | `var\(--font-mono\)` |

**Staged pending lists.**
- T1 writes `tests/styles/art-pending/T2.json` … `T12.json`. Each lists `{ "file": "...", "rules": [...] }` for the files that task owns and the rules each file breaks on the T1 tree, generated by running the rules once.
- Test A: a file that breaks a rule and is not in any pending entry for that rule fails.
- Test B: a pending entry whose file no longer breaks that rule also fails, so a builder must delete the entry when it is fixed.
- Each task edits only its own JSON file, so parallel builders never touch a shared file.
- When all JSON files are `[]`, the guard is the permanent gate.

### 6.3 The owner's `feat/flat-redesign` uncommitted files (28) and collisions
- **App code, 26 files:**
  - `src/components/access/AccessCard.module.css`, `src/components/access/AccessCard.tsx`
  - `src/components/chat/HospitalsView.tsx`
  - `src/components/cover-real/RealCompare.tsx`, `RealHome.module.css`, `RealHome.tsx`, `RealPolicies.tsx`, `RealPolicyDetail.tsx`, `RealStress.tsx`, `policies.module.css`, `tools.module.css`
  - `src/components/covers/AddCoverView.tsx`, `PeopleStep.tsx`, `wizard.module.css`
  - `src/components/public/SignIn.tsx`, `signin.module.css`
  - `src/components/shell/AppShell.module.css`, `AppSidebar.module.css`, `EmptyState.tsx`, `PageHeader.module.css`
  - `src/components/ui/Button.tsx`, `Card.tsx`, `Segmented.tsx`, `Switch.tsx`, `Tabs.tsx`, `kv.module.css`
- **Other, 2 files:** `src/styles/app-theme.css` and `e2e/real-calm.ts`.
- **What the owner's diff already does.** It adds `--ctl-h` 52, `--ctl-r` 14, `--card-r` 22, `--bw` 1.5px and a gap scale (8, 12, 16, 24, 32, 48). It moves all hover, press and focus into `app-theme.css`. It removes module `.cta` and `.outline` hover copies.
- **How this spec avoids fighting it:**
  1. No task edits `app-theme.css`. The new tokens go in `app-tokens.css`.
  2. No task re-adds hover, press or focus to a module.
  3. Every size and radius below uses the owner's `--ctl-*`, `--card-r` and `--bw` tokens.
  4. The owner's diff adds two `color-mix(… transparent)` hovers in `app-theme.css`. They stay, because the guard excludes that file. Open question 2 asks whether to swap them for `--tide-hover` later.

### 6.4 Tasks
- [ ] T1 Foundation: tokens, icon set, Ask mark, guard | ui + styles | `src/styles/app-tokens.css` (new), `src/styles/globals.css` (one `@import` line after L3), `src/app/(app)/layout.tsx` (add `data-surface="app"`), `src/components/ui/Icon.tsx` (new, paths from section 2), `src/components/ui/AskMark.tsx` + `AskMark.module.css` (new), `src/components/ui/index.ts` (exports), `tests/styles/art-direction-guard.test.ts` (new), `tests/styles/art-pending/T2.json`…`T12.json` (new), `tests/components/kv-icon.test.tsx` (new: each name renders an svg with `aria-hidden`; `AskMark` has no gradient class) | sonnet. Change: sections 3.2, 4.2, 4.3 verbatim. Grep basenames: `globals.css|app-tokens|ui/index|layout`. **Collides: N.**
- [ ] T2 Shell type, colour and shadow | shell | `src/components/shell/{AppShell,AppSidebar,PageHeader,UserChip,ViewportGate,EmptyState,ErrorPanel,BackendDown,FamilyOwner,TrialNotice,DemoBadge,HomeGreeting}.module.css`, `src/components/agent/AskBar.module.css`, `src/styles/buttons.css`, `src/components/type/type.module.css`, `src/components/palette/palette.module.css` (16 files) | sonnet. Change: the 3.4 rows for these files; S2 and S3; `buttons.css:15,31,36` font to `button` and `label`; `buttons.css:26,30` brightness off (1.3); `type.module.css:9-10` rec box to mist and tide; ask-bar radius to `--card-r`. Grep basenames: `AppShell|AppSidebar|PageHeader|AskBar|buttons.css|type.module|palette.module|ErrorPanel|TrialNotice|EmptyState|ViewportGate`. **Collides: Y** (AppShell.module.css, AppSidebar.module.css, PageHeader.module.css). Shared-module pattern (4.1a) for `buttons.css`, `type.module.css`, `ErrorPanel.module.css` and `EmptyState.module.css`. Tests that pin lines here, which must stay green without edits:
  - `touch-targets-84` needs `.item, .on` and `.emergency, .settings` heights of 46px, the `TrialNotice .x` coarse rule, and `type.module.css` keeping `overflow-wrap: anywhere; text-wrap: balance`.
  - `sidebar-groups` needs `buttons.css:4-7` `--g-*` mapping and `.k-btn--danger` `--signal-ink` unchanged, with no hex.
  - `remaining-states-112` needs ErrorPanel `.bar` and `.block` to keep `background: var(--line)` and no opacity.
- [ ] T3 Primitives | ui | `src/components/ui/kv.module.css`, `src/components/ui/ui.module.css`, `src/components/ui/SaveState.module.css`, `src/components/ui/tiles.module.css` (4 files) | sonnet. Change: S4 tints; `kv.module.css:103` to `--ok-ink`; type rows; skeleton (1.1 #1); `tiles.module.css:61` orb (O8) deleted. Grep basenames: `kv.module|ui.module|SaveState|tiles.module|Skeleton|Signal|InlineStatus`. **Collides: Y** (kv.module.css).
- [ ] T4 Real cover screens | cover-real | `src/components/cover-real/{RealHome,policies,tools,real}.module.css`, `src/components/cover-real/RealHome.tsx` (arrow icon), `src/components/cover-real/MemoryDocument.tsx`, `src/components/cover-real/RealStress.tsx` (split bar to `Bar`), `src/components/chat/HospitalsView.tsx` (alert and cashless to `Signal`) (8 files; `RealStress.tsx` and `HospitalsView.tsx` are also owner-diff files) | sonnet. Change: the 3.4 rows (hand-checked corrections in 3.3), compact-tier deletions in 3.2, section 5 notes Home 1-5, Policies 1-3, Detail 1-2, 5, Compare 1-2, 5, Stress 1-4, Hospitals 1-2. Grep basenames: `RealHome|RealPolicies|RealPolicyDetail|RealCompare|RealStress|policies.module|cover-real/tools|real.module|MemoryDocument|memory-document`. **Collides: Y** (RealHome.module.css, RealHome.tsx, policies.module.css, tools.module.css).
- [ ] T5 Wizard and add-a-policy | covers | `src/components/covers/wizard.module.css`, `src/components/covers/covers.module.css`, `src/components/covers/WizardArt.tsx` (3 files) | sonnet. Change: type rows; gap collapse; `covers.module.css:2` padding-bottom removed (keep `.step[data-step="done"] .stepDot` `color: var(--on-harbour)` and no hex, for `colour-leftovers`); `:5` alert to `--bad-tint`/`--bad-ink`; `:55` pulse to outline; drop zone to canvas `.dropz`. Grep basenames: `wizard.module|covers.module|WizardArt|AddCoverView|kv-wizard|colour-leftovers|tokens.test`. **Collides: Y** (wizard.module.css).
- [ ] T6 Ask and chat | agent + chat | `src/components/chat/chat.module.css`, `src/components/agent/{AskPanel,AskChat,agent}.module.css`, `src/components/agent/AskPanel.tsx` (L85 tick), `src/components/agent/VoiceCoach.tsx` (orb to `AskMark`) (6 files) | sonnet. Change: O1; literal shadows in 1.2; semantic-loss fix (1.5); type rows; chat notes 1-5. Grep basenames: `chat.module|AskPanel|AskChat|agent.module|VoiceCoach|voice-ux|shell-ux|touch-targets`. Pinned lines to keep:
  - `voice-ux` needs the `agent.module.css` reduced-motion rules for `.wave i` and `.dockMic::after`.
  - `shell-ux` needs the `AskPanel.module.css` reduced-motion rules for `.chev` and `.chatWrap`.
  - `touch-targets-84` needs `.headMic` 44px coarse.
  - `tokens.test` needs `chat.module.css` field borders on `--field-border`.

  **Collides: N.**
- [ ] T7 Family, money, calculators | family + money + tools | `src/components/family/family.module.css`, `src/components/money/money.module.css`, `src/components/tools/tools.module.css`, `src/components/tools/ToolsPage.tsx`, `src/components/cover/InsurerTile.tsx` (5 files) | sonnet. Change: buttons to forest at `--ctl-h`; scrim to `--paper`; legacy tokens; mono; type rows; notes Family, Money and Calculators 1-5. Grep basenames: `family.module|RealFamily|money.module|RealMoney|tools/tools|ToolsPage|InsurerTile|colour-leftovers|touch-targets`. Pinned lines to keep:
  - `colour-leftovers` needs no hex or rgba in `tools.module.css`.
  - `touch-targets-84` needs the coarse `.segBtn, .chip, .bchip, .share` min-height of 44px.

  **Collides: N.**
- [ ] T8 Settings, profile, emergency and the rest | help + profile + misc | `src/components/help/{Settings,ui}.module.css`, `src/components/help/SettingsView.tsx` (use the `Switch`/`Segmented` primitives), `src/components/profile/Profile.module.css`, `src/components/soon/soon.module.css`, `src/components/logos/logos.module.css`, `src/components/reference/ProductReference.module.css`, `src/components/remind/RemindRow.module.css`, `src/components/upload/UploadView.module.css`, `src/components/brand/BrandMark.module.css`, `src/components/soon/EmergencyLive.tsx` (live marker to `Signal`) (11 files; BrandMark and logos use the 4.1a fallback pattern) | sonnet. Change: type rows; Settings 1-5, Profile 1-5, Emergency 3-5. Grep basenames: `Settings|help/ui.module|Profile|soon.module|logos.module|ProductReference|RemindRow|UploadView|BrandMark|tokens.test`. **Collides: N.**
- [ ] T9 Demo cover screens (D) | cover | `src/components/cover/*.module.css` (HomeView, PolicyReader, ReviewView, Compare, StressTest, AskStrip, PeopleChips, PolicyList), `src/components/cover/{HomeView,ReviewView,StressTest,PolicyReader,slots,Compare}.tsx`, `src/components/agent/AskStrip.tsx` (15 files) | sonnet. Change: 1.1 #6-8, 11-13, 16-17; O2, O3, O5, O6; glyphs in 2.3; S8; type rows. Grep basenames: `HomeView|PolicyReader|ReviewView|cover/Compare|StressTest|AskStrip|PeopleChips|PolicyList|slots`. **Collides: N.**
- [ ] T10 Demo help, wallet, money and mock icons (D) | help + wallet + money + data | `src/components/help/{Desk,Emergency,Shortcuts}.module.css`, `src/components/help/{DeskView,EmergencyView,ShortcutsView}.tsx`, `src/components/wallet/{wallet.module.css,CardsPage.tsx,WalletSheet.tsx,PassCard.tsx}`, `src/components/money/{MoneyDesk,InflationPlanner}.tsx`, `src/data/mock/{demo-only,family,help-pages,home,policy,tools}.ts` plus the components that render their `icon` field (the builder lists them from `grep -rn "\.icon\b" src/components` before editing and stops if any is outside this row) (≈19 files) | sonnet. Change: 1.1 #5, 14, 15; O4; glyph table in 2.3; legacy tokens. Keep the colour of the `Emergency.module.css` `.facts dt` rule unchanged, because `tokens.test.ts` computes its contrast from the literal. Grep basenames: `Desk|Emergency|Shortcuts|wallet|CardsPage|WalletSheet|PassCard|MoneyDesk|InflationPlanner|demo-only|help-pages|data/mock`. **Collides: N.**
- [ ] T11 Flat brand mark (**owner approval first**) | brand | `public/brand/knowvia-mark-flat.svg` (new), `src/components/brand/BrandMark.tsx` (`flat` prop), `src/components/shell/AppSidebar.tsx`, `src/components/shell/ViewportGate.tsx`, `src/components/covers/AddCoverView.tsx` (pass `flat`) (5 files) | sonnet. Change: 1.1 #2. Grep basenames: `BrandMark|AppSidebar|ViewportGate|AddCoverView|kv-wizard|kv-shell`. **Collides: Y** (AddCoverView.tsx).
- [ ] T12 Delete unrouted files (**owner approval first, shipped as a PR**) | help + ui | `src/components/help/AssistantView.tsx`, `src/components/help/Assistant.module.css`, `src/components/ui/AskCard.tsx`, `src/components/ui/index.ts` (drop the export), plus any test that imports them (`grep -rlE "AssistantView|AskCard" tests`) | sonnet. Change: delete; the ⚡ and orb O8 go with them. **Collides: N.**

Order: T1 first (everything depends on its tokens and guard). Then T6, T7, T8, T9 and T10 in parallel (max two at once, own worktrees and ports). T2, T3, T4, T5 and T11 start after the owner merges `feat/flat-redesign`. T12 waits for the owner's OK.

Collision summary: Y = T2, T3, T4, T5, T11 (9 shared files: `AppShell.module.css`, `AppSidebar.module.css`, `PageHeader.module.css`, `kv.module.css`, `RealHome.module.css`, `RealHome.tsx`, `policies.module.css`, `cover-real/tools.module.css`, `wizard.module.css`, plus `AddCoverView.tsx` for T11). N = T1, T6, T7, T8, T9, T10, T12.

## 7. Open questions for the owner
1. **Opening page `/` (SignIn) is frozen by this brief, but it is also the R6a screen in your diff.** It uses `.kv-app` and has `font: 600 16px` tabs and a `font: 500 28px` serif code box (`signin.module.css`, uncommitted). Should it join the scale later as a separate task?
2. **Your diff adds `color-mix(… transparent)` hovers in `app-theme.css`** (rail, sidebar current and fields). Should they become the solid `--tide-hover` and `--mist` after your merge?
3. **Insurer logos.** The owner rule says real logos, but there are no insurer files (`public/logos/README.md` only). Keep the initial-letter tiles on tide for 2026-12-05?
4. **Next-step sentence on Home.** The canvas sets it in serif (home shot); the scale says `h2` sans. Which wins?
5. **`--warn` dot contrast (2.27:1 on white).** It is accepted because text always sits beside the dot. Do you want a darker yellow dot (for example `#b07a12`, 3.72:1)? That changes the approved canvas.
6. **The `/welcome` flow** sits outside the app theme and still uses the old palette and 13px text. Bring it into `data-surface="app"`, or leave it as demo-only?
7. **The brand mark (T11)** is a brand change. Approve the flat version (no gradients or translucent rings), or keep the current file?
8. **Icon set.** There is no icon library in `package.json`, so section 2 pins a 13-icon inline set. Is a hand-drawn set OK, or do you want a library (a new dependency, which needs an ADR)?
9. **Display size and fit.** The scale sets the Home sentence at 44px, down from the shipped 56 (`RealHome.module.css:8`). On a 1440×900 laptop with browser chrome (viewport under 860px tall) it becomes 32. Is that the intended hierarchy (hero figure 56 > sentence 44)? And should the screens without a fit harness (Chat, Family, Money, Profile, Settings) get one in `e2e/real-*` before 2026-12-05?

## 8. Decisions (2026-12-01, owner: "I accept all your recommendations")
1. Sign-in (`/` SignIn, `.kv-app`) joins the scale after the owner's flat-redesign work merges. The marketing landing stays frozen.
2. `color-mix` hovers in `app-theme.css` become solid tokens (flat rule).
3. No insurer logo files: initial tiles stay until real logos are added.
4. Home next-step sentence: sans, on the one scale.
5. `--warn` dot darkened until it meets 3:1 non-text contrast on white.
6. `/welcome` stays out of scope for now.
7. Flat brand mark (T11): held until the owner sees it rendered.
8. Icons: one inline set of 13 flat icons drawn for the app; the AI orb becomes the flat Ask mark.
9. Fit on short laptops: add a fit check for chat, family, money, profile and settings in T6-T8.
Order: T1 first (tokens, icons, guard). Then T6, T7, T8 in parallel. Then T9, T10, T12. Tasks that collide with the flat-redesign worktree (T2-T5, T11) wait for that work to merge.
