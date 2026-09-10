import { describe, it, expect } from 'vitest';
import { tapTarget, validateTapTarget, ICON_BUTTON_TARGET, PRIMARY_CTA_TARGET, MIN_TAP_PT } from './touch-target.js';

describe('touch target', () => {
  it('default minimum is 44pt (Apple HIG / WCAG 2.5.5)', () => {
    expect(MIN_TAP_PT).toBe(44);
  });

  it('icon button target meets the minimum', () => {
    const r = validateTapTarget(ICON_BUTTON_TARGET);
    expect(r.ok).toBe(true);
  });

  it('primary CTA target meets the minimum', () => {
    const r = validateTapTarget(PRIMARY_CTA_TARGET);
    expect(r.ok).toBe(true);
  });

  it('flags under-sized targets with a specific issue', () => {
    const t = tapTarget(32, 32);
    const r = validateTapTarget(t);
    expect(r.ok).toBe(false);
    expect(r.issues.length).toBe(2);
    expect(r.issues[0]).toMatch(/width 32pt/);
  });

  it('rejects negative gap', () => {
    const t = tapTarget(48, 48, -1);
    const r = validateTapTarget(t);
    expect(r.ok).toBe(false);
  });

  it('custom minimum override works', () => {
    const t = tapTarget(40, 40);
    expect(validateTapTarget(t, 40).ok).toBe(true);
    expect(validateTapTarget(t, 44).ok).toBe(false);
  });
});
