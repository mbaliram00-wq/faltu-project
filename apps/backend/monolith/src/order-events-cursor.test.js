import { describe, expect, it } from 'vitest';
import { parseOrderEventsCursor, serializeOrderEventsCursor, orderEventsKeysetWhere, } from './order-events-cursor.js';
describe('parseOrderEventsCursor', () => {
    it('parses a composite cursor', () => {
        expect(parseOrderEventsCursor('1700000000000|evt-1')).toEqual({ ts: 1700000000000, id: 'evt-1' });
    });
    it('parses a legacy timestamp-only cursor with empty id', () => {
        expect(parseOrderEventsCursor('1700000000000')).toEqual({ ts: 1700000000000, id: '' });
    });
    it('returns null for absent or malformed values', () => {
        expect(parseOrderEventsCursor(null)).toBeNull();
        expect(parseOrderEventsCursor(undefined)).toBeNull();
        expect(parseOrderEventsCursor('')).toBeNull();
        expect(parseOrderEventsCursor('not-a-number')).toBeNull();
    });
});
describe('serializeOrderEventsCursor', () => {
    it('round-trips through parse', () => {
        const s = serializeOrderEventsCursor(1700000000000, 'evt-9');
        expect(s).toBe('1700000000000|evt-9');
        expect(parseOrderEventsCursor(s)).toEqual({ ts: 1700000000000, id: 'evt-9' });
    });
});
describe('orderEventsKeysetWhere', () => {
    it('is undefined with no cursor (first run)', () => {
        expect(orderEventsKeysetWhere(null)).toBeUndefined();
    });
    it('uses createdAt > ts for a legacy cursor', () => {
        expect(orderEventsKeysetWhere({ ts: 1700000000000, id: '' })).toEqual({
            createdAt: { gt: new Date(1700000000000) },
        });
    });
    it('uses a same-millisecond-safe keyset for a composite cursor', () => {
        const where = orderEventsKeysetWhere({ ts: 1700000000000, id: 'evt-1' });
        expect(where.OR).toEqual([
            { createdAt: { gt: new Date(1700000000000) } },
            { createdAt: new Date(1700000000000), id: { gt: 'evt-1' } },
        ]);
    });
});
//# sourceMappingURL=order-events-cursor.test.js.map