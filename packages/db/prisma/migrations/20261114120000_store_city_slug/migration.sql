-- Give every outlet an explicit config-city association.
-- NULL is retained for legacy outlets; runtime continues to resolve those
-- through CityConfig.defaultStoreId until an operator assigns citySlug.
ALTER TABLE "Store"
  ADD COLUMN "citySlug" TEXT;

CREATE INDEX "Store_citySlug_idx" ON "Store"("citySlug");

-- Bihar is Faltu's launch-state default for newly created outlets.
-- Existing persisted state values are deliberately not rewritten.
ALTER TABLE "Store"
  ALTER COLUMN "state" SET DEFAULT 'BIHAR';
