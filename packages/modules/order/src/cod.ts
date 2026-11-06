/**
 * Cash-on-delivery collection (Phase 4). Money is integer paisa; collection can
 * be partial and the status always reflects what is still outstanding.
 *
 * Every collect is keyed by a caller-supplied Idempotency-Key. The durable
 * ledger (`CodCollection`) enforces it: retries and concurrent double-taps of
 * the same request can only ever add the cash once. The client key is
 * required — an unkeyed request is rejected rather than guessed.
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

export interface CollectCodOptions {
  /** Client-generated, unique per collection attempt; reused only on retry. */
  idempotencyKey: string;
  /** Tender reported by the rider. This is not a PSP verification claim. */
  method?: 'CASH' | 'UPI';
  /** Rider/ops user recording the collection. */
  actorId: string;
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

/**
 * Record a collection; status becomes PAID once the full amount is in.
 *
 * All validation that depends on the current order happens inside the
 * repository transaction, so two concurrent requests cannot both read an
 * outstanding balance and both collect against it. A replay of an already
 * committed key returns the committed order unchanged.
 */
export async function collectCod(
  orderId: string,
  amountPaisa: number,
  opts: CollectCodOptions,
): Promise<CodView> {
  if (!opts.idempotencyKey) {
    throw badRequest('Idempotency-Key header is required for COD collection');
  }
  const { order } = await repo.recordCodCollection({
    orderId,
    amountPaisa,
    // No default: a rider who did not report the tender must leave the ledger
    // method unknown, not commit guessed CASH history.
    method: opts.method,
    idempotencyKey: opts.idempotencyKey,
    actorId: opts.actorId,
  });
  return codView(order);
}

/**
 * Collection failed (customer could not pay) — flagged for reconciliation, not
 * silently lost. Never overwrites a PAID collection; a repeated failure is
 * idempotent and returns the current view.
 */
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
  const updated = await repo.markCodFailed(orderId);
  if (updated) return codView(updated);
  // Lost the guarded update: either already PAID (must not be masked as a
  // failure) or already FAILED (retry is a no-op).
  const current = await repo.findOrderById(orderId);
  if (!current) throw notFound('Order');
  if (current.codStatus === 'PAID') {
    throw conflict('COD already fully collected', { code: 'COD_ALREADY_PAID' });
  }
  return codView(current);
}


/** Return the exact committed collection for a retry key (404 = not recorded). */
export async function getCodCollectionAttempt(
  orderId: string,
  idempotencyKey: string,
): Promise<{ amountPaisa: number; method: 'CASH' | 'UPI' | null; createdAt: string }> {
  const row = await repo.findCodCollectionAttempt(orderId, idempotencyKey);
  if (!row) throw notFound('COD collection attempt');
  return { amountPaisa: row.amountPaisa, method: row.method, createdAt: row.createdAt.toISOString() };
}
