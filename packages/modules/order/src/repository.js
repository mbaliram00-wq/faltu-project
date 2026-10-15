import { prisma } from '@faltu/db';
import { conflict } from '@faltu/utils/error';
/** true = open, false = closed, null = unknown store. */
export async function getStoreIntake(storeId) {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { isOpen: true, intakeMode: true, intakeResumeAt: true } });
    return store;
}
export async function setStoreIntake(storeId, mode, resumeAt) {
    const isOpen = mode === 'OPEN';
    const updated = await prisma.store.updateMany({ where: { id: storeId }, data: { intakeMode: mode, isOpen, intakeResumeAt: mode === 'SCHEDULED' ? (resumeAt ? new Date(String(resumeAt)) : null) : null } });
    return updated.count === 1;
}
export async function getUserRole(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    return user?.role ?? null;
}
export async function setOrderPickerLock(orderId, pickerId) {
    await prisma.order.update({ where: { id: orderId }, data: { pickerId, pickerLockedAt: new Date() } });
}
export async function createPicklistIfMissing(orderId, storeId, items) {
    const existing = await prisma.picklist.findUnique({ where: { orderId } });
    if (existing)
        return;
    await prisma.picklist.create({
        data: {
            orderId,
            storeId,
            items: { create: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) },
        },
    });
}
export async function getPicklist(orderId) {
    return prisma.picklist.findUnique({ where: { orderId }, include: { items: true } });
}
export async function setPickItemPickedQty(itemId, pickedQty, quantity) {
    const picked = pickedQty >= quantity;
    const updated = await prisma.picklistItem.updateMany({ where: { id: itemId }, data: { pickedQty, picked } });
    return updated.count === 1;
}
/**
 * Shared read projection: line items + store anchor. The store coords/name are
 * rider navigation inputs (maps handoff); no buyer PII beyond the address the
 * store staff already handle.
 */
const ORDER_INCLUDE = {
    // product name hydrated at read time so line items render as names, not raw UUIDs
    items: { include: { product: { select: { name: true } } } },
    store: { select: { name: true, lat: true, lng: true } },
};
/**
 * Defensive normalizer for the `OrderItem.customizations` JSON column. Malformed
 * or legacy rows degrade to null rather than throwing on read.
 */
