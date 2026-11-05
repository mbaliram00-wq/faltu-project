# Phase 6 — Support Financial Action Safety Audit

**Audit date:** 2026-11-05  
**Base:** `master` at `5490edae577d51c457a935b0632a4563fd7ddb2c`  
**Scope:** Trace Admin, Support, and Picker high-impact action descriptors and call sites into API client methods and backend route/service authorization. This is a source audit; no runtime behavior is claimed without executed tests.

## Executive summary

This slice fixes three issues:
1. Support Web's direct payment-refund path now sends a case id only when the selected case is a refund-intent case for the exact order and is OPEN or RESOLVED.
2. Support Mobile settlement now requires explicit confirmation using the existing `SETTLE_ORDER` action descriptor and prevents dismissal / duplicate taps while the request is in flight.
3. The generic order status endpoint can no longer set `REFUNDED` without the payment/return workflow.

Support Web's combined "Cancel + refund" shortcut was removed. It transitioned the order through the generic status endpoint, then optionally called the refund endpoint without a linked case. The paid-order cancel action is disabled in Support Web until a case-aware server path exists.

**Important:** This does not fully enforce the support refund-case policy end to end. A separate backend policy gap remains, described below. Support Mobile's existing order-cancel flow is not yet migrated to a case-aware cancellation contract.

## Findings and changes

### 1. Support Web explicit payment refunds — fixed in this branch

**Before**
- `apps/support-web/src/main.ts` called `client().refundPayment(payment.id)` without a request body.
- `packages/modules/payment/src/routes.ts` requires `caseId` for support-role refunds when the monolith's `supportRefunds` gate is configured; otherwise it rejects the request.
- The monolith gate checks refund intent, case state, and order linkage, then appends a refund audit note.

**Change**
- `packages/api-client/src/index.ts` now accepts `refundPayment(id, { caseId })`, retaining the body-less overload for existing admin callers.
- `apps/support-web/src/lib/refund-case.ts` returns a case id only for `intent === 'refund'`, exact `orderId` match, and status `OPEN` or `RESOLVED`.
- Support Web enables the explicit refund action only with a qualifying selected case and sends that case id.
- The UI reports the returned payment status; it does not optimistically say that money is already refunded.
- Paid-order cancellation and the combined cancel/refund shortcut are blocked in Support Web pending a case-aware server cancellation flow.

**Tests added (not executed locally):**
- API-client request contract: sends `{ caseId }` when provided and preserves body-less admin calls.
- Support Web helper: accepts OPEN/RESOLVED matching refund cases; rejects mismatched order, non-refund intent, CLOSED, missing, and unlinked cases.

The server remains authoritative; this client-side filter is not an authorization boundary.

### 2. Support Mobile settlement — fixed in this branch

**Before**
- `apps/support-mobile/App.tsx` called `api.settleOrder(selected)` directly from the order detail button.
- The app already had a confirmation descriptor for `SETTLE_ORDER`, but the Orders screen did not use it.

**Change**
- Settlement now opens a confirmation using `actionImpact('SETTLE_ORDER', ...)`.
- The confirmation disables cancellation and repeat confirmation while the mutation is in flight.
- The result toast includes the status returned by the server. On failure, it tells the operator to refresh and verify before retrying.

**Backend check**
- `POST /orders/:id/settle` checks secure order access and permits only admin, support, and manager; manager access is store-scoped.
- The service's settle progression returns immediately for an already SETTLED order and advances eligible RETURNED/REFUNDED orders through SETTLEMENT_PENDING.

### 3. Support refund authorization gap on automatic cancellation — P1, unresolved

The explicit payment-refund route enforces R7, but support cancellation has another route:

1. `packages/modules/order/src/access.ts` permits support transitions to `CANCELLED`.
2. `packages/modules/order/src/routes.ts` permits support cancellation through `POST /orders/:id/cancel` and the generic status-transition route when the state machine allows it.
3. `packages/modules/order/src/service.ts` calls `deps.onOrderCancelled` after the order transitions to CANCELLED when auto-refund is enabled.
4. `apps/backend/monolith/src/server.ts` implements that callback by calling `markRefunded` directly. This path does not call the payment route's `supportRefunds.assertRefundAllowed` gate and has no case id in its callback context.

