-- Persist Support refund authorization in the financial ledger.
-- A pending PSP request or an unrecorded audit note keeps the linked case
-- immutable (status/intent) until the refund can be safely reconciled.
ALTER TABLE "Refund"
  ADD COLUMN "supportCaseId" TEXT,
  ADD COLUMN "supportCaseAuditRecordedAt" TIMESTAMP(3);

ALTER TABLE "Refund"
  ADD CONSTRAINT "Refund_supportCaseId_fkey"
  FOREIGN KEY ("supportCaseId")
  REFERENCES "SupportCase"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;

CREATE INDEX "Refund_supportCaseId_status_supportCaseAuditRecordedAt_idx"
  ON "Refund"("supportCaseId", "status", "supportCaseAuditRecordedAt");
