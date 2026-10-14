import { prisma } from '@faltu/db';
import { conflict } from '@faltu/utils/error';
function toPayment(row) {
    return {
        id: row.id,
        orderId: row.orderId,
        userId: row.userId,
        amountPaisa: row.amountPaisa,
        refundedAmountPaisa: row.refundedAmountPaisa,
        status: row.status,
        provider: row.provider,
        gatewayTxId: row.gatewayTxId ?? undefined,
        cardFingerprint: row.cardFingerprint ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}
export async function findById(id) {
    const row = await prisma.payment.findUnique({ where: { id } });
    if (!row)
        return null;
    return toPayment(row);
}
export async function findByGatewayTxId(gatewayTxId) {
    const row = await prisma.payment.findFirst({ where: { gatewayTxId } });
    if (!row)
        return null;
    return toPayment(row);
}
export async function findByOrderId(orderId) {
    const row = await prisma.payment.findUnique({ where: { orderId } });
    if (!row)
        return null;
    return toPayment(row);
}
export async function findByIdempotencyKey(idempotencyKey) {
    const row = await prisma.payment.findUnique({ where: { idempotencyKey } });
    if (!row)
        return null;
    return toPayment(row);
}
export async function listPayments(filter = {}) {
    const n = filter.limit === undefined ? 200 : Math.floor(Number(filter.limit));
    const take = Number.isFinite(n) ? Math.min(200, Math.max(1, n)) : 200;
    const off = filter.offset === undefined ? 0 : Math.floor(Number(filter.offset));
    const skip = Number.isFinite(off) && off > 0 ? Math.min(10_000, off) : 0;
    const orderBy = filter.sort === 'created_asc'
        ? { createdAt: 'asc' }
        : filter.sort === 'amount_asc'
            ? { amountPaisa: 'asc' }
            : filter.sort === 'amount_desc'
                ? { amountPaisa: 'desc' }
                : filter.sort === 'status_asc'
                    ? { status: 'asc' }
                    : filter.sort === 'status_desc'
                        ? { status: 'desc' }
                        : filter.sort === 'provider_asc'
                            ? { provider: 'asc' }
                            : filter.sort === 'provider_desc'
                                ? { provider: 'desc' }
                                : filter.sort === 'userId_asc'
                                    ? { userId: 'asc' }
                                    : filter.sort === 'userId_desc'
                                        ? { userId: 'desc' }
                                        : filter.sort === 'orderId_asc'
                                            ? { orderId: 'asc' }
                                            : filter.sort === 'orderId_desc'
                                                ? { orderId: 'desc' }
                                                : filter.sort === 'gatewayTxId_asc'
                                                    ? { gatewayTxId: 'asc' }
                                                    : filter.sort === 'gatewayTxId_desc'
                                                        ? { gatewayTxId: 'desc' }
                                                        : { createdAt: 'desc' };
    const createdAt = {};
    if (filter.since) {
        const d = new Date(filter.since);
        if (!Number.isNaN(d.getTime()))
            createdAt.gte = d;
    }
    if (filter.until) {
        const d = new Date(filter.until);
        if (!Number.isNaN(d.getTime()))
            createdAt.lte = d;
    }
    const where = {};
    // Stage 532
    if (filter.exactAmountPaisa !== undefined) {
        const n = Math.floor(Number(filter.exactAmountPaisa));
        if (Number.isFinite(n) && n >= 0)
            where.amountPaisa = n;
    }
    else {
        const amount = {};
        if (filter.minAmountPaisa !== undefined)
            amount.gte = filter.minAmountPaisa;
        if (filter.maxAmountPaisa !== undefined)
            amount.lte = filter.maxAmountPaisa;
        if (amount.gte !== undefined || amount.lte !== undefined)
            where.amountPaisa = amount;
    }
    // status
    if (filter.status)
        where.status = filter.status;
    else if (filter.statusPrefix)
        where.status = { startsWith: filter.statusPrefix };
    else if (filter.statusSuffix)
        where.status = { endsWith: filter.statusSuffix };
    else if (filter.statusContains)
        where.status = { contains: filter.statusContains };
    else if (filter.excludeStatus)
        where.status = { not: filter.excludeStatus };
    else if (filter.excludeStatusPrefix)
        where.NOT = { ...(where.NOT || {}), status: { startsWith: filter.excludeStatusPrefix } };
    else if (filter.excludeStatusSuffix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), status: { endsWith: filter.excludeStatusSuffix } };
    else if (filter.excludeStatusContains)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), status: { contains: filter.excludeStatusContains } };
    // provider
    if (filter.provider)
        where.provider = filter.provider;
    else if (filter.providerPrefix)
        where.provider = { startsWith: filter.providerPrefix };
    else if (filter.providerSuffix)
        where.provider = { endsWith: filter.providerSuffix };
    else if (filter.excludeProvider)
        where.provider = { not: filter.excludeProvider };
    else if (filter.excludeProviderPrefix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), provider: { startsWith: filter.excludeProviderPrefix } };
    else if (filter.excludeProviderSuffix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), provider: { endsWith: filter.excludeProviderSuffix } };
    else if (filter.excludeProviderContains)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), provider: { contains: filter.excludeProviderContains } };
    else if (filter.providerContains)
        where.provider = { contains: filter.providerContains };
    // userId
    if (filter.userId)
        where.userId = filter.userId;
    else if (filter.userIdPrefix)
        where.userId = { startsWith: filter.userIdPrefix };
    else if (filter.userIdSuffix)
        where.userId = { endsWith: filter.userIdSuffix };
    else if (filter.excludeUserId)
        where.userId = { not: filter.excludeUserId };
    else if (filter.excludeUserIdPrefix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), userId: { startsWith: filter.excludeUserIdPrefix } };
    else if (filter.excludeUserIdSuffix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), userId: { endsWith: filter.excludeUserIdSuffix } };
    else if (filter.excludeUserIdContains)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), userId: { contains: filter.excludeUserIdContains } };
    else if (filter.userIdContains)
        where.userId = { contains: filter.userIdContains };
    // orderId
    if (filter.orderId)
        where.orderId = filter.orderId;
    else if (filter.excludeOrderId)
        where.orderId = { not: filter.excludeOrderId };
    else if (filter.orderIdPrefix)
        where.orderId = { startsWith: filter.orderIdPrefix };
    else if (filter.orderIdSuffix)
        where.orderId = { endsWith: filter.orderIdSuffix };
    else if (filter.excludeOrderIdPrefix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), orderId: { startsWith: filter.excludeOrderIdPrefix } };
    else if (filter.excludeOrderIdSuffix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), orderId: { endsWith: filter.excludeOrderIdSuffix } };
    else if (filter.excludeOrderIdContains)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), orderId: { contains: filter.excludeOrderIdContains } };
    else if (filter.orderIdContains)
        where.orderId = { contains: filter.orderIdContains };
    if (createdAt.gte !== undefined || createdAt.lte !== undefined)
        where.createdAt = createdAt;
    {
        const u = {};
        if (filter.updatedSince) {
            const d = new Date(filter.updatedSince);
            if (!Number.isNaN(d.getTime()))
                u.gte = d;
        }
        if (filter.updatedUntil) {
            const d = new Date(filter.updatedUntil);
            if (!Number.isNaN(d.getTime()))
                u.lte = d;
        }
        if (u.gte !== undefined || u.lte !== undefined)
            where.updatedAt = u;
    }
    Object.assign(where, opts_has_gateway(filter.hasGatewayTx));
    // gatewayTxId
    if (filter.gatewayTxId)
        where.gatewayTxId = filter.gatewayTxId;
    else if (filter.excludeGatewayTxId)
        where.gatewayTxId = { not: filter.excludeGatewayTxId };
    else if (filter.gatewayTxIdPrefix)
        where.gatewayTxId = { startsWith: filter.gatewayTxIdPrefix };
    else if (filter.gatewayTxIdSuffix)
        where.gatewayTxId = { endsWith: filter.gatewayTxIdSuffix };
    else if (filter.excludeGatewayTxIdPrefix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), gatewayTxId: { startsWith: filter.excludeGatewayTxIdPrefix } };
    else if (filter.excludeGatewayTxIdSuffix)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), gatewayTxId: { endsWith: filter.excludeGatewayTxIdSuffix } };
    else if (filter.excludeGatewayTxIdContains)
        where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), gatewayTxId: { contains: filter.excludeGatewayTxIdContains } };
    else if (filter.gatewayTxIdContains)
        where.gatewayTxId = { contains: filter.gatewayTxIdContains };
    const rows = await prisma.payment.findMany({
        where: where,
        orderBy,
        take,
        skip,
    });
    return rows.map(toPayment);
}
function opts_has_gateway(has) {
    if (has === true)
        return { gatewayTxId: { not: null } };
    if (has === false)
        return { gatewayTxId: null };
    return {};
}
export async function create(input) {
    try {
        const row = await prisma.payment.create({
            data: {
                orderId: input.orderId,
                userId: input.userId,
                amountPaisa: input.amountPaisa,
                provider: input.provider,
                status: 'PENDING',
                ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
                ...(input.cardFingerprint ? { cardFingerprint: input.cardFingerprint } : {}),
            },
        });
        return toPayment(row);
    }
    catch (err) {
        const code = err?.code;
        if (code === 'P2002' && !input.idempotencyKey) {
            throw conflict('Payment already exists for order', { code: 'PAYMENT_EXISTS', orderId: input.orderId });
        }
        // With an Idempotency-Key, P2002 (orderId OR idempotencyKey constraint)
        // surfaces raw — the service resolves the concurrent same-key race (replay
        // winner / IDEMPOTENCY_KEY_CONFLICT / PAYMENT_EXISTS), like confirmPayment
        // re-fetches after a lost update.
        throw err;
    }
}
export async function updateStatus(id, status, gatewayTxId) {
    const [row] = await prisma.$transaction(async (tx) => {
        if (gatewayTxId)
            await tx.processedWebhook
                .upsert({ where: { gatewayTxId }, create: { gatewayTxId }, update: {} })
                .catch(() => undefined);
        const updated = await tx.payment.update({
            where: { id },
            data: { status, ...(gatewayTxId ? { gatewayTxId } : {}) },
        });
        return [updated];
    });
    return toPayment(row);
}
/** Mark refunded; `refundAmountPaisa` records a partial (line-level) refund. */
export async function updateRefunded(id, refundAmountPaisa) {
    const updated = await prisma.payment.update({
        where: { id },
        data: { status: 'REFUNDED', refundedAmountPaisa: refundAmountPaisa ?? null, refundRetryCount: 0 },
    });
    return toPayment(updated);
}
/**
 * Atomic attempt counter for refunds stuck at REFUND_PENDING (PSP accepted the
 * refund but hasn't processed it). Increments on CONFIRMED only; returns the
 * new count, or null when the payment left CONFIRMED (race lost).
 */
