# Webhooks Reference

**Last Updated:** 2026-11-23
**Status: Partial** — legacy payment callbacks/direct confirmation disabled; non-production YouPI webhook advisory only; outbound partner delivery separate.

> **Related:** [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) · [API.md](./API.md) · [SECURITY.md](./SECURITY.md) · [ADR-011](./adr/011-payment-webhook-idempotency.md)

---

## 1. Current inbound callback contract

| Endpoint | Actual monolith behavior | Financial authority |
| --- | --- | --- |
| `POST /payments/webhook` | Retired; `disableLegacyWebhook: true` → **404** | None |
| `POST /payments/:id/confirm` | Client confirm disabled → **403** | None |
| `POST /payments/youpi/webhook` | Only with enabled non-production YouPI sandbox; verify HMAC raw body, INR amount, IDs/session and deduped advisory receipt → **202** | `confirmed: false` — **no** Payment/Order/Inventory/Refund mutation |
| `/webhooks` | Authenticated outbound partner delivery (leases/retries) | Notifications, **not** settlement |

A route present in the module or OpenAPI may be disabled by the monolith. A signed YouPI notification, callback `202`, UTR or checkout redirect does not prove bank settlement. Preserve historic Razorpay ledger/refund evidence while new Razorpay checkout remains retired.

## 2. Negative acceptance criteria (not current-head test results)

In an isolated disposable test environment check legacy webhook 404, direct confirm 403, disabled YouPI webhook 404, forged signature denial, duplicate/replayed signed receipt handling and successful advisory `202` with `confirmed: false`. Compare payment, order, inventory and refund rows before/after.

## 3a. Internal refund order-side-effect outbox (implemented)

A fully processed refund must advance its order where the order state machine permits it. The payment/refund transaction inserts one `RefundOrderOutbox` row per order, with unique refund and order keys, so multiple refund slices cannot create duplicate order transitions. Partial refund slices do not enqueue this transition.

The monolith worker claims due rows in PostgreSQL using `FOR UPDATE SKIP LOCKED`, a two-minute lease and a per-claim fencing token, calls the idempotent `advanceToRefunded` order operation, and marks the row processed only after that operation returns successfully. Failures return the row to PENDING with exponential retry delay capped at 15 minutes. Expired PROCESSING leases are reclaimable after worker/process failure. Repeated failures are logged at error level after ten attempts; rows are not silently discarded.

`REFUNDED`, `DELIVERED`, `RETURNED`, `REJECTED`, `SETTLEMENT_PENDING` and `SETTLED` order states are acknowledged. Delivered/returned physical lifecycle states are intentionally not rewound to `CANCELLED`, and auto-settlement may advance returned orders before the worker runs; unexpected intermediate states remain retryable. The outbox is distinct from `WebhookDelivery`: it is an internal database-to-domain side effect, not an outbound partner HTTP callback. A successful order transition followed by a worker crash can cause a replay, so the order operation remains idempotent.

Operational inspection (PostgreSQL):

```sql
SELECT "status", COUNT(*) AS rows, MAX("attempts") AS max_attempts,
       MIN("nextAttemptAt") AS oldest_next_attempt,
       MAX("lastError") FILTER (WHERE "lastError" IS NOT NULL) AS latest_error
FROM "RefundOrderOutbox"
GROUP BY "status"
ORDER BY "status";
```

Alert on a growing PENDING backlog, repeated attempts, or any row remaining PROCESSING beyond its two-minute lease. Do not delete stuck rows to clear the backlog; inspect the order state and `lastError`, then repair the underlying condition so the worker can retry.

## 4. Outbound webhooks (implemented)

Partner notification URLs — one webhook endpoint per store (`PartnerWebhook`), admin CRUD at `/webhooks`. Fired on every successful order status transition (`order.status.changed`).

Delivery contract:

1. `POST` to configured URL, `Content-Type: application/json`.
2. Signed with the per-webhook secret: `X-Faltu-Signature: sha256=<hmac-sha256-hex of raw body>` (same format the inbound verifier accepts — see `verifyPartnerWebhook` in `packages/modules/partners`).
3. `X-Faltu-Event: order.status.changed`.
4. Payload: `{ "event": "order.status.changed", "orderId", "storeId", "from", "to", "timestamp" }`.

Retry & disable policy:

1. Each transition enqueues one `WebhookDelivery` outbox row per enabled webhook (durable — survives restarts).
2. Every 2 seconds, each monolith replica claims up to five due rows with PostgreSQL `FOR UPDATE SKIP LOCKED`. A local worker guard allows only one active batch per replica; each batch sends at most five POSTs concurrently. PostgreSQL per-row leases—not Redis—coordinate replicas.
3. Each row receives a 45-second lease and a unique worker token. The worker revalidates and extends ownership immediately before POST, then renews the lease every 15 seconds while the request is active. A stale/superseded owner cannot acknowledge a row after another worker claims it.
4. DNS resolution is bounded to 3 seconds and each HTTP request to 8 seconds. The sender exposes `X-Faltu-Delivery-Id` so receivers can deduplicate retries.
5. Finalization locks the delivery row and parent webhook row in one short PostgreSQL transaction. Failure streak increments, success resets, retry scheduling, auto-disable and delivery acknowledgement commit together. Concurrent failures cannot lose increments, and a stale failure cannot disable an endpoint after a success reset.
6. After five consecutive failures the endpoint is disabled and the failing row is dead-lettered (marked delivered — no DLQ; revisit if volume grows). Re-enabling via admin PATCH resets the failure streak. Exponential backoff remains 2s → 4s → 8s → 16s (cap 60s), scheduled via `nextAttemptAt`.
7. Delivery is best-effort and never blocks the order transition. Semantics are at-least-once: a receiver can see a replay if the sender crashes after the receiver commits but before local acknowledgement; deduplicate by `X-Faltu-Delivery-Id`.


Secret handling: the secret is auto-generated (or caller-supplied, min 16 chars) and returned exactly once at creation — it is never readable again from the API.

## 5. Safe diagnostics

Old shared-secret and client `gatewayTxId` simulation commands are retired and **must not** be used to manually settle a production payment. A sandbox advisory webhook only acknowledges receipt and cannot capture funds.

## 6. Troubleshooting

| Symptom | Action |
| --- | --- |
| Legacy webhook 404 / direct confirm 403 | Expected closed path; do not bypass |
| YouPI webhook 404 (sandbox off) | Expected COD-only configuration |
| YouPI webhook 401/409/503 | Inspect signature/session correlation and safe retry, without leaking secrets |
| Historical refund executor unavailable | Keep ledger unresolved; escalate to independent Finance/provider reconciliation |

## 7. References

- [ERROR_HANDLING.md](./ERROR_HANDLING.md)
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md)
