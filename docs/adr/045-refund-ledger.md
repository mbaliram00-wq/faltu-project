# ADR-045: Refund ledger (`Refund` rows) as the money-out audit trail

**Status:** Accepted **Date:** 2026-10-22 **Last Updated:** 2026-10-22 **Author:** Faltu engineering
**Cross-reference:** [ADR-005](005-paisa-arithmetic.md), [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md), [docs/modules/payment.md](../modules/payment.md)

## Context

`Payment` carried the refund state: `status = 'REFUNDED'`, `refundedAmountPaisa`, and a
`refundRetryCount`. That is enough to answer "is this payment refunded?" and nothing else.

Money questions finance and support actually ask:

- Which PSP refund id corresponds to this money-out?
- Who issued it, and under which reason?
- Did a retry create a **second** refund, or update the first one?
- What is the total refunded per window, and how much of it actually settled?

None of that was answerable. `Payment.refundedAmountPaisa` is a single number on a single row —
two partial refunds, a failed attempt and a successful retry all collapse into it. There was no
per-attempt row, no PSP id, no actor, and no reason.

The PSP-side idempotency was already correct — the refund call carried
`Idempotency-Key: refund_{paymentId}` — so a crash-replay could not move money twice. But the
*ledger* could not show that: nothing recorded that a refund had been attempted, with which key,
and in which state.

Constraints:

- Money is integer paisa only (ADR-005); a ledger row that cannot represent "₹0.50 refunded"
  is useless.
- Modules must not import siblings (ADR-013): the ledger lives in the payment module; the
  support case that authorizes a support-role refund is reached through an injected gate.
- Migrations must be replayable (the repo's historical migration chain is not — hand-written
  migrations are applied with `prisma migrate deploy`).

## Decision

Add a `Refund` model — one row per **refund chain**, keyed by the same idempotency key the PSP
received.

```prisma
model Refund {
  id             String   @id @default(uuid())
  paymentId      String
  orderId        String
  amountPaisa    Int
  status         String   @default("PENDING")   // PENDING | PROCESSED | FAILED
  pspRefundId    String?
  reason         String?
  actorId        String?
  idempotencyKey String   @unique             // refund_{paymentId} | refund_{paymentId}_{amountPaisa}
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  payment        Payment  @relation(fields: [paymentId], references: [id])
}
```

Rules:

1. **One row per chain, not per attempt.** A full refund uses `refund_{paymentId}`; a partial
   refund uses `refund_{paymentId}_{amountPaisa}` so two different partial amounts can never
   collide on the PSP or in the ledger. The key is unique, so a replay **updates** the row.
2. **State machine:** `PENDING` (PSP holds it) → `PROCESSED` (money back) or `FAILED` (PSP
   refused). The payment row only flips to `REFUNDED` after the money is back.
3. **Write the ledger row before the side effect.** The row is written before `onRefunded`
   advances the order, so the audit record survives a failing state-advance hook.
4. **Read surface:** `GET /payments/refunds` (admin/support) returns the rows plus a window
   rollup (`totalAmountPaisa`, `processedAmountPaisa`, `count`).
5. **Support authorization (R7):** a support-role refund must pass `caseId` of an open
   refund-intent support case bound to the payment's order. The check is an injected
   `supportRefunds` gate, wired at the monolith composition root — the payment module never
   imports the support module.

## Consequences

### Positive

- Every money-out is auditable: amount, actor, reason, PSP id, state, timestamp.
- A retry is provably the *same* refund (same key, one row) — the "no double credit" property
  is now visible in the data, not only in the code.
- Finance can compute refunded totals per window without scanning payments.
- Partial refunds become first-class: per-amount chains, each independently auditable.

### Negative

- One more table to write on every refund path (including the return-completion path).
- The ledger and `Payment.refundedAmountPaisa` can disagree if one write succeeds and the
  other fails. The ledger row is written first, so the *conservative* direction is
  "ledger says PROCESSED, payment not yet flipped" — the payment flip is the idempotent step.

### Neutral

- `GET /payments/refunds` is staff-only; buyers never see refund rows.
- The status column is TEXT (not a Postgres enum) — consistent with `Payment.status` and with
  the `Order.status` decision (ADR: LIKE-flagged status filters).

## Alternatives Considered

| Alternative | Reason for Rejection                                                                 |
| ----------- | ------------------------------------------------------------------------------------- |
| Keep `Payment` as the only refund record | Cannot answer "which PSP id / who / why", and cannot represent a retry chain.      |
| One row per attempt (no idempotency key) | A crash between the PSP call and the ledger write would create a second money-out.  |
| Json blob of refunds on `Payment` | No unique key → no replay protection; no per-row index for the finance rollup.     |
| Timestamped event rows on `OrderEvent` | `OrderEvent` is the order-state trail; money rows need their own status lifecycle.  |

## Migration Plan

1. Migration `20261022090000_refund_ledger` — `CREATE TABLE IF NOT EXISTS` + guarded unique index
   and foreign key, so a half-applied run is replayable.
2. Existing payments are untouched: rows appear from the first refund onwards. Back-filling
   historical refunds is an ops decision (the PSP dashboard is the source of truth), not a
   code path.
3. `GET /payments/refunds` ships with the table — empty ledger, no behavior change.

## Reference

- [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) — refund idempotency table
- [docs/modules/payment.md](../modules/payment.md) — module surface
- [E2E_TEST_PLAN.md](../research/swiggy-ecosystem/E2E_TEST_PLAN.md) — J3 (cancel → refund → ledger row)
