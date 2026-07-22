# ADR-011: Payment Webhook Idempotency (apps/backend/payment runtime)

**Status:** Accepted **Date:** 2026-07-09 **Last Updated:** 2026-07-17 **Cross-reference:**
[`DECISIONS.md`](../DECISIONS.md#adr-011-payment-webhook-idempotency-appsbackendpayment-runtime)

## Context

Compose runs `apps/backend/payment`, which used `Payment.upsert` without event-level dedup. `ProcessedWebhook` existed
in schema but was unused on the runtime path. Razorpay is at-least-once.

## Decision

1. Home: `apps/backend/payment` only (Compose runtime).
2. Webhook proof: `IdempotencyService.executeOperation` + `ProcessedWebhook` + atomic `$transaction` with `Payment`.
3. Client intake (`/checkout`, `/initiate`, `POST /`): `initiatePayment` + IdempotencyService +
   `Payment.idempotencyKey` + P2002 race recovery.
4. Stay on `Payment` dialect with create-on-miss; block CONFIRMED regression.
5. No Order notify this PR.

## Consequences

- **Gain:** Money-safe webhook on the path that actually runs; lights up ProcessedWebhook; shared idempotency seam.
- **Lose / follow-ups:** Client intake race, Order reconciliation, dual-home kill remain separate PRs.
