-- Durable order-creation idempotency. The (buyerId, key) unique index is the
-- atomic guard that survives Redis loss; orderId is null while the claim is in
-- flight and is filled in once the order is committed. Additive only.
CREATE TABLE IF NOT EXISTS "OrderCreationIdempotency" (
  "id"          TEXT        NOT NULL,
  "buyerId"     TEXT        NOT NULL,
  "key"         TEXT        NOT NULL,
  "payloadHash" TEXT        NOT NULL,
  "orderId"     TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderCreationIdempotency_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrderCreationIdempotency_buyerId_key_key"
  ON "OrderCreationIdempotency" ("buyerId", "key");

CREATE INDEX IF NOT EXISTS "OrderCreationIdempotency_orderId_idx"
  ON "OrderCreationIdempotency" ("orderId");

CREATE INDEX IF NOT EXISTS "OrderCreationIdempotency_createdAt_idx"
  ON "OrderCreationIdempotency" ("createdAt");

DO $$ BEGIN
  ALTER TABLE "OrderCreationIdempotency" ADD CONSTRAINT "OrderCreationIdempotency_buyerId_fkey"
    FOREIGN KEY ("buyerId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "OrderCreationIdempotency" ADD CONSTRAINT "OrderCreationIdempotency_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
