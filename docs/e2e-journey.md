# Journey harness (e2e-journey)

Two synthetic personas walk the real app against a real local CoverSaath backend: sign-in, upload, setup, chat, payment, erase.
The browser never calls the backend directly: a route guard aborts any request that leaves the app origin (Razorpay hosts excepted).
No token, cookie or secret value is printed; session state is written only under `test-results/journey/`.

Config: `playwright.journey.config.ts` (port 3313, one worker, 15 minute test timeout, own dev server that is never reused).
The default `playwright.config.ts` does not see this folder.

## Run

1. Start the local CoverSaath backend as described in CoverSaath `scripts/t0/README.md`. It writes `../CoverSaath/.local/t0/backend.env`
   (override the path with `E2E_BACKEND_ENV`). The file must hold `KNOWVIA_BOOTSTRAP_TOKEN`, `KNOWVIA_IDENTITY_TOKEN` and optionally `PORT`
   (default 8797). The backend origin defaults to `http://127.0.0.1:<PORT>` (override with `E2E_BACKEND_ORIGIN`).
2. Build the synthetic PDFs: `node scripts/live-run/build-t0-pdfs.mjs` in CoverSaath. They land in
   `../CoverSaath/.local/live-run/pdfs` (override with `E2E_FIXTURE_DIR`): `t0-parents-schedule.pdf`, `t0-second-schedule.pdf`,
   `t0-family-schedule.pdf`, `t0-ecard-mother.pdf`.
3. Probe first (see paid-run note), then run: `KV_E2E_PORT=3313 npm run e2e:journey`.

## Order of checks

1. Config fence (before anything starts). The config refuses to load, naming only the variable, when `APP_ORIGIN`, `COOKIE_SECURE`, `VERCEL`
   or `VERCEL_ENV` is set, or `NODE_ENV` is `production` (`JOURNEY_SETUP: unset <NAME> before running the journey`). It then runs the minter's own
   origin check (`scripts/e2e/mint-guards.ts`): the backend must be loopback or listed in `E2E_BACKEND_ALLOWLIST`; sslip.io and production hosts
   are always refused. A refusal happens before the dev server starts, so port 3313 is never opened.
2. webServer: `next dev` on the journey port, backend mode, never reused. `maxFailures` is 1, service workers are blocked.
3. globalSetup: STOP file, backend preflight, session minting. Minter errors are echoed only when they are a coded `MINT_*` line, otherwise `unknown`.

Per test: the STOP file is checked again before each persona starts (`JOURNEY_STOPPED`). Guards run at browser-context level, so popups are covered:
HTTP requests and WebSockets to the backend or any host other than the app and Razorpay are blocked and recorded. On the first unexpected 4xx the
context is closed at once and the test fails with `JOURNEY_STOP: <status> <path>`. After every test (even a failed one) the household is erased
if sign-in worked and the explicit erase step has not already run; the result is recorded as an `erase` annotation and an erase error never hides the real failure.

## STOP file

`test-results/journey/STOP` stops the run. It is written by the harness on the first unexpected 4xx from the app's own `/api/app/*`
(402 is expected only in step A9; 401 and 404 are handled by the app). While it exists, the next run fails at once with `JOURNEY_STOPPED`.
Read it, fix the cause, then delete it by hand. Only the status and path are stored, never a body.

## Paid-run note

Every run makes OCR and chat model calls on the backend. Probe first: confirm the backend `/api/v1/ready` answers and the provider balance
covers a full run. Never loop the suite. A failed preflight stops before any browser starts (`JOURNEY_SETUP: backend not ready at <origin>`).
The dev server starts before the preflight because Playwright starts web servers before global setup.

## Steps

Each step lists purpose, inputs, actions, outputs, exit and failure.

### Global setup
- Purpose: refuse a bad or stopped run early and give each persona a signed-in session.
- Inputs: STOP file, backend origin, `KNOWVIA_IDENTITY_TOKEN`, `SESSION_COOKIE_SECRET` (random per run).
- Actions: check STOP; GET `/api/v1/ready` (5 s); run `scripts/e2e/mint-session.ts` for personas a and b.
- Outputs: `test-results/journey/state-a.json`, `state-b.json` (owner-only permissions).
- Exit: both states written. Failure: `JOURNEY_STOPPED`, `JOURNEY_SETUP: backend not ready at <origin>`, `JOURNEY_SETUP: mint failed for <p>: <first stderr line>`.

### Persona A (parents, two people, second policy paid)
- A1 sign in. Inputs: state-a. Actions: open `/`. Output: URL is `/welcome` or `/home`. Failure: redirect to sign-in.
- A2 upload. Inputs: `t0-parents-schedule.pdf`. Actions: open `/covers/add` (the one add-a-cover route; `/upload` redirects there), pass the read consent, choose "Personal health", set the file. Exit: upload accepted. Failure: guard STOP or missing fixture.
- A3 reading. Actions: wait for "Which plan is this?" (300 s). Failure: "One quick fix" screen or timeout.
- A4 insurer. Actions: pick the candidate "Star Health Assure" (search if not guessed), press "Yes, it is ...". Exit: URL `/covers/setup?holding=...`.
- A5 consent and people. Actions: press Allow if asked; confirm each printed person; relations the backend suggests must be father and mother; Save. Failure: other relations or card count.
- A6 health. Actions: first person ticks one offered condition, others "none"; Save; skip the optional step. Exit: setup step "ready" (60 s per step).
- A7 cover profile. Actions: count the per-person lines on the ready step. Exit: 2.
- A8 chat. Actions: "Open chat", agree to chat consent if asked, ask "Is there a waiting period for pre-existing diseases?". Exit: at least one item in the "Sources" list (60 s).
- A9 second policy. Inputs: `t0-second-schedule.pdf`. Actions: upload; backend answers 402; pay card; Razorpay test Checkout (card 4111 1111 1111 1111, future expiry, CVV 123, bank page "Success"); upload proceeds. Locators live in `support/razorpay.ts` as exported consts. Failure: `PERMISSIONS_POLICY_PAYMENT` when the browser blocks Checkout (next.config.ts is not changed by this harness), `RAZORPAY_CHECKOUT_NOT_SHOWN`.
- A10 e-card. Inputs: `t0-ecard-mother.pdf`. Actions: use the only file picker offered. Output: `ecard` annotation only; no assertion on reading.
- A11 erase. Actions: POST `/api/app/my-data/erase` with header `x-knowvia-app: 1` and body `{"confirm":"DELETE"}`. Exit: 2xx and an `erased` annotation.

### Persona B (family, three people, no payment)
B1 sign in; B2 upload `t0-family-schedule.pdf`; B3 reading; B4 confirm "ReAssure"; B5 three people (self, spouse, son) and health steps;
B6 cover profile shows 3 people; B7 one chat question with a cited source; B8 erase. Inputs, exits and failures match persona A.

### Guards (every test)
- Any request to the backend host, or to a host other than `localhost:<port>` and Razorpay, is aborted and recorded; the test ends by expecting none.
- The first unexpected 4xx from `/api/app/*` writes the STOP file and fails with `JOURNEY_STOP: <status> <path>`.

## Manual Google smoke (never automated)
Once per release, by hand: open the app, press Sign in with Google, land on `/welcome` or `/home`, then sign out. The harness never drives Google.
