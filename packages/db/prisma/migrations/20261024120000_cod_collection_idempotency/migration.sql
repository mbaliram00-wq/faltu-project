-- P0: COD collection ledger + idempotency guard.
-- `Order.codCollectedPaisa` stays the running total; this table records each
-- accepted collect request and its caller-supplied key. The unique
-- (orderId, idempotencyKey) index is what makes a replay safe: the second
-- request reads the committed row instead of adding the amount again.
-- Additive only — no existing column or row is touched.

CREATE TABLE IF NOT EXISTS "CodCollection" (
  "id"             TEXT        NOT NULL,
  "orderId"        TEXT        NOT NULL,
  "idempotencyKey" TEXT        NOT NULL,
  "amountPaisa"    INTEGER     NOT NULL,
  "actorId"        TEXT        NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CodCollection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CodCollection_orderId_idempotencyKey_key"
  ON "CodCollection" ("orderId", "idempotencyKey");

CREATE INDEX IF NOT EXISTS "CodCollection_orderId_idx" ON "CodCollection" ("orderId");
CREATE INDEX IF NOT EXISTS "CodCollection_createdAt_idx" ON "CodCollection" ("createdAt");

DO $$ BEGIN
  ALTER TABLE "CodCollection" ADD CONSTRAINT "CodCollection_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
