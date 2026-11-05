# Phase 6 — Support Financial Action Safety Audit

**Audit date:** 2026-11-05  
**Base:** `master` at `5490edae577d51c457a935b0632a4563fd7ddb2c`  
**Scope:** Trace Admin, Support and Picker high-impact action descriptors from UI handlers through API clients to backend routes, policy checks and mutation services. Source review only; runtime behavior is not claimed without executed tests.

## Executive summary

This PR now addresses the identified Support refund/cancellation policy gap:

1. Support Web manual refunds send a linked case ID only when the selected case is refund-intent, linked to the exact order and payment buyer, not rider-owned, and OPEN or RESOLVED.
2. Support Web and Support Mobile cancellation requests pass the selected linked case ID to the dedicated `POST /orders/:id/cancel` route.
3. The backend preflights the case before Support cancellation. At the automatic-refund boundary, the payment service revalidates the case under the shared advisory lock and commits a durable PENDING refund claim before provider I/O.
4. If the case becomes invalid between preflight and the durable claim, the order can remain cancelled but the response explicitly reports `refund.paymentStatus = REFUND_BLOCKED`; it does not claim money was returned. Once the claim exists, status/intent mutation is blocked until reconciliation/audit completes.
5. Support cannot use generic `PATCH /orders/:id/status` to cancel, even for a same-status replay. Support cancellation must use the dedicated route so the refund outcome is visible.
6. Generic `REFUNDED` status mutation remains prohibited; payment and inspected-return workflows own that financial transition.

The client-side checks improve the workflow but are not authorization boundaries. The monolith's server-side checks are authoritative.

## 1. Shared R7 policy

`packages/modules/payment/src/service.ts` now exports `assertSupportRefundCaseAllowed`, reused by both the explicit payment-refund route's injected gate and support cancellation. It rejects:

- missing cases;
- any intent other than `refund`;
- any status other than `OPEN` or `RESOLVED`;
- a missing, unlinked, or different `orderId`;
- a case owned by a different buyer or a rider-owned case.

The order ID must exactly match the payment's order ID. A resolved case with no order link is not accepted.

## 2. Support cancellation — server-side path fixed in this branch

### Dedicated route preflight

`POST /orders/:id/cancel` now accepts optional `caseId`. For a support actor, it fails closed if the monolith policy dependency is not configured. The monolith preflight requires and validates a case when the order has a `CONFIRMED` payment. This case requirement remains in force even when the automatic-refund feature flag is off; the flag controls whether money moves, not whether the cancellation has an auditable authorization.

### Durable authorization claim at the refund boundary

The order service carries the authenticated actor role and case ID into `onOrderCancelled`. For a confirmed payment, the monolith callback invokes `markRefunded` with the shared Support refund gate. Inside a short Support-module transaction, the server locks the exact case, re-reads it, validates refund intent/status/order/buyer ownership, and commits a `PENDING` refund-ledger row containing `supportCaseId` and the provider idempotency key.

The transaction then releases its database lock before the PSP request starts. This is intentional: the database transaction must not remain open across network I/O. Instead, the durable `PENDING` ledger claim blocks status/intent changes even after the advisory lock is released.

If the case becomes invalid before the claim is written:
- no provider refund request is sent;
- the order cancellation may already be recorded;
- the callback returns `REFUND_BLOCKED` with zero refund amount and no ledger status;
- Support Web and Mobile show the blocked refund outcome rather than claiming money was returned.

If a refund claim already exists, a concurrent case close/reclassification is rejected with `REFUND_RECONCILIATION_REQUIRED`.

### Generic status route

Support `PATCH /orders/:id/status` requests to `CANCELLED` are rejected before same-status replay. This prevents the generic route from bypassing the dedicated cancellation response, including when the order is already cancelled. Other roles retain their prior status-transition rules.

### Other cancellation actors

Buyer, merchant, manager, admin and system cancellation paths retain their existing role-specific behavior. The R7 linked-case requirement is applied to Support-initiated cancellation refunds; merchant/admin/system cancellation flows are not silently converted into Support actions.

## 3. Support clients

### Support Web

- The existing refund helper accepts only a refund-intent case linked to the exact order and in OPEN/RESOLVED state.
- Manual refund sends `{ caseId }` to the payment endpoint.
- Order lookup fetches up to 200 cases for that exact order through `GET /support?orderId=...`; the operator must explicitly select a matching OPEN/RESOLVED refund-intent case (no implicit auto-selection).
- Paid-order cancellation requires a matching selected case and sends that ID to `POST /orders/:id/cancel`.
- Starting a new order lookup clears the previous order/payment/case context; failed case lookups disable the paid-order cancel action until retried.
- The combined cancel/refund shortcut remains removed.
- Mutation success is distinguished from refresh failure; UI copy reports the returned payment status rather than optimistically claiming the refund completed.

### Support Mobile

