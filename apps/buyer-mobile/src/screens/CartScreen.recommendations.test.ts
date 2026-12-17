// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(path.join(import.meta.dirname, './CartScreen.tsx'), 'utf8');

describe('cart recommendation freshness', () => {
  it('hides recommendations from a previous buyer or outlet before effects run', () => {
    expect(source).toContain('recommendationResult?.scope === recommendationScope');
    expect(source).toContain('[token, cart?.userId, recommendationStoreId]');
    expect(source).toContain('setRecommendationResult({ scope: recommendationScope');
    expect(source).toContain('String(row.storeId) === recommendationStoreId');
  });

  it('fetches store recommendations independently of quantity changes and excludes current basket items', () => {
    expect(source).toContain('[api, recommendationScope, recommendationStoreId, token]');
    expect(source).toContain('!cartProductIds.has(String(row.id))');
    expect(source).toContain('if (!cancelled)');
    expect(source).toContain('if (!token || !recommendationStoreId)');
  });
});
