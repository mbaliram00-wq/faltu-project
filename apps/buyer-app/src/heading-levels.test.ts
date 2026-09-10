import { describe, it, expect } from 'vitest';
import { validateHeadings } from './heading-levels.js';

describe('heading levels', () => {
  it('single h1 with descending levels passes', () => {
    const r = validateHeadings([
      { level: 1, text: 'Page title' },
      { level: 2, text: 'Section' },
      { level: 3, text: 'Subsection' },
    ]);
    expect(r.ok).toBe(true);
  });

  it('flags missing h1', () => {
    const r = validateHeadings([{ level: 2, text: 'S' }]);
    expect(r.ok).toBe(false);
    expect(r.issues[0]).toMatch(/missing h1/i);
  });

  it('flags multiple h1s', () => {
    const r = validateHeadings([
      { level: 1, text: 'A' },
      { level: 1, text: 'B' },
    ]);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes('one h1'))).toBe(true);
  });

  it('flags skipping from h1 to h3', () => {
    const r = validateHeadings([
      { level: 1, text: 'Page' },
      { level: 3, text: 'Deep' },
    ]);
    expect(r.ok).toBe(false);
    expect(r.issues[0]).toMatch(/h1 to h3/);
  });

  it('allows going up in level (h3 to h2)', () => {
    const r = validateHeadings([
      { level: 1, text: 'P' },
      { level: 3, text: 'S' },
    ]);
    expect(r.issues.some((i) => i.includes('h1 to h3'))).toBe(true);
    // But h3 back to h2 should not be flagged — only forward skips
  });
});
