import { describe, it, expect, vi, beforeEach } from 'vitest';
import { rankCandidates, memPairStatsKv, dietaryRerank, vegFit, llmRankReorder } from './acceptance.js';
import { createOrderSchema, updateStatusSchema, requestReturnSchema } from './validators.js';
import { AppError } from '@faltu/utils/error';
vi.mock('@faltu/db', () => {
    const order = {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const orderEvent = { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() };
    const orderItem = { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() };
    const product = { findFirst: vi.fn(), findMany: vi.fn() };
    const store = { findUnique: vi.fn().mockResolvedValue({ isOpen: true, intakeMode: 'OPEN' }) };
    const picklist = { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() };
    const tx = { order, orderEvent, orderItem };
    return {
        prisma: {
            product,
            store,
            order,
            orderEvent,
            orderItem,
            picklist,
            $transaction: vi.fn(async (fn) => fn(tx)),
        },
    };
});
import { prisma } from '@faltu/db';
import { createOrder, transitionOrder, advanceToPaymentConfirmed, applyDeliveryFee, normalizeTipPaisa, MAX_TIP_PAISA, addItemsToPaidOrder, ADD_ITEMS_WINDOW_MS, requestReturn, getOrder, completeReturn, cancelOrder, advanceToSettled, settleOrder, getOrderTimeline, updateDeliveryNote, rateOrder, getOrderRating, deleteOrderRating, updateOrderRating, addOrderTipExtra, updateOrderTipExtra, deleteOrderTipExtra, estimateEtaMinutes, orderPhase, RETURN_WINDOW_MS, substituteOrderItem, suggestSubstituteCandidates, SUBSTITUTE_PRICE_MULTIPLIER, } from './service.js';
import { clearMemoryRatings, readStoreRating } from './rating.js';
import { clearMemoryNotes, readDeliveryNote } from './note.js';
import { resolveIdempotentOrder } from './routes.js';
describe('createOrderSchema', () => {
    it('accepts valid input', () => {
        const input = {
            buyerId: crypto.randomUUID(),
            storeId: crypto.randomUUID(),
            items: [{ productId: crypto.randomUUID(), quantity: 2 }],
        };
        const result = createOrderSchema.safeParse(input);
        expect(result.success).toBe(true);
    });
    it('rejects empty items', () => {
        const input = { buyerId: crypto.randomUUID(), storeId: crypto.randomUUID(), items: [] };
        const result = createOrderSchema.safeParse(input);
        expect(result.success).toBe(false);
    });
    it('rejects non-positive quantity', () => {
        const input = {
            buyerId: crypto.randomUUID(),
            storeId: crypto.randomUUID(),
            items: [{ productId: crypto.randomUUID(), quantity: 0 }],
        };
        const result = createOrderSchema.safeParse(input);
        expect(result.success).toBe(false);
    });
    it('rejects missing storeId', () => {
        const input = { items: [{ productId: crypto.randomUUID(), quantity: 1 }] };
        const result = createOrderSchema.safeParse(input);
        expect(result.success).toBe(false);
    });
});
describe('updateStatusSchema', () => {
    it('accepts valid status', () => {
        const result = updateStatusSchema.safeParse({ status: 'DELIVERED' });
        expect(result.success).toBe(true);
    });
    it('rejects invalid status', () => {
        const result = updateStatusSchema.safeParse({ status: 'INVALID' });
        expect(result.success).toBe(false);
    });
    it('accepts an optional reason (failed-delivery code)', () => {
        const result = updateStatusSchema.safeParse({ status: 'FAILED_DELIVERY', reason: 'CUSTOMER_UNAVAILABLE' });
        expect(result.success).toBe(true);
    });
    it('rejects an empty or oversized reason', () => {
        expect(updateStatusSchema.safeParse({ status: 'FAILED_DELIVERY', reason: '   ' }).success).toBe(false);
        expect(updateStatusSchema.safeParse({ status: 'FAILED_DELIVERY', reason: 'x'.repeat(201) }).success).toBe(false);
    });
});
describe('applyDeliveryFee', () => {
    it('charges fee under threshold and waives at/above', () => {
        expect(applyDeliveryFee(4500, 2900, 19_900)).toEqual({
            subtotalPaisa: 4500,
            appliedDeliveryFeePaisa: 2900,
            totalPaisa: 7400,
        });
        expect(applyDeliveryFee(20_000, 2900, 19_900).appliedDeliveryFeePaisa).toBe(0);
        expect(applyDeliveryFee(100, 500, 0).appliedDeliveryFeePaisa).toBe(500);
    });
});
describe('normalizeTipPaisa', () => {
    it('accepts 0 and max', () => {
        expect(normalizeTipPaisa(undefined)).toBe(0);
        expect(normalizeTipPaisa(0)).toBe(0);
        expect(normalizeTipPaisa(MAX_TIP_PAISA)).toBe(MAX_TIP_PAISA);
    });
    it('rejects negative or over max', () => {
        expect(() => normalizeTipPaisa(-1)).toThrow();
        expect(() => normalizeTipPaisa(MAX_TIP_PAISA + 1)).toThrow();
        expect(() => normalizeTipPaisa(1.5)).toThrow();
    });
});
describe('createOrder (service)', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.store.findUnique).mockResolvedValue({ isOpen: true, intakeMode: 'OPEN' });
        clearMemoryNotes();
    });
    it('rejects a closed store instead of queueing an order it will not accept', async () => {
        vi.mocked(prisma.store.findUnique).mockResolvedValue({ isOpen: false });
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        await expect(createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] })).rejects.toThrow('Store is closed');
        expect(prisma.order.create).not.toHaveBeenCalled();
    });
    it('persists fraud fingerprints and forwards them to recordFraudScore', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: crypto.randomUUID(),
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        const recordFraudScore = vi.fn().mockResolvedValue(undefined);
        await createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            deviceId: 'dev-9',
            deliveryAddress: 'Flat 4, MG Road',
        }, { recordFraudScore });
        expect(prisma.order.create).toHaveBeenLastCalledWith(expect.objectContaining({
            data: expect.objectContaining({ deviceId: 'dev-9', deliveryAddress: 'Flat 4, MG Road' }),
        }));
        expect(recordFraudScore).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'dev-9', deliveryAddress: 'Flat 4, MG Road' }));
    });
    it('rejects unknown product instead of pricing at 0', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue(null);
        await expect(createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] })).rejects.toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' });
        expect(prisma.order.create).not.toHaveBeenCalled();
    });
    it('COD: advances to PAYMENT_CONFIRMED at creation (store can accept without PSP)', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        const id = crypto.randomUUID();
        let status = 'CREATED';
        const row = () => ({
            id,
            buyerId,
            storeId,
            status,
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        vi.mocked(prisma.order.create).mockImplementation((async () => row()));
        vi.mocked(prisma.order.findUnique).mockImplementation((async () => row()));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        // stateful CAS: findUnique must see the status each transition just wrote
        vi.mocked(prisma.order.updateMany).mockImplementation((async (args) => {
            status = args.data.status;
            return { count: 1 };
        }));
        vi.mocked(prisma.order.update).mockImplementation((async (args) => {
            status = args.data.status;
            return row();
        }));
        const order = await createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            paymentMethod: 'COD',
        });
        expect(order.status).toBe('PAYMENT_CONFIRMED');
        expect(prisma.order.updateMany).toHaveBeenCalled();
    });
    it('prepaid: stays CREATED until payment hook confirms', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: crypto.randomUUID(),
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        const order = await createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            paymentMethod: 'PREPAID',
        });
        expect(order.status).toBe('CREATED');
        expect(prisma.order.findUnique).not.toHaveBeenCalled();
    });
    it('hydrates item product name at read; missing relation degrades to null', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        const base = { buyerId, storeId, status: 'CREATED', totalPaisa: 4500, createdAt: new Date(), updatedAt: new Date() };
        vi.mocked(prisma.order.create).mockResolvedValueOnce({
            ...base,
            id: crypto.randomUUID(),
            items: [{ id: 'li1', productId, quantity: 1, unitPricePaisa: 4500, product: { name: 'Amul Butter 100g' } }],
        });
        const withName = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] });
        expect(withName.items[0]?.name).toBe('Amul Butter 100g');
        vi.mocked(prisma.order.create).mockResolvedValueOnce({
            ...base,
            id: crypto.randomUUID(),
            items: [{ id: 'li2', productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        const legacy = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] });
        expect(legacy.items[0]?.name).toBeNull();
    });
    it('prices from Product.pricePaisa for product in store', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: crypto.randomUUID(),
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 9000,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 2, unitPricePaisa: 4500 }],
        });
        const order = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 2 }] });
        expect(order.totalPaisa).toBe(9000);
        expect(order.deliveryNote).toBeNull();
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: crypto.randomUUID(),
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 11_900,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 2, unitPricePaisa: 4500 }],
        });
        const withFee = await createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 2 }],
            deliveryFeePaisa: 2900,
            freeDeliveryAbovePaisa: 19_900,
        });
        expect(withFee.totalPaisa).toBe(11_900);
        expect(prisma.order.create).toHaveBeenLastCalledWith(expect.objectContaining({
            data: expect.objectContaining({ totalPaisa: 11_900 }),
        }));
        expect(order.items[0]?.unitPricePaisa).toBe(4500);
        expect(prisma.product.findFirst).toHaveBeenCalledWith({
            where: { id: productId, storeId },
            select: { pricePaisa: true },
        });
    });
    it('saves Stage 20 delivery note and surfaces on timeline', async () => {
        const orderId = crypto.randomUUID();
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        const created = await createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            deliveryNote: '  Leave at door  ',
        });
        expect(created.deliveryNote).toBe('Leave at door');
        expect(await readDeliveryNote(orderId)).toBe('Leave at door');
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.deliveryNote).toBe('Leave at door');
    });
    it('rejects delivery note over 200 chars', async () => {
        await expect(createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            deliveryNote: 'x'.repeat(201),
        })).rejects.toMatchObject({ statusCode: 400 });
    });
    it('Stage 33: buyer updates and clears delivery note pre-dispatch', async () => {
        const orderId = crypto.randomUUID();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        const updated = await updateDeliveryNote(orderId, buyerId, '  Ring bell  ');
        expect(updated.deliveryNote).toBe('Ring bell');
        expect(await readDeliveryNote(orderId)).toBe('Ring bell');
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.deliveryNote).toBe('Ring bell');
        expect(tl.actions.canEditNote).toBe(true);
        const cleared = await updateDeliveryNote(orderId, buyerId, '   ');
        expect(cleared.deliveryNote).toBeNull();
        expect(await readDeliveryNote(orderId)).toBeNull();
    });
    it('Stage 38: delivery note code on create + update', async () => {
        const orderId = crypto.randomUUID();
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        const created = await createOrder({
            buyerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            deliveryNoteCode: 'LEAVE_AT_DOOR',
        });
        expect(created.deliveryNoteCode).toBe('LEAVE_AT_DOOR');
        expect(created.deliveryNote).toBe('Leave at door');
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const patched = await updateDeliveryNote(orderId, buyerId, 'gate code 12', undefined, {
            code: 'CALL_ON_ARRIVAL',
        });
        expect(patched.deliveryNoteCode).toBe('CALL_ON_ARRIVAL');
        expect(patched.deliveryNote).toBe('gate code 12');
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.deliveryNoteCode).toBe('CALL_ON_ARRIVAL');
        expect(tl.deliveryNote).toBe('gate code 12');
    });
    it('Stage 33: rejects note edit after dispatch', async () => {
        const orderId = crypto.randomUUID();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'ASSIGNED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        await expect(updateDeliveryNote(orderId, buyerId, 'too late')).rejects.toMatchObject({
            statusCode: 409,
            code: 'CONFLICT',
            details: { code: 'NOTE_NOT_EDITABLE' },
        });
    });
    it('409 when reserveLines fails', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        const reserveLines = vi.fn().mockResolvedValue(false);
        await expect(createOrder({ buyerId, storeId, items: [{ productId, quantity: 2 }] }, { reserveLines })).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
        expect(reserveLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 2 }]);
        expect(prisma.order.create).not.toHaveBeenCalled();
    });
    it('reserves then creates when reserveLines succeeds', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 100 });
        vi.mocked(prisma.order.create).mockResolvedValue({
            id: crypto.randomUUID(),
            buyerId,
            storeId,
            status: 'CREATED',
            totalPaisa: 100,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 100 }],
        });
        const reserveLines = vi.fn().mockResolvedValue(true);
        const order = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] }, { reserveLines });
        expect(order.totalPaisa).toBe(100);
        expect(reserveLines).toHaveBeenCalledOnce();
    });
    it('releases reserved stock when createOrder fails after reserve', async () => {
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 100 });
        vi.mocked(prisma.order.create).mockRejectedValue(new Error('db down'));
        const reserveLines = vi.fn().mockResolvedValue(true);
        const releaseLines = vi.fn().mockResolvedValue(true);
        await expect(createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] }, { reserveLines, releaseLines })).rejects.toThrow('db down');
        expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }]);
    });
});
describe('transitionOrder / advanceToPaymentConfirmed', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    function orderRow(status) {
        return {
            id: orderId,
            buyerId,
            storeId,
            status,
            totalPaisa: 100,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId, quantity: 1, unitPricePaisa: 100 }],
        };
    }
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    });
    it('releases stock on CANCELLED', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED'));
        vi.mocked(prisma.order.update).mockResolvedValue(orderRow('CANCELLED'));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        const releaseLines = vi.fn().mockResolvedValue(true);
        const order = await transitionOrder(orderId, 'CANCELLED', buyerId, { releaseLines });
        expect(order?.status).toBe('CANCELLED');
        expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }]);
    });
    it('consumes stock on DELIVERED', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('IN_TRANSIT'));
        vi.mocked(prisma.order.update).mockResolvedValue(orderRow('DELIVERED'));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        const consumeLines = vi.fn().mockResolvedValue(true);
        const order = await transitionOrder(orderId, 'DELIVERED', buyerId, { consumeLines });
        expect(order?.status).toBe('DELIVERED');
        expect(consumeLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }]);
    });
    it('records deliveredAt on the DELIVERED transition (weekly settlement keying)', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('IN_TRANSIT'));
        vi.mocked(prisma.order.update).mockResolvedValue(orderRow('DELIVERED'));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        await transitionOrder(orderId, 'DELIVERED', buyerId, {});
        const updateCall = vi.mocked(prisma.order.updateMany).mock.calls[0]?.[0];
        expect(updateCall.data.status).toBe('DELIVERED');
        expect(updateCall.data.deliveredAt).toBeInstanceOf(Date);
    });
    it('releases stock on RETURNED (failed-delivery reverse path)', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('FAILED_DELIVERY'));
        vi.mocked(prisma.order.update).mockResolvedValue(orderRow('RETURNED'));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        const releaseLines = vi.fn().mockResolvedValue(true);
        const order = await transitionOrder(orderId, 'RETURNED', buyerId, { releaseLines });
        expect(order?.status).toBe('RETURNED');
        expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }]);
    });
    it('invokes onStatusChange after successful transition', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED'));
        vi.mocked(prisma.order.update).mockResolvedValue(orderRow('CANCELLED'));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        const onStatusChange = vi.fn().mockResolvedValue(undefined);
        await transitionOrder(orderId, 'CANCELLED', buyerId, { onStatusChange });
        expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'CANCELLED' }), 'CREATED');
    });
    it('advances CREATED → PAYMENT_CONFIRMED', async () => {
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(orderRow('CREATED'))
            .mockResolvedValueOnce(orderRow('CREATED'))
            .mockResolvedValueOnce(orderRow('PENDING_PAYMENT'))
            .mockResolvedValueOnce(orderRow('PENDING_PAYMENT'));
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        const order = await advanceToPaymentConfirmed(orderId, buyerId);
        expect(order?.status).toBe('PAYMENT_CONFIRMED');
        expect(prisma.order.updateMany).toHaveBeenCalledTimes(2);
    });
    it('rejects stale version (concurrent transition)', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED'));
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 0 });
        await expect(transitionOrder(orderId, 'CANCELLED', buyerId, {})).rejects.toMatchObject({
            statusCode: 409,
            code: 'CONFLICT',
            details: { code: 'STALE_ORDER_VERSION', orderId },
        });
    });
    describe('ETERNAL_SPLIT menu store (no pick floor)', () => {
        const menuStore = async () => true;
        const stockedStore = async () => false;
        it('creates the picklist on STORE_ACCEPTED for a stocked store', async () => {
            vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED'));
            vi.mocked(prisma.order.update).mockResolvedValue(orderRow('STORE_ACCEPTED'));
            vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
            await transitionOrder(orderId, 'STORE_ACCEPTED', buyerId, { isMenuStore: stockedStore });
            expect(prisma.picklist.create).toHaveBeenCalledTimes(1);
        });
        it('creates no picklist for a menu store', async () => {
            vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED'));
            vi.mocked(prisma.order.update).mockResolvedValue(orderRow('STORE_ACCEPTED'));
            vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
            await transitionOrder(orderId, 'STORE_ACCEPTED', buyerId, { isMenuStore: menuStore });
            expect(prisma.picklist.create).not.toHaveBeenCalled();
        });
        it('claims a picker on PICKING for a stocked store', async () => {
            vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('STORE_ACCEPTED'));
            vi.mocked(prisma.order.update).mockResolvedValue(orderRow('PICKING'));
            vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
            await transitionOrder(orderId, 'PICKING', buyerId, { isMenuStore: stockedStore });
            const call = vi.mocked(prisma.order.updateMany).mock.calls[0]?.[0];
            expect(call.data['pickerId']).toBe(buyerId);
        });
        it('claims no picker on PICKING for a menu store', async () => {
            vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('STORE_ACCEPTED'));
            vi.mocked(prisma.order.update).mockResolvedValue(orderRow('PICKING'));
            vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
            await transitionOrder(orderId, 'PICKING', buyerId, { isMenuStore: menuStore });
            const call = vi.mocked(prisma.order.updateMany).mock.calls[0]?.[0];
            expect(call.data['pickerId']).toBeUndefined();
        });
        it('an unset predicate keeps the stocked-store behaviour', async () => {
            vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED'));
            vi.mocked(prisma.order.update).mockResolvedValue(orderRow('STORE_ACCEPTED'));
            vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
            await transitionOrder(orderId, 'STORE_ACCEPTED', buyerId, {});
            expect(prisma.picklist.create).toHaveBeenCalledTimes(1);
        });
    });
});
describe('addItemsToPaidOrder', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    });
    it('adds item when PAYMENT_CONFIRMED within window', async () => {
        const paidAt = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: paidAt,
            updatedAt: paidAt,
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({
            createdAt: paidAt,
        });
        vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 });
        vi.mocked(prisma.orderItem.update).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 9000,
            createdAt: paidAt,
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 4500 }],
        });
        const reserveLines = vi.fn().mockResolvedValue(true);
        const onOrderTotalIncreased = vi.fn().mockResolvedValue({ amountPaisa: 9000 });
        const order = await addItemsToPaidOrder(orderId, [{ productId, quantity: 1 }], buyerId, { reserveLines, onOrderTotalIncreased }, new Date(paidAt.getTime() + 60_000));
        expect(order.totalPaisa).toBe(9000);
        expect(order.addedPaisa).toBe(4500);
        expect(order.paymentAmountPaisa).toBe(9000);
        expect(order.addItemsWindowMsRemaining).toBeLessThanOrEqual(ADD_ITEMS_WINDOW_MS);
        expect(reserveLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }]);
        expect(onOrderTotalIncreased).toHaveBeenCalledWith(orderId, 9000);
    });
    it('rejects after window', async () => {
        const paidAt = new Date(Date.now() - ADD_ITEMS_WINDOW_MS - 1000);
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: paidAt,
            updatedAt: paidAt,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt });
        await expect(addItemsToPaidOrder(orderId, [{ productId, quantity: 1 }], buyerId)).rejects.toMatchObject({ code: 'CONFLICT' });
    });
    it('rejects when add_items_after_checkout flag off', async () => {
        await expect(addItemsToPaidOrder(orderId, [{ productId, quantity: 1 }], buyerId, {
            isFeatureEnabled: async (k) => k !== 'add_items_after_checkout',
        })).rejects.toMatchObject({
            statusCode: 409,
            details: { code: 'FEATURE_DISABLED', flag: 'add_items_after_checkout' },
        });
        expect(prisma.order.findUnique).not.toHaveBeenCalled();
    });
});
describe('substituteOrderItem', () => {
    const storeId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const fromProductId = crypto.randomUUID();
    const toProductId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    function pickingOrder() {
        return {
            id: orderId,
            buyerId,
            storeId,
            status: 'PICKING',
            totalPaisa: 10_000,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
        };
    }
    function mockProduct(pid, pricePaisa, category) {
        vi.mocked(prisma.product.findFirst)
            .mockResolvedValueOnce({ pricePaisa, category })
            .mockResolvedValueOnce(null);
        void pid;
    }
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    });
    it('swaps item in place and reports delta', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        vi.mocked(prisma.product.findFirst)
            .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' })
            .mockResolvedValueOnce({ pricePaisa: 1200, category: 'Dairy' });
        vi.mocked(prisma.orderItem.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
            id: orderId,
            buyerId,
            storeId,
            status: 'PICKING',
            totalPaisa: 10_000,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [
                {
                    productId: toProductId,
                    quantity: 2,
                    unitPricePaisa: 1200,
                    substituteOfProductId: fromProductId,
                },
            ],
        });
        const reserveLines = vi.fn().mockResolvedValue(true);
        const releaseLines = vi.fn().mockResolvedValue(true);
        const onSubstituted = vi.fn().mockResolvedValue(undefined);
        const r = await substituteOrderItem(orderId, fromProductId, toProductId, { storeId }, {
            reserveLines,
            releaseLines,
            onSubstituted,
        });
        expect(r.items[0]?.productId).toBe(toProductId);
        expect(r.items[0]?.substituteOfProductId).toBe(fromProductId);
        expect(r.substitutionDeltaPaisa).toBe(400);
        expect(reserveLines).toHaveBeenCalledWith(storeId, [
            { productId: toProductId, quantity: 2 },
        ]);
        expect(releaseLines).toHaveBeenCalledWith(storeId, [
            { productId: fromProductId, quantity: 2 },
        ]);
        expect(onSubstituted).toHaveBeenCalledTimes(1);
        // timeline annotation recorded with substitution detail
        expect(prisma.orderEvent.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                fromStatus: 'PICKING',
                toStatus: 'PICKING',
                note: expect.stringContaining('Substituted'),
            }),
        }));
    });
    it('rejects outside PICKING', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
            ...pickingOrder(),
            status: 'PACKED',
        });
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId }, {})).rejects.toMatchObject({ statusCode: 409, details: { code: 'NOT_PICKING' } });
    });
    it('rejects unknown item', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        await expect(substituteOrderItem(orderId, crypto.randomUUID(), toProductId, { storeId }, {})).rejects.toMatchObject({ statusCode: 404 });
    });
    it('rejects picker from another store (audit M1)', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId: 'other-store' }, {})).rejects.toMatchObject({ statusCode: 403 });
    });
    it('rejects claim-less picker (audit M1)', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, {}, {})).rejects.toMatchObject({ statusCode: 403 });
    });
    it('rejects re-substitution', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
            ...pickingOrder(),
            items: [
                {
                    productId: fromProductId,
                    quantity: 2,
                    unitPricePaisa: 1000,
                    substituteOfProductId: 'older',
                },
            ],
        });
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId }, {})).rejects.toMatchObject({ statusCode: 409, details: { code: 'ALREADY_SUBSTITUTED' } });
    });
    it('rejects category mismatch', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        vi.mocked(prisma.product.findFirst)
            .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' })
            .mockResolvedValueOnce({ pricePaisa: 900, category: 'Snacks' });
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId }, {})).rejects.toMatchObject({ statusCode: 409, details: { code: 'CATEGORY_MISMATCH' } });
    });
    it('rejects above price multiplier', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        vi.mocked(prisma.product.findFirst)
            .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' })
            .mockResolvedValueOnce({
            pricePaisa: Math.floor(1000 * SUBSTITUTE_PRICE_MULTIPLIER) + 1,
            category: 'Dairy',
        });
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId }, {})).rejects.toMatchObject({ statusCode: 409, details: { code: 'SUBSTITUTE_TOO_EXPENSIVE' } });
    });
    it('rejects when substitute out of stock', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder());
        vi.mocked(prisma.product.findFirst)
            .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' })
            .mockResolvedValueOnce({ pricePaisa: 800, category: 'Dairy' });
        const reserveLines = vi.fn().mockResolvedValue(false);
        await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId }, { reserveLines })).rejects.toMatchObject({ statusCode: 409, details: { code: 'SUBSTITUTE_OUT_OF_STOCK' } });
    });
});
describe('requestReturn / completeReturn', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    });
    it('buyer can request return within window', async () => {
        const deliveredAt = new Date();
        const deliveredRow = {
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: deliveredAt,
            updatedAt: deliveredAt,
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt });
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        const out = await requestReturn(orderId, buyerId, 'spoiled', {}, new Date(deliveredAt.getTime() + 60_000), { code: 'QUALITY' });
        expect(out.status).toBe('RETURN_REQUESTED');
        expect(out.reason).toBe('spoiled');
        expect(out.returnCode).toBe('QUALITY');
        expect(out.returnWindowMsRemaining).toBeLessThanOrEqual(RETURN_WINDOW_MS);
        // Stage 32: timeline retains return meta
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.returnReason).toBe('spoiled');
        expect(tl.returnCode).toBe('QUALITY');
    });
    it('rejects return after window', async () => {
        const deliveredAt = new Date(Date.now() - RETURN_WINDOW_MS - 1000);
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: deliveredAt,
            updatedAt: deliveredAt,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt });
        await expect(requestReturn(orderId, buyerId, undefined)).rejects.toMatchObject({
            code: 'CONFLICT',
            details: { code: 'RETURN_WINDOW_EXPIRED' },
        });
    });
    it('completeReturn restocks from RETURN_REQUESTED', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'RETURN_REQUESTED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 2250 }],
        };
        const returned = { ...row, status: 'RETURNED' };
        vi.mocked(prisma.order.findUnique).mockReset();
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(returned);
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue(returned);
        const restockLines = vi.fn().mockResolvedValue(true);
        const out = await completeReturn(orderId, 'ops', { restockLines });
        expect(out.status).toBe('RETURNED');
        expect(out.refund).toBeNull();
        expect(restockLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 2 }]);
    });
    it('completeReturn captures auto-refund', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'RETURN_REQUESTED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        const returned = { ...row, status: 'RETURNED' };
        vi.mocked(prisma.order.findUnique).mockReset();
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(returned);
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue(returned);
        const onReturnCompleted = vi.fn().mockResolvedValue({
            paymentId: 'pay-1',
            paymentStatus: 'REFUNDED',
            amountPaisa: 4500,
        });
        const out = await completeReturn(orderId, 'ops', {
            restockLines: vi.fn().mockResolvedValue(true),
            onReturnCompleted,
        });
        expect(out.refund).toEqual({
            paymentId: 'pay-1',
            paymentStatus: 'REFUNDED',
            amountPaisa: 4500,
        });
        expect(onReturnCompleted).toHaveBeenCalledWith(orderId, 'ops', undefined);
    });
    it('requestReturn stores buyer evidence URLs and surfaces them', async () => {
        const deliveredAt = new Date();
        const deliveredRow = {
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: deliveredAt,
            updatedAt: deliveredAt,
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        vi.mocked(prisma.order.findUnique)
            .mockReset()
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce({ ...deliveredRow, status: 'RETURN_REQUESTED' });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt });
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        const evidence = ['https://img.example.com/1.jpg', 'https://img.example.com/2.jpg'];
        const out = await requestReturn(orderId, buyerId, 'leak', {}, new Date(deliveredAt.getTime() + 60_000), { code: 'DAMAGED', evidence });
        expect(out.status).toBe('RETURN_REQUESTED');
        expect(out.evidence).toEqual(evidence);
        expect(out.returnCode).toBe('DAMAGED');
        // timeline surfaces evidence
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.returnEvidence).toEqual(evidence);
    });
    it('caps buyer evidence at MAX_RETURN_EVIDENCE_COUNT (4), dropping extras', async () => {
        const deliveredAt = new Date();
        const deliveredRow = {
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: deliveredAt,
            updatedAt: deliveredAt,
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        vi.mocked(prisma.order.findUnique)
            .mockReset()
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce({ ...deliveredRow, status: 'RETURN_REQUESTED' });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt });
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        const urls = Array.from({ length: 6 }, (_, i) => `https://img.example.com/${i + 1}.jpg`);
        const out = await requestReturn(orderId, buyerId, undefined, {}, new Date(deliveredAt.getTime() + 60_000), {
            evidence: urls,
        });
        expect(out.evidence).toHaveLength(4);
        expect(out.evidence).toEqual(urls.slice(0, 4));
    });
    it('requestReturn schema: evidence requires a reason code or reason text', () => {
        expect(requestReturnSchema.safeParse({ evidence: ['https://img.example.com/1.jpg'] }).success)
            .toBe(false);
        expect(requestReturnSchema.safeParse({ evidence: ['https://img.example.com/1.jpg'], code: 'DAMAGED' })
            .success).toBe(true);
        expect(requestReturnSchema.safeParse({ evidence: ['https://img.example.com/1.jpg'], reason: 'leak' })
            .success).toBe(true);
        expect(requestReturnSchema.safeParse({}).success).toBe(true);
    });
    it('requestReturn schema: optional photoUrl ≤ 500 chars', () => {
        expect(requestReturnSchema.safeParse({ photoUrl: 'https://cdn.faltu.app/images/abc' }).success).toBe(true);
        expect(requestReturnSchema.safeParse({ photoUrl: '' }).success).toBe(true);
        expect(requestReturnSchema.safeParse({ photoUrl: 'x'.repeat(501) }).success).toBe(false);
        expect(requestReturnSchema.safeParse({ photoUrl: 'x'.repeat(500) }).success).toBe(true);
    });
    it('requestReturn stores photoUrl as leading evidence entry', async () => {
        const deliveredAt = new Date();
        const deliveredRow = {
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: deliveredAt,
            updatedAt: deliveredAt,
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        vi.mocked(prisma.order.findUnique)
            .mockReset()
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce(deliveredRow)
            .mockResolvedValueOnce({ ...deliveredRow, status: 'RETURN_REQUESTED' });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt });
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({
            ...deliveredRow,
            status: 'RETURN_REQUESTED',
        });
        const out = await requestReturn(orderId, buyerId, undefined, {}, new Date(deliveredAt.getTime() + 60_000), { photoUrl: 'https://cdn.faltu.app/images/abc' });
        expect(out.evidence).toEqual(['https://cdn.faltu.app/images/abc']);
    });
    it('completeReturn skips refund when auto_refund_on_return off', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'RETURN_REQUESTED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        const returned = { ...row, status: 'RETURNED' };
        vi.mocked(prisma.order.findUnique).mockReset();
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(returned);
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue(returned);
        const onReturnCompleted = vi.fn();
        const out = await completeReturn(orderId, 'ops', {
            restockLines: vi.fn().mockResolvedValue(true),
            onReturnCompleted,
            isFeatureEnabled: async (k) => k !== 'auto_refund_on_return',
        });
        expect(out.refund).toBeNull();
        expect(onReturnCompleted).not.toHaveBeenCalled();
    });
    it('rejects when buyer_returns flag off', async () => {
        await expect(requestReturn(orderId, buyerId, undefined, {
            isFeatureEnabled: async (k) => k !== 'buyer_returns',
        })).rejects.toMatchObject({
            details: { code: 'FEATURE_DISABLED', flag: 'buyer_returns' },
        });
    });
});
describe('cancelOrder', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    });
    it('cancels and captures refund', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row) // cancelOrder load
            .mockResolvedValueOnce(row) // transitionOrder load
            .mockResolvedValueOnce({ ...row, status: 'CANCELLED' }) // update tx current
            .mockResolvedValueOnce({ ...row, status: 'REFUNDED' }); // final re-fetch
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' });
        const releaseLines = vi.fn().mockResolvedValue(true);
        const onOrderCancelled = vi.fn().mockResolvedValue({
            paymentId: 'pay-c',
            paymentStatus: 'REFUNDED',
            amountPaisa: 4500,
        });
        const out = await cancelOrder(orderId, buyerId, { releaseLines, onOrderCancelled });
        expect(out.status).toBe('REFUNDED');
        expect(out.refund?.paymentId).toBe('pay-c');
        expect(out.cancelReason).toBeNull();
        expect(out.cancelCode).toBeNull();
        expect(releaseLines).toHaveBeenCalled();
        expect(onOrderCancelled).toHaveBeenCalledWith(orderId, buyerId);
    });
    it('saves Stage 29 cancel reason + Stage 31 code', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        };
        const cancelled = { ...row, status: 'CANCELLED' };
        // Matches existing cancel test mock depth + timeline findUnique
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row) // cancelOrder load
            .mockResolvedValueOnce(row) // transitionOrder load
            .mockResolvedValueOnce(cancelled) // update tx current
            .mockResolvedValueOnce(cancelled) // final re-fetch
            .mockResolvedValueOnce(cancelled); // timeline
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue(cancelled);
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const out = await cancelOrder(orderId, buyerId, { isFeatureEnabled: async (k) => k !== 'auto_refund_on_cancel' }, { reason: '  found better deal  ', code: 'FOUND_CHEAPER' });
        expect(out.cancelReason).toBe('found better deal');
        expect(out.cancelCode).toBe('FOUND_CHEAPER');
        expect(out.status).toBe('CANCELLED');
        expect(prisma.orderEvent.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                toStatus: 'CANCELLED',
                note: expect.stringContaining('found better deal'),
            }),
        }));
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.cancelReason).toBe('found better deal');
        expect(tl.cancelCode).toBe('FOUND_CHEAPER');
    });
    it('code alone yields label as cancelReason', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        };
        const cancelled = { ...row, status: 'CANCELLED' };
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(cancelled)
            .mockResolvedValueOnce(cancelled);
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue(cancelled);
        const out = await cancelOrder(orderId, buyerId, { isFeatureEnabled: async (k) => k !== 'auto_refund_on_cancel' }, { code: 'CHANGED_MIND' });
        expect(out.cancelCode).toBe('CHANGED_MIND');
        expect(out.cancelReason).toBe('Changed mind');
    });
    it('rejects invalid cancel code', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        };
        vi.mocked(prisma.order.findUnique).mockResolvedValue(row);
        await expect(cancelOrder(orderId, buyerId, {}, { code: 'NOPE' })).rejects.toMatchObject({ statusCode: 400 });
    });
    it('skips refund when auto_refund_on_cancel off', async () => {
        const row = {
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
        };
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce({ ...row, status: 'CANCELLED' })
            .mockResolvedValueOnce({ ...row, status: 'CANCELLED' });
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' });
        const onOrderCancelled = vi.fn();
        const out = await cancelOrder(orderId, buyerId, {
            releaseLines: vi.fn().mockResolvedValue(true),
            onOrderCancelled,
            isFeatureEnabled: async (k) => k !== 'auto_refund_on_cancel',
        });
        expect(out.status).toBe('CANCELLED');
        expect(out.refund).toBeNull();
        expect(onOrderCancelled).not.toHaveBeenCalled();
    });
    it('rejects cancel from DELIVERED', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        await expect(cancelOrder(orderId, buyerId)).rejects.toMatchObject({
            details: { code: 'CANCEL_INVALID_STATUS' },
        });
    });
});
describe('advanceToSettled / settleOrder', () => {
    const storeId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    });
    it('RETURNED → SETTLEMENT_PENDING → SETTLED', async () => {
        const base = {
            id: orderId,
            buyerId,
            storeId,
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        };
        vi.mocked(prisma.order.findUnique)
            .mockResolvedValueOnce({ ...base, status: 'RETURNED' }) // advance load
            .mockResolvedValueOnce({ ...base, status: 'RETURNED' }) // transition RETURNED
            .mockResolvedValueOnce({ ...base, status: 'RETURNED' }) // tx current
            .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' }) // after first step re-find
            .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' }) // transition SP
            .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' }); // tx current
        vi.mocked(prisma.orderEvent.create).mockResolvedValue({});
        vi.mocked(prisma.order.update)
            .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' })
            .mockResolvedValueOnce({ ...base, status: 'SETTLED' });
        const out = await advanceToSettled(orderId, 'ops');
        expect(out?.status).toBe('SETTLED');
    });
    it('settleOrder rejects from DELIVERED', async () => {
        vi.mocked(prisma.order.findUnique).mockReset();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        await expect(settleOrder(orderId, 'ops')).rejects.toMatchObject({
            details: { code: 'SETTLE_INVALID_STATUS' },
        });
    });
    it('idempotent when already SETTLED', async () => {
        vi.mocked(prisma.order.findUnique).mockReset();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'SETTLED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        const out = await advanceToSettled(orderId, 'ops');
        expect(out?.status).toBe('SETTLED');
    });
});
describe('estimateEtaMinutes / orderPhase', () => {
    it('ETA decreases toward delivery; null when terminal', () => {
        expect(estimateEtaMinutes('PAYMENT_CONFIRMED', 10)).toBe(18);
        expect(estimateEtaMinutes('PACKED', 10)).toBe(10);
        expect(estimateEtaMinutes('IN_TRANSIT', 10)).toBe(5);
        expect(estimateEtaMinutes('DELIVERED', 10)).toBeNull();
        expect(estimateEtaMinutes('SETTLED', 10)).toBeNull();
    });
    it('phase labels', () => {
        expect(orderPhase('PICKING')).toBe('preparing');
        expect(orderPhase('IN_TRANSIT')).toBe('out_for_delivery');
        expect(orderPhase('DELIVERED')).toBe('delivered');
        expect(orderPhase('RETURN_REQUESTED')).toBe('return');
    });
});
describe('getOrderTimeline', () => {
    const storeId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
        clearMemoryRatings();
        clearMemoryNotes();
    });
    it('returns events and action flags for buyer', async () => {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([
            {
                id: 'ev1',
                orderId,
                fromStatus: 'IN_TRANSIT',
                toStatus: 'DELIVERED',
                actorId: 'rider',
                createdAt: now,
            },
        ]);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.status).toBe('DELIVERED');
        expect(tl.events).toHaveLength(1);
        expect(tl.actions.canReturn).toBe(true);
        expect(tl.actions.canCancel).toBe(false);
        expect(tl.actions.canCompleteReturn).toBe(false);
        expect(tl.actions.canSettle).toBe(false);
        expect(tl.actions.canRate).toBe(true);
        expect(tl.actions.canDeleteRating).toBe(false);
        expect(tl.actions.canEditRating).toBe(false);
        expect(tl.actions.canEditNote).toBe(false);
        expect(tl.rating).toBeNull();
        expect(tl.deliveryNote).toBeNull();
        expect(tl.deliveryNoteCode).toBeNull();
        expect(tl.tipExtraPaisa).toBeNull();
        expect(tl.actions.canAddTip).toBe(true);
        expect(tl.actions.canEditTip).toBe(false);
        expect(tl.actions.canDeleteTip).toBe(false);
        expect(tl.cancelReason).toBeNull();
        expect(tl.cancelCode).toBeNull();
        expect(tl.returnReason).toBeNull();
        expect(tl.returnCode).toBeNull();
        expect(tl.etaMinutes).toBeNull();
        expect(tl.phase).toBe('delivered');
    });
    it('Stage 40: post-delivery tip add-on', async () => {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tip = await addOrderTipExtra(orderId, buyerId, 1500);
        expect(tip.tipExtraPaisa).toBe(1500);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.tipExtraPaisa).toBe(1500);
        expect(tl.actions.canAddTip).toBe(false);
        expect(tl.actions.canEditTip).toBe(true);
        expect(tl.actions.canDeleteTip).toBe(true);
        await expect(addOrderTipExtra(orderId, buyerId, 500)).rejects.toMatchObject({
            statusCode: 409,
        });
        // Stage 55: edit tip
        const edited = await updateOrderTipExtra(orderId, buyerId, 2000);
        expect(edited.tipExtraPaisa).toBe(2000);
        expect((await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' })).tipExtraPaisa).toBe(2000);
        // Stage 56: delete tip
        const removed = await deleteOrderTipExtra(orderId, buyerId);
        expect(removed.deleted).toBe(true);
        const afterDel = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(afterDel.tipExtraPaisa).toBeNull();
        expect(afterDel.actions.canAddTip).toBe(true);
        expect(afterDel.actions.canDeleteTip).toBe(false);
    });
    it('includes ETA for in-progress order with SLA hook', async () => {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'IN_TRANSIT',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' }, { getSlaMinutes: async () => 12 });
        expect(tl.phase).toBe('out_for_delivery');
        expect(tl.etaMinutes).toBe(6);
        expect(tl.etaMin).toBe(6);
        expect(tl.etaMax).toBe(7); // in-transit: point + 1min pad
    });
    it('partner can complete return when RETURN_REQUESTED', async () => {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'RETURN_REQUESTED',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, {
            sub: 'partner-1',
            role: 'partner',
            storeId,
        });
        expect(tl.actions.canCompleteReturn).toBe(true);
        expect(tl.actions.canSettle).toBe(false);
    });
    it('support can settle RETURNED', async () => {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'RETURNED',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
        const tl = await getOrderTimeline(orderId, { sub: 's1', role: 'support' });
        expect(tl.actions.canSettle).toBe(true);
        expect(tl.actions.canCompleteReturn).toBe(false);
        expect(tl.actions.canRate).toBe(false);
    });
});
describe('rateOrder (Stage 17)', () => {
    const storeId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
        clearMemoryRatings();
    });
    function mockDelivered() {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([]);
    }
    it('saves 1–5 stars for buyer on DELIVERED', async () => {
        mockDelivered();
        const rating = await rateOrder(orderId, buyerId, {
            stars: 5,
            comment: 'Great!',
        });
        expect(rating.stars).toBe(5);
        expect(rating.comment).toBe('Great!');
        expect(rating.orderId).toBe(orderId);
        expect(rating.buyerId).toBe(buyerId);
        const got = await getOrderRating(orderId, { sub: buyerId, role: 'buyer' });
        expect(got?.stars).toBe(5);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.rating?.stars).toBe(5);
        expect(tl.actions.canRate).toBe(false);
        // Stage 18: store aggregate
        const storeAgg = await readStoreRating(storeId);
        expect(storeAgg?.count).toBe(1);
        expect(storeAgg?.average).toBe(5);
    });
    it('updates store average across ratings', async () => {
        mockDelivered();
        await rateOrder(orderId, buyerId, { stars: 4 });
        const orderId2 = crypto.randomUUID();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId2,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        await rateOrder(orderId2, buyerId, { stars: 2 });
        const storeAgg = await readStoreRating(storeId);
        expect(storeAgg?.count).toBe(2);
        expect(storeAgg?.average).toBe(3); // (4+2)/2
        expect(storeAgg?.sum).toBe(6);
    });
    it('rejects double rate', async () => {
        mockDelivered();
        await rateOrder(orderId, buyerId, { stars: 4 });
        await expect(rateOrder(orderId, buyerId, { stars: 3 })).rejects.toMatchObject({
            statusCode: 409,
        });
    });
    it('Stage 51: updateOrderRating changes stars and store average', async () => {
        mockDelivered();
        await rateOrder(orderId, buyerId, { stars: 5, comment: 'ok' });
        expect((await readStoreRating(storeId))?.average).toBe(5);
        const updated = await updateOrderRating(orderId, buyerId, {
            stars: 3,
            comment: 'meh',
        });
        expect(updated.stars).toBe(3);
        expect(updated.comment).toBe('meh');
        expect(updated.updatedAt).toBeTruthy();
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.actions.canEditRating).toBe(true);
        expect(tl.rating?.stars).toBe(3);
        // reverse 5 + apply 3 → average 3, count still 1
        const storeAgg = await readStoreRating(storeId);
        expect(storeAgg?.count).toBe(1);
        expect(storeAgg?.average).toBe(3);
    });
    it('rejects non-owner', async () => {
        mockDelivered();
        await expect(rateOrder(orderId, crypto.randomUUID(), { stars: 5 })).rejects.toMatchObject({ statusCode: 403 });
    });
    it('rejects invalid stars', async () => {
        mockDelivered();
        await expect(rateOrder(orderId, buyerId, { stars: 0 })).rejects.toMatchObject({
            statusCode: 400,
        });
        await expect(rateOrder(orderId, buyerId, { stars: 6 })).rejects.toMatchObject({
            statusCode: 400,
        });
    });
    it('rejects pre-delivery status', async () => {
        const now = new Date();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'IN_TRANSIT',
            totalPaisa: 4500,
            createdAt: now,
            updatedAt: now,
            items: [],
        });
        await expect(rateOrder(orderId, buyerId, { stars: 5 })).rejects.toMatchObject({
            statusCode: 409,
        });
    });
    it('Stage 37: deletes rating and reverses store aggregate', async () => {
        mockDelivered();
        await rateOrder(orderId, buyerId, { stars: 5, comment: 'ok' });
        expect((await readStoreRating(storeId))?.count).toBe(1);
        const del = await deleteOrderRating(orderId, buyerId);
        expect(del).toEqual({ deleted: true, orderId });
        const got = await getOrderRating(orderId, { sub: buyerId, role: 'buyer' });
        expect(got).toBeNull();
        const storeAgg = await readStoreRating(storeId);
        expect(storeAgg == null || storeAgg.count === 0).toBe(true);
        const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
        expect(tl.actions.canRate).toBe(true);
        expect(tl.actions.canDeleteRating).toBe(false);
        expect(tl.rating).toBeNull();
        // re-rate allowed
        const again = await rateOrder(orderId, buyerId, { stars: 4 });
        expect(again.stars).toBe(4);
    });
    it('getOrder attaches live return window on DELIVERED', async () => {
        const deliveredAt = new Date(Date.now() - 60_000);
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'DELIVERED',
            totalPaisa: 4500,
            createdAt: deliveredAt,
            updatedAt: deliveredAt,
            items: [],
        });
        vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt });
        const got = await getOrder(orderId);
        expect(got?.status).toBe('DELIVERED');
        expect(got?.returnWindowMsRemaining).toBeGreaterThan(RETURN_WINDOW_MS - 120_000);
        expect(got?.returnWindowMsRemaining).toBeLessThanOrEqual(RETURN_WINDOW_MS);
        expect(typeof got?.returnExpiresAt).toBe('string');
    });
    it('getOrder omits return window outside DELIVERED', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PACKED',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
        });
        const got = await getOrder(orderId);
        expect(got?.status).toBe('PACKED');
        expect(got?.returnWindowMsRemaining).toBeUndefined();
        expect(got?.returnExpiresAt).toBeUndefined();
    });
    it('getOrder surfaces persisted item customizations (kitchen must not lose modifiers)', async () => {
        const pid = crypto.randomUUID();
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PICKING',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [
                {
                    id: 'oi1',
                    productId: pid,
                    quantity: 1,
                    unitPricePaisa: 4500,
                    substituteOfProductId: null,
                    customizations: [
                        { name: 'Size', value: 'Large' },
                        { name: 'Extra cheese', value: 'yes', pricePaisa: 3000 },
                        { name: 'bad' }, // malformed → dropped
                    ],
                },
            ],
        });
        const got = await getOrder(orderId);
        expect(got?.items[0]?.customizations).toEqual([
            { name: 'Size', value: 'Large' },
            { name: 'Extra cheese', value: 'yes', pricePaisa: 3000 },
        ]);
    });
    it('getOrder maps a null customizations column to null', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PICKING',
            totalPaisa: 4500,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ id: 'oi1', productId: crypto.randomUUID(), quantity: 1, unitPricePaisa: 4500, substituteOfProductId: null, customizations: null }],
        });
        const got = await getOrder(orderId);
        expect(got?.items[0]?.customizations).toBeNull();
    });
});
describe('rankCandidates', () => {
    it('prefers nearer price when no cohort stats', () => {
        const ranked = rankCandidates([
            { productId: 'far', pricePaisa: 1900, category: 'Dairy' },
            { productId: 'near', pricePaisa: 1050, category: 'Dairy' },
        ], 1000, {});
        expect(ranked[0].productId).toBe('near');
        expect(ranked[1].productId).toBe('far');
    });
    it('boosts candidates with proven acceptance', () => {
        const ranked = rankCandidates([
            { productId: 'near-no-stats', pricePaisa: 1000, category: 'Dairy' },
            { productId: 'far-loved', pricePaisa: 1100, category: 'Dairy' },
        ], 1000, { 'far-loved': { offered: 10, accepted: 10 } });
        expect(ranked[0].productId).toBe('far-loved');
        expect(ranked[0].acceptanceRate).toBe(1);
    });
});
describe('suggestSubstituteCandidates', () => {
    const storeId = crypto.randomUUID();
    const buyerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    const fromProductId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.order.findUnique).mockResolvedValue({
            id: orderId,
            buyerId,
            storeId,
            status: 'PICKING',
            totalPaisa: 10_000,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
        });
        vi.mocked(prisma.product.findFirst).mockResolvedValue({
            productId: fromProductId,
            pricePaisa: 1000,
            category: 'Dairy',
        });
        vi.mocked(prisma.product.findMany).mockResolvedValue([
            { id: 'c1', pricePaisa: 1050, category: 'Dairy' },
            { id: 'c2', pricePaisa: 1300, category: 'Dairy' },
        ]);
    });
    it('ranks candidates and records offered', async () => {
        const kv = memPairStatsKv();
        const ranked = await suggestSubstituteCandidates(orderId, fromProductId, { storeId }, {
            pairStatsKv: kv,
            isFeatureEnabled: async () => true,
            ratingKv: undefined,
        });
        expect(ranked).toHaveLength(2);
        expect(ranked[0].productId).toBe('c1');
        expect(kv.stats.get(fromProductId)?.['c1']).toMatchObject({ offered: 1 });
    });
    it('rejects when order not PICKING', async () => {
        vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
            id: orderId,
            buyerId,
            storeId,
            status: 'PAYMENT_CONFIRMED',
            totalPaisa: 10_000,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
        });
        await expect(suggestSubstituteCandidates(orderId, fromProductId, { storeId }, {})).rejects.toMatchObject({ statusCode: 409, details: { code: 'NOT_PICKING' } });
    });
    it('rejects picker from another store (audit M1)', async () => {
        await expect(suggestSubstituteCandidates(orderId, fromProductId, { storeId: 'other-store' }, {})).rejects.toMatchObject({ statusCode: 403 });
    });
});
describe('dietaryRerank', () => {
    const base = (over = {}) => ({
        productId: 'x',
        pricePaisa: 1000,
        name: 'Milk 1L',
        category: null,
        acceptanceRate: 0,
        score: 0.5,
        ...over,
    });
    it('vegOnly buyer demotes non-veg candidates', () => {
        const veg = base({ productId: 'veg', name: 'Paneer 200g' });
        const chicken = base({ productId: 'chicken', name: 'Chicken 500g' });
        const ranked = dietaryRerank([chicken, veg], { pricePaisa: 1000, name: 'Milk 1L' }, { vegOnly: true });
        expect(ranked[0].productId).toBe('veg');
    });
    it('veg original demotes non-veg substitute', () => {
        const chicken = base({ productId: 'chicken', name: 'Chicken 500g' });
        const paneer = base({ productId: 'paneer', name: 'Paneer 200g' });
        const ranked = dietaryRerank([chicken, paneer], { pricePaisa: 1000, name: 'Paneer 200g' });
        expect(ranked[0].productId).toBe('paneer');
    });
    it('price comfort band boosts affordable candidates', () => {
        const within = base({ productId: 'a', pricePaisa: 1100 });
        const beyond = base({ productId: 'b', pricePaisa: 1500 }); // > 25% band
        const ranked = dietaryRerank([beyond, within], { pricePaisa: 1000 });
        expect(ranked[0].productId).toBe('a');
    });
    it('vegFit classification', () => {
        expect(vegFit('Chicken Biryani')).toBe('nonveg');
        expect(vegFit('Paneer Tikka')).toBe('veg');
        expect(vegFit('Gadget')).toBe('unknown');
    });
});
describe('llmRankReorder', () => {
    const base = (productId, score) => ({
        productId,
        pricePaisa: 1000,
        category: null,
        name: productId,
        acceptanceRate: 0,
        score,
    });
    it('moves LLM picks to front, keeps rest in deterministic order', () => {
        const ranked = [base('p1', 0.9), base('p2', 0.8), base('p3', 0.7)];
        const out = llmRankReorder('["p3","p1"]', ranked);
        expect(out.map((c) => c.productId)).toEqual(['p3', 'p1', 'p2']);
    });
    it('unknown ids are ignored, rest keeps order', () => {
        const ranked = [base('p1', 0.9), base('p2', 0.8)];
        expect(llmRankReorder('["p9"]', ranked).map((c) => c.productId)).toEqual(['p1', 'p2']);
    });
    it('empty array = reject all (deterministic fallback applies downstream)', () => {
        const ranked = [base('p1', 0.9)];
        expect(llmRankReorder('[]', ranked).map((c) => c.productId)).toEqual(['p1']);
    });
    it('non-JSON text falls back to original order', () => {
        const ranked = [base('p1', 0.9), base('p2', 0.8)];
        expect(llmRankReorder('I would pick p2', ranked).map((c) => c.productId)).toEqual(['p1', 'p2']);
    });
});
describe('resolveIdempotentOrder (architecture §9.2)', () => {
    const kv = (map) => ({
        get: async (key) => map.get(key) ?? null,
        setNx: async (key, value, _ttl) => {
            if (map.has(key))
                return false;
            map.set(key, value);
            return true;
        },
    });
    it('returns null when key unknown', async () => {
        const store = new Map();
        expect(await resolveIdempotentOrder('order-create-0001', kv(store), async () => null, 'buyer-1')).toBeNull();
    });
    it('returns existing order for same buyer', async () => {
        const store = new Map([['order-create-0001', 'order-1']]);
        const got = await resolveIdempotentOrder('order-create-0001', kv(store), async (id) => ({ id, buyerId: 'buyer-1' }), 'buyer-1');
        expect(got?.id).toBe('order-1');
    });
    it('returns null for a different buyer (no cross-user replay)', async () => {
        const store = new Map([['order-create-0001', 'order-1']]);
        const got = await resolveIdempotentOrder('order-create-0001', kv(store), async (id) => ({ id, buyerId: 'buyer-1' }), 'buyer-2');
        expect(got).toBeNull();
    });
    it('returns null when stored order no longer exists', async () => {
        const store = new Map([['order-create-0001', 'order-gone']]);
        const got = await resolveIdempotentOrder('order-create-0001', kv(store), async () => null, 'buyer-1');
        expect(got).toBeNull();
    });
});
//# sourceMappingURL=order.test.js.map