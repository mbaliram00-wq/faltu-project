import { describe, it, expect } from 'vitest';
import { contrastRatio, passesAA } from './contrast.js';

describe('contrast', () => {
  it('black on white is the maximum (21:1)', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
  });

  it('white on white is 1:1 (no contrast)', () => {
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 1);
  });

  it('fresh-green brand on white surface passes AA for large text (3:1) but not normal text', () => {
    const r = contrastRatio('#059669', '#FFFFFF');
    expect(r).toBeGreaterThan(3);
    expect(r).toBeLessThan(4.5);
    expect(passesAA('#059669', '#FFFFFF', true)).toBe(true);
    expect(passesAA('#059669', '#FFFFFF', false)).toBe(false);
  });

  it('muted text on muted surface fails AA', () => {
    expect(passesAA('#9CA3AF', '#F9FAFB')).toBe(false);
  });

  it('large-text threshold (3:1) is lower than normal (4.5:1)', () => {
    const fg = '#777777';
    const bg = '#FFFFFF';
    expect(passesAA(fg, bg, true)).toBe(true);
    expect(passesAA(fg, bg, false)).toBe(false);
  });

  it('ratio is symmetric (order does not matter)', () => {
    const a = contrastRatio('#059669', '#FFFFFF');
    const b = contrastRatio('#FFFFFF', '#059669');
    expect(a).toBeCloseTo(b, 5);
  });

  it('rejects invalid hex', () => {
    expect(() => contrastRatio('not-a-color', '#FFFFFF')).toThrow();
  });
});
