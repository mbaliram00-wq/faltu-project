-- P0/P1: proof policy fields + pickup handover table.
-- DeliveryProof gains the challenge lifecycle (nonce, request/expire stamps) so a
-- challenge is single-use and time-boxed; attempts are cumulative across
-- re-requests (a re-request no longer resets the brute-force budget).
-- PickupHandover is the store-side proof that the bag was handed over: the
-- partner app issues a short-lived code, the rider redeems it when moving to
-- PICKED_UP. Gated behind the `pickup_handover_verification` flag (default off),
-- so existing orders are unaffected until the feature is enabled.
-- Additive only — no existing column or row is touched.

ALTER TABLE "DeliveryProof"
  ADD COLUMN IF NOT EXISTS "requestedNonce" TEXT,
  ADD COLUMN IF NOT EXISTS "requestedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "PickupHandover" (
  "id"          TEXT           NOT NULL,
  "orderId"     TEXT           NOT NULL,
  "code"        TEXT           NOT NULL,
  "issuedBy"    TEXT           NOT NULL,
  "riderId"     TEXT,
  "redeemedAt"  TIMESTAMP(3),
  "expiresAt"   TIMESTAMP(3)   NOT NULL,
  "createdAt"   TIMESTAMP(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PickupHandover_pkey" PRIMARY KEY ("id")
);

-- At most one ACTIVE handover per order; issuing a new code deletes the old
-- unredeemed one (see repository.createPickupHandover).
CREATE UNIQUE INDEX IF NOT EXISTS "PickupHandover_orderId_key"
  ON "PickupHandover" ("orderId");

CREATE INDEX IF NOT EXISTS "PickupHandover_expiresAt_idx" ON "PickupHandover" ("expiresAt");
CREATE INDEX IF NOT EXISTS "PickupHandover_code_idx" ON "PickupHandover" ("code");

DO $$ BEGIN
  ALTER TABLE "PickupHandover" ADD CONSTRAINT "PickupHandover_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;