- The Orders screen reads payment status with the order and fetches cases for the exact selected order (`orderId`, limit 200) for confirmed payments and already-refunded payments that may need Support audit repair.
- Missing payment (404) does not require a refund case; payment lookup errors fail closed. A loading indicator and error/retry state are shown, and paid-order cancellation remains disabled until case lookup completes.
- The operator selects the case; cancellation sends its ID through the API client.
- The confirmation sheet and in-flight guard prevent accidental dismissal and duplicate requests.
- The response distinguishes `REFUND_BLOCKED`, `PENDING`, `FAILED`, `PROCESSED`, unknown refund outcomes, and refresh failure; the ledger result is preserved even when the subsequent order refresh fails.

## 4. Generic REFUNDED status — protected

The generic `PATCH /orders/:id/status` route rejects a new `REFUNDED` transition for every role. `REFUNDED` has been removed from Support's generic transition allow-list. The payment and inspected-return flows continue to own the financial transition, ensuring the order cannot be marked refunded without using the corresponding payment/return workflow.

## 5. Support Mobile settlement — fixed in this branch

Previously, Support Mobile called `api.settleOrder` directly. It now uses the existing `SETTLE_ORDER` action descriptor and explicit confirmation, blocks duplicate submissions and dismissal while in flight, reports the server-returned order status, and distinguishes a failed refresh from a failed settlement request.

## 6. Admin and Picker

- Admin Mobile already centralizes mutations through `useAdmin.request()` and `confirm()`, with an in-flight guard and post-mutation refresh.
- Picker Mobile already uses `usePicker.request()` and `confirm()` with an in-flight guard. Its confirmation rules are intentionally specific to picking, shortfalls, substitutions and restock; they should not be replaced with a universal Support/Admin action model.

## 7. Regression coverage authored (not executed)

- Payment policy helper: valid OPEN/RESOLVED exact-order case; missing case; non-refund intent; CLOSED/unknown state; mismatched and unlinked order.
- API client: manual refunds include a provided case ID while preserving body-less admin calls; cancellation sends the linked case ID to the dedicated POST endpoint; order-scoped Support case lookup uses the `orderId` query.
- Support route: valid order UUID is passed to the exact-order query; malformed, blank and invalid values return 400 before the service query.
- Refund repository: audit repair accepts legacy unlinked ledger rows only when the stored reason explicitly names the exact `Support case <id>` or `Support cancellation case <id>`; unrelated Admin/system refunds are not eligible.
- Support Web helper: matching OPEN/RESOLVED case accepted; wrong order, other intent, CLOSED, missing and unlinked cases rejected.
- Payment route: Support must supply `caseId`; Admin/system callers cannot attach `caseId` and accidentally create a Support-authored audit message.
- Order service: cancellation forwards actor role and case ID into the automatic-refund callback.
- Order route: Support POST cancellation requires the case-aware preflight; generic Support PATCH cancellation is rejected, including a same-status replay.
- Generic REFUNDED route: support/admin attempts are rejected without an order transaction or event write.
- Monolith J9 integration journey: missing, wrong-order, wrong-intent and CLOSED cases are rejected before order/payment mutation; valid RESOLVED case cancels, writes a refund ledger row, and records the Support audit message. The second linked order is then cancelled using its own case.
- Existing action-safety tests cover Support Mobile settlement confirmation descriptors.

## 8. Durable Support refund authorization and reconciliation

The former route-preflight-plus-second-read design left a time-of-check/time-of-use gap. This branch replaces that with a PostgreSQL advisory lock plus a durable ledger claim.

### Claim/write protocol

1. Manual Support refunds and Support cancellation auto-refunds call the same `SupportRefundGate`.
2. The Support module opens a short Prisma transaction (maxWait 5 seconds, transaction timeout 10 seconds), takes `pg_advisory_xact_lock(19007, hashtext(caseId))`, re-reads and validates the case, then writes/reuses a `PENDING` Refund row with the exact `supportCaseId`, payment/order/amount, actor and idempotency key. The claim commits before provider I/O.
3. The PostgreSQL transaction lock is released before Razorpay is called. **The DB transaction is not held open during the PSP request.** A durable `PENDING` row protects the authorization after the lock releases.
4. Support `updateCase` and the Catalog Store Help Centre status writer take the same advisory lock. They reject status/intent changes while a linked refund is `PENDING`, or `PROCESSED` with a missing `supportCaseAuditRecordedAt`. Case deletion is prevented by the refund foreign-key restriction and Catalog route guard.
5. Razorpay requests have a 15-second timeout that stays active through response-body parsing. The internal idempotency key is sent through `X-Refund-Idempotency`; the request body and provider notes remain stable across retries, and `notes.faltuRefundIdempotencyKey` allows webhook recovery if the HTTP response containing the PSP refund ID was lost. The internal key is not copied into the separate provider `receipt` field.
6. An ambiguous timeout leaves the durable `PENDING` claim in place. A verified refund webhook can reconcile it by the notes key. A definitive `FAILED` ledger outcome releases the case for later action; a `PROCESSED` refund remains protected until its case audit is complete.
7. After a successful refund, the service reacquires the case lock in a short transaction, links the processed ledger row to the validated case, creates the Support audit message, and stamps `supportCaseAuditRecordedAt` in the same transaction. If the process fails between payment processing and audit completion, the processed-but-unstamped row blocks case changes and a retry/webhook repairs the audit without issuing another refund.

