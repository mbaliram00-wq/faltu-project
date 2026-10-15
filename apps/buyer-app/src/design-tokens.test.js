import { describe, it, expect } from 'vitest';
import { COLOR, SPACING, RADIUS, TYPE, DURATION, ELEVATION } from './design-tokens.js';
describe('design tokens', () => {
    it('brand color is fresh-green (not the AI-default purple)', () => {
        expect(COLOR.brand).toBe('#059669');
        expect(COLOR.brand.startsWith('#')).toBe(true);
    });
    it('spacing scale increments consistently', () => {
        expect(SPACING.xs).toBeLessThan(SPACING.sm);
        expect(SPACING.sm).toBeLessThan(SPACING.md);
        expect(SPACING.md).toBeLessThan(SPACING.base);
        expect(SPACING.base).toBe(16);
    });
    it('radius scale offers flat (sm) and pill (pill) but not blanket-2xl', () => {
        expect(RADIUS.md).toBeLessThan(20);
        expect(RADIUS.pill).toBe(999);
    });
    it('type scale covers body, h1-h3, and display', () => {
        expect(TYPE.size.xs).toBe(12);
        expect(TYPE.size.base).toBe(16);
        expect(TYPE.size.display).toBeGreaterThan(TYPE.size.xxl);
    });
    it('duration scale covers fast/base/slow', () => {
        expect(DURATION.fast).toBeLessThan(DURATION.base);
        expect(DURATION.base).toBeLessThan(DURATION.slow);
    });
    it('elevation has explicit "none" so consumers can opt out of shadows', () => {
        expect(ELEVATION.none).toBe('none');
        expect(ELEVATION.sm).toContain('rgba');
    });
    it('uses display + body font families (not single font)', () => {
        expect(TYPE.fontFamily.display).toContain('Rubik');
        expect(TYPE.fontFamily.body).toContain('Nunito');
    });
});
//# sourceMappingURL=design-tokens.test.js.map