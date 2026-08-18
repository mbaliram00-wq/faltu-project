import { describe, it, expect } from 'vitest';
import { sponsoredRanking } from './index.js';

describe('C.3 — sponsored listing ranking V1 (Zepto-Atom-style)', () => {
  const campaigns = [
    { productId: 'c1', name: 'Amul Butter', bidCpcPaisa: 12_00, relevance: 0.9, status: 'active' as const },
    { productId: 'c2', name: 'Bread', bidCpcPaisa: 4_00, relevance: 0.2, status: 'active' as const },
    { productId: 'c3', name: 'Amul Cheese', bidCpcPaisa: 20_00, relevance: 0.7, status: 'paused' as const },
  ];

  it('ranks active campaigns by bid × relevance, paused excluded', () => {
    const ranked = sponsoredRanking(campaigns);
    expect(ranked.map((c) => c.productId)).toEqual(['c1', 'c2']);
  });

  it('relevance caps bid dominance (0.2 relevance cannot outrank 0.9)', () => {
    const ranked = sponsoredRanking([
      { productId: 'low', name: 'x', bidCpcPaisa: 22_00, relevance: 0.1, status: 'active' as const },
      { productId: 'hi', name: 'y', bidCpcPaisa: 2_00, relevance: 0.95, status: 'active' as const },
    ]);
    expect(ranked[0]!.productId).toBe('hi');
  });

  it('emits sponsorship score for interleaving', () => {
    const [top] = sponsoredRanking(campaigns);
    expect(top!.score).toBeGreaterThan(0);
    expect(top!.score).toBeLessThanOrEqual(1);
  });
});