import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const readSource = (relativePath: string) =>
  readFileSync(join(here, relativePath), 'utf8');

describe('buyer-web search request state', () => {
  it('clears old cross-store results when a new query starts', () => {
    const source = readSource('../main.ts');
    expect(source).toContain('const reqId = ++productsRequestId;');
    expect(source).toContain('products = [];');
    expect(source).toContain('categories = [];');
    expect(source).toContain('searchStores = [];');
    expect(source).toContain('searchLoading: true');
    expect(source).toContain('if (!productQuery.trim() && !productCategory)');
  });

  it('allows only the latest search request to clear loading state', () => {
    const source = readSource('../main.ts');
    expect(source).toMatch(
      /finally\s*\{\s*if\s*\(reqId === productsRequestId\)\s*\{\s*productsLoading = false;\s*listLoading = false;\s*setSharedState\(\{\s*searchLoading: false,/s,
    );
  });

  it('keeps a failed search distinct from a successful empty result', () => {
    const main = readSource('../main.ts');
    const page = readSource('SearchPage.tsx');
    expect(main).toContain('setSharedState({ searchError: friendlyError(e) });');
    expect(page).toContain('const searchError = useStore((s) => s.searchError ?? null);');
    expect(page).toContain('!searchError');
    expect(page).toContain("title={t('search.cantLoad')}");
    expect(page).toContain('onClick={() => void searchProducts?.(query)}');
  });

  it('requests bounded server pages and uses the exact backend total', () => {
    const main = readSource('../main.ts');
    expect(main).toContain('const SEARCH_PAGE_SIZE = 20;');
    expect(main).toContain('limit: SEARCH_PAGE_SIZE,');
    expect(main).toContain('offset: 0,');
    expect(main).toContain('searchOffset = products.length;');
    expect(main).toContain("searchHasMore = typeof result.total === 'number'");
    expect(main).toContain('searchOffset < result.total');
  });

  it('appends the next page with stale-request protection and a retryable failure state', () => {
    const main = readSource('../main.ts');
    const page = readSource('SearchPage.tsx');
    const start = main.indexOf('async function loadMoreSearchProducts()');
    const end = main.indexOf('async function placeAndPay(', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const append = main.slice(start, end);
    expect(append).toContain('const searchReqId = productsRequestId;');
    expect(append).toContain('const reqId = ++searchMoreRequestId;');
    expect(append).toContain('searchReqId !== productsRequestId || reqId !== searchMoreRequestId');
    expect(append).not.toContain('++productsRequestId');
    expect(append).toContain('const offset = searchOffset;');
    expect(append).toContain('products = [');
    expect(append).toContain('searchLoadMoreError = friendlyError(e);');
    expect(append).toContain("state === 'checking'");
    expect(page).toContain('searchHasMore &&');
    expect(page).toContain('loadMoreSearchProducts?.()');
    expect(page).toContain("t('search.retryLoadMore')");
  });

  it('passes the original search text so budget intent reaches the catalog query', () => {
    const main = readSource('../main.ts');
    const page = readSource('SearchPage.tsx');
    expect(page).toContain('void searchProducts?.(query);');
    expect(main).toContain('const intent = parseSearchIntent(productQuery);');
    expect(main).toContain('...(budget != null ? { maxPricePaisa: budget } : {}),');
  });
});
