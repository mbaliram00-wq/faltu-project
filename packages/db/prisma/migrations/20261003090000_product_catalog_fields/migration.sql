-- Grocery catalog identity (docs/apps/buyer-mobile/PRODUCT_DETAILS.md):
-- brand/pack/unit for display + unit price, MRP for discount, gallery, variant groups.
-- Variants are sibling Product rows sharing variantGroupId — cart/order SKU stays Product.id (ADR-005).
ALTER TABLE "Product" ADD COLUMN     "brand" TEXT,
ADD COLUMN     "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mrpPaisa" INTEGER,
ADD COLUMN     "packSize" TEXT,
ADD COLUMN     "unit" TEXT,
ADD COLUMN     "variantGroupId" TEXT,
ADD COLUMN     "variantLabel" TEXT;

-- CreateIndex
CREATE INDEX "Product_variantGroupId_idx" ON "Product"("variantGroupId");
