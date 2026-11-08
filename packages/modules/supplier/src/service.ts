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
  operationKey: string,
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
  receivedQuantity: number;
  pendingQuantity: number;
  remainingQuantity: number;
  pendingReceipts: { id: string; quantity: number; coldChain: boolean }[];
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
  receipts?: { id: string; quantity: number; coldChain: boolean; status: string }[];
}): ReplenishmentView {
  const receipts = row.receipts ?? [];
  const receivedQuantity = receipts
    .filter((receipt) => receipt.status === RECEIPT_COMMITTED)
    .reduce((total, receipt) => total + receipt.quantity, 0);
  const pendingReceipts = receipts
    .filter((receipt) => receipt.status === RECEIPT_PENDING)
    .map((receipt) => ({
      id: receipt.id,
      quantity: receipt.quantity,
      coldChain: receipt.coldChain,
    }));
  const pendingQuantity = pendingReceipts.reduce((total, receipt) => total + receipt.quantity, 0);

  return {
    id: row.id,
    storeId: row.storeId,
    productId: row.productId,
    quantity: row.quantity,
    receivedQuantity,
    pendingQuantity,
    // Pending reservations remain separately visible and can be retried by
    // receiptId. Only confirmed stock is counted as received.
    remainingQuantity: Math.max(0, row.quantity - receivedQuantity - pendingQuantity),
    pendingReceipts,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

function toReceiptView(
  receipt: { id: string; requestId: string; quantity: number; coldChain: boolean; receivedAt: Date },
  request: { storeId: string; productId: string },
): ReceiptView {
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
    include: {
      receipts: {
        select: { id: true, quantity: true, coldChain: true, status: true },
        orderBy: { receivedAt: 'asc' },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map(toReplenishmentView);
}

/**
 * Status a request takes after cumulatively receiving `received` of
 * `requested`: a partial receipt leaves it OPEN, a full one closes it.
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

type ReplenishmentRow = {
  id: string;
  storeId: string;
  productId: string;
  quantity: number;
  status: string;
};

type ReceiptRow = {
  id: string;
  requestId: string;
  quantity: number;
  coldChain: boolean;
  status: string;
  receivedAt: Date;
};

const RECEIPT_PENDING = 'PENDING';
const RECEIPT_COMMITTED = 'COMMITTED';

/**
 * Reserve receipt quantity under a PostgreSQL row lock. PENDING rows reserve
 * capacity too, so two concurrent deliveries cannot both consume the same
 * remaining quantity. The reservation is durable and retryable.
 */
async function claimReceipt(
  input: ReceiveReceiptInput & { receiptId: string },
): Promise<{ request: ReplenishmentRow; receipt: ReceiptRow; committed: boolean }> {
  return prisma.$transaction(async (tx) => {
    // Serialize reuse of the same receipt id even if callers race across different request ids.
    // The bare lock returns void, which Prisma's raw result parser cannot
    // deserialize; wrapping it yields a scalar instead.
    await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(hashtextextended(${input.receiptId}, 0))) t`;
    await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ReplenishmentRequest" WHERE "id" = ${input.requestId} FOR UPDATE`;

    const request = await tx.replenishmentRequest.findUnique({
      where: { id: input.requestId },
    }) as ReplenishmentRow | null;
    if (!request) throw notFound('Replenishment request');

    const existing = await tx.inboundReceipt.findUnique({
      where: { id: input.receiptId },
    }) as ReceiptRow | null;

    if (existing) {
      if (
        existing.requestId !== request.id ||
        existing.quantity !== input.quantity ||
        existing.coldChain !== (input.coldChain ?? false)
      ) {
        throw conflict('Receipt id was already used with a different request or payload', {
          code: 'RECEIPT_IDEMPOTENCY_CONFLICT',
        });
      }
      if (existing.status === RECEIPT_COMMITTED) {
        return { request, receipt: existing, committed: true };
      }
      if (existing.status !== RECEIPT_PENDING) {
        throw conflict('Receipt is not in a retryable state', {
          code: 'RECEIPT_NOT_RETRYABLE',
          status: existing.status,
        });
      }
      return { request, receipt: existing, committed: false };
    }

    if (request.status !== 'OPEN') {
      throw conflict(`Request is ${request.status.toLowerCase()} — already closed`, {
        code: 'REPLENISHMENT_NOT_OPEN',
        status: request.status,
      });
    }

    const totals = await tx.inboundReceipt.aggregate({
      where: { requestId: request.id, status: { in: [RECEIPT_PENDING, RECEIPT_COMMITTED] } },
      _sum: { quantity: true },
    });
    const alreadyClaimed = totals._sum.quantity ?? 0;
    const remaining = request.quantity - alreadyClaimed;
    if (input.quantity > remaining) {
      throw conflict(`Cannot receive ${input.quantity}; only ${Math.max(0, remaining)} of ${request.quantity} remains`, {
        code: 'RECEIPT_OVER_QUANTITY',
        requested: request.quantity,
        alreadyReceived: alreadyClaimed,
        remaining: Math.max(0, remaining),
      });
    }

    const receipt = await tx.inboundReceipt.create({
      data: {
        id: input.receiptId,
        requestId: request.id,
        quantity: input.quantity,
        coldChain: input.coldChain ?? false,
        status: RECEIPT_PENDING,
      },
    }) as ReceiptRow;
    return { request, receipt, committed: false };
  });
}

/**
 * Receive goods against an OPEN request. The durable receipt claim is committed
 * before inventory mutation. Inventory restocking uses the receipt id as a
 * durable StockOperation key; a retry after a crash replays the stock result,
 * then marks the receipt COMMITTED without adding stock twice.
 */
export async function receiveReplenishment(
  input: ReceiveReceiptInput & { receiptId: string },
  deps: ReceiveDeps = {},
): Promise<ReceiptView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw badRequest('quantity must be a positive integer');
  }
  if (!input.receiptId.trim()) throw badRequest('receiptId is required');

  const claim = await claimReceipt(input);
  if (claim.committed) return toReceiptView(claim.receipt, claim.request);

  const skipStock = deps.isMenuStore ? await deps.isMenuStore(claim.request.storeId) : false;
  if (!skipStock) {
    if (!deps.applyReceipt) {
      throw conflict('Inventory receipt writer is unavailable; receipt remains pending for retry', {
        code: 'RECEIPT_STOCK_WRITER_UNAVAILABLE',
      });
    }
    const ok = await deps.applyReceipt(
      claim.request.storeId,
      [{ productId: claim.request.productId, quantity: input.quantity }],
      `supplier-receipt:${input.receiptId}`,
    );
    if (!ok) {
      throw conflict('Stock write failed; receipt remains pending for safe retry', {
        code: 'RECEIPT_STOCK_FAILED',
      });
    }
  }

  const committed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ReplenishmentRequest" WHERE "id" = ${claim.request.id} FOR UPDATE`;
    const receipt = await tx.inboundReceipt.findUnique({ where: { id: input.receiptId } });
    if (!receipt) throw notFound('Inbound receipt');
    if (receipt.status === RECEIPT_COMMITTED) {
      const request = await tx.replenishmentRequest.findUnique({ where: { id: claim.request.id } });
      if (!request) throw notFound('Replenishment request');
      return { receipt: receipt as ReceiptRow, request: request as ReplenishmentRow };
    }
    if (receipt.status !== RECEIPT_PENDING) {
      throw conflict('Receipt changed to a non-retryable state', { code: 'RECEIPT_NOT_RETRYABLE' });
    }

    const updatedReceipt = await tx.inboundReceipt.update({
      where: { id: input.receiptId },
      data: { status: RECEIPT_COMMITTED },
    }) as ReceiptRow;
    const totals = await tx.inboundReceipt.aggregate({
      where: { requestId: claim.request.id, status: RECEIPT_COMMITTED },
      _sum: { quantity: true },
    });
    const totalReceived = totals._sum.quantity ?? 0;
    const updatedRequest = await tx.replenishmentRequest.update({
      where: { id: claim.request.id },
      data: { status: replenishmentStatusAfter(claim.request.quantity, totalReceived) },
    }) as ReplenishmentRow;
    return { receipt: updatedReceipt, request: updatedRequest };
  });

  return toReceiptView(committed.receipt, committed.request);
}