function toCustomizations(v) {
    if (!Array.isArray(v))
        return null;
    const out = [];
    for (const raw of v) {
        if (!raw || typeof raw !== 'object')
            continue;
        const o = raw;
        if (typeof o['name'] !== 'string' || typeof o['value'] !== 'string')
            continue;
        out.push({
            name: o['name'],
            value: o['value'],
            ...(typeof o['pricePaisa'] === 'number' ? { pricePaisa: o['pricePaisa'] } : {}),
        });
    }
    return out.length > 0 ? out : null;
}
function toOrder(row) {
    return {
        id: row.id,
        buyerId: row.buyerId,
        storeId: row.storeId,
        status: row.status,
        totalPaisa: row.totalPaisa,
        deliveryFeePaisa: row.deliveryFeePaisa ?? 0,
        surgeMultiplier: row.surgeMultiplier ?? 1,
        surgeFeePaisa: row.surgeFeePaisa ?? 0,
        prepStartedAt: row.prepStartedAt ? row.prepStartedAt.toISOString() : null,
        prepMinutes: row.prepMinutes ?? null,
        pickerId: row.pickerId ?? null,
        pickerLockedAt: row.pickerLockedAt ?? null,
        paymentMethod: row.paymentMethod ?? 'PREPAID',
        codDuePaisa: row.codDuePaisa ?? 0,
        codCollectedPaisa: row.codCollectedPaisa ?? 0,
        codStatus: row.codStatus ?? 'NONE',
        deliveryAddress: row.deliveryAddress ?? null,
        store: row.store ?? null,
        items: row.items.map((i) => ({
            id: i.id,
            productId: i.productId,
            quantity: i.quantity,
            unitPricePaisa: i.unitPricePaisa,
            substituteOfProductId: i.substituteOfProductId,
            customizations: toCustomizations(i.customizations),
            name: i.product?.name ?? null,
        })),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}
/** Price for product in store, or null if missing / wrong store. */
export async function lookupProductPrice(productId, storeId) {
    const product = await prisma.product.findFirst({
        where: { id: productId, storeId },
        select: { pricePaisa: true },
    });
    return product ? product.pricePaisa : null;
}
export async function lookupProductForSubstitute(productId, storeId) {
    const product = await prisma.product.findFirst({
        where: { id: productId, storeId },
        select: { id: true, pricePaisa: true, category: true, name: true },
    });
    if (!product)
        return null;
    return {
        productId: product.id,
        pricePaisa: product.pricePaisa,
        category: product.category,
        name: product.name,
    };
}
/** V2: same-category, price-capped candidate products for substitution suggestion. */
export async function listSubstituteCandidates(storeId, category, maxPricePaisa, excludeProductId, limit = 20) {
    const rows = await prisma.product.findMany({
        where: {
            storeId,
            id: { not: excludeProductId },
            category: category ?? undefined,
            pricePaisa: { lte: maxPricePaisa },
        },
        orderBy: { pricePaisa: 'asc' },
        take: limit,
        select: { id: true, pricePaisa: true, category: true },
    });
    return rows.map((r) => ({
        productId: r.id,
        pricePaisa: r.pricePaisa,
        category: r.category,
    }));
}
/** Replace the item's product in place (total unchanged — platform absorbs price delta). */
/** Append an annotated timeline event (e.g. substitution detail). */
export async function recordOrderEvent(orderId, status, actorId, note) {
    await prisma.orderEvent.create({
        data: {
            orderId,
            fromStatus: status,
            toStatus: status,
            actorId,
            note,
        },
    });
}
export async function applySubstitution(orderId, fromProductId, toProductId, unitPricePaisa) {
    await prisma.orderItem.updateMany({
        where: { orderId, productId: fromProductId },
        data: { productId: toProductId, unitPricePaisa, substituteOfProductId: fromProductId },
    });
}
export async function findOrderById(id) {
    const row = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!row)
        return null;
    return toOrder(row);
}
function listTake(filter) {
    const n = filter.limit === undefined ? 200 : Math.floor(Number(filter.limit));
    if (!Number.isFinite(n))
        return 200;
    return Math.min(200, Math.max(1, n));
}
function listSkip(filter) {
    const n = filter.offset === undefined ? 0 : Math.floor(Number(filter.offset));
    if (!Number.isFinite(n) || n < 0)
        return 0;
    return Math.min(10_000, n);
}
function listOrderBy(filter) {
    if (filter.sort === 'created_asc')
        return { createdAt: 'asc' };
    if (filter.sort === 'total_asc')
        return { totalPaisa: 'asc' };
    if (filter.sort === 'total_desc')
        return { totalPaisa: 'desc' };
    if (filter.sort === 'updated_asc')
        return { updatedAt: 'asc' };
    if (filter.sort === 'updated_desc')
        return { updatedAt: 'desc' };
    if (filter.sort === 'status_asc')
        return { status: 'asc' };
    if (filter.sort === 'status_desc')
        return { status: 'desc' };
    if (filter.sort === 'buyerId_asc')
        return { buyerId: 'asc' };
    if (filter.sort === 'buyerId_desc')
        return { buyerId: 'desc' };
    if (filter.sort === 'storeId_asc')
        return { storeId: 'asc' };
    if (filter.sort === 'storeId_desc')
        return { storeId: 'desc' };
    return { createdAt: 'desc' };
}
function totalWhere(filter) {
    // Stage 531
    if (filter.exactTotalPaisa !== undefined) {
        const n = Math.floor(Number(filter.exactTotalPaisa));
        if (Number.isFinite(n) && n >= 0)
            return n;
    }
    const w = {};
    if (filter.minTotalPaisa !== undefined)
        w.gte = filter.minTotalPaisa;
    if (filter.maxTotalPaisa !== undefined)
        w.lte = filter.maxTotalPaisa;
    return w.gte !== undefined || w.lte !== undefined ? w : undefined;
}
function createdWhere(filter) {
    const w = {};
    if (filter.since) {
        const d = new Date(filter.since);
        if (!Number.isNaN(d.getTime()))
            w.gte = d;
    }
    if (filter.until) {
        const d = new Date(filter.until);
        if (!Number.isNaN(d.getTime()))
            w.lte = d;
    }
    return w.gte !== undefined || w.lte !== undefined ? w : undefined;
}
function updatedWhere(filter) {
    const w = {};
    if (filter.updatedSince) {
        const d = new Date(filter.updatedSince);
        if (!Number.isNaN(d.getTime()))
            w.gte = d;
    }
    if (filter.updatedUntil) {
        const d = new Date(filter.updatedUntil);
        if (!Number.isNaN(d.getTime()))
            w.lte = d;
    }
    return w.gte !== undefined || w.lte !== undefined ? w : undefined;
}
/** buyerId null/undefined → all orders (admin list). */
export async function findOrdersByBuyer(buyerId, filter = {}) {
    const total = totalWhere(filter);
    const createdAt = createdWhere(filter);
    const updatedAt = updatedWhere(filter);
    const rows = await prisma.order.findMany({
        where: {
            ...(buyerId
                ? { buyerId }
                : filter.excludeBuyerId
                    ? { buyerId: { not: filter.excludeBuyerId } }
                    : filter.buyerIdPrefix
                        ? { buyerId: { startsWith: filter.buyerIdPrefix } }
                        : filter.buyerIdSuffix
                            ? { buyerId: { endsWith: filter.buyerIdSuffix } }
                            : filter.excludeBuyerIdPrefix
                                ? { NOT: { buyerId: { startsWith: filter.excludeBuyerIdPrefix } } }
                                : filter.excludeBuyerIdSuffix
                                    ? { NOT: { buyerId: { endsWith: filter.excludeBuyerIdSuffix } } }
                                    : filter.buyerIdContains
                                        ? { buyerId: { contains: filter.buyerIdContains } }
                                        : filter.excludeBuyerIdContains
                                            ? { NOT: { buyerId: { contains: filter.excludeBuyerIdContains } } }
                                            : {}),
            ...(filter.storeId
                ? { storeId: filter.storeId }
                : filter.excludeStoreId
                    ? { storeId: { not: filter.excludeStoreId } }
                    : filter.storeIdPrefix
                        ? { storeId: { startsWith: filter.storeIdPrefix } }
                        : filter.storeIdSuffix
                            ? { storeId: { endsWith: filter.storeIdSuffix } }
                            : filter.excludeStoreIdPrefix
                                ? { NOT: { storeId: { startsWith: filter.excludeStoreIdPrefix } } }
                                : filter.excludeStoreIdSuffix
                                    ? { NOT: { storeId: { endsWith: filter.excludeStoreIdSuffix } } }
                                    : filter.storeIdContains
                                        ? { storeId: { contains: filter.storeIdContains } }
                                        : filter.excludeStoreIdContains
                                            ? { NOT: { storeId: { contains: filter.excludeStoreIdContains } } }
                                            : {}),
            ...(filter.status
                ? { status: filter.status }
                : filter.statusPrefix
                    ? { status: { startsWith: filter.statusPrefix } }
                    : filter.statusSuffix
                        ? { status: { endsWith: filter.statusSuffix } }
                        : filter.excludeStatus
                            ? { status: { not: filter.excludeStatus } }
                            : filter.excludeStatusPrefix
                                ? { NOT: { status: { startsWith: filter.excludeStatusPrefix } } }
                                : filter.excludeStatusSuffix
                                    ? { NOT: { status: { endsWith: filter.excludeStatusSuffix } } }
                                    : filter.excludeStatusContains
                                        ? { NOT: { status: { contains: filter.excludeStatusContains } } }
                                        : filter.statusContains
                                            ? { status: { contains: filter.statusContains } }
                                            : {}),
            ...(total ? { totalPaisa: total } : {}),
            ...(createdAt ? { createdAt } : {}),
            ...(updatedAt ? { updatedAt } : {}),
        },
        include: ORDER_INCLUDE,
        orderBy: listOrderBy(filter),
        take: listTake(filter),
        skip: listSkip(filter),
    });
    return rows.map(toOrder);
}
export async function findOrdersByStore(storeId, filter = {}) {
    const total = totalWhere(filter);
    const createdAt = createdWhere(filter);
    const updatedAt = updatedWhere(filter);
    const rows = await prisma.order.findMany({
        where: {
            storeId,
            ...(filter.status
                ? { status: filter.status }
                : filter.statusPrefix
                    ? { status: { startsWith: filter.statusPrefix } }
                    : filter.statusSuffix
                        ? { status: { endsWith: filter.statusSuffix } }
                        : filter.excludeStatus
                            ? { status: { not: filter.excludeStatus } }
                            : filter.excludeStatusPrefix
                                ? { NOT: { status: { startsWith: filter.excludeStatusPrefix } } }
                                : filter.excludeStatusSuffix
                                    ? { NOT: { status: { endsWith: filter.excludeStatusSuffix } } }
                                    : filter.excludeStatusContains
                                        ? { NOT: { status: { contains: filter.excludeStatusContains } } }
                                        : {}),
            ...(total ? { totalPaisa: total } : {}),
            ...(createdAt ? { createdAt } : {}),
            ...(updatedAt ? { updatedAt } : {}),
        },
        include: ORDER_INCLUDE,
        orderBy: listOrderBy(filter),
        take: listTake(filter),
        skip: listSkip(filter),
    });
    return rows.map(toOrder);
}
export async function findOrderEvents(orderId, opts = {}) {
    // Stage 74: optional limit (1–200, default 100)
    const n = opts.limit === undefined ? 100 : Math.floor(Number(opts.limit));
    const take = Number.isFinite(n) ? Math.min(200, Math.max(1, n)) : 100;
    // Stage 89: optional offset
    const off = opts.offset === undefined ? 0 : Math.floor(Number(opts.offset));
    const skip = Number.isFinite(off) && off > 0 ? Math.min(10_000, off) : 0;
    const rows = await prisma.orderEvent.findMany({
        where: { orderId },
        orderBy: { createdAt: 'asc' },
        take,
        skip,
    });
    return rows.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        actorId: r.actorId,
        note: r.note ?? undefined,
        createdAt: r.createdAt.toISOString(),
    }));
}
export async function countFailedDeliveries(orderId) {
    return prisma.orderEvent.count({
        where: { orderId, toStatus: 'FAILED_DELIVERY' },
    });
}
export async function createOrder(input, items, totalPaisa, appliedDeliveryFeePaisa) {
    const method = input.paymentMethod === 'COD' ? 'COD' : 'PREPAID';
    const row = await prisma.order.create({
        data: {
            buyerId: input.buyerId,
            storeId: input.storeId,
            totalPaisa,
            // Persist the fee actually charged (0 when free-delivery threshold hit).
            deliveryFeePaisa: appliedDeliveryFeePaisa,
            surgeMultiplier: input.surgeMultiplier ?? 1,
            surgeFeePaisa: Math.min(input.surgeFeePaisa ?? 0, appliedDeliveryFeePaisa),
            deviceId: input.deviceId,
            deliveryAddress: input.deliveryAddress,
            paymentMethod: method,
            codDuePaisa: method === 'COD' ? totalPaisa : 0,
            codStatus: method === 'COD' ? 'UNPAID' : 'NONE',
            items: { create: items },
        },
        include: ORDER_INCLUDE,
    });
    return toOrder(row);
}
export async function updateOrderStatus(id, status, actorId, opts = {}) {
    const [row] = await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
        if (!current)
            return [null];
        const expected = current.version ?? 0;
        const now = new Date();
        const stampDelivered = status === 'DELIVERED' && current.status !== 'DELIVERED';
        const stampPrep = status === 'PICKING' && !current.prepStartedAt;
        // ETERNAL_SPLIT: opted out by the caller on a menu store. Absent → claimed
        // (stocked store behaviour), so other callers are unchanged.
        const claimPick = status === 'PICKING' && !current.pickerId && opts.claimPicker !== false;
        // Kitchen prep minutes are declared once, on acceptance. A later
        // STORE_ACCEPTED (impossible via the machine) cannot overwrite it.
        const claimPrep = status === 'STORE_ACCEPTED' && current.prepMinutes == null;
        const cas = await tx.order.updateMany({
            where: { id, version: expected, ...(claimPick ? { pickerId: null } : {}) },
            data: {
                status,
                version: { increment: 1 },
                ...(stampDelivered ? { deliveredAt: now } : {}),
                ...(stampPrep ? { prepStartedAt: now } : {}),
                ...(claimPrep && opts.prepMinutes != null ? { prepMinutes: opts.prepMinutes } : {}),
                ...(claimPick ? { pickerId: actorId, pickerLockedAt: now } : {}),
            },
        });
        if (cas.count === 0) {
            throw conflict('Stale order version', { code: 'STALE_ORDER_VERSION', orderId: id });
        }
        await tx.orderEvent.create({
            data: { orderId: id, fromStatus: current.status, toStatus: status, actorId, note: opts.note },
        });
        return [{
                ...current,
                status,
                version: expected + 1,
                deliveredAt: stampDelivered ? now : current.deliveredAt,
                prepStartedAt: stampPrep ? now : current.prepStartedAt,
            }];
    });
    if (!row)
        return null;
    return toOrder(row);
}
/** Time when order first reached PAYMENT_CONFIRMED (null if never). */
export async function findPaymentConfirmedAt(orderId) {
    const ev = await prisma.orderEvent.findFirst({
        where: { orderId, toStatus: 'PAYMENT_CONFIRMED' },
        orderBy: { createdAt: 'asc' },
    });
    return ev?.createdAt ?? null;
}
/** Time when order first reached DELIVERED (null if never). */
export async function findDeliveredAt(orderId) {
    const ev = await prisma.orderEvent.findFirst({
        where: { orderId, toStatus: 'DELIVERED' },
        orderBy: { createdAt: 'asc' },
    });
    return ev?.createdAt ?? null;
}
/**
 * Orders still at PAYMENT_CONFIRMED whose acceptance clock started before
 * `olderThan` (first PAYMENT_CONFIRMED OrderEvent). The sweep cancels these.
 * Oldest first so a backlog drains in arrival order.
 */
