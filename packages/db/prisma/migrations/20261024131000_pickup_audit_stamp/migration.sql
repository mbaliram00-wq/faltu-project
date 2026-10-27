-- Additive: audit stamp for the first PICKED_UP transition. Used by the pickup
-- handover flow to prove the store-side handover was consumed before pickup.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickedUpAt" TIMESTAMP(3);