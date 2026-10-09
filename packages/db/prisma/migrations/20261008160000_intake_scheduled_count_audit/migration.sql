ALTER TABLE "Store" ADD COLUMN "intakeResumeAt" TIMESTAMP(3);

CREATE TABLE "InventoryAdjustment" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "fromQty" INTEGER NOT NULL,
  "toQty" INTEGER NOT NULL,
  "delta" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "InventoryAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InventoryAdjustment_storeId_createdAt_idx" ON "InventoryAdjustment"("storeId", "createdAt");
