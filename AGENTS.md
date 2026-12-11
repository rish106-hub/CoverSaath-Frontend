<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Context rules (token budget)

- Entrypoints: pages `src/app/` (signed-in app under `src/app/(app)/`), BFF routes `src/app/api/` and `src/server/`, backend adapters `src/adapters/`, chat agent `src/agent/`, shared code `src/lib/`, UI `src/components/`.
- Never read: `node_modules/` (the one exception is the Next.js guide the block above names, for the API you are about to use), `.next/`, `package-lock.json`, `coverage/`, `test-results/`, `playwright-report/`, `.env*`. Grep fixtures and logs for what you need; never open them whole.
- Tests: one file at a time (`npx vitest run <file>`); Playwright e2e (`e2e/`) only for the one spec the change touches, never the whole set. Long runs report only failing test names and stack traces (under 15 lines).
- Find first: `rg -n` the exact symbol, then read only 60-100 lines around the match. Never load a file over 200 lines whole unless the task needs all of it.
- Command output: filter to what you act on (failures, errors); never paste a full test, build or diff log into context.
- 2-strike rule: if two fixes for the same failure fail in a row, stop editing and write a 5-line summary (goal, tried, exact failure, best guess, next step) for a fresh session or a reviewer.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
