# Faltu Recommendations (prioritized)

**Status:** Historical — superseded 2026-10-22. Code wins over this file.
Restriction: **Food Delivery + Grocery/Quick Commerce only.** Nothing here is "because Swiggy has it" — each item maps a Swiggy-evidenced operational need to a Faltu-file-anchored gap. Prerequisites/risks/ACs noted per item.

> **Do not treat this as the open build list.** Landed since this was written:
> R1 per-holder SOFT holds, R2 `assertLivePspInProduction` boot throw, R4 `Refund`
> ledger + `GET /payments/refunds`, R6 stuck-dispatch sweep, R7 support-gated
> refunds + case state machine, J1–J3 journey suites. R3 (Prisma enums) evaluated
> and skipped — no status writer bypasses the TS state machine. Still open as
> product decisions, not defects: R5 Android full-screen-intent half (needs a real
> FCM project — the R5 FCM-high-priority leg already ships), R8 scan-pick (blocked:
> no barcode data), R10–R13. Anti-recommendations below remain binding.

## P0 — correctness & safety (do first)

### R1. Fix cart-hold collision in inventory SOFT reservations
- **Problem:** `StockSlot` SOFT holds are unique per `(storeId,productId,status)` — two shoppers holding the same product **share one row**; one checkout/promote path can destroy the other's hold or block it; `reservedUntil` TTL semantics get corrupted under load.
- **Recommendation:** make SOFT holds per-reservation rows (new column `reservationId`/`customerId` in unique key, or a separate `StockHold` table), promote SOFT→HARD per-row atomically; keep HARD reserve in its existing conditional-transaction path.
- **Files:** `packages/db/prisma/schema.prisma` (StockSlot/@unique), `packages/modules/inventory/src/service.ts`.
- **Input from:** gap matrix row 2; Swiggy shows live-store `short/damage/rejection` states but nothing rescues a broken hold ledger.
- **Acceptance:** staging integration test that starts two carts adding the last unit of an SKU simultaneously, then checkouts one → exactly one harder reservation, other released cleanly; `pnpm test:integration` green.
- **Risk:** migration on existing SOFT rows — do expand/contract per docs/DATA_MIGRATION.md.

### R2. Prod must not run the mock PSP
- **Problem:** `mock-psp.ts` is the default checkout path whenever `RAZORPAY_KEY_ID/SECRET` are absent. A deploy without creds silently accepts "payments" that don't exist.
- **Recommendation:** at boot, if `NODE_ENV=production` (or a `PAYMENT_PROVIDER=mock` allow-env absent), **cryptistically refuse order placement** (500 + alert log) until a real provider is configured; also add a startup self-check writing a structured log line "PSP=live|mock".
- **Files:** `apps/backend/monolith/src/server.ts` (provider wiring L1228–1239, disableClientConfirm L1296), `packages/modules/payment/src/*`.
- **Acceptance:** boot in prod-mode without creds fails healthcheck; with creds, `disableClientConfirm` stays true and webhook replay is idempotent — add a duplicate-webhook integration test (same HMAC body twice → single Payment mutation).

### R3. Give order/payment statuses a DB-level contract
- **Problem:** zero Prisma enums — `Order.status` etc. are free strings; the TS state machine is the only guard. Any direct write or future repo bypasses it silently.
- **Recommendation:** introduce Prisma enums for `Order.status`, `StockSlot.status`, `ReturnRequest.status` (matching current literal sets exactly), generated via expand/contract migration. TS state machine remains the transition authority.
- **Acceptance:** inserting an invalid status via Prisma fails; `state-machine.test.ts` passes unchanged; `pnpm verify` green.

## P1 — core marketplace reliability

### R4. Refund ledger as first-class data
- Problem/gains per matrix row 4. Add `Refund` model (paisa amounts, gateway refund id, attempt count, reason code, `Payment` FK); refund-engine writes rows; settlement report joins ledger. **AC:** refund evidence for any payment queryable; finance report test.

### R5. Partner push that actually wakes a logged-out restaurant app
- Swiggy devotes alarm/overlay/ringtone infrastructure to order acceptance; Faltu currently has an Expo restaurant shell with no alarm posture. Add FCM **high-priority** + Android full-screen-intent/alarm-channel for `ORDER_RECEIVED`/`ORDER_CANCELLED`/`PREP_DELAYED` events. **AC:** opened-order alert fires with app backgrounded on Android 13+; integration test covers channel routing via `notification` module providers.

### R6. Dispatch stuck-assignment watchdog
- Matching is strong; recovery is thin: sweep job that re-offers/escalates assignments stuck > `X` min in non-terminal states; batch timeout regression test. **AC:** seeded stuck offer resolves via escalation path (`escalation.test.ts` extended).

### R7. Support case = state machine + refunds linkage
- `SupportCase` exists; give it statuses/case-type, link to returns/payment rows so refunds flow with case context. **AC:** creating a case from a failed delivery auto-links order evidence.

### R8. Scan-first picking MVP for dark-store online
- Swiggy's comparator store ops are scan/photo-QC-first. Faltu: keep list-picker (phase 1) but add barcode confirm per line + expiry/quantity photo when handling **long-shelf-life SKUs**; publish behind feature flag `scan_pick`. **AC:** picker-web can submit pickline with scan payload + photo proof; short/damage path has reason codes; pick accuracy logged per picker.

## P2 — operational efficiency

### R9. Cycle-count & shrink report over `InventoryAdjustment` (reason codes + deltas, per-store).
### R10. Attendance gate: staff check-in (location-less simple clock-in acceptable) before pick/dispatch matching eligibility.
### R11. POD capture standard: photo crop/format spec for `DeliveryProof`; reuse in dispute defense.
### R12. Kill doc drift: fix `IMPLEMENTATION_STATUS.md` temporal-worker claim, AGENTS.md module count (23), add `pnpm check:docs` assertions for package lists.
### R13. Consent ledger + user data-sharing settings surface (Swiggy has explicit consent activities; Faltu has `compliance` module already mounting).

## P3 — optional differentiation (explicitly deferred)

- Membership/tier engine (One/BLCK analog) — only after refund/dispatch lexionics are done.
- Self-serve ads screen for partners (`ads` module exists).
- Content commerce (reels) — **recommended: do not build** without a mandate.
- Multi-rail payment breadth (UPI mandate etc.) behind feature flags.

## Anti-recommendations

- Do NOT clone Dineout/Scenes/events, train food, B2B distribution, Pyng/Minis/Genie/SNACC analogs — dead or divested at Swiggy; no Faltu mandate.
- Do NOT adopt a "separate store ops app" architecture until Faltu's store volumes justify it — the existing web consoles + one Expo shell cover the same loop with less surface.
