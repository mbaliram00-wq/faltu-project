import { describe, it, expect } from 'vitest';
import { activeOrdersByStatus, orderVelocity, slaBreaches, OPEN_ORDER_STATUSES, } from './ops-dashboard.js';
const NOW = new Date('2026-08-22T12:00:00Z');
function deps(order = {}) {
    return {
        order: {
            groupBy: async () => [],
            count: async () => 0,
            findMany: async () => [],
            ...order,
        },
    };
}
describe('activeOrdersByStatus', () => {
    it('counts open orders per status', async () => {
        const d = deps({
            groupBy: (async () => [
                { status: 'PICKING', _count: { _all: 3 } },
                { status: 'IN_TRANSIT', _count: { _all: 7 } },
            ]),
        });
        expect(await activeOrdersByStatus(d)).toEqual({ PICKING: 3, IN_TRANSIT: 7 });
    });
    it('queries the open-status set — no delivered/settled noise', async () => {
        let captured;
        const d = deps({
            groupBy: (async (args) => {
                captured = args;
                return [];
            }),
        });
        await activeOrdersByStatus(d);
        const where = captured.where.status.in;
        expect(where).toContain('PICKING');
        expect(where).toContain('RE_ATTEMPT');
        expect(where).not.toContain('DELIVERED');
        expect(where).not.toContain('SETTLED');
        expect(where).not.toContain('CANCELLED');
    });
    it('open set mirrors the state machine minus fulfilment-endpoint/terminal rows', () => {
        expect(OPEN_ORDER_STATUSES).toContain('CREATED');
        expect(OPEN_ORDER_STATUSES).toContain('RETURN_REQUESTED');
        expect(OPEN_ORDER_STATUSES).not.toContain('REFUNDED');
        expect(OPEN_ORDER_STATUSES).not.toContain('REJECTED');
    });
});
describe('orderVelocity', () => {
    it('returns orders/min over a rolling 5-minute window', async () => {
        let since;
        const d = deps({
            count: (async (args) => {
                since = args.where.createdAt.gte;
                return 13;
            }),
        });
        const v = await orderVelocity(d, NOW);
        expect(v).toEqual({ perMinute: 2.6, windowMinutes: 5, sampledAt: NOW.toISOString() });
        expect(since?.toISOString()).toBe('2026-08-22T11:55:00.000Z');
    });
    it('honors a custom window', async () => {
        const d = deps({ count: async () => 25 });
        expect((await orderVelocity(d, NOW, 10)).perMinute).toBe(2.5);
    });
    it('rounds to two decimals', async () => {
        const d = deps({ count: async () => 1 });
        expect((await orderVelocity(d, NOW, 3)).perMinute).toBe(0.33);
    });
});
describe('slaBreaches', () => {
    it('maps stuck orders to minutes-sorted breaches', async () => {
        const mk = (id, minsAgo, status = 'PICKING') => ({
            id,
            status,
            storeId: 's1',
            updatedAt: new Date(NOW.getTime() - minsAgo * 60_000),
        });
        const d = deps({
            findMany: (async () => [mk('a', 50), mk('b', 120, 'IN_TRANSIT'), mk('c', 46)]),
        });
        const rows = await slaBreaches(d, NOW);
        expect(rows.map((r) => r.orderId)).toEqual(['b', 'a', 'c']); // worst first
        expect(rows[0]).toMatchObject({ status: 'IN_TRANSIT', minutesStuck: 120 });
        expect(rows[2].minutesStuck).toBe(46);
    });
    it('queries only fulfilment-active statuses past the 45-minute threshold', async () => {
        let captured;
        const d = deps({
            findMany: (async (args) => {
                captured = args;
                return [];
            }),
        });
        await slaBreaches(d, NOW);
        const args = captured;
        // same set the /metrics stuck gauge uses — alert list and gauge agree
        expect(args.where.status.in).toEqual([
            'STORE_ACCEPTED',
            'PICKING',
            'PACKED',
            'ASSIGNED',
            'PICKED_UP',
            'IN_TRANSIT',
            'FAILED_DELIVERY',
        ]);
        expect(args.where.updatedAt.lt.toISOString()).toBe('2026-08-22T11:15:00.000Z');
        expect(args.take).toBeLessThanOrEqual(100);
    });
});
//# sourceMappingURL=ops-dashboard.test.js.map