import { describe, expect, it } from 'vitest';
import type { StoreProduct } from '@faltu/api-client';
import {
  bestMatch,
  rankCandidates,
  shapeCandidate,
  shapeCandidates,
  substitutionImpact,
  type RawCandidate,
} from './substitution';

const ORIG = 'orig-1111';
const ALT_CHEAP = 'alt-cheap';
const ALT_PRICEY = 'alt-pricey';
const ALT_OUT = 'alt-out';
const ALT_BUDGET = 'alt-budget';
const ALT_SAME = 'alt-same';

const products = new Map<string, StoreProduct>([
  [ALT_CHEAP, { id: ALT_CHEAP, storeId: 's', name: 'Pillsbury Atta 5kg', pricePaisa: 26800, category: 'Dairy' }],
  [ALT_PRICEY, { id: ALT_PRICEY, storeId: 's', name: 'Premium Atta 5kg', pricePaisa: 32000, category: 'Dairy' }],
  [ALT_OUT, { id: ALT_OUT, storeId: 's', name: 'Sold Out Atta', pricePaisa: 25000, category: 'Dairy' }],
  [ALT_BUDGET, { id: ALT_BUDGET, storeId: 's', name: 'Value Atta 5kg', pricePaisa: 20000, category: 'Dairy' }],
  [ALT_SAME, { id: ALT_SAME, storeId: 's', name: 'Same Price Atta', pricePaisa: 25000, category: 'Dairy' }],
]);

const stock = (map: Record<string, number>) => (id: string) => map[id] ?? 0;
const ctx = { originalProductId: ORIG, originalPricePaisa: 25000, originalCategory: 'Dairy' };

const raw = (productId: string, score: number, pricePaisa = 25000): RawCandidate => ({
  productId,
  pricePaisa,
  category: 'Dairy',
  score,
});

describe('shapeCandidate', () => {
  it('resolves the display name from the catalogue and computes the delta', () => {
    const c = shapeCandidate(raw(ALT_PRICEY, 0.9, 32000), ctx, products, stock({ [ALT_PRICEY]: 4 }));
    expect(c.name).toBe('Premium Atta 5kg');
    expect(c.priceDeltaPaisa).toBe(7000);
    expect(c.inStock).toBe(true);
    expect(c.sameCategory).toBe(true);
  });

  it('falls back to a short id when the product is not in the catalogue', () => {
    const c = shapeCandidate(raw('unknown-product-id', 0.5), ctx, products, stock({}));
    expect(c.name).toContain('unknown-');
    expect(c.inStock).toBe(false);
  });
});

describe('rankCandidates', () => {
  it('puts in-stock candidates ahead of out-of-stock ones', () => {
    const out = rankCandidates([
      shapeCandidate(raw(ALT_OUT, 0.99), ctx, products, stock({})),
      shapeCandidate(raw(ALT_CHEAP, 0.4), ctx, products, stock({ [ALT_CHEAP]: 9 })),
    ]);
    expect(out[0]?.productId).toBe(ALT_CHEAP);
  });

  it('breaks ties on score, then on the smallest price change', () => {
    const out = rankCandidates([
      shapeCandidate(raw(ALT_PRICEY, 0.8), ctx, products, stock({ [ALT_PRICEY]: 5 })),
      shapeCandidate(raw(ALT_CHEAP, 0.8), ctx, products, stock({ [ALT_CHEAP]: 5 })),
    ]);
    expect(out[0]?.productId).toBe(ALT_CHEAP);
  });

  it('does not mutate the input', () => {
    const input = [
      shapeCandidate(raw(ALT_OUT, 0.9), ctx, products, stock({})),
      shapeCandidate(raw(ALT_CHEAP, 0.1), ctx, products, stock({ [ALT_CHEAP]: 1 })),
    ];
    rankCandidates(input);
    expect(input[0]?.productId).toBe(ALT_OUT);
  });
});

describe('shapeCandidates', () => {
  it('drops a candidate identical to the original', () => {
    const out = shapeCandidates([raw(ORIG, 0.9)], ctx, products, stock({ [ORIG]: 5 }));
    expect(out).toEqual([]);
  });

  it('ranks the remaining candidates', () => {
    const out = shapeCandidates(
      [raw(ALT_OUT, 0.9), raw(ALT_CHEAP, 0.5)],
      ctx,
      products,
      stock({ [ALT_CHEAP]: 2 }),
    );
    expect(out.map((c) => c.productId)).toEqual([ALT_CHEAP, ALT_OUT]);
  });

  it('is empty for no candidates', () => {
    expect(shapeCandidates([], ctx, products, stock({}))).toEqual([]);
  });
});

describe('bestMatch', () => {
  it('returns the first in-stock candidate', () => {
    const out = shapeCandidates(
      [raw(ALT_OUT, 0.99), raw(ALT_CHEAP, 0.5)],
      ctx,
      products,
      stock({ [ALT_CHEAP]: 2 }),
    );
    expect(bestMatch(out)?.productId).toBe(ALT_CHEAP);
  });

  it('is null when nothing is in stock', () => {
    const out = shapeCandidates([raw(ALT_OUT, 0.9)], ctx, products, stock({}));
    expect(bestMatch(out)).toBeNull();
  });
});

describe('substitutionImpact', () => {
  it('prices the substitution from the live catalogue, not the candidate snapshot', () => {
    // The candidate payload claims 99900; the store sells it at 32000.
    const dearer = shapeCandidate(raw(ALT_PRICEY, 0.9, 99900), ctx, products, stock({ [ALT_PRICEY]: 1 }));
    expect(dearer.pricePaisa).toBe(32000);
    expect(substitutionImpact(dearer)).toMatch(/costs more by ₹70\.00/);
  });

  it('states the direction and amount of the price change', () => {
    const cheaper = shapeCandidate(raw(ALT_BUDGET, 0.9), ctx, products, stock({ [ALT_BUDGET]: 1 }));
    expect(substitutionImpact(cheaper)).toMatch(/costs less by ₹50\.00/);
  });

  it('says so when the price is unchanged', () => {
    const same = shapeCandidate(raw(ALT_SAME, 0.9), ctx, products, stock({ [ALT_SAME]: 1 }));
    expect(substitutionImpact(same)).toBe('Same price');
  });
});
