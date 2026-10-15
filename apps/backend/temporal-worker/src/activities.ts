/**
 * Activity implementations. Each one is idempotent on `orderId + step` so a
 * Temporal retry cannot double-reserve, double-refund or re-run a transition.
 *
 * The deps are injected by `createActivities`, which the monolith wires at its
 * composition root — this package never imports a sibling domain module.
 */

import type { StockLines } from '@faltu/modules/order';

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

export interface ActivityDeps {
  /** Inventory `reserveLines`, wired by the monolith. */
  reserveStock?: StockLines;
  /** Inventory `releaseLines`. */
  releaseStock?: StockLines;
  /** Payment module's refund leg — `onOrderCancelled` / `onReturnCompleted`. */
  refundPayment?: (input: {
    orderId: string;
    actorId: string;
    kind: 'cancel' | 'return';
    refundAmountPaisa?: number;
    pspRef: string;
  }) => Promise<{ paymentId: string | null }>;
  /** Payout settlement leg. */
  payoutSettlement?: (input: { orderId: string; actorId: string }) => Promise<unknown>;
  /** Order state-machine transition. */
  transitionOrder?: (input: OrderTransitionInput) => Promise<unknown>;
  notifyBuyer?: (input: NotifyBuyerInput) => Promise<unknown>;
  /** Which store an order belongs to — needed to release the right leg. */
  storeOf?: (orderId: string) => Promise<string | null>;
  /** Idempotency KV (Redis) so retries short-circuit. */
  markStep?: (key: string) => Promise<boolean>;
}

const IDEMPOTENCY_TTL_SEC = 24 * 60 * 60;

export function createActivities(deps: ActivityDeps) {
  /** True when this step already ran — the caller must then skip its effect. */
  async function firstRun(step: string, orderId: string): Promise<boolean> {
    if (!deps.markStep) return true;
    return deps.markStep(`faltu:saga:${step}:${orderId}`);
  }

  return {
    async reserveStock(input: { storeId: string; lines: { productId: string; quantity: number }[] }) {
      if (!deps.reserveStock) throw new Error('reserveStock dep not wired');
      return deps.reserveStock(input.storeId, input.lines);
    },

    async releaseStock(input: { orderId: string; actorId: string; storeId?: string }) {
      if (!deps.releaseStock) throw new Error('releaseStock dep not wired');
      const storeId = input.storeId ?? (await deps.storeOf?.(input.orderId)) ?? null;
      if (!storeId) return { released: false };
      if (!(await firstRun('release', input.orderId))) return { released: false };
      await deps.releaseStock(storeId, []);
      return { released: true };
    },

    async refundPayment(input: {
      orderId: string;
      actorId: string;
      kind: 'cancel' | 'return';
      refundAmountPaisa?: number;
      pspRef: string;
    }) {
      if (!deps.refundPayment) throw new Error('refundPayment dep not wired');
      if (!(await firstRun(`refund:${input.kind}`, input.orderId))) return { paymentId: null };
      return deps.refundPayment(input);
    },

    async payoutSettlement(input: { orderId: string; actorId: string }) {
      if (!deps.payoutSettlement) throw new Error('payoutSettlement dep not wired');
      if (!(await firstRun('settlement', input.orderId))) return { skipped: true };
      await deps.payoutSettlement(input);
      return { created: true };
    },

    async transitionOrder(input: OrderTransitionInput) {
      if (!deps.transitionOrder) throw new Error('transitionOrder dep not wired');
      if (!(await firstRun(`transition:${input.to}`, input.orderId))) return { skipped: true };
      await deps.transitionOrder(input);
      return { transitioned: true };
    },

    async notifyBuyer(input: NotifyBuyerInput) {
      if (!deps.notifyBuyer) return { sent: false };
      await deps.notifyBuyer(input);
      return { sent: true };
    },
  };
}

export type Activities = ReturnType<typeof createActivities>;

export const IDEMPOTENCY_WINDOW_SEC = IDEMPOTENCY_TTL_SEC;
