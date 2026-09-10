import { describe, it, expect } from 'vitest';
import { pageMeta } from './page-meta.js';
import { SCREENS } from './screens.js';

describe('page meta', () => {
  it('returns a title and description for every screen', () => {
    for (const id of SCREENS) {
      const m = pageMeta(id);
      expect(m.title.length).toBeGreaterThan(0);
      expect(m.description.length).toBeGreaterThan(0);
    }
  });

  it('every page title is under 60 chars (SEO title limit)', () => {
    for (const id of SCREENS) {
      expect(pageMeta(id).title.length).toBeLessThanOrEqual(60);
    }
  });

  it('every page description is under 160 chars (SEO meta limit)', () => {
    for (const id of SCREENS) {
      expect(pageMeta(id).description.length).toBeLessThanOrEqual(160);
    }
  });

  it('titles follow the "Name — Faltu" pattern for consistency', () => {
    expect(pageMeta('Home').title).toMatch(/Faltu/);
    expect(pageMeta('Cart').title).toMatch(/— Faltu$/);
  });

  it('all screen ids have an entry (no fallback)', () => {
    for (const id of SCREENS) {
      expect(pageMeta(id).screenId).toBe(id);
    }
  });
});
