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
}
