-- CreateTable
CREATE TABLE "StockOperation" (
    "id" TEXT NOT NULL,
    "operationKey" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'committed',
    "requestHash" TEXT NOT NULL,
    "response" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockOperation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StockOperation_operationKey_key" ON "StockOperation"("operationKey");

-- CreateIndex
CREATE INDEX "StockOperation_storeId_createdAt_idx" ON "StockOperation"("storeId", "createdAt");

-- CreateIndex
CREATE INDEX "StockOperation_status_createdAt_idx" ON "StockOperation"("status", "createdAt");
