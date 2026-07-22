import type { Paisa } from '@faltu/types';

export interface Payment {
  id: string;
  orderId: string;
  userId: string;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED' | 'REFUNDED';
  amountPaisa: Paisa;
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
}
