# Payment Module

**Last Updated:** 2026-11-22
**Status: Implemented with runtime verification pending** — checkout, refund HTTP, PSP webhook reconciliation and Support refund-claim protocol are present; current PR test/build/CI gates have not yet executed
**Package:** `@faltu/modules/payment` · **Path:** `packages/modules/payment`
**Mount:** `/payments` on `@faltu/monolith`
**HTTP SSOT:** [../API.md](../API.md) · **Design target:** [../PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) (mostly Planned)

---

## Fit in Stage 1

Records **payment attempts** for an order and **confirms** them idempotently by `gatewayTxId`. Faltu does not put card data in Postgres — amounts are paisa; PSP work is out of band. Mount:

```ts
app.use('/payments', createPaymentRoutes({ getOrder, onConfirmed, razorpay, supportRefunds }));
```

## Responsibilities

| Does | Does not |
| --- | --- |
| Create `PENDING` Payment for orderId + userId | Store PAN/CVV or raw card credentials |
| Confirm → `CONFIRMED` + store gatewayTxId | Trust an unauthenticated webhook or mismatched provider refund |
| Dedupe confirm via existing gatewayTxId + `ProcessedWebhook` | Allow client confirmation when the real-PSP production guard disables it |
| Injected `onConfirmed` / `onRefunded` advance order side effects (monolith) | Import the order or support module directly (ADR-013) |
| Call injected Razorpay provider for checkout/refunds; enforce bounded request timeout and refund idempotency | Trust a provider event name without matching refund ID, payment ID and paisa amount |
| Reconcile authenticated `refund.processed` / `refund.failed` callbacks against the durable refund ledger | |
| Serialize Support refund authorization with case locks, durable PENDING claims and audit repair | Permit case close/reclassification while a linked refund is unresolved |
| Pure `assessRefund` rules (library) | |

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
export { paymentRoutes, createPaymentRoutes } from './routes.js';
export type { Payment, Refund, CreateCheckoutInput, RefundStatus } from './types.js';
export { assertSupportRefundCaseAllowed } from './service.js';
export type { PaymentServiceDeps, SupportRefundGate } from './service.js';
export { assessRefund } from './refund-engine.js';
export { createRazorpayProvider } from './razorpay.js';
```

## HTTP surface

| Method | Path | AuthZ | Notes |
| --- | --- | --- | --- |
| `POST` | `/payments/checkout` | JWT; `userId` from `sub` | Body: orderId, amountPaisa, provider |
| `GET` | `/payments/:id` | Owner, admin or support | 404 if not visible to caller |
| `POST` | `/payments/:id/confirm` | Owner or admin | Body: gatewayTxId; idempotent |
| `GET` | `/payments/by-order/:orderId` | Owner, admin, support | Lookup by order |
| `POST` | `/payments/:id/refund` | admin/support | CONFIRMED→REFUNDED ledger; Support **must** pass `caseId` for an exact-order, buyer-owned, non-rider `refund` case in OPEN/RESOLVED; only Support may send `caseId` (R7) |
| `GET` | `/payments/refunds` | admin/support | Refund ledger rows + window rollup (R4) |
| `POST` | `/payments/webhook` | Shared secret or Razorpay HMAC; no JWT | `payment.captured` / `payment.failed`; `refund.processed` / `refund.failed` reconcile ledger by provider refund ID + payment ID + paise amount |
| `POST` | `/payments/youpi/webhook` | Dedicated raw-body HMAC; no JWT | Experimental YouPI event inbox (202); never confirms/fails a payment or changes order/inventory |

See [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md) for the shared-secret/HMAC authentication contract and supported event routing.

## Domain rules

1. **Paisa:** `amountPaisa` positive integer.
2. **Checkout** creates status `PENDING`, default provider string often `"razorpay"`.
3. **Confirm:** if any payment already has `gatewayTxId`, return that row (idempotent) and re-run `onConfirmed`. Else update to `CONFIRMED`, upsert `ProcessedWebhook`, call `onConfirmed`.
4. **One Payment row per orderId** — second checkout → **409** `PAYMENT_EXISTS`.
5. **Checkout (when wired):** owner match; status CREATED|PENDING_PAYMENT; amount defaults to `totalPaisa` if omitted.
6. **Webhook:** header secret must equal `PAYMENT_WEBHOOK_SECRET`; same confirm + order advance side effects.
7. **Webhook event routing:** only `payment.captured` confirms and `payment.failed` fails a payment. Authenticated out-of-scope events (including `payment.authorized` and unsupported `refund.*` events) are acknowledged with `ignored: true` and do not mutate payment state. `refund.processed` and `refund.failed` are handled by the separate refund-ledger reconciliation path described below. Legacy flat Stage 1 bodies without an `event` still confirm.
8. **Refund ledger (R4):** every refund writes a `Refund` row keyed by the provider
   idempotency key (`refund_{paymentId}` full, `refund_{paymentId}_{amountPaisa}` partial — unique).
   Support refunds first commit a durable `PENDING` claim with `supportCaseId` before PSP I/O.
   Replays reuse the same row/key, so a timeout cannot create a second money-out. `PENDING` while
   the provider outcome is unresolved, `PROCESSED` once money is back, `FAILED` when the provider
   refuses. The Support audit message and `supportCaseAuditRecordedAt` commit with the case lock
   after processing; case close/reclassification stays blocked while the claim is unresolved.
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
12. **Amount sync (add-items after payment):** confirmed payment amounts are integer
    paisa within PostgreSQL Int32 and **never decrease** through this operation.
    With a **real PSP**, increasing a captured amount is refused with 409
    `AMOUNT_SYNC_REQUIRES_NEW_CHARGE` (the delta needs an independently verified charge).
    A lower target is rejected in real and mock modes with
    `AMOUNT_SYNC_DECREASE_FORBIDDEN`, rather than rewriting a captured/confirmed ledger.
    The order saga compensates the new stock reservation for deterministic rejections.
    With the mock PSP, an increase is allowed only through a conditional update of a
    still-`CONFIRMED` row whose existing amount is smaller; an exact concurrent replay
    is accepted, but a newer larger amount or changed payment status fails closed with
    `PAYMENT_AMOUNT_SYNC_CONFLICT`. Rollback or repair of an inconsistent payment
    requires a separately authorized, audited reconciliation workflow, not a generic
    amount-sync call.

## Data (Prisma)

| Model | Role |
| --- | --- |
| `Payment` | orderId (unique), userId, amountPaisa, status, provider, gatewayTxId? |
| `ProcessedWebhook` | unique gatewayTxId ledger for authoritative confirmation idempotency |
| `YoupiWebhookDelivery` | Unique signed advisory receipt key, payment and gateway IDs, event name, SHA-256 of signed body, timestamp. No financial authority; additive active-chain migration. |
| `Refund` | refund ledger (R4): paymentId, orderId, amountPaisa, status, pspRefundId?, reason?, actorId?, supportCaseId?, supportCaseAuditRecordedAt?, unique idempotencyKey |

## Payment/provider retirement safety (2026-11-22)

The deployed monolith sets `disableClientConfirm: true` and
`disableLegacyWebhook: true` unconditionally. This prevents an accidental
free-goods/payment confirmation path when all PSPs are disconnected.
`confirmPayment` itself also blocks non-mock direct confirmation.

Disconnected legacy PSPs cannot execute refunds. `markRefunded` rejects
Razorpay payments unless both a matching Razorpay refund executor and
captured transaction ID exist. Only explicit `mock` records can run the
ledger-only refund path outside production. No operator may claim an
historical Razorpay refund was processed without proof of external transfer.
YouPI settlement/return remains advisory and refunds are disabled.

YouPI V2 webhook headers are checked against the signed body, including
delivery ID, timestamp and event. Advisory receipts are durably inserted into
the separate `YoupiWebhookDelivery` table before HTTP 202. Concurrent retries
share a unique delivery key; byte-identical retries are acknowledged, while
delivery ID collisions with different signed bodies are refused. Older V1
messages without IDs are hashed for best-effort replay handling.
The 2-hour freshness window and inbox do **not** establish independent bank
verification; callbacks cannot change financial or fulfillment state.

## Payment/provider correlation

- Internal `Payment.id` is generated first; the Razorpay provider order is created
  afterwards with notes `{ paymentId, orderId }`.
- `Payment.razorpayOrderId` durably stores the Razorpay order id (additive,
  nullable, unique).
- `Payment.gatewayTxId` stores the Razorpay payment transaction id after capture.
- Webhook resolution uses the internal `paymentId` from provider notes; invalid
  or unknown correlation is rejected.

## Idempotency and recovery

- `Idempotency-Key` replay returns the same internal payment.
- Replay returns the stored Razorpay checkout handle when present.
- If provider-order creation was interrupted, retry calls `ensureRazorpayCheckout`
  to create/persist it without a second internal payment.
- Different request body with the same key returns `IDEMPOTENCY_KEY_CONFLICT`.
- Concurrent retries are serialized by the unique idempotency key; the loser
  re-fetches the winner.

## Web payment capability (buyer-web)

Supported:
- `COD` (Cash on Delivery) — always available; order confirms server-side at creation.
- `PREPAID` — available only through the Razorpay browser checkout seam when the
  monolith has `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`. The backend creates the
  provider order (`POST /payments/checkout` returns `razorpay`); the browser
  receives only `orderId` + `keyId`; the Razorpay callback never marks the
  order paid. Confirmation is established server-side via the HMAC-verified
  webhook (`POST /payments/webhook`) or polled payment status.

Unsupported on web (fail closed):
- Distinct UPI / Wallet / Card rails — buyer-web has no separate PSP rail; these
  are not offered as distinct methods. `resolveCheckoutTender` throws for any
  value other than `cod`/`prepaid`.

Required environment variables:
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (provider).
- `RAZORPAY_WEBHOOK_SECRET` (or `PAYMENT_WEBHOOK_SECRET` fallback) for HMAC.
- `PAYMENT_WEBHOOK_SECRET` for mock/shared-secret path.

Production prerequisites:
- `NODE_ENV=production` requires a configured PSP (`assertLivePspInProduction`);
  mock confirmation is disabled (`disableClientConfirm = !!razorpayProvider`).
- Browser must be able to load `https://checkout.razorpay.com/v1/checkout.js`.

