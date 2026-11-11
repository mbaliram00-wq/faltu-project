-- Add durable Razorpay provider-order correlation to Payment. Additive only:
-- existing rows keep NULL (mock PSP / pre-migration payments) and remain valid.
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "razorpayOrderId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_razorpayOrderId_key" ON "Payment"("razorpayOrderId");
