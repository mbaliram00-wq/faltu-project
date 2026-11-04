-- Prevent concurrent webhook workers from sending the same pending delivery.
ALTER TABLE "WebhookDelivery"
  ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "leaseToken" TEXT;

DROP INDEX IF EXISTS "WebhookDelivery_deliveredAt_nextAttemptAt_idx";
CREATE INDEX IF NOT EXISTS "WebhookDelivery_deliveredAt_nextAttemptAt_lockedUntil_idx"
  ON "WebhookDelivery" ("deliveredAt", "nextAttemptAt", "lockedUntil");
