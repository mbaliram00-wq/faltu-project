-- Buyer account deletion (Google Play / DPDP self-service). Nullable so the
-- expand/contract rule holds: existing rows are untouched live accounts.
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
