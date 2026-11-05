# Payment Module

**Last Updated:** 2026-10-22
**Status: Partial** — checkout/get/confirm live + order validation/advance at monolith; PSP webhooks & refund HTTP not mounted
**Package:** `@faltu/modules/payment` · **Path:** `packages/modules/payment`
**Mount:** `/payments` on `@faltu/monolith`
**HTTP SSOT:** [../API.md](../API.md) · **Design target:** [../PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) (mostly Planned)

---

## Fit in Stage 1

Records **payment attempts** for an order and **confirms** them idempotently by `gatewayTxId`. Faltu does not put card data in Postgres — amounts are paisa; PSP work is out of band. Mount:

```ts
app.use('/payments', createPaymentRoutes({ getOrder, onConfirmed }));
```

## Responsibilities

| Does | Does not |
| --- | --- |
| Create `PENDING` Payment for orderId + userId | Call Razorpay (or any PSP) SDK |
| Confirm → `CONFIRMED` + store gatewayTxId | Host public webhook HTTP (Stage 1) |
| Dedupe confirm via existing gatewayTxId + `ProcessedWebhook` | Call Razorpay SDK |
| Injected `onConfirmed` advances order (monolith) | Refund REST API |
| Pure `assessRefund` rules (library) | |
| Reconcile authenticated `refund.processed` / `refund.failed` callbacks against the refund ledger | Trust an event name without matching provider refund ID, payment ID, and amount |

## Code map

```text
packages/modules/payment/src/
  routes.ts           checkout / get / confirm / refund / refund-ledger (+ Zod inline)
  service.ts          createCheckout, getPayment, confirmPayment, markRefunded, reconcileRefundFromWebhook, listRefunds
  repository.ts       Prisma Payment + ProcessedWebhook + Refund ledger
  refund-engine.ts    assessRefund (pure rules; no HTTP)
  psp-env.ts          assertLivePspInProduction (boot guard)
  types.ts            Payment, Refund, CreateCheckoutInput
  index.ts            paymentRoutes, types
```

## Public exports

```typescript
export { paymentRoutes } from './routes.js';
export type { Payment, CreateCheckoutInput } from './types.js';
// assessRefund is NOT exported from index.ts today
```

## HTTP surface

| Method | Path | AuthZ | Notes |
| --- | --- | --- | --- |
| `POST` | `/payments/checkout` | JWT; `userId` from `sub` | Body: orderId, amountPaisa, provider |
| `GET` | `/payments/:id` | Owner or admin | 404 if wrong owner |
| `POST` | `/payments/:id/confirm` | Owner or admin | Body: gatewayTxId; idempotent |
| `GET` | `/payments/by-order/:orderId` | Owner, admin, support | Lookup by order |
| `POST` | `/payments/:id/refund` | admin/support | CONFIRMED→REFUNDED ledger; Support **must** pass `caseId` for an exact-order, buyer-owned, non-rider `refund` case in OPEN/RESOLVED; only Support may send `caseId` (R7) |
| `GET` | `/payments/refunds` | admin/support | Refund ledger rows + window rollup (R4) |
| `POST` | `/payments/webhook` | Shared secret or Razorpay HMAC; no JWT | `payment.captured` / `payment.failed`; `refund.processed` / `refund.failed` reconcile ledger by provider refund ID + payment ID + paise amount |

See [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md) for Stage 1 confirm vs future webhooks.

## Domain rules

1. **Paisa:** `amountPaisa` positive integer.
2. **Checkout** creates status `PENDING`, default provider string often `"razorpay"`.
3. **Confirm:** if any payment already has `gatewayTxId`, return that row (idempotent) and re-run `onConfirmed`. Else update to `CONFIRMED`, upsert `ProcessedWebhook`, call `onConfirmed`.
4. **One Payment row per orderId** — second checkout → **409** `PAYMENT_EXISTS`.
5. **Checkout (when wired):** owner match; status CREATED|PENDING_PAYMENT; amount defaults to `totalPaisa` if omitted.
6. **Webhook:** header secret must equal `PAYMENT_WEBHOOK_SECRET`; same confirm + order advance side effects.
7. **Webhook event routing:** only `payment.captured` confirms and `payment.failed` fails a payment. Authenticated out-of-scope events (including `payment.authorized` and unsupported `refund.*` events) are acknowledged with `ignored: true` and do not mutate payment state. `refund.processed` and `refund.failed` are handled by the separate refund-ledger reconciliation path described below. Legacy flat Stage 1 bodies without an `event` still confirm.
8. **Refund ledger (R4):** every refund writes a `Refund` row keyed by the PSP idempotency key
   (`refund_{paymentId}` full, `refund_{paymentId}_{amountPaisa}` partial — unique). A replay
   (crash between PSP write and ledger write, or a PENDING retry) **updates** that one row, so a
   refund chain can never register a second money-out. `PENDING` while the PSP holds it, `PROCESSED`
   once money is back, `FAILED` when the PSP refused. The ledger row is written **before**
   `onRefunded` so the audit survives a failing state-advance hook.
9. **Support→refund gate (R7):** `deps.supportRefunds` (wired in the monolith composition root,
   backed by the support module) authorizes Support manual refunds and Support cancellation auto-refunds.
   The case must exist, carry `intent = 'refund'`, have status `OPEN` or `RESOLVED`, match the
   payment's exact `orderId`, belong to `Payment.userId`, and have `riderId = null`. Only Support
   may attach `caseId` to a manual refund; Admin/system refunds must omit it to prevent false Support
   audit attribution. The Support module locks the case and commits a durable `PENDING` refund-ledger
   claim before PSP I/O. Case status/intent changes remain blocked until the PSP result is reconciled
   and the Support audit message plus `supportCaseAuditRecordedAt` are committed under the same lock.
   Ambiguous timeouts preserve the pending claim; webhook reconciliation repairs the audit without
   issuing a second refund.
