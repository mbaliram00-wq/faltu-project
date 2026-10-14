import { describe, it, expect } from 'vitest';
import { THUMB_ZONE, insideThumbZone, MIN_TAP_TARGET } from './thumb-zone.js';
import { urgencyBorder, URGENCY_WARNING, URGENCY_ERROR } from './urgency.js';
describe('S1.6 — one-handed operation zone', () => {
    it('constrains interactive surface to the bottom third of the viewport', () => {
        expect(THUMB_ZONE.ratio).toBe(1 / 3);
        expect(THUMB_ZONE.edge).toBe('bottom');
    });
    it('flags tap targets inside the thumb zone and rejects header-area elements', () => {
        // viewport height 900 → zone starts at y=600
        expect(insideThumbZone(700, 900)).toBe(true);
        expect(insideThumbZone(100, 900)).toBe(false);
        expect(insideThumbZone(600, 900)).toBe(true);
    });
    it('enforces the 48dp minimum tap-target size', () => {
        expect(MIN_TAP_TARGET).toBe(48);
    });
});
describe('S1.7 — dispatch offer urgency', () => {
    it('maps minutes-remaining to amber warning at 6+ min', () => {
        expect(urgencyBorder(6)).toBe(URGENCY_WARNING);
        expect(urgencyBorder(12)).toBe(URGENCY_WARNING);
    });
    it('maps <3 min to red error urgency', () => {
        expect(urgencyBorder(2)).toBe(URGENCY_ERROR);
        expect(urgencyBorder(0)).toBe(URGENCY_ERROR);
    });
    it('leaves the safe band neutral', () => {
        expect(urgencyBorder(4)).toBe('none');
    });
    it('exposes the thresholds the plan cites', () => {
        expect(URGENCY_WARNING).toBe('amber');
        expect(URGENCY_ERROR).toBe('red');
    });
});
//# sourceMappingURL=ux.test.js.map