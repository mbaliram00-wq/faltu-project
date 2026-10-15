import { describe, it, expect } from 'vitest';
import { validateEventBatch, MAX_EVENTS_PER_REQUEST } from './validate.js';
const good = {
    event_id: 'evt_1',
    timestamp: '2026-08-22T10:00:00.000Z',
    event: 'order_placed',
    app_name: 'buyer-web',
    properties: { total_amount: 349 },
};
describe('validateEventBatch', () => {
    it('accepts well-formed events untouched', () => {
        const r = validateEventBatch({ events: [good] });
        expect(r.accepted).toHaveLength(1);
        expect(r.rejected).toBe(0);
        expect(r.accepted[0]).toEqual(good);
    });
    it('rejects a non-object or events-less body', () => {
        for (const body of [null, undefined, 42, {}, { events: 'x' }, { events: null }]) {
            expect(validateEventBatch(body).rejected).toBeGreaterThan(0);
        }
    });
    it('rejects individual events missing required fields', () => {
        const r = validateEventBatch({
            events: [
                good,
                { ...good, event_id: undefined }, // no id
                { ...good, timestamp: 'not-a-date' },
                { event: 'no_props' },
            ],
        });
        expect(r.accepted).toHaveLength(1);
        expect(r.rejected).toBe(3);
    });
    it('scrubs PII keys and strips nested values server-side', () => {
        const r = validateEventBatch({
            events: [
                {
                    ...good,
                    properties: { phone: '987', ok: 1, nested: { x: 1 } },
                    email: 'a@b.c', // even at context level
                },
            ],
        });
        expect(r.accepted[0].properties).toEqual({ ok: 1 });
        expect(r.accepted[0].email).toBeUndefined();
    });
    it(`caps batches at ${MAX_EVENTS_PER_REQUEST}`, () => {
        const events = Array.from({ length: MAX_EVENTS_PER_REQUEST + 5 }, (_, i) => ({
            ...good,
            event_id: `evt_${i}`,
        }));
        const r = validateEventBatch({ events });
        expect(r.accepted).toHaveLength(MAX_EVENTS_PER_REQUEST);
        expect(r.rejected).toBe(5);
    });
    it('dedups duplicate event_ids within a batch (spec: unique event id)', () => {
        const r = validateEventBatch({ events: [good, good, { ...good, event_id: 'evt_2' }] });
        expect(r.accepted).toHaveLength(2);
        expect(r.rejected).toBe(1);
    });
    it('accepts {domain}:{action} names and rejects oversized ids', () => {
        const r = validateEventBatch({
            events: [
                { ...good, event: 'catalog:product_viewed' },
                { ...good, event_id: 'x'.repeat(65) },
            ],
        });
        expect(r.accepted).toHaveLength(1);
        expect(r.accepted[0].event).toBe('catalog:product_viewed');
        expect(r.rejected).toBe(1);
    });
});
//# sourceMappingURL=validate.test.js.map