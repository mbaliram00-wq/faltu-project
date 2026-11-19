// Source-contract tests; runtime/browser coverage is tracked separately.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

describe('buyer-web Home catalog rendering budget', () => {
  it('bounds the Home store-catalog request without changing full store-detail reads', () => {
    const main = read('../main.ts');
    expect(main).toContain('const HOME_CATALOG_PAGE_SIZE = 20;');
    expect(main).toContain("const isHomeCatalog = typeof window !== 'undefined' && window.location.pathname === '/';");
    expect(main).toContain('...(isHomeCatalog ? { limit: HOME_CATALOG_PAGE_SIZE, offset: 0 } : {}),');
    expect(main).toContain('client().searchCatalog(selectedStoreId, {');
  });

  it('renders a 12-card preview and links the remainder to Search', () => {
    const home = read('./HomePage.tsx');
    expect(home).toContain('const HOME_PRODUCT_PREVIEW_COUNT = 12;');
    expect(home).toContain('const homeProducts = products.slice(0, HOME_PRODUCT_PREVIEW_COUNT);');
    expect(home).toContain('homeProducts.map((p) =>');
    expect(home).toContain('products.length > HOME_PRODUCT_PREVIEW_COUNT');
    expect(home).toContain('<Link to="/search"');
    expect(home).toContain("t('home.searchAllProducts')");
    expect(home).not.toContain('{products.map((p) =>');
  });
});
