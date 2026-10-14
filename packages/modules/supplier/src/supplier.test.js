import { describe, it, expect } from 'vitest';
import { replenishmentStatusAfter, REPLENISHMENT_STATUSES } from './service.js';
describe('replenishment status', () => {
    it('carries only the three lifecycle states', () => {
        expect([...REPLENISHMENT_STATUSES]).toEqual(['OPEN', 'RECEIVED', 'CANCELLED']);
    });
    it('a partial receipt leaves the request OPEN', () => {
        expect(replenishmentStatusAfter(10, 4)).toBe('OPEN');
    });
    it('an exact receipt closes the request', () => {
        expect(replenishmentStatusAfter(10, 10)).toBe('RECEIVED');
    });
});
//# sourceMappingURL=supplier.test.js.map