That means a support cancellation of a CONFIRMED payment can reach the automatic refund flow without the linked refund-intent case required by the explicit payment-refund endpoint.

**Status:** This is a potential R7 policy bypass, not a verified successful live money movement. It is a code-path finding requiring a server-side fix and integration tests. The existing Support Mobile cancellation flow still calls the normal order-cancel API and is not covered by this PR's UI change.

**Required remediation before treating R7 as fully enforced:**
- Carry authenticated actor role and optional case id into the cancellation service/refund callback.
- Validate the case server-side before a support-triggered auto-refund; enforce exact order binding, refund intent, and OPEN/RESOLVED state.
- Ensure the generic support status-transition route cannot bypass that validation.
- Update Support Mobile and Support Web cancellation flows to select/pass a valid case when a confirmed payment will be refunded.
- Test direct payment refund, support cancel with and without case, mismatched case/order, CLOSED case, duplicate retry, payment already refunded, and non-support/system cancellations.

Do not rely on a disabled client button as the security control.

### 3a. Generic order status route could manufacture REFUNDED — fixed in this branch

The state machine permits `CANCELLED → REFUNDED`, and the previous role matrix included `REFUNDED` in the support transitions. The generic `PATCH /orders/:id/status` route called `transitionOrder` directly; that path changes the order row and event but does not call the payment refund ledger. This could make the order appear REFUNDED without a matching payment refund. Admin's broad transition policy also meant the generic route was capable of the same state-only mutation.

**Change:** The generic status route now rejects a new `REFUNDED` transition for every role. The support transition matrix no longer advertises `REFUNDED` as a generic transition. Payment and inspected-return workflows continue to use their internal service paths to advance the order after the financial/return operation.

**Regression coverage added (not executed locally):** Route test attempts the transition as both support and admin and asserts 403 with no order transaction or event write. Existing same-status retries remain idempotent.

### 4. Return inspection — separate authorized workflow

- `POST /returns/:id/inspect` uses `opsOnly` and allows admin/support.
- Verified inspection calls the returns service's `completeReturn` path; rejection drives the order to REJECTED.
- This is a purpose-built return inspection workflow and should not be conflated with manual `POST /payments/:id/refund` authorization. Its existing confirmation is present in Support Web.

### 5. Admin and Picker

- Admin Mobile routes mutations through `useAdmin.request()` and `confirm()`; its in-flight guard and post-mutation refresh are already centralized.
- Picker Mobile uses `usePicker.request()` and `confirm()` with an in-flight guard. Its action confirmation rules are specific to picking, packing shortfalls, substitutions, and restock; do not replace them with a universal admin/support action model.

## Files changed by this slice

- `packages/api-client/src/index.ts`
- `packages/api-client/src/api-client.test.ts`
- `apps/support-web/src/main.ts`
- `apps/support-web/src/lib/refund-case.ts`
- `apps/support-web/src/lib/refund-case.test.ts`
- `apps/support-mobile/App.tsx`
- `packages/modules/order/src/access.ts`
- `packages/modules/order/src/access.test.ts`
- `packages/modules/order/src/routes.ts`
- `packages/modules/order/src/routes.status-idempotent.test.ts`
- This audit report

## Verification limits

- GitHub source, current `master` routes, service code, and monolith wiring were inspected.
- Tests were added but not executed; no local checkout or package install is available in this session.
- No web build, mobile build, Android device test, or end-to-end refund/cancellation journey was run.
- GitHub Actions runner provisioning remains blocked as recorded in Issue #54. A workflow that fails before runner allocation is not a test result.
- Keep this PR in draft until CI can execute and the unresolved server-side R7 cancellation path has a dedicated fix and passing integration tests.
