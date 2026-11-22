-- Signed YouPI callback receipts are advisory: these rows NEVER confirm
-- payments, refunds, orders, inventory or settlement. Independent of the
-- ProcessedWebhook financial-confirmation ledger.
-- Additive, non-destructive; preserves all historical PSP/financial rows.
CREATE TABLE IF NOT EXISTS "YoupiWebhookDelivery" (
  "deliveryKey" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "gatewayPaymentId" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "bodySha256" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "YoupiWebhookDelivery_pkey" PRIMARY KEY ("deliveryKey")
);

CREATE INDEX IF NOT EXISTS "YoupiWebhookDelivery_paymentId_receivedAt_idx"
  ON "YoupiWebhookDelivery" ("paymentId", "receivedAt");

DO $$ BEGIN
  ALTER TABLE "YoupiWebhookDelivery" ADD CONSTRAINT "YoupiWebhookDelivery_paymentId_fkey"
    FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
