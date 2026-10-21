import { prisma } from '@faltu/db';
import type { ReturnStatus } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import type {
  ReturnReasonCode,
  ReturnRequest,
  ReturnResolutionType,
} from './types.js';

export interface ReturnsServiceDeps {
  /**
   * Existing order flow: enforces DELIVERED + return window, sets order to
   * RETURN_REQUESTED. Throws when order not returnable.
   */
  requestReturn: (
    orderId: string,
    buyerId: string,
    reason?: string,
    code?: string,
    evidenceUrls?: string[],
  ) => Promise<{ id: string; status: string } | null>;
  /**
   * Existing order flow: RETURN_REQUESTED → RETURNED, restocks AVAILABLE,
   * auto-refunds CONFIRMED payment via onReturnCompleted.
   * `refundAmountPaisa` = partial-line return amount; omitted = full refund.
   * `restockItemIds` = OrderItem ids to restock; omitted = all lines.
   */
  completeReturn: (
    orderId: string,
    actorId: string,
    refundAmountPaisa?: number,
    restockItemIds?: string[],
  ) => Promise<{ id: string; status: string } | null>;
  /**
   * Existing order flow: RETURN_REQUESTED → REJECTED (terminal; order stays
   * delivered). Called when a return is refused (inspect rejected / admin
   * REJECTED override) so the order never hangs in RETURN_REQUESTED.
   */
  rejectOrder: (
    orderId: string,
    actorId: string,
    reason?: string,
  ) => Promise<{ id: string; status: string } | null>;
  /**
   * Existing order flow: buyer withdraws a PENDING return → order back to
   * DELIVERED so it is not stuck. Optional; when absent the order stays
   * RETURN_REQUESTED (legacy behaviour).
   */
  cancelReturn?: (
    orderId: string,
    buyerId: string,
  ) => Promise<{ id: string; status: string } | null>;
}

export interface CreateReturnInput {
  orderId: string;
  buyerId: string;
  reasonCode: ReturnReasonCode;
  description?: string;
  evidenceUrls?: string[];
  orderItemIds?: string[];
}

/** Sum of the returned lines at purchase price (unit × quantity). */
export async function refundAmountForLines(
  orderId: string,
  orderItemIds: string[],
): Promise<number> {
  const validIds = await assertLinesBelongToOrder(orderId, orderItemIds);
  const items = await prisma.orderItem.findMany({
    where: { orderId, id: { in: validIds } },
    select: { id: true, quantity: true, unitPricePaisa: true },
  });
  return items.reduce((sum, i) => sum + i.unitPricePaisa * i.quantity, 0);
}

/** Validate orderItemIds belong to the order; returns deduped valid IDs. */
async function assertLinesBelongToOrder(
  orderId: string,
  orderItemIds: string[],
): Promise<string[]> {
  const validIds = [...new Set(orderItemIds)];
  if (validIds.length === 0) return [];
  const itemIds = new Set(
    (
      await prisma.orderItem.findMany({
        where: { orderId, id: { in: validIds } },
        select: { id: true },
      })
    ).map((i) => i.id),
  );
  if (validIds.some((id) => !itemIds.has(id))) {
    throw badRequest('Some order items do not belong to this order', {
      code: 'INVALID_RETURN_ITEMS',
    });
  }
  return validIds;
}

export async function createReturnRequest(
  input: CreateReturnInput,
  deps: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const existing = await prisma.returnRequest.findUnique({
    where: { orderId: input.orderId },
  });
  if (existing) {
    throw conflict(
      `Return already requested for order (status ${existing.status})`,
      { returnId: existing.id },
    );
  }
  // Gate on the order flow first — order stays DELIVERED until this succeeds.
  const order = await deps.requestReturn(
    input.orderId,
    input.buyerId,
    input.description,
    input.reasonCode,
    input.evidenceUrls,
  );
  if (!order) throw notFound('Order');
  const orderItemIds = input.orderItemIds?.length ? await assertLinesBelongToOrder(input.orderId, input.orderItemIds) : [];
  const row = await prisma.returnRequest.create({
    data: {
      orderId: input.orderId,
      buyerId: input.buyerId,
      reasonCode: input.reasonCode,
      description: input.description,
      evidenceUrls: input.evidenceUrls?.length ? input.evidenceUrls : undefined,
      orderItemIds,
    },
  });
  return mapReturn(row);
}

export async function getReturnRequest(id: string): Promise<ReturnRequest | null> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  return row ? mapReturn(row) : null;
}

