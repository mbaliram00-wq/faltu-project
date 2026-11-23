import type { Paisa } from '@faltu/types';

export interface Payment {
  id: string;
  orderId: string;
  userId: string;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED' | 'REFUNDED';
  amountPaisa: Paisa;
  /** Amount actually refunded (partial-line returns); null = full refund. */
  refundedAmountPaisa: Paisa | null;
  provider: string;
  gatewayTxId?: string;
  /** Razorpay provider order id (checkout handle); null/undefined for mock or pre-creation. */
  razorpayOrderId?: string | null;
  /** Unique, server-bound YouPI hosted-session reference (not proof of payment). */
  youpiPaymentId?: string | null;
  /** Mock-PSP/PSP card fingerprint (card velocity fraud input); null for non-card. */
  cardFingerprint?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Refund ledger row (Stage 1 R4) — final state of one refund chain. */
export type RefundStatus = 'PENDING' | 'PROCESSED' | 'FAILED';

export interface Refund {
  id: string;
  paymentId: string;
  orderId: string;
  amountPaisa: Paisa;
  status: RefundStatus;
  pspRefundId?: string;
  /** Durable PSP operation key (refund_{id}[_{cumulativePaisa}]). */
  idempotencyKey?: string;
  reason?: string;
  actorId?: string;
  /** Support case linked to the durable authorization claim, when applicable. */
  supportCaseId?: string | null;
  /** Null until the matching Support audit note is committed. */
  supportCaseAuditRecordedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCheckoutInput {
  orderId: string;
  userId: string;
  amountPaisa: Paisa;
  provider: string;
  /** Optional Idempotency-Key (POST /payments/checkout) — stored on the Payment row, unique. */
  idempotencyKey?: string;
  /** Mock-PSP/PSP card fingerprint (set by the service from CheckoutBody.cardToken). */
  cardFingerprint?: string;
}
