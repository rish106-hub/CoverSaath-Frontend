# Mock fixtures for setup and cover profile

Each file is `{ "status": number, "body": ... }`, the answer of one backend route for one synthetic state (contract
`docs/build/fe-backend-contract-2026-12.md` section 12). All people, insurers and plans are fictional.

| Folder | Source | Backend commit |
| --- | --- | --- |
| `holding-setup/v1/` | Copied unchanged from CoverSaath `tests/fixtures/fe-contract/holding-setup/v1/` (written by the backend tests, task T11) | `ca327b174c8a656c8b6f9621abeb6bc5b5ec50f2` (branch `feat/t10-error-codes`) |
| `holding-setup/v2/` wait, confirm_policy, confirm_people | The v1 files above with only the contract NEW fields added (`version`, `holdingId`, `consent`, `edgeOptions` on the policy step, `page`/`suggestedRelation`/`ageBand`/`selfQuestion` on people items); response ids made plain strings | same |
| `holding-setup/v2/` declared-conditions, other-conditions, ready | **Contract-derived** (contract sections 6.1-6.3): no backend fixture exists yet (RM2.4). Replace by the backend copy when it lands. | none |
| `cover-profile/v1/` | **Contract-derived** (section 8.1): no backend fixture exists yet. | none |

The consent scope in `confirm-people-consent-needed.json` is the owner's answer to Q1 (FOR LEGAL REVIEW), served by the backend in
the real path; the app never holds a scope of its own.