export async function bumpRefundRetry(id) {
    const res = await prisma.payment.updateMany({
        where: { id, status: 'CONFIRMED' },
        data: { refundRetryCount: { increment: 1 } },
    });
    if ((res?.count ?? 0) === 0)
        return null;
    const row = await prisma.payment.findUnique({ where: { id }, select: { refundRetryCount: true } });
    return row?.refundRetryCount ?? 1;
}
/**
 * Race-safe confirm: atomically flips PENDING → CONFIRMED only if not already
 * confirmed, then returns the row. Returns null when the payment was already
 * CONFIRMED (under any tx id) or when another payment claimed the tx id
 * (P2002 on the @unique gatewayTxId) — callers re-fetch by tx id then.
 */
export async function confirmById(id, gatewayTxId) {
    try {
        const row = await prisma.$transaction(async (tx) => {
            await tx.processedWebhook
                .upsert({ where: { gatewayTxId }, create: { gatewayTxId }, update: {} })
                .catch(() => undefined);
            const res = await tx.payment.updateMany({
                where: { id, status: 'PENDING' },
                data: { status: 'CONFIRMED', gatewayTxId },
            });
            if (res.count === 0)
                return null;
            return tx.payment.findUnique({ where: { id } });
        });
        return row ? toPayment(row) : null;
    }
    catch (err) {
        const code = err?.code;
        if (code === 'P2002')
            return null;
        throw err;
    }
}
/**
 * Race-safe fail: atomically flips PENDING → FAILED only if not already
 * confirmed/failed, then returns the row. Returns null when the payment was
 * already past PENDING (duplicate/late `payment.failed` webhook) — callers
 * treat null as idempotent no-op.
 */
export async function failById(id, gatewayTxId) {
    const res = await prisma.payment.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'FAILED', ...(gatewayTxId ? { gatewayTxId } : {}) },
    });
    if (res.count === 0)
        return null;
    return findById(id);
}
/** Stage 4 lite: raise ledger amount when order total grows after add-items. */
export async function updateAmount(id, amountPaisa) {
    const row = await prisma.payment.update({
        where: { id },
        data: { amountPaisa },
    });
    return toPayment(row);
}
//# sourceMappingURL=repository.js.map