### Case writers audited

The Support module's `updateCase` path and the Catalog Store Help Centre's direct status writer both use the same lock namespace and unresolved-refund guard. The Catalog delete path rejects a case referenced by any refund row. Repository search found no other direct `SupportCase.updateMany`, `delete`, or `deleteMany` status/intent writers in the inspected branch. Case message/reply paths only update message history and agent attribution, not refund eligibility fields.

### Concurrency coverage

- A Support service unit test models the PSP call outside the DB transaction and verifies a concurrent close fails while the durable PENDING claim exists.
- Monolith J9 contains a PostgreSQL-backed interleaving: it writes a PENDING claim while holding the actual case advisory transaction lock, starts a concurrent `updateCase(CLOSED)`, proves `pg_try_advisory_xact_lock` cannot acquire the lock, releases the claim transaction, and verifies the close is rejected after reading the durable PENDING row. It then checks the case is still RESOLVED and proceeds through the successful refund/audit journey.
- These tests are authored but **not executed** in this session. PostgreSQL-backed behavior is represented in J9, but runtime proof remains pending until the integration suite runs against the configured Postgres/Redis environment.

Issue [#145](https://github.com/mbaliram00-wq/faltu-project/issues/145) now tracks execution of the PostgreSQL-backed concurrency journey and final CI verification, rather than missing implementation. Keep PR #144 draft until those checks execute and pass.

## Files changed by this slice

- `apps/backend/monolith/src/journeys.integration.test.ts`
- `apps/backend/monolith/src/server.ts`
- `apps/support-mobile/App.tsx`
- `apps/support-mobile/src/action-safety.test.ts`
- `apps/support-mobile/src/action-safety.ts`
- `apps/support-mobile/src/api.ts`
- `apps/support-web/src/lib/action-safety.test.ts`
- `apps/support-web/src/lib/action-safety.ts`
- `apps/support-web/src/lib/refund-case.test.ts`
- `apps/support-web/src/lib/refund-case.ts`
- `apps/support-web/src/main.ts`
- `docs/API.md`
- `docs/API_CONTRACT_MATRIX.md`
- `docs/AUTHORIZATION.md`
- `docs/IMPLEMENTATION_STATUS.md`
- `docs/cleanup/PHASE_6_SUPPORT_FINANCIAL_ACTION_AUDIT.md`
- `docs/modules/order.md`
- `docs/modules/payment.md`
- `docs/modules/support.md`
- `docs/research/swiggy-ecosystem/E2E_TEST_PLAN.md`
- `packages/api-client/src/api-client.test.ts`
- `packages/api-client/src/index.ts`
- `packages/db/prisma/migrations-baseline/20261105190000_support_refund_case_claim/migration.sql`
- `packages/db/prisma/schema.prisma`
- `packages/modules/catalog/src/routes.ts`
- `packages/modules/order/src/access.test.ts`
- `packages/modules/order/src/access.ts`
- `packages/modules/order/src/order.test.ts`
- `packages/modules/order/src/routes.status-idempotent.test.ts`
- `packages/modules/order/src/routes.ts`
- `packages/modules/order/src/service.ts`
- `packages/modules/order/src/validators.ts`
- `packages/modules/payment/src/index.ts`
- `packages/modules/payment/src/payment.test.ts`
- `packages/modules/payment/src/razorpay.test.ts`
- `packages/modules/payment/src/razorpay.ts`
- `packages/modules/payment/src/repository.refund-webhook.test.ts`
- `packages/modules/payment/src/repository.ts`
- `packages/modules/payment/src/routes.refund-case.test.ts`
- `packages/modules/payment/src/routes.ts`
- `packages/modules/payment/src/routes.webhook-event.test.ts`
- `packages/modules/payment/src/service.support-refund.test.ts`
- `packages/modules/payment/src/service.ts`
- `packages/modules/payment/src/types.ts`
- `packages/modules/payment/src/webhook-payload.test.ts`
- `packages/modules/payment/src/webhook-payload.ts`
- `packages/modules/support/src/index.ts`
- `packages/modules/support/src/routes.order-filter.test.ts`
- `packages/modules/support/src/routes.ts`
- `packages/modules/support/src/service.ts`
- `packages/modules/support/src/support.test.ts`

## Verification limits

- Relevant repository source, all discovered SupportCase status writers, route policy, shared payment policy, refund ledger claim, PostgreSQL advisory-lock callers, order service callback, monolith wiring and audit-repair paths were inspected.
- Tests were added/updated but **not executed**. No local checkout or package install is available in this session.
- No TypeScript build, web build, Expo build, Android build, device test, or live refund/cancellation integration journey was run.
- GitHub Actions runner allocation remains blocked as recorded in Issue #54. A run that fails before runner allocation and executes zero steps is not a source test result.
- Keep PR #144 in draft until the PostgreSQL-backed J9 interleaving, migration application, required package/build suites, and final-head CI actually execute and pass. The durable claim and serialized case-writer design are authored; runtime verification is still outstanding.
