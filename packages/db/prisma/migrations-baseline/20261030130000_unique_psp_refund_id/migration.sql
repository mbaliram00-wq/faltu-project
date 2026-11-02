-- Ensure one internal refund ledger row maps to one provider refund.
-- PostgreSQL UNIQUE permits multiple NULL values, which is required for
-- ledger-only/dev refunds that do not have a PSP identifier.
-- Fail explicitly rather than silently choosing a row if historical data is
-- already ambiguous; operators must reconcile duplicates before retrying.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Refund"
    WHERE "pspRefundId" IS NOT NULL
    GROUP BY "pspRefundId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate non-null Refund.pspRefundId values exist; reconcile them before applying this migration';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "Refund_pspRefundId_key"
  ON "Refund" ("pspRefundId");
