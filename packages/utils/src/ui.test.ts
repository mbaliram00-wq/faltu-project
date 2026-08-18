import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { settlementTimeline } from './ui.js';
import {
  reducedMotionQuery,
  prefersReducedMotion,
  darkModeDefault,
} from './ui.js';

const media: { matches: boolean; listeners: (() => void)[] } = { matches: false, listeners: [] };

beforeEach(() => {
  media.matches = false;
  media.listeners = [];
  vi.stubGlobal('window', {
    matchMedia: (q: string) => ({
      matches: media.matches,
      media: q,
      addEventListener: (_type: string, fn: () => void) => media.listeners.push(fn),
      removeEventListener: () => undefined,
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reduced motion (S1.13)', () => {
  it('builds a prefers-reduced-motion media query', () => {
    expect(reducedMotionQuery()).toBe('(prefers-reduced-motion: reduce)');
  });

  it('reads the current preference', () => {
    expect(prefersReducedMotion()).toBe(false);
    media.matches = true;
    expect(prefersReducedMotion()).toBe(true);
  });

  it('fails safe when matchMedia is unavailable', () => {
    vi.unstubAllGlobals();
    expect(prefersReducedMotion()).toBe(false);
  });
});

describe('S1.10 — dark mode default for ops apps', () => {
  it('defaults to dark on first launch with no stored preference', () => {
    expect(darkModeDefault({ load: () => null })).toBe('dark');
  });

  it('respects a stored user override', () => {
    expect(darkModeDefault({ load: () => 'light' })).toBe('light');
  });
});
describe('S2.20 — settlement timeline (pending → processing → settled)', () => {
  it('shows pending as current with nothing done', () => {
    const steps = settlementTimeline('PENDING');
    expect(steps.map((s) => s.key)).toEqual(['pending', 'processing', 'settled']);
    expect(steps.map((s) => s.done)).toEqual([false, false, false]);
    expect(steps.find((s) => s.current)?.key).toBe('pending');
  });

  it('processing marks pending done', () => {
    const steps = settlementTimeline('PROCESSING');
    expect(steps.map((s) => s.done)).toEqual([true, false, false]);
    expect(steps.find((s) => s.current)?.key).toBe('processing');
  });

  it('settled is the active final step with everything before done', () => {
    const steps = settlementTimeline('SUCCESS');
    expect(steps.map((s) => s.done)).toEqual([true, true, false]);
    expect(steps.find((s) => s.current)?.key).toBe('settled');
  });

  it('unknown status renders an empty progress state', () => {
    const steps = settlementTimeline('FAILED');
    expect(steps.every((s) => !s.done && !s.current)).toBe(true);
  });
});
