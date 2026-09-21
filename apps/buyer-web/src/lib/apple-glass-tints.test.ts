import { describe, expect, it } from 'vitest';
import {
  APPLE_APPEARANCES,
  APPLE_GRAYS,
  APPLE_ON_GLASS,
  APPLE_TINTS,
  resolveAppleColor,
} from './apple-glass-tints';

describe('apple liquid glass tints', () => {
  it('exports the 12 system tints', () => {
    expect(Object.keys(APPLE_TINTS)).toHaveLength(12);
  });

  it('exports gray 1 through gray 6', () => {
    expect(Object.keys(APPLE_GRAYS)).toHaveLength(6);
  });

  it('keeps every adaptive color available in all appearances', () => {
    const appearances = ['light', 'dark', 'hcLight', 'hcDark'];

    for (const color of Object.values({ ...APPLE_TINTS, ...APPLE_GRAYS, ...APPLE_ON_GLASS })) {
      expect(Object.keys(color).sort()).toEqual(appearances.sort());
    }
  });

  it('resolves system blue for light and dark appearances', () => {
    expect(resolveAppleColor(APPLE_TINTS.blue, 'light')).toBe('#007AFF');
    expect(resolveAppleColor(APPLE_TINTS.blue, 'dark')).toBe('#0A84FF');
  });

  it('exports the on-glass UI color set', () => {
    expect(Object.keys(APPLE_ON_GLASS)).toHaveLength(10);
    expect(APPLE_APPEARANCES).toEqual(['light', 'dark', 'hcLight', 'hcDark']);
  });
});
