// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { currentBreakpoint, onBreakpointChange } from './responsive';

describe('responsive', () => {
  it('currentBreakpoint returns one of three values', () => {
    const bp = currentBreakpoint();
    expect(['mobile', 'tablet', 'desktop']).toContain(bp);
  });

  it('onBreakpointChange returns cleanup function', () => {
    const cb = vi.fn();
    const cleanup = onBreakpointChange(cb);
    expect(typeof cleanup).toBe('function');
    cleanup();
  });
});
