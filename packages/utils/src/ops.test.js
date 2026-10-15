import { describe, it, expect } from 'vitest';
import { statusTone, countsTowardRevenue, summarizeOrders, stockAlerts, statusLabel, sortOrdersForOps, pendingAcceptance, surfaceFor, showsEarnings, showsOpsMutations, slaUrgency, stockRank, orderGlance, } from './ops.js';
describe('orderGlance', () => {
    it('names the first line so accept is not blind', () => {
        expect(orderGlance([{ quantity: 2, name: 'Amul Milk', productId: 'a' }, { quantity: 1, productId: 'b' }])).toBe('2× Amul Milk +1');
        expect(orderGlance([{ quantity: 1, productId: 'b' }], () => 'Atta')).toBe('1× Atta');
        expect(orderGlance([])).toBe('');
    });
});
describe('stockRank', () => {
    it('puts out before low before ok', () => {
        expect(stockRank(0, 5)).toBe(0);
        expect(stockRank(5, 5)).toBe(1);
        expect(stockRank(6, 5)).toBe(2);
    });
});
describe('slaUrgency', () => {
    it('does not print minute overflow for day-old orders', () => {
        expect(slaUrgency(14977, 12)).toEqual({ kind: 'over', label: '10d late' });
        expect(slaUrgency(20, 12)).toEqual({ kind: 'over', label: 'SLA +8m' });
        expect(slaUrgency(8, 12)).toEqual({ kind: 'aging', label: 'Aging 8m' });
        expect(slaUrgency(2, 12)).toEqual({ kind: 'none', label: '' });
        expect(slaUrgency(40, 0)).toEqual({ kind: 'none', label: '' });
    });
});
describe('surfaceFor', () => {
    it('keeps payouts and store mutations off the floor', () => {
        expect(surfaceFor('picker')).toBe('floor-pick');
        expect(surfaceFor('packer')).toBe('floor-pack');
        expect(surfaceFor('partner')).toBe('ops');
        expect(showsEarnings('floor-pick')).toBe(false);
        expect(showsOpsMutations('ops')).toBe(true);
        expect(showsOpsMutations('floor-pack')).toBe(false);
    });
});
describe('statusTone', () => {
    it('maps statuses to semantic tones', () => {
        expect(statusTone('PAYMENT_CONFIRMED')).toBe('warning');
        expect(statusTone('STORE_ACCEPTED')).toBe('info');
        expect(statusTone('PICKING')).toBe('info');
        expect(statusTone('PACKED')).toBe('success');
        expect(statusTone('DELIVERED')).toBe('success');
        expect(statusTone('CANCELLED')).toBe('error');
        expect(statusTone('SOMETHING_ELSE')).toBe('');
    });
});
describe('countsTowardRevenue', () => {
    it('excludes cancelled/refunded/rejected', () => {
        expect(countsTowardRevenue('DELIVERED')).toBe(true);
        expect(countsTowardRevenue('PACKED')).toBe(true);
        expect(countsTowardRevenue('CANCELLED')).toBe(false);
        expect(countsTowardRevenue('REFUNDED')).toBe(false);
        expect(countsTowardRevenue('REJECTED')).toBe(false);
    });
});
describe('summarizeOrders', () => {
    const orders = [
        { status: 'PAYMENT_CONFIRMED', totalPaisa: 10000 },
        { status: 'STORE_ACCEPTED', totalPaisa: 20000 },
        { status: 'PICKING', totalPaisa: 5000 },
        { status: 'PACKED', totalPaisa: 7000 },
        { status: 'ASSIGNED', totalPaisa: 3000 },
        { status: 'CANCELLED', totalPaisa: 90000 },
        { status: 'DELIVERED', totalPaisa: 15000 },
    ];
    it('rolls up open work and excludes cancelled money', () => {
        const s = summarizeOrders(orders);
        expect(s.total).toBe(7);
        expect(s.open).toBe(5);
        expect(s.unaccepted).toBe(1);
        expect(s.preparing).toBe(2);
        expect(s.readyToDispatch).toBe(1);
        expect(s.inDelivery).toBe(1);
        expect(s.revenuePaisa).toBe(60000);
        expect(s.avgOrderPaisa).toBe(10000);
    });
    it('handles empty list', () => {
        const s = summarizeOrders([]);
        expect(s.total).toBe(0);
        expect(s.revenuePaisa).toBe(0);
        expect(s.avgOrderPaisa).toBe(0);
    });
});
describe('stockAlerts', () => {
    it('counts low and out-of-stock products', () => {
        const products = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
        const inventory = [
            { productId: 'a', available: 0 },
            { productId: 'b', available: 3 },
            { productId: 'c', available: 50 },
            // d absent → treated as 0 → out
        ];
        expect(stockAlerts(products, inventory)).toEqual({ lowCount: 1, outCount: 2 });
    });
});
describe('statusLabel', () => {
    it('maps known statuses to human copy', () => {
        expect(statusLabel('PAYMENT_CONFIRMED')).toBe('Payment confirmed');
        expect(statusLabel('IN_TRANSIT')).toBe('In transit');
        expect(statusLabel('SETTLED')).toBe('Settled');
    });
    it('falls back to spaced-lowercase for unknown enums', () => {
        expect(statusLabel('WEIRD_NEW_STATE')).toBe('weird new state');
    });
});
describe('sortOrdersForOps', () => {
    it('ranks action-needed statuses first, oldest first inside a bucket', () => {
        const out = sortOrdersForOps([
            { id: 'delivered-new', status: 'DELIVERED', createdAt: '2026-10-07T10:00:00Z' },
            { id: 'packed', status: 'PACKED', createdAt: '2026-10-07T09:30:00Z' },
            { id: 'paid-new', status: 'PAYMENT_CONFIRMED', createdAt: '2026-10-07T09:59:00Z' },
            { id: 'paid-old', status: 'PAYMENT_CONFIRMED', createdAt: '2026-10-07T08:00:00Z' },
            { id: 'picking', status: 'PICKING', createdAt: '2026-10-07T09:00:00Z' },
            { id: 'delivered-old', status: 'DELIVERED', createdAt: '2026-10-06T10:00:00Z' },
        ]);
        expect(out.map((o) => o.id)).toEqual([
            'paid-old',
            'paid-new',
            'picking',
            'packed',
            'delivered-new', // terminal bucket: newest first
            'delivered-old',
        ]);
    });
    it('is stable for identical keys', () => {
        const t = '2026-10-07T09:00:00Z';
        const out = sortOrdersForOps([
            { id: 'a', status: 'PACKED', createdAt: t },
            { id: 'b', status: 'PACKED', createdAt: t },
        ]);
        expect(out.map((o) => o.id)).toEqual(['a', 'b']);
    });
});
describe('pendingAcceptance', () => {
    it('returns only PAYMENT_CONFIRMED orders', () => {
        const out = pendingAcceptance([
            { id: 'a', status: 'PAYMENT_CONFIRMED' },
            { id: 'b', status: 'PACKED' },
            { id: 'c', status: 'PAYMENT_CONFIRMED' },
        ]);
        expect(out.map((o) => o.id)).toEqual(['a', 'c']);
    });
});
//# sourceMappingURL=ops.test.js.map