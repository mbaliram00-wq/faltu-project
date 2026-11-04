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

ALTER TABLE "InboundReceipt"
  ADD CONSTRAINT "InboundReceipt_status_check"
  CHECK ("status" IN ('PENDING', 'COMMITTED'));

ALTER TABLE "InboundReceipt"
  ADD CONSTRAINT "InboundReceipt_quantity_positive_check"
  CHECK ("quantity" > 0);

ALTER TABLE "InboundReceipt"
  ADD CONSTRAINT "inbound_receipt_status_check"
  CHECK ("status" IN ('PENDING', 'COMMITTED'));
