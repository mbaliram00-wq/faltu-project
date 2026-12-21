// Source-grep test only (reads ProductDetailScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './ProductDetailScreen.tsx'), 'utf8');
const refreshStart = source.indexOf('const refresh = useCallback(async () => {');
const refreshEnd = source.indexOf('}, [productId]);', refreshStart);
const refreshSource = source.slice(refreshStart, refreshEnd);

describe('product detail refresh concurrency', () => {
  it('allows only the latest product fetch to publish price and stock state', () => {
    const requestStart = refreshSource.indexOf('const requestId = ++productRequestId.current;');
    const fetch = refreshSource.indexOf('await getApiClient().getProduct(productId)');
    const staleGuard = refreshSource.indexOf('if (requestId !== productRequestId.current) return;', fetch);
    expect(requestStart).toBeGreaterThan(-1);
    expect(fetch).toBeGreaterThan(requestStart);
    expect(staleGuard).toBeGreaterThan(fetch);
    expect(refreshSource).toContain('setProduct(p);');
  });

  it('does not let stale requests clear the latest loading state', () => {
    expect(refreshSource).toContain('if (requestId === productRequestId.current) setFetching(false);');
  });

  it('invalidates pending requests when the product screen unmounts', () => {
    expect(source).toContain('productRequestId.current += 1;');
  });
});
