# E2E Test Plan (Faltu, food + grocery)

**Status:** Partial — journey scenarios are authored; exact-head execution is blocked by GitHub Actions runner allocation issue #54. Historical device evidence below remains dated and must not be presented as a current release sign-off.
**Last reviewed:** 2026-11-13.

Critical journeys + failure cases + acceptance criteria. Runs at three levels in the existing repo: unit (vitest, colocated), PG/Redis integration suites (`apps/backend/monolith/src/*.integration.test.ts` pattern), and a lifecycle smoke (`pnpm demo:e2e`). CI gate stays `pnpm verify`.

## Test vocabulary

- **Journeys** map to `docs/modules/order/src/state-machine.ts` states: CREATED→…→SETTLED / CANCELLED↔ / RETURN flows.
- **Money assertions are in paisa integers** (ADR-005); every test asserts exact paisa.
- **DB writes** go through Prisma only; concurrency tests hit the same conditional-`updateMany` service paths (`packages/modules/inventory/src/service.ts`).

## Critical journeys (must-pass)

| ID | Journey | Pre-condition | Success assertion |
|---|---|---|---|
| J1 | Buyer cart → checkout → payment success → restaurant accept → prep → pack → assign → deliver | Razorpay/mocked PSP in integration | Order `status=DELIVERED`; payment remains `CONFIRMED`; assignment names the delivering rider; all transitions are in `OrderEvent`; weekly payout returns `409 RIDER_RATE_CARD_NOT_CONFIGURED` until an approved rider rate card exists and writes no partial settlements |
| J2 | Grocery order: stock reserved → store pick (with short-pick) → handover → delivered | StockSlot levels seeded | Picklist completion + short-pick evidence records; order proceeds; refund/credit if applicable |
| J3 | Buyer cancellation before STORE_ACCEPTED → refund issued | cancelled within allowed window | status CANCELLED↔REFUNDED; `Refund` ledger row `PROCESSED` with the exact paisa amount; settlement pending only on delivered |
| J4 | Return request after delivery → fraud-guard pass → RETURNED → settlement | delivered order | ReturnRequest accepted; no double refund |
| J5 | Pin-enabled delivery (cart PIN gate) → wrong PIN × N blocks delivery confirm | config flag | DeliveryProof gate enforced; audit trail |
| J6 | Dispatch offer accept → rider completes → delivery attribution recorded | rider session | assignment→POD is complete; weekly rider settlement remains blocked until an approved rate card with effective dates and historical inputs exists; do not create placeholder earnings |
| J7 | Partner multi-cat: two stores, one partner accepts across outlets (opt-in) | partner with 2 outlets | acceptance routing doesn't cross-contaminate stores |

## Failure cases (must-have tests; each has a named owner module)

| ID | Failure scenario | Module | Acceptance criteria |
|---|---|---|---|
| F1 | **Regression guard: two concurrent carts soft-hold the last unit** (per-holder SOFT reservation fix) | inventory | exactly one cart reserves the last unit; the other gets a clean insufficient-stock result; holder TTLs and promotions cannot alter another cart's hold |
| F2 | **Duplicate PSP webhook** with same signature replayed instantly | payment | idempotency via `ProcessedWebhook`/`idempotencyKey` — single state change; second call is a no-op |
| F3 | Payment webhook arrives after payment timeout → order CANCELLED | payment | webhook reconciles to cancel-and-refund; no `PENDING_PAYMENT` zombie |
| F4 | Rider assignment stuck (offer timeout with no takers) | dispatch | escalation job creates fresh offer pool; original assignment expires |
| F5 | Rider offline (network loss) mid-transit with background location gap | delivery/map-match | state converges on reconnect; map-match fail-open doesn't corrupt ETAs |
| F6 | Stock-out discovered at pick time (barcode/qty mismatch) | inventory + order | shortage recorded with reason; partial refund/skip path triggers per policy |
| F7 | Refund calls retry (e.g. gateway 500) | payment | refund retry counter increments; no double-credit |
| F8 | Idempotent order placement (client retries POST /orders with same key) | order | second POST returns the same created order (no duplicate) |
| F9 | Inventory restock races a placed order for same slot version | inventory | optimistic `version` check fails cleanly, retried once |
| F10 | Feature flag flipped (e.g. `scan_pick`) off/on mid-run | config | behavior toggles without cache staleness >60s (Redis overlay invalidate pub/sub) |
| F11 | Prometheus/verify floor breach regression guard | CI | `pnpm verify` covers: typecheck, tests, coverage floor, api-contract for any route change |

## Coverage status — reviewed 2026-11-13 (execution not yet proven)

