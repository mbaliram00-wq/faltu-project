/**
 * adaptive layout tests — verifies screen size detection and grid columns.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('react-native', () => ({
  Dimensions: {
    get: () => ({ width: 800, height: 600, scale: 1, fontScale: 1 }),
  },
}));

describe('adaptive layout', () => {
  it('getScreenSize returns tablet for 800px', async () => {
    const { getScreenSize } = await import('./adaptive');
    expect(getScreenSize()).toBe('tablet');
  });

  it('productGridColumns returns 3 for tablet', async () => {
    const { productGridColumns } = await import('./adaptive');
    expect(productGridColumns()).toBe(3);
  });

  it('maxContentWidth returns min(width, 960)', async () => {
    const { maxContentWidth } = await import('./adaptive');
    expect(maxContentWidth()).toBe(800);
  });
});
