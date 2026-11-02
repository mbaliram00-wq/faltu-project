-- Durable internal outbox for the order transition that follows a full refund.
-- The refund FK is restrictive: finance audit rows cannot be removed while an
-- unprocessed order side effect still references them.
CREATE TABLE "RefundOrderOutbox" (
  "id" TEXT NOT NULL,
  "refundId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "actorId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3),
  "leaseToken" TEXT,
  "lastError" TEXT,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RefundOrderOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RefundOrderOutbox_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RefundOrderOutbox_refundId_key" ON "RefundOrderOutbox"("refundId");
CREATE INDEX "RefundOrderOutbox_status_nextAttemptAt_idx" ON "RefundOrderOutbox"("status", "nextAttemptAt");
CREATE INDEX "RefundOrderOutbox_status_lockedUntil_idx" ON "RefundOrderOutbox"("status", "lockedUntil");
CREATE UNIQUE INDEX "RefundOrderOutbox_orderId_key" ON "RefundOrderOutbox"("orderId");
