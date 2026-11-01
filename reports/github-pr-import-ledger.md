# PR Import Ledger — integration/import-all-github-prs

- **Base commit:** `8394ca7d` (origin/master) · **Original branch:** `master` @ `ddfbedb6498be7ad10194096c19ad50650f50cb5` (untouched/recoverable)

**Counts:** 76 PRs total · 38 already-integrated · 2 imported (#46, #69) · 10 superseded · 26 drafts pending author confirmation · 4 blocked on stacked base branch

## Imported PR detail

| # | Method | Source SHA | Conflicts | Result commit |
|---:|---|---|---|---|
| 46 | `git merge --no-ff 488e069` | `488e069` | `docs/TEST_CATALOG.md` → resolved by `node scripts/sync-test-catalog.mjs` regeneration | `e7537804` |
| 69 | `git merge --no-ff 7b14710` | `7b14710` | — | `50bba4be` |

## Full ledger (all 76)

| # | State | Disposition | Conflicts with master | Import result |
|---:|---|---|---|---|
| 1 | closed  | already-integrated | — | n/a (in master) |
| 2 | closed  | already-integrated | — | n/a (in master) |
| 3 | closed  | already-integrated | — | n/a (in master) |
| 4 | closed  | already-integrated | — | n/a (in master) |
| 5 | closed  | already-integrated | — | n/a (in master) |
| 6 | closed  | already-integrated | — | n/a (in master) |
| 7 | closed  | already-integrated | — | n/a (in master) |
| 8 | closed  | already-integrated | — | n/a (in master) |
| 9 | closed  | already-integrated | — | n/a (in master) |
| 10 | closed  | already-integrated | — | n/a (in master) |
| 11 | closed  | already-integrated | — | n/a (in master) |
| 12 | closed  | already-integrated | — | n/a (in master) |
| 13 | closed  | already-integrated | — | n/a (in master) |
| 14 | closed  | already-integrated | — | n/a (in master) |
| 15 | closed  | already-integrated | — | n/a (in master) |
| 16 | closed  | already-integrated | — | n/a (in master) |
| 17 | closed  | already-integrated | — | n/a (in master) |
| 18 | closed  | already-integrated | — | n/a (in master) |
| 19 | closed  | already-integrated | — | n/a (in master) |
| 20 | closed  | already-integrated | — | n/a (in master) |
| 21 | closed  | already-integrated | — | n/a (in master) |
| 22 | closed  | already-integrated | — | n/a (in master) |
| 23 | closed  | already-integrated | — | n/a (in master) |
| 24 | closed  | already-integrated | — | n/a (in master) |
| 27 | closed  | already-integrated | — | n/a (in master) |
| 30 | closed  | already-integrated | — | n/a (in master) |
| 33 | closed  | already-integrated | — | n/a (in master) |
| 34 | closed  | already-integrated | — | n/a (in master) |
| 35 | closed (draft) | duplicate-or-superseded | — | excluded (superseded) |
| 36 | closed  | already-integrated | — | n/a (in master) |
| 37 | closed (draft) | duplicate-or-superseded | apps/restaurant-web/src/main.ts, apps/restaurant-web/src/style.css | excluded (superseded) |
| 38 | closed  | already-integrated | — | n/a (in master) |
| 39 | closed  | already-integrated | — | n/a (in master) |
| 40 | closed (draft) | duplicate-or-superseded | — | excluded (superseded) |
| 41 | open (draft) | candidate—needs author confirmation (draft) | scripts/demo-e2e.mjs | not imported — draft, needs author confirmation |
| 42 | closed  | duplicate-or-superseded | apps/backend/monolith/src/server.ts | excluded (superseded) |
| 43 | open (draft) | candidate—needs author confirmation (draft) | scripts/demo-e2e.mjs | not imported — draft, needs author confirmation |
| 44 | closed  | already-integrated | — | n/a (in master) |
| 45 | open (draft) | candidate—needs author confirmation (draft) | scripts/demo-e2e.mjs | not imported — draft, needs author confirmation |
| 46 | open  | import | docs/TEST_CATALOG.md | imported → `e7537804` |
| 47 | closed  | already-integrated | — | n/a (in master) |
| 48 | closed (draft) | already-integrated | — | n/a (in master) |
| 49 | open (draft) | candidate—needs author confirmation (draft) | docs/openapi.json | not imported — draft, needs author confirmation |
| 50 | open (draft) | candidate—needs author confirmation (draft) | docs/TEST_CATALOG.md | not imported — draft, needs author confirmation |
| 51 | closed  | already-integrated | — | n/a (in master) |
| 52 | closed (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 55 | closed  | already-integrated | — | n/a (in master) |
| 56 | open (draft) | candidate—needs author confirmation (draft) | apps/backend/ws-gateway/src/gateway.ts, docs/TEST_CATALOG.md | not imported — draft, needs author confirmation |
| 57 | closed (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 58 | closed  | already-integrated | — | n/a (in master) |
| 60 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 61 | closed (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 62 | closed (draft) | duplicate-or-superseded | apps/buyer-mobile/src/domain/checkout.test.ts, apps/buyer-mobile/src/domain/checkout.ts | excluded (superseded) |
| 63 | closed (draft) | duplicate-or-superseded | apps/backend/monolith/src/server.ts, docs/modules/cart.md, packages/modules/cart/src/service.ts, packages/modules/cart/src/validators.ts | excluded (superseded) |
| 64 | closed (draft) | duplicate-or-superseded | apps/backend/monolith/src/server.ts, apps/buyer-mobile/.maestro/payment/run-upi-failed.sh, apps/buyer-mobile/src/components/BillSummary.test.tsx, apps/buyer-mobile/src/components/BillSummary.tsx, apps/buyer-mobile/src/domain/checkout.test.ts, apps/buyer-mobile/src/domain/checkout.ts, apps/buyer-mobile/src/screens/CheckoutScreen.tsx, apps/buyer-web/src/main.ts, docs/API.md, docs/API_CONTRACT_MATRIX.md, docs/STAGE1_CHECKLIST.md, docs/STAGE3_CHECKLIST.md, docs/modules/cart.md, docs/openapi.json, docs/openapi.yml, packages/api-client/src/index.ts, packages/modules/cart/src/index.ts, packages/modules/cart/src/routes.ts, packages/modules/cart/src/service.ts, packages/modules/cart/src/validators.ts, packages/modules/order/src/index.ts, packages/modules/order/src/order.test.ts, packages/modules/order/src/service.ts, scripts/demo-e2e.mjs | excluded (superseded) |
| 65 | closed (draft) | duplicate-or-superseded | apps/buyer-mobile/src/domain/checkout.test.ts, apps/buyer-mobile/src/domain/checkout.ts | excluded (superseded) |
| 66 | closed (draft) | duplicate-or-superseded | — | excluded (superseded) |
| 67 | closed  | already-integrated | — | n/a (in master) |
| 69 | open  | import | — | imported → `50bba4be` |
| 70 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 72 | closed (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 73 | open (draft) | candidate—blocked on stacked base (needs author confirmation; draft) | — | not imported — stacked base + author confirmation |
| 74 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 75 | closed (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 76 | open (draft) | candidate—needs author confirmation (draft) | apps/delivery-app/src/rider-labels.ts | not imported — draft, needs author confirmation |
| 77 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 78 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 79 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 80 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 81 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 82 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 83 | open (draft) | candidate—needs author confirmation (draft) | — | not imported — draft, needs author confirmation |
| 84 | closed (draft) | duplicate-or-superseded | — | excluded (superseded) |
| 85 | open (draft) | candidate—blocked on stacked base (needs author confirmation; draft) | — | not imported — stacked base + author confirmation |
| 86 | open (draft) | candidate—blocked on stacked base (needs author confirmation; draft) | — | not imported — stacked base + author confirmation |
| 87 | open (draft) | candidate—blocked on stacked base (needs author confirmation; draft) | — | not imported — stacked base + author confirmation |

## Dependencies map (import orderbasis)

1. Base branch `fix/test-catalog-date-determinism-master-2026-11-01` (superset of master) → then stacked chain **#85 → #86 → #87 → #73** (and superseded #84).
2. CI-repair cohort: #83 (base master) — cards for gateway build gate.
3. Auth hardening pair: #43, #45 (+#41) — share `scripts/demo-e2e.mjs` conflicts; import both together after conflict re-derivation.
4. Security/doc gates: #50 (TEST_CATALOG), #56 (ws-gateway scoping + entitlement revocation), #49 (openapi drift).
5. UX/workflows: #60 (picker workflow), #57, #75, #37→#87 alternatives.
6. Rider/COD wave (peer drafts): #74, #77, #78, #79, #80, #81, #82, #70.
7. Low-risk tail: #52 (needs confirmation vs stacked-base duplication), #61, #66→#86.

**All imports halted for open drafts pending explicit author confirmation — per stop-on-ambiguity constraint.**
