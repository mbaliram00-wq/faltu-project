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
  /** Mock-PSP/PSP card fingerprint (card velocity fraud input); null for non-card. */
  cardFingerprint?: string | null;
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
