import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');

describe('restaurant partner console design system', () => {
  it('uses shared Faltu accent tokens instead of a competitor palette', () => {
    expect(css).toContain('--color-primary: var(--color-accent)');
    expect(css).toContain('--color-on-primary: var(--color-text-on-accent-primary)');
    expect(css).not.toContain('#e8541f');
  });

  it('keeps a wide desktop work area with a persistent section rail', () => {
    expect(css).toContain('width: min(calc(100% - 2rem), 94rem)');
    expect(css).toContain('grid-template-columns: minmax(12rem, 14rem) minmax(0, 1fr)');
    expect(css).toContain('.side-nav {');
    expect(css).toContain('position: sticky;');
  });

  it('switches the section rail to horizontal scrolling on small screens', () => {
    expect(css).toContain('@media (max-width: 48rem)');
    expect(css).toContain('overflow-x: auto;');
    expect(css).toContain('min-height: 44px;');
  });

  it('preserves reduced-motion and visible-focus accessibility rules', () => {
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
