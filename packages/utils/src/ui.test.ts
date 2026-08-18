import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { settlementTimeline } from './ui.js';
import {
  reducedMotionQuery,
  prefersReducedMotion,
  darkModeDefault,
  buttonLoadingState,
  skeletonPill,
  tooltipPosition,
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

describe('S1.14 — button loading variant (spinner + no touch)', () => {
  it('loading disables touch and marks the button busy', () => {
    const s = buttonLoadingState(true, false);
    expect(s.disabled).toBe(true);
    expect(s.ariaBusy).toBe(true);
    expect(s.className).toBe('is-loading');
  });

  it('an already-disabled button stays disabled while not loading', () => {
    const s = buttonLoadingState(false, true);
    expect(s.disabled).toBe(true);
    expect(s.ariaBusy).toBe(false);
    expect(s.className).toBe('');
  });

  it('idle button stays touchable', () => {
    expect(buttonLoadingState(false, false).disabled).toBe(false);
  });
});

describe('S1.15 — skeleton pill (status-badge shimmer)', () => {
  it('pill class with shimmer by default', () => {
    expect(skeletonPill(false)).toBe('skeleton-pill');
  });

  it('static (no shimmer) under reduced motion', () => {
    expect(skeletonPill(true)).toBe('skeleton-pill skeleton-pill--static');
  });
});

describe('S1.5 — proximity hover: tooltip preview position', () => {
  const anchor = { left: 100, top: 200, width: 80, height: 40 };
  const size = { width: 120, height: 30 };
  const viewport = { width: 800, height: 600 };

  it('renders above the anchor, horizontally centered', () => {
    const p = tooltipPosition(anchor, size, viewport);
    expect(p).toEqual({ top: 200 - 30 - 8, left: 100 + 40 - 60 });
  });

  it('flips below when there is no room above', () => {
    const p = tooltipPosition({ ...anchor, top: 10 }, size, viewport);
    expect(p.top).toBe(10 + 40 + 8);
  });

  it('clamps left when the anchor hugs the right edge', () => {
    const p = tooltipPosition({ ...anchor, left: 750 }, size, viewport);
    expect(p.left).toBe(800 - 120);
  });

  it('never goes negative when the anchor hugs the left edge', () => {
    const p = tooltipPosition({ ...anchor, left: 0 }, size, viewport);
    expect(p.left).toBe(0);
  });

  it('keeps the tooltip on screen in a tiny viewport', () => {
    const p = tooltipPosition(anchor, size, { width: 100, height: 100 });
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.top).toBeGreaterThanOrEqual(0);
  });
});
