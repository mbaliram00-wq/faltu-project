-- Support refund authorization claims.
-- A support refund records its case before contacting the PSP. The case link
-- remains on the durable Refund row while the provider is pending or the
-- matching Support audit note has not yet committed. Case mutation code uses
-- this link to prevent closure/reclassification during reconciliation.
-- Safe to replay if a deployment stopped after any statement.

ALTER TABLE "Refund"
  ADD COLUMN IF NOT EXISTS "supportCaseId" TEXT;

ALTER TABLE "Refund"
  ADD COLUMN IF NOT EXISTS "supportCaseAuditRecordedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Refund_supportCaseId_idx"
  ON "Refund" ("supportCaseId");

DO $$ BEGIN
  ALTER TABLE "Refund"
    ADD CONSTRAINT "Refund_supportCaseId_fkey"
    FOREIGN KEY ("supportCaseId") REFERENCES "SupportCase"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