10. **Partial refunds:** amount must be a positive integer paisa ≤ charged amount; a ₹0 refund is
    refused (it would flip a paid order to REFUNDED with no money back).
11. **Late payment (F3):** a payment that lands for an order that is no longer payable
    (`CREATED` / `PENDING_PAYMENT` are the only payable states) is **refunded immediately** —
    `markRefunded` with actor `system:late-payment` and the reason
    "Late payment for a closed order". The order is never advanced, and the refund lands on the
    ledger like any other. A missing order view fails open (never refunds on a lookup miss).
12. **Amount sync (add-items after payment):** the internal amount follows the order total only
    while that is honest. With a **real PSP** a captured amount is fixed, so a raise is refused
    with 409 `AMOUNT_SYNC_REQUIRES_NEW_CHARGE` (the delta needs a second charge) — the order
    service commits nothing and releases the reserved stock. A **lowering** (rollback) is always
    allowed. With the mock PSP the internal row is the truth, so a raise is applied as before.

## Data (Prisma)

| Model | Role |
| --- | --- |
| `Payment` | orderId (unique), userId, amountPaisa, status, provider, gatewayTxId? |
| `ProcessedWebhook` | unique gatewayTxId ledger for confirm idempotency |
| `Refund` | refund ledger (R4): paymentId, orderId, amountPaisa, status (PENDING/PROCESSED/FAILED), pspRefundId?, reason?, actorId?, unique idempotencyKey |

## Cross-module behavior

```mermaid
sequenceDiagram
  participant C as Client
  participant O as /orders
  participant P as /payments
  C->>O: POST create order
  C->>P: POST checkout
  C->>P: POST confirm gatewayTxId
  Note over P: Order status unchanged
  C->>O: PATCH status PAYMENT_CONFIRMED
```

**Critical:** this module never imports order. Monolith injects `getOrder` + `onConfirmed` so confirm advances order status without a client PATCH.

## AuthN / AuthZ

- All routes `requireAuth`.
- Get/confirm: `payment.userId === sub` or `admin`.
- Checkout sets userId from token (`anon` only if middleware left user missing — still behind requireAuth in practice).

## Errors

| HTTP | When |
| --- | --- |
| 401 | No JWT |
| 400 | Validation |
| 404 | Missing payment, not owner, or confirm update failed |

## Tests

| File | Focus |
| --- | --- |
| `payment.test.ts` | Checkout/confirm domain behavior |
| `refund-engine.test.ts` | Risk score / AUTO_APPROVE|MANUAL_REVIEW|AUTO_DENY |

## How to change this module

1. Keep confirm **idempotent** — do not remove gatewayTxId checks.
2. New HTTP → API.md + OpenAPI + matrix.
3. Do not store PAN/CVV. Secrets for future PSP: [SECRETS_MANAGEMENT.md](../SECRETS_MANAGEMENT.md).
4. Export `assessRefund` only when an HTTP/admin path exists.

## Known limitations

- Order transitions remain owned by the monolith composition root; full refunds enqueue a durable internal order-side-effect row in the same transaction as payment/refund accounting.
- `Payment.gatewayTxId` is not unique in schema (dedupe via findFirst + ProcessedWebhook unique).
- Refund engine (assessRefund) advisory only; `markRefunded` paths call it but the returned advice is not enforced as a gate.
- Razorpay Payout API (fund accounts) not wired in monolith — `createPayout` accepts the injected provider, payout route runs ledger-only PENDING unless the provider is passed.

## Live (2026-08-08)

- **Real Razorpay refunds (A3.5):** `markRefunded` calls `razorpay.createRefund` when configured and writes the provider refund ID to the ledger. Authenticated `refund.processed` / `refund.failed` callbacks reconcile only a matching pending ledger row. Processed callbacks and immediate refund responses share one ledger-first transaction: they atomically add the refund slice to `Payment.refundedAmountPaisa` and set `REFUNDED` only when the full captured amount has been returned. Full-refund commits also insert a unique `RefundOrderOutbox` row per order in that same transaction, preventing multiple partial refund ledger slices from creating duplicate order transitions. The monolith claims due rows with PostgreSQL `FOR UPDATE SKIP LOCKED`, advances the order idempotently, and retries failures with bounded exponential backoff; an expired processing lease recovers work after a crash, and a per-claim fencing token prevents a stale worker from acknowledging a lease it no longer owns. Duplicate or contradictory terminal callbacks do not double-count or regress ledger state. Unknown or mismatched callbacks return non-2xx for provider retry/operational investigation. Webhook route accepts `x-razorpay-signature` HMAC or the configured shared secret.
- **Payout settlement (C1/C2):** new `@faltu/modules/payout-settlement` — weekly settlement calc, idempotent payouts, clawbacks, PSP report reconciliation. See [API.md](../API.md#1712-payout-settlement-c1c2).

## Planned (not live)

Multi-PSP circuit breakers, settlement jobs schedule (cron), Razorpay payout fund-account registry — PAYMENT_ARCHITECTURE / ADR-006 / ADR-011. Treat as design until IMPLEMENTATION_STATUS says otherwise.

## References

- [API.md](../API.md) · [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) · [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md)
- [ADR-005](../adr/005-paisa-arithmetic.md) · [ADR-006](../adr/006-razorpay-payments.md) · [ADR-011](../adr/011-payment-webhook-idempotency.md)

## Changelog

| Date | Notes |
| --- | --- |
| 2026-07-25 | Module doc; refined for Faltu Stage 1 (no auto order update) |
| 2026-08-08 | Razorpay provider + real refunds; settlement jobs live in `@faltu/modules/payout-settlement` |
