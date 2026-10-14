-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "pickerId" TEXT,
ADD COLUMN     "pickerLockedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "location" TEXT;

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "intakeMode" TEXT NOT NULL DEFAULT 'OPEN';

