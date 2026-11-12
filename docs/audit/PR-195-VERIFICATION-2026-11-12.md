# PR #195 verification — `feat/swiggy-inspired-food-ux-2026-11-12`

**Status:** Historical (verification record for draft PR #195)
**Last updated:** 2026-11-12
**Scope:** PR #195 only — `apps/buyer-mobile` (11 source/test files, 2 Maestro flows, 5 docs).
**Revisions:** PR head `0df723a3` (branch `origin/feat/swiggy-inspired-food-ux-2026-11-12`);
merge-base `e3a01349` = `origin/master` head (branch is 0 behind / 68 ahead of master).
**Verification host:** local checkout, `pnpm 10.33.0`, Node v26.7.0, Android AVD `faltu`
(API 37 image), Docker Postgres `:5434` + Redis `:6379` (demo DB `faltudb_demo`).

## Verdict

**Not merge-ready.** Two mechanical gate failures, both introduced by the PR, plus one
product claim that the current backend cannot satisfy.

GitHub Actions on the PR is useless as evidence: 22 of 23 checks fail, every job dies in
≤2s with zero steps (the repo's known billing/runner failure, `docs/audit/lessons-ledger.md`).
Everything below is local evidence.

## Commands run (worktree `/home/bali/faltu-verify/pr-195`, PR head)

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile` | 0 | packages + prisma client generated |
| `pnpm build:packages` | 0 | required first: app `tsc` resolves `@faltu/*` from `dist/` |
| `pnpm --filter @faltu/buyer-mobile build` (`tsc --noEmit`) | 0 | app typecheck clean |
| `pnpm typecheck` (root) | 0 | clean |
| `pnpm --filter @faltu/buyer-mobile test` | **1** | **6 failed files** (see B1) |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | 0 | 14 files / 120 tests pass |
| `pnpm test` (root vitest) | 0 | 318 files / 3379 tests pass |
| `pnpm lint` | 0 | clean |
| `pnpm check:workspace` | 0 | clean |
| `pnpm check:api-contract` | 0 | clean (FAIL=0, WARN=2) |
| `pnpm check:docs` | **1** | **TEST_CATALOG stale** (see B2) |
| `scripts/e2e-buyer.sh .maestro/home/home-render.yaml` + `home-nav.yaml` | 1 | environment-blocked (E4) — identical failure on master |

## Blockers

### B1 — four new test files fail the Mobile CI unit-test command

`cd apps/buyer-mobile && pnpm test` (exactly what `.github/workflows/mobile-ci.yml`
runs) fails on:

- `src/components/RestaurantCard.test.ts`
- `src/screens/checkout-address-recovery.test.ts`
- `src/screens/product-detail-food.test.ts`
- `src/screens/restaurant-detail-availability.test.ts`

All four fail with `TypeError: The URL must be of scheme file` at
`readFileSync(new URL('./X.tsx', import.meta.url), 'utf8')`.

Cause: `apps/buyer-mobile/vitest.config.ts` sets `environment: 'happy-dom'`, where
`import.meta.url` is not a file URL. Source-grep tests need the node environment
pragma — the repo already has the pattern in
`apps/buyer-mobile/src/screens/HomeScreen.layout.test.tsx`:

```
// Source-grep test only (reads HomeScreen.tsx; no DOM needed).
// @vitest-environment node
```

Fix: add `// @vitest-environment node` to the top of each of the four new files.

Note the trap: the **root** `pnpm test` passes, because the root `vitest.config.ts`
uses the default node environment. Only the per-app command (and therefore CI) fails.
Root suite on the PR head: 318 files / 3379 tests pass.

Baseline on `origin/master` (`e3a01349`), same command: 2 files already fail
(`src/screens/order-tracking-polling.test.ts`, `src/screens/product-detail-request.test.ts`)
for the same reason — pre-existing master debt, not introduced here. The PR adds four
more to that set.

### B2 — `pnpm check:docs` fails on a stale test catalog

```
FAIL  Stale — run: node scripts/sync-test-catalog.mjs
```

The PR adds 6 test files and 1 modified test file but does not regenerate
`docs/TEST_CATALOG.md`. Fix: run `node scripts/sync-test-catalog.mjs` in the same change
(already a promoted rule in `docs/audit/lessons-ledger.md`).

## Product-truth findings (non-blocking, but the PR body overstates)

### O1 — the new dish metadata never renders; the backend does not supply it

The PR body claims "Food Product Detail detects restaurant stores and shows
backend-supplied serving/spice/meat metadata". The catalog read path does not select
those columns: `getProductById` in `packages/modules/catalog/src/service.ts` selects
`id … veg` only, and `packages/modules/catalog/src/index.ts` of `@faltu/api-client`
declares `servingInfo / spiceLevel / meatType` on the Product type without the server
ever sending them.

Live proof against the running demo backend (`GET /products/:id` with a buyer token):

```
keys: id,storeId,name,description,pricePaisa,category,imageUrl,brand,packSize,unit,
      mrpPaisa,images,variantGroupId,variantLabel,veg,available
servingInfo: undefined spiceLevel: undefined meatType: undefined
```

The Prisma columns exist (`Product.servingInfo / spiceLevel / meatType`), and the write
path validates them, so the gap is the read projection only. Either expose them in the
catalog read path (server change — needs the catalog owner) or drop the block and the
claim. As shipped, the new PDP block is dead UI.

### O2 — "Closed" is rendered for PAUSED / BUSY / SCHEDULED intake

`setStoreIntake` in `packages/modules/catalog/src/service.ts` stores
`isOpen = mode === 'OPEN'`, so `PAUSED`, `BUSY` and `SCHEDULED` all reach the client as
`openNow: false`. `RestaurantCard` and `RestaurantDetailScreen` now render that as
"Closed" / "Closed · Opens HH:MM". A paused or scheduled store is not a closed store.
`Store.intakeMode` and `Store.intakeResumeAt` are already in the API payload and are
not used by the new tri-state resolver.

### O3 — the spotlight slide still prints a city-anchor ETA

`HomeScreen` "Restaurant spotlight" subtitle prints `topStore.slaMinutes ?? etaMinutes`
with the "N min" suffix. `slaMinutes`/`etaMinutes` are store **city-anchor** values, not
an address promise. The updated docs say so, but the visible string can still read as a
delivery promise for that restaurant.

### O4 — free-delivery filter operates on city-anchor values

`foodFilters.ts` now correctly excludes stores whose fee is unknown (the previous
`?? 0` treated a missing fee as free). `deliveryFeePaisa` and
`freeDeliveryAbovePaisa` are city-anchor fields (`packages/api-client` `Store`), shared
by every store in a city, so the filter is a city-level fact, not a per-store one.

## What the PR gets right (verified against source)

- `Store.openNow` is server truth: `attachStoreMeta` computes
  `base.isOpen === false ? false : fulfillment.openNow`, with `fulfillment.openNow`
  derived from the store's city anchor on the server clock
  (`packages/modules/catalog/src/service.ts`). The PR's removal of the
  `LocationContext.delivery.openNow` override in `HomeScreen` and
  `RestaurantDetailScreen` matches that authority.
- Unknown availability stays neutral (`unknown` → "Availability unconfirmed",
  `RestaurantCard`), confirmed closed is dimmed but still navigable.
- `GET /stores` is a global directory with no buyer-coordinate filter — the
  "Restaurants on Faltu" / "Grocery stores on Faltu" / "N listed" copy is truthful.
  `StoreDetailScreen` does run a store-scoped `checkServiceability`
  (`apps/buyer-mobile/src/screens/StoreDetailScreen.tsx:107`); Food
  `RestaurantDetailScreen` does not — the docs record that gap.
- `GET /stores/:storeId/products/:productId/addons` exists and returns only
  `active` add-ons for buyers (`packages/modules/catalog/src/routes.ts:1611`); the new
  food-only add-on fetch and stale-selection clearing are correct.
- Checkout read failure now leaves serviceability **unknown** (not "out of range") and
  adds a retry. Payment still fails closed: `checkoutBlocked` returns true unless
  `serviceable === true` (`apps/buyer-mobile/src/utils/checkoutGate.ts:43`).
- Docs updates (`FOOD_HOME.md`, `GROCERY_HOME.md`, `RESTAURANT_DETAILS.md`,
  `STORE_DETAILS.md`) state the real limits and match the code read above.

## Environment findings (pre-existing; they hide PR signal)

- **E1 — CI cannot gate anything.** Every job on PR #195 fails in ≤2s with zero steps
  (billing/runner). Same on master.
- **E2 — `make dev` is broken.** The Makefile and `docs/SETUP.md` document
  `make dev` → `pnpm eco dev`; pnpm 10.33 has no `eco` command
  (`ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL Command "eco" not found`).
- **E3 — `.env` cannot be sourced.** The repo `.env` contains the placeholder
  `RAZORPAY_WEBHOOK_SECRET=<your-webhook-secret>` (line 59). `source .env` aborts
  there, so every variable after line 59 is lost — including `AUTH_DEV_LOGIN=1`
  (line 93), which makes `POST /auth/dev-login` 404. The monolith must be started
  with the file parsed as `KEY=VALUE` (or `node --env-file`), not `source`d.
- **E4 — buyer Maestro flows cannot authenticate on the `faltu` AVD.**
  `expo-secure-store` persists nothing there (no SecureStore preferences file and no
  `faltu_auth_token` anywhere in the app sandbox), so `setToken` never completes and
  every app request goes out unauthenticated — the server logs 401 for `/stores`,
  `/orders`, `/me`, `/config/cities` while `POST /auth/dev-login` returns 200.
  Result: the app renders the guest empty state ("Set a delivery location to check
  delivery availability") and both changed flows fail at the first grocery assertion
  ("Shop by category"). **Identical failure on master** (`e3a01349`, same emulator,
  same backend), so this is not a PR regression — but it means the PR's two Maestro
  flows are **unproven on any device** from this environment. They need a device where
  SecureStore works (the physical phone used in earlier sessions) before the PR is
  called merge-ready.
- **E5 — demo DB drift.** The local demo DB is behind the Prisma schema; the outbox
  worker fails every ~2s with
  `Invalid prisma.$queryRaw() invocation: column "lockedUntil" does not exist`
  (`RefundOrderOutbox.lockedUntil`).

## Not verified

- No device run of the two changed Maestro flows (environment-blocked, E4).
- No physical-device / TalkBack / font-scale / low-end-Android check.
- No Android release build of the PR head; the device run used the existing debug APK
  (`apps/buyer-mobile/android/app/build/outputs/apk/debug/app-debug.apk`, built from
  the main worktree) with the PR JS served by Metro — native code is unchanged by the PR.
- GitHub Actions job-level results (no step logs exist — infra failure).

## Recommended merge gate for the PR author

1. Add `// @vitest-environment node` to the four new source-grep test files.
2. Run `node scripts/sync-test-catalog.mjs` and commit `docs/TEST_CATALOG.md`.
3. Decide on O1: expose `servingInfo/spiceLevel/meatType` in the catalog read path
   (server change, catalog owner) or remove the block and soften the PR-body claim.
4. Re-run the two changed Maestro flows on a device where expo-secure-store persists
   (physical phone), then move the PR out of draft.
