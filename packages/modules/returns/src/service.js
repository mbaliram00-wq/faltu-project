import { prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
/** Sum of the returned lines at purchase price (unit × quantity). */
export async function refundAmountForLines(orderId, orderItemIds) {
    const validIds = await assertLinesBelongToOrder(orderId, orderItemIds);
    const items = await prisma.orderItem.findMany({
        where: { orderId, id: { in: validIds } },
        select: { id: true, quantity: true, unitPricePaisa: true },
    });
    return items.reduce((sum, i) => sum + i.unitPricePaisa * i.quantity, 0);
}
/** Validate orderItemIds belong to the order; returns deduped valid IDs. */
async function assertLinesBelongToOrder(orderId, orderItemIds) {
    const validIds = [...new Set(orderItemIds)];
    if (validIds.length === 0)
        return [];
    const itemIds = new Set((await prisma.orderItem.findMany({
        where: { orderId, id: { in: validIds } },
        select: { id: true },
    })).map((i) => i.id));
    if (validIds.some((id) => !itemIds.has(id))) {
        throw badRequest('Some order items do not belong to this order', {
            code: 'INVALID_RETURN_ITEMS',
        });
    }
    return validIds;
}
export async function createReturnRequest(input, deps) {
    const existing = await prisma.returnRequest.findUnique({
        where: { orderId: input.orderId },
    });
    if (existing) {
        throw conflict(`Return already requested for order (status ${existing.status})`, { returnId: existing.id });
    }
    // Gate on the order flow first — order stays DELIVERED until this succeeds.
    const order = await deps.requestReturn(input.orderId, input.buyerId, input.description, input.reasonCode, input.evidenceUrls);
    if (!order)
        throw notFound('Order');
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
export async function getReturnRequest(id) {
    const row = await prisma.returnRequest.findUnique({ where: { id } });
    return row ? mapReturn(row) : null;
}
export async function listReturnRequests(opts) {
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
/** Buyer cancels a PENDING return. Order stays RETURN_REQUESTED (support may still complete it). */
export async function cancelReturnRequest(id, buyerId) {
    const row = await prisma.returnRequest.findUnique({ where: { id } });
    if (!row)
        throw notFound('Return');
    if (row.buyerId !== buyerId)
        throw notFound('Return');
    if (row.status !== 'PENDING') {
        throw conflict(`Can only cancel a PENDING return (got ${row.status})`);
    }
    const updated = await prisma.returnRequest.update({
        where: { id },
        data: { status: 'CANCELLED', resolvedAt: new Date() },
    });
    return mapReturn(updated);
}
/**
 * Ops inspection decision: verified → restock + refund via order flow,
 * rejected → RESOLVED REJECTED. Single-step; no INSPECTING stage.
 */
export async function inspectReturn(id, actorId, body, deps) {
    const row = await prisma.returnRequest.findUnique({ where: { id } });
    if (!row)
        throw notFound('Return');
    if (row.status !== 'PENDING') {
        throw conflict(`Can only inspect a PENDING return (got ${row.status})`);
    }
    const resolutionType = body.verified ? 'REFUND' : 'REJECTED';
    let resolutionAmountPaisa = null;
    if (body.verified) {
        // Partial-line return: refund only the returned lines' purchase value;
        // otherwise the ledger refunds the full payment.
        const orderItemIds = Array.isArray(row.orderItemIds) ? row.orderItemIds : [];
        if (orderItemIds.length > 0) {
            resolutionAmountPaisa = await refundAmountForLines(row.orderId, orderItemIds);
        }
        // Restock + auto-refund; payment ledger is the amount source of truth.
        const order = await deps.completeReturn(row.orderId, actorId, resolutionAmountPaisa ?? undefined, orderItemIds.length > 0 ? orderItemIds : undefined);
        if (!order)
            throw notFound('Order');
    }
    else {
        // Refused — drive the order out of RETURN_REQUESTED to terminal REJECTED.
        const order = await deps.rejectOrder(row.orderId, actorId, body.notes);
        if (!order)
            throw notFound('Order');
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
export async function resolveReturn(id, actorId, body, deps) {
    const row = await prisma.returnRequest.findUnique({ where: { id } });
    if (!row)
        throw notFound('Return');
    if (row.status !== 'PENDING') {
        throw conflict(`Can only resolve a PENDING return (got ${row.status})`);
    }
    if (body.type === 'REFUND') {
        const order = await deps.completeReturn(row.orderId, actorId);
        if (!order)
            throw notFound('Order');
    }
    else if (body.type === 'REJECTED') {
        // Refused — drive the order out of RETURN_REQUESTED to terminal REJECTED.
        const order = await deps.rejectOrder(row.orderId, actorId, body.notes);
        if (!order)
            throw notFound('Order');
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
function mapReturn(row) {
    return {
        id: row.id,
        orderId: row.orderId,
        buyerId: row.buyerId,
        reasonCode: row.reasonCode,
        description: row.description,
        evidenceUrls: Array.isArray(row.evidenceUrls) ? row.evidenceUrls : [],
        orderItemIds: Array.isArray(row.orderItemIds) ? row.orderItemIds : [],
        status: row.status,
        verified: row.verified,
        inspectorNotes: row.inspectorNotes,
        fssaiFlag: row.fssaiFlag,
        resolutionType: row.resolutionType,
        resolutionAmountPaisa: row.resolutionAmountPaisa,
        resolutionNotes: row.resolutionNotes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    };
}
//# sourceMappingURL=service.js.map