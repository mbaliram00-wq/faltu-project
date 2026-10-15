import { prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
export const REPLENISHMENT_STATUSES = [
    'OPEN',
    'RECEIVED',
    'CANCELLED',
];
function toReplenishmentView(row) {
    return {
        id: row.id,
        storeId: row.storeId,
        productId: row.productId,
        quantity: row.quantity,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
    };
}
export async function createReplenishment(input) {
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
        throw badRequest('quantity must be a positive integer');
    }
    const row = await prisma.replenishmentRequest.create({
        data: {
            storeId: input.storeId,
            productId: input.productId,
            quantity: input.quantity,
        },
    });
    return toReplenishmentView(row);
}
export async function listReplenishments(options) {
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
export function replenishmentStatusAfter(requested, received) {
    return requested - received > 0 ? 'OPEN' : 'RECEIVED';
}
/**
 * Receive goods against an OPEN request. Idempotent per receipt `id`: the caller
 * supplies `receiptId`, so a retried delivery never double-adds stock.
 */
export async function receiveReplenishment(input, deps = {}) {
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
        throw badRequest('quantity must be a positive integer');
    }
    const existing = await prisma.inboundReceipt.findUnique({ where: { id: input.receiptId } });
    if (existing) {
        const req = await prisma.replenishmentRequest.findUnique({ where: { id: existing.requestId } });
        if (!req)
            throw notFound('Replenishment request');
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
    if (!request)
        throw notFound('Replenishment request');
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
        if (!ok)
            throw conflict('Stock write failed', { code: 'RECEIPT_STOCK_FAILED' });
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
//# sourceMappingURL=service.js.map