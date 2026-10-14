import { describe, expect, it } from 'vitest';
import { bucketOf, classifyDelay, delayLabel, elapsedSeconds, formatElapsed, prepStartFor, sortForKitchen, } from './kds.js';
import { normalizeCustomizations, formatCustomization, customizationCount } from './kds.js';
describe('bucketOf', () => {
    it('maps supported kitchen statuses', () => {
        expect(bucketOf('PAYMENT_CONFIRMED')).toBe('NEW');
        expect(bucketOf('STORE_ACCEPTED')).toBe('PREPARING');
        expect(bucketOf('PICKING')).toBe('PREPARING');
        expect(bucketOf('PACKING')).toBe('PREPARING');
        expect(bucketOf('PACKED')).toBe('READY');
    });
    it('routes non-kitchen statuses to OTHER', () => {
        expect(bucketOf('DELIVERED')).toBe('OTHER');
        expect(bucketOf('CANCELLED')).toBe('OTHER');
        expect(bucketOf('nonsense')).toBe('OTHER');
    });
});
describe('elapsedSeconds / formatElapsed', () => {
    const NOW = Date.parse('2026-09-18T12:00:00Z');
    it('computes elapsed from a server timestamp', () => {
        expect(elapsedSeconds('2026-09-18T11:59:30Z', NOW)).toBe(30);
    });
    it('returns null for missing or invalid input', () => {
        expect(elapsedSeconds(null, NOW)).toBeNull();
        expect(elapsedSeconds(undefined, NOW)).toBeNull();
        expect(elapsedSeconds('not-a-date', NOW)).toBeNull();
    });
    it('clamps negative (clock skew) to zero', () => {
        expect(elapsedSeconds('2026-09-18T12:05:00Z', NOW)).toBe(0);
    });
    it('formats m:ss and h:mm:ss', () => {
        expect(formatElapsed(0)).toBe('0:00');
        expect(formatElapsed(65)).toBe('1:05');
        expect(formatElapsed(3725)).toBe('1:02:05');
        expect(formatElapsed(null)).toBe('');
    });
    it('caps at days instead of unbounded hours (seed data ages)', () => {
        expect(formatElapsed(86_400)).toBe('1d 0h');
        expect(formatElapsed(90 * 3600)).toBe('3d 18h');
    });
});
describe('classifyDelay / delayLabel', () => {
    it('bands at the default thresholds', () => {
        expect(classifyDelay(0)).toBe('NORMAL');
        expect(classifyDelay(7)).toBe('NORMAL');
        expect(classifyDelay(8)).toBe('AT_RISK');
        expect(classifyDelay(14)).toBe('AT_RISK');
        expect(classifyDelay(15)).toBe('DELAYED');
        expect(classifyDelay(24)).toBe('DELAYED');
        expect(classifyDelay(25)).toBe('CRITICAL');
        expect(classifyDelay(120)).toBe('CRITICAL');
    });
    it('honours custom thresholds', () => {
        expect(classifyDelay(5, { atRisk: 3, delayed: 4, critical: 6 })).toBe('DELAYED');
    });
    it('NORMAL has no label so nothing renders for healthy lines', () => {
        expect(delayLabel('NORMAL')).toBe('');
        expect(delayLabel('DELAYED')).toBe('DELAYED');
    });
});
describe('sortForKitchen', () => {
    it('puts NEW first, then PREPARING, READY, OTHER', () => {
        const out = sortForKitchen([
            { id: 'r', status: 'PACKED', createdAt: '2026-09-18T11:00:00Z' },
            { id: 'n', status: 'PAYMENT_CONFIRMED', createdAt: '2026-09-18T11:50:00Z' },
            { id: 'p', status: 'PICKING', createdAt: '2026-09-18T11:30:00Z' },
            { id: 'd', status: 'DELIVERED', createdAt: '2026-09-18T10:00:00Z' },
        ]);
        expect(out.map((o) => o.id)).toEqual(['n', 'p', 'r', 'd']);
    });
    it('orders oldest-first within a lane', () => {
        const out = sortForKitchen([
            { id: 'newer', status: 'PICKING', createdAt: '2026-09-18T11:40:00Z' },
            { id: 'older', status: 'PICKING', createdAt: '2026-09-18T11:10:00Z' },
        ]);
        expect(out.map((o) => o.id)).toEqual(['older', 'newer']);
    });
    it('is stable for identical keys', () => {
        const out = sortForKitchen([
            { id: 'a', status: 'PACKED', createdAt: '2026-09-18T11:00:00Z' },
            { id: 'b', status: 'PACKED', createdAt: '2026-09-18T11:00:00Z' },
        ]);
        expect(out.map((o) => o.id)).toEqual(['a', 'b']);
    });
});
describe('normalizeCustomizations', () => {
    it('keeps well-formed rows', () => {
        expect(normalizeCustomizations([{ name: 'Size', value: 'Large' }])).toEqual([
            { name: 'Size', value: 'Large' },
        ]);
    });
    it('preserves pricePaisa when present', () => {
        expect(normalizeCustomizations([{ name: 'Extra cheese', value: 'yes', pricePaisa: 3000 }])).toEqual([
            { name: 'Extra cheese', value: 'yes', pricePaisa: 3000 },
        ]);
    });
    it('drops malformed rows instead of throwing', () => {
        expect(normalizeCustomizations([{ name: 'Size' }, { value: 'x' }, null, 'nope', 42, { name: '', value: '' }])).toEqual([]);
    });
    it('returns [] for non-arrays (null / undefined / object)', () => {
        expect(normalizeCustomizations(null)).toEqual([]);
        expect(normalizeCustomizations(undefined)).toEqual([]);
        expect(normalizeCustomizations({ name: 'Size', value: 'Large' })).toEqual([]);
    });
    it('drops a non-numeric price rather than coercing', () => {
        expect(normalizeCustomizations([{ name: 'Size', value: 'Large', pricePaisa: '3000' }])).toEqual([
            { name: 'Size', value: 'Large' },
        ]);
    });
});
describe('formatCustomization', () => {
    it('joins name and value', () => {
        expect(formatCustomization({ name: 'Size', value: 'Large' })).toBe('Size: Large');
    });
    it('collapses redundant name/value', () => {
        expect(formatCustomization({ name: 'Extra cheese', value: 'Extra cheese' })).toBe('Extra cheese');
    });
});
describe('customizationCount', () => {
    it('sums across items', () => {
        expect(customizationCount([
            { customizations: [{ name: 'Size', value: 'Large' }] },
            { customizations: [{ name: 'Crust', value: 'Thin' }, { name: 'Cheese', value: 'Extra' }] },
            {},
        ])).toBe(3);
    });
    it('is zero for undefined or malformed', () => {
        expect(customizationCount(undefined)).toBe(0);
        expect(customizationCount([{ customizations: null }, { customizations: 'x' }])).toBe(0);
    });
});
describe('prepStartFor', () => {
    it('prefers prepStartedAt, falls back to updatedAt', () => {
        expect(prepStartFor({ prepStartedAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' })).toBe('2026-10-01T00:00:00Z');
        expect(prepStartFor({ prepStartedAt: null, updatedAt: '2026-10-02T00:00:00Z' })).toBe('2026-10-02T00:00:00Z');
        expect(prepStartFor({ prepStartedAt: null, updatedAt: null })).toBeNull();
    });
});
//# sourceMappingURL=kds.test.js.map