# PR #347 local verification — 2026-11-24 (re-verification)

**Status:** Partial

## Scope

Second exact-head verification after the PR advanced from `cb528a0b` to
`a3039fcc3dbc7e0053e0b900a9afc9b712fb8b46` (45 commits over `047ffb02`).
The first pass is preserved in git history (`cb528a0b`).

- **PR head verified:** `a3039fcc3dbc7e0053e0b900a9afc9b712fb8b46`
- **Base:** `047ffb02adeb9a75c930fd5476c0ae4ddfeb93e6` (current `master`)
- **Verification host:** local Linux worktree, Node v26.7.0, pnpm 10.33.0,
  PostgreSQL 17 and Redis 7 from `docker-compose.yml`

## CI status is not code evidence

Every GitHub Actions job for this head failed in 1–2 seconds with zero steps.
The check-run annotation states:

> The job was not started because recent account payments have failed or your
> spending limit needs to be increased. Please check the 'Billing & plans'
> section in your settings.

That is account billing, not a code result. All evidence below is local.

## Gate results

| Command | Exit | Result |
|---|---:|---|
| `pnpm install --frozen-lockfile` | 0 | PASS |
| `pnpm check:monorepo` | 1 → 0 | FAIL first: stale catalog + invalid `openapi.yml` + stale `openapi.json`; PASS after fixes |
| `pnpm typecheck` (root) | 0 | PASS |
| `pnpm build:packages` | 0 | PASS |
| `pnpm lint` | 0 | PASS, 0 errors / 306 warnings |
| `pnpm test` | 1 | 13 failed / 4134 passed / 1 skipped — all 13 pre-existing on base |
| `pnpm build` | 2 | stops only at `@faltu/buyer-mobile` (pre-existing AsyncStorage types) |
| `pnpm --filter @faltu/buyer-web build` | 0 | PASS |
| `pnpm --filter @faltu/delivery-mobile build` | 0 | PASS |
| `ALLOW_DEMO_SEED=yes pnpm test:integration` | 1 | 4 failed / 197 passed in 26 files (improved from 20 on the previous head) |

## PR-introduced blockers fixed during verification

Seven mechanical issues in the PR were fixed; none change production behavior
beyond the two documented code edits (lint cause attachment).

1. `docs/openapi.yml`: two unescaped apostrophes (`store's`, `store's`) made
   the file unparseable; doubled to `store''s`.
2. `docs/openapi.json`: regenerated so `/payments/methods` is present.
3. `docs/TEST_CATALOG.md`: regenerated for new payment/delivery tests.
4. `apps/buyer-mobile/src/state/CartProvider.tsx`: `preserve-caught-error`
   lint at two `throw new Error(...)` sites — added `{ cause: e }`.
5. `apps/buyer-web/src/checkout-payment-interaction.test.ts`: jsdom
   `process`/`node:fs` build failure — switched to `?raw` imports.
6. `apps/delivery-mobile/src/cod-collection-wiring.test.ts`: missing node
   types — added a `/// <reference types="node" />`.
7. Three source-contract assertions updated to the current guards:
   `checkout-address-gate.test.ts`, `CheckoutScreen.quote-recovery.test.ts`
   (two snippets).

`check:monorepo`, `typecheck`, `build:packages`, `lint`, buyer-web and
delivery-mobile builds all pass after these fixes.

## Remaining failures are pre-existing on base

The same commands on unmodified base `047ffb02` produce the same (or worse)
failures; this PR introduces no new unit or integration failures.

| Area | Failing tests | Same on base |
|---|---|---|
| `packages/modules/order/src/order.test.ts` | 11 | yes |
| `apps/supplier-web/src/session-recovery.test.ts` | 2 | yes |
| Integration: `journeys` (J1, J8, J10) | 3 | yes (environment/seed: `STORE_CITY_NOT_CONFIGURED`) |
| Integration: `lifecycle` (COD cancel) | 1 | yes (40 vs 41 stock count) |

Integration improved from 20 failures on the previous head to 4; the remaining
four are environment/seed dependent (store city not configured for checkout,
stock count), not PR regressions.

## PR change evidence

- 40+ files changed over 29 new commits since the last pass, focused on
  prepaid/COD/UPI payment safety, YouPI checkout guards, delivery cash/UPI
  collection, buyer-web/mobile tender UI and reconciliation docs.
- `docs/API.md`, `docs/API_CONTRACT_MATRIX.md` and `docs/openapi.yml` updated
  for `/payments/methods` and checkout quote safety.
- Unit and integration coverage for YouPI replay, concurrency, malformed
  envelopes, COD replay and historical ledger recovery pass in the guarded
  disposable database.

## Not verified / residual risk

- `pnpm verify` was not run end to end; `pnpm test --coverage` and
  `check:app-coverage` skipped while master stays red.
- `buyer-mobile` typecheck/build and its `test:tsx` unhandled error fail
  identically on base (AsyncStorage types, `HomeContext`).
- Cross-process stock/claim fencing, Redis lease loss, dispatch concurrent
  accept/decline and forced-shutdown recovery were reviewed only through unit
  and single-process integration tests.
- Automatic HARD-stock compensation remains unimplemented per the PR body.
- Deployment/rollback ordering and device/browser UAT were not run.

## Recommendation

Keep the PR as a draft until the deployment gate, independent domain-owner
review and the pre-existing master test debt are resolved. The fixes in this
verification are safe to keep; the remaining red checks are not attributable to
this PR's change set.
