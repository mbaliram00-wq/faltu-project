import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const order = { findUnique: vi.fn(), findMany: vi.fn() };
    const dispatchAssignment = { upsert: vi.fn(), create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() };
    const dispatchOffer = {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        createManyAndReturn: vi.fn(),
    };
    return { prisma: { order, dispatchAssignment, dispatchOffer } };
});
import { prisma } from '@faltu/db';
import { createOffers, listMyHistory } from './service.js';
import { setRiderAvailability, getRiderAvailability, isRiderAvailable, filterAvailableRiders, memAvailabilityKv, AVAILABILITY_TTL_SEC, } from './availability.js';
const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const RIDER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RIDER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function freshKv() {
    const m = new Map();
    return {
        get: async (k) => m.get(k) ?? null,
        set: async (k, v) => {
            m.set(k, v);
        },
    };
}
beforeEach(() => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ id: ORDER_ID, status: 'PACKED' });
    vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(prisma.dispatchOffer.update).mockResolvedValue({});
    vi.mocked(prisma.dispatchOffer.findMany).mockResolvedValue([]);
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockImplementation((async ({ data }) => data.map((d, i) => ({
        id: `o${i}`,
        status: 'OFFERED',
        createdAt: new Date(),
        ...d,
    }))));
});
afterEach(() => {
    vi.clearAllMocks();
});
describe('availability store', () => {
    it('round-trips online/offline with a heartbeat TTL', async () => {
        const kv = freshKv();
        const set = vi.spyOn(kv, 'set');
        const rec = await setRiderAvailability(kv, RIDER_A, true);
        expect(rec).toMatchObject({ riderId: RIDER_A, online: true });
        expect(set).toHaveBeenCalledWith(`faltu:rider:availability:${RIDER_A}`, expect.any(String), AVAILABILITY_TTL_SEC);
        expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
        await setRiderAvailability(kv, RIDER_A, false);
        expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
    });
    it('returns null for unknown or malformed records', async () => {
        const kv = freshKv();
        expect(await getRiderAvailability(kv, RIDER_A)).toBeNull();
        await kv.set(`faltu:rider:availability:${RIDER_B}`, 'not-json', AVAILABILITY_TTL_SEC);
        expect(await getRiderAvailability(kv, RIDER_B)).toBeNull();
    });
    it('splits a pool into available + recorded count', async () => {
        const kv = freshKv();
        await setRiderAvailability(kv, RIDER_A, true);
        await setRiderAvailability(kv, RIDER_B, false);
        expect(await filterAvailableRiders(kv, [RIDER_A, RIDER_B])).toEqual({
            available: [RIDER_A],
            recorded: 2,
        });
    });
    it('memAvailabilityKv is usable standalone', async () => {
        const kv = memAvailabilityKv();
        await setRiderAvailability(kv, RIDER_A, true);
        expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
    });
});
describe('createOffers availability gate', () => {
    it('returns no offers when every pool rider is offline and escalates', async () => {
        const kv = freshKv();
        await setRiderAvailability(kv, RIDER_A, false);
        await setRiderAvailability(kv, RIDER_B, false);
        const escalateToOps = vi.fn(async () => undefined);
        const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { availabilityKv: kv, escalateToOps });
        expect(offers).toEqual([]);
        expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
        expect(escalateToOps).toHaveBeenCalledWith(ORDER_ID, 'NO_AVAILABLE_RIDER', 0);
    });
    it('offers only to riders explicitly online', async () => {
        const kv = freshKv();
        await setRiderAvailability(kv, RIDER_A, true);
        await setRiderAvailability(kv, RIDER_B, false);
        const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { availabilityKv: kv });
        expect(offers).toHaveLength(1);
        expect(offers[0].riderId).toBe(RIDER_A);
    });
    it('passes the pool through when nobody has ever toggled', async () => {
        const kv = freshKv();
        const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { availabilityKv: kv });
        expect(offers).toHaveLength(2);
    });
    it('lets an ops-forced rider bypass the offline gate', async () => {
        const kv = freshKv();
        await setRiderAvailability(kv, RIDER_A, false);
        const offers = await createOffers(ORDER_ID, undefined, { availabilityKv: kv }, RIDER_A);
        expect(offers).toHaveLength(1);
        expect(offers[0].riderId).toBe(RIDER_A);
    });
});
describe('listMyHistory', () => {
    it('maps terminal assignments into history rows', async () => {
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
            {
                id: 'a1',
                orderId: ORDER_ID,
                riderId: RIDER_A,
                status: 'ASSIGNED',
                updatedAt: new Date('2026-09-21T10:05:00Z'),
                order: {
                    id: ORDER_ID,
                    storeId: '33333333-3333-4333-8333-333333333333',
                    totalPaisa: 12_500,
                    status: 'DELIVERED',
                    deliveredAt: new Date('2026-09-21T10:00:00Z'),
                },
            },
        ]);
        const history = await listMyHistory(RIDER_A, { limit: 10 });
        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({
            orderId: ORDER_ID,
            status: 'DELIVERED',
            totalPaisa: 12_500,
            deliveredAt: '2026-09-21T10:00:00.000Z',
        });
        expect(prisma.dispatchAssignment.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10 }));
    });
    it('clamps the limit and defaults to 20', async () => {
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
        await listMyHistory(RIDER_A, { limit: 500 });
        expect(prisma.dispatchAssignment.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
        await listMyHistory(RIDER_A);
        expect(prisma.dispatchAssignment.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 20 }));
    });
});
//# sourceMappingURL=availability.test.js.map