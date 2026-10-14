import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { reducedMotionQuery, prefersReducedMotion, darkModeDefault, paisa, paisaShort } from './ui.js';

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

describe('reduced motion', () => {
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

describe('dark mode default', () => {
  it('defaults to dark on first launch', () => {
    expect(darkModeDefault({ load: () => null })).toBe('dark');
  });

  it('respects a stored user override', () => {
    expect(darkModeDefault({ load: () => 'light' })).toBe('light');
  });
});

describe('paisa', () => {
  it('formats whole rupees without decimals', () => {
    expect(paisa(10000)).toBe('₹100');
  });

  it('formats paise with decimals', () => {
    expect(paisa(1050)).toBe('₹10.50');
  });

  it('formats zero', () => {
    expect(paisa(0)).toBe('₹0');
  });

  it('formats single paise', () => {
    expect(paisa(1)).toBe('₹0.01');
  });

  it('groups large amounts Indian-style', () => {
    expect(paisa(1505500)).toBe('₹15,055');
    expect(paisa(123456789)).toBe('₹12,34,567.89');
    expect(paisa(10000000)).toBe('₹1,00,000');
  });
});

describe('paisaShort', () => {
  it('formats whole rupees', () => {
    expect(paisaShort(10000)).toBe('₹100');
  });

  it('rounds paise', () => {
    expect(paisaShort(1050)).toBe('₹11');
  });

  it('formats zero', () => {
    expect(paisaShort(0)).toBe('₹0');
  });

  it('groups large amounts Indian-style', () => {
    expect(paisaShort(1505500)).toBe('₹15,055');
    expect(paisaShort(10000000)).toBe('₹1,00,000');
  });
});
