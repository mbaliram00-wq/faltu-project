-- Phase 9: capture the rider-reported tender for every new COD collection.
-- Existing rows remain NULL: their historical cash/UPI method is unknown and
-- must never be inferred or backfilled as CASH.

ALTER TABLE "CodCollection"
  ADD COLUMN IF NOT EXISTS "method" TEXT;

DO $$ BEGIN
  ALTER TABLE "CodCollection"
    ADD CONSTRAINT "CodCollection_method_check"
    CHECK ("method" IS NULL OR "method" IN ('CASH', 'UPI'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
