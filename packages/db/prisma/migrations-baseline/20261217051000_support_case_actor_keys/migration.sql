-- Store cases already have a (storeId, idempotencyKey) constraint.
-- PostgreSQL permits multiple NULLs, so buyer and rider need their own keys.
-- Build both together. Refuse existing duplicates without merging any histories.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "SupportCase"
    WHERE "buyerId" IS NOT NULL AND "idempotencyKey" IS NOT NULL
    GROUP BY "buyerId", "idempotencyKey" HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM "SupportCase"
    WHERE "riderId" IS NOT NULL AND "idempotencyKey" IS NOT NULL
    GROUP BY "riderId", "idempotencyKey" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate support case operation keys require owner review before migration';
  END IF;
END $$;
CREATE UNIQUE INDEX "SupportCase_buyerId_idempotencyKey_key"
  ON "SupportCase" ("buyerId", "idempotencyKey");
CREATE UNIQUE INDEX "SupportCase_riderId_idempotencyKey_key"
  ON "SupportCase" ("riderId", "idempotencyKey");
COMMIT;
