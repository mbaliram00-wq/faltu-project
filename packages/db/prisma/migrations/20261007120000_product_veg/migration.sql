-- Explicit vegetarian flag; null = unknown (clients fall back to keyword heuristic).
ALTER TABLE "Product" ADD COLUMN "veg" BOOLEAN;
