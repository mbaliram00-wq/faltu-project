-- P0 Stage 0:
--   R1: per-holder SOFT holds — abandoned carts' stock expires on their own TTL
--       (previously one shared row per (store, product, SOFT): every cart add
--       refreshed the WHOLE bucket's TTL, so under steady traffic abandoned
--       units pinned stock and produced phantom out-of-stock).
--   R3: Postgres enums for StockSlot.status and ReturnRequest.status. Order.status
--       stays TEXT with a CHECK constraint: the documented order-list API exposes
--       statusPrefix/statusSuffix/statusContains LIKE filters (openapi.yml), which
--       enum columns cannot express.
-- Data guarantee: every existing status value is produced by the app today and
-- matches the enum labels / CHECK list below; casts fail loudly otherwise.
-- Idempotent: Prisma autocommits DDL statement-by-statement on deploy, so a
-- half-applied run must be replayable (checked column types + guarded creates).

-- ── R1: StockSlot.holderKey ────────────────────────────────────────────────
-- '' = shared bucket for AVAILABLE/HARD/CONSUMED rows; buyer userId for SOFT.
ALTER TABLE "StockSlot" ADD COLUMN IF NOT EXISTS "holderKey" TEXT NOT NULL DEFAULT '';

DROP INDEX IF EXISTS "StockSlot_storeId_productId_status_key";
DO $$ BEGIN
  ALTER TABLE "StockSlot" ADD CONSTRAINT "StockSlot_storeId_productId_status_holderKey_key" UNIQUE
    ("storeId", "productId", "status", "holderKey");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── R3: StockSlotStatus enum ───────────────────────────────────────────────
-- Convert only when the column is still TEXT; skip entirely on replay.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'StockSlot' AND column_name = 'status' AND udt_name = 'text'
  ) THEN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StockSlotStatus') THEN
      CREATE TYPE "StockSlotStatus" AS ENUM ('AVAILABLE', 'SOFT', 'HARD', 'CONSUMED');
    END IF;
    ALTER TABLE "StockSlot" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "StockSlot" ALTER COLUMN "status" TYPE "StockSlotStatus" USING "status"::"StockSlotStatus";
    ALTER TABLE "StockSlot" ALTER COLUMN "status" SET DEFAULT 'AVAILABLE'::"StockSlotStatus";
  END IF;
END $$;

-- ── R3: ReturnStatus enum ──────────────────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'ReturnRequest' AND column_name = 'status' AND udt_name = 'text'
  ) THEN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReturnStatus') THEN
      CREATE TYPE "ReturnStatus" AS ENUM ('PENDING', 'CANCELLED', 'RESOLVED');
    END IF;
    ALTER TABLE "ReturnRequest" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "ReturnRequest" ALTER COLUMN "status" TYPE "ReturnStatus" USING "status"::"ReturnStatus";
    ALTER TABLE "ReturnRequest" ALTER COLUMN "status" SET DEFAULT 'PENDING'::"ReturnStatus";
  END IF;
END $$;

-- ── R3-lite: Order.status CHECK (text column kept for LIKE filters) ────────
DO $$ BEGIN
  ALTER TABLE "Order" ADD CONSTRAINT order_status_check CHECK ("status" IN (
    'CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED',
    'PICKING', 'PACKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT',
    'DELIVERED', 'FAILED_DELIVERY', 'RE_ATTEMPT', 'RETURNED', 'RETURN_REQUESTED',
    'REJECTED', 'CANCELLED', 'REFUNDED', 'SETTLEMENT_PENDING', 'SETTLED'
  ));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
