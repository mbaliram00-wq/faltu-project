-- Preserve historical Razorpay references and financial ledger records.
-- This nullable unique session ID is assigned only after validating YouPI's
-- server-to-server checkout response, never from a buyer-supplied reference.
ALTER TABLE "Payment"
  ADD COLUMN IF NOT EXISTS "youpiPaymentId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Payment_youpiPaymentId_key"
  ON "Payment" ("youpiPaymentId");
