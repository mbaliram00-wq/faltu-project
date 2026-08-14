import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { reducedMotionQuery, prefersReducedMotion, setButtonLoading, skeletonPill, darkModeDefault, resolveTheme } from './ui.js';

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

  it('is a stable subscription surface — listeners re-query on change', () => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let state: boolean | null = null;
    const listener = () => {
      state = prefersReducedMotion();
    };
    mq.addEventListener('change', listener);
    media.matches = true;
    media.listeners.forEach((fn) => fn());
    expect(state).toBe(true);
  });

  it('fails safe when matchMedia is unavailable', () => {
    vi.unstubAllGlobals();
    expect(prefersReducedMotion()).toBe(false);
  });
});

describe('button loading (S1.14)', () => {
  function makeButton() {
    // Duck-typed stub — repo runs vitest in node env (no DOM).
    const kids: { tagName: string; remove: () => void }[] = [];
    const attrs = new Map<string, string>();
    return {
      textContent: 'Place order',
      disabled: false,
      querySelector: (sel: string) => kids.find((c) => c.tagName === sel.slice(1)) ?? null,
      querySelectorAll: (sel: string) => kids.filter((c) => c.tagName === sel.slice(1)),
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      insertAdjacentHTML: (_pos: string, html: string) => {
        if (html.includes('w-spinner')) {
          kids.push({
            tagName: 'w-spinner',
            remove: () => {
              const i = kids.findIndex((c) => c.tagName === 'w-spinner');
              if (i >= 0) kids.splice(i, 1);
            },
          });
        }
      },
    } as unknown as HTMLButtonElement;
  }

  it('disables the button and swaps in a spinner', () => {
    const btn = makeButton();
    setButtonLoading(btn, true);
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.querySelector('.w-spinner')).not.toBeNull();
    expect(btn.textContent).toContain('Place order');
  });

  it('restores the original label and re-enables', () => {
    const btn = makeButton();
    setButtonLoading(btn, true);
    setButtonLoading(btn, false);
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-busy')).toBe('false');
    expect(btn.querySelector('.w-spinner')).toBeNull();
    expect(btn.textContent).toBe('Place order');
  });

  it('is idempotent when called twice loading', () => {
    const btn = makeButton();
    setButtonLoading(btn, true);
    setButtonLoading(btn, true);
    expect(btn.querySelectorAll('.w-spinner').length).toBe(1);
    expect(btn.textContent).toBe('Place order');
  });
});

describe('skeleton pill (S1.15)', () => {
  it('renders a pill-shaped shimmer placeholder', () => {
    const html = skeletonPill('order status');
    expect(html).toContain('w-skeleton');
    expect(html).toContain('w-skeleton-pill');
    expect(html).toContain('order status');
  });

  it('accepts a custom width', () => {
    const html = skeletonPill('', 96);
    expect(html).toContain('width:96px');
  });
});

describe('S1.10 — dark mode default for ops apps', () => {
  it('defaults to dark on first launch with no stored preference', () => {
    expect(darkModeDefault({ load: () => null })).toBe('dark');
  });

  it('respects a stored user override', () => {
    expect(darkModeDefault({ load: () => 'light' })).toBe('light');
  });

  it('resolveTheme persists a chosen theme and maps it to a class', () => {
    const saves: string[] = [];
    const theme = resolveTheme('light', { save: (t) => saves.push(t) });
    expect(theme).toBe('light');
    expect(saves).toEqual(['light']);
  });
});
