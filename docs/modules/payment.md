# Payment Module

**Last Updated:** 2026-11-23
**Status:** Partial — YouPI-only sandbox checkout and a durable advisory webhook inbox are committed; production settlement, refunds, integration tests and CI verification are not approved.
**Package:** `@faltu/modules/payment` · **Path:** `packages/modules/payment`
**Mount:** `/payments` on `@faltu/monolith`
**HTTP SSOT:** [../API.md](../API.md) · **Design target:** [../PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) (mostly Planned)

---

## Current deployment boundary

New checkout sessions are **YouPI sandbox only**. The buyer-web test flow
creates an internal PENDING payment and a hosted YouPI session; callbacks only
record signed advisory receipts. Production online checkout, direct client
confirmation and the retired legacy PSP webhook are disabled in the monolith.
COD remains available. Historical Razorpay payment and refund data remain
intact for financial reconciliation.

The monolith injects payment dependencies through
`createPaymentRoutes({ getOrder, onConfirmed, youpi, supportRefunds,
disableClientConfirm: true, disableLegacyWebhook: true })`. YouPI callbacks
must never call `onConfirmed` or `onRefunded` without independent official
bank evidence and approved accounting controls.

## Responsibilities

| Implemented | Intentionally blocked |
| --- | --- |
| Create one PENDING YouPI sandbox checkout for a server-owned INR paisa amount | New checkout through Razorpay, mock, or an unknown provider |
| Authenticate webhook raw bytes and optional V2 timestamp signatures | Treat signed observer, UTR, RECONCILED or browser events as settled money |
| Insert and deduplicate signed advisory webhook receipts with PostgreSQL uniqueness | Change order, payment, stock, refund or payout status from YouPI callbacks |
| Retain historical PSP financial records and enforce actual-refund-executor checks | Ledger-only production refunds or client-supplied payment confirmation |
| Preserve existing support refund authorization and record-level audits | Delete historical provider identifiers or bypass order state machine |

## Code map

