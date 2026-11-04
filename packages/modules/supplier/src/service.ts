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
  status: string;
  receivedQuantity: number;
  pendingQuantity: number;
  remainingQuantity: number;
  pendingReceipts: PendingReceiptView[];
  createdAt: string;
}

export interface PendingReceiptView {
  id: string;
  quantity: number;
}

export interface ReceiptView {
  id: string;
  requestId: string;
  storeId: string;
  productId: string;
  quantity: number;
  coldChain: boolean;
  status: 'PENDING' | 'APPLIED';
  receivedAt: string;
}

function toReplenishmentView(row: {
  id: string;
  storeId: string;
  productId: string;
  quantity: number;
  status: string;
  createdAt: Date;
  receipts?: { id: string; quantity: number; status: string }[];
}): ReplenishmentView {
  const receipts = row.receipts ?? [];
  const receivedQuantity = receipts
    .filter((receipt) => receipt.status === 'APPLIED')
    .reduce((sum, receipt) => sum + receipt.quantity, 0);
  const claimedQuantity = receipts.reduce((sum, receipt) => sum + receipt.quantity, 0);
  return {
    id: row.id,
    storeId: row.storeId,
    productId: row.productId,
    quantity: row.quantity,
    status: row.status,
    receivedQuantity,
    pendingQuantity: claimedQuantity - receivedQuantity,
    remainingQuantity: Math.max(0, row.quantity - claimedQuantity),
    pendingReceipts: receipts
      .filter((receipt) => receipt.status === 'PENDING')
      .map(({ id, quantity }) => ({ id, quantity })),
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
    include: { receipts: { select: { id: true, quantity: true, status: true } } },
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
 * Claim one physical receipt under a lock on the replenishment request, then
 * apply stock through the inventory journal. PENDING receipt rows reserve
 * quantity before the stock write; retrying the same receiptId resumes the
 * same operation instead of claiming quantity or adding stock a second time.
 */
export async function receiveReplenishment(
  input: ReceiveReceiptInput & { receiptId: string },
  deps: ReceiveDeps = {},
): Promise<ReceiptView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw badRequest('quantity must be a positive integer');
  }
  if (
    typeof input.receiptId !== 'string' ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(input.receiptId)
  ) {
    throw badRequest('receiptId must be a stable 8–128 character idempotency key');
  }

  const requested = await prisma.replenishmentRequest.findUnique({
    where: { id: input.requestId },
  });
  if (!requested) throw notFound('Replenishment request');
  // Decide whether this receipt changes retail stock (Mode Q) or is audit-only
  // (Mode F) before creating the claim. The decision is persisted as APPLIED
  // for audit-only receipts, so a later retry cannot change its meaning.
  const auditOnly = deps.isMenuStore ? await deps.isMenuStore(requested.storeId) : false;
  if (!auditOnly && !deps.applyReceipt) {
    throw conflict('Inventory receipt writer is not configured', {
      code: 'RECEIPT_STOCK_NOT_CONFIGURED',
    });
  }

  const claimTransaction = async (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => {
    // Serialize every new receipt against this request. Quantity aggregation
    // alone is not safe under READ COMMITTED without this row lock.
    await tx.$queryRaw`SELECT "id" FROM "ReplenishmentRequest" WHERE "id" = ${input.requestId} FOR UPDATE`;

    const request = await tx.replenishmentRequest.findUnique({
      where: { id: input.requestId },
    });
    if (!request) throw notFound('Replenishment request');

    const existing = await tx.inboundReceipt.findUnique({
      where: { id: input.receiptId },
    });
    if (existing) {
      if (
        existing.requestId !== request.id ||
        existing.quantity !== input.quantity ||
        existing.coldChain !== (input.coldChain ?? false)
      ) {
        throw conflict('receiptId was already used for a different receipt payload', {
          code: 'RECEIPT_IDEMPOTENCY_CONFLICT',
        });
      }
      return { request, receipt: existing };
    }

    if (request.status !== 'OPEN') {
      throw conflict(`Request is ${request.status.toLowerCase()} — already closed`, {
        code: 'REPLENISHMENT_NOT_OPEN',
        status: request.status,
      });
    }

    const totals = await tx.inboundReceipt.aggregate({
      where: { requestId: request.id },
      _sum: { quantity: true },
    });
    const alreadyClaimed = totals._sum.quantity ?? 0;
    const remaining = request.quantity - alreadyClaimed;
    if (input.quantity > remaining) {
      throw conflict(`Cannot receive ${input.quantity}; only ${Math.max(0, remaining)} of ${request.quantity} remains`, {
        code: 'RECEIPT_OVER_QUANTITY',
        requested: request.quantity,
        alreadyClaimed,
        remaining: Math.max(0, remaining),
        attempted: input.quantity,
      });
    }

    const receipt = await tx.inboundReceipt.create({
      data: {
        id: input.receiptId,
        requestId: request.id,
        quantity: input.quantity,
        coldChain: input.coldChain ?? false,
        // Audit-only restaurant receipts do not need a stock operation.
        status: auditOnly ? 'APPLIED' : 'PENDING',
      },
    });
    return { request, receipt };
  };

  let claim: Awaited<ReturnType<typeof claimTransaction>>;
  try {
    claim = await prisma.$transaction(claimTransaction);
  } catch (error) {
    if ((error as { code?: string })?.code !== 'P2002') throw error;
    const receiptWithId = await prisma.inboundReceipt.findUnique({
      where: { id: input.receiptId },
    });
    if (receiptWithId) {
      throw conflict('receiptId is already bound to another receipt', {
        code: 'RECEIPT_IDEMPOTENCY_CONFLICT',
      });
    }
    throw error;
  }

  if (claim.receipt.status === 'PENDING') {
    if (!deps.applyReceipt) {
      throw conflict('Inventory receipt writer is not configured; retry this receiptId after recovery', {
        code: 'RECEIPT_STOCK_NOT_CONFIGURED',
        receiptId: claim.receipt.id,
      });
    }
    const ok = await deps.applyReceipt(
      claim.request.storeId,
      [{ productId: claim.request.productId, quantity: claim.receipt.quantity }],
      `supplier-receipt:${claim.receipt.id}`,
    );
    if (!ok) {
      // Leave the durable claim PENDING. Retrying this exact receiptId will
      // replay the stock journal or finish the stock write; a new id cannot
      // consume the same remaining quantity.
      throw conflict('Stock write is pending; retry with the same receiptId', {
        code: 'RECEIPT_STOCK_PENDING',
        receiptId: claim.receipt.id,
      });
    }
  }

  const finalized = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ReplenishmentRequest" WHERE "id" = ${claim.request.id} FOR UPDATE`;
    const request = await tx.replenishmentRequest.findUnique({
      where: { id: claim.request.id },
    });
    if (!request) throw notFound('Replenishment request');
    const receipt = await tx.inboundReceipt.findUnique({
      where: { id: claim.receipt.id },
    });
    if (!receipt) throw notFound('Inbound receipt');

    if (receipt.status !== 'APPLIED') {
      await tx.inboundReceipt.update({
        where: { id: receipt.id },
        data: { status: 'APPLIED' },
      });
    }

    const applied = await tx.inboundReceipt.aggregate({
      where: { requestId: request.id, status: 'APPLIED' },
      _sum: { quantity: true },
    });
    const appliedQuantity = applied._sum.quantity ?? 0;
    const nextStatus =
      request.status === 'CANCELLED'
        ? 'CANCELLED'
        : replenishmentStatusAfter(request.quantity, appliedQuantity);
    if (request.status !== nextStatus) {
      await tx.replenishmentRequest.update({
        where: { id: request.id },
        data: { status: nextStatus },
      });
    }

    return {
      id: receipt.id,
      requestId: receipt.requestId,
      storeId: request.storeId,
      productId: request.productId,
      quantity: receipt.quantity,
      coldChain: receipt.coldChain,
      status: 'APPLIED' as const,
      receivedAt: receipt.receivedAt.toISOString(),
    };
  });

  return finalized;
}
