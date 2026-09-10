import { describe, it, expect } from 'vitest';
import { tokenForSeverity, textOnSurface, PALETTE_AA_PAIRS, isAAPair } from './semantic-colors.js';
import { contrastRatio } from './contrast.js';

describe('semantic colors', () => {
  it('maps severity to a (fg, bg, border) pair', () => {
    const err = tokenForSeverity('error');
    expect(err.fg).toBeTruthy();
    expect(err.bg).toBeTruthy();
    expect(err.border).toBeTruthy();
  });

  it('returns distinct pairs for distinct severities', () => {
    const s = tokenForSeverity('success');
    const e = tokenForSeverity('error');
    expect(s.fg).not.toBe(e.fg);
  });

  it('textOnSurface returns dark on light surfaces and brand-pressed on brandSubtle', () => {
    expect(textOnSurface('surface')).toBe('#111827');
    expect(textOnSurface('brandSubtle')).toBe('#047857');
  });

  it('every PALETTE_AA_PAIRS entry passes AA (the design-system guarantee)', () => {
    for (const p of PALETTE_AA_PAIRS) {
      const r = contrastRatio(p.fg, p.bg);
      const threshold = p.largeOnly ? 3 : 4.5;
      expect(r).toBeGreaterThanOrEqual(threshold);
    }
  });

  it('the brand-on-surface pair is marked largeOnly (caught a real WCAG gap)', () => {
    const brandOnSurface = PALETTE_AA_PAIRS.find(
      (p) => p.fg === '#059669' && p.bg === '#FFFFFF',
    );
    expect(brandOnSurface).toBeDefined();
    expect(brandOnSurface!.largeOnly).toBe(true);
  });

  it('isAAPair returns true for known-good and false for known-bad', () => {
    expect(isAAPair('#111827', '#FFFFFF')).toBe(true);
    expect(isAAPair('#9CA3AF', '#F9FAFB')).toBe(false);
  });

  it('info severity returns a distinct pair (no collision with success/warning/error)', () => {
    const info = tokenForSeverity('info');
    expect(info.fg).toBeTruthy();
    expect(info.bg).toBeTruthy();
    const others = ['success', 'warning', 'error'].map((s) => tokenForSeverity(s as 'success' | 'warning' | 'error'));
    for (const o of others) {
      expect(info.fg).not.toBe(o.fg);
    }
  });

  it('all 4 severities have distinct (fg, bg) combinations', () => {
    const pairs = (['success', 'info', 'warning', 'error'] as const).map((s) => {
      const p = tokenForSeverity(s);
      return `${p.fg}|${p.bg}`;
    });
    expect(new Set(pairs).size).toBe(4);
  });

  it('PALETTE_AA_PAIRS contains at least 10 entries (drift guard)', () => {
    expect(PALETTE_AA_PAIRS.length).toBeGreaterThanOrEqual(10);
  });
});