export async function listUnacceptedOrderIds(olderThan, take) {
    const rows = await prisma.order.findMany({
        where: {
            status: 'PAYMENT_CONFIRMED',
            events: { some: { toStatus: 'PAYMENT_CONFIRMED', createdAt: { lt: olderThan } } },
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take,
    });
    return rows.map((r) => r.id);
}
/**
 * Append or merge line items and bump totalPaisa.
 * pricedLines must already include unitPricePaisa.
 */
export async function appendOrderItems(orderId, pricedLines, addTotalPaisa) {
    const row = await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({
            where: { id: orderId },
            include: ORDER_INCLUDE,
        });
        if (!current)
            return null;
        for (const line of pricedLines) {
            const existing = current.items.find((i) => i.productId === line.productId);
            if (existing) {
                await tx.orderItem.update({
                    where: { id: existing.id },
                    data: { quantity: existing.quantity + line.quantity },
                });
            }
            else {
                await tx.orderItem.create({
                    data: {
                        orderId,
                        productId: line.productId,
                        quantity: line.quantity,
                        unitPricePaisa: line.unitPricePaisa,
                    },
                });
            }
        }
        return tx.order.update({
            where: { id: orderId },
            data: { totalPaisa: current.totalPaisa + addTotalPaisa },
            include: ORDER_INCLUDE,
        });
    });
    return row ? toOrder(row) : null;
}
function toProof(row) {
    return {
        id: row.id,
        orderId: row.orderId,
        riderId: row.riderId,
        type: row.type,
        status: row.status,
        attempts: row.attempts,
        otpHash: row.otpHash,
        photoUrl: row.photoUrl,
        verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}
export async function getDeliveryProof(orderId) {
    const row = await prisma.deliveryProof.findUnique({ where: { orderId } });
    return row ? toProof(row) : null;
}
/** Create or reset the proof challenge for an order. */
export async function upsertDeliveryProof(input) {
    const row = await prisma.deliveryProof.upsert({
        where: { orderId: input.orderId },
        create: {
            orderId: input.orderId,
            riderId: input.riderId,
            type: input.type,
            status: 'PENDING',
            otpHash: input.otpHash ?? null,
        },
        update: {
            riderId: input.riderId,
            type: input.type,
            status: 'PENDING',
            otpHash: input.otpHash ?? null,
            attempts: 0,
            verifiedAt: null,
        },
    });
    return toProof(row);
}
export async function incrementProofAttempts(orderId) {
    const row = await prisma.deliveryProof.update({
        where: { orderId },
        data: { attempts: { increment: 1 } },
    });
    return row.attempts;
}
export async function verifyDeliveryProof(orderId, photoUrl) {
    const row = await prisma.deliveryProof.update({
        where: { orderId },
        data: {
            status: 'VERIFIED',
            verifiedAt: new Date(),
            ...(photoUrl !== undefined ? { photoUrl } : {}),
        },
    });
    return toProof(row);
}
export async function failDeliveryProof(orderId) {
    const row = await prisma.deliveryProof.update({
        where: { orderId },
        data: { status: 'FAILED' },
    });
    return toProof(row);
}
/* ── COD collection (Phase 4) ─────────────────────────────────────────── */
export async function updateCod(orderId, patch) {
    const row = await prisma.order.update({
        where: { id: orderId },
        data: {
            ...(patch.collectedPaisa !== undefined ? { codCollectedPaisa: patch.collectedPaisa } : {}),
            ...(patch.status !== undefined ? { codStatus: patch.status } : {}),
        },
        include: ORDER_INCLUDE,
    });
    return row ? toOrder(row) : null;
}
//# sourceMappingURL=repository.js.map