export async function listReturnRequests(opts: {
  buyerId?: string;
  status?: ReturnStatus;
  limit?: number;
}): Promise<ReturnRequest[]> {
  const rows = await prisma.returnRequest.findMany({
    where: {
      ...(opts.buyerId ? { buyerId: opts.buyerId } : {}),
      ...(opts.status ? { status: opts.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(opts.limit ?? 50, 200),
  });
  return rows.map(mapReturn);
}

/** Buyer cancels a PENDING return. Order returns to DELIVERED; the row is
 * deleted so the unique orderId slot frees and the buyer can re-request. */
export async function cancelReturnRequest(
  id: string,
  buyerId: string,
  deps?: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Return');
  if (row.buyerId !== buyerId) throw notFound('Return');
  if (row.status !== 'PENDING') {
    throw conflict(`Can only cancel a PENDING return (got ${row.status})`);
  }
  // Restore the order first — if this throws the return stays PENDING and the
  // buyer can retry the cancel.
  if (deps?.cancelReturn) {
    const order = await deps.cancelReturn(row.orderId, buyerId);
    if (!order) throw notFound('Order');
  }
  const updated = await prisma.returnRequest.update({
    where: { id },
    data: { status: 'CANCELLED', resolvedAt: new Date() },
  });
  await prisma.returnRequest.delete({ where: { id } });
  return mapReturn(updated);
}

/**
 * Ops inspection decision: verified → restock + refund via order flow,
 * rejected → RESOLVED REJECTED. Single-step; no INSPECTING stage.
 */
export async function inspectReturn(
  id: string,
  actorId: string,
  body: { verified: boolean; notes?: string; fssaiFlag?: boolean },
  deps: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Return');
  if (row.status !== 'PENDING') {
    throw conflict(`Can only inspect a PENDING return (got ${row.status})`);
  }
  const resolutionType: ReturnResolutionType = body.verified ? 'REFUND' : 'REJECTED';
  let resolutionAmountPaisa: number | null = null;
  if (body.verified) {
    // Partial-line return: refund only the returned lines' purchase value;
    // otherwise the ledger refunds the full payment.
    const orderItemIds: string[] = Array.isArray(row.orderItemIds) ? row.orderItemIds : [];
    if (orderItemIds.length > 0) {
      resolutionAmountPaisa = await refundAmountForLines(row.orderId, orderItemIds);
    }
    // Restock + auto-refund; payment ledger is the amount source of truth.
    const order = await deps.completeReturn(
      row.orderId,
      actorId,
      resolutionAmountPaisa ?? undefined,
      orderItemIds.length > 0 ? orderItemIds : undefined,
    );
    if (!order) throw notFound('Order');
  } else {
    // Refused — drive the order out of RETURN_REQUESTED to terminal REJECTED.
    const order = await deps.rejectOrder(row.orderId, actorId, body.notes);
    if (!order) throw notFound('Order');
  }
  const updated = await prisma.returnRequest.update({
    where: { id },
    data: {
      status: 'RESOLVED',
      verified: body.verified,
      inspectorNotes: body.notes,
      fssaiFlag: body.fssaiFlag ?? false,
      resolutionType,
      resolutionAmountPaisa,
      resolutionNotes: body.notes,
      resolvedAt: new Date(),
    },
  });
  return mapReturn(updated);
}

/** Admin override resolution on a PENDING return. REFUND also completes the order flow. */
export async function resolveReturn(
  id: string,
  actorId: string,
  body: { type: ReturnResolutionType; amountPaisa?: number; notes?: string },
  deps: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Return');
  if (row.status !== 'PENDING') {
    throw conflict(`Can only resolve a PENDING return (got ${row.status})`);
  }
  if (body.type === 'REFUND') {
    // amountPaisa is the money actually returned — pass it through so the ledger
    // refund matches resolutionAmountPaisa (omitted = full refund).
    const order = await deps.completeReturn(row.orderId, actorId, body.amountPaisa);
    if (!order) throw notFound('Order');
  } else if (body.type === 'REJECTED') {
    // Refused — drive the order out of RETURN_REQUESTED to terminal REJECTED.
    const order = await deps.rejectOrder(row.orderId, actorId, body.notes);
    if (!order) throw notFound('Order');
  }
  const updated = await prisma.returnRequest.update({
    where: { id },
    data: {
      status: 'RESOLVED',
      resolutionType: body.type,
      resolutionAmountPaisa: body.amountPaisa,
      resolutionNotes: body.notes,
      resolvedAt: new Date(),
    },
  });
  return mapReturn(updated);
}

function mapReturn(row: {
  id: string;
  orderId: string;
  buyerId: string;
  reasonCode: string;
  description: string | null;
  evidenceUrls: unknown;
  orderItemIds: string[];
  status: string;
  verified: boolean | null;
  inspectorNotes: string | null;
  fssaiFlag: boolean;
  resolutionType: string | null;
  resolutionAmountPaisa: number | null;
  resolutionNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}): ReturnRequest {
  return {
    id: row.id,
    orderId: row.orderId,
    buyerId: row.buyerId,
    reasonCode: row.reasonCode as ReturnReasonCode,
    description: row.description,
    evidenceUrls: Array.isArray(row.evidenceUrls) ? (row.evidenceUrls as string[]) : [],
    orderItemIds: Array.isArray(row.orderItemIds) ? row.orderItemIds : [],
    status: row.status as ReturnRequest['status'],
    verified: row.verified,
    inspectorNotes: row.inspectorNotes,
    fssaiFlag: row.fssaiFlag,
    resolutionType: row.resolutionType as ReturnResolutionType | null,
    resolutionAmountPaisa: row.resolutionAmountPaisa,
    resolutionNotes: row.resolutionNotes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}
