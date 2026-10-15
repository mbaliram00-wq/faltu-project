-- ETERNAL_SPLIT supply (Hyperpure-shaped): replenishment request + inbound
-- receipt. Receiving is the only writer of retail stock (monolith injects
-- restockLines); a coldChain flag marks temperature-controlled batches.
CREATE TABLE "AdCampaign" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "bidPaisa" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdCampaign_storeId_status_idx" ON "AdCampaign"("storeId", "status");
CREATE INDEX "AdCampaign_status_idx" ON "AdCampaign"("status");

ALTER TABLE "AdCampaign" ADD CONSTRAINT "AdCampaign_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ReplenishmentRequest" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReplenishmentRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InboundReceipt" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "coldChain" BOOLEAN NOT NULL DEFAULT false,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboundReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReplenishmentRequest_storeId_status_idx" ON "ReplenishmentRequest"("storeId", "status");

CREATE UNIQUE INDEX "InboundReceipt_requestId_id_key" ON "InboundReceipt"("requestId", "id");

ALTER TABLE "ReplenishmentRequest" ADD CONSTRAINT "ReplenishmentRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InboundReceipt" ADD CONSTRAINT "InboundReceipt_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ReplenishmentRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
