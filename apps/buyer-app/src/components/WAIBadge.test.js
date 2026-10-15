import { describe, it, expect } from 'vitest';
import { WAIBadge } from './WAIBadge.js';
describe('A.4 — WAIBadge component', () => {
    it('renders with default aria-label', () => {
        const result = WAIBadge();
        expect(result).toBeDefined();
        expect(result.tag).toBe('div');
    });
    it('renders with custom aria-label', () => {
        const result = WAIBadge({ 'aria-label': 'Custom AI label' });
        expect(result['aria-label']).toBe('Custom AI label');
    });
    it('accepts custom className', () => {
        const result = WAIBadge({ className: 'custom-badge' });
        expect(result.className).toBe('custom-badge');
    });
});
//# sourceMappingURL=WAIBadge.test.js.map