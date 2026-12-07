# CoverSaath web app (Knowvia Frontend)

The CoverSaath app: a consent-first health insurance helper for Indian families. It is a Next.js 16 app (React 19, TypeScript) plus a small backend-for-frontend (BFF) that lives in the same project. The backend (the CoverSaath API, separate repo `rish106-hub/CoverSaath`) is called from the server only.

The code still uses the older product name Knowvia in places (package name, cookie names, env var names, `src/server/backend`). Those names stay until a compatibility plan exists.

The public landing site is a separate, frozen repo: [Knowvia_website](https://github.com/rish106-hub/Knowvia_website). Nothing here changes it.

## Contents

1. [Architecture](#architecture)
2. [Main journeys](#main-journeys)
3. [Run locally](#run-locally)
4. [Tests](#tests)
5. [CI checks](#ci-checks)
6. [Status and recent changes](#status-and-recent-changes)
7. [Docs](#docs)

## Architecture

### Browser code never calls the backend

The backend answers 403 to any `Host` that is not loopback or an allow-listed public host, and to any browser `Origin`. It has no CORS. So browser code never calls it. Every call goes:

```
browser  ->  /api/app/*  (Next route handlers)  ->  src/server/backend (BFF)  ->  CoverSaath API
```

The browser holds a sealed session cookie. The backend token stays on the server.

### App routes (`src/app`)

- Signed-in app pages are in the `(app)` group: `/home`, `/policies`, `/policies/[id]`, `/covers` (with `/covers/add`, `/covers/setup`, `/covers/review`, `/covers/declarations`), `/chat`, `/hospitals`, `/profile`, `/family` (and `/family/memory`), `/settings`, `/upload`, `/stress-test`, `/compare`, `/review`, `/money`, `/tools`, `/desk`, `/emergency`, `/cards`, `/assistant`, `/shortcuts`.
- Public pages: `/` (access card), `/signin`, `/welcome` and `/welcome/[step]`, `/contact`, `/privacy`, `/terms`, `/status`, `/dev/ui`.
- BFF routes: 63 handlers in `src/app/api/**/route.ts` (access, me, covers, documents, chat, payments, analytics, voice and more). All but the health check are under `src/app/api/app`.
- The route list, tab names and page headings are in `src/lib/ia.ts`. Navigation, headers and tests read from it.
- `src/proxy.ts` guards the signed-in route groups.

### Adapters (`src/adapters`)

Screens import from `src/adapters` only, never from `src/adapters/mock/*`. `types.ts` holds the interfaces and `schemas.ts` the zod schemas that every adapter result is checked against. Each backend area has a `*-contract.ts` (wire shapes) and a browser adapter (`covers.ts`, `chat.ts`, `setup.ts`, `evidence.ts`, `user-data.ts`, and so on).

There are two adapter sets:

- Mock set (`src/adapters/mock`): in-memory, synthetic data (the Meera Rao household). It is used for the demo session, under test, and when `NEXT_PUBLIC_ADAPTERS=mock`.
- Real set (`src/adapters/real.ts`, `backend.ts`, `real-policy.ts`, `real-documents.ts` and the per-area adapters): calls `/api/app/*`. Where the backend has no data yet, the real set returns honest empty collections (marked `// backend gap` in `real.ts`).

Which set serves a browser is decided per session, not by a build flag:

- `src/adapters/mode.ts`: `useBackend` is false only when `NEXT_PUBLIC_ADAPTERS=mock` or `NODE_ENV=test`. When false, `adapters` is the mock set.
- `src/adapters/index.ts`: otherwise `buildAdapters()` wraps each adapter in a proxy that picks the demo (mock) or real implementation on every call. `auth`, `reconcile` and `notify` are shared. `voice` is switched synchronously from the `kv_demo` marker cookie so listening can start inside the tap.
- `src/adapters/session-mode.ts`: the session mode is `demo` or `real`. It is set from sign-in and from `/api/app/me` (the `source` field: `mock` or `demo` means demo). An unknown or failed lookup resolves to `real` and is not cached, so mock data can appear only after the server has said "demo".
- The demo session is the public synthetic login. It is offered only when `NEXT_PUBLIC_ADAPTERS=mock` (and `DEMO_LOGIN_ENABLED` is not `false`; see `src/server/backend/demo.ts`). Its session carries no backend token and every backend route refuses it.

### BFF (`src/server/backend`)

Server-only code (`import "server-only"`). It holds:

- `env.ts`: required env names and config loading. Missing config gives `503 CONFIG_MISSING`.
- `client.ts`, `resilience.ts`, `errors.ts`: the backend HTTP client, retries and coded errors.
- `session.ts`, `cookie-policy.ts`: the sealed session cookie, secret rotation (`SESSION_COOKIE_SECRET_PREVIOUS`), `__Host-` cookie name over https.
- `guard.ts`: same-origin check for state-changing calls (the `x-knowvia-app: 1` header and a matching `Origin`).
- One module per area: `covers.ts`, `setup.ts`, `profile.ts`, `documents.ts`, `chat.ts` and `chat-v1.ts`, `evidence.ts`, `members.ts`, `user-data.ts`, `payments.ts`, `reference.ts`, `scenarios.ts`, `gnani.ts` (speech to text), `google.ts` and `google-flow.ts` (Google sign-in), `demo.ts`.

Route handlers parse input with zod allow-lists and pass only known fields to the backend.

### DemoGate (`src/components/shell/EmptyState.tsx`)

`DemoGate` wraps pages that still have a mock view. It shows its children (mock content) only to a confirmed demo session. A real account sees the `empty` view instead: an honest empty state, a real-data view, or "Knowvia is not answering" with a retry when the backend is down. While the session is loading it shows a skeleton, so mock content cannot flash for a real account. `useNavAudience()` gives the nav the same answer (`demo`, `real` or `pending`).

### Logos (`src/components/logos`)

`BrandLogo` and `OfficialLogo` draw sign-in and ID provider marks. `InsurerTile` draws an insurer tile from the logo files found by `insurer-files.ts`; the server helper `insurerLogoFiles()` (in `server.ts`) lists them and pages pass the result down as `logoFiles`.

## Main journeys

- Sign in (`/` and `/signin`): the real way in is name and e-mail access through the BFF. Google sign-in appears only when the deploy sets `NEXT_PUBLIC_GOOGLE_SIGNIN=1` and has the server flow configured. The demo login is at `/signin?demo=1` in mock mode only.
- Add cover (`/covers/add`): the policy schedule is uploaded first and the backend creates the holding from it. The terms and conditions go up second and are linked to that holding. A retry repeats only the failed step (`src/components/covers/add-cover-flow.ts`). PDFs over 4 MB use Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set, up to 15 MB.
- Setup v2 screens (`/covers/setup?holding=<id>`): `SetupSteps` renders the step the backend serves: policy (insurer tile and plan), people, declared conditions, other conditions, then the ready summary. Each screen sends one answer. The app holds no step order or wording of its own; a view that the contract cannot parse shows a Reload state. Job rows show progress, optional conditions have a one-tap Skip, and facts show page and age provenance.
- Chat (`/chat`): ask about your cover. It needs the chat consent and a finished setup (`SetupGate`). Replies come through the BFF chat routes (`/api/app/chat`, `/api/app/chat/threads`). `/hospitals` is the related hospital lookup.
- Your cover (`/profile`): the first section is "Your cover", from `/api/app/covers/cover-profile`. A fact that the documents give two values for shows "Your documents show different values". The age band stays hidden until the backend ships it (backend #453).

## Run locally

```sh
npm ci
cp .env.example .env.local   # fill the names below; never commit it
npm run dev                  # http://localhost:3200
```

Node `^22.22.2`, `^24.15.0` or `>=26` (see `engines` in `package.json`; CI reads `.nvmrc`).

Environment variable names (values are never in the repo; `.env.example` lists most of them):

| Name | Use |
| --- | --- |
| `KNOWVIA_API_URL` | Backend base URL, used by the BFF only. Required. |
| `KNOWVIA_BOOTSTRAP_TOKEN` | Backend bootstrap token, server only. Required. |
| `SESSION_COOKIE_SECRET` | Seals the session cookie, at least 32 characters. Required. |
| `SESSION_COOKIE_SECRET_PREVIOUS` | Optional. Old secret, read-only, during a rotation. |
| `SESSION_COOKIE_ACCEPT_LEGACY` | Optional. `0` stops accepting cookies sealed before rotation existed. |
| `KNOWVIA_IDENTITY_TOKEN` | Optional. Identity credential for sign-in sessions, server only. |
| `NEXT_PUBLIC_ADAPTERS` | `mock` runs every screen on synthetic data. |
| `NEXT_PUBLIC_GOOGLE_SIGNIN` | `1` shows Google sign-in (set at build). |
| `DEMO_LOGIN_ENABLED` | `false` switches the demo login off. |
| `BLOB_READ_WRITE_TOKEN` | Optional. Enables PDFs from 4 MB to 15 MB. |
| `GNANI_API_KEY`, `GNANI_STT_ENABLED` | Optional. Server-side speech to text. Off unless enabled. |
| `ANALYTICS_ENABLED`, `POSTHOG_PROJECT_KEY`, `POSTHOG_HOST` | Optional. Analytics proxy, off unless `ANALYTICS_ENABLED` is exactly `1`. |
| `KV_E2E_PORT` | Port for Playwright's own server (see Tests). |

Scripts (all from `package.json`):

| Command | Use |
| --- | --- |
| `npm run dev` / `npm run start` | Dev server or production server on port 3200. |
| `npm run build` | Production build. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint. |
| `npm test` | Vitest. |
| `npm run analyze:size` | Bundle size report. |
| `npm run dry-run` | Proof of frontend, BFF, backend and database together. Needs a running backend. |
| `npm run verify:persistence` | Checks that saved user data survives a round trip. Needs a running backend. |

To try the app with no backend, start it with `NEXT_PUBLIC_ADAPTERS=mock npm run dev`.

## Tests

- Vitest: `npm test` runs `tests/**/*.test.{ts,tsx}` and `src/**/*.test.{ts,tsx}`. Run one file with `npx vitest run <path>`. About 1819 tests on 153 files passed on 2026-12-05; check the current number with a run.
- Playwright e2e (`e2e/`): install once with `npx playwright install chromium`, then `npx playwright test`. `playwright.config.ts` starts its own mock-adapter dev server on `KV_E2E_PORT` (default 3201) with `reuseExistingServer: false`, so a stale server from another checkout or worktree is never reused. Give each worktree its own port: `KV_E2E_PORT=3305 npx playwright test`. Specs named `real-*.spec.ts` run only with `playwright.real.config.ts` (default port 3312, same rules); they answer `/api/app/*` with synthetic data to render real-account screens.
- Art-direction guard: `npx vitest run tests/styles/art-direction-guard.test.ts`. It scans app source for the flat-colour, type-scale and icon rules (audit in `docs/design/art-direction-audit-2026-12.md`). Files that still break a rule are listed in `tests/styles/art-pending/T<n>.json`. A new violation fails the test, and so does a stale pending entry.
- G12 runtime test (`tests/components/no-mock-signed-in-g12.test.tsx`, on main since #158): renders every signed-in view that can show mock content with the real adapter set, a backend session and the demo off. It fails if any marker read from `src/data/mock` appears.
- Backend fixtures (`src/adapters/mock/fixtures`): the setup and cover-profile mock answers are byte copies of files written by the backend tests (`holding-setup/v1`, `holding-setup/v2`, `cover-profile/v1`), never edited by hand. `tests/adapters/setup-contract.test.ts` pins the sha256 of each v2 file and of the cover-profile file, so a changed byte fails. Refresh steps are in `src/adapters/mock/fixtures/README.md`.
- Setup timings: `e2e/setup-timings.spec.ts` prints taps and time per setup screen on the mock flows.

## CI checks

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:

- `check`: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- `audit`: `npm audit --omit=dev --audit-level=high`.
- `secrets`: gitleaks over the full history.
- `e2e`: `npx playwright test` on Chromium.

Other workflows: `codeql.yml` (CodeQL on pushes, pull requests and weekly) and `post-deploy.yml` (smoke test with `scripts/smoke.mjs` after a deployment and every 30 minutes). Dependabot is configured in `.github/dependabot.yml`.

## Status and recent changes

Status on 2026-12-05: the signed-in app runs on the real backend for sign-in, add cover, setup, chat, holdings, profile and cover profile. Pages with no backend data yet show empty states for real accounts; the mock views are demo-only. Open frontend backlog: Lighthouse (#84), spacing scale (#102), and #110 only if the demo ships.

Recent changes (RM3 setup screens, issue #346):

- #153: the cover-profile is normalised from the real backend shape (fixes a 502). The mock sets `inputKind` correctly (fixes a 400 on the fallback household). 19 byte-copied backend fixtures, pinned by sha256.
- #154: job rows, `InsurerTile` logos, page and age provenance, one-tap Skip on optional conditions, no horizontal scroll.
- #155: the "Your cover" section is first on Profile. A conflicting fact shows "Your documents show different values".
- #157: setup timings on the mock, dev mode. Default flow: 12 taps, about 2.6 s. Optional-conditions flow: 13 taps, about 3.0 to 3.6 s.
- #152 (guard #150): font longhands in the e-mail preview, for the art-direction guard.
- #158 (G12, issue #151): the G12 runtime test described above.

## Docs

- [`docs/deploy.md`](docs/deploy.md): deploy and operate (Vercel). Written before the backend moved to AWS, so check backend host names against the backend repo.
- [`docs/persistence-matrix.md`](docs/persistence-matrix.md): which fields are saved through the BFF and where.
- [`docs/mock-in-production.md`](docs/mock-in-production.md): inventory of mock data that production can reach (older than the per-session adapter switch).
- [`docs/backend-screen-plan-2026-12.md`](docs/backend-screen-plan-2026-12.md): screen plan against the backend.
- [`docs/analytics.md`](docs/analytics.md): analytics proxy.
- [`docs/cookie-inventory.md`](docs/cookie-inventory.md): cookies the app sets.
- [`docs/voice-and-chat.md`](docs/voice-and-chat.md): voice and chat.
- [`docs/keyboard-walkthrough.md`](docs/keyboard-walkthrough.md): keyboard walk.
- [`docs/upload-large-pdf.md`](docs/upload-large-pdf.md): PDFs over 4 MB.
- [`docs/decisions.md`](docs/decisions.md) and [`docs/build-spec.md`](docs/build-spec.md): decisions and build spec.
- [`docs/design/art-direction-audit-2026-12.md`](docs/design/art-direction-audit-2026-12.md): art-direction audit behind the guard.
- [`src/adapters/mock/fixtures/README.md`](src/adapters/mock/fixtures/README.md): fixture sources.
- [`AGENTS.md`](AGENTS.md): notes for coding agents.