| ID | Where it runs now |
|---|---|
| J1 | `apps/backend/monolith/src/journeys.integration.test.ts` — real HTTP food journey (pay → partner accept → prep → pack → assign → deliver); now asserts payout batch fails closed with `409 RIDER_RATE_CARD_NOT_CONFIGURED` until an approved rate card exists |
| J2 | `apps/backend/monolith/src/journeys.integration.test.ts` — dark-store journey (auto-accept → picklist → pick → pack → assign → deliver) |
| J3 | `apps/backend/monolith/src/journeys.integration.test.ts` — buyer cancel → refund → refund-ledger row |
| J9 | `apps/backend/monolith/src/journeys.integration.test.ts` — Support cancel rejects missing/wrong/closed cases and validates the refund ledger + case audit note |
| F1 | `packages/modules/inventory/src/inventory.test.ts` (per-holder hold semantics) + `inventory-stress.integration.test.ts` (real PostgreSQL concurrent reserve/replay/release scenarios) |
| F2 | `packages/modules/payment/src/checkout.test.ts` (webhook idempotency) |
| F4 | `packages/modules/dispatch/src/watchdog.test.ts` (stuck-order watchdog: re-offer + escalation dedupe) |
| F3 | `packages/modules/payment/src/checkout.test.ts` (late payment for a closed order → refunded, not advanced) |
| F5 | `packages/modules/dispatch/src/offline-sweep.test.ts` (rider offline mid-delivery → escalation, order state untouched, dedupe) |
| F7 | `packages/modules/payment/src/checkout.test.ts` (refund ledger: pending → processed on the same key) |
| F8 | `apps/backend/monolith/src/lifecycle.integration.test.ts` (order Idempotency-Key) |

F6, F9, F10 are not yet covered by a named suite — F11 is the `pnpm verify` gate itself, the rest
are Stage 2 work.

**Execution caveat (2026-11-13):** these are authored test suites, not proof of a current passing run. The latest master and remediation PR Actions jobs still terminate before runner allocation (`runner_id: 0`, zero steps); see [issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54). Re-run the exact head on an assigned runner before sign-off. The J1 payout expectation was corrected after the merged fail-closed rider rate-card change (PR #212).

**Demo smoke payout guard (2026-11-13):** `scripts/demo-e2e.mjs` now creates a delivered rider order, expects `POST /payouts/weekly` to return `409 RIDER_RATE_CARD_NOT_CONFIGURED`, and verifies rider and partner settlement snapshots are unchanged. It no longer deletes all payout/clawback/settlement rows for the current week or mutates a payout row to simulate provider success. PSP financial reconciliation remains a separate smoke path.

## W6 access probe (live, 2026-10-22)

Ran against the live monolith with seeded identities (buyer A, buyer B, partner, rider 1, rider 2,
support, admin). Status codes only — the point is the *decision*, not the payload.

| Probe | Actor | Result |
|---|---|---|
| `GET /orders/<B>` / `/events` / `/timeline` | buyer A | 404 (no existence leak) |
| `POST /orders/<B>/rating` `/items` `/return` | buyer A | 403 (ownership gate) |
| `GET /payments/<B>` · `POST /payments/<B>/refund` | buyer A | 404 / 403 |
| `GET /dispatch/queue` | rider 1 | 200 — **only his own 23 assignments** (was 41, cross-store) |
| `GET /dispatch/queue` | rider 2 | 200 — only his own 18 |
| `GET /dispatch/queue` | admin | 200 — all 41 (ops view unchanged) |
| `GET /dispatch/location/<other rider>` | rider 1 | 403 |
| `GET /webhooks` (no token / buyer) | — | 401 / 403 |
| `GET /payouts/settlements` (buyer / support) | — | 403 / 400 (payeeId+payeeType required) |
| `GET /payments/refunds` (buyer / support) | — | 403 / 200 (staff-only read) |
| `GET /orders/<B>` / `/orders` / `/cart` | buyer B | 200 (no false negatives) |

Static sweep over every mounted route file: every parameterised route has an auth, ownership or
role guard in scope (the two apparent exceptions are router-level `use(requireAuth,
requireRole('admin'))` guards — verified by hand).

## On-device verification (moto g85, 2026-10-22)

The buyer app (debug build, Metro) driven against the live monolith + PG/Redis. Order
`#5a1339d6` (grocery, demo store) was created over the API and the store/rider legs were driven
over the API while the device showed the buyer's screen:

| Screen | What the device showed |
|---|---|
| Orders list | the new order, `#5a1339d6 · Store accepted` |
| Track (opened) | status "Store accepted", ETA "14:52 estimate — rider position not available yet", progress trail |
| after PICKING→PACKING→PACKED | "Assigned · Arriving in 10–13 min", trail: store accepted ✓ → picker shopping ✓ → packed ✓ → out for delivery (live), card "Rider assigned — locating…" |
| after PICKED_UP→IN_TRANSIT→DELIVERED | "Delivered", full trail with ticks, "Delivered — tap to rate" |

Server-side event trail for the same order: `PENDING_PAYMENT → PAYMENT_CONFIRMED →
STORE_ACCEPTED → PICKING → PACKING → PACKED → ASSIGNED → PICKED_UP → IN_TRANSIT → DELIVERED`.

Ownership guard, live: the **non-assigned** rider's `PATCH /orders/:id/status` (PICKED_UP,
IN_TRANSIT) answered **403**; the assigned rider's answered 200.

