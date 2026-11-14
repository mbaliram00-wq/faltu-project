-- Explicit city ownership for non-default outlets; null preserves legacy defaultStoreId mapping.
ALTER TABLE "Store" ADD COLUMN "citySlug" TEXT;
CREATE INDEX "Store_citySlug_idx" ON "Store"("citySlug");
-- Bihar-first default for newly-created stores only; existing state values are unchanged.
ALTER TABLE "Store" ALTER COLUMN "state" SET DEFAULT 'BIHAR';
