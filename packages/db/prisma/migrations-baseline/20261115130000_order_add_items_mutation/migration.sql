CREATE TABLE "OrderAddItemsMutation" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "stockOperationKey" TEXT NOT NULL,
  "leaseToken" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "paymentAmountPaisa" INTEGER,
  "response" JSONB,
  "failureCode" TEXT,
  "failureMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrderAddItemsMutation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderAddItemsMutation_buyerId_orderId_idempotencyKey_key"
  ON "OrderAddItemsMutation"("buyerId", "orderId", "idempotencyKey");
CREATE UNIQUE INDEX "OrderAddItemsMutation_stockOperationKey_key"
  ON "OrderAddItemsMutation"("stockOperationKey");
CREATE INDEX "OrderAddItemsMutation_orderId_status_updatedAt_idx"
  ON "OrderAddItemsMutation"("orderId", "status", "updatedAt");
CREATE INDEX "OrderAddItemsMutation_buyerId_createdAt_idx"
  ON "OrderAddItemsMutation"("buyerId", "createdAt");

-- Exactly one unfinished add-items saga may own an order at a time. A failed
-- or completed mutation no longer blocks the buyer's next intentional action.
CREATE UNIQUE INDEX "OrderAddItemsMutation_one_active_order_idx"
  ON "OrderAddItemsMutation"("orderId")
  WHERE "status" NOT IN ('COMPLETED', 'FAILED');

ALTER TABLE "OrderAddItemsMutation"
  ADD CONSTRAINT "OrderAddItemsMutation_buyerId_fkey"
  FOREIGN KEY ("buyerId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderAddItemsMutation"
  ADD CONSTRAINT "OrderAddItemsMutation_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
