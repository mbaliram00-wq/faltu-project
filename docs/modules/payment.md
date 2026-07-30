# Payment Module

**Last Updated:** 2026-07-25
**Status: Partial** — checkout/get/confirm live + order validation/advance at monolith; PSP webhooks & refund HTTP not mounted
**Package:** `@faltu/modules/payment` · **Path:** `packages/modules/payment`
**Mount:** `/payments` on `@faltu/monolith`
**HTTP SSOT:** [../API.md](../API.md) · **Design target:** [../PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) (mostly Planned)

---

## Fit in Stage 1

Records **payment attempts** for an order and **confirms** them idempotently by `gatewayTxId`. WerOne does not put card data in Postgres — amounts are paisa; PSP work is out of band. Mount:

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

## Code map

```text
packages/modules/payment/src/
  routes.ts           checkout / get / confirm (+ Zod inline)
  service.ts          createCheckout, getPayment, confirmPayment
  repository.ts       Prisma Payment + ProcessedWebhook
  refund-engine.ts    assessRefund (pure rules; no HTTP)
  types.ts            Payment, CreateCheckoutInput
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
| `POST` | `/payments/:id/refund` | admin/support | CONFIRMED→REFUNDED ledger |
| `POST` | `/payments/webhook` | `x-webhook-secret` | Body: paymentId + gatewayTxId; no JWT |

See [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md) for Stage 1 confirm vs future webhooks.

## Domain rules

1. **Paisa:** `amountPaisa` positive integer.
2. **Checkout** creates status `PENDING`, default provider string often `"razorpay"`.
3. **Confirm:** if any payment already has `gatewayTxId`, return that row (idempotent) and re-run `onConfirmed`. Else update to `CONFIRMED`, upsert `ProcessedWebhook`, call `onConfirmed`.
4. **One Payment row per orderId** — second checkout → **409** `PAYMENT_EXISTS`.
5. **Checkout (when wired):** owner match; status CREATED|PENDING_PAYMENT; amount defaults to `totalPaisa` if omitted.
6. **Webhook:** header secret must equal `PAYMENT_WEBHOOK_SECRET`; same confirm + order advance side effects.
5. Types allow `FAILED` / `REFUNDED`; Stage 1 routes mainly write PENDING/CONFIRMED.

## Data (Prisma)

| Model | Role |
| --- | --- |
| `Payment` | orderId (unique), userId, amountPaisa, status, provider, gatewayTxId? |
| `ProcessedWebhook` | unique gatewayTxId ledger for confirm idempotency |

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

- No order status coupling.
- No PSP signature verification (no webhook route).
- `Payment.gatewayTxId` is not unique in schema (dedupe via findFirst + ProcessedWebhook unique).
- Refund engine unused by routes.

## Planned (not live)

Razorpay webhooks, multi-PSP circuit breakers, settlement jobs — PAYMENT_ARCHITECTURE / ADR-006 / ADR-011. Treat as design until IMPLEMENTATION_STATUS says otherwise.

## References

- [API.md](../API.md) · [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) · [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md)
- [ADR-005](../adr/005-paisa-arithmetic.md) · [ADR-006](../adr/006-razorpay-payments.md) · [ADR-011](../adr/011-payment-webhook-idempotency.md)

## Changelog

| Date | Notes |
| --- | --- |
| 2026-07-25 | Module doc; refined for WerOne Stage 1 (no auto order update) |
