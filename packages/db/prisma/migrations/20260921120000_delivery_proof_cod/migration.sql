-- AlterTable
ALTER TABLE "Order"
  ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT 'PREPAID',
  ADD COLUMN "codDuePaisa" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "codCollectedPaisa" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "codStatus" TEXT NOT NULL DEFAULT 'NONE';

-- CreateTable
CREATE TABLE "DeliveryProof" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'OTP',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "otpHash" TEXT,
    "photoUrl" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryProof_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryProof_orderId_key" ON "DeliveryProof"("orderId");

-- CreateIndex
CREATE INDEX "DeliveryProof_riderId_idx" ON "DeliveryProof"("riderId");

-- AddForeignKey
ALTER TABLE "DeliveryProof" ADD CONSTRAINT "DeliveryProof_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
