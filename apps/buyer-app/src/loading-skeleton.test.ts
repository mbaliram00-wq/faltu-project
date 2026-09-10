import { describe, it, expect } from 'vitest';
import { loadingSkeleton } from './loading-skeleton.js';
import { SCREENS } from './screens.js';

describe('loading skeleton', () => {
  it('returns a non-empty block list for every screen id', () => {
    for (const id of SCREENS) {
      const s = loadingSkeleton(id);
      expect(s.blocks.length).toBeGreaterThan(0);
      expect(s.statusText).toMatch(/^Loading /);
    }
  });

  it('statusText ends with the screen name (a11y label)', () => {
    expect(loadingSkeleton('Cart').statusText).toBe('Loading Cart');
    expect(loadingSkeleton('OrderTracking').statusText).toBe('Loading OrderTracking');
  });

  it('every block has sane width ratio and positive height', () => {
    for (const id of SCREENS) {
      for (const b of loadingSkeleton(id).blocks) {
        expect(b.widthRatio).toBeGreaterThanOrEqual(0);
        expect(b.widthRatio).toBeLessThanOrEqual(1);
        expect(b.heightPx).toBeGreaterThan(0);
      }
    }
  });

  it('Orders has more blocks (richer screen) than Help', () => {
    expect(loadingSkeleton('Orders').blocks.length).toBeGreaterThan(loadingSkeleton('Help').blocks.length);
  });
});
