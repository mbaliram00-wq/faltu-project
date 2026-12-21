// Source-contract tests for the grocery category browser.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './CategoryGridScreen.tsx'), 'utf8');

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

  it('isolates store and category read ownership', () => {
    expect(source).toContain('<CategoryGridContent key={storeId} storeId={storeId}');
    expect(source).toContain('categoryRequestId.current !== requestId');
    expect(source).toContain('productRequestId.current !== requestId');
    expect(source).toContain('String(p.storeId) === storeId');
    expect(source).toContain("String(cart?.storeId ?? '') === storeId");
  });

  it('invalidates a pending category read when returning to the directory', () => {
    expect(source).toContain('const leaveCategory = useCallback');
    expect(source).toContain('productRequestId.current += 1');
    expect(source).toContain('setProductError(\'\')');
    expect(source).toContain("backBtn(leaveCategory, t('category.back')");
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
