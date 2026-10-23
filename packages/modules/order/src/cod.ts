/**
 * Cash-on-delivery collection (Phase 4). Money is integer paisa; collection can
 * be partial and the status always reflects what is still outstanding.
 */
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import * as repo from './repository.js';
import type { Order } from './types.js';

export type CodStatus =
  | 'NONE'
  | 'UNPAID'
  | 'PARTIAL'
  | 'PAID'
  | 'FAILED'
  | 'PENDING'
  | 'RECONCILIATION_REQUIRED';

export interface CodView {
  orderId: string;
  paymentMethod: string;
  duePaisa: number;
  collectedPaisa: number;
  outstandingPaisa: number;
  status: CodStatus;
}

export function codView(order: Order): CodView {
  const duePaisa = order.codDuePaisa ?? 0;
  const collectedPaisa = order.codCollectedPaisa ?? 0;
  return {
    orderId: order.id,
    paymentMethod: order.paymentMethod ?? 'PREPAID',
    duePaisa,
    collectedPaisa,
    outstandingPaisa: Math.max(0, duePaisa - collectedPaisa),
    status: (order.codStatus ?? 'NONE') as CodStatus,
  };
}

export async function getCod(orderId: string): Promise<CodView> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  return codView(order);
}

/** Record a collection; status becomes PAID once the full amount is in. */
export async function collectCod(orderId: string, amountPaisa: number): Promise<CodView> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if ((order.paymentMethod ?? 'PREPAID') !== 'COD') {
    throw conflict('Order is not cash on delivery', { code: 'NOT_COD' });
  }
  // A cancelled/rejected/returned order cannot be collected against: the cash
  // never came in and the order is dead. Collecting would create a false
  // financial record.
  const terminal = new Set(['CANCELLED', 'REJECTED', 'RETURNED', 'REFUNDED']);
  if (terminal.has(order.status)) {
    throw conflict(`Cannot collect COD on a ${order.status} order`, {
      code: 'COD_ORDER_TERMINAL',
      status: order.status,
    });
  }
  if (!Number.isInteger(amountPaisa) || amountPaisa <= 0) {
    throw badRequest('amountPaisa must be a positive integer');
  }
  const duePaisa = order.codDuePaisa ?? 0;
  const currentCollected = order.codCollectedPaisa ?? 0;
  const collectedPaisa = currentCollected + amountPaisa;
  if (collectedPaisa > duePaisa) {
    throw badRequest('Collected exceeds amount due', {
      code: 'COD_OVERPAY',
      duePaisa,
      collectedPaisa,
    });
  }
  const status: CodStatus = collectedPaisa >= duePaisa ? 'PAID' : 'PARTIAL';
  // Optimistic concurrency: the update only lands if nobody else collected
  // in between (codCollectedPaisa still equals what we read). A lost race
  // returns null → conflict instead of silently overwriting the other rider's
  // collection.
  const updated = await repo.updateCod(orderId, { collectedPaisa, status }, currentCollected);
  if (!updated) {
    throw conflict('COD collection raced — retry', { code: 'COD_COLLECT_RACE' });
  }
  return codView(updated);
}

/** Collection failed (customer could not pay) — order goes to failed delivery. */
export async function failCod(orderId: string): Promise<CodView> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if ((order.paymentMethod ?? 'PREPAID') !== 'COD') {
    throw conflict('Order is not cash on delivery', { code: 'NOT_COD' });
  }
  const terminal = new Set(['CANCELLED', 'REJECTED', 'RETURNED', 'REFUNDED']);
  if (terminal.has(order.status)) {
    throw conflict(`Cannot fail COD on a ${order.status} order`, {
      code: 'COD_ORDER_TERMINAL',
      status: order.status,
    });
  }
  const updated = await repo.updateCod(orderId, { status: 'FAILED' });
  return codView(updated ?? order);
}
