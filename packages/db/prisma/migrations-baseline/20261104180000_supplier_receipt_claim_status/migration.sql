-- Durable supplier receipt claims.
-- Existing rows came from the legacy receive flow, which posted stock before
-- inserting the receipt, so preserve them as APPLIED. New rows explicitly start
-- PENDING unless the receipt is audit-only for a restaurant store.
ALTER TABLE "InboundReceipt"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'APPLIED';

CREATE INDEX IF NOT EXISTS "InboundReceipt_requestId_status_idx"
  ON "InboundReceipt" ("requestId", "status");

DO $$ BEGIN
  ALTER TABLE "InboundReceipt"
    ADD CONSTRAINT "InboundReceipt_status_check"
    CHECK ("status" IN ('PENDING', 'APPLIED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
