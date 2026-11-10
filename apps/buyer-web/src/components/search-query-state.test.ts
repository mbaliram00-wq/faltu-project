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
      /finally\s*\{\s*if\s*\(reqId === productsRequestId\)\s*\{\s*productsLoading = false;\s*listLoading = false;\s*setSharedState\(\{ searchLoading: false \}\);/s,
    );
  });

  it('keeps a failed search distinct from a successful empty result', () => {
    const main = readSource('../main.ts');
    const page = readSource('SearchPage.tsx');
    expect(main).toContain('setSharedState({ searchError: friendlyError(e) });');
    expect(page).toContain('const searchError = useStore((s) => s.searchError ?? null);');
    expect(page).toContain('!searchError');
    expect(page).toContain('title="Couldn\'t load search results"');
    expect(page).toContain('onClick={() => void searchProducts?.(query)}');
  });

  it('passes the original search text so budget intent reaches the catalog query', () => {
    const main = readSource('../main.ts');
    const page = readSource('SearchPage.tsx');
    expect(page).toContain('void searchProducts?.(query);');
    expect(main).toContain('const intent = parseSearchIntent(productQuery);');
    expect(main).toContain('...(budget != null ? { maxPricePaisa: budget } : {}),');
  });
});
