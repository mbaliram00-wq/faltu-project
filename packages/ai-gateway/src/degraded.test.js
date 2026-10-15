import { describe, it, expect } from 'vitest';
import { DEGRADED_OUTPUTS } from './degraded.js';
describe('degraded outputs', () => {
    it('exposes a fallback string for every feature', () => {
        expect(DEGRADED_OUTPUTS['fraud-advisory']).toContain('confidence:');
        expect(DEGRADED_OUTPUTS['subst-rerank']).toBe('[]');
        expect(DEGRADED_OUTPUTS['reply-suggestions']).toBe('[]');
        expect(DEGRADED_OUTPUTS['search']).toBeTruthy();
    });
});
//# sourceMappingURL=degraded.test.js.map