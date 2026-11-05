# Webhooks Reference

**Last Updated:** 2026-11-04
**Status: Partial** — Stage 1 has sim webhook `POST /payments/webhook` (shared secret **or** Razorpay-style HMAC). Real PSP capture still Planned.

> **Related:** [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) · [API.md](./API.md) · [SECURITY.md](./SECURITY.md) · [ADR-011](./adr/011-payment-webhook-idempotency.md)

---

## 1. Stage 1 reality

| Topic | Status |
| --- | --- |
| Public webhook endpoints on monolith | `POST /payments/webhook` (shared secret **or** Razorpay HMAC) |
| Payment confirmation | `POST /payments/:id/confirm` (JWT) or `/payments/webhook` |
| Idempotency store | `ProcessedWebhook` / gatewayTxId dedup in payment module |
| Signature verification of PSP callbacks | Implemented (shared secret **or** `x-razorpay-signature` HMAC over the raw body); live delivery still requires deployment secrets and raw-body middleware |
| Payment state event allowlist | Only authenticated `payment.captured` and `payment.failed` mutate payment state; unsupported events are acknowledged as ignored |
| Refund reconciliation | `refund.processed` / `refund.failed` match an existing ledger row by provider refund ID, payment ID, and amount; processed amount update + ledger transition are atomic and replay-safe |

```mermaid
sequenceDiagram
  participant Client
  participant API as Monolith
  participant DB as PostgreSQL
  Client->>API: POST /payments/checkout
  API->>DB: Payment PENDING
  Note over Client: External PSP flow (out of band)
  Client->>API: POST /payments/:id/confirm { gatewayTxId }
  API->>DB: Dedupe gatewayTxId / mark CONFIRMED
  API-->>Client: Payment CONFIRMED
```

## 2. Confirm API (live stand-in)

| Field | Rule |
| --- | --- |
| Auth | JWT required |
| Body | `{ "gatewayTxId": string }` (see OpenAPI) |
| Replay | Same `gatewayTxId` does not double-charge / double-confirm — `ProcessedWebhook.gatewayTxId` **and** `Payment.gatewayTxId` are `@unique`; confirm is an atomic `PENDING → CONFIRMED` conditional update (loser of a concurrent race re-fetches, side effects fire once) |

Full schemas: [API.md](./API.md) · [openapi.yml](./openapi.yml).

## 3. Inbound webhooks

| Source | Purpose | Security |
| --- | --- | --- |
| Razorpay | `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` | HMAC signature header verification; refund events must match the stored provider refund ID, payment ID, and amount |
| Future maps / SMS | delivery receipts | Provider signatures + IP allowlists |

### Remaining hardening checklist

1. Keep signature verification over the exact raw body.
2. Refund callbacks use the provider refund ID and a PENDING → final ledger transition as the idempotency guard.
3. Unknown or mismatched refund callbacks return non-2xx so delivery can retry; monitor repeated failures operationally.
4. Full-refund order transitions are written to `RefundOrderOutbox` in the same transaction as the refund/payment update. The monolith claims due rows with `FOR UPDATE SKIP LOCKED`, leases them, and retries failures with bounded exponential backoff; consumers must remain idempotent because a crash after the order transition can replay the same row.
5. Add a durable provider-event inbox/DLQ when Stage 2+ event infrastructure is introduced.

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

## 5. Local simulation

Webhook path:

Body shapes:

1. Stage 1: `{ "paymentId": "<uuid>", "gatewayTxId": "<string>" }`
2. Razorpay-like: `payload.payment.entity.id` = gateway tx; `entity.notes.paymentId` = our Payment UUID

Auth options:

1. `x-webhook-secret: $PAYMENT_WEBHOOK_SECRET`
2. `x-razorpay-signature: <hmac-sha256-hex of raw body>` with same secret

```bash
curl -sS -X POST "$API_URL/payments/webhook" \
  -H "x-webhook-secret: $PAYMENT_WEBHOOK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"paymentId":"'"$PAYMENT_ID"'","gatewayTxId":"sim_txn_001"}'
```

## 5b. Confirm API simulation

Stage 1:

```bash
# After checkout, confirm with a unique gatewayTxId
curl -sS -X POST "$API_URL/payments/$PAYMENT_ID/confirm" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"gatewayTxId":"sim_txn_001"}'
# Replay same gatewayTxId — should be idempotent
```

## 6. Troubleshooting

| Issue | Action |
| --- | --- |
| Confirm 404 | Wrong payment id / ownership |
| Duplicate capture concern | Check DB for single CONFIRMED + processed row |
| Future webhook 401 from PSP | Signature secret mismatch |

## 7. References

- [ERROR_HANDLING.md](./ERROR_HANDLING.md)
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md)
