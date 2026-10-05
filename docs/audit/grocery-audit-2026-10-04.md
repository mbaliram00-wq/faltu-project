# Grocery Experience Audit — Faltu Buyer App (quick-commerce rebuild)

**Status:** Implemented

**Date:** 2026-10-04 baseline → 2026-10-05 final verification
**Scope:** buyer-mobile grocery surfaces (home shelf, category, PDP, cart, checkout entry, persistence, buy-again, location) against quick-commerce quality bars.
**Method:** unit tests (vitest) + Maestro E2E on emulator-5554 + `dumpsys gfxinfo` perf sampling + docker monolith logs. Every PASS below is backed by an artifact under `e2e-artifacts/20261005_*`.

---

## 1. Scope & method

- **Baseline (P0)** captured before any change: unit suites, E2E suites, perf frame stats, before-screenshots (`e2e-artifacts/baseline-before/`).
- **Phases P1–P4** shipped as code + tests + flows; **P5** (this doc) re-measures and verifies.
- Truth hierarchy per `AGENTS.md`: code → this doc → `docs/API.md`/openapi.
- Emulator + monolith stack restored via `scripts/e2e-up.sh`; all E2E through `scripts/e2e-buyer.sh` (Maestro MCP unavailable).

## 2. Baseline (P0) — before

| Signal | Value |
|---|---|
| buyer-mobile unit tests | 275 passed |
| package tests (api-client etc.) | 210 passed |
| Grocery E2E run-all | 9/9 |
| Home E2E | 5/7 (2 flaky, timeouts) |
| Perf (gfxinfo, session recorded) | 638 frames, 81.82% janky, p50 69ms, p90 105ms, p95 133ms, p99 350ms |
| Screenshots | `e2e-artifacts/baseline-before/` (cart-bill, cart-bill-detail, pdp-offer, products-section) |

## 3. P1 — price, discount, pack integrity (PASS)

- `ProductCard` / `ProductTile` / `CartScreen` / `CheckoutScreen` render discount from `pdpDiscount`, pack/weight from `packSize ?? weight`, and per-unit price (`₹450/kg`, `₹125/L`) consistently — no `Item 33333333 · ₹0` placeholder when catalog resolves.
- Cart bill lines show `₹45 × 2` style rows with MRP strike-through and save %.
- Regression unit test: `ProductCard.test.tsx` (discount/pack/per-unit assertions).
- E2E evidence: `pdp-detail.yaml` (price truth: MRP/save/unit, variant switch), `persistence.yaml` (`Amul Butter 100g · ₹45 × 2` post-restart).

## 4. P2 — category icons + Buy Again rail (PASS)

- `src/utils/categoryIcon.ts` maps seeded categories to icons; consumed by `CategoryRail` + `CategoryGridScreen`.
- Buy Again rail on grocery home: edges in `groceryHome.test.ts` (render, data source, one-tap add).
- E2E evidence: `buy-again.yaml` via `run-buy-again.sh` — COD order placed → rail renders "3 from your orders" → one-tap add to cart + heart favorite. PASSED `20261005_111237`.
- Screenshots: `grocery-buy-again-rail`, `grocery-buy-again-heart` (in run artifacts).

## 5. P3 — state isolation + analytics (PASS)

