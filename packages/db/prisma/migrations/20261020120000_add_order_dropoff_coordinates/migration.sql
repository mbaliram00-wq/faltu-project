-- Drop-off coordinates on the order (the buyer's pin / saved delivery pin).
-- Nullable so the expand/contract rule holds: existing rows stay valid and
-- every consumer degrades honestly when the destination is unknown.
ALTER TABLE "Order" ADD COLUMN "deliveryLat" DOUBLE PRECISION;
ALTER TABLE "Order" ADD COLUMN "deliveryLng" DOUBLE PRECISION;
