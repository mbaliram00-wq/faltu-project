import { describe, it, expect } from 'vitest';
import { focusRing, focusRingColor } from './focus-ring.js';

describe('focus ring', () => {
  it('returns a visible 2px outline by default (WCAG 2.4.7)', () => {
    const r = focusRing();
    expect(r.style.outline).toMatch(/^2px solid /);
    expect(r.style.outlineOffset).toBe('2px');
  });

  it('width override is respected', () => {
    const r = focusRing({ widthPx: 3 });
    expect(r.style.outline.startsWith('3px')).toBe(true);
  });

  it('offset override is respected', () => {
    const r = focusRing({ offsetPx: 4 });
    expect(r.style.outlineOffset).toBe('4px');
  });

  it('colour override is respected', () => {
    const r = focusRing({ color: '#FF0000' });
    expect(r.style.outline).toContain('#FF0000');
  });

  it('focusRingColor returns the brand focus colour', () => {
    expect(focusRingColor()).toBe('#0EA5E9');
  });

  it('inherits border-radius so the ring follows the element shape', () => {
    const r = focusRing();
    expect(r.style.borderRadius).toBe('inherit');
  });

  it('default outline width meets WCAG 2.4.7 minimum (>=2px)', () => {
    const r = focusRing();
    const px = parseInt(r.style.outline.split('px')[0]!, 10);
    expect(px).toBeGreaterThanOrEqual(2);
  });

  it('returns all three required style keys (outline, outlineOffset, borderRadius)', () => {
    const r = focusRing();
    expect(r.style).toHaveProperty('outline');
    expect(r.style).toHaveProperty('outlineOffset');
    expect(r.style).toHaveProperty('borderRadius');
  });
});
