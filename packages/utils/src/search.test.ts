import { describe, it, expect } from 'vitest';
import { rrfFusion, detectQueryType, fusionWeights, combineFusion } from './search.js';

describe('A.2 — RRF fusion', () => {
  it('fuses two ranked lists with k=60', () => {
    const fused = rrfFusion([['a', 'b', 'c'], ['b', 'a', 'd']]);
    expect(fused[0]!.id).toBe('a');
    expect(fused[1]!.id).toBe('b');
    expect(fused[0]!.score).toBeCloseTo(1 / 61 + 1 / 62, 10);
  });

  it('a doc absent from a list contributes nothing', () => {
    const fused = rrfFusion([['a'], ['b']]);
    expect(fused[0]!.score).toBeCloseTo(1 / 61, 10);
  });

  it('supports custom k', () => {
    const fused = rrfFusion([['a', 'b']], 60);
    expect(fused[0]!.id).toBe('a');
  });
});

describe('A.2 — query type detection and weights', () => {
  it('detects navigational queries (brand + location)', () => {
    expect(detectQueryType('dominos sector 29', ['dominos', 'amul'], ['sector', 'nagar', 'market'])).toBe('navigational');
  });

  it('detects exploratory queries (intent words, no brand)', () => {
    expect(detectQueryType('quick dinner ideas', ['dominos'], ['sector'])).toBe('exploratory');
  });

  it('detects exact product queries', () => {
    expect(detectQueryType('amul butter 500g', ['dominos'], ['sector'], ['Amul Butter 500g'])).toBe('exact');
  });

  it('weights per query type', () => {
    expect(fusionWeights('navigational')).toEqual({ bm25: 0.7, vector: 0.3 });
    expect(fusionWeights('exploratory')).toEqual({ bm25: 0.4, vector: 0.6 });
    expect(fusionWeights('exact')).toEqual({ bm25: 0.85, vector: 0.15 });
  });

  it('combines weighted scores', () => {
    expect(combineFusion(100, 50, fusionWeights('navigational'))).toBeCloseTo(85, 10);
  });
});
