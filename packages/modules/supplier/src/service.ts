import { prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';

/**
 * ETERNAL_SPLIT supply (Hyperpure-shaped). A partner raises a replenishment
 * request when a store SKU crosses its reorder point; receiving it is the only
 * writer of retail stock. The stock write is an injected seam so this module
 * never imports a sibling domain module (ADR-013).
 */

export type ReplenishmentStatus = 'OPEN' | 'RECEIVED' | 'CANCELLED';

export const REPLENISHMENT_STATUSES: readonly ReplenishmentStatus[] = [
  'OPEN',
  'RECEIVED',
  'CANCELLED',
];

/** Injected at the monolith composition root — inventory `restockLines`. */
export type ApplyReceipt = (
  storeId: string,
  lines: { productId: string; quantity: number }[],
) => Promise<boolean>;

export interface ReceiveReceiptInput {
  requestId: string;
  quantity: number;
  coldChain?: boolean;
}

export interface ReplenishmentView {
  id: string;
  storeId: string;
  productId: string;
  quantity: number;
  status: string;
  createdAt: string;
}

export interface ReceiptView {
  id: string;
  requestId: string;
  storeId: string;
  productId: string;
  quantity: number;
  coldChain: boolean;
  receivedAt: string;
}

function toReplenishmentView(row: {
  id: string;
  storeId: string;
  productId: string;
  quantity: number;
  status: string;
  createdAt: Date;
}): ReplenishmentView {
  return {
    id: row.id,
    storeId: row.storeId,
    productId: row.productId,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface CreateReplenishmentInput {
  storeId: string;
  productId: string;
  quantity: number;
}

export async function createReplenishment(
  input: CreateReplenishmentInput,
): Promise<ReplenishmentView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw badRequest('quantity must be a positive integer');
  }
  const product = await prisma.product.findFirst({
    where: { id: input.productId, storeId: input.storeId },
    select: { id: true },
  });
  if (!product) throw notFound('Product in store');
  const row = await prisma.replenishmentRequest.create({
    data: {
      storeId: input.storeId,
      productId: input.productId,
      quantity: input.quantity,
    },
  });
  return toReplenishmentView(row);
}

export async function listReplenishments(options: {
  storeId?: string;
  status?: string;
}): Promise<ReplenishmentView[]> {
  const rows = await prisma.replenishmentRequest.findMany({
    where: {
      ...(options.storeId ? { storeId: options.storeId } : {}),
      ...(options.status ? { status: options.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map(toReplenishmentView);
}

/**
 * Status a request takes after receiving `received` of `requested`: a partial
 * receipt leaves it OPEN for the remainder, a full one closes it.
 */
export function replenishmentStatusAfter(
  requested: number,
  received: number,
): 'OPEN' | 'RECEIVED' {
  return requested - received > 0 ? 'OPEN' : 'RECEIVED';
}

export interface ReceiveDeps {
  applyReceipt?: ApplyReceipt;
  /**
   * Mode F predicate injected by the monolith. A store with a cuisine owns its
   * own food and has no StockSlot rows, so the receipt is audit-only.
   */
  isMenuStore?: (storeId: string) => Promise<boolean>;
}

/**
 * Receive goods against an OPEN request. Idempotent per receipt `id`: the caller
 * supplies `receiptId`, so a retried delivery never double-adds stock.
 */
export async function receiveReplenishment(
  input: ReceiveReceiptInput & { receiptId: string },
  deps: ReceiveDeps = {},
): Promise<ReceiptView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw badRequest('quantity must be a positive integer');
  }

  const existing = await prisma.inboundReceipt.findUnique({ where: { id: input.receiptId } });
  if (existing) {
    const req = await prisma.replenishmentRequest.findUnique({ where: { id: existing.requestId } });
    if (!req) throw notFound('Replenishment request');
    return {
      id: existing.id,
      requestId: existing.requestId,
      storeId: req.storeId,
      productId: req.productId,
      quantity: existing.quantity,
      coldChain: existing.coldChain,
      receivedAt: existing.receivedAt.toISOString(),
    };
  }

  const request = await prisma.replenishmentRequest.findUnique({ where: { id: input.requestId } });
  if (!request) throw notFound('Replenishment request');
  if (request.status !== 'OPEN') {
    throw conflict(`Request is ${request.status.toLowerCase()} — already closed`, {
      code: 'REPLENISHMENT_NOT_OPEN',
      status: request.status,
    });
  }
  if (input.quantity > request.quantity) {
    throw conflict(`Cannot receive ${input.quantity} of ${request.quantity} requested`, {
      code: 'RECEIPT_OVER_QUANTITY',
      requested: request.quantity,
    });
  }

  const skipStock = deps.isMenuStore ? await deps.isMenuStore(request.storeId) : false;
  if (!skipStock && deps.applyReceipt) {
    const ok = await deps.applyReceipt(request.storeId, [
      { productId: request.productId, quantity: input.quantity },
    ]);
    if (!ok) throw conflict('Stock write failed', { code: 'RECEIPT_STOCK_FAILED' });
  }

  const receipt = await prisma.inboundReceipt.create({
    data: {
      id: input.receiptId,
      requestId: request.id,
      quantity: input.quantity,
      coldChain: input.coldChain ?? false,
    },
  });

  // A partial receipt leaves the request OPEN for the remainder.
  await prisma.replenishmentRequest.update({
    where: { id: request.id },
    data: { status: replenishmentStatusAfter(request.quantity, input.quantity) },
  });

  return {
    id: receipt.id,
    requestId: receipt.requestId,
    storeId: request.storeId,
    productId: request.productId,
    quantity: receipt.quantity,
    coldChain: receipt.coldChain,
    receivedAt: receipt.receivedAt.toISOString(),
  };
}
