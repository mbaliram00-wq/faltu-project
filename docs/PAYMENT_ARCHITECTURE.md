# Payment Architecture — Current Monolith Contract

**Last Updated:** 2026-11-26  
**Status: Partial** — code-backed checkout and ledger boundaries; production online settlement, refunds and end-to-end acceptance are not certified.  
**Historical source baseline:** `4bf93c72975cdbcdf3b4c26f5a6f738525b24f3b` (PR #340). Payment-method discovery, prepaid tender enforcement and doorstep collection restrictions reconciled against master `9f8be765c08ef9e860189560902a1f6e431c3e21` on 2026-11-26; source inspection only.

> **Decision:** New production orders use **Cash on Delivery (COD)**. YouPI checkout is an explicitly enabled **non-production experiment**. Neither a hosted checkout, signed callback nor claimed bank reference authorizes delivery or financial settlement.

## Authority and scope

The current runtime boundary is the Express/TypeScript modular monolith. It mounts the payment module at `/payments` and injects order lookups and lifecycle callbacks from `apps/backend/monolith/src/server.ts`. This document describes that composition, not a proposed Rust or multi-PSP system.

| Source | Responsibility |
| --- | --- |
| `packages/modules/payment/src/routes.ts` | Request validation, HTTP endpoint behavior, callback authentication, disabled legacy entry points |
| `packages/modules/payment/src/service.ts` | Payment creation, provider restrictions, replay semantics, financial safety |
| `packages/modules/payment/src/repository.ts` | Durable payment/refund/inbox updates and database constraints |
| `apps/backend/monolith/src/server.ts` | Runtime flags, PSP wiring, disabled endpoints, injected order hooks |
| `packages/db/prisma/schema.prisma` | `Payment`, `Refund`, `ProcessedWebhook`, `YoupiWebhookDelivery` and `RefundOrderOutbox` persistence |
| [API.md](./API.md) · [OpenAPI](./openapi.yml) · [contract matrix](./API_CONTRACT_MATRIX.md) | Public API contract; source wins if they diverge |

Money is stored as **integer paisa**. `Payment.status` is separate from the canonical order graph in `packages/modules/order/src/state-machine.ts`. An advisory provider event must never change either state machine.

## Currently composed payment paths

| Operation | Current behavior | Release status |
| --- | --- | --- |
| COD order tender | The order workflow accepts COD without initiating a new online PSP checkout | Available in source; operational cash collection still requires separate acceptance |
| `GET /payments/methods` | Public, read-only, `Cache-Control: no-store`; exposes COD and sandbox UPI availability, no credentials or settlement authority | Source available |
| `POST /payments/checkout` | Authenticated, YouPI-only hosted session; requires explicit PREPAID tender, rejects COD or absent tender (`DELIVERY_TENDER_NOT_PREPAID`), new Razorpay/mock checkout and card tokens; requires an explicitly configured sandbox | **Not available for production prepaid** |
| `POST /orders/:id/cod/collect` | Existing COD obligation: cash collection remains available; new self-reported UPI is rejected (`409 DELIVERY_UPI_UNAVAILABLE`); exact historical UPI receipt recovery remains read-only | No new payable doorstep QR or approved bank-credit mechanism |
| `POST /payments/:id/confirm` | `disableClientConfirm: true` → **403** in composed monolith | Disabled |
| `POST /payments/webhook` | `disableLegacyWebhook: true` → **404** in composed monolith | Disabled |
| `POST /payments/youpi/webhook` | Only when isolated YouPI provider is configured; signature/session/currency/amount checked; receipt durably deduplicated; returns **202** with `confirmed: false` | Advisory, **not** settlement |
| Refund operations | Historical provider liabilities retained; YouPI refunds and disconnected Razorpay refund execution refuse rather than inventing success | Not evidence of live refund capability |

In `server.ts`, `razorpayProvider` is explicitly `undefined`. Enabling `YOUPI_SANDBOX_ENABLED=1` is rejected for `NODE_ENV=production`. Production readiness cannot be inferred from the existence of route implementations or test files.

### Isolated YouPI checkout sequence

```mermaid
sequenceDiagram
  participant Buyer
  participant API as Payment module
  participant DB as PostgreSQL
  participant PSP as YouPI sandbox
  Buyer->>API: POST /payments/checkout (authenticated)
  API->>DB: Verify owner, order total and payable state
  API->>DB: Create/reuse PENDING payment
  API->>PSP: Create sandbox hosted session
  API->>DB: Persist unique provider session correlation
  API-->>Buyer: Return URL only if order still payable
  PSP->>API: Signed advisory callback
  API->>DB: Verify session + persist/deduplicate receipt
  API-->>PSP: 202 confirmed=false
  Note over API,DB: No payment confirmation, order advance or stock mutation
```

The buyer must not see a successful-payment claim based on a hosted redirect alone. A callback containing `SUCCESS` or `RECONCILED` is still an *observation*, not independent bank evidence.

## Checkout and financial invariants

1. **Authoritative order:** verify authenticated buyer ownership, amount matching `Order.totalPaisa`, positive integer paisa and a payable order state. Recheck after provider I/O so a canceled or repriced order cannot receive an unbound checkout URL.
2. **Idempotent intent:** optional `Idempotency-Key` (8–128 allowed characters) is stored uniquely. Same key plus identical resolved buyer/order/amount/provider reuses the payment/session; changed intent is rejected. Database uniqueness also prevents concurrent duplicate payment creation for one order.
3. **Bound provider identity:** persist the unique `Payment.youpiPaymentId` before returning checkout. Signed callbacks must match the internal payment, provider session, INR currency and amount. A missing link is retryable; a mismatched ID is rejected.
4. **No callback financial authority:** `YoupiWebhookDelivery` records authenticated advisory receipts, not settled funds. A browser callback, signature, `202`, claimed UTR or provider label cannot confirm payment, advance order status, consume inventory, issue a refund or pay a rider.
5. **Provider-scoped historical liability:** preserve `Payment.razorpayOrderId`, `ProcessedWebhook`, refund rows, reconciliation helpers and migrations. Disabling new Razorpay checkout does **not** erase historical captures or liabilities. A disconnected PSP executor must not produce a false `PROCESSED` refund.
6. **Domain isolation:** the order state machine and `OrderEvent` remain authoritative for order transitions; grocery stock and restaurant menu availability have different truth sources. Payment callbacks cannot bypass the monolith's injected domain boundaries.

## Failure handling

| Scenario | Safe response |
| --- | --- |
| Buyer selects online payment with sandbox disabled | Return `ONLINE_PAYMENT_UNAVAILABLE`; offer a deliberate COD choice, never a silent tender switch |
| Provider network timeout or malformed URL | Keep the attempt unresolved; retry using the same intent key; do not issue a second charge |
| Order canceled/repriced during gateway request | Withhold hosted URL and reject stale payment initiation |
| Callback arrives before `youpiPaymentId` is persisted | Retryable `YOUPI_SESSION_NOT_LINKED` (503); do not mark paid |
| Callback provider session mismatches the stored ID | Reject `YOUPI_SESSION_MISMATCH` (409) |
| Same signed delivery is replayed | Deduplicate; changed payload with reused ID is a conflict |
| Historical refund cannot be executed | Preserve ledger status; escalate to Finance with independently verified original-provider/bank evidence |
| CI reports zero executed steps | Verification is blocked, not passed |

For operator diagnostics and separate outbound partner-webhook delivery, see [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md) and [RUNBOOK.md](./RUNBOOK.md). The outbound `/webhooks` domain does **not** settle PSP transactions.

## What is not implemented or approved

There is no production YouPI settlement/independent bank reconciliation workflow, live YouPI refund executor, automated multi-PSP switching, Rust `PaymentProvider` trait, universal 3DS state graph, BNPL product, Redpanda payment reconciliation service or automatic Razorpay-to-NEFT payout failover established by this source. Historical proposals formerly embedded in this page are available through Git history; they are **not** operational instructions.

Doorstep UPI requires a separately approved recipient and bank-credit mechanism, a distinct delivery-payment intent and an atomic cash/UPI obligation fence; never reuse the prepaid payment row. See [doorstep reconciliation gate](./audit/YOUPI_DOORSTEP_RECONCILIATION_GATE_2026-11-24.md).

Before enabling production online payment, require independent bank evidence, audited settlement/refund/reversal design, Finance and Security approval, guarded PostgreSQL/Redis integration, buyer web and low-end Android negative/retry acceptance and exact-head CI execution. Do not approve based on authored tests or old PR reports.

**Verification runbook:** [YouPI sandbox](./YOUPI_SANDBOX_TESTING.md) · [historical verification and blockers](./qa/YOUPI_PAYMENT_VERIFICATION_REPORT.md) · [release gates](./audit/RELEASE_VERIFICATION_GATES_2026-11-23.md).