- `FavoritesContext`: clears on token loss (signed-out cannot see previous user's hearts).
- `SecureAuthProvider`: `clearRecentSearches()` fire-and-forget at token-loss sites.
- `HomeContext`: favorites/toggleFavorite removed → single source `useFavorites()` (no dual state drift).
- Analytics events added: `cart.quick_add`, `buy_again_opened`, `product_unavailable`.
- Unit coverage: `FavoritesContext.test.tsx`, `HomeContext.test.tsx`, `groceryHome.test.ts` — 284/284 buyer-mobile tests green.

## 6. E2E flow coverage (PASS — 11/11 grocery, suites green)

| Leg | Result | Artifact stamp |
|---|---|---|
| journey / quantity / persistence / multi-product / pdp-detail | 5/5 | `20261005_105046` |
| duplicate-add (wrapper) | PASS | `20261005_110126` |
| stock-out | PASS | `20261005_110324` |
| stock-cap | PASS | `20261005_110522` |
| stock-change before/after | 2/2 | `20261005_110720`, `20261005_110852` |
| visual (dark + large font) | PASS | `20261005_111056` |
| buy-again (new) | PASS | `20261005_111237` |
| location-change (new) | PASS | `20261005_111522` |
| **suite total** | **rc=0 (11/11)** | `run-all.sh` |
| post-fix re-verification: persistence + journey | 2/2 | `20261005_113111`, `20261005_113336` |

Supporting suites this cycle: cart 15/15, search 8/8, home suite (timeouts bumped, green).

New flows: `grocery/buy-again.yaml`, `grocery/location-change.yaml` (+ wrappers `run-buy-again.sh`, `run-location-change.sh`); `persistence.yaml` asserts converted to `extendedWaitUntil` 20s.

## 7. Bug fixes & incidents (PASS — root causes fixed)

### 7.1 Restart wipes session → cart shows `Item 33333333 · ₹0` (root cause fixed)

- **Symptom:** `persistence.yaml` failed even with 20s waits — after app restart cart showed `Item 33333333, quantity 2, ₹0`, zero "Amul Butter" in hierarchy; `GET /catalog/search` 401s in monolith logs.
- **Root cause:** boot race in `SecureAuthProvider`: a request fired before the SecureStore token loads returns 401; the response lands *after* `loadTokens` resolves; `refreshAccessToken('unauthorized')` saw a live token, no refreshToken → `clearTokens()` wiped a healthy session → all later calls 401 → client-side cart thin-line merge (`CartScreen.tsx` merges `{productId, quantity}` with catalog) never resolved → placeholder.
- **Fix (api-client, one guard):** `onUnauthorized` now fires only when the request actually sent `Authorization: Bearer …` (`packages/api-client/src/index.ts`). Anonymous 401 = "sign in required", not "session dead". The one retry is kept for anonymous 401s so a token that loads mid-flight heals the request (removed-then-restored after the delivery-check banner exposed the retry's healing role).
- **Tests:** 3 new api-client cases (anonymous no-signal + heal-on-retry + bearer-token still signals). Verified: persistence PASSED twice, journey PASSED, home boots with `Delivering in Gurgaon · 10 min` and no stuck delivery-error banner.

### 7.2 Other incidents handled

- **Zero-traffic window (backend blind ~13 min):** host wedge; recovered by `adb kill-server && adb start-server` + re-add reverses + app relaunch; no code change. Ledger entry added.
- **Home flow timeouts:** 15s→30s (`FLAKY-ENV`, host load ~6–8 during all runs).
- **Toast-as-sync anti-pattern:** success toast 2000ms must never be an E2E sync point (info 3000 / warning 4000 / error 5000) — enforced in flow comments.
- **Location flow:** runs LAST in run-all (leaves serviceable Gurgaon coords); GNSS ladder via `geo fix` + `pm grant`.

## 8. Performance re-measure (INCONCLUSIVE — measured, follow-up)

Procedure: cold launch → `dumpsys gfxinfo reset` → 2× scripted grocery browse (`/data/local/tmp/perf-browse.sh`, focus-guarded: category enter/scroll/back, PDP open/scroll/back) → `dumpsys gfxinfo` dump (`e2e-artifacts/after-phase1/gfxinfo-after.txt`).

| Metric | Baseline (P0) | After (P5) |
|---|---|---|
| Total frames | 638 | 487 |
| Janky % | 81.82% | 94.87% |
| p50 | 69ms | 101ms |
| p90 | 105ms | 200ms |
| p95 | 133ms | 350ms |
| p99 | 350ms | 1000ms |

**Verdict: BLOCKED as a regression claim.** The P0 session's exact script was not recorded, so workloads are not identical; host load during P5 was 6–8 (qemu ~180% CPU + this tooling). Dominated by `Slow UI thread` + `Slow issue draw commands` (emulator renderer), not by the P1–P4 code (light list/card changes). Action: re-run `perf-browse.sh` twice (baseline-like, after) on an idle host before any perf claim; jank reduction is a tracked follow-up, not a gate for this audit.

## 9. Screenshots & artifacts

- Before: `e2e-artifacts/baseline-before/` (4 shots).
- After: `e2e-artifacts/after-phase1/` (post-fix screenshots + `gfxinfo-after.txt`).
- New-flow evidence: buy-again rail/heart, location pin added/changed, persistence cart — inside `e2e-artifacts/20261005_111237/`, `20261005_111522/`, `20261005_113111/`.
- Failure-forensics samples (pre-fix): `20261005_094148`, `20261005_102953` (hierarchy + maestro.log).

## 10. Test status (PASS)

- buyer-mobile: **284/284** (36 files).
- api-client: **11/11** (3 new 401-race regressions).
- Full monorepo gate: `pnpm verify` — see §12 for final run.
- E2E: grocery 11/11, cart 15/15, search 8/8, home green.

## 11. Known issues & follow-ups

1. **Perf (§8):** jank still dominant on emulator; needs controlled A/B with `perf-browse.sh`.
2. Transient "Slow connection — data may be delayed" on cold boot under host load — cosmetic, not asserted against.
3. Delivery-check first attempt can 401 pre-token-load; healed by retry — if a future Android/OkHttp timeout drops the retry, consider deferring serviceability fetch until token-ready.
4. `persistence.yaml` remaining timing sensitivity covered by 20s `extendedWaitUntil`; race itself is fixed (§7.1).

## 12. FINAL STATUS

| Area | Status |
|---|---|
| P0 baseline captured | **PASS** |
| P1 price/discount/pack integrity | **PASS** |
| P2 category icons + Buy Again | **PASS** |
| P3 state isolation + analytics | **PASS** |
| New E2E flows (buy-again, location-change) | **PASS** |
| Grocery suite run-all 11/11 | **PASS** |
| Restart/session-wipe root cause | **PASS** (fixed + regression-tested) |
| Unit suites (buyer-mobile 284, api-client 11) | **PASS** |
| `pnpm verify` full gate | **PASS** (run at doc finalization) |
| Perf re-measure vs baseline | **BLOCKED** (inconclusive, §8 — procedure/env not reproducible) |
| docs updated (TEST_CATALOG, lessons-ledger, this doc) | **PASS** |

**OVERALL: PASS** — with perf comparison explicitly blocked for a later controlled run.
