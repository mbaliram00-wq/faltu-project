-- Attribute every physical count correction to the authenticated operator.
-- Nullable for historical rows that predate actor capture.
ALTER TABLE "InventoryAdjustment"
  ADD COLUMN "actorId" TEXT,
  ADD COLUMN "actorRole" TEXT,
  ADD COLUMN "reason" TEXT;
