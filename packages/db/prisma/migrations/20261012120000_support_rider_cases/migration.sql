-- SupportCase: riderId for rider-originated cases; buyerId becomes optional.
ALTER TABLE "SupportCase" ALTER COLUMN "buyerId" DROP NOT NULL;
ALTER TABLE "SupportCase" ADD COLUMN "riderId" TEXT;
CREATE INDEX "SupportCase_riderId_idx" ON "SupportCase"("riderId");
