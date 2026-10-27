-- Phase 1 P0 remediation: constrain free-text status vocabularies and money
-- non-negativity at the database boundary.
-- Idempotent: drop the named constraint first so an incorrectly defined
-- constraint with the same name cannot be silently preserved.

ALTER TABLE "Payment" DROP CONSTRAINT IF EXISTS payment_status_check;
ALTER TABLE "Payment" ADD CONSTRAINT payment_status_check
  CHECK ("status" IN ('PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED'));

ALTER TABLE "Refund" DROP CONSTRAINT IF EXISTS refund_status_check;
ALTER TABLE "Refund" ADD CONSTRAINT refund_status_check
  CHECK ("status" IN ('PENDING', 'PROCESSED', 'FAILED'));

ALTER TABLE "DispatchAssignment" DROP CONSTRAINT IF EXISTS dispatch_assignment_status_check;
ALTER TABLE "DispatchAssignment" ADD CONSTRAINT dispatch_assignment_status_check
  CHECK ("status" IN ('CREATED', 'ASSIGNED'));

ALTER TABLE "DispatchOffer" DROP CONSTRAINT IF EXISTS dispatch_offer_status_check;
ALTER TABLE "DispatchOffer" ADD CONSTRAINT dispatch_offer_status_check
  CHECK ("status" IN ('OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN'));

ALTER TABLE "DeliveryProof" DROP CONSTRAINT IF EXISTS delivery_proof_status_check;
ALTER TABLE "DeliveryProof" ADD CONSTRAINT delivery_proof_status_check
  CHECK ("status" IN ('PENDING', 'VERIFIED', 'FAILED'));

ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS order_money_nonnegative_check;
ALTER TABLE "Order" ADD CONSTRAINT order_money_nonnegative_check
  CHECK ("totalPaisa" >= 0 AND "deliveryFeePaisa" >= 0 AND "surgeFeePaisa" >= 0
         AND "codDuePaisa" >= 0 AND "codCollectedPaisa" >= 0
         AND "surgeMultiplier" >= 0);

ALTER TABLE "Payment" DROP CONSTRAINT IF EXISTS payment_money_nonnegative_check;
ALTER TABLE "Payment" ADD CONSTRAINT payment_money_nonnegative_check
  CHECK ("amountPaisa" >= 0 AND COALESCE("refundedAmountPaisa", 0) >= 0);

ALTER TABLE "Refund" DROP CONSTRAINT IF EXISTS refund_money_nonnegative_check;
ALTER TABLE "Refund" ADD CONSTRAINT refund_money_nonnegative_check
  CHECK ("amountPaisa" >= 0);

ALTER TABLE "StockSlot" DROP CONSTRAINT IF EXISTS stock_slot_quantity_nonnegative_check;
ALTER TABLE "StockSlot" ADD CONSTRAINT stock_slot_quantity_nonnegative_check
  CHECK (quantity >= 0);

ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS order_item_money_nonnegative_check;
ALTER TABLE "OrderItem" ADD CONSTRAINT order_item_money_nonnegative_check
  CHECK (quantity >= 1 AND "unitPricePaisa" >= 0);
