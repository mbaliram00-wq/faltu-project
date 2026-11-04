-- Durable supplier receipt claim/recovery state.
-- Existing receipt rows represent already-applied stock mutations, so backfill
-- them as COMMITTED. New receipts reserve quantity as PENDING until inventory
-- restocking has been durably confirmed.
ALTER TABLE "InboundReceipt"
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'COMMITTED';

ALTER TABLE "InboundReceipt"
  ALTER COLUMN "status" SET DEFAULT 'PENDING';

CREATE INDEX "InboundReceipt_requestId_status_idx"
  ON "InboundReceipt"("requestId", "status");
