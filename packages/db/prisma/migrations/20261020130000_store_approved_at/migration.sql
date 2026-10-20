-- Admin approval stamp for self-registered partner restaurants (partner auth).
-- Nullable so the expand/contract rule holds: existing rows are live stores
-- and stay untouched. A NULL approvedAt means "pending admin approval" — the
-- store may not open intake until an admin stamps it.
ALTER TABLE "Store" ADD COLUMN "approvedAt" TIMESTAMP(3);

-- Backfill: stores that already exist were onboarded before the approval
-- gate, so they are trusted. Only stores created AFTER this migration start
-- with approvedAt = NULL (pending admin approval).
UPDATE "Store" SET "approvedAt" = "updatedAt" WHERE "approvedAt" IS NULL;
