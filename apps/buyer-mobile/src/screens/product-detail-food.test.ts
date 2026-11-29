// Source-grep test only (reads ProductDetailScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './ProductDetailScreen.tsx'), 'utf8');

describe('food product detail presentation', () => {
  it('detects restaurant dishes from the loaded store context', () => {
    expect(source).toContain('const isFoodProduct = Boolean(currentStore?.cuisine?.trim());');
    expect(source).toContain("t('product.from').replace('{store}', currentStore.name)");
  });

  it('declares storeId before deriving the active food store', () => {
    expect(source.indexOf('const storeId: string')).toBeGreaterThan(-1);
    expect(source.indexOf('const currentStore = store?.id === storeId')).toBeGreaterThan(
      source.indexOf('const storeId: string'),
    );
  });

  it('requests per-dish add-ons only for confirmed food stores', () => {
    expect(source).toContain('!storeId || !productId || !isFoodProduct');
    expect(source).toContain('setAddons([]);');
    expect(source).toContain('.listProductAddons(storeId, productId)');
    expect(source).toContain('[productId, storeId, isFoodProduct]');
  });

  it('shows only backend-supplied food serving and dish metadata', () => {
    expect(source).toContain("t('product.serving')");
    expect(source).toContain('product.servingInfo');
    expect(source).toContain('product.spiceLevel');
    expect(source).toContain('product.meatType');
  });

  it('describes the currently-supported add-on picker as optional', () => {
    expect(source).toContain("t('product.optionalExtras')");
    expect(source).toContain('setSelectedAddonIds');
  });
});
