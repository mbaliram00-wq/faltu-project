/**
 * Activity contracts. Workflows reference these interfaces through
 * `proxyActivities`; the implementations live in `activities.ts` and are
 * injected by the monolith at its composition root.
 */

export interface OrderTransitionInput {
  orderId: string;
  actorId: string;
  to: string;
}

export interface NotifyBuyerInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface ReserveStockInput {
  storeId: string;
  lines: { productId: string; quantity: number }[];
}

export interface ReleaseStockInput {
  orderId: string;
  actorId: string;
  /** Explicit leg store; resolved via `storeOf` when omitted. */
  storeId?: string;
}

export interface RefundPaymentInput {
  orderId: string;
  actorId: string;
  kind: 'cancel' | 'return';
  refundAmountPaisa?: number;
  pspRef: string;
}

export interface SettlementInput {
  orderId: string;
  actorId: string;
}

export interface FulfilmentActivities {
  reserveStock(input: ReserveStockInput): Promise<boolean>;
  releaseStock(input: ReleaseStockInput): Promise<{ released: boolean }>;
  refundPayment(input: RefundPaymentInput): Promise<{ paymentId: string | null }>;
  payoutSettlement(input: SettlementInput): Promise<{ created?: boolean; skipped?: boolean }>;
  transitionOrder(input: OrderTransitionInput): Promise<{ transitioned?: boolean; skipped?: boolean }>;
  notifyBuyer(input: NotifyBuyerInput): Promise<{ sent: boolean }>;
}
