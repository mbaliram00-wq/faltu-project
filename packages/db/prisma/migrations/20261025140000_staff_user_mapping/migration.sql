-- Phase 1.4: link operational Staff records to authenticated User accounts.
-- Backward compatible: existing Staff rows remain with NULL userId and are
-- not treated as proof of identity until explicitly mapped.

ALTER TABLE "Staff" ADD COLUMN IF NOT EXISTS "userId" TEXT;

DO $$ BEGIN
  ALTER TABLE "Staff" ADD CONSTRAINT "Staff_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Multiple NULL mappings are allowed by PostgreSQL. Non-null user/store pairs
-- are unique, preventing duplicate active mappings for the same account/store.
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_storeId_userId_key"
  ON "Staff"("storeId", "userId");

CREATE INDEX IF NOT EXISTS "Staff_userId_idx"
  ON "Staff"("userId");
