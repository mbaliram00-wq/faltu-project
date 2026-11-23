import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'FavoritesScreen.tsx'), 'utf8');

describe('cross-store favourites', () => {
  it('does not filter favourites to the currently loaded catalog', () => {
    expect(source).toContain('const shown = items;');
    expect(source).not.toContain('items.filter((f: any) => products.some');
  });
  it('preserves entries and links them to product detail when another store is active', () => {
    expect(source).toContain("t('favorites.openOriginalStore')");
    expect(source).toContain("navigate('productDetail', { productId: id, storeId })");
    expect(source).toContain("item.name || t('favorites.savedItem')");
  });
});
