// Source-contract tests for the grocery category browser.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./CategoryGridScreen.tsx', import.meta.url), 'utf8');

describe('grocery category discovery', () => {
  it('keeps product and brand search reachable from both category states', () => {
    const entries = source.match(/testID="category-search-entry"/g) ?? [];

    expect(entries).toHaveLength(2);
    expect(source).toContain("navigate('search'");
    expect(source).toContain("screen: 'searchMain'");
    expect(source).toContain('params: { focus: true }');
  });

  it('uses the shared responsive column count for categories and products', () => {
    expect(source).toContain('useWindowDimensions()');
    expect(source).toContain('[viewportWidth]');
    expect(source).toContain('const cols = useMemo(() => productGridColumns(), [viewportWidth])');
    expect(source).toContain('numColumns={cols}');
    expect(source).toContain('key={`category-grid-${cols}`}');
    expect(source).toContain('key={`category-products-${cols}`}');
  });

  it('provides a recovery action when active filters hide every product', () => {
    const unfilteredEmpty = source.indexOf('products.length === 0');
    const filteredEmpty = source.indexOf('shownProducts.length === 0');

    expect(filteredEmpty).toBeGreaterThan(unfilteredEmpty);
    expect(source).toContain("t('category.emptyFilterTitle')");
    expect(source).toContain('setFilters(DEFAULT_FILTERS)');
    expect(source).toContain("t('category.emptyFilterBody')");
    expect(source).toContain("t('category.clearFilters')");
    expect(source).toContain("t('category.title')");
  });
});
