-- Durable, request-scoped add-items saga and per-order serialization lease.
-- This migration is additive. No existing order, payment or stock rows are rewritten.

CREATE TABLE IF NOT EXISTS "OrderMutationIdempotency" (
  "id"                 TEXT        NOT NULL,
  "orderId"            TEXT        NOT NULL,
  "buyerId"            TEXT        NOT NULL,
  "key"                TEXT        NOT NULL,
  "payloadHash"        TEXT        NOT NULL,
  "state"              TEXT        NOT NULL DEFAULT 'PREPARED',
  "stockOperationKey"  TEXT        NOT NULL,
  "pricedLines"        JSONB       NOT NULL,
  "baseTotalPaisa"     INTEGER     NOT NULL,
  "addTotalPaisa"      INTEGER     NOT NULL,
  "windowMsRemaining"  INTEGER     NOT NULL,
  "expiresAt"          TIMESTAMP(3) NOT NULL,
  "paymentAmountPaisa" INTEGER,
  "lastErrorCode"      TEXT,
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderMutationIdempotency_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrderMutationIdempotency_orderId_buyerId_key_key"
  ON "OrderMutationIdempotency" ("orderId", "buyerId", "key");

CREATE INDEX IF NOT EXISTS "OrderMutationIdempotency_orderId_state_updatedAt_idx"
  ON "OrderMutationIdempotency" ("orderId", "state", "updatedAt");

CREATE INDEX IF NOT EXISTS "OrderMutationIdempotency_buyerId_createdAt_idx"
  ON "OrderMutationIdempotency" ("buyerId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "OrderMutationIdempotency" ADD CONSTRAINT "OrderMutationIdempotency_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "OrderMutationIdempotency" ADD CONSTRAINT "OrderMutationIdempotency_buyerId_fkey"
    FOREIGN KEY ("buyerId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "OrderMutationLease" (
  "orderId"    TEXT        NOT NULL,
  "leaseToken" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "updatedAt"  TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderMutationLease_pkey" PRIMARY KEY ("orderId")
);

DO $$ BEGIN
  ALTER TABLE "OrderMutationLease" ADD CONSTRAINT "OrderMutationLease_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
