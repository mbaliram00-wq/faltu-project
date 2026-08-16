import { describe, it, expect } from 'vitest';
import {
  reciprocalRankFusion,
  fusedByQueryType,
  classifyQueryType,
  hybridSearch,
  type RankedItem,
} from './index.js';

describe('reciprocalRankFusion', () => {
  it('scores docs by 1/(k+rank)', () => {
    const fused = reciprocalRankFusion(
      [{ id: 'a', rank: 1 }],
      [],
      { k: 60, weights: { navigational: { lexical: 1, semantic: 0 }, exploratory: { lexical: 1, semantic: 0 } } },
    );
    expect(fused[0]!.score).toBeCloseTo(1 / 61, 10);
    expect(fused[0]!.id).toBe('a');
  });

  it('doc in both engines beats doc in one', () => {
    const fused = reciprocalRankFusion(
      [{ id: 'both', rank: 1 }, { id: 'lex-only', rank: 2 }],
      [{ id: 'both', rank: 1 }],
      { k: 60, weights: { navigational: { lexical: 0.5, semantic: 0.5 }, exploratory: { lexical: 0.5, semantic: 0.5 } } },
    );
    expect(fused[0]!.id).toBe('both');
    expect(fused[0]!.score).toBeGreaterThan(fused[1]!.score);
  });

  it('ranks are re-assigned 1-based', () => {
    const fused = reciprocalRankFusion(
      [{ id: 'x', rank: 3 }, { id: 'y', rank: 1 }],
      [],
      { k: 60, weights: { navigational: { lexical: 1, semantic: 0 }, exploratory: { lexical: 1, semantic: 0 } } },
    );
    expect(fused[0]!.rank).toBe(1);
    expect(fused[0]!.id).toBe('y');
    expect(fused[1]!.rank).toBe(2);
  });
});

describe('fusedByQueryType', () => {
  const lex = [{ id: 'lex-winner', rank: 1 }, { id: 'shared', rank: 2 }];
  const sem = [{ id: 'sem-winner', rank: 1 }, { id: 'shared', rank: 1 }];

  it('navigational ranks lexical winner above semantic winner', () => {
    const fused = fusedByQueryType(lex, sem, 'navigational');
    expect(fused.findIndex((r) => r.id === 'lex-winner')).toBeLessThan(
      fused.findIndex((r) => r.id === 'sem-winner'),
    );
  });

  it('exploratory ranks semantic winner above lexical winner', () => {
    const fused = fusedByQueryType(lex, sem, 'exploratory');
    expect(fused.findIndex((r) => r.id === 'sem-winner')).toBeLessThan(
      fused.findIndex((r) => r.id === 'lex-winner'),
    );
  });
});

describe('classifyQueryType', () => {
  it('brand/product lookups → navigational', () => {
    expect(classifyQueryType('nike shoes')).toBe('navigational');
    expect(classifyQueryType('amul')).toBe('navigational');
  });

  it('natural language → exploratory', () => {
    expect(classifyQueryType('pizza near me under 200')).toBe('exploratory');
    expect(classifyQueryType('healthy dinner options tonight')).toBe('exploratory');
  });

  it('empty → navigational default', () => {
    expect(classifyQueryType('')).toBe('navigational');
  });
});

describe('hybridSearch', () => {
  it('runs both retrievers in parallel and fuses', async () => {
    const retrievers = {
      lexical: async (_q: string, o: { limit: number }) => {
        expect(o.limit).toBe(50);
        return [{ id: 'a', rank: 1 }, { id: 'b', rank: 2 }] as RankedItem[];
      },
      semantic: async (_q: string) => [{ id: 'a', rank: 1 }] as RankedItem[],
    };
    const out = await hybridSearch(retrievers, 'milk');
    expect(out[0]!.id).toBe('a');
    expect(out[0]!.lexicalScore).toBeGreaterThan(0);
    expect(out[0]!.semanticScore).toBeGreaterThan(0);
  });
});
