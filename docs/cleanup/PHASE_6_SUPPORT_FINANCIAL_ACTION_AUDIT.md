# Phase 6 — Support Financial Action Safety Audit

**Audit date:** 2026-11-05  
**Base:** `master` at `5490edae577d51c457a935b0632a4563fd7ddb2c`  
**Scope:** Trace Admin, Support and Picker high-impact action descriptors from UI handlers through API clients to backend routes, policy checks and mutation services. Source review only; runtime behavior is not claimed without executed tests.

## Executive summary

This PR now addresses the identified Support refund/cancellation policy gap:

1. Support Web manual refunds send a linked case ID only when the selected case is refund-intent, linked to the exact order, and OPEN or RESOLVED.
2. Support Web and Support Mobile cancellation requests pass the selected linked case ID to the dedicated `POST /orders/:id/cancel` route.
3. The backend validates that case before the Support cancellation commits, then repeats the same validation at the automatic-refund callback immediately before payment mutation.
4. If the case becomes invalid between preflight and refund, the order can remain cancelled but the response explicitly reports `refund.paymentStatus = REFUND_BLOCKED`; it does not claim money was returned.
5. Support cannot use generic `PATCH /orders/:id/status` to cancel, even for a same-status replay. Support cancellation must use the dedicated route so the refund outcome is visible.
6. Generic `REFUNDED` status mutation remains prohibited; payment and inspected-return workflows own that financial transition.

The client-side checks improve the workflow but are not authorization boundaries. The monolith's server-side checks are authoritative.

## 1. Shared R7 policy

`packages/modules/payment/src/service.ts` now exports `assertSupportRefundCaseAllowed`, reused by both the explicit payment-refund route's injected gate and support cancellation. It rejects:

- missing cases;
- any intent other than `refund`;
- any status other than `OPEN` or `RESOLVED`;
- a missing, unlinked, or different `orderId`.

The order ID must exactly match the payment's order ID. A resolved case with no order link is not accepted.

## 2. Support cancellation — server-side path fixed in this branch

### Dedicated route preflight

`POST /orders/:id/cancel` now accepts optional `caseId`. For a support actor, it fails closed if the monolith policy dependency is not configured. The monolith preflight requires and validates a case when the order has a `CONFIRMED` payment. This case requirement remains in force even when the automatic-refund feature flag is off; the flag controls whether money moves, not whether the cancellation has an auditable authorization.

### Immediate revalidation at the refund boundary

The order service carries the authenticated actor role and optional case ID into `onOrderCancelled`. The monolith callback re-fetches the payment and case and runs the shared strict policy helper again immediately before calling `markRefunded`.

This second check handles a case being closed, unlinked or otherwise changed after preflight. On a failed second check:
- no call to `markRefunded` is made;
- the order cancellation remains recorded;
- the callback returns `REFUND_BLOCKED` with zero refund amount and no ledger status;
- Support Web and Mobile display that the cancellation happened but refund authorization changed, so the operator must verify payment state before retrying.

When a Support auto-refund succeeds, the callback best-effort appends an audit message to the authorizing case. Audit-note failure is logged and does not reverse the already completed refund.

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

- The Orders screen reads payment status with the order and fetches cases for the exact selected order (`orderId`, limit 200) only for confirmed payments.
- Missing payment (404) does not require a refund case; payment lookup errors fail closed. A loading indicator and error/retry state are shown, and paid-order cancellation remains disabled until case lookup completes.
- The operator selects the case; cancellation sends its ID through the API client.
- The confirmation sheet and in-flight guard prevent accidental dismissal and duplicate requests.
- The response distinguishes `REFUND_BLOCKED`, a returned refund status, and refresh failure.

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
- Support Web helper: matching OPEN/RESOLVED case accepted; wrong order, other intent, CLOSED, missing and unlinked cases rejected.
- Order service: cancellation forwards actor role and case ID into the automatic-refund callback.
- Order route: Support POST cancellation requires the case-aware preflight; generic Support PATCH cancellation is rejected, including a same-status replay.
- Generic REFUNDED route: support/admin attempts are rejected without an order transaction or event write.
- Monolith J9 integration journey: missing, wrong-order, wrong-intent and CLOSED cases are rejected before order/payment mutation; valid RESOLVED case cancels, writes a refund ledger row, and records the Support audit message. The second linked order is then cancelled using its own case.
- Existing action-safety tests cover Support Mobile settlement confirmation descriptors.

## 8. P1 authorization race — serialized case lock + durable ledger claim implemented

The previous route-preflight-plus-second-read design was insufficient because a case could change between the re-read and the provider mutation. This branch now uses a shared PostgreSQL transaction-scoped advisory lock, namespace `19007`, keyed by the Support case ID.

The lock and ledger protocol is:

1. Manual Support refunds and Support cancellation auto-refunds acquire the same case lock and validate the case while holding it.
2. `markRefunded` writes a durable `PENDING` refund-ledger row with `supportCaseId` before any PSP request. The row carries the PSP idempotency key.
3. Support `updateCase` and Catalog's Store Help Centre status mutation acquire the same case lock. They reject status/intent changes while a linked refund is `PENDING`, or `PROCESSED` with no `supportCaseAuditRecordedAt`.
4. The lock stays held while the bounded PSP request runs and until the audit message plus ledger audit timestamp commit. Razorpay requests have a 15-second timeout that remains active through response-body parsing; the authorization transaction timeout is 30 seconds.
5. If the PSP request times out or the process fails after the durable `PENDING` row is committed, the transaction lock is released but the ledger claim remains. Case close/reclassification stays blocked until the refund is retried/reconciled.
6. If the PSP succeeds but the audit write fails or the transaction times out, the `PROCESSED` ledger row remains without the audit timestamp; case mutation remains blocked and Support can use the explicit audit-repair action without sending another PSP refund.
7. Audit repair links legacy processed refund rows to the selected validated case. It refuses to reassign a refund already linked to another case. Case deletion is also blocked by the refund foreign-key restriction and the Catalog route guard.

The Store Help Centre writer in `packages/modules/catalog/src/routes.ts` was included after a repository-wide writer audit; it now uses the same advisory-lock namespace and pending/audit guard. The Support module writer uses the same lock. No other direct status/intent writers were found in the inspected repository search.

### Concurrency coverage and remaining verification

A deterministic Support service test now pauses a simulated PSP request after the durable `PENDING` claim is written, starts a concurrent case-close operation, proves the close waits on the shared lock, then simulates an ambiguous provider timeout. After the lock releases, the pending-ledger guard rejects the close and the case remains OPEN.

This is a **mocked service-level concurrency test**, not a live PostgreSQL advisory-lock integration test. J9 separately exercises the live monolith HTTP path for missing, wrong-order, wrong-intent and CLOSED cases, plus a successful refund ledger and audit message. CI runner provisioning still prevents those tests from executing here.

Keep Issue #145 open until the PostgreSQL-backed interleaving is exercised in an integration environment, the final-head CI suite executes successfully, and the test verifies the order status, payment status, refund ledger and Support audit stamp independently.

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
- `packages/modules/payment/src/repository.ts`
- `packages/modules/payment/src/routes.ts`
- `packages/modules/payment/src/service.ts`
- `packages/modules/payment/src/types.ts`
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
- Keep PR #144 in draft until CI actually runs and required tests pass. The residual TOCTOU P1 above also needs an atomic/serialized authorization design and deterministic concurrency test before merge.
