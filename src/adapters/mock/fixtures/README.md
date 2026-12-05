# Mock fixtures for setup and cover profile

Each file is `{ "status": number, "body": ... }`, the answer of one backend route for one synthetic state (contract
`docs/build/fe-backend-contract-2026-12.md` section 12). All people, insurers and plans are fictional.

| Folder | Source | Backend commit |
| --- | --- | --- |
| `holding-setup/v1/` | Copied unchanged from CoverSaath `tests/fixtures/fe-contract/holding-setup/v1/` (written by the backend tests, task T11) | `ca327b174c8a656c8b6f9621abeb6bc5b5ec50f2` (branch `feat/t10-error-codes`) |
| `holding-setup/v2/` (18 files, including the 5 `error-*.json`) | Byte copies of CoverSaath `tests/fixtures/fe-contract/holding-setup/v2/`, written by `git show <commit>:<path>` with no reformatting | `16cfb34` |
| `cover-profile/v1/two-holdings.json` | Byte copy of CoverSaath `tests/fixtures/fe-contract/cover-profile/v1/two-holdings.json`, same way | `16cfb34` |

Nothing here is edited by hand. `tests/adapters/setup-contract.test.ts` pins the sha256 of each v2 file and of `two-holdings.json`, so a changed
byte fails a test. To refresh after a backend change, copy the files again from the new backend commit and update the list and this table.
The cover-profile fixture is the backend's own shape (`page` is an object, `value` is `{amountMinor}`, `{iso}` or `{value}`); the mock and the
BFF both normalise it with `normaliseCoverProfile`. The backend `ready` fixture carries the rule-internal `ped.inputs`, which the contract drops.

The consent scope in `confirm-people-consent-needed.json` is the owner's answer to Q1 (FOR LEGAL REVIEW), served by the backend in
the real path; the app never holds a scope of its own.
