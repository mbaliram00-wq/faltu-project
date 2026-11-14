-- Explicit city ownership for non-default outlets; null preserves legacy defaultStoreId mapping.
ALTER TABLE "Store" ADD COLUMN "citySlug" TEXT;
CREATE INDEX "Store_citySlug_idx" ON "Store"("citySlug");