```text
packages/modules/payment/src/
  routes.ts           checkout / get / confirm / refund / refund-ledger (+ Zod inline)
  service.ts          createCheckout, getPayment, confirmPayment, markRefunded, reconcileRefundFromWebhook, listRefunds
  repository.ts       Prisma Payment, unique YouPI session binding, advisory inbox, ProcessedWebhook and Refund ledger
  youpi-session.test.ts checkout session CAS, replay and hijack tests
  youpi.ts            sandbox hosted checkout + raw-body webhook signature verification
  youpi-inbox.test.ts  advisory replay, conflict and DB-outage checks
  routes.youpi.test.ts signed HTTP webhook/no-money-transition tests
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
| `POST` | `/payments/:id/confirm` | JWT, always disabled in deployed monolith | 403; no direct confirmation of provider payments |
| `GET` | `/payments/by-order/:orderId` | Owner, admin, support | Lookup by order |
| `POST` | `/payments/:id/refund` | admin/support | CONFIRMED→REFUNDED ledger; Support **must** pass `caseId` for an exact-order, buyer-owned, non-rider `refund` case in OPEN/RESOLVED; only Support may send `caseId` (R7) |
| `GET` | `/payments/refunds` | admin/support | Refund ledger rows + window rollup (R4) |
| `POST` | `/payments/webhook` | Retired | Returns 404 in deployed monolith; legacy handler retained for historical test compatibility |
| `POST` | `/payments/youpi/webhook` | Raw-body HMAC, optional V2 headers; no JWT | Non-production; persists signed receipt before 202, returns `duplicate`; conflicting delivery ID 409; never marks money paid |

See [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md) for the shared-secret/HMAC authentication contract and supported event routing.

## Domain rules

1. **Paisa:** `amountPaisa` positive integer.
2. **Checkout** creates status `PENDING` with explicit provider `youpi`; the schema default `"razorpay"` remains only for legacy-data compatibility.
3. **Direct confirm:** disabled in the monolith. Historical service paths retain `gatewayTxId` / `ProcessedWebhook` idempotency semantics, but cannot authorize any new YouPI checkout.
4. **One Payment row per orderId** — second checkout → **409** `PAYMENT_EXISTS`.
5. **Checkout (when wired):** owner match; status CREATED|PENDING_PAYMENT; amount defaults to `totalPaisa` if omitted.
6. **YouPI webhook:** signed raw bytes, payment ID, currency and amount must match. Durable receipt insertion is required for 202; no payment/fulfillment side effects.
7. **Legacy webhook event routing:** retained for historical testing/documentation, but the deployed monolith returns 404 for `/payments/webhook`. Its former `payment.captured`, `payment.failed` and `refund.*` paths are **not** a new settlement workflow.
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

- The retired webhook confirmation path and direct mock-confirmation path
  use distinct authorization flows, each with an explicit provider-scoped
  PostgreSQL compare-and-set. The deployed monolith still disables legacy
  callbacks and direct customer confirmation.
- Internal `Payment.id` is created before the YouPI request; it becomes the
  gateway's immutable merchant `orderId` and `Idempotency-Key`.
- The YouPI response's `paymentId` is conditionally persisted to
  `Payment.youpiPaymentId` under a unique constraint while status is PENDING.
  Replays must return that exact session ID; a different one fails closed.
- Signed webhook `orderId` must equal internal `Payment.id`; signed webhook
  `paymentId` must equal the persisted `Payment.youpiPaymentId`.
  A webhook racing the initial database link gets retryable HTTP 503;
  a mismatched session gets HTTP 409 before receipt insertion.
- Historical `razorpayOrderId` and `gatewayTxId` columns are retained to
  investigate original charges and refund obligations.

## Idempotency and buyer checkout

- The monolith must inject an authoritative `getOrder` dependency. A missing
  order lookup returns 503 before any new payment row/session can be created,
  instead of trusting a client-supplied order ID and amount.
- New sessions and pending replays verify the order's buyer/status/total before
  provider I/O **and again after session correlation is persisted**. If the
  buyer cancels or the total changes while YouPI responds, the hosted URL is
  withheld (409) while the unique session ID remains available for callbacks.
- Amounts must be positive integer paisa within PostgreSQL Int32 range
  before a payment row is inserted.
- Gateway checkout responses are stream-limited to 16 KB before JSON parsing
  to prevent untrusted remote responses from consuming unbounded memory.
- Checkout `Idempotency-Key` replay returns the existing internal payment.
  Repeated YouPI session requests reuse internal `Payment.id` as their gateway
  idempotency key. Provider-session persistence is committed as an additive
  PostgreSQL migration and must be confirmed by disposable-database integration
  tests. Real YouPI merchant compatibility remains unverified.
- A reused idempotency key with different payment inputs fails with
  `IDEMPOTENCY_KEY_CONFLICT`. PostgreSQL enforces the payment key uniqueness.
- Buyer-web: COD is enabled; YouPI hosted checkout is **test only** on
  non-production builds. Buyer-mobile supports COD and disables prepaid.
- When sandbox is off, the backend blocks PREPAID before reserving order stock.
  Production must not enable the experimental YouPI adapter.

## Webhook lifecycle

- For each YouPI event: check signature, signed V2 headers if present,
  internal Payment.id, exact stored YouPI session ID, INR and authoritative
  paisa amount; then insert one advisory receipt in PostgreSQL. Exactly repeated deliveries get `duplicate: true`.
- `YoupiWebhookDelivery.deliveryKey` uses the stable signed delivery ID when
  available, otherwise a hash of the exact signed V1 body. A conflicting reuse
  returns 409; DB failure returns a retryable error, not HTTP 202.
- This receipt is not a settlement or payment-confirmation ledger. Events,
  including `RECONCILED`, cannot advance order or inventory state.
- Signature window permits upstream retries but independent bank
  reconciliation and approved refund execution are still missing.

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
settlement and refund execution, completed and verified DB migrations, merchant-of-record/
legal review, licensing, Android hosted checkout adoption, support workflows and independent
security/physical-device testing. A durable advisory inbox and session mapping now exist
in code but are not a bank settlement engine. No live-money release is allowed.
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
