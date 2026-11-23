# OpenCode PR verification merge — 2026-11-23

**Status:** Partial

## Scope

Verification record for the current local merge/cleanup working tree on branch
`chore/local-cleanup-sync-20261123`.

- **Revision verified:** `c17ee298d74b0c2d36d19cde04f7d48204400e5c`
- **Verification host:** local checkout, pnpm 10.33.0, Node v26.7.0
- **Commands run:** `pnpm check:monorepo`, `pnpm typecheck`, `pnpm build:packages`, `pnpm test`

## Gate results

| Command | Exit | Result |
|---|---:|---|
| `pnpm check:monorepo` | 0 | PASS (docs/API/env/workspace/agent checks green) |
| `pnpm typecheck` (root) | 0 | clean |
| `pnpm build:packages` | 0 | clean |
| `pnpm test` (root vitest) | 1 | 387 files / 3906 tests: 61 failed, 3844 passed, 1 skipped |

## Test failures

Failing test files:

- `apps/buyer-mobile`: `address-selection`, `checkout-address-recovery`, `favorites-cross-store`, `order-tracking-polling`, `product-detail-food`, `colorContrast`, `checkout-auth-continuation`
- `apps/buyer-web`: `cart-stock-trim`, `checkout-address-gate`, `delivery-location-ux`
- `apps/dark-store-mobile`: `role-recovery-regression`
- `apps/dark-store-web`: `main` (13 failures)
- `apps/picker-mobile`: `a11y-roles`, `picking`
- `apps/restaurant-web`: `partner-design-system`
- `apps/supplier-web`: `session-recovery`
- `docs/scripts`: `rea-harness-policy.test.mjs`
- `packages/modules/order`: `order.test.ts` (42 failures)
- `packages/utils`: `idempotency.test.ts`

Most failures are source-contract assertions and mock-count drift around the newer
add-items fencing/pending-mutation paths; they do not indicate a failed package
build or typecheck.

## Not verified

- `pnpm lint` (aborted with V8 heap out of memory)
- `pnpm verify` / full app builds
- Integration tests (`pnpm test:integration`)
- Device/browser UAT

## Recommendation

Do not treat this working tree as fully verified. Resolve the 61 failing unit tests
and the lint OOM before merge. Package build, root typecheck and monorepo checks
are green on this revision.