Known limitations:
- Webhook delivery may be delayed; UI shows "Payment submitted · awaiting
  confirmation" instead of PAID until authoritative evidence exists.
- No sandbox/live payment evidence is claimed; verify with sandbox keys only.
- Buyer-mobile has **not** been integrated with YouPI. UPI and card are disabled in its checkout; COD is the default and only enabled tender.
- Cart quote and cart checkout reject PREPAID or missing tender with `ONLINE_PAYMENT_UNAVAILABLE` before creating orders/reserving stock when YouPI sandbox is not enabled. Buyer-web redirects YouPI sandbox checkouts to a server-origin-validated hosted URL. It does not call the mock confirm endpoint for YouPI and still displays payment as pending.

## Webhook lifecycle

- Only HMAC-verified Razorpay events (or shared secret in dev) are accepted.
- `payment.captured` confirms the payment and advances the order.
- `payment.failed` marks the payment FAILED and releases inventory via the
  existing order cancellation flow.
- Duplicate events are idempotent.
- Delayed webhooks leave the payment PENDING until verified; buyer-web polls
  with a bounded timeout and never infers PAID from the browser callback.

## Razorpay retirement / COD-only production gate (2026-11-22)

Razorpay provider initialization is disabled. New `POST /payments/checkout`
requests are accepted only with an explicitly configured non-production YouPI
sandbox adapter; all other requests fail closed with
`ONLINE_PAYMENT_UNAVAILABLE`. Production startup no longer requires Razorpay
credentials. **Production online payments are unavailable, not automatically
switched to YouPI.** COD continues through the order tender path.