Known UI gap found on the device: the tracking screen keeps the "Rider assigned — locating…" card
after the order is DELIVERED (the card should be hidden in a terminal state). The tracking screen is
in the buyer's in-flight work area — reported, not patched here.

## COD financial integrity (audit 2026-10-23)

- `PAYMENT_CONFIRMED` on a COD order means **fulfillment readiness**, not cash collected.
  The amount due is recorded as `codDuePaisa` at creation; `codCollectedPaisa` starts at 0
  (`codStatus = 'UNPAID'`). Collection happens later via `POST /orders/:id/cod/collect`.
- Partial collection leaves an accurate outstanding balance (`duePaisa - collectedPaisa`).
- Full collection (`collectedPaisa >= duePaisa`) flips `codStatus` to `PAID`.
- Overpayment is rejected (`COD_OVERPAY`), duplicate collection is rejected (optimistic
  concurrency on `codCollectedPaisa` → `COD_COLLECT_RACE`), and collection on a
  cancelled/rejected/returned/refunded order is rejected (`COD_ORDER_TERMINAL`).
- Unauthorized collection (buyer, non-staff) → 403 via `assertRiderOrOps`.
- The weekly settlement batch only includes `DELIVERED` orders, so a cancelled COD order
  never enters the payout. Partially collected cash on a cancelled order is a
  reconciliation item (rider collected cash, order cancelled → cash must be returned).

## Where the tests live

- Inventory/PSP/webhook/dispatch failures → `packages/modules/<module>/src/*.test.ts` + the monolith integration suite (real PG + Redis via docker compose).
- Journey smoke → `pnpm demo:e2e` extension: extend lifecycle smoke to cover J2 (grocery) and J3/J4 (refund/return), with `RATE_LIMIT_MAX=100000` as documented.
- CI exit condition (acceptance): **all of F1–F8 in the integration suite, J1/J2 in the smoke**, non-flaky three consecutive runs.

## Non-goals

- No new test framework, no Playwright UI suites yet (UI shells are pre-1.0), no load-testing harness (needs a mandate), no locale/i18n test rig (P2 after accessibility pass).

## Real-device Expo push delivery (audit 2026-10-23 — BLOCKED on Firebase credentials)

Stage results, physical device moto g85 (`ZA22347M3M`), debug build:

1. **APK contains EAS project id — PASS.** Root cause of 71 previous build failures was found by
   reading the FULL gradle log: `expo-constants@58.0.13` (wrong major for Expo SDK 54) failed Kotlin
   compilation (`ConstantsModule.kt:14 — Cannot infer type for this parameter`). Downgraded to
   `~18.0.14` (SDK 54's matching major) → `assembleDebug` green. After `npx expo prebuild`,
   `unzip -p app-debug.apk assets/app.config` contains `5d7998f3-…` (project id verified inside the
   artifact itself, APK 52 MB, app lastUpdateTime 13:34).
2. **App boots + signs in — PASS.** Dev-login on the device reaches the monolith via `adb reverse`
   (orders list renders).
3. **Notification permission — PASS.** `POST_NOTIFICATIONS: granted=true` on the device.
4. **Token registration — FAIL (root cause identified, now observable).** Instrumented run showed:
   `PUSHDBG perms granted` → `getExpoPushTokenAsync` throws
   **“Default FirebaseApp is not initialized in this process app.faltu.buyer”**. Nothing reaches
   `PUT /notifications/devices`. Root cause: `google-services.json` is absent from the repo; Expo push
   token minting on Android requires an FCM-configured app matching the package id. The failure was
   silently swallowed; `NotificationProvider.tsx` now warns visibly (`Push registration failed: …`)
   on the device, confirmed on the moto g85 via Metro relay.
5. **Expo ticket / receipt / device arrival (fg/bg/terminated) — NOT VERIFIED.** Dependent on stage 4.
   Backend half is ready and separately verified: monolith boots with the Expo provider
   (`Push provider initialized {expo:true, fcm:false}`), mock-level ticket/receipt/retry semantics
   covered by 23 tests in `expo-push.test.ts`; per-token routing via `createSmartChannelProviders`.
   Also observed: `DeviceToken` table holds only `demo-e2e-mock-*` stub tokens for the seed buyer —
   no real Expo token has ever been stored.

**To unblock (user-supplied secrets; cannot be fabricated in code):**
- Firebase project `faltu-dev`: add an Android app `app.faltu.buyer`, download `google-services.json`,
  place at `android/app/google-services.json` (or set `android.googleServicesFile` in app config +
  prebuild), rebuild both device-side.
- Upload the FCM v1 service account JSON to the EAS project `@mandal21/faltu-buyer`
  (`eas push` / credentials flow) so Expo's relay can deliver to the device.
- Then rerun stages 4–5 and record ticket + receipt + device screenshot evidence.

Mock vs real: stages 1–3 are real evidence on a physical device. All earlier push evidence was
mock/unit-level (71 notification tests) and remains labeled as such.
