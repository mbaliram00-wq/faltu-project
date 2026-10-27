-- P0 Stage 1, R4: refund ledger.
-- One row per (payment, idempotency key) — the key is exactly what the PSP
-- received, so a crash-replay of the same refund UPDATES this row (unique) and
-- can never register a second money-out. Reasons not to overload Payment for
-- this: refundedAmountPaisa cannot name the PSP refund id, the actor, the
-- reason, or support per-amount partial chains (return-path refunds).
-- Idempotent: guarded create, replayable statement-by-statement (same pattern
-- as migration 20261021120000).

CREATE TABLE IF NOT EXISTS "Refund" (
  "id"             TEXT        NOT NULL,
  "paymentId"      TEXT        NOT NULL,
  "orderId"        TEXT        NOT NULL,
  "amountPaisa"    INTEGER     NOT NULL,
  "status"         TEXT        NOT NULL DEFAULT 'PENDING',
  "pspRefundId"    TEXT,
  "reason"         TEXT,
  "actorId"        TEXT,
  "idempotencyKey" TEXT        NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Refund_idempotencyKey_key" ON "Refund" ("idempotencyKey");

CREATE INDEX IF NOT EXISTS "Refund_paymentId_idx" ON "Refund" ("paymentId");
CREATE INDEX IF NOT EXISTS "Refund_orderId_idx" ON "Refund" ("orderId");
CREATE INDEX IF NOT EXISTS "Refund_status_idx" ON "Refund" ("status");

DO $$ BEGIN
  ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey"
    FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