Historical Razorpay payment, refund and order correlation records remain in
PostgreSQL for reconciliation, chargebacks, refunds and audit. Do not drop
historical database columns or erase previous provider identifiers. Legacy
Razorpay webhook/refund code is still present for historical obligations and
requires a separate migration and independently tested replacement before
deletion. Buyer-web/mobile still need explicit COD-only availability UX;
do not advertise online payment as available until a live PSP is approved.

## YouPI-PG research-only checkout (non-production)

**Status: Partial.** The YouPI adapter is a default-off, isolated API seam for synthetic checkout
experiments. Enable only in development or test via `YOUPI_SANDBOX_ENABLED=1` and explicit
`YOUPI_API_URL`, `YOUPI_CHECKOUT_ORIGIN`, `YOUPI_MERCHANT_ID`,
`YOUPI_MERCHANT_API_KEY`, `YOUPI_WEBHOOK_SECRET`, and `YOUPI_RETURN_URL`.
The monolith boot rejects enabling it in production. The SDK is not bundled and no
observer/Gmail/SMS integrations are installed in Faltu.

`POST /payments/checkout` then creates a local PENDING payment and calls the
merchant-scoped YouPI checkout API using the Faltu `Payment.id` as both order correlation
and stable Idempotency-Key. The response includes `youpi: {paymentId, checkoutUrl}`;
server-side integer paisa is rendered as exact rupee decimal text and validated against
the returned `amountPaise`, currency, merchant order ID and configured checkout origin.

`POST /payments/youpi/webhook` verifies `x-gateway-signature` against raw JSON
using a dedicated HMAC secret and confirms provider, internal payment ID, amount and
currency. All events, including `OBSERVED_SUCCESS`, `RECONCILED`, `SUCCESS`,
`FAILED`, `EXPIRED`, `CANCELLED` and `MANUAL_REVIEW`, are advisory only: the
response is 202 without mutating payment status, order state, stock or refund ledger.
Ordinary client-confirm and Razorpay webhook paths reject `provider=youpi` payments.
YouPI refund execution is blocked, not simulated as money returned.

**Still missing for actual replacement:** independently authenticated bank reconciliation,
durable YouPI event/outbox and session mapping, reversals/refunds, settlement operations,
merchant-of-record/legal review, licensing, hosted web/mobile checkout adoption, support
workflow and independent security/physical-device testing. No live-money release is allowed.
See https://github.com/mbaliram00-wq/faltu-project/issues/306.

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
- Razorpay payout transfers are intentionally not exposed by the payment provider. The payout-settlement route is ledger-only (`PENDING`) and has no PSP dependency until a verified beneficiary lifecycle and atomic payout claim are implemented and reviewed